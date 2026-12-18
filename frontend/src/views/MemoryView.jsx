import { useEffect, useRef, useState } from "react";
import { DatabaseZap, Download, Loader2, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import { api } from "../api.js";
import { RobotSlot } from "../three/SharedRobot.jsx";
import { KIND_HEX, KIND_LABEL, KIND_PLURAL, Notice, ago, plural } from "../lib.jsx";

export default function MemoryView({ level = 0, memories, status, mood, talking, focus, setFocus, picked, setPicked, onChanged, loadSamples, sample, blocked, askReset, setAskReset, children }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [confirm, setConfirm] = useState(null); // memory id or "reset"
  const [working, setWorking] = useState(null);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (picked) {
      setQ(picked.memory_id);
      setKind("all");
    }
  }, [picked]);
  useEffect(() => {
    if (askReset) {
      setConfirm("reset");
      setAskReset(false);
    }
  }, [askReset, setAskReset]);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), confirm === "reset" ? 12000 : 4000);
    return () => clearTimeout(t);
  }, [confirm]);

  async function forget(id) {
    if (confirm !== id) return setConfirm(id);
    setWorking(id);
    setMsg(null);
    try {
      await api.forget(id);
      setMsg({ kind: "success", text: `${id} forgotten. I won't recall it again.` });
      onChanged({ forgot: id });
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setWorking(null);
      setConfirm(null);
    }
  }

  async function reset() {
    if (confirm !== "reset") return setConfirm("reset");
    setWorking("reset");
    setMsg(null);
    try {
      const r = await api.reset();
      setMsg({
        kind: "success",
        text: `Demo reset. Forgot ${r.removed.length} feedback and lesson ${r.removed.length === 1 ? "memory" : "memories"}${r.restored_incidents ? `, restored ${r.restored_incidents} incidents` : ""}. ${r.incidents} incidents in memory.`,
      });
      onChanged({ reset: true });
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setWorking(null);
      setConfirm(null);
    }
  }

  const counts = { incident: 0, feedback: 0, teaching: 0 };
  memories.forEach((m) => counts[m.kind] !== undefined && counts[m.kind]++);
  // topics that happened more than once: the ones worth remembering
  const topics = {};
  memories.forEach((m) => m.kind === "incident" && m.topic && (topics[m.topic] = (topics[m.topic] || 0) + 1));
  const recurring = Object.entries(topics).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
  // incidents per month, last 12 months
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const perMonth = months.map((k) => memories.filter((m) => (m.date || "").startsWith(k)).length);
  const peak = Math.max(1, ...perMonth);
  const [topic, setTopic] = useState(null);

  const ql = q.toLowerCase();
  const list = memories
    .filter((m) => kind === "all" || m.kind === kind)
    .filter((m) => !topic || m.topic === topic)
    .filter((m) => !ql || `${m.memory_id} ${m.title} ${m.topic} ${m.date}`.toLowerCase().includes(ql))
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const newest = list[0]?.memory_id;

  return (
    <div className="memory-view mem2">
      <div className="mem-main">
        <div className="mem-kpis">
          <div className="kpi">
            <small>Incidents remembered</small>
            <b>{counts.incident}</b>
          </div>
          <div className="kpi">
            <small>Keep coming back</small>
            <b className="lime">{plural(recurring.length, "topic", "topics")}</b>
          </div>
          <div className="kpi">
            <small>Lessons and feedback</small>
            <b>{counts.teaching + counts.feedback}</b>
          </div>
          <div className="kpi">
            <small>Last 12 months</small>
            <div className="spark" aria-label={`Incidents per month: ${perMonth.join(", ")}`}>
              {perMonth.map((n, i) => (
                <i key={i} className={n === peak && n > 0 ? "h" : ""} style={{ height: `${Math.max(8, (n / peak) * 100)}%` }} title={`${months[i]}: ${n}`} />
              ))}
            </div>
          </div>
        </div>

        <div className="mem-tools">
          <label className="search sm">
            <Search size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search memories" aria-label="Search memories" />
          </label>
          <div className="chips" role="group" aria-label="Filter">
            {["all", "incident", "teaching", "feedback"].map((k) => (
              <button key={k} className={`chip ${kind === k && !topic ? "on" : ""}`} aria-pressed={kind === k && !topic} onClick={() => (setKind(k), setTopic(null))}>
                {KIND_PLURAL[k]} <span>{k === "all" ? memories.length : counts[k]}</span>
              </button>
            ))}
            {recurring.slice(0, 5).map(([t, n]) => (
              <button key={t} className={`chip topic ${topic === t ? "on" : ""}`} aria-pressed={topic === t} onClick={() => (setTopic(topic === t ? null : t), setKind("all"))}>
                {t} <em>{n}×</em>
              </button>
            ))}
          </div>
        </div>

        {sample.msg && <Notice kind={sample.msg.kind}>{sample.msg.text}</Notice>}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        {confirm === "reset" && <Notice kind="warning">Reset forgets every feedback and lesson, and keeps (or restores) the 15 sample incidents.</Notice>}

        <div className="mem-cards">
          {!list.length && <p className="muted">{memories.length ? "No memories match." : "Memory is empty. Load the sample incidents to start."}</p>}
          {list.map((m, i) => (
            <article
              key={m.memory_id}
              className={`mcard ${picked?.memory_id === m.memory_id || focus?.id === m.memory_id ? "focus" : ""} ${m.memory_id === newest && !q && !topic ? "new" : ""}`}
              style={{ "--kc": KIND_HEX[m.kind], animationDelay: `${Math.min(i, 12) * 25}ms` }}
              onMouseEnter={() => setFocus({ id: m.memory_id, src: "list" })}
              onMouseLeave={() => setFocus((f) => (f?.src === "list" ? null : f))}
            >
              <div className="mcard-top">
                <i />
                <b>{m.memory_id}</b>
                <span>{ago(m.date) || m.date}</span>
                {m.kind !== "incident" && <span className="kind">{KIND_LABEL[m.kind]}</span>}
                {m.kind === "incident" && topics[m.topic] > 1 && <em>{topics[m.topic]}×</em>}
              </div>
              <h4>{m.title || "Untitled memory"}</h4>
              {m.kind === "incident" && m.topic && <p>{m.topic}</p>}
              {m.result && <p>result: {m.result}</p>}
              <button
                className={`forget ${confirm === m.memory_id ? "armed" : ""}`}
                onClick={() => forget(m.memory_id)}
                disabled={!!working || blocked}
                aria-label={confirm === m.memory_id ? `Confirm: forget ${m.memory_id}` : `Forget ${m.memory_id}`}
              >
                {working === m.memory_id ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}
                <span>{confirm === m.memory_id ? "Confirm" : "Forget"}</span>
              </button>
            </article>
          ))}
        </div>
      </div>

      <aside className="mem-side">
        <div className="mem-echo">
          <RobotSlot
            pose="orb"
            level={level}
            mood={mood}
            talking={talking}
            orb={memories.map((m) => m.kind)}
            orbFocus={memories.findIndex((m) => m.memory_id === (focus?.id || picked?.memory_id))}
            className="robot-orb2"
            label={`Echo holding ${memories.length} memories`}
          />
          <GrowthChip level={level} />
        </div>
        {children}
        <div className="mem-admin">
          <BackupButtons blocked={blocked} setMsg={setMsg} onChanged={onChanged} />
          <button className="btn btn-glass sm" onClick={loadSamples} disabled={sample.busy || blocked}>
            {sample.busy ? <Loader2 size={14} className="spin" /> : <DatabaseZap size={14} />} {sample.busy ? "Writing…" : "Load samples"}
          </button>
          <button className={`btn btn-glass sm ${confirm === "reset" ? "danger" : ""}`} onClick={reset} disabled={!!working || blocked}>
            {working === "reset" ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
            {confirm === "reset" ? "Click again" : "Reset demo"}
          </button>
        </div>
      </aside>
    </div>
  );
}

// Echo grows as it learns: what it has earned and what comes next
const UNLOCKS = [
  [10, "a gold badge"],
  [25, "glowing ears"],
  [50, "a graduation cap"],
];
function GrowthChip({ level }) {
  const next = UNLOCKS.find(([n]) => level < n);
  const got = UNLOCKS.filter(([n]) => level >= n).length;
  return (
    <div className="growth-chip" title="Echo grows as your team teaches it">
      <span className="growth-dots" aria-hidden="true">
        {UNLOCKS.map(([n]) => (
          <i key={n} className={level >= n ? "on" : ""} />
        ))}
      </span>
      {next ? `${next[0] - level} more to unlock ${next[1]}` : "Fully grown!"}
      <span className="sr-only">{got} of 3 unlocked</span>
    </div>
  );
}

// keep a copy of every memory as a file, and load it back
function BackupButtons({ blocked, setMsg, onChanged }) {
  const [busy, setBusy] = useState(null);
  const file = useRef(null);
  const backup = async () => {
    setBusy("backup");
    setMsg(null);
    try {
      const data = await api.backup();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `recall-backup-${data.exported_at.slice(0, 10)}.json` });
      a.click();
      URL.revokeObjectURL(url);
      setMsg({ kind: "success", text: `Backed up ${data.memories.length} memories to a file.` });
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setBusy(null);
    }
  };
  const restore = async (f) => {
    if (!f) return;
    setBusy("restore");
    setMsg(null);
    try {
      const data = JSON.parse(await f.text());
      const r = await api.restore(data);
      setMsg({ kind: "success", text: `Restored ${r.restored} memories from ${f.name}.` });
      onChanged?.({ restored: r.restored });
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof SyntaxError ? "That file is not a Recall backup." : e.message });
    } finally {
      setBusy(null);
      if (file.current) file.current.value = "";
    }
  };
  return (
    <>
      <button className="btn btn-glass sm" onClick={backup} disabled={!!busy || blocked} title="Download every memory as a file">
        {busy === "backup" ? <Loader2 size={16} className="spin" /> : <Download size={14} />} Back up
      </button>
      <button className="btn btn-glass sm" onClick={() => file.current?.click()} disabled={!!busy || blocked} title="Load memories from a backup file">
        {busy === "restore" ? <Loader2 size={16} className="spin" /> : <Upload size={14} />} Restore
      </button>
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => restore(e.target.files?.[0])} />
    </>
  );
}
