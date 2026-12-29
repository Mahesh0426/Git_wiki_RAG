import { ChatOpenAI } from "@langchain/openai";
import { search } from "./vectorStore.js";

function toText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : (part.text ?? "")))
      .join("");
  }
  return String(content ?? "");
}

export async function askQuestion(repo, question, topK = 5) {
  const docs = await search(repo, question, topK);

  if (!docs.length) {
    return {
      answer:
        "No indexed content was found for this repo. Index it first, then try again.",
      sources: [],
    };
  }

  const context = docs
    .map((doc) => `File: ${doc.metadata.path}\n${doc.pageContent}`)
    .join("\n\n");

  const llm = new ChatOpenAI({ model: "gpt-4o-mini" });
  const response = await llm.invoke(
    `Answer using this repo context only.\n\n${context}\n\nQuestion: ${question}`,
  );

  return {
    answer: toText(response.content),
    sources: [...new Set(docs.map((doc) => doc.metadata.path).filter(Boolean))],
  };
}

/**
 * Streaming variant of askQuestion.
 * Calls onSources(sources) once retrieval finishes, then onToken(text)
 * for every chunk the LLM produces. Resolves with the full answer.
 */
export async function streamQuestion(
  repo,
  question,
  { onSources, onToken, signal, topK = 5 } = {},
) {
  const docs = await search(repo, question, topK);

  if (!docs.length) {
    const answer =
      "No indexed content was found for this repo. Index it first, then try again.";
    onSources?.([]);
    onToken?.(answer);
    return { answer, sources: [] };
  }

  const sources = [
    ...new Set(docs.map((doc) => doc.metadata.path).filter(Boolean)),
  ];
  onSources?.(sources);

  const context = docs
    .map((doc) => `File: ${doc.metadata.path}\n${doc.pageContent}`)
    .join("\n\n");

  const llm = new ChatOpenAI({ model: "gpt-4o-mini", streaming: true });
  const stream = await llm.stream(
    `Answer using this repo context only.\n\n${context}\n\nQuestion: ${question}`,
    { signal },
  );

  let answer = "";
  for await (const chunk of stream) {
    const text = toText(chunk.content);
    if (!text) continue;
    answer += text;
    onToken?.(text);
  }

  return { answer, sources };
}

// ---------------------------------------------------------------------------
// Suggested starter questions, generated from the repo's own indexed content
// ---------------------------------------------------------------------------

const suggestionsCache = new Map();

export function clearSuggestionsCache(repo) {
  suggestionsCache.delete(repo);
}

function parseQuestions(raw) {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    // Fall back to one question per line
    list = text.split("\n").map((l) => l.replace(/^[\s\-*\d.)]+/, ""));
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((q) => String(q ?? "").trim().replace(/^["']|["']$/g, ""))
    .filter((q) => q.length > 8 && q.length <= 140)
    .slice(0, 3);
}

export async function suggestQuestions(repo) {
  const cached = suggestionsCache.get(repo);
  if (cached) return cached;

  // Pull a spread of chunks: overview, entry points / config, and APIs
  const probes = [
    "project overview, purpose and README",
    "main entry point, configuration and setup",
    "core logic, API routes, services and data flow",
  ];
  const results = await Promise.all(probes.map((q) => search(repo, q, 3)));

  const seen = new Set();
  const docs = results.flat().filter((doc) => {
    const key = `${doc.metadata.path}:${doc.pageContent.slice(0, 40)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (!docs.length) return [];

  const context = docs
    .map(
      (doc) =>
        `File: ${doc.metadata.path}\n${doc.pageContent.slice(0, 700)}`,
    )
    .join("\n\n");

  const llm = new ChatOpenAI({ model: "gpt-4o-mini", temperature: 0.6 });
  const response = await llm.invoke(
    `You are helping a developer explore the GitHub repository "${repo}".\n` +
      `Based only on the code excerpts below, write exactly 3 short, specific questions ` +
      `(each under 90 characters) that a newcomer would find useful to ask about THIS project. ` +
      `Mention real names (files, modules, tools) from the excerpts where helpful, ` +
      `and cover different areas (e.g. architecture, a key feature, setup/config).\n` +
      `Respond with ONLY a JSON array of 3 strings.\n\n${context}`,
  );

  const questions = parseQuestions(toText(response.content));
  if (questions.length) suggestionsCache.set(repo, questions);
  return questions;
}
