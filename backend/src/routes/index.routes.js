import { Router } from "express";
import { inngest } from "../inngest/client.js";
import { parseRepo } from "../services/github.js";
import { getIndexStatus, setIndexStatus } from "../services/indexStatus.js";

const router = Router();

router.post("/", async (req, res) => {
  const githubToken = req.body.githubToken || process.env.GITHUB_TOKEN;
  const { owner, repo, repoKey } = parseRepo(req.body.repo);

  setIndexStatus(repoKey, {
    status: "indexing",
    stage: "queued",
    error: null,
    startedAt: Date.now(),
  });

  try {
    await inngest.send({
      name: "repo/index.requested",
      data: { githubToken, owner, repo, repoKey },
    });
  } catch (err) {
    setIndexStatus(repoKey, { status: "failed", error: err.message });
    return res.status(500).json({ error: err.message || "Failed to queue indexing" });
  }

  res.json({ message: "Repo Indexing..", repo: repoKey, status: "indexing" });
});

// GET /api/index/status?repo=owner/repo
router.get("/status", (req, res) => {
  const { repoKey } = parseRepo(req.query.repo);
  res.json({ repo: repoKey, ...getIndexStatus(repoKey) });
});

export default router;
