import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  Columns2,
  Command,
  Copy,
  DatabaseZap,
  Download,
  Radio,
  Play,
  Power,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Square,
  Stethoscope,
  X,
} from "lucide-react";
import { api } from "./api.js";
import { DEMO_LESSON, EXAMPLES, Fx, chime, KIND_HEX, KIND_LABEL, Notice, download, narrate, sleep, stagesFor, toMarkdown, useVoice } from "./lib.jsx";
import Incidents from "./views/Incidents.jsx";
// Pages other than Home load on first visit, keeping the first download small.
const Investigate = lazy(() => import("./views/Investigate.jsx"));
const MemoryView = lazy(() => import("./views/MemoryView.jsx"));
const Playbooks = lazy(() => import("./views/Playbooks.jsx"));
const Settings = lazy(() => import("./views/Settings.jsx"));
import { RobotProvider } from "./three/SharedRobot.jsx";

const NAV = [
  { id: "home", label: "Incidents", icon: Radio },
  { id: "investigate", label: "Ask", icon: Stethoscope },
  { id: "memory", label: "Memory", icon: Brain },
];

function usePersist(key, initial) {
  const [v, setV] = useState(() => {
    try {
      const s = localStorage.getItem(`recall.${key}`);
      return s === null ? initial : JSON.parse(s);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(`recall.${key}`, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  }, [key, v]);
  return [v, setV];
}

const initials = (n) =>
  (n || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "?";

/* ------------------------------ Command palette (Ctrl+K) ------------------------------ */

function Palette({ open, onClose, commands, memories, onOpenMemory }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef(null);
  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);
  const ql = q.trim().toLowerCase();
  const items = useMemo(() => {
    const cmds = commands.filter((c) => !ql || `${c.label} ${c.keywords || ""}`.toLowerCase().includes(ql));
    const mems = ql
      ? memories
          .filter((m) => `${m.memory_id} ${m.title} ${m.topic}`.toLowerCase().includes(ql))
          .slice(-6)
          .reverse()
          .map((m) => ({ id: `mem-${m.memory_id}`, label: `${m.memory_id} · ${m.title || KIND_LABEL[m.kind]}`, group: "Memories", kind: m.kind, run: () => onOpenMemory(m) }))
      : [];
    return [...cmds, ...mems];
  }, [commands, memories, ql, onOpenMemory]);
  useEffect(() => setSel(0), [ql]);
  useEffect(() => {
    listRef.current?.querySelector(".pal-item.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  if (!open) return null;

  const run = (item) => {
    if (!item || item.disabled) return;
    onClose();
    setTimeout(item.run, 10);
  };
  const onKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(items.length - 1, s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(items[sel]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };
  let lastGroup = null;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <label className="pal-input">
          <Search size={18} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="Search memory or run a command…"
            role="combobox"
            aria-expanded="true"
            aria-controls="pal-list"
            aria-activedescendant={items[sel] ? `pal-${items[sel].id}` : undefined}
          />
          <kbd>Esc</kbd>
        </label>
        <div className="pal-list" id="pal-list" role="listbox" ref={listRef}>
          {items.length === 0 && <p className="muted pal-empty">Nothing matches “{q}”.</p>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            const Icon = it.icon;
            return (
              <div key={it.id}>
                {head && <div className="pal-group">{head}</div>}
                <div
                  id={`pal-${it.id}`}
                  role="option"
                  aria-selected={i === sel}
                  aria-disabled={!!it.disabled}
                  className={`pal-item ${i === sel ? "sel" : ""} ${it.disabled ? "off" : ""}`}
                  onMouseMove={() => setSel(i)}
                  onClick={() => run(it)}
                >
                  {Icon ? <Icon size={16} /> : <i className="pal-dot" style={{ background: KIND_HEX[it.kind] }} />}
                  <span>{it.label}</span>
                  {it.hint && <kbd>{it.hint}</kbd>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="pal-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>↵</kbd> run
          </span>
          <span>
            <kbd>Ctrl</kbd>
            <kbd>K</kbd> toggle
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ App ------------------------------ */

export default function App() {
  const [view, setView] = useState("home");
  const [name, setName] = usePersist("name", "Sumith");
  const theme = "dark"; // one premium studio theme
  const setTheme = () => {};
  const [voiceOn, setVoiceOn] = usePersist("voice", false);
  const { speak, speaking } = useVoice(voiceOn);

  const [memoryOn, setMemoryOn] = useState(true);
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [memories, setMemories] = useState([]);
  const [fresh, setFresh] = useState(new Set());
  const known = useRef(null);
  const forgotten = useRef(new Set());
  const [errorText, setErrorText] = useState("");
  const [run, setRun] = useState(null);
  const [diag, setDiag] = useState(null);
  const [pair, setPair] = useState(null);
  const [diagError, setDiagError] = useState(null);
  const [learned, setLearned] = useState([]);
  const [focus, setFocus] = useState(null);
  const [picked, setPicked] = useState(null);
  const [askReset, setAskReset] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [notes, setNotes] = useState([]);
  const [unread, setUnread] = useState(0);
  const [teach, setTeach] = useState({ form: { problem: "", worked: "", failed: "" }, saving: false, msg: null });
  const [sample, setSample] = useState({ busy: false, msg: null });
  const [demo, setDemo] = useState(null);
  const [echoEvent, setEchoEvent] = useState(null);
  const [tip, setTip] = useState(0);
  const demoToken = useRef(null);
  const inputRef = useRef(null);
  const mainRef = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [view]);

  const note = useCallback((text, kind = "info") => {
    setNotes((n) => [{ id: Math.random(), text, kind, at: new Date() }, ...n].slice(0, 12));
    setUnread((u) => u + 1);
  }, []);

  const say = useCallback((text, mood = "happy", ms = 7000) => {
    const id = Math.random();
    setEchoEvent({ text, mood, id });
    setTimeout(() => setEchoEvent((e) => (e && e.id === id ? null : e)), ms);
  }, []);
  useEffect(() => {
    const id = setInterval(() => setTip((t) => t + 1), 14000);
    return () => clearInterval(id);
  }, []);

  const refreshMemories = useCallback(() => {
    return api
      .memories()
      .then(({ memories: list }) => {
        const ids = list.map((m) => m.memory_id);
        if (known.current) {
          const added = ids.filter((id) => !known.current.has(id));
          if (added.length) {
            setFresh(new Set(added));
            setTimeout(() => setFresh(new Set()), 5000);
          }
        }
        known.current = new Set(ids);
        setMemories(list.filter((m) => !forgotten.current.has(m.memory_id)));
        return list;
      })
      .catch(() => null);
  }, []);

  const refreshStatus = useCallback(() => {
    api
      .status()
      .then((s) => {
        setStatus(s);
        setStatusError(null);
      })
      .catch((e) => setStatusError(e.message));
  }, []);

  useEffect(() => {
    refreshStatus();
    refreshMemories();
  }, [refreshStatus, refreshMemories]);

  // Hindsight can take a moment to list a new document, so look a few times.
  const afterWrite = useCallback(() => {
    refreshMemories();
    setTimeout(refreshMemories, 2500);
    setTimeout(refreshMemories, 6000);
  }, [refreshMemories]);

  const onLearned = useCallback(
    (item) => {
      setLearned((l) => (l.some((x) => x.text === item.text) ? l : [...l, item]));
      say(item.kind === "teaching" ? `New lesson saved as ${item.text.split(" ")[0]}. I'll use it from now on.` : `Saved ${item.text}. Next time I'll prefer what worked and avoid what failed.`);
      note(item.kind === "teaching" ? `Lesson saved: ${item.text}` : `Feedback saved: ${item.text}`, "success");
      afterWrite();
    },
    [afterWrite, say, note]
  );

  const missing = status?.missing || [];
  const block = statusError ? "server" : missing.length ? "keys" : null;
  const blocked = !!block;
  const shown = pair ? pair[1] : diag;
  const busy = !!run;

  const fx = useMemo(() => {
    const sources = {};
    const mems = run?.memories || shown?.memories || [];
    mems.forEach((m) => (sources[m.memory_id] = m));
    const index = {};
    memories.forEach((m) => (index[m.memory_id] = m));
    return { focus, setFocus, sources, index };
  }, [focus, run, shown, memories]);

  /* ---- live run bookkeeping ---- */
  const advance = (key, patch = {}) =>
    setRun((r) => {
      if (!r) return r;
      const t = performance.now();
      const idx = r.stages.findIndex((s) => s.key === key);
      const stages = r.stages.map((s, i) => {
        if (i < idx && s.state !== "done") return { ...s, state: "done", t0: s.t0 || t, t1: t };
        if (i === idx) return { ...s, state: patch.state || (s.state === "done" ? "done" : "now"), t0: s.t0 || t, detail: patch.detail ?? s.detail, t1: patch.state === "done" ? t : s.t1 };
        return s;
      });
      return { ...r, stages, ...(patch.run || {}) };
    });

  function startRun(mode, on) {
    setView("investigate");
    setFocus(null);
    setDiag(null);
    setPair(null);
    setDiagError(null);
    setRun({ mode, memoryOn: on, startedAt: performance.now(), memories: null, stages: stagesFor(mode, on).map((s) => ({ ...s, state: "wait" })) });
  }

  function check(text) {
    setDiagError(null);
    if (!text.trim()) {
      setView("investigate");
      setDiagError({ kind: "warning", text: "Paste an error message first." });
      setTimeout(() => inputRef.current?.focus(), 30);
      return false;
    }
    return true;
  }

  async function runDiagnose(text = errorText, on = memoryOn) {
    if (!check(text) || busy || blocked) return null;
    startRun("single", on);
    const t0 = performance.now();
    let result = null;
    try {
      await api.diagnoseStream(text, on, (ev) => {
        if (ev.stage === "recalling") advance("recall");
        else if (ev.stage === "recalled")
          advance("recall", { state: "done", detail: `${ev.memories.length} ${ev.memories.length === 1 ? "memory" : "memories"} found`, run: { memories: ev.memories } }), advance("think");
        else if (ev.stage === "skipped_recall") advance("recall", { state: "done", detail: "skipped" }), advance("think");
        else if (ev.stage === "thinking") advance("think", { detail: `${ev.steps} reasoning steps` });
        else if (ev.stage === "writing") advance("write");
        else if (ev.stage === "verifying") advance("verify");
        else if (ev.stage === "answer") result = ev.diagnosis;
      });
      if (!result) throw new Error("The server finished without an answer. Please try again.");
      result = { ...result, elapsed: ((performance.now() - t0) / 1000).toFixed(1) };
      setDiag(result);
      if (voiceOn) chime(result.result.relevant_memory_found);
      note(`Diagnosis ready · ${result.result.used_memories.length} memories cited`, "info");
    } catch (e) {
      setDiagError({ kind: "error", text: e.message });
    } finally {
      setRun(null);
    }
    return result;
  }

  async function runCompare(text = errorText) {
    if (!check(text) || busy || blocked) return null;
    startRun("compare", true);
    const t0 = performance.now();
    const got = {};
    const label = { thinking: (n) => `thinking · ${n} steps`, writing: () => "writing", verifying: () => "checking citations" };
    try {
      await api.compareStream(text, (ev) => {
        if (ev.stage === "recalling") advance("recall");
        else if (ev.stage === "recalled") advance("recall", { state: "done", detail: `${ev.memories.length} found`, run: { memories: ev.memories } }), advance("off");
        else if (ev.side && label[ev.stage]) advance(ev.side, { detail: label[ev.stage](ev.steps) });
        else if (ev.stage === "answer") {
          got[ev.side] = ev.diagnosis;
          advance(ev.side, { state: "done", detail: `${ev.diagnosis.result.used_memories.length} cited` });
        }
      });
      if (!got.off || !got.on) throw new Error("The server finished without both answers. Please try again.");
      const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
      setPair([got.off, { ...got.on, elapsed }]);
      note("Comparison ready: without vs with memory", "info");
    } catch (e) {
      setDiagError({ kind: "error", text: e.message });
    } finally {
      setRun(null);
    }
    return got.on ? [got.off, got.on] : null;
  }

  async function loadSamples() {
    setSample({ busy: true, msg: null });
    try {
      const r = await api.loadSamples();
      say(r.saved ? `${r.saved} incidents written to my memory. Now I have a past!` : "I already remember all 15 sample incidents. Nothing new to add.");
      setSample({
        busy: false,
        msg: r.saved ? { kind: "success", text: `${r.saved} incidents written to memory.` } : { kind: "info", text: `All ${r.already} sample incidents are already in memory. Nothing added.` },
      });
      if (r.saved) note(`${r.saved} sample incidents loaded`, "success");
      afterWrite();
      return r;
    } catch (e) {
      setSample({ busy: false, msg: { kind: "error", text: e.message } });
      return null;
    }
  }

  async function submitTeach(form = teach.form) {
    if (!form.problem.trim()) return setTeach((t) => ({ ...t, msg: { kind: "warning", text: "Describe the problem first." } }));
    if (!form.worked.trim() && !form.failed.trim()) return setTeach((t) => ({ ...t, msg: { kind: "warning", text: "Add what worked, what failed, or both." } }));
    setTeach((t) => ({ ...t, saving: true, msg: null }));
    try {
      const r = await api.teach(form.problem, form.worked, form.failed);
      setTeach((t) => ({ ...t, saving: false, form: { problem: "", worked: "", failed: "" }, msg: { kind: "success", text: `Saved to memory as ${r.memory_id}.` } }));
      onLearned({ kind: "teaching", text: `${r.memory_id} · new lesson` });
      return r;
    } catch (e) {
      setTeach((t) => ({ ...t, saving: false, msg: { kind: "error", text: e.message } }));
      return null;
    }
  }

  function clearAnswer() {
    setDiag(null);
    setPair(null);
    setDiagError(null);
    setFocus(null);
    setView("investigate");
    setTimeout(() => inputRef.current?.focus(), 40);
  }

  function onMemoryChanged(c) {
    if (c.forgot) {
      say(`Forgotten. I won't bring up ${c.forgot} again.`, "idle");
      note(`${c.forgot} forgotten`, "warning");
      // Hindsight can list a deleted document for a few seconds; hide it right away.
      forgotten.current.add(c.forgot);
      setMemories((ms) => ms.filter((m) => m.memory_id !== c.forgot));
    }
    if (c.reset) {
      say("Fresh start: I forgot all feedback and lessons, and kept the 15 incidents.", "idle");
      note("Demo memory reset", "warning");
      setLearned([]);
      forgotten.current.clear();
    }
    refreshStatus();
    afterWrite();
  }

  const openMemory = useCallback((m) => {
    setPicked(m);
    setView("memory");
  }, []);

  /* ---- guided demo: walks through every screen ---- */
  // the demo starts with a simulated alert on the Incidents page
  const [demoAlert, setDemoAlert] = useState(0);
  const alertWaiter = useRef(null);
  const runDemoAlert = () =>
    new Promise((res) => {
      alertWaiter.current = res;
      setDemoAlert((n) => n + 1);
    });

  async function playDemo() {
    if (busy || blocked || demo) return;
    const token = { stop: false };
    demoToken.current = token;
    const N = 8;
    const step = (i, text, word) => {
      if (token.stop) throw new Error("stopped");
      setDemo({ i, n: N, text, word });
    };
    const wait = async (ms) => {
      await sleep(ms);
      if (token.stop) throw new Error("stopped");
    };
    const typeInto = async (setter, text) => {
      for (let k = 1; k <= text.length; k += Math.max(1, Math.round(text.length / 40))) {
        setter(text.slice(0, k));
        await wait(18);
      }
      setter(text);
    };
    try {
      const list = await refreshMemories();
      if ((list || []).filter((m) => m.kind === "incident").length < 15) {
        setView("memory");
        step(0, "First I need a past: writing 15 sample incidents into my memory.", "Memory");
        await loadSamples();
        await wait(2500);
      }
      setView("home");
      step(1, "Hi, I'm Echo. Watch what happens when an alert comes in.", "Hello");
      await wait(1800);
      await runDemoAlert();
      if (token.stop) throw new Error("stopped");
      step(2, "I matched it to a past incident: the fix that worked, and the fix not to repeat.", "I remember");
      await wait(5500);
      setMemoryOn(true);
      setView("investigate");
      step(3, "Same Postgres error, two versions of me: one without memory, one with. Watch.", "Compare");
      await typeInto(setErrorText, EXAMPLES[0].text);
      await wait(600);
      const p = await runCompare(EXAMPLES[0].text);
      if (!p) throw new Error("stopped");
      step(4, "Without memory I'd suggest fixes your team already tried and saw fail. With memory I cite real incidents and flag them.", "I remember");
      await wait(9000);
      setView("memory");
      step(5, "Now teach me something I don't know: a Node build that ran out of memory.", "Teach");
      setTeach((t) => ({ ...t, msg: null, form: { problem: "", worked: "", failed: "" } }));
      await wait(800);
      for (const k of ["problem", "worked", "failed"]) {
        await typeInto((v) => setTeach((t) => ({ ...t, form: { ...t.form, [k]: v } })), DEMO_LESSON[k]);
        await wait(250);
      }
      await wait(700);
      await submitTeach(DEMO_LESSON);
      await wait(2600);
      step(6, "Ask me about that Node error. I should use the new lesson and skip the fix that failed.", "Learned");
      setView("investigate");
      await typeInto(setErrorText, EXAMPLES[1].text);
      await wait(500);
      await runDiagnose(EXAMPLES[1].text, true);
      step(7, "Your turn: press Simulate alert, or paste your own error in Investigate.", "Your turn");
      await wait(9000);
    } catch {
      /* stopped */
    } finally {
      if (demoToken.current === token) setDemo(null);
    }
  }
  const stopDemo = () => {
    if (demoToken.current) demoToken.current.stop = true;
    setDemo(null);
  };

  /* ---- keyboard ---- */
  useEffect(() => {
    const k = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === "Escape") setBellOpen(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const go = (v) => () => setView(v);
  const commands = [
    { id: "new", group: "Actions", icon: Sparkles, label: "New diagnosis", keywords: "investigate error", run: clearAnswer },
    { id: "diag", group: "Actions", icon: Stethoscope, label: "Diagnose the current error", hint: "Ctrl ↵", disabled: busy || blocked || !errorText.trim(), run: () => runDiagnose() },
    { id: "cmp", group: "Actions", icon: Columns2, label: "Compare: without vs with memory", disabled: busy || blocked || !errorText.trim(), run: () => runCompare() },
    { id: "mem", group: "Actions", icon: Power, label: memoryOn ? "Turn memory off" : "Turn memory on", keywords: "toggle switch", run: () => { setPair(null); setMemoryOn(!memoryOn); } },
    { id: "demo", group: "Actions", icon: Play, label: "Play the guided demo", disabled: busy || blocked, run: playDemo },
    ...NAV.map((n) => ({ id: `go-${n.id}`, group: "Go to", icon: n.icon, label: n.label, run: go(n.id) })),
    { id: "load", group: "Memory", icon: DatabaseZap, label: "Load the 15 sample incidents", disabled: blocked, run: loadSamples },
    { id: "reset", group: "Memory", icon: RotateCcw, label: "Reset demo memory…", keywords: "forget clear delete", disabled: blocked, run: () => { setAskReset(true); setView("memory"); } },
    ...EXAMPLES.map((ex, i) => ({ id: `ex${i}`, group: "Examples", icon: ArrowRight, label: `Try: ${ex.label}`, run: () => { setErrorText(ex.text); setView("investigate"); setTimeout(() => inputRef.current?.focus(), 40); } })),
    ...(shown
      ? [
          { id: "copy", group: "Answer", icon: Copy, label: "Copy report as Markdown", run: () => navigator.clipboard?.writeText(toMarkdown(shown)) },
          { id: "export", group: "Answer", icon: Download, label: "Export report (.md)", run: () => download(`incident-report-${shown.id.slice(0, 6)}.md`, toMarkdown(shown)) },
          { id: "clear", group: "Answer", icon: X, label: "Clear the answer and start over", run: clearAnswer },
        ]
      : []),
  ];

  const pinnedMem = focus?.src === "pin" || focus?.src === "keyboard" ? memories.find((m) => m.memory_id === focus.id) : null;
  const echo = narrate({
    demo,
    block,
    run,
    event: echoEvent,
    diagError,
    pinned: pinnedMem && { ...pinnedMem, repeat: memories.filter((m) => m.kind === "incident" && m.topic === pinnedMem.topic).length },
    memoriesCount: memories.length,
    teaching: view === "memory" && !!(teach.form.problem || teach.form.worked),
    diag,
    pair,
    memoryOn,
    tip,
    view,
  });

  // Echo speaks its important lines aloud (when the voice is on).
  const spoken = useRef("");
  useEffect(() => {
    if (echo.speak && echo.text && echo.text !== spoken.current) {
      spoken.current = echo.text;
      speak(echo.text);
    }
  }, [echo.speak, echo.text, speak]);

  const counts = { incident: 0, feedback: 0, teaching: 0 };
  memories.forEach((m) => counts[m.kind] !== undefined && counts[m.kind]++);
  const badge = { investigate: run ? "live" : null, memory: memories.length || null };

  const pokeRobot = () => say(["Hi! Want me to look at an error?", "Coffee break. But I'm still listening!", `I remember ${memories.length} things. Ask me anything.`][Math.floor(Math.random() * 3)], "happy", 4500);

  return (
    <Fx.Provider value={fx}>
      <RobotProvider>
      <div className="app">
        <a href="#main" className="skip">
          Skip to content
        </a>

        <div className="main-col">
          <header className="topbar topbar-min">
            <button className="brand" onClick={go("home")} aria-label="Recall home">
              <span className="brand-mark" />
              Recall
            </button>
            <nav className="tabs" aria-label="Main">
              {NAV.map((n) => (
                <button key={n.id} className={view === n.id ? "on" : ""} aria-current={view === n.id ? "page" : undefined} onClick={go(n.id)}>
                  {n.label}
                  {badge[n.id] === "live" && <i className="tab-dot" />}
                </button>
              ))}
            </nav>
            <div className="top-right">
              {demo ? (
                <button className="btn btn-glass sm" onClick={stopDemo}>
                  <Square size={13} /> Stop demo
                </button>
              ) : (
                <button className="btn btn-primary sm play-demo" onClick={playDemo} disabled={busy || !!blocked} title="Watch Echo handle an alert, compare, learn and diagnose (about 1 minute)">
                  <Play size={13} /> Play demo
                </button>
              )}
              <button className="icon-only" onClick={go("settings")} aria-label="Settings" title="Settings (Ctrl+K to search)">
                <SettingsIcon size={17} />
              </button>
            </div>
          </header>

          <main id="main" ref={mainRef} className={`view view-${view}`} key={view}>
            {block && view !== "investigate" && (
              <Notice kind="error">
                {block === "server" ? (
                  "Can't reach the server. Start it, then reload this page."
                ) : (
                  <>
                    Missing settings on the server: <b>{missing.join(", ")}</b>. Copy <code>.env.example</code> to <code>.env</code>, fill in the values, and restart the server.
                  </>
                )}
              </Notice>
            )}
            <Suspense fallback={<div className="view-loading" aria-busy="true" />}>
            {view === "home" && (
              <Incidents
                memories={memories}
                voiceOn={voiceOn}
                demoAlert={demoAlert}
                onDemoAlertDone={() => alertWaiter.current?.()}
                blocked={block}
                onLoadSamples={loadSamples}
                sample={sample}
                onOpenMemory={(m) => m && openMemory(m)}
                onChanged={afterWrite}
                onInvestigate={(text, mode) => {
                  if (mode) return setView("memory");
                  clearAnswer();
                  if (text) setErrorText(text);
                }}
              />
            )}
            {view === "investigate" && (
              <Investigate
                level={memories.length}
                memories={memories}
                run={run}
                diag={diag}
                pair={pair}
                diagError={diagError || (block ? { kind: "error", text: block === "server" ? "Can't reach the server. Start it, then reload." : `Missing ${missing.join(", ")} in .env. Add them and restart the server.` } : null)}
                echo={echo}
                talking={speaking}
                voiceOn={voiceOn}
                setVoiceOn={setVoiceOn}
                onClear={clearAnswer}
                onLearned={onLearned}
                blocked={block}
                errorText={errorText}
                setErrorText={setErrorText}
                memoryOn={memoryOn}
                setMemoryOn={(v) => {
                  setPair(null);
                  setMemoryOn(v);
                }}
                onDiagnose={() => runDiagnose()}
                onCompare={() => runCompare()}
                inputRef={inputRef}
              />
            )}
            {view === "memory" && (
              <MemoryView
                level={memories.length}
                memories={memories}
                status={status}
                mood={echo.mood}
                talking={speaking}
                focus={focus}
                setFocus={setFocus}
                picked={picked}
                setPicked={setPicked}
                onChanged={onMemoryChanged}
                loadSamples={loadSamples}
                sample={sample}
                blocked={blocked}
                askReset={askReset}
                setAskReset={setAskReset}
              >
                <Playbooks compact memories={memories} teach={teach} setTeachForm={(form) => setTeach((t) => ({ ...t, form }))} submitTeach={() => submitTeach()} blocked={blocked} onOpenMemory={openMemory} onImported={afterWrite} />
              </MemoryView>
            )}
            {view === "settings" && (
              <Settings
                name={name}
                setName={setName}
                theme={theme}
                setTheme={setTheme}
                voiceOn={voiceOn}
                setVoiceOn={setVoiceOn}
                status={status}
                statusError={statusError}
                loadSamples={loadSamples}
                sample={sample}
                blocked={blocked}
                onReset={() => {
                  setAskReset(true);
                  setView("memory");
                }}
              />
            )}
            </Suspense>
            <footer className="foot">Suggestions, not guarantees. Always check before you run a command in production.</footer>
          </main>
        </div>

        {demo && (
          <div className="demo-dock" role="status" aria-live="polite">
            <span className="demo-face">🤖</span>
            <div>
              <span className="demo-step">
                Demo · step {demo.i + 1} of {demo.n}
              </span>
              <p>{demo.text}</p>
            </div>
            <button className="icon-btn" onClick={stopDemo} aria-label="Stop demo">
              <X size={16} />
            </button>
          </div>
        )}
        {false && (
          <div className="demo-progress" aria-hidden="true">
            {Array.from({ length: demo.n }, (_, i) => (
              <i key={i} className={i <= demo.i ? "on" : ""} />
            ))}
          </div>
        )}

        <nav className="bottom-nav" aria-label="Main">
          {NAV.map((n) => {
            const Icon = n.icon;
            return (
              <button key={n.id} className={view === n.id ? "on" : ""} onClick={go(n.id)} aria-current={view === n.id ? "page" : undefined}>
                <Icon size={20} />
                <span>{n.label}</span>
              </button>
            );
          })}
        </nav>

        <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} memories={memories} onOpenMemory={openMemory} />
      </div>
      </RobotProvider>
    </Fx.Provider>
  );
}
