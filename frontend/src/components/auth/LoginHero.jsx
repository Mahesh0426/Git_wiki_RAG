import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import AuthModal from "./AuthModal.jsx";
import {
  ArrowUpRight,
  CornerDownLeft,
  FileCode2,
  Folder,
  GitBranch,
  Layers,
  Quote,
  ShieldCheck,
} from "lucide-react";

// Lets any CTA on the page open the sign-in / sign-up dialog.
const AuthDialogContext = createContext(() => {});

/* Warm charcoal palette, scoped to the landing page. */
const C = {
  bg: "bg-[#18181b]",
  line: "border-[#2e2e34]",
  lineStrong: "border-[#3a3a41]",
  surface: "bg-[#202024]",
  text: "text-[#e8e5de]",
  dim: "text-[#b4b0a8]",
  faint: "text-[#8a867e]",
  amber: "text-[#e3b36f]",
};

const STACK = ["React", "Vite", "Express", "Inngest", "Pinecone", "OpenAI", "LangChain", "Better Auth", "Tailwind"];

const STEPS = [
  { n: "01", title: "Point it at a repo", body: "Paste owner/repo or a GitHub URL. Files are fetched from the default branch." },
  { n: "02", title: "It reads everything", body: "Source is chunked, embedded and stored in Pinecone, one namespace per repository." },
  { n: "03", title: "Ask in plain English", body: "Your question pulls the closest chunks. The answer is written from them and cites them." },
];

const ANSWER_PARTS = [
  "The index is opened once in ",
  { code: "vectorStore.js" },
  " [1]. Documents are split by ",
  { code: "chunking.js" },
  " [2] and upserted in batches, using the repository name as the namespace.",
];
const ANSWER_LENGTH = ANSWER_PARTS.reduce((n, p) => n + (typeof p === "string" ? p.length : p.code.length), 0);

let offset = 0;
const ANSWER_SEGMENTS = ANSWER_PARTS.map((part) => {
  const text = typeof part === "string" ? part : part.code;
  const seg = { text, code: typeof part !== "string", start: offset };
  offset += text.length;
  return seg;
});

const LOG = [
  ["fetch", "owner/repo", "default branch"],
  ["read", "source files", "skipping binaries"],
  ["chunk", "split by structure", "overlap kept"],
  ["embed", "vectors created", ""],
  ["upsert", "namespace = owner/repo", "batched"],
  ["done", "ready to chat", ""],
];

/* ---------- helpers ---------- */

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Reveal({ children, delay = 0, className = "" }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} style={{ "--d": `${delay}ms` }} className={`lp-reveal ${shown ? "is-in" : ""} ${className}`}>
      {children}
    </div>
  );
}

function SpotCard({ children, className = "" }) {
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - r.top}px`);
  };
  return (
    <div
      onMouseMove={onMove}
      className={`lp-spot overflow-hidden rounded-2xl border ${C.line} ${className}`}
    >
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

function Label({ children }) {
  return (
    <p className={`font-mono text-[11px] uppercase tracking-[0.18em] ${C.amber}`}>{children}</p>
  );
}

function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={`flex h-7 w-7 items-center justify-center rounded-lg border ${C.lineStrong} bg-gradient-to-b from-[#34343b] to-[#26262b] font-mono text-[11px] font-semibold ${C.text} shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]`}
        aria-hidden="true"
      >
        gw
      </span>
      <span className={`text-[15px] font-semibold tracking-tight ${C.text}`}>GitWiki</span>
    </div>
  );
}

function SignInCta({ size = "md", mode = "signIn", children }) {
  const openAuth = useContext(AuthDialogContext);
  const sizing = size === "lg" ? "h-12 px-6 text-sm" : "h-9 px-3.5 text-[13px]";
  return (
    <button
      type="button"
      onClick={() => openAuth(mode)}
      className={`${sizing} group inline-flex items-center gap-2 rounded-full bg-gradient-to-b from-[#efc58a] to-[#d9a65c] font-medium text-[#1f1a12] shadow-[0_1px_0_rgba(255,255,255,0.35)_inset,0_8px_24px_-8px_rgba(227,179,111,0.55)] transition-all hover:-translate-y-px hover:shadow-[0_1px_0_rgba(255,255,255,0.4)_inset,0_12px_28px_-8px_rgba(227,179,111,0.7)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e3b36f]`}
    >
      {children}
      <ArrowUpRight size={size === "lg" ? 16 : 14} aria-hidden="true" />
    </button>
  );
}

/* ---------- product shot ---------- */

function ProductShot() {
  const [reduced] = useState(prefersReducedMotion);
  const [count, setCount] = useState(() => (prefersReducedMotion() ? ANSWER_LENGTH : 0));

  useEffect(() => {
    if (reduced) return;
    let i = 0;
    let timer;
    const start = setTimeout(() => {
      timer = setInterval(() => {
        i += 1;
        setCount(i);
        if (i >= ANSWER_LENGTH) clearInterval(timer);
      }, 22);
    }, 900);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
    };
  }, [reduced]);

  const done = count >= ANSWER_LENGTH;
  const rendered = ANSWER_SEGMENTS.map((seg, idx) => {
    const shown = seg.text.slice(0, Math.max(0, count - seg.start));
    if (!shown) return null;
    return seg.code ? (
      <code key={idx} className={`rounded-md bg-[#2d2d33] px-1.5 py-0.5 font-mono text-[12.5px] ${C.text}`}>
        {shown}
      </code>
    ) : (
      <span key={idx}>{shown}</span>
    );
  });

  return (
    <div className="relative">
      {/* floating citation card */}
      <div
        className={`lp-float absolute -right-3 -bottom-8 z-20 hidden w-60 rounded-xl border ${C.lineStrong} bg-[#26262b]/95 p-3.5 shadow-[0_20px_40px_-12px_rgba(0,0,0,0.6)] backdrop-blur lg:block`}
      >
        <p className={`font-mono text-[10px] uppercase tracking-[0.16em] ${C.faint}`}>Source [1]</p>
        <p className={`mt-1 truncate font-mono text-[12px] ${C.text}`}>services/vectorStore.js</p>
        <div className={`mt-2.5 space-y-1 font-mono text-[11px] ${C.faint}`}>
          <p><span className="mr-3 opacity-60">12</span>const ns = index</p>
          <p className="rounded bg-[#e3b36f]/10 text-[#e3b36f]"><span className="mr-3 opacity-60">13</span>  .namespace(repo);</p>
        </div>
      </div>

      <div
        className={`overflow-hidden rounded-2xl border ${C.lineStrong} bg-[#202024] shadow-[0_40px_100px_-30px_rgba(0,0,0,0.7),0_0_0_1px_rgba(255,255,255,0.03)_inset]`}
        role="img"
        aria-label="Example GitWiki session: a question about vector store configuration, answered with citations to source files"
      >
        <div className={`flex items-center gap-3 border-b ${C.line} bg-[#232328] px-4 py-3`}>
          <div className="flex gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#3a3a41]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#3a3a41]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#3a3a41]" />
          </div>
          <span className={`mx-auto inline-flex items-center gap-2 font-mono text-[11px] ${C.dim}`}>
            <GitBranch size={12} aria-hidden="true" /> Mahesh0426/Git_wiki_RAG
          </span>
          <span className="w-10" />
        </div>

        <div className="grid md:grid-cols-[200px_1fr]">
          <aside className={`hidden border-r ${C.line} p-3 md:block`}>
            <p className={`mb-2 px-2 font-mono text-[10px] uppercase tracking-[0.16em] ${C.faint}`}>Indexed</p>
            <ul className="space-y-0.5 font-mono text-[12px]">
              <li className={`flex items-center gap-2 px-2 py-1 ${C.faint}`}>
                <Folder size={12} aria-hidden="true" /> backend/src
              </li>
              {["vectorStore.js", "chunking.js", "search.js", "inngest.js"].map((f, i) => (
                <li
                  key={f}
                  className={`flex items-center gap-2 rounded-md px-2 py-1 pl-5 ${
                    i === 0 ? `bg-[#2d2d33] ${C.text}` : C.dim
                  }`}
                >
                  <FileCode2 size={12} aria-hidden="true" /> {f}
                </li>
              ))}
            </ul>
          </aside>

          <div className="flex min-w-0 flex-col gap-5 p-5 sm:p-7">
            <div className="flex justify-end">
              <p className={`max-w-[85%] rounded-2xl rounded-br-md bg-[#2d2d33] px-4 py-2.5 text-[14px] leading-relaxed ${C.text}`}>
                How is the Pinecone index configured, and where do the vectors get written?
              </p>
            </div>

            <div>
              <p className={`mb-2 font-mono text-[10px] uppercase tracking-[0.16em] ${C.amber}`}>GitWiki</p>
              <p className={`min-h-[4.5rem] text-[14.5px] leading-[1.75] ${C.dim}`}>
                {rendered}
                {!done && <span className="caret ml-0.5 inline-block h-[14px] w-px translate-y-[2px] bg-[#e3b36f]" />}
              </p>

              <div className={`transition-opacity duration-700 ${done ? "opacity-100" : "opacity-0"}`}>
                <pre className={`mt-4 overflow-x-auto rounded-lg border ${C.line} bg-[#141416] p-4 font-mono text-[12px] leading-[1.8]`}>
                  <code>
                    <span className={C.faint}>{"// vectorStore.js"}</span>
                    {"\n"}
                    <span className="text-[#d6a8ff]">const</span>
                    <span className={C.text}> ns = index.</span>
                    <span className="text-[#8fd0ff]">namespace</span>
                    <span className={C.text}>(repo);</span>
                    {"\n"}
                    <span className="text-[#d6a8ff]">await</span>
                    <span className={C.text}> ns.</span>
                    <span className="text-[#8fd0ff]">upsert</span>
                    <span className={C.text}>(batch);</span>
                  </code>
                </pre>
                <ul className="mt-4 flex flex-wrap gap-2 font-mono text-[11px]">
                  {[
                    ["1", "services/vectorStore.js", "12–38"],
                    ["2", "services/chunking.js", "4–29"],
                  ].map(([id, file, lines]) => (
                    <li key={id} className={`inline-flex items-center gap-2 rounded-full border ${C.line} bg-[#26262b] px-3 py-1.5 ${C.dim}`}>
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#e3b36f]/15 text-[10px] text-[#e3b36f]">
                        {id}
                      </span>
                      {file}
                      <span className={C.faint}>:{lines}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className={`mt-1 flex items-center gap-3 rounded-xl border ${C.lineStrong} bg-[#1b1b1f] px-4 py-3`}>
              <span className={`flex-1 text-[13px] ${C.faint}`}>Ask a follow-up…</span>
              <kbd className={`inline-flex items-center gap-1 rounded-md border ${C.lineStrong} px-1.5 py-0.5 font-mono text-[10px] ${C.faint}`}>
                <CornerDownLeft size={10} aria-hidden="true" /> Enter
              </kbd>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- page ---------- */

export default function LoginHero() {
  const [authMode, setAuthMode] = useState(null); // null | "signIn" | "signUp"
  const closeAuth = useCallback(() => setAuthMode(null), []);

  return (
    <AuthDialogContext.Provider value={setAuthMode}>
    <div className={`${C.bg} ${C.text} lp-grain relative h-full overflow-x-hidden overflow-y-auto antialiased`}>
      {/* nav */}
      <header className="sticky top-0 z-30 px-4 pt-4">
        <div
          className={`mx-auto flex h-14 max-w-5xl items-center justify-between rounded-full border ${C.line} bg-[#202024]/80 pr-2.5 pl-5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.5)] backdrop-blur-xl`}
        >
          <Wordmark />
          <nav className="flex items-center gap-7">
            <a href="#how" className={`hidden text-[13px] ${C.dim} transition-colors hover:text-[#f3f0e9] sm:block`}>
              How it works
            </a>
            <a href="#features" className={`hidden text-[13px] ${C.dim} transition-colors hover:text-[#f3f0e9] sm:block`}>
              Features
            </a>
            <SignInCta>Sign in</SignInCta>
          </nav>
        </div>
      </header>

      <main className="relative">
        {/* hero */}
        <section className="relative isolate px-6 pt-20 pb-24 text-center sm:pt-28">
          <div className="lp-dots absolute inset-x-0 top-0 -z-10 h-[620px]" aria-hidden="true" />
          <div
            className="absolute top-0 left-1/2 -z-10 h-[360px] w-[820px] -translate-x-1/2 rounded-full bg-[#e3b36f]/[0.07] blur-[110px]"
            aria-hidden="true"
          />

          <Reveal>
            <span className={`inline-flex items-center gap-2 rounded-full border ${C.line} bg-[#202024] py-1.5 pr-4 pl-2 text-[12px] ${C.dim}`}>
              <span className="flex items-center gap-1.5 rounded-full bg-[#3fb950]/12 px-2 py-0.5 font-mono text-[10px] text-[#6fd07e]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#3fb950]" aria-hidden="true" /> LIVE
              </span>
              Chat with any GitHub repository
            </span>
          </Reveal>

          <Reveal delay={80}>
            <h1 className="mx-auto mt-8 max-w-4xl text-[52px] leading-[0.98] font-semibold tracking-[-0.035em] sm:text-[88px]">
              Ask the{" "}
              <span className="bg-gradient-to-b from-[#f4d6a4] to-[#d9a65c] bg-clip-text font-serif font-normal tracking-[-0.02em] text-transparent italic">
                codebase.
              </span>
            </h1>
          </Reveal>

          <Reveal delay={160}>
            <p className={`mx-auto mt-7 max-w-xl text-[17px] leading-relaxed ${C.dim}`}>
              GitWiki indexes a repository and answers from the source itself, with the file paths attached so you
              can check every claim.
            </p>
          </Reveal>

          <Reveal delay={240} className="mt-10 flex flex-wrap items-center justify-center gap-5">
            <SignInCta size="lg" mode="signUp">Get started free</SignInCta>
            <a href="#how" className={`inline-flex items-center gap-1 text-sm ${C.dim} transition-colors hover:text-[#f3f0e9]`}>
              How it works <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </Reveal>

          <Reveal delay={320} className="mx-auto mt-20 max-w-5xl text-left">
            <ProductShot />
          </Reveal>
        </section>

        {/* ticker */}
        <section className={`border-y ${C.line} bg-[#1b1b1f] py-6`} aria-label="Built with">
          <div className="relative flex overflow-hidden [mask-image:linear-gradient(to_right,transparent,#000_12%,#000_88%,transparent)]">
            <div className="lp-marquee flex shrink-0 items-center gap-14 pr-14">
              {[...STACK, ...STACK].map((s, i) => (
                <span key={i} className={`font-serif text-2xl whitespace-nowrap italic ${C.faint}`}>
                  {s}
                </span>
              ))}
            </div>
            <div className="lp-marquee flex shrink-0 items-center gap-14 pr-14" aria-hidden="true">
              {[...STACK, ...STACK].map((s, i) => (
                <span key={i} className={`font-serif text-2xl whitespace-nowrap italic ${C.faint}`}>
                  {s}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* how it works */}
        <section id="how" className="mx-auto max-w-5xl px-6 py-28">
          <Reveal>
            <Label>How it works</Label>
            <h2 className="mt-4 max-w-2xl text-4xl leading-[1.05] font-semibold tracking-[-0.03em] sm:text-5xl">
              Three steps from URL to{" "}
              <span className="font-serif font-normal text-[#e3b36f] italic">answer.</span>
            </h2>
          </Reveal>

          <ol className="mt-16 grid gap-5 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.n}>
                <Reveal delay={i * 100} className="h-full">
                  <SpotCard className="h-full">
                    <div className="flex h-full flex-col gap-4 p-7">
                      <span className="font-serif text-6xl leading-none text-[#e3b36f]/80 italic">{s.n}</span>
                      <h3 className="text-lg font-medium tracking-tight">{s.title}</h3>
                      <p className={`text-[14px] leading-relaxed ${C.dim}`}>{s.body}</p>
                    </div>
                  </SpotCard>
                </Reveal>
              </li>
            ))}
          </ol>
        </section>

        {/* features bento */}
        <section id="features" className="mx-auto max-w-5xl px-6 pb-28">
          <Reveal>
            <Label>Features</Label>
            <h2 className="mt-4 max-w-2xl text-4xl leading-[1.05] font-semibold tracking-[-0.03em] sm:text-5xl">
              Built to be{" "}
              <span className="font-serif font-normal text-[#e3b36f] italic">checked.</span>
            </h2>
          </Reveal>

          <div className="mt-16 grid gap-5 md:grid-cols-6">
            {/* indexing log */}
            <Reveal className="md:col-span-4" delay={0}>
              <SpotCard className="h-full">
                <div className="flex h-full flex-col p-7">
                  <Layers size={18} className={C.amber} aria-hidden="true" />
                  <h3 className="mt-4 text-lg font-medium tracking-tight">Indexing runs in the background</h3>
                  <p className={`mt-2 max-w-md text-[14px] leading-relaxed ${C.dim}`}>
                    Long jobs go through Inngest, so the interface stays responsive while a repository is fetched,
                    chunked and embedded.
                  </p>
                  <div className={`mt-6 rounded-xl border ${C.line} bg-[#141416] p-4 font-mono text-[12px]`}>
                    <ul className="lp-log space-y-1.5">
                      {LOG.map(([cmd, a, b], i) => (
                        <li key={cmd} style={{ animationDelay: `${i * 0.55 + 0.3}s` }} className="flex gap-3">
                          <span className={`w-14 shrink-0 ${cmd === "done" ? "text-[#6fd07e]" : C.amber}`}>{cmd}</span>
                          <span className={C.text}>{a}</span>
                          <span className={C.faint}>{b}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 h-1 overflow-hidden rounded-full bg-[#2d2d33]">
                      <div className="lp-bar h-full rounded-full bg-gradient-to-r from-[#d9a65c] to-[#efc58a]" />
                    </div>
                  </div>
                </div>
              </SpotCard>
            </Reveal>

            <Reveal className="md:col-span-2" delay={100}>
              <SpotCard className="h-full">
                <div className="flex h-full flex-col p-7">
                  <Quote size={18} className={C.amber} aria-hidden="true" />
                  <h3 className="mt-4 text-lg font-medium tracking-tight">Answers cite files</h3>
                  <p className={`mt-2 text-[14px] leading-relaxed ${C.dim}`}>
                    Every reply lists the paths and line ranges it was built from. Open the code and verify.
                  </p>
                  <div className={`mt-auto pt-6 font-mono text-[11px] ${C.faint}`}>
                    <span className="rounded-full border border-[#3a3a41] px-2.5 py-1">services/search.js:41–67</span>
                  </div>
                </div>
              </SpotCard>
            </Reveal>

            <Reveal className="md:col-span-2" delay={0}>
              <SpotCard className="h-full">
                <div className="flex h-full flex-col p-7">
                  <GitBranch size={18} className={C.amber} aria-hidden="true" />
                  <h3 className="mt-4 text-lg font-medium tracking-tight">One namespace per repo</h3>
                  <p className={`mt-2 text-[14px] leading-relaxed ${C.dim}`}>
                    Repositories are isolated in the vector store, so questions never cross over.
                  </p>
                </div>
              </SpotCard>
            </Reveal>

            <Reveal className="md:col-span-4" delay={100}>
              <SpotCard className="h-full">
                <div className="flex h-full flex-col justify-between gap-6 p-7 sm:flex-row sm:items-center">
                  <div>
                    <ShieldCheck size={18} className={C.amber} aria-hidden="true" />
                    <h3 className="mt-4 text-lg font-medium tracking-tight">Sign in with email</h3>
                    <p className={`mt-2 max-w-sm text-[14px] leading-relaxed ${C.dim}`}>
                      Authentication is handled by Better Auth, and your workspace is tied to your account.
                    </p>
                  </div>
                  <SignInCta>Sign in</SignInCta>
                </div>
              </SpotCard>
            </Reveal>
          </div>
        </section>

        {/* closing CTA */}
        <section className="mx-auto max-w-5xl px-6 pb-24">
          <Reveal>
            <div className={`relative overflow-hidden rounded-3xl border ${C.lineStrong} bg-gradient-to-b from-[#2a2a2f] to-[#202024] px-8 py-20 text-center`}>
              <div className="absolute inset-x-0 -top-24 mx-auto h-48 w-2/3 rounded-full bg-[#e3b36f]/[0.12] blur-[80px]" aria-hidden="true" />
              <h2 className="relative text-4xl leading-[1.05] font-semibold tracking-[-0.03em] sm:text-6xl">
                Index your first repo
                <br />
                <span className="font-serif font-normal text-[#e3b36f] italic">in a minute.</span>
              </h2>
              <div className="relative mt-10 flex justify-center">
                <SignInCta size="lg" mode="signUp">Get started free</SignInCta>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className={`border-t ${C.line}`}>
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-6 py-8 sm:flex-row sm:items-center sm:justify-between">
          <Wordmark />
          <p className={`font-mono text-[12px] ${C.faint}`}>Answers reference real files from the indexed branch.</p>
        </div>
      </footer>
      {authMode && (
        <AuthModal mode={authMode} onModeChange={setAuthMode} onClose={closeAuth} />
      )}
    </div>
    </AuthDialogContext.Provider>
  );
}
