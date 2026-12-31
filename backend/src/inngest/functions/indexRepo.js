import { inngest } from "../client.js";
import { fetchRepoFiles, parseRepo } from "../../services/github.js";
import { chunkFiles } from "../../services/chunking.js";
import { saveChunks } from "../../services/vectorStore.js";
import { clearSuggestionsCache } from "../../services/rag.js";
import { setIndexStatus } from "../../services/indexStatus.js";

export const indexRepo = inngest.createFunction(
  {
    id: "index-repo",
    triggers: [{ event: "repo/index.requested" }],
  },

  async ({ event, step }) => {
    const rawToken = event.data.githubToken || process.env.GITHUB_TOKEN;
    const rawRepo = event.data.repo || "";
    let owner = event.data.owner;
    let repoName = rawRepo;

    // Auto-parse if owner is missing or full URL / repoKey is passed in repo
    if (!owner && rawRepo) {
      const parsed = parseRepo(rawRepo);
      owner = parsed.owner;
      repoName = parsed.repo;
    } else {
      repoName = repoName.replace(/\.git$/, "");
    }

    const repoKey = `${owner}/${repoName}`;

    try {
      // Step 1: Fetch files from GitHub
      const files = await step.run("fetch-github-files", async () => {
        await setIndexStatus(repoKey, { status: "indexing", stage: "fetching" });
        return fetchRepoFiles(rawToken, owner, repoName);
      });

      // Step 2: Chunk the files
      const chunks = await step.run("chunk-files", async () => {
        await setIndexStatus(repoKey, { stage: "chunking" });
        return chunkFiles(files, repoKey);
      });

      // Step 3: Save the chunks to Pinecone
      const saveResult = await step.run("save-to-pinecone", async () => {
        await setIndexStatus(repoKey, { stage: "embedding" });
        return saveChunks(repoKey, chunks);
      });

      await step.run("mark-ready", async () => {
        clearSuggestionsCache(repoKey); // re-index => regenerate suggestions
        await setIndexStatus(repoKey, { status: "ready", stage: "done", error: null });
      });

      return {
        repo: repoKey,
        fileCount: files.length,
        chunkCount: chunks.length,
        saved: saveResult.saved,
      };
    } catch (error) {
      await setIndexStatus(repoKey, {
        status: "failed",
        error: error?.message || "Indexing failed",
      });
      throw error;
    }
  },
);
