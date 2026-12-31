import { useCallback, useEffect, useState } from "react";
import { useSession } from "./lib/auth-client.js";

import LoginHero from "./components/auth/LoginHero.jsx";
import Header from "./components/layout/Header.jsx";
import Sidebar from "./components/layout/Sidebar.jsx";
import ChatContainer from "./components/chat/ChatContainer.jsx";
import ChatInput from "./components/chat/ChatInput.jsx";
import IndexRepoModal from "./components/repo/IndexRepoModal.jsx";

import {
  askQuestionStream,
  getChatHistory,
  getIndexStatus,
  getSuggestions,
  getUsage,
  listRepos,
  removeRepo,
} from "./services/api.js";

const STORAGE_PREFIX = "gitwiki:workspace";

function storageKey(userId) {
  return `${STORAGE_PREFIX}:${userId}`;
}

// Only the last-opened repo is kept in the browser; repos and chats live in the database.
function readActiveRepo(userId) {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    return raw ? (JSON.parse(raw).activeRepo ?? null) : null;
  } catch {
    return null;
  }
}

function LoadingScreen({ label }) {
  return (
    <div className="bg-canvas flex h-full items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-line border-t-accent" />
        <p className="text-text-faint text-sm">{label}</p>
      </div>
    </div>
  );
}

function Workspace({ user }) {
  const userId = user?.id ?? "anonymous";

  const [repos, setRepos] = useState([]);
  const [reposLoaded, setReposLoaded] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [activeRepo, setActiveRepo] = useState(() => readActiveRepo(userId));
  const [usage, setUsage] = useState(null);
  const refreshUsage = useCallback(() => {
    getUsage()
      .then(setUsage)
      .catch(() => {
        /* usage display is optional */
      });
  }, []);
  useEffect(refreshUsage, [refreshUsage]);

  // repo -> messages; absent = history not loaded yet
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

  // Load the user's repos (and any in-progress or failed indexing) from the server
  useEffect(() => {
    const controller = new AbortController();
    listRepos(controller.signal)
      .then((list) => {
        const names = list.map((r) => r.repo);
        setRepos(names);
        setIndexState(
          Object.fromEntries(
            list
              .filter((r) => r.status === "indexing" || r.status === "failed")
              .map((r) => [
                r.repo,
                r.status === "indexing"
                  ? { status: "indexing", stage: r.stage }
                  : { status: "failed", error: r.error },
              ]),
          ),
        );
        setActiveRepo((prev) => (prev && names.includes(prev) ? prev : (names[0] ?? null)));
        setReposLoaded(true);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLoadError(err?.message || "Could not load your workspace.");
        setReposLoaded(true);
      });
    return () => controller.abort();
  }, []);

  // Load saved chat history the first time a repo is opened
  const historyLoaded = !activeRepo || messagesByRepo[activeRepo] !== undefined;
  useEffect(() => {
    if (!activeRepo || historyLoaded) return undefined;
    const repo = activeRepo;
    const controller = new AbortController();
    const store = (messages) =>
      setMessagesByRepo((prev) => (prev[repo] !== undefined ? prev : { ...prev, [repo]: messages }));
    getChatHistory(repo, controller.signal)
      .then(store)
      .catch(() => {
        if (!controller.signal.aborted) store([]);
      });
    return () => controller.abort();
  }, [activeRepo, historyLoaded]);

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

  // Remember the last-opened repo in this browser
  useEffect(() => {
    if (!reposLoaded) return;
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify({ activeRepo }));
    } catch {
      /* storage unavailable — state still works in memory */
    }
  }, [userId, activeRepo, reposLoaded]);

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
    refreshUsage();
  }, [refreshUsage]);

  const handleDeleteRepo = useCallback(
    (repo) => {
      const previous = repos;
      const next = repos.filter((r) => r !== repo);
      setRepos(next);
      if (activeRepo === repo) setActiveRepo(next[0] ?? null);
      setMessagesByRepo((prev) => {
        const rest = { ...prev };
        delete rest[repo];
        return rest;
      });
      removeRepo(repo).catch((err) => {
        console.error("Failed to remove repo:", err);
        setRepos(previous); // put it back so the sidebar matches the server
      });
    },
    [repos, activeRepo],
  );

  const handleAsk = useCallback(
    async (question) => {
      const text = question.trim();
      if (!text || !activeRepo || isLoading || isActiveIndexing || !historyLoaded) return;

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
        refreshUsage();
      }
    },
    [activeRepo, isLoading, isActiveIndexing, historyLoaded, refreshUsage],
  );

  if (!reposLoaded) return <LoadingScreen label="Loading workspace…" />;

  if (loadError) {
    return (
      <div className="bg-canvas flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-text-primary text-sm">{loadError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="bg-accent hover:bg-accent-hover rounded-lg px-4 py-2 text-sm font-semibold text-white"
        >
          Try again
        </button>
      </div>
    );
  }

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
          usage={usage}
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
          loading={isLoading || !historyLoaded}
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

  if (isPending) return <LoadingScreen label="Loading workspace…" />;

  if (!session?.user) return <LoginHero />;

  return <Workspace key={session.user.id} user={session.user} />;
}
