// Repo indexing progress, stored in the `repository` table so it survives
// server restarts and is shared by every user who adds the same repo.
import { prisma } from "../lib/prisma.js";

// An index run that hasn't reported progress for this long is treated as dead
// (for example, the server stopped mid-run).
const STALE_AFTER_MS = 30 * 60 * 1000;

function toStatus(row) {
  if (!row) return { status: "unknown" };
  if (row.status === "indexing" && Date.now() - row.updatedAt.getTime() > STALE_AFTER_MS) {
    return { status: "failed", stage: row.stage, error: "Indexing stopped responding. Please index again." };
  }
  return {
    status: row.status,
    stage: row.stage ?? undefined,
    error: row.error ?? undefined,
    indexedAt: row.indexedAt ?? undefined,
  };
}

export async function setIndexStatus(repoKey, patch) {
  const data = {};
  if (patch.status !== undefined) data.status = patch.status;
  if (patch.stage !== undefined) data.stage = patch.stage;
  if (patch.error !== undefined) data.error = patch.error;
  if (patch.status === "ready") data.indexedAt = new Date();

  await prisma.repository.upsert({
    where: { fullName: repoKey },
    create: { fullName: repoKey, status: "indexing", ...data },
    update: data,
  });
}

export async function getIndexStatus(repoKey) {
  const row = await prisma.repository.findUnique({ where: { fullName: repoKey } });
  return toStatus(row);
}

export async function isIndexing(repoKey) {
  return (await getIndexStatus(repoKey)).status === "indexing";
}

export { toStatus as repositoryStatus };
