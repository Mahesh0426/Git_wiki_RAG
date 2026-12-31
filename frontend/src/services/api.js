const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8001"
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseJsonSafe(res, fallback) {
  const text = await res.text();
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback !== undefined ? fallback : text;
  }
}

/**
 * Normalize a repo reference ("owner/repo" or full GitHub URL)
 * into the canonical "owner/repo" key used across the app.
 * Returns null when the input isn't recognizable.
 */
export function parseRepoInput(input) {
  let clean = String(input || "").trim();
  if (!clean) return null;

  // Remove git@github.com: prefix if present
  clean = clean.replace(/^git@github\.com:/i, "");

  // Remove URL protocol and domain if present
  clean = clean.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "");

  // Strip query parameters or hash fragments
  clean = clean.split(/[?#]/)[0];

  // Remove trailing slashes and .git suffix
  clean = clean.replace(/\/+$/, "").replace(/\.git$/i, "");

  const parts = clean.split("/").filter(Boolean);
  if (parts.length >= 2) {
    const owner = parts[0].trim();
    const repo = parts[1].trim();
    if (owner && repo) {
      return `${owner}/${repo}`;
    }
  }

  return null;
}

/**
 * Kick off repository ingestion.
 * POST /api/index  { repo, githubToken? }
 */
export async function indexRepository({ repo, githubToken }) {
  const res = await fetch(`${API_BASE_URL}/api/index`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      repo,
      ...(githubToken ? { githubToken } : {}),
    }),
  });

  const data = await parseJsonSafe(res, {});
  if (!res.ok) {
    throw new ApiError(data?.error || `Indexing failed (HTTP ${res.status})`, res.status);
  }
  return data;
}

/**
 * Check indexing progress for a repo.
 * GET /api/index/status?repo=owner/repo
 * Resolves { status: "indexing" | "ready" | "failed" | "unknown", stage?, error? }
 */
export async function getIndexStatus(repo, signal) {
  const res = await fetch(
    `${API_BASE_URL}/api/index/status?repo=${encodeURIComponent(repo)}`,
    { signal, credentials: "include" },
  );
  if (!res.ok) {
    throw new ApiError(`Status check failed (HTTP ${res.status})`, res.status);
  }
  return parseJsonSafe(res, { status: "unknown" });
}

/**
 * Fetch starter questions generated from the repo's own content.
 * GET /api/chat/suggestions?repo=owner/repo
 */
export async function getSuggestions(repo, signal) {
  const res = await fetch(
    `${API_BASE_URL}/api/chat/suggestions?repo=${encodeURIComponent(repo)}`,
    { signal, credentials: "include" },
  );
  if (!res.ok) throw new ApiError(`Suggestions failed (HTTP ${res.status})`, res.status);
  const data = await parseJsonSafe(res, {});
  return Array.isArray(data?.suggestions) ? data.suggestions : [];
}

/**
 * Ask a question against an indexed repo.
 * POST /api/chat  { repo, question }
 *
 * The backend may answer synchronously with `{ answer, sources }`
 * or accept the request asynchronously (HTTP 202) and return a
 * plain string — both shapes are normalized here.
 */
export async function askQuestion({ repo, question, signal }) {
  const res = await fetch(`${API_BASE_URL}/api/chat`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo, question }),
    signal,
  });

  const data = await parseJsonSafe(res, null);

  if (!res.ok) {
    throw new ApiError(
      data?.error || `Chat request failed (HTTP ${res.status})`,
      res.status,
    );
  }

  if (data && typeof data === "object" && typeof data.answer === "string") {
    return {
      answer: data.answer,
      sources: Array.isArray(data.sources) ? data.sources : [],
    };
  }

  if (typeof data === "string") {
    return {
      answer: data,
      sources: [],
      queued: true,
    };
  }

  return {
    answer: "Received an unexpected response from the server. Please try again.",
    sources: [],
  };
}

/**
 * Ask a question and stream the answer as it is generated.
 * POST /api/chat/stream  (Server-Sent Events)
 *
 * Callbacks: onSources(string[]), onToken(string).
 * Resolves with { answer, sources } once the stream completes.
 */
export async function askQuestionStream({
  repo,
  question,
  signal,
  onSources,
  onToken,
}) {
  const res = await fetch(`${API_BASE_URL}/api/chat/stream`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ repo, question }),
    signal,
  });

  if (!res.ok) {
    const data = await parseJsonSafe(res, null);
    throw new ApiError(
      data?.error || `Chat request failed (HTTP ${res.status})`,
      res.status,
    );
  }
  if (!res.body) {
    throw new ApiError("Streaming is not supported by this browser.", 0);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answer = "";
  let sources = [];
  let finished = false;

  const handleEvent = (raw) => {
    let event = "message";
    const dataLines = [];
    for (const line of raw.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    if (!dataLines.length) return;
    let data;
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }

    if (event === "sources") {
      sources = Array.isArray(data) ? data : [];
      onSources?.(sources);
    } else if (event === "token") {
      answer += data;
      onToken?.(data);
    } else if (event === "error") {
      throw new ApiError(String(data), 500);
    } else if (event === "done") {
      finished = true;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");

    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      handleEvent(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
    if (done) break;
  }
  if (buffer.trim()) handleEvent(buffer);

  if (!finished && !answer) {
    throw new ApiError("The response stream ended unexpectedly.", 0);
  }
  return { answer, sources };
}

/**
 * Build a GitHub URL to open a source file from the RAG answer.
 */
export function sourceUrl(repo, filePath) {
  const encoded = filePath.split("/").map((part) => encodeURIComponent(part)).join("/");
  return `https://github.com/${repo}/blob/HEAD/${encoded}`;
}
/**
 * The signed-in user's repositories with their indexing status.
 * GET /api/repos -> { repos: [{ repo, status, stage?, error? }] }
 */
export async function listRepos(signal) {
  const res = await fetch(`${API_BASE_URL}/api/repos`, { signal, credentials: "include" });
  const data = await parseJsonSafe(res, {});
  if (!res.ok) throw new ApiError(data?.error || `Loading repositories failed (HTTP ${res.status})`, res.status);
  return Array.isArray(data?.repos) ? data.repos : [];
}

/**
 * Remove a repo from the user's workspace (and their chats about it).
 * DELETE /api/repos?repo=owner/repo
 */
export async function removeRepo(repo) {
  const res = await fetch(`${API_BASE_URL}/api/repos?repo=${encodeURIComponent(repo)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) {
    const data = await parseJsonSafe(res, {});
    throw new ApiError(data?.error || `Removing repository failed (HTTP ${res.status})`, res.status);
  }
}

/**
 * Saved chat messages for a repo, oldest first.
 * GET /api/chat/history?repo=owner/repo -> { messages: [...] }
 */
export async function getChatHistory(repo, signal) {
  const res = await fetch(`${API_BASE_URL}/api/chat/history?repo=${encodeURIComponent(repo)}`, {
    signal,
    credentials: "include",
  });
  const data = await parseJsonSafe(res, {});
  if (!res.ok) throw new ApiError(data?.error || `Loading chat history failed (HTTP ${res.status})`, res.status);
  return (Array.isArray(data?.messages) ? data.messages : []).map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    sources: m.sources ?? [],
    ...(m.error ? { error: m.error } : {}),
  }));
}

/**
 * Today's usage against the daily limits.
 * GET /api/usage -> { user: { used, limit }, global: { used, limit }, remaining, resetAt }
 */
export async function getUsage(signal) {
  const res = await fetch(`${API_BASE_URL}/api/usage`, { signal, credentials: "include" });
  const data = await parseJsonSafe(res, {});
  if (!res.ok) throw new ApiError(data?.error || `Loading usage failed (HTTP ${res.status})`, res.status);
  return data;
}
