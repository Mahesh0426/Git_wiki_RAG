import { Router } from "express";
import { inngest } from "../inngest/client.js";
import { parseRepoStrict as parseRepo } from "../services/github.js";
import { getIndexStatus, setIndexStatus } from "../services/indexStatus.js";
import { addRepoForUser } from "../services/history.js";
import { consumeQuota, RateLimitError, sendRateLimited } from "../services/rateLimit.js";

const router = Router();

router.post("/", async (req, res) => {
  const githubToken = req.body.githubToken || process.env.GITHUB_TOKEN;
  let owner, repo, repoKey;
  try {
    ({ owner, repo, repoKey } = parseRepo(req.body.repo));
  } catch (err) {
    return res.status(400).json({ error: err.message || "Invalid repo" });
  }

  let refund;
  try {
    // Already running: just add it to the user's sidebar, without starting (or charging for) a second run
    if ((await getIndexStatus(repoKey)).status === "indexing") {
      await addRepoForUser(req.user.id, repoKey);
      return res.json({ message: "Repo Indexing..", repo: repoKey, status: "indexing" });
    }
    refund = await consumeQuota(req.user.id);
  } catch (err) {
    if (err instanceof RateLimitError) return sendRateLimited(res, err);
    console.error("Failed to check rate limit:", err);
    return res.status(500).json({ error: "Failed to check your usage. Please try again." });
  }

  try {
    await addRepoForUser(req.user.id, repoKey);
    await setIndexStatus(repoKey, { status: "indexing", stage: "queued", error: null });
  } catch (err) {
    await refund();
    console.error("Failed to save repo:", err);
    return res.status(500).json({ error: "Failed to save repository" });
  }

  try {
    await inngest.send({
      name: "repo/index.requested",
      data: { githubToken, owner, repo, repoKey },
    });
  } catch (err) {
    await setIndexStatus(repoKey, { status: "failed", error: err.message }).catch(() => {});
    await refund();
    return res.status(500).json({ error: err.message || "Failed to queue indexing" });
  }

  res.json({ message: "Repo Indexing..", repo: repoKey, status: "indexing" });
});

// GET /api/index/status?repo=owner/repo
router.get("/status", async (req, res) => {
  try {
    const { repoKey } = parseRepo(req.query.repo);
    res.json({ repo: repoKey, ...(await getIndexStatus(repoKey)) });
  } catch (err) {
    res.status(400).json({ error: err.message || "Invalid repo" });
  }
});

export default router;
