import { createAuthClient } from "better-auth/react";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8001"
).replace(/\/+$/, "");

export const authClient = createAuthClient({ baseURL: API_BASE_URL });

export const { useSession, signOut } = authClient;

export function signInWithGitHub() {
  return authClient.signIn.social({
    provider: "github",
    callbackURL: window.location.origin,
  });
}

export function signInWithEmail({ email, password }) {
  return authClient.signIn.email({ email, password });
}

export function signUpWithEmail({ name, email, password }) {
  return authClient.signUp.email({ name, email, password });
}
