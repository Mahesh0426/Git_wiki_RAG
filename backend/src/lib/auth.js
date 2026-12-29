import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { fromNodeHeaders } from "better-auth/node";

export const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || `http://localhost:${process.env.PORT || 8001}`,
  secret: process.env.BETTER_AUTH_SECRET,
  // Local SQLite file for now. To move to Neon + Prisma later, replace with:
  //   database: prismaAdapter(prisma, { provider: "postgresql" }),
  database: new DatabaseSync(process.env.AUTH_DB_PATH || "auth.db"),
  trustedOrigins: [FRONTEND_URL],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },
  // GitHub login turns on only once its OAuth keys are in .env
  socialProviders:
    process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
      ? {
          github: {
            clientId: process.env.GITHUB_CLIENT_ID,
            clientSecret: process.env.GITHUB_CLIENT_SECRET,
          },
        }
      : {},
});

// Rejects requests without a valid session; puts the user on req.user.
export async function requireAuth(req, res, next) {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) return res.status(401).json({ error: "Not signed in" });
    req.user = session.user;
    req.session = session.session;
    return next();
  } catch (err) {
    return next(err);
  }
}
