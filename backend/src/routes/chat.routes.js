import { Router } from "express";
import { inngest } from "../inngest/client.js";
import { parseRepo } from "../services/github.js";
import { isIndexing } from "../services/indexStatus.js";
import { askQuestion, streamQuestion, suggestQuestions } from "../services/rag.js";

const router = Router();

router.post("/", async (req, res) => {
  try {
    const { repo, question } = req.body ?? {};

    if (!repo || !question) {
      return res.status(400).json({ error: "repo and question are required" });
    }

    const { repoKey } = parseRepo(repo);

    if (isIndexing(repoKey)) {
      return res.status(409).json({ error: "This repository is still being indexed. Please wait a moment and try again." });
    }

    // Record the event in Inngest in background
    inngest
      .send({
        name: "chat/question.requested",
        data: { repo: repoKey, question },
      })
      .catch((err) =>
        console.warn("Failed to record chat event in Inngest:", err.message),
      );

    // Retrieve relevant code chunks and generate answer
    const result = await askQuestion(repoKey, question);

    return res.json({
      answer: result.answer,
      sources: result.sources || [],
    });
  } catch (err) {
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
    if (isIndexing(repoKey)) return res.json({ suggestions: [] });
    return res.json({ suggestions: await suggestQuestions(repoKey) });
  } catch (err) {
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

  if (isIndexing(repoKey)) {
    return res.status(409).json({ error: "This repository is still being indexed. Please wait a moment and try again." });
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

  try {
    await streamQuestion(repoKey, question, {
      signal: controller.signal,
      onSources: (sources) => send("sources", sources),
      onToken: (token) => send("token", token),
    });
    send("done", {});
  } catch (err) {
    if (!controller.signal.aborted) {
      console.error("Error streaming answer:", err);
      send("error", err.message || "Failed to generate answer from repository.");
    }
  } finally {
    res.end();
  }
});

export default router;
