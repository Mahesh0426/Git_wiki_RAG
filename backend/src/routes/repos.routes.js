import { Router } from "express";
import { parseRepoStrict as parseRepo } from "../services/github.js";
import { listReposForUser, removeRepoForUser } from "../services/history.js";

const router = Router();

// GET /api/repos -> { repos: [{ repo, status, stage?, error?, indexedAt? }] }
router.get("/", async (req, res) => {
  try {
    return res.json({ repos: await listReposForUser(req.user.id) });
  } catch (err) {
    console.error("Error listing repos:", err);
    return res.status(500).json({ error: "Failed to load your repositories" });
  }
});

// DELETE /api/repos?repo=owner/repo -> removes it from the user's sidebar and deletes their chats about it
router.delete("/", async (req, res) => {
  try {
    const { repoKey } = parseRepo(req.query.repo);
    await removeRepoForUser(req.user.id, repoKey);
    return res.status(204).end();
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error("Error removing repo:", err);
    return res.status(500).json({ error: "Failed to remove repository" });
  }
});

export default router;
