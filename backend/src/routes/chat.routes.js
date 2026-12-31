import { Router } from "express";
import { inngest } from "../inngest/client.js";
import { parseRepoStrict as parseRepo } from "../services/github.js";
import { isIndexing } from "../services/indexStatus.js";
import { askQuestion, streamQuestion, suggestQuestions } from "../services/rag.js";
import { clearHistory, getHistory, saveAnswer, saveQuestion } from "../services/history.js";
import { consumeQuota, RateLimitError, sendRateLimited } from "../services/rateLimit.js";

const router = Router();

router.post("/", async (req, res) => {
  let refund;
  try {
    const { repo, question } = req.body ?? {};

    if (!repo || !question) {
      return res.status(400).json({ error: "repo and question are required" });
    }

    const { repoKey } = parseRepo(repo);

    if (await isIndexing(repoKey)) {
      return res.status(409).json({ error: "This repository is still being indexed. Please wait a moment and try again." });
    }

    refund = await consumeQuota(req.user.id);

    // Record the event in Inngest in background
    inngest
      .send({
        name: "chat/question.requested",
        data: { repo: repoKey, question },
      })
      .catch((err) =>
        console.warn("Failed to record chat event in Inngest:", err.message),
      );

    const conversationId = await saveQuestion(req.user.id, repoKey, question);

    // Retrieve relevant code chunks and generate answer
    let result;
    try {
      result = await askQuestion(repoKey, question);
    } catch (err) {
      await saveAnswer(conversationId, { error: err.message || "Failed to generate answer" }).catch(() => {});
      throw err;
    }
    await saveAnswer(conversationId, { content: result.answer, sources: result.sources || [] });

    return res.json({
      answer: result.answer,
      sources: result.sources || [],
    });
  } catch (err) {
    if (err instanceof RateLimitError) return sendRateLimited(res, err);
    if (err.status === 400) return res.status(400).json({ error: err.message });
    await refund?.(); // no answer was produced, so don't count it
    console.error("Error answering question:", err);
    return res.status(500).json({
      error: err.message || "Failed to generate answer from repository.",
    });
  }
});

// GET /api/chat/suggestions?repo=owner/repo -> { suggestions: string[] }
router.get("/suggestions", async (req, res) => {
  try {
    const { repoKey } = parseRepo(req.query.repo);
    if (!repoKey || repoKey === "/") {
      return res.status(400).json({ error: "repo is required" });
    }
    if (await isIndexing(repoKey)) return res.json({ suggestions: [] });
    return res.json({ suggestions: await suggestQuestions(repoKey) });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error("Error generating suggestions:", err);
    return res.status(500).json({ error: "Failed to generate suggestions" });
  }
});

// Streaming answer over Server-Sent Events.
// Events: "sources" -> string[], "token" -> string, "done", "error" -> message
router.post("/stream", async (req, res) => {
  const { repo, question } = req.body ?? {};

  if (!repo || !question) {
    return res.status(400).json({ error: "repo and question are required" });
  }

  let repoKey;
  try {
    ({ repoKey } = parseRepo(repo));
  } catch (err) {
    return res.status(400).json({ error: err.message || "Invalid repo" });
  }

  if (await isIndexing(repoKey)) {
    return res.status(409).json({ error: "This repository is still being indexed. Please wait a moment and try again." });
  }

  let refund;
  try {
    refund = await consumeQuota(req.user.id);
  } catch (err) {
    if (err instanceof RateLimitError) return sendRateLimited(res, err);
    console.error("Failed to check rate limit:", err);
    return res.status(500).json({ error: "Failed to check your usage. Please try again." });
  }

  let conversationId;
  try {
    conversationId = await saveQuestion(req.user.id, repoKey, question);
  } catch (err) {
    await refund();
    console.error("Failed to save question:", err);
    return res.status(500).json({ error: "Failed to save your question. Please try again." });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();

  const send = (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // Abort the LLM call if the client disconnects mid-stream
  const controller = new AbortController();
  res.on("close", () => controller.abort());

  inngest
    .send({
      name: "chat/question.requested",
      data: { repo: repoKey, question },
    })
    .catch((err) =>
      console.warn("Failed to record chat event in Inngest:", err.message),
    );

  // Collect the answer as it streams so it can be saved afterwards
  let answer = "";
  let answerSources = [];
  let answerError = null;

  try {
    await streamQuestion(repoKey, question, {
      signal: controller.signal,
      onSources: (sources) => {
        answerSources = Array.isArray(sources) ? sources : [];
        send("sources", sources);
      },
      onToken: (token) => {
        answer += token;
        send("token", token);
      },
    });
    send("done", {});
  } catch (err) {
    if (!controller.signal.aborted) {
      console.error("Error streaming answer:", err);
      answerError = err.message || "Failed to generate answer from repository.";
      send("error", answerError);
      if (!answer) await refund(); // nothing was produced, so don't count it
    }
  } finally {
    res.end();
    // Save whatever was produced, including a partial answer if the user left mid-stream
    if (answer || answerError) {
      saveAnswer(conversationId, { content: answer, sources: answerSources, error: answerError }).catch((err) =>
        console.error("Failed to save answer:", err),
      );
    }
  }
});

// GET /api/chat/history?repo=owner/repo -> { messages: [...] }
router.get("/history", async (req, res) => {
  try {
    const { repoKey } = parseRepo(req.query.repo);
    return res.json({ messages: await getHistory(req.user.id, repoKey) });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error("Error loading chat history:", err);
    return res.status(500).json({ error: "Failed to load chat history" });
  }
});

// DELETE /api/chat/history?repo=owner/repo -> clears the user's chat for that repo
router.delete("/history", async (req, res) => {
  try {
    const { repoKey } = parseRepo(req.query.repo);
    await clearHistory(req.user.id, repoKey);
    return res.status(204).end();
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error("Error clearing chat history:", err);
    return res.status(500).json({ error: "Failed to clear chat history" });
  }
});

export default router;
