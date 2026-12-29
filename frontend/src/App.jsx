import { useCallback, useEffect, useState } from "react";
import { useSession } from "./lib/auth-client.js";

import LoginHero from "./components/auth/LoginHero.jsx";
import Header from "./components/layout/Header.jsx";
import Sidebar from "./components/layout/Sidebar.jsx";
import ChatContainer from "./components/chat/ChatContainer.jsx";
import ChatInput from "./components/chat/ChatInput.jsx";
import IndexRepoModal from "./components/repo/IndexRepoModal.jsx";

import { askQuestionStream, getIndexStatus, getSuggestions } from "./services/api.js";

const STORAGE_PREFIX = "gitwiki:workspace";

function storageKey(userId) {
  return `${STORAGE_PREFIX}:${userId}`;
}

function readWorkspace(userId) {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return { repos: [], activeRepo: null };
    const parsed = JSON.parse(raw);
    return {
      repos: Array.isArray(parsed.repos) ? parsed.repos : [],
      activeRepo: parsed.activeRepo ?? null,
    };
  } catch {
    return { repos: [], activeRepo: null };
  }
}

function Workspace({ user }) {
  const userId = user?.id ?? "anonymous";

  const [repos, setRepos] = useState(() => readWorkspace(userId).repos);
  const [activeRepo, setActiveRepo] = useState(() => {
    const data = readWorkspace(userId);
    return data.activeRepo ?? data.repos[0] ?? null;
  });
  const [messagesByRepo, setMessagesByRepo] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [showIndexModal, setShowIndexModal] = useState(false);
  // repo -> { status: "indexing" | "failed", stage?, error? }; absent = ready
  const [indexState, setIndexState] = useState({});

  const indexingKey = Object.keys(indexState)
    .filter((r) => indexState[r].status === "indexing")
    .sort()
    .join("|");

  // Poll the backend while any repo is indexing. On reload, a repo that was
  // mid-index is re-checked here once the user's repos are known.
  useEffect(() => {
    if (!indexingKey) return undefined;
    const controller = new AbortController();
    const repoList = indexingKey.split("|");

    const tick = async () => {
      for (const repo of repoList) {
        try {
          const info = await getIndexStatus(repo, controller.signal);
          setIndexState((prev) => {
            if (prev[repo]?.status !== "indexing") return prev;
            if (info.status === "indexing") {
              return prev[repo].stage === info.stage
                ? prev
                : { ...prev, [repo]: { status: "indexing", stage: info.stage } };
            }
            const next = { ...prev };
            if (info.status === "failed") {
              next[repo] = { status: "failed", error: info.error };
            } else {
              delete next[repo]; // ready (or unknown after a server restart)
            }
            return next;
          });
        } catch {
          /* transient network error — try again on the next tick */
        }
      }
    };

    const id = window.setInterval(tick, 2000);
    tick();
    return () => {
      controller.abort();
      window.clearInterval(id);
    };
  }, [indexingKey]);

  // After a page reload, find out if any saved repo is still indexing
  useEffect(() => {
    let cancelled = false;
    repos.forEach(async (repo) => {
      try {
        const info = await getIndexStatus(repo);
        if (cancelled || info.status !== "indexing") return;
        setIndexState((prev) => ({
          ...prev,
          [repo]: { status: "indexing", stage: info.stage },
        }));
      } catch {
        /* backend unreachable — ignore */
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeIndex = activeRepo ? indexState[activeRepo] : undefined;
  const isActiveIndexing = activeIndex?.status === "indexing";

  // repo -> string[] (generated) | "loading" | "failed"
  const [suggestionsByRepo, setSuggestionsByRepo] = useState({});
  const suggestionsState = activeRepo ? suggestionsByRepo[activeRepo] : undefined;

  // Generate project-specific starter questions once the repo is ready
  useEffect(() => {
    if (!activeRepo || isActiveIndexing || activeIndex?.status === "failed") return;
    if (suggestionsState !== undefined) return;

    // No abort on cleanup: setting "loading" below re-runs this effect, and
    // results are keyed by repo so a late response is always safe to store.
    const repo = activeRepo;
    setSuggestionsByRepo((prev) => ({ ...prev, [repo]: "loading" }));
    getSuggestions(repo)
      .then((list) =>
        setSuggestionsByRepo((prev) => ({
          ...prev,
          [repo]: list.length ? list : "failed",
        })),
      )
      .catch(() =>
        setSuggestionsByRepo((prev) => ({ ...prev, [repo]: "failed" })),
      );
  }, [activeRepo, isActiveIndexing, activeIndex?.status, suggestionsState]);

  const messages = activeRepo ? (messagesByRepo[activeRepo] ?? []) : [];

  // Persist the per-user workspace in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey(userId),
        JSON.stringify({ repos, activeRepo }),
      );
    } catch {
      /* storage unavailable — state still works in memory */
    }
  }, [userId, repos, activeRepo]);

  const handleIndexSuccess = useCallback((repo) => {
    setRepos((prev) => (prev.includes(repo) ? prev : [...prev, repo]));
    setIndexState((prev) => ({
      ...prev,
      [repo]: { status: "indexing", stage: "queued" },
    }));
    setSuggestionsByRepo((prev) => {
      const rest = { ...prev };
      delete rest[repo];
      return rest;
    });
    setActiveRepo(repo);
    setShowIndexModal(false);
  }, []);

  const handleDeleteRepo = useCallback(
    (repo) => {
      const next = repos.filter((r) => r !== repo);
      setRepos(next);
      if (activeRepo === repo) setActiveRepo(next[0] ?? null);
      setMessagesByRepo((prev) => {
        const rest = { ...prev };
        delete rest[repo];
        return rest;
      });
    },
    [repos, activeRepo],
  );

  const handleAsk = useCallback(
    async (question) => {
      const text = question.trim();
      if (!text || !activeRepo || isLoading || isActiveIndexing) return;

      const userMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
      };
      const assistantPlaceholder = {
        id: crypto.randomUUID(),
        role: "assistant",
        streaming: true,
      };

      setMessagesByRepo((prev) => ({
        ...prev,
        [activeRepo]: [
          ...(prev[activeRepo] ?? []),
          userMessage,
          assistantPlaceholder,
        ],
      }));
      setIsLoading(true);

      const patchAssistant = (patch) =>
        setMessagesByRepo((prev) => ({
          ...prev,
          [activeRepo]: (prev[activeRepo] ?? []).map((m) =>
            m.id === assistantPlaceholder.id
              ? typeof patch === "function"
                ? patch(m)
                : { ...m, ...patch }
              : m,
          ),
        }));

      try {
        const result = await askQuestionStream({
          repo: activeRepo,
          question: text,
          onSources: (sources) => patchAssistant({ sources }),
          onToken: (token) =>
            patchAssistant((m) => ({
              ...m,
              content: (m.content ?? "") + token,
            })),
        });
        patchAssistant({
          streaming: false,
          content: result.answer,
          sources: result.sources,
        });
      } catch (err) {
        setMessagesByRepo((prev) => ({
          ...prev,
          [activeRepo]: (prev[activeRepo] ?? []).map((m) =>
            m.id === assistantPlaceholder.id
              ? {
                  ...m,
                  streaming: false,
                  error:
                    err?.message ||
                    "Something went wrong while contacting the backend.",
                }
              : m,
          ),
        }));
      } finally {
        setIsLoading(false);
      }
    },
    [activeRepo, isLoading, isActiveIndexing],
  );

  return (
    <div className="bg-canvas flex h-full overflow-hidden">
      {/* Sidebar — desktop */}
      <div className="hidden md:flex">
        <Sidebar
          repos={repos}
          activeRepo={activeRepo}
          indexState={indexState}
          onSelect={setActiveRepo}
          onDelete={handleDeleteRepo}
          onOpenIndex={() => setShowIndexModal(true)}
        />
      </div>

      {/* Main workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          activeRepo={activeRepo}
          onOpenIndex={() => setShowIndexModal(true)}
        />
        <ChatContainer
          messages={messages}
          isLoading={isLoading}
          activeRepo={activeRepo}
          indexInfo={activeIndex}
          suggestions={suggestionsState}
          onRetryIndex={() => setShowIndexModal(true)}
          onAsk={handleAsk}
          onOpenIndex={() => setShowIndexModal(true)}
        />
        <ChatInput
          onSubmit={handleAsk}
          loading={isLoading}
          hasRepo={Boolean(activeRepo)}
          activeRepo={activeRepo}
          indexing={isActiveIndexing}
        />
      </div>

      <IndexRepoModal
        key={showIndexModal ? "open" : "closed"}
        open={showIndexModal}
        onClose={() => setShowIndexModal(false)}
        onSuccess={handleIndexSuccess}
      />
    </div>
  );
}

export default function App() {
  const { data: session, isPending } = useSession();

  if (isPending) {
    return (
      <div className="bg-canvas flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-line border-t-accent" />
          <p className="text-text-faint text-sm">Loading workspace…</p>
        </div>
      </div>
    );
  }

  if (!session?.user) return <LoginHero />;

  return <Workspace key={session.user.id} user={session.user} />;
}
