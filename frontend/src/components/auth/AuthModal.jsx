import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { signInWithEmail, signInWithGitHub, signUpWithEmail } from "../../lib/auth-client.js";
import GitHubIcon from "../ui/GitHubIcon.jsx";

const MIN_PASSWORD = 8;

const inputClass =
  "h-11 w-full rounded-xl border border-[#3a3a41] bg-[#18181b] px-3.5 text-[14px] text-[#e8e5de] placeholder:text-[#6f6b64] transition-colors focus:border-[#e3b36f] focus:outline-none";

export default function AuthModal({ mode, onModeChange, onClose }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const firstInput = useRef(null);

  const isSignUp = mode === "signUp";

  useEffect(() => {
    firstInput.current?.focus();
  }, [mode]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const switchMode = (next) => {
    setError("");
    onModeChange(next);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (isSignUp && password.length < MIN_PASSWORD) {
      setError(`Password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }

    setBusy(true);
    try {
      const { error: authError } = isSignUp
        ? await signUpWithEmail({ name: name.trim(), email: email.trim(), password })
        : await signInWithEmail({ email: email.trim(), password });

      if (authError) {
        setError(authError.message || "Something went wrong. Please try again.");
        return;
      }
      // On success the session updates and the app switches to the workspace.
    } catch {
      setError("Could not reach the server. Is the backend running?");
    } finally {
      setBusy(false);
    }
  };

  const handleGitHub = async () => {
    setError("");
    setBusy(true);
    try {
      const { error: authError } = (await signInWithGitHub()) ?? {};
      // On success the browser is redirected to GitHub, so we only get here on failure.
      if (authError) {
        setError(
          authError.status === 404 || /provider/i.test(authError.message || "")
            ? "GitHub sign-in isn't set up yet. Use email and password for now."
            : authError.message || "GitHub sign-in failed. Please try again.",
        );
        setBusy(false);
      }
    } catch {
      setError("Could not reach the server. Is the backend running?");
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        className="relative w-full max-w-sm rounded-2xl border border-[#2e2e34] bg-[#202024] p-7 text-[#e8e5de] shadow-[0_24px_80px_rgba(0,0,0,0.55)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full text-[#8a867e] transition-colors hover:bg-[#2a2a2f] hover:text-[#e8e5de]"
        >
          <X size={16} aria-hidden="true" />
        </button>

        <h2 id="auth-title" className="text-xl font-medium tracking-tight">
          {isSignUp ? "Create your account" : "Welcome back"}
        </h2>
        <p className="mt-1.5 text-[13px] text-[#b4b0a8]">
          {isSignUp ? "Sign up with your email and a password." : "Sign in with your email and password."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-3.5" noValidate>
          {isSignUp && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-[#b4b0a8]">Name</span>
              <input
                ref={firstInput}
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ada Lovelace"
                className={inputClass}
              />
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-[#b4b0a8]">Email</span>
            <input
              ref={isSignUp ? undefined : firstInput}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
              className={inputClass}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-[#b4b0a8]">Password</span>
            <input
              type="password"
              autoComplete={isSignUp ? "new-password" : "current-password"}
              required
              minLength={isSignUp ? MIN_PASSWORD : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSignUp ? `At least ${MIN_PASSWORD} characters` : "Your password"}
              className={inputClass}
            />
          </label>

          {error && (
            <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !email || !password || (isSignUp && !name.trim())}
            className="mt-1 h-11 rounded-full bg-gradient-to-b from-[#efc58a] to-[#d9a65c] text-sm font-medium text-[#1f1a12] shadow-[0_1px_0_rgba(255,255,255,0.35)_inset,0_8px_24px_-8px_rgba(227,179,111,0.55)] transition-all hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
          >
            {busy ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3 text-[11px] tracking-wide text-[#6f6b64] uppercase">
          <span className="h-px flex-1 bg-[#2e2e34]" />
          or
          <span className="h-px flex-1 bg-[#2e2e34]" />
        </div>

        <button
          type="button"
          onClick={handleGitHub}
          disabled={busy}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#3a3a41] bg-[#18181b] text-sm font-medium text-[#e8e5de] transition-colors hover:border-[#4a4a52] hover:bg-[#26262b] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <GitHubIcon size={16} />
          Continue with GitHub
        </button>

        <p className="mt-5 text-center text-[13px] text-[#8a867e]">
          {isSignUp ? "Already have an account? " : "New here? "}
          <button
            type="button"
            onClick={() => switchMode(isSignUp ? "signIn" : "signUp")}
            className="font-medium text-[#e3b36f] hover:underline"
          >
            {isSignUp ? "Sign in" : "Create an account"}
          </button>
        </p>
      </div>
    </div>
  );
}
