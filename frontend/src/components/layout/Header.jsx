import { BookOpen, Gauge, GitBranch, LogOut, Plus } from "lucide-react";
import { signOut, useSession } from "../../lib/auth-client.js";

function formatReset(resetAt) {
  try {
    return new Date(resetAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "midnight UTC";
  }
}

function UsagePill({ usage }) {
  if (!usage) return null;
  const { remaining, user, global, resetAt } = usage;
  const appFull = global.used >= global.limit;
  const tone =
    remaining === 0
      ? "border-red-500/40 bg-red-500/10 text-red-300"
      : remaining <= 1
        ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
        : "border-line bg-canvas text-text-faint";
  const title =
    `You: ${user.used} of ${user.limit} used today. ` +
    `Everyone: ${global.used} of ${global.limit} used today. ` +
    `Resets at ${formatReset(resetAt)}.`;

  return (
    <span
      title={title}
      className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline-flex ${tone}`}
    >
      <Gauge size={12} aria-hidden="true" />
      {remaining === 0
        ? appFull && user.used < user.limit
          ? "Daily app limit reached"
          : "No requests left today"
        : `${remaining} request${remaining === 1 ? "" : "s"} left today`}
    </span>
  );
}

export default function Header({ activeRepo, usage, onOpenIndex }) {
  const { data: session } = useSession();
  const user = session?.user;
  const displayName = user?.name || "developer";
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <header className="border-line relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-panel/90 px-4 backdrop-blur sm:px-5">
      {/* Brand */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md shadow-violet-500/25">
          <BookOpen size={16} aria-hidden="true" />
        </div>
        <div className="hidden min-w-0 flex-col leading-tight sm:flex">
          <span className="text-text-primary truncate text-sm font-semibold tracking-tight">
            GitWiki <span className="text-accent">RAG</span>
          </span>
          <span className="text-text-faint truncate text-[11px]">
            Chat with any GitHub repo
          </span>
        </div>
        <span className="text-text-faint hidden md:inline">/</span>

        {/* Active repo badge */}
        {activeRepo ? (
          <a
            href={`https://github.com/${activeRepo}`}
            target="_blank"
            rel="noreferrer noopener"
            title={`Open ${activeRepo} on GitHub`}
            className="bg-accent-soft border-accent/30 hover:bg-accent/20 focus-visible:ring-accent group inline-flex min-w-0 max-w-[180px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-panel"
          >
            <GitBranch size={13} className="shrink-0" aria-hidden="true" />
            <span className="truncate font-mono">{activeRepo}</span>
          </a>
        ) : (
          <span className="text-text-faint hidden rounded-full border border-dashed border-line px-3 py-1.5 text-xs md:inline-flex">
            No active repository
          </span>
        )}
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <UsagePill usage={usage} />
        <button
          type="button"
          onClick={onOpenIndex}
          className="bg-accent hover:bg-accent-hover focus-visible:ring-accent inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold text-white shadow-md shadow-violet-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-panel"
        >
          <Plus size={16} aria-hidden="true" />
          <span className="hidden sm:inline">Index New Repo</span>
          <span className="sm:hidden">Index</span>
        </button>

        <div className="flex items-center gap-2 rounded-full border border-line bg-canvas py-1 pl-3 pr-1">
          <div className="hidden flex-col items-end leading-tight lg:flex">
            <span className="text-text-primary max-w-[120px] truncate text-xs font-semibold">
              {displayName}
            </span>
            <span className="text-text-faint max-w-[120px] truncate text-[10px]">
              {user?.email ?? "github"}
            </span>
          </div>
          {user?.image ? (
            <img
              src={user.image}
              alt=""
              className="h-7 w-7 rounded-full border border-line object-cover"
            />
          ) : (
            <span className="bg-accent-soft text-accent flex h-7 w-7 items-center justify-center rounded-full border border-line text-xs font-semibold">
              {initial}
            </span>
          )}
          <button
            type="button"
            onClick={() => signOut()}
            title="Sign out"
            aria-label="Sign out"
            className="text-text-faint hover:text-text-primary focus-visible:ring-accent flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-panel focus-visible:outline-none focus-visible:ring-2"
          >
            <LogOut size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}