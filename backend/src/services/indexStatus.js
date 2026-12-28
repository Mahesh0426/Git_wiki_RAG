// In-memory tracker for repo indexing progress.
// Inngest functions run inside this same Express process, so a simple Map is
// enough. Status is lost on restart; callers treat "unknown" as "ready".

const statuses = new Map();

export function setIndexStatus(repoKey, patch) {
  const prev = statuses.get(repoKey) ?? {};
  statuses.set(repoKey, { ...prev, ...patch, updatedAt: Date.now() });
}

export function getIndexStatus(repoKey) {
  return statuses.get(repoKey) ?? { status: "unknown" };
}

export function isIndexing(repoKey) {
  return statuses.get(repoKey)?.status === "indexing";
}
