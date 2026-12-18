import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Check, Copy, DatabaseZap, FileUp, MessageSquare, Plus, Radio, X } from "lucide-react";
import { api } from "../api.js";
import { RobotSlot } from "../three/SharedRobot.jsx";
import { Cite, Notice, chime, plural } from "../lib.jsx";

// three.js loads in its own file, after the page shows
const MemoryScene = lazy(() => import("../three/MemoryScene.jsx"));

/*
  Incidents: the live alerts inbox. Monitoring tools POST /api/alert; Echo diagnoses
  each alert from memory before anyone opens it. Left: the inbox. Middle: the selected
  alert. Right: Echo, recurring patterns and Slack status.
*/

// Sample alerts for the "Simulate alert" button (reworded, so memory has to match them).
const SAMPLES = [
  { source: "PagerDuty", service: "checkout-api", text: "FATAL: remaining connection slots are reserved for non-replication superuser connections (pg pool, checkout-api after deploy v2.14)" },
  { source: "Datadog", service: "partner-gateway", text: "x509: certificate has expired or is not yet valid: current time is after 2026-12-18T00:00:00Z" },
  { source: "Slack", service: "web-build", text: "<--- Last few GCs ---> FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory" },
  { source: "Grafana", service: "search-indexer", text: "Back-off restarting failed container indexer in pod search-indexer-7c9f: OOMKilled (exit code 137)" },
  { source: "PagerDuty", service: "reports", text: "upstream timed out (110: Connection timed out) while reading response header from upstream, request: GET /export/annual.csv" },
];

const MIN_SAVED_PER_REPEAT = 45;
const SEV = { high: "#ff5c5c", medium: "#ffb020", low: "#5f636d" };
const CONF_PCT = { high: "High", medium: "Medium", low: "Low" };

const firstLine = (t) => (t || "").split("\n")[0];
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const niceDate = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" }) : "—");
function since(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
const monthKey = (d) => (d || "").slice(0, 7);

function usePatterns(memories) {
  return useMemo(() => {
    const by = {};
    memories.filter((m) => m.kind === "incident").forEach((m) => (by[m.topic] = by[m.topic] || []).push(m));
    return Object.entries(by)
      .filter(([, list]) => list.length >= 2)
      .map(([topic, list]) => ({ topic, count: list.length, last: list.map((m) => m.date).sort().at(-1), ids: list.map((m) => m.memory_id) }))
      .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
  }, [memories]);
}

export default function Incidents({ memories, blocked, onLoadSamples, sample, onInvestigate, onOpenMemory, onChanged, voiceOn, demoAlert = 0, onDemoAlertDone }) {
  const [alerts, setAlerts] = useState([]);
  const [slack, setSlack] = useState(false);
  const [pick, setPick] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [narr, setNarr] = useState(null);
  const patterns = usePatterns(memories);
  const incidents = useMemo(() => memories.filter((m) => m.kind === "incident"), [memories]);
  const scene = useRef(null); // Echo + galaxy controls (set when the 3D scene is ready)
  const rootRef = useRef(null);
  const pendingRef = useRef(null);
  const busy = useRef(false);
  const seen = useRef(null); // alert ids already known, to spot new ones from monitoring tools
  const narrTimer = useRef(0);
  const [cardOpen, setCardOpen] = useState(true);
  const [ansH, setAnsH] = useState(0);
  const ansRef = useRef(null);
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 761px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 761px)");
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // keep stars out from under the answer card
  useEffect(() => {
    const el = ansRef.current;
    if (!el) return setAnsH(0);
    const ro = new ResizeObserver(() => setAnsH(el.offsetHeight + 16));
    ro.observe(el);
    return () => ro.disconnect();
  });
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const say = (text, ms = 4000) => {
    clearTimeout(narrTimer.current);
    setNarr(text);
    if (ms) narrTimer.current = setTimeout(() => setNarr(null), ms);
  };

  // the arrival moment: screen shake, red edge flash, Echo turns to the alert
  const alertFx = (a) => {
    if (!reduce && rootRef.current) {
      rootRef.current.classList.remove("shake");
      void rootRef.current.offsetWidth;
      rootRef.current.classList.add("shake");
    }
    const f = document.createElement("div");
    f.className = "alert-flash";
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 950);
    scene.current?.alert();
    say(`New alert${a?.service ? ` · ${a.service}` : ""}${a?.source ? ` · ${a.source}` : ""}`, 0);
  };

  // Echo's verdict: beams to the matching stars and a cheer, or a shrug
  const reveal = async (a) => {
    const r = a.diagnosis?.result || {};
    const ids = (r.used_memories || []).filter((m) => m.kind === "incident").map((m) => m.memory_id);
    if (r.relevant_memory_found && ids.length) {
      scene.current?.match(ids, `${ids[0]} ✓`);
      const topic = memories.find((m) => m.memory_id === ids[0])?.topic;
      const n = topic ? incidents.filter((m) => m.topic === topic).length : ids.length;
      say(`Match: ${ids[0]} · seen ${n}× before`);
      await sleep(900);
      if (!reduce) confetti(scene.current?.headScreen());
      if (voiceOn) chime(true);
    } else {
      scene.current?.noMatch();
      say("New problem: nothing like it in memory yet");
      if (voiceOn) chime(false);
    }
    await sleep(900);
  };

  const refresh = () =>
    api
      .alerts()
      .then((d) => {
        setSlack(d.slack);
        setLoaded(true);
        const fresh = seen.current ? d.alerts.filter((a) => !seen.current.has(a.id)) : [];
        seen.current = new Set(d.alerts.map((a) => a.id));
        setAlerts(d.alerts);
        if (fresh.length && !busy.current) arrive(fresh[0]);
      })
      .catch(() => setLoaded(true));
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15000); // pick up alerts sent by monitoring tools
    return () => {
      clearInterval(t);
      clearTimeout(narrTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // an alert from a monitoring tool: already diagnosed, so play a short version
  const arrive = async (a) => {
    busy.current = true;
    alertFx(a);
    await sleep(700);
    scene.current?.scan();
    say("Echo reads the alert…", 0);
    await sleep(1300);
    await reveal(a);
    setPick(a.id);
    setCardOpen(true);
    busy.current = false;
  };

  const current = alerts.find((a) => a.id === pick) || alerts[0] || null;
  const currentIds = (current?.diagnosis?.result?.used_memories || []).filter((m) => m.kind === "incident").map((m) => m.memory_id).join(",");
  useEffect(() => {
    if (!busy.current) scene.current?.highlight(currentIds ? currentIds.split(",") : []);
  }, [currentIds]);

  const simulate = async () => {
    busy.current = true;
    setCardOpen(true);
    setSending(true);
    setError("");
    const s = SAMPLES[alerts.length % SAMPLES.length];
    const t0 = performance.now();
    alertFx(s);
    const scanAt = setTimeout(() => {
      scene.current?.scan();
      say(`Echo reads the alert and searches ${incidents.length} past incidents…`, 0);
    }, 800);
    try {
      const r = await api.sendAlert(s.text, s.source, s.service);
      await sleep(Math.max(0, 1800 - (performance.now() - t0)));
      seen.current?.add(r.alert.id);
      await reveal(r.alert);
      await morph(pendingRef.current, ansRef.current, reduce);
      setAlerts((list) => [r.alert, ...list.filter((a) => a.id !== r.alert.id)]);
      setPick(r.alert.id);
      onChanged?.();
    } catch (e) {
      clearTimeout(scanAt);
      scene.current?.idle();
      setError(e.message);
      say(null, 1);
    } finally {
      setSending(false);
      busy.current = false;
    }
  };

  // the guided demo asks for one simulated alert
  useEffect(() => {
    if (!demoAlert) return;
    const go = () => (scene.current || !webglOk() ? simulate().finally(() => onDemoAlertDone?.()) : setTimeout(go, 200));
    go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoAlert]);

  // Stats for the whole team: repeats Echo solved from memory, and the time that saved.
  const repeats = alerts.filter((a) => a.diagnosis?.result?.relevant_memory_found).length;
  const savedH = Math.round(((repeats * MIN_SAVED_PER_REPEAT) / 60) * 2) / 2;

  if (!memories.length && loaded) return <EmptyStart onLoadSamples={onLoadSamples} sample={sample} blocked={blocked} onInvestigate={onInvestigate} />;

  const openTopic = (topic, ids) => onOpenMemory?.(memories.find((m) => m.memory_id === ids.at(-1)));

  return (
    <div className="inc inc3" ref={rootRef}>
      <section className="stage3" aria-label="Echo and the memory galaxy">
        <Suspense fallback={null}>
          <MemoryScene incidents={incidents} onReady={(a) => (scene.current = a)} onTopic={openTopic} reserveLeft={wide ? 372 : 0} reserveBottom={wide && cardOpen ? ansH : 0} />
        </Suspense>
        <p className="band-narr" aria-live="polite">
          <i />
          {narr || `Memory galaxy · ${plural(incidents.length, "incident", "incidents")} · ${patterns.length} recurring`}
        </p>
        <p className="stage-stats" title={`Estimate: ${MIN_SAVED_PER_REPEAT} minutes saved for each alert Echo matched to a past incident.`}>
          <span>
            <b>{repeats}</b> solved from memory
          </span>
          <span>
            <b className="lime">
              <Odometer value={`${savedH}h`} />
            </b>{" "}
            saved
          </span>
          <span className={`slack ${slack ? "on" : ""}`} title={slack ? "Diagnoses are posted to Slack" : "Slack not connected (set SLACK_WEBHOOK_URL)"}>
            <i /> Slack
          </span>
        </p>

        <aside className="float inbox3" aria-label="Live alerts">
          <header>
            <b>Live alerts</b>
            <button className="btn btn-primary sm" onClick={simulate} disabled={sending || !!blocked} title="Send a sample alert, as a monitoring tool would">
              {sending ? <span className="spin" /> : <Plus size={14} />} {sending ? "Diagnosing…" : "Simulate alert"}
            </button>
          </header>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="list3">
            {sending && (
              <div className="al3 pending" ref={pendingRef}>
                <span className="sv pulse" />
                <b>New alert arriving…</b>
                <em>searching</em>
              </div>
            )}
            {alerts.map((a) => {
              const r = a.diagnosis?.result || {};
              const hit = (r.used_memories || []).find((m) => m.kind === "incident");
              return (
                <button
                  key={a.id}
                  className={`al3 ${current?.id === a.id && cardOpen ? "on" : ""}`}
                  onClick={() => {
                    setPick(a.id);
                    setCardOpen(true);
                  }}
                  title={a.text}
                >
                  <span className="sv" style={{ background: SEV[r.confidence] || SEV.low }} />
                  <b>{firstLine(a.text)}</b>
                  <em className={r.relevant_memory_found && hit ? "hit" : ""}>{r.relevant_memory_found && hit ? hit.memory_id : "new"}</em>
                </button>
              );
            })}
            {loaded && !alerts.length && !sending && (
              <p className="empty3">
                No alerts yet. Press <b>Simulate alert</b>, or send one to <code>POST /api/alert</code>.
              </p>
            )}
          </div>
        </aside>

        {current && cardOpen && (
          <article className="float answer3" ref={ansRef}>
            <button className="close3" onClick={() => setCardOpen(false)} aria-label="Close the answer">
              <X size={15} />
            </button>
            <AlertDetail key={current.id} a={current} memories={memories} onInvestigate={onInvestigate} onOpenMemory={onOpenMemory} />
          </article>
        )}
      </section>
    </div>
  );
}

const DIGITS = "0123456789".split("");
// numbers roll like a car's odometer when they change
function Odometer({ value }) {
  return (
    <span className="odo" aria-label={value}>
      {String(value)
        .split("")
        .map((c, i) =>
          /\d/.test(c) ? (
            <span className="col" key={i} style={{ transform: `translateY(-${Number(c) * 10}%)` }} aria-hidden="true">
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          ) : (
            <span key={i} aria-hidden="true">
              {c}
            </span>
          ),
        )}
    </span>
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const webglOk = () => !!window.WebGLRenderingContext;

// the "searching" row grows into the answer panel
function morph(fromEl, toEl, instant) {
  if (!fromEl || !toEl || instant) return Promise.resolve();
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  const h = Math.min(b.height, window.innerHeight - b.top - 12);
  const m = document.createElement("div");
  m.className = "morph";
  document.body.appendChild(m);
  const anim = m.animate(
    [
      { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, borderRadius: "0px" },
      { left: `${b.left + 16}px`, top: `${b.top + 12}px`, width: `${b.width - 32}px`, height: `${Math.max(160, h - 24)}px`, borderRadius: "14px" },
    ],
    { duration: 600, easing: "cubic-bezier(.22,1,.36,1)", fill: "forwards" },
  );
  return anim.finished.then(() => {
    m.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" }).finished.then(() => m.remove());
  });
}

// a short burst of lime squares from Echo's head
function confetti(at) {
  if (!at) return;
  const cols = ["#c6f432", "#eaff9c", "#ffffff", "#9ef0ff"];
  for (let i = 0; i < 26; i++) {
    const d = document.createElement("i");
    d.className = "cf";
    const ang = Math.random() * Math.PI * 2, r = 80 + Math.random() * 130;
    d.style.cssText = `left:${at.x}px;top:${at.y}px;background:${cols[i % 4]};--dx:${Math.cos(ang) * r}px;--dy:${Math.sin(ang) * r - 60}px;--r:${Math.random() * 540}deg`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 1200);
  }
}

function AlertDetail({ a, memories, onInvestigate, onOpenMemory }) {
  const r = a.diagnosis?.result || {};
  const hit = (r.used_memories || []).find((m) => m.kind === "incident");
  const topic = hit && memories.find((m) => m.memory_id === hit.memory_id)?.topic;
  const same = topic ? memories.filter((m) => m.kind === "incident" && m.topic === topic) : [];
  const [copied, setCopied] = useState(false);

  // last 12 months, with a dot for each month this kind of problem happened
  const months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      return { key, label: d.toLocaleString("en", { month: "short" }).toUpperCase(), hits: same.filter((m) => monthKey(m.date) === key).length };
    });
  }, [same]);

  const copy = () => {
    const text = [`${a.id}: ${r.likely_cause || ""}`, ...(r.fix_steps || []).map((s, i) => `${i + 1}. ${s.step}`), ...(r.failed_before || []).map((f) => `Don't: ${f.attempt} (${f.memory_id})`)].join("\n");
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <article className="inc-detail">
      <div className="crumb">{[a.id, a.service, a.source].filter(Boolean).join(" · ")}</div>
      <h1 className="clamp">{cap(r.likely_cause) || "No diagnosis"}</h1>
      <p className="sub">{r.relevant_memory_found && hit ? <>Echo matched this to <Cite id={hit.memory_id} /> before anyone opened it.</> : "A new problem: nothing like it in memory yet. This is a best guess."}</p>

      <p className="facts">
        <span className={r.confidence === "high" ? "lime" : ""}>{CONF_PCT[r.confidence] || "Low"} confidence</span>
        {same.length > 0 && <span>Seen {same.length}× before</span>}
        {hit && <span>Last {niceDate(hit.date)}</span>}
        {r.relevant_memory_found && <span>~{MIN_SAVED_PER_REPEAT} min saved</span>}
      </p>
      {same.length > 0 && (
        <div className="past" aria-label="Past incidents like this one">
          {same.slice(-3).map((m) => (
            <button key={m.memory_id} onClick={() => onOpenMemory?.(m)} title={m.title}>
              <b>{m.memory_id}</b> {m.title}
            </button>
          ))}
        </div>
      )}

      <h2 className="sec">Fix that worked</h2>
      {(r.fix_steps || []).map((s, i) => (
        <div className="st" key={i}>
          <i>{String(i + 1).padStart(2, "0")}</i>
          <span>{s.step}</span>
          {s.source === "memory" && s.memory_id ? <Cite id={s.memory_id} /> : <em className="gen">general</em>}
        </div>
      ))}
      {(r.failed_before || []).slice(0, 1).map((f, i) => (
        <div className="st x" key={`x${i}`}>
          <i>
            <X size={13} />
          </i>
          <span>Don't repeat: {f.attempt}</span>
          <Cite id={f.memory_id} />
        </div>
      ))}

      <details className="more">
        <summary>More details</summary>
        {(r.failed_before || []).slice(1).map((f, i) => (
          <div className="st x" key={`xm${i}`}>
            <i>
              <X size={13} />
            </i>
            <span>Don't repeat: {f.attempt}</span>
            <Cite id={f.memory_id} />
          </div>
        ))}
      {same.length > 0 && (
          <>
            <h2 className="sec">History · {topic}</h2>
            <div className="tl" role="img" aria-label={`${topic} happened ${plural(same.length, "time", "times")}: ${same.map((m) => m.date).join(", ")}`}>
              {months.map((m) => (
                <div key={m.key}>
                  {m.hits > 0 && <i title={`${m.hits} in ${m.label}`} />}
                  <span>{m.label}</span>
                </div>
              ))}
            </div>
          </>
        )}


        <h2 className="sec">Alert text</h2>
        <pre className="raw">{a.text}</pre>
      </details>

      <div className="acts">
        <button className="btn btn-glass sm" onClick={() => onInvestigate(a.text)}>
          <ArrowUpRight size={14} /> Open in Ask
        </button>
        <button className="btn btn-glass sm" onClick={copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy summary"}
        </button>
        {a.posted_to_slack && (
          <span className="posted">
            <MessageSquare size={14} /> Posted to Slack
          </span>
        )}
      </div>
    </article>
  );
}

function EmptyStart({ onLoadSamples, sample, blocked, onInvestigate }) {
  return (
    <div className="inc-start">
      <RobotSlot pose="stand" mood="happy" className="inc-start-bot" label="Echo, waiting for its first memory" />
      <div>
        <div className="crumb">GET STARTED</div>
        <h1>Echo's memory is empty.</h1>
        <p className="sub">Give it some past incidents. Then every new alert gets answered from what your team already learned.</p>
        <div className="start-grid">
          <button onClick={onLoadSamples} disabled={!!blocked || sample?.busy}>
            <DatabaseZap size={18} />
            <b>{sample?.busy ? "Loading…" : "Load 15 sample incidents"}</b>
            <span>The fastest way to try it.</span>
          </button>
          <button onClick={() => onInvestigate("", "import")}>
            <FileUp size={18} />
            <b>Import a postmortem</b>
            <span>Paste one; Echo pulls out the cause and fix.</span>
          </button>
          <button onClick={() => onInvestigate("", "teach")}>
            <BookOpen size={18} />
            <b>Teach a lesson</b>
            <span>Write down a fix that worked.</span>
          </button>
        </div>
      </div>
    </div>
  );
}
