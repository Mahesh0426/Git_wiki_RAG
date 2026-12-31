// Per-user workspace (sidebar repos) and chat history, stored in Neon.
import { prisma } from "../lib/prisma.js";
import { repositoryStatus } from "./indexStatus.js";

const TITLE_MAX = 80;

/** Make sure the repo exists and is in the user's sidebar. Returns the repository row. */
export async function addRepoForUser(userId, repoKey) {
  const repository = await prisma.repository.upsert({
    where: { fullName: repoKey },
    create: { fullName: repoKey },
    update: {},
  });
  await prisma.userRepository.upsert({
    where: { userId_repositoryId: { userId, repositoryId: repository.id } },
    create: { userId, repositoryId: repository.id },
    update: {},
  });
  return repository;
}

/** The user's sidebar repos, oldest first, with their indexing status. */
export async function listReposForUser(userId) {
  const rows = await prisma.userRepository.findMany({
    where: { userId },
    orderBy: { addedAt: "asc" },
    select: {
      repository: {
        select: { fullName: true, status: true, stage: true, error: true, indexedAt: true, updatedAt: true },
      },
    },
  });
  return rows.map(({ repository }) => ({ repo: repository.fullName, ...repositoryStatus(repository) }));
}

/** Remove a repo from the user's sidebar and delete their chats about it. The index stays for other users. */
export async function removeRepoForUser(userId, repoKey) {
  const repository = await prisma.repository.findUnique({ where: { fullName: repoKey }, select: { id: true } });
  if (!repository) return;
  await prisma.$transaction([
    prisma.conversation.deleteMany({ where: { userId, repositoryId: repository.id } }),
    prisma.userRepository.deleteMany({ where: { userId, repositoryId: repository.id } }),
  ]);
}

/** The user's most recent conversation for a repo, or null. */
async function latestConversation(userId, repositoryId) {
  return prisma.conversation.findFirst({
    where: { userId, repositoryId },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
}

/** Messages of the user's current conversation for a repo, oldest first. */
export async function getHistory(userId, repoKey) {
  const repository = await prisma.repository.findUnique({ where: { fullName: repoKey }, select: { id: true } });
  if (!repository) return [];
  const conversation = await latestConversation(userId, repository.id);
  if (!conversation) return [];
  return prisma.message.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, role: true, content: true, sources: true, error: true, createdAt: true },
  });
}

/** Delete the user's chats for a repo ("clear chat"). */
export async function clearHistory(userId, repoKey) {
  const repository = await prisma.repository.findUnique({ where: { fullName: repoKey }, select: { id: true } });
  if (!repository) return;
  await prisma.conversation.deleteMany({ where: { userId, repositoryId: repository.id } });
}

/**
 * Save the user's question to their current conversation for the repo
 * (creating one if needed). Returns the conversation id for saveAnswer.
 */
export async function saveQuestion(userId, repoKey, question) {
  const repository = await addRepoForUser(userId, repoKey);
  const existing = await latestConversation(userId, repository.id);
  const conversationId =
    existing?.id ??
    (
      await prisma.conversation.create({
        data: { userId, repositoryId: repository.id, title: question.slice(0, TITLE_MAX) },
        select: { id: true },
      })
    ).id;

  await prisma.message.create({ data: { conversationId, role: "user", content: question } });
  return conversationId;
}

/** Save the assistant's answer (or its error) and bump the conversation. */
export async function saveAnswer(conversationId, { content = "", sources = [], error = null }) {
  await prisma.$transaction([
    prisma.message.create({
      data: { conversationId, role: "assistant", content, sources, error },
    }),
    prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } }),
  ]);
}
