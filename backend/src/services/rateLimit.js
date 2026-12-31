// Daily limits on the API calls that cost money (questions and indexing runs).
// Counters live in Neon (`usage_counter`), so they hold across restarts and
// multiple server instances. Days roll over at midnight UTC.
import { prisma } from "../lib/prisma.js";

export const USER_DAILY_LIMIT = Number(process.env.RATE_LIMIT_USER_DAILY ?? 5);
export const GLOBAL_DAILY_LIMIT = Number(process.env.RATE_LIMIT_GLOBAL_DAILY ?? 20);

const GLOBAL_SCOPE = "global";
const userScope = (userId) => `user:${userId}`;

function today() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD in UTC
}

function nextResetAt() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

export class RateLimitError extends Error {
  constructor(scope) {
    super(
      scope === "user"
        ? `You've used all ${USER_DAILY_LIMIT} requests for today. Your limit resets at midnight UTC.`
        : `The app has reached its limit of ${GLOBAL_DAILY_LIMIT} requests for today. Please try again after midnight UTC.`,
    );
    this.name = "RateLimitError";
    this.status = 429;
    this.scope = scope;
    this.resetAt = nextResetAt();
  }
}

// Adds 1 to a counter unless it is already at `limit`. Returns the new count, or null if full.
async function incrementIfBelow(tx, day, scope, limit) {
  const rows = await tx.$queryRaw`
    INSERT INTO usage_counter (day, scope, count, "updatedAt")
    VALUES (${day}::date, ${scope}, 1, now())
    ON CONFLICT (day, scope) DO UPDATE
      SET count = usage_counter.count + 1, "updatedAt" = now()
      WHERE usage_counter.count < ${limit}
    RETURNING count`;
  return rows.length ? rows[0].count : null;
}

/**
 * Use one request from both the user's and the global daily allowance.
 * Throws RateLimitError (status 429) if either is used up; nothing is counted then.
 * Returns a `refund` function to give the request back if it failed before doing real work.
 */
export async function consumeQuota(userId) {
  const day = today();
  if (USER_DAILY_LIMIT <= 0) throw new RateLimitError("user");
  if (GLOBAL_DAILY_LIMIT <= 0) throw new RateLimitError("global");

  // One transaction: if the global limit is hit, the user's increment is rolled back too.
  await prisma.$transaction(async (tx) => {
    if ((await incrementIfBelow(tx, day, userScope(userId), USER_DAILY_LIMIT)) === null) {
      throw new RateLimitError("user");
    }
    if ((await incrementIfBelow(tx, day, GLOBAL_SCOPE, GLOBAL_DAILY_LIMIT)) === null) {
      throw new RateLimitError("global");
    }
  });

  let refunded = false;
  return async function refund() {
    if (refunded) return;
    refunded = true;
    await prisma.usageCounter
      .updateMany({
        where: { day: new Date(day), scope: { in: [userScope(userId), GLOBAL_SCOPE] }, count: { gt: 0 } },
        data: { count: { decrement: 1 } },
      })
      .catch((err) => console.error("Failed to refund quota:", err));
  };
}

/** Today's usage for the user and for everyone. */
export async function getUsage(userId) {
  const day = new Date(today());
  const rows = await prisma.usageCounter.findMany({
    where: { day, scope: { in: [userScope(userId), GLOBAL_SCOPE] } },
    select: { scope: true, count: true },
  });
  const used = (scope) => rows.find((r) => r.scope === scope)?.count ?? 0;
  const userUsed = used(userScope(userId));
  const globalUsed = used(GLOBAL_SCOPE);
  return {
    user: { used: userUsed, limit: USER_DAILY_LIMIT },
    global: { used: globalUsed, limit: GLOBAL_DAILY_LIMIT },
    // What this user can actually still do today
    remaining: Math.max(0, Math.min(USER_DAILY_LIMIT - userUsed, GLOBAL_DAILY_LIMIT - globalUsed)),
    resetAt: nextResetAt(),
  };
}

/** Send a RateLimitError as a 429 response. */
export function sendRateLimited(res, err) {
  res.set("Retry-After", String(Math.max(1, Math.ceil((Date.parse(err.resetAt) - Date.now()) / 1000))));
  return res.status(429).json({ error: err.message, scope: err.scope, resetAt: err.resetAt });
}
