import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookMarked,
  Brain,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleX,
  Columns2,
  Copy,
  Download,
  Loader2,
  Mic,
  MicOff,
  Rewind,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TriangleAlert,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { api } from "../api.js";
const Robot3D = lazy(() => import("../three/Robot3D.jsx"));
import { RobotSlot } from "../three/SharedRobot.jsx";
import { Cite, CopyBtn, EXAMPLES, KIND_HEX, KIND_LABEL, Notice, download, matchFailed, plural, toMarkdown, useLink, useTypewriter } from "../lib.jsx";

/* ------------------------------ stage ------------------------------ */

function Stage({ echo, talking, voiceOn, setVoiceOn, elapsed, level, screen, onPick }) {
  const caption = useTypewriter(echo.text);
  const [recent, setRecent] = useState(null);
  useEffect(() => {
    let live = true;
    api.alerts().then((r) => live && setRecent((r.alerts || []).slice(0, 4))).catch(() => live && setRecent([]));
    return () => (live = false);
  }, []);
  const tries = recent && recent.length
    ? recent.map((a) => ({ key: a.id, text: a.text, short: a.text.split("\n")[0], tag: a.diagnosis?.result?.used_memories?.[0]?.memory_id }))
    : EXAMPLES.map((e) => ({ key: e.label, text: e.text, short: e.text.split("\n")[0], tag: e.short }));
  return (
    <aside className="echo-col" aria-label="Echo">
      <div className="echo-bubble" aria-live="polite">
        {caption || "Paste any error. I'll search my memory."}
        {caption.length < (echo.text || "").length && <span className="caret" />}
      </div>
      <RobotSlot pose="stand" mood={echo.mood} level={level} screen={screen} talking={talking || caption.length < (echo.text || "").length} className="robot-stand2" />
      <div className="echo-foot">
        <span className="mood-chip">
          <i /> {{ idle: "standing by", listening: "listening", scanning: "remembering", thinking: "thinking", typing: "writing", happy: "done", unsure: "best guess", alert: "heads up" }[echo.mood]}
        </span>
        {elapsed && <span className="elapsed">answered in {elapsed}s</span>}
        <button className="icon-btn" onClick={() => setVoiceOn(!voiceOn)} aria-label={voiceOn ? "Mute Echo's voice" : "Turn on Echo's voice"} title={voiceOn ? "Mute voice" : "Voice on"}>
          {voiceOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
      </div>
      <section className="side-card">
        <p className="eyebrow">{recent && recent.length ? "Recent alerts" : "Try one"}</p>
        {tries.map((t) => (
          <button key={t.key} className="try-row" onClick={() => onPick(t.text)} title={t.text}>
            <i />
            <span>{t.short}</span>
            {t.tag && <em>{t.tag}</em>}
          </button>
        ))}
      </section>
    </aside>
  );
}

// empty state: the problems that keep coming back, one click to ask about them
function Recurring({ memories = [], onPick }) {
  const groups = {};
  memories.filter((m) => m.kind === "incident" && m.topic).forEach((m) => (groups[m.topic] = groups[m.topic] || []).push(m));
  const list = Object.entries(groups)
    .map(([topic, ms]) => ({ topic, ms: ms.sort((a, b) => (a.date < b.date ? 1 : -1)) }))
    .sort((a, b) => b.ms.length - a.ms.length || (a.ms[0].date < b.ms[0].date ? 1 : -1))
    .slice(0, 6);
  if (!list.length)
    return (
      <section className="recurring empty">
        <p className="eyebrow">How it works</p>
        <p className="muted">I look for the same failure in your team's past, suggest a fix with sources, and learn from what you tick. Load the sample incidents in Memory to try it.</p>
      </section>
    );
  return (
    <section className="recurring">
      <div className="rec-head">
        <p className="eyebrow">Keeps coming back</p>
        <span className="muted">Click one to ask Echo about it</span>
      </div>
      <div className="rec-grid">
        {list.map(({ topic, ms }, i) => (
          <button key={topic} className="rec-card" style={{ animationDelay: `${i * 50}ms` }} onClick={() => onPick(ms[0].title || topic)}>
            <span className="rec-top">
              <b>{topic}</b>
              {ms.length > 1 && <em>{ms.length}×</em>}
            </span>
            <span className="rec-title">{ms[0].title}</span>
            <span className="rec-ids">
              {ms.slice(0, 3).map((m) => (
                <i key={m.memory_id}>{m.memory_id}</i>
              ))}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------ composer / live progress ------------------------------ */

// talk to Echo: speech becomes the error text (Chrome / Edge only)
const Speech = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
function MicButton({ setErrorText, disabled }) {
  const [on, setOn] = useState(false);
  const rec = useRef(null);
  useEffect(() => () => rec.current?.abort(), []);
  if (!Speech) return null;
  const toggle = () => {
    if (on) return rec.current?.stop();
    const r = new Speech();
    r.lang = "en-US";
    r.interimResults = true;
    r.continuous = true;
    let base = "";
    setErrorText((t) => {
      base = t ? t.trimEnd() + " " : "";
      return t;
    });
    r.onresult = (e) => {
      const said = Array.from(e.results, (x) => x[0].transcript).join(" ");
      setErrorText(base + said);
    };
    r.onend = () => setOn(false);
    r.onerror = () => setOn(false);
    rec.current = r;
    r.start();
    setOn(true);
  };
  return (
    <button type="button" className={`icon-btn mic ${on ? "live" : ""}`} onClick={toggle} disabled={disabled} aria-pressed={on} aria-label={on ? "Stop listening" : "Describe the problem out loud"} title={on ? "Stop listening" : "Talk to Echo"}>
      {on ? <MicOff size={16} /> : <Mic size={16} />}
    </button>
  );
}

function Composer({ errorText, setErrorText, memoryOn, setMemoryOn, onDiagnose, onCompare, blocked, busy, compact, inputRef }) {
  return (
    <section className={`composer card glass ${compact ? "compact" : ""}`}>
      <div className="composer-head">
        <h2>What broke?</h2>
        <button className={`toggle ${memoryOn ? "on" : ""}`} role="switch" aria-checked={memoryOn} onClick={() => setMemoryOn(!memoryOn)}>
          <span className="toggle-knob" />
          <span>Memory {memoryOn ? "on" : "off"}</span>
        </button>
      </div>
      <textarea
        ref={inputRef}
        rows={compact ? 2 : 4}
        value={errorText}
        onChange={(e) => setErrorText(e.target.value)}
        onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && !busy && !blocked && onDiagnose()}
        placeholder="Paste an error or a few log lines…"
        aria-label="Error message or log"
        spellCheck={false}
      />
      <div className="composer-foot">
        <div className="chips">
          {EXAMPLES.map((ex) => (
            <button key={ex.label} className="chip" onClick={() => setErrorText(ex.text)} title={ex.text}>
              {ex.short}
            </button>
          ))}
        </div>
        <div className="composer-actions">
          <MicButton setErrorText={setErrorText} disabled={busy} />
          <button className="btn btn-glass" onClick={onCompare} disabled={busy || blocked} title="Same error, with and without memory">
            <Columns2 size={16} /> Compare
          </button>
          <button className="btn btn-primary" onClick={onDiagnose} disabled={busy || blocked}>
            <Sparkles size={16} /> Diagnose <kbd>Ctrl ↵</kbd>
          </button>
        </div>
      </div>
    </section>
  );
}

function LiveRun({ run }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 200);
    return () => clearInterval(id);
  }, []);
  const now = performance.now();
  const secs = (a, b) => `${(((b ?? now) - a) / 1000).toFixed(1)}s`;
  return (
    <section className="live card glass" aria-live="polite" aria-label="Progress">
      <div className="live-head">
        <h2>{run.mode === "compare" ? "Comparing two answers" : "Working on it"}</h2>
        <span className="timer">{secs(run.startedAt)}</span>
      </div>
      <ol className="live-steps">
        {run.stages.map((s, i) => (
          <li key={s.key} className={s.state}>
            <span className="live-dot">{s.state === "done" ? <Check size={14} /> : s.state === "now" ? <Loader2 size={14} className="spin" /> : i + 1}</span>
            <span className="live-label">{s.label}</span>
            {s.detail && <span className="live-detail">{s.detail}</span>}
            <span className="live-time">{s.t0 ? secs(s.t0, s.t1) : ""}</span>
          </li>
        ))}
      </ol>
      {run.memories && run.memories.length > 0 && (
        <div className="live-mems">
          {run.memories.map((m, i) => (
            <span key={m.memory_id} className="mem-chip" style={{ "--kc": KIND_HEX[m.kind], animationDelay: `${i * 80}ms` }}>
              <i />
              {m.memory_id}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------ answer ------------------------------ */

function Step({ s, i, result, setResult, locked, failedHit }) {
  const { lit, handlers } = useLink(s.memory_id);
  return (
    <li className={`step ${lit ? "lit" : ""} ${result ? `r-${result}` : ""}`} {...handlers} style={{ animationDelay: `${120 + i * 70}ms` }}>
      <span className="step-n">{i + 1}</span>
      <div className="step-body">
        <p>{s.step}</p>
        <div className="step-tags">
          {s.source === "memory" ? <Cite id={s.memory_id} prefix="from " /> : <span className="tag tag-gen">general</span>}
          {s.risky && (
            <span className="tag tag-risk">
              <ShieldAlert size={12} /> risky
            </span>
          )}
          {failedHit && <span className="tag tag-bad">already failed · {failedHit.memory_id}</span>}
          <CopyBtn text={s.step} label="Copy step" />
        </div>
        {s.risky && (
          <div className="risk">
            <TriangleAlert size={14} /> {s.warning || "This can affect a running system. Check and back up first."}
          </div>
        )}
      </div>
      {setResult && (
        <div className="tick" role="group" aria-label={`Did step ${i + 1} work?`}>
          <button className={`tk yes ${result === "worked" ? "on" : ""}`} aria-pressed={result === "worked"} disabled={locked} onClick={() => setResult(i, result === "worked" ? null : "worked")} title="Worked">
            <Check size={15} />
          </button>
          <button className={`tk no ${result === "failed" ? "on" : ""}`} aria-pressed={result === "failed"} disabled={locked} onClick={() => setResult(i, result === "failed" ? null : "failed")} title="Didn't work">
            <X size={15} />
          </button>
        </div>
      )}
    </li>
  );
}

function FailedItem({ f }) {
  const { lit, handlers } = useLink(f.memory_id);
  return (
    <li className={lit ? "lit" : ""} {...handlers}>
      <s>{f.attempt}</s>
      <Cite id={f.memory_id} />
    </li>
  );
}

function SaveBar({ diag, results, setAll, saved, setSaved, onSaved }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const n = diag.result.fix_steps.length;
  const marked = Object.values(results).filter(Boolean);
  const w = marked.filter((r) => r === "worked").length;

  async function save(override) {
    setSaving(true);
    setError(null);
    try {
      const steps = override
        ? diag.result.fix_steps.map((_, i) => ({ index: i, result: override }))
        : Object.entries(results)
            .filter(([, r]) => r)
            .map(([i, r]) => ({ index: Number(i), result: r }));
      if (override) setAll(override);
      const r = await api.feedback(diag.id, n ? { steps } : { worked: override === "worked" });
      const ww = steps.filter((s) => s.result === "worked").length;
      const text = `${r.memory_id} · ${ww} worked, ${steps.length - ww} failed`;
      setSaved({ id: r.memory_id });
      if (!r.already_saved) onSaved({ kind: "feedback", text, id: r.memory_id });
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (saved)
    return (
      <div className="savebar saved">
        <span className="save-check">
          <Check size={16} />
        </span>
        <div>
          <b>Saved to memory as {saved.id}</b>
          <span>Next time I'll prefer what worked and avoid what failed.</span>
        </div>
      </div>
    );
  return (
    <div className="savebar">
      <div className="save-q">
        <b>Did it work?</b>
        <span>{marked.length ? `${marked.length} of ${n} marked · ${w} worked, ${marked.length - w} failed` : "Tick ✓ or ✗ on each step, or answer for all."}</span>
        <div className="meter">
          <span className="m-yes" style={{ width: `${n ? (w / n) * 100 : 0}%` }} />
          <span className="m-no" style={{ width: `${n ? ((marked.length - w) / n) * 100 : 0}%` }} />
        </div>
      </div>
      <div className="save-actions">
        {marked.length ? (
          <button className="btn btn-primary" disabled={saving} onClick={() => save(null)}>
            {saving ? <Loader2 size={16} className="spin" /> : <BookMarked size={16} />} Save to memory
          </button>
        ) : (
          <>
            <button className="btn btn-ok" disabled={saving} onClick={() => save("worked")}>
              <CircleCheck size={16} /> All worked
            </button>
            <button className="btn btn-bad" disabled={saving} onClick={() => save("failed")}>
              <CircleX size={16} /> Didn't work
            </button>
          </>
        )}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}

function Remembered({ diag }) {
  const [open, setOpen] = useState(false);
  const used = new Set(diag.result.used_memories.map((m) => m.memory_id));
  return (
    <section className="card glass remembered">
      <button className="rem-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="ic ic-violet">
          <Brain size={17} />
        </span>
        <h3>What I remembered</h3>
        <span className="count">{diag.memory_on ? diag.memories.length : "off"}</span>
        <ChevronDown size={18} className={`chev ${open ? "up" : ""}`} />
      </button>
      {open && (
        <div className="rem-grid">
          {!diag.memory_on && <p className="muted">Memory was off, so nothing was recalled.</p>}
          {diag.memory_on && !diag.memories.length && <p className="muted">Nothing came back. Load the sample incidents first.</p>}
          {diag.memories.map((m) => (
            <RememberedItem key={m.memory_id} m={m} used={used.has(m.memory_id)} />
          ))}
        </div>
      )}
    </section>
  );
}

function RememberedItem({ m, used }) {
  const { lit, handlers } = useLink(m.memory_id);
  return (
    <article className={`rem-item ${used ? "used" : ""} ${lit ? "lit" : ""}`} style={{ "--kc": KIND_HEX[m.kind] }} {...handlers} tabIndex={0}>
      <header>
        <i />
        <b>{m.memory_id}</b>
        <span>{m.date}</span>
        <em>{used ? "used" : "not used"}</em>
      </header>
      {m.title && <h4>{m.title}</h4>}
      <p>{m.facts.slice(0, 2).map((f) => f.split(" | ")[0]).join(" ")}</p>
    </article>
  );
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const shortDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
  return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}` : "BEFORE";
};
// the past incident this answer leans on, with its details
function flashbackOf(diag) {
  if (!diag?.memory_on || !diag.result?.relevant_memory_found) return null;
  const used = diag.result.used_memories.find((m) => m.kind === "incident");
  if (!used) return null;
  const full = (diag.memories || []).find((m) => m.memory_id === used.memory_id) || {};
  return { ...used, title: full.title, facts: full.facts || [] };
}

function Flashback({ diag }) {
  const f = flashbackOf(diag);
  if (!f) return null;
  return (
    <section className="flashback card" aria-label="Flashback to a past incident">
      <div className="fb-film" aria-hidden="true">
        <Rewind size={18} />
      </div>
      <div className="fb-body">
        <span className="fb-kicker">Flashback · {f.date}</span>
        <h3>
          <b>{f.memory_id}</b> {f.title}
        </h3>
        {f.why_relevant && <p className="fb-why">{f.why_relevant}</p>}
        {f.facts.slice(0, 2).map((x, i) => (
          <p key={i} className="fb-fact">
            {x.split(" | ")[0]}
          </p>
        ))}
      </div>
    </section>
  );
}

function Answer({ diag, onLearned, failedRef }) {
  const r = diag.result;
  const [results, setResults] = useState({});
  const [saved, setSaved] = useState(null);
  const conf = { low: 1, medium: 2, high: 3 }[r.confidence] || 1;
  const setResult = (i, v) => setResults((x) => ({ ...x, [i]: v }));
  const setAll = (v) => setResults(Object.fromEntries(r.fix_steps.map((_, i) => [i, v])));
  const seen = r.used_memories.filter((m) => m.kind === "incident").length;
  const readonly = !!failedRef; // the "without memory" side of Compare is for reading only

  return (
    <div className="answer">
      {!readonly && <Flashback diag={diag} />}
      <div className="answer-meta">
        {diag.memory_on ? (
          r.relevant_memory_found ? (
            <span className="pill pill-hot">
              <Sparkles size={14} /> {seen ? `Seen ${seen}× before` : "From your lessons"}
            </span>
          ) : (
            <span className="pill pill-warn">New to me</span>
          )
        ) : (
          <span className="pill">General knowledge</span>
        )}
        <span className="pill">
          <span className={`conf c${conf}`}>
            <i />
            <i />
            <i />
          </span>
          {r.confidence} confidence
        </span>
        {r.used_memories.length > 0 && <span className="pill">{plural(r.used_memories.length, "memory", "memories")} used</span>}
        <div className="answer-tools">
          <button className="icon-btn" onClick={() => navigator.clipboard?.writeText(toMarkdown(diag))} title="Copy report" aria-label="Copy report">
            <Copy size={15} />
          </button>
          <button className="icon-btn" onClick={() => download(`incident-report-${diag.id.slice(0, 6)}.md`, toMarkdown(diag))} title="Export .md" aria-label="Export report">
            <Download size={15} />
          </button>
        </div>
      </div>

      <div className="answer-grid">
        <section className="card glass cause-card">
          <h3 className="label">Likely cause</h3>
          <p className="cause">{r.likely_cause ? r.likely_cause[0].toUpperCase() + r.likely_cause.slice(1) : ""}</p>
          {diag.memory_on && r.relevant_memory_found && (
            <div className="cause-cites">
              {r.used_memories.map((m) => (
                <Cite key={m.memory_id} id={m.memory_id} />
              ))}
            </div>
          )}
        </section>

        <section className="card glass todo-card">
          <h3 className="label">What to do</h3>
          {!r.fix_steps.length && <p className="muted">No specific steps suggested.</p>}
          <ol className="steps">
            {r.fix_steps.map((s, i) => (
              <Step key={i} s={s} i={i} result={results[i]} setResult={readonly ? null : setResult} locked={!!saved} failedHit={failedRef ? matchFailed(s.step, failedRef) : null} />
            ))}
          </ol>
        </section>

        <section className="card glass dont-card">
          <h3 className="label">
            Don't do this <span className="count bad">{r.failed_before.length}</span>
          </h3>
          {r.failed_before.length ? (
            <ul className="dont">
              {r.failed_before.map((f, i) => (
                <FailedItem key={i} f={f} />
              ))}
            </ul>
          ) : (
            <p className="muted">{diag.memory_on ? "Nothing has failed before for this problem." : "I can't know this without memory."}</p>
          )}
          {r.general_advice.length > 0 && (
            <>
              <h3 className="label gap">Also worth checking</h3>
              <ul className="advice">
                {r.general_advice.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <p className="caveat">
        <CircleAlert size={14} /> {r.caveat}
      </p>
      {!readonly && <SaveBar diag={diag} results={results} setAll={setAll} saved={saved} setSaved={setSaved} onSaved={onLearned} />}
      {!readonly && <Remembered diag={diag} />}
    </div>
  );
}

function CompareView({ pair, onLearned, level }) {
  const [side, setSide] = useState("on");
  const [off, on] = pair;
  const failed = on.result.failed_before;
  const repeats = off.result.fix_steps.filter((s) => matchFailed(s.step, failed)).length;
  const metrics = [
    { k: "Past incidents cited", a: off.result.used_memories.length, b: on.result.used_memories.length },
    { k: "Repeats a failed fix", a: repeats, b: on.result.fix_steps.filter((s) => matchFailed(s.step, failed)).length, lower: true },
    { k: "Failed fixes flagged", a: off.result.failed_before.length, b: failed.length },
  ];
  const fb = flashbackOf(on);
  return (
    <div className="compare">
      <div className="duel card">
        <div className="duel-side twin">
          <Suspense fallback={null}><Robot3D pose="stand" twin mood="unsure" className="robot-duel" label="The forgetful twin: no memory" /></Suspense>
          <b>Forgetful twin</b>
          <span>No memory. Guesses{repeats ? `, and repeats ${repeats} fix${repeats > 1 ? "es" : ""} that already failed` : ""}.</span>
        </div>
        <div className="duel-vs">VS</div>
        <div className="duel-side echo">
          <Suspense fallback={null}><Robot3D pose="stand" mood={on.result.relevant_memory_found ? "happy" : "unsure"} level={level} className="robot-duel" label="Echo: with memory" /></Suspense>
          <b>Echo</b>
          <span>{fb ? `Remembers ${fb.memory_id} from ${fb.date}.` : on.result.relevant_memory_found ? "Remembers your lessons." : "Nothing similar in memory yet."}</span>
        </div>
      </div>
      <div className="compare-top">
        <div className="seg" role="tablist" aria-label="Which answer">
          <button role="tab" aria-selected={side === "off"} className={side === "off" ? "on" : ""} onClick={() => setSide("off")}>
            Without memory
          </button>
          <button role="tab" aria-selected={side === "on"} className={side === "on" ? "on" : ""} onClick={() => setSide("on")}>
            With memory
          </button>
        </div>
        <div className="metrics">
          {metrics.map((m) => (
            <div key={m.k} className={`metric ${m.lower ? "lower" : ""}`}>
              <span>{m.k}</span>
              <b>
                <em className="a">{m.a}</em>
                <ArrowRight size={13} />
                <em className="b">{m.b}</em>
              </b>
            </div>
          ))}
        </div>
      </div>
      {side === "off" ? <Answer key={off.id} diag={off} failedRef={failed} /> : <Answer key={on.id} diag={on} onLearned={onLearned} />}
    </div>
  );
}

/* ------------------------------ view ------------------------------ */

export default function Investigate(props) {
  const { run, diag, pair, diagError, echo, talking, voiceOn, setVoiceOn, onClear, onLearned, blocked, level = 0 } = props;
  const shown = pair ? pair[1] : diag;
  const [screen, setScreen] = useState(null);
  const shownId = shown?.id;
  useEffect(() => {
    const f = flashbackOf(shown);
    if (!f || run) return;
    setScreen({ kind: "flashback", text: shortDate(f.date) });
    const id = setTimeout(() => setScreen(null), 3500);
    return () => clearTimeout(id);
  }, [shownId, run]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (text) => {
    props.setErrorText(text);
    props.inputRef?.current?.focus();
  };
  return (
    <div className="investigate ask2">
      <div className="ask-main">
        {run ? <LiveRun run={run} /> : <Composer {...props} busy={!!run} blocked={!!blocked} compact={!!shown} />}
        {diagError && <Notice kind={diagError.kind}>{diagError.text}</Notice>}
        {shown && !run && (
          <div className="your-error">
            <span className="label">Your error</span>
            <code>{shown.error.length > 160 ? `${shown.error.slice(0, 160)}…` : shown.error}</code>
            <button className="btn btn-glass sm" onClick={onClear}>
              <RotateCcw size={14} /> New
            </button>
          </div>
        )}
        {!run && pair && <CompareView pair={pair} onLearned={onLearned} level={level} />}
        {!run && !pair && diag && <Answer key={diag.id} diag={diag} onLearned={onLearned} />}
        {!run && !shown && <Recurring memories={props.memories} onPick={pick} />}
      </div>
      <Stage echo={echo} talking={talking} voiceOn={voiceOn} setVoiceOn={setVoiceOn} elapsed={!run && shown?.elapsed} level={level} screen={screen} onPick={pick} />
    </div>
  );
}

export { KIND_LABEL };
