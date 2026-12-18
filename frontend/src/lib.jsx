import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, CircleCheck, CircleX, Copy, TriangleAlert } from "lucide-react";

export const KIND_HEX = { incident: "#ff6b8b", feedback: "#fbbf24", teaching: "#38bdf8" };
export const KIND_LABEL = { incident: "Incident", feedback: "Feedback", teaching: "Lesson" };
export const KIND_PLURAL = { all: "All", incident: "Incidents", feedback: "Feedback", teaching: "Lessons" };
export const EXAMPLES = [
  { label: "Postgres · too many clients", short: "Postgres", text: "psycopg2.OperationalError: FATAL: sorry, too many clients already" },
  { label: "Node · heap out of memory", short: "Node heap", text: "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory" },
  { label: "TLS · cert expired", short: "TLS cert", text: "SSL: CERTIFICATE_VERIFY_FAILED certificate has expired" },
];
// The demo always teaches the same lesson, so replaying it updates one memory instead of adding new ones.
export const DEMO_LESSON = {
  problem: "JavaScript heap out of memory during the frontend production build (webpack) in CI",
  worked: "Split the webpack build into two smaller builds (app and vendor) so each one fits in memory",
  failed: "Raising --max-old-space-size to 8192: the CI runner only has 7 GB of RAM, so the build was OOM-killed",
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? "Good Night" : h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : h < 22 ? "Good Evening" : "Good Night";
}

export function ago(dateStr) {
  if (!dateStr || dateStr === "unknown date") return "";
  const d = new Date(`${dateStr}T12:00:00`);
  const days = Math.round((Date.now() - d.getTime()) / 86400000);
  if (Number.isNaN(days)) return dateStr;
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 31) return `${days}d ago`;
  if (days < 365) return `${Math.round(days / 30)}mo ago`;
  return `${Math.round(days / 365)}y ago`;
}

/* ------------------------------ linked focus ------------------------------ */

/* Hovering a citation, a step or a star lights up the same memory everywhere. */
export const Fx = createContext({ focus: null, setFocus: () => {}, sources: {}, index: {} });

export function useLink(id) {
  const { focus, setFocus } = useContext(Fx);
  const lit = !!id && focus?.id === id;
  const on = () => id && setFocus({ id, src: "answer" });
  const off = () => setFocus((f) => (f?.src === "answer" && f.id === id ? null : f));
  return { lit, handlers: id ? { onMouseEnter: on, onMouseLeave: off, onFocus: on, onBlur: off } : {} };
}

/* A memory citation chip. Hover or focus it to read the recalled source text. */
export function Cite({ id, prefix = "" }) {
  const { sources, index } = useContext(Fx);
  const { lit, handlers } = useLink(id);
  const [pop, setPop] = useState(false);
  const meta = sources[id] || index[id] || {};
  const facts = (sources[id]?.facts || []).map((f) => f.split(" | ")[0]).join(" ");
  const snippet = facts.length > 260 ? `${facts.slice(0, 260)}…` : facts;
  const show = () => {
    handlers.onMouseEnter?.();
    setPop(true);
  };
  const hide = () => {
    handlers.onMouseLeave?.();
    setPop(false);
  };
  return (
    <span className={`cite ${lit ? "lit" : ""}`} style={{ "--kc": KIND_HEX[meta.kind] || "#8b5cf6" }} tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      <i />
      {prefix}
      {id}
      {pop && (
        <span className="cite-pop" role="tooltip">
          <span className="cp-head">
            <i />
            <b>{id}</b>
            <span>
              {KIND_LABEL[meta.kind] || "Memory"} · {meta.date || "unknown date"}
            </span>
          </span>
          {meta.title && <span className="cp-title">{meta.title}</span>}
          <span className="cp-text">{snippet || "The source text was not part of this recall."}</span>
        </span>
      )}
    </span>
  );
}

export function Notice({ kind = "info", children }) {
  if (!children) return null;
  const Icon = { info: CircleAlert, success: CircleCheck, warning: TriangleAlert, error: CircleX }[kind];
  return (
    <div className={`notice notice-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <Icon size={16} />
      <div>{children}</div>
    </div>
  );
}

export function CopyBtn({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="icon-btn"
      title={label}
      aria-label={label}
      onClick={() =>
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        })
      }
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

/* ------------------------------ reports ------------------------------ */

export function toMarkdown(diag) {
  const r = diag.result;
  return [
    `# Incident diagnosis`,
    ``,
    `_Generated by Recall (Incident Memory Agent) on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC. Memory: ${diag.memory_on ? "on" : "off"}._`,
    ``,
    `## Error`,
    "```",
    diag.error,
    "```",
    ``,
    `## Grounding`,
    r.used_memories.length ? r.used_memories.map((m) => `- ${m.memory_id} (${m.kind}, ${m.date})`).join("\n") : diag.memory_on ? "No relevant past incident found." : "Memory was off: general answer.",
    ``,
    `## Likely cause (${r.confidence} confidence)`,
    r.likely_cause,
    ``,
    `## What to do`,
    ...r.fix_steps.map((s, i) => `${i + 1}. ${s.step} _(${s.source === "memory" ? `from ${s.memory_id}` : "general advice"})_${s.risky ? `\n   - ⚠️ Risky: ${s.warning || "check and back up first"}` : ""}`),
    ``,
    `## Don't do this (failed before)`,
    r.failed_before.length ? r.failed_before.map((f) => `- ~~${f.attempt}~~ (${f.memory_id}, ${f.date})`).join("\n") : "- none recorded",
    ``,
    `## General advice (not from memory)`,
    r.general_advice.length ? r.general_advice.map((a) => `- ${a}`).join("\n") : "- none",
    ``,
    `> ${r.caveat}`,
    ``,
  ].join("\n");
}

export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------ "already failed" matcher ------------------------------ */

const STOP = new Set(
  "this that with from into have been were they them then than your their there when what which while only also more most some such each every after before again same does dont didnt check ensure make sure using used use the and for are but not can".split(" ")
);
const ACTIONS = [
  [/^(increas|rais|bump|higher|boost|doubl|extend|grow)/, "ACT_raise"],
  [/^(restart|reboot|bounc|recycl|redeploy|rollout)/, "ACT_restart"],
  [/^(kill|terminat|pg_terminate)/, "ACT_kill"],
  [/^(disabl|turn_off|verify=false|skip)/, "ACT_disable"],
];
const ALIASES = [
  [/\bpostgresql\b|\bpsql\b|\bpg\b/g, "postgres"],
  [/\bk8s\b/g, "kubernetes"],
  [/max[\s-]+connections/g, "max_connections"],
  [/max[\s-]+old[\s-]+space[\s-]+size/g, "max_old_space_size"],
  [/\bnode\.?js\b/g, "node"],
  [/\bcerts?\b/g, "certificate"],
];
const words = (t) => {
  let s = t.toLowerCase();
  for (const [re, to] of ALIASES) s = s.replace(re, to);
  const out = new Set();
  for (let w of s.match(/[a-z0-9_=]+/g) || []) {
    const act = ACTIONS.find(([re]) => re.test(w));
    if (act) out.add(act[1]);
    if (w.length > 5 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    if (w.length >= 4 && !STOP.has(w)) out.add(w);
  }
  return out;
};

/* Does a step look like a fix that memory says already failed? */
export function matchFailed(step, failed) {
  const sw = words(step);
  let best = null;
  for (const f of failed) {
    const fw = words(f.attempt);
    const shared = [...sw].filter((w) => fw.has(w));
    const action = shared.some((w) => w.startsWith("ACT_"));
    const subject = shared.some((w) => !w.startsWith("ACT_") && (w.includes("_") || w.length >= 7));
    if (((action && subject) || shared.length >= 4) && (!best || shared.length > best.n)) best = { f, n: shared.length };
  }
  return best ? best.f : null;
}

/* ------------------------------ live progress ------------------------------ */

export function stagesFor(mode, memoryOn) {
  if (mode === "compare")
    return [
      { key: "recall", label: "Remembering similar incidents" },
      { key: "off", label: "Answering without memory" },
      { key: "on", label: "Answering with memory" },
    ];
  return [
    { key: "recall", label: memoryOn ? "Remembering similar incidents" : "Memory off · skipping recall" },
    { key: "think", label: "Thinking about the cause" },
    { key: "write", label: "Writing the fix plan" },
    { key: "verify", label: "Checking every source" },
  ];
}

/* ------------------------------ Echo's lines ------------------------------ */

const TIPS = [
  (n) => `Hi! I'm Echo. I remember ${n} things about your incidents. Want to try one?`,
  () => "Tip: Compare shows me with and without memory. It's my favourite trick.",
  () => "Tip: press Ctrl+K to search my memory or run any command.",
  () => "New here? Press Play demo and I'll walk you through everything.",
];

/* What Echo says, its mood and the big background word, from the real app state. */
export function narrate({ demo, block, run, event, diagError, pinned, memoriesCount, teaching, diag, pair, memoryOn, tip, view }) {
  if (demo) return { mood: "happy", text: demo.text, word: demo.word || "Demo", speak: true };
  if (block)
    return block === "keys"
      ? { mood: "alert", text: "I can't reach my memory yet. Add the keys to .env and restart the server.", word: "Offline", speak: false }
      : { mood: "alert", text: "I can't reach the server. Start it and reload the page.", word: "Offline", speak: false };
  if (run) {
    const now = run.stages.find((s) => s.state === "now")?.key || run.stages[0].key;
    const mems = run.memories || [];
    if (run.mode === "compare") {
      const lines = {
        recall: { mood: "scanning", text: "Searching my memory once, for both versions of me…", word: "Remembering" },
        off: { mood: "thinking", text: "First I answer like a normal chatbot, with no memory at all.", word: "No memory" },
        on: { mood: "thinking", text: `Now with my memory: ${plural(mems.length, "memory", "memories")} recalled. Watch the difference.`, word: "Memory on" },
      };
      return { ...lines[now], speak: true };
    }
    if (now === "recall")
      return run.memoryOn
        ? { mood: "scanning", text: `Searching ${plural(memoriesCount, "memory", "memories")} for anything like this…`, word: "Remembering", speak: true }
        : { mood: "thinking", text: "Memory is off, so I'll answer from general knowledge.", word: "Thinking", speak: true };
    if (now === "think")
      return {
        mood: "thinking",
        word: "Thinking",
        speak: true,
        text: !run.memoryOn
          ? "Thinking from general knowledge only…"
          : mems.length
            ? `Found ${mems.length}! ${mems.slice(0, 2).map((m) => m.memory_id).join(" and ")} look familiar. Reading them now.`
            : "Nothing similar in my memory. Thinking from scratch.",
      };
    if (now === "write") return { mood: "typing", text: "Writing up a fix plan…", word: "Writing", speak: false };
    return { mood: "thinking", text: "Double-checking every source, so nothing is made up.", word: "Checking", speak: true };
  }
  if (event) return { word: "Learned", speak: true, ...event };
  if (diagError) return { mood: "alert", text: diagError.text, word: "Oops", speak: false };
  if (pinned)
    return {
      mood: "idle",
      word: pinned.memory_id,
      speak: false,
      text:
        pinned.kind === "incident"
          ? `${pinned.memory_id}: ${pinned.title}. ${pinned.repeat > 1 ? `This happened ${pinned.repeat} times.` : "It only happened once."}`
          : pinned.kind === "teaching"
            ? `${pinned.memory_id} is a lesson you taught me.`
            : `${pinned.memory_id} is feedback you gave me.`,
    };
  if (teaching) return { mood: "listening", text: "I'm listening! Tell me what worked and what failed. I'll never suggest the failed part again.", word: "Listening", speak: false };
  if (view === "investigate" || view === "home") {
    if (pair) {
      const [off, on] = pair;
      const failed = on.result.failed_before;
      const rep = off.result.fix_steps.filter((s) => matchFailed(s.step, failed)).length;
      return {
        mood: "happy",
        word: "I remember",
        speak: true,
        text: `${rep ? `Without memory I'd repeat ${plural(rep, "fix", "fixes")} that already failed. ` : ""}With memory I cited ${plural(on.result.used_memories.length, "memory", "memories")} and flagged ${plural(failed.length, "failed fix", "failed fixes")}.`,
      };
    }
    if (diag) {
      const r = diag.result;
      if (!diag.memory_on) return { mood: "idle", word: "My guess", speak: true, text: "Hmm. Memory was off, so that's general advice, like any normal chatbot." };
      if (!r.relevant_memory_found) return { mood: "unsure", word: "My guess", speak: true, text: "I've never seen this one, so that's my best guess. If you fix it, teach me!" };
      return {
        mood: "happy",
        word: "I remember",
        speak: true,
        text: `I've seen this before! Grounded in ${plural(r.used_memories.length, "memory", "memories")}${r.failed_before.length ? `, and I'm avoiding ${plural(r.failed_before.length, "fix", "fixes")} that failed` : ""}. Tick each step as you try it.`,
      };
    }
  }
  if (!memoryOn) return { mood: "idle", text: "Memory is off. I'll answer from general knowledge only.", word: "Hello", speak: false };
  if (!memoriesCount) return { mood: "idle", text: "My memory is empty. Load the samples to give me a past!", word: "Hello", speak: false };
  return { mood: "idle", text: TIPS[tip % TIPS.length](memoriesCount), word: "Hello", speak: false };
}

/* ------------------------------ voice ------------------------------ */

/* Speaks Echo's lines with the browser's built-in voice. Only after the user has
   interacted with the page (browsers block speech before that). */
export function useVoice(enabled) {
  const [speaking, setSpeaking] = useState(false);
  const voice = useRef(null);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const pick = () => {
      const vs = window.speechSynthesis.getVoices().filter((v) => v.lang?.startsWith("en"));
      voice.current =
        vs.find((v) => /aria|jenny|zira|samantha|google us english|female/i.test(v.name)) || vs.find((v) => /natural/i.test(v.name)) || vs[0] || null;
    };
    pick();
    window.speechSynthesis.addEventListener?.("voiceschanged", pick);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", pick);
  }, []);
  useEffect(() => {
    if (!enabled && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, [enabled]);
  const speak = useCallback(
    (text) => {
      if (!enabled || !text || !("speechSynthesis" in window)) return;
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[_*]/g, " ").replace(/\b(INC|FB|TEACH)-/g, "$1 "));
      if (voice.current) u.voice = voice.current;
      u.rate = 1.04;
      u.pitch = 1.25;
      u.onstart = () => setSpeaking(true);
      u.onend = u.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
    },
    [enabled]
  );
  return { speak, speaking };
}

/* Typewriter text for subtitles. */
export function useTypewriter(text, speed = 18) {
  const [shown, setShown] = useState(text || "");
  useEffect(() => {
    if (!text) return setShown("");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(text);
    let i = 0;
    setShown("");
    const step = Math.max(1, Math.round(text.length / 70));
    const id = setInterval(() => {
      i += step;
      setShown(text.slice(0, i));
      if (i >= text.length) clearInterval(id);
    }, speed);
    return () => clearInterval(id);
  }, [text, speed]);
  return shown;
}

export function useCountUp(value, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf;
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / ms);
      setV(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}

// A soft two-note chime, made with Web Audio (no sound files). Plays only when the user has sound on.
let audioCtx;
export function chime(found = true) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    (found ? [659.25, 987.77] : [523.25, 440]).forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.12);
      g.gain.linearRampToValueAtTime(0.08, t + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.6);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.65);
    });
  } catch { /* no audio available: stay silent */ }
}
