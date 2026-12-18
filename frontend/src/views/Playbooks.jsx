import { useRef, useState } from "react";
import { BookOpen, CircleCheck, CircleX, FileUp, GraduationCap, Loader2, Send } from "lucide-react";
import { api } from "../api.js";
import { KIND_HEX, Notice, ago } from "../lib.jsx";

// paste or drop a postmortem / Slack thread: Echo reads it and saves the incident
function ImportCard({ blocked, onImported }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const file = useRef(null);
  const readFile = async (f) => {
    if (!f) return;
    if (f.size > 200_000) return setMsg({ kind: "error", text: "That file is too big. Paste the important part instead." });
    setText(await f.text());
  };
  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.importPostmortem(text);
      setMsg({ kind: "success", text: `Saved ${r.id}: ${r.title}. Secrets, emails and IPs were hidden.` });
      setText("");
      onImported?.();
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="card glass import-card"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        readFile(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="card-title">
        <span className="ic ic-violet">
          <FileUp size={17} />
        </span>
        <h3>Import a postmortem</h3>
      </div>
      <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a postmortem, a Slack thread or incident notes, or drop a .md / .txt file here" />
      <div className="import-row">
        <button type="button" className="btn btn-glass sm" onClick={() => file.current?.click()}>
          <FileUp size={14} /> Choose file
        </button>
        <input ref={file} type="file" accept=".md,.txt,.markdown,.log" hidden onChange={(e) => readFile(e.target.files?.[0])} />
        <button type="button" className="btn btn-primary sm" disabled={busy || blocked || text.trim().length < 40} onClick={go}>
          {busy ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
          {busy ? "Reading…" : "Save as incident"}
        </button>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </section>
  );
}

export default function Playbooks({ memories, teach, setTeachForm, submitTeach, blocked, onOpenMemory, compact, onImported }) {
  const { form, saving, msg } = teach;
  const set = (k) => (e) => setTeachForm({ ...form, [k]: e.target.value });
  const lessons = memories.filter((m) => m.kind === "teaching").sort((a, b) => (a.date < b.date ? 1 : -1));
  const feedback = memories.filter((m) => m.kind === "feedback").sort((a, b) => (a.date < b.date ? 1 : -1));

  const [tab, setTab] = useState("teach");
  if (compact)
    return (
      <section className="teach2">
        <div className="seg sm" role="tablist" aria-label="Add to memory">
          <button role="tab" aria-selected={tab === "teach"} className={tab === "teach" ? "on" : ""} onClick={() => setTab("teach")}>
            Teach a lesson
          </button>
          <button role="tab" aria-selected={tab === "import"} className={tab === "import" ? "on" : ""} onClick={() => setTab("import")}>
            Import postmortem
          </button>
        </div>
        {tab === "import" ? (
          <ImportCard blocked={blocked} onImported={onImported} />
        ) : (
          <form
            className="teach-fields"
            onSubmit={(e) => {
              e.preventDefault();
              submitTeach();
            }}
          >
            <input value={form.problem} onChange={set("problem")} placeholder="What broke?" aria-label="Problem or error" />
            <textarea rows={2} value={form.worked} onChange={set("worked")} placeholder="What fixed it?" aria-label="What worked" />
            <textarea rows={2} value={form.failed} onChange={set("failed")} placeholder="What didn't work? (optional)" aria-label="What failed" />
            <button className="btn btn-primary" type="submit" disabled={saving || blocked}>
              {saving ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
              {saving ? "Saving…" : "Save to memory"}
            </button>
            {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          </form>
        )}
      </section>
    );
  return (
    <div className="playbooks">
      {!compact && <header className="page-head">
        <div>
          <h1>Playbooks</h1>
          <p>Lessons you teach and feedback you give. Echo uses them in every answer, and never repeats what you marked as failed.</p>
        </div>
      </header>}

      <div className="pb-grid">
        <section className="card glass teach-card">
          <div className="card-title">
            <span className="ic ic-violet">
              <GraduationCap size={17} />
            </span>
            <h3>Teach Echo a lesson</h3>
          </div>
          <form
            className="teach-fields"
            onSubmit={(e) => {
              e.preventDefault();
              submitTeach();
            }}
          >
            <label className="field">
              <span>Problem or error</span>
              <input value={form.problem} onChange={set("problem")} placeholder="Redis connection refused after node upgrade" />
            </label>
            <label className="field ok">
              <span>
                <CircleCheck size={14} /> What worked
              </span>
              <textarea rows={3} value={form.worked} onChange={set("worked")} placeholder="Pointed REDIS_HOST at the service DNS name" />
            </label>
            <label className="field bad">
              <span>
                <CircleX size={14} /> What failed
              </span>
              <textarea rows={3} value={form.failed} onChange={set("failed")} placeholder="Restarting the pods (the stale IP came back)" />
            </label>
            <button className="btn btn-primary" type="submit" disabled={saving || blocked}>
              {saving ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
              {saving ? "Saving…" : "Save to memory"}
            </button>
            {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          </form>
        </section>

        <div className="pb-lists">
          <ImportCard blocked={blocked} onImported={onImported} />
          <PbList title="Lessons" icon={BookOpen} items={lessons} empty="No lessons yet. Teach one on the left." onOpenMemory={onOpenMemory} />
          <PbList title="Feedback" icon={CircleCheck} items={feedback} empty="Tick ✓ or ✗ on a fix plan and save it. It shows up here." onOpenMemory={onOpenMemory} />
        </div>
      </div>
    </div>
  );
}

function PbList({ title, icon: Icon, items, empty, onOpenMemory }) {
  return (
    <section className="card glass pb-list">
      <div className="card-title">
        <span className="ic ic-amber">
          <Icon size={17} />
        </span>
        <h3>{title}</h3>
        <span className="chip-mini">{items.length}</span>
      </div>
      {!items.length && <p className="muted">{empty}</p>}
      <ul>
        {items.map((m) => (
          <li key={m.memory_id}>
            <button onClick={() => onOpenMemory(m)} style={{ "--kc": KIND_HEX[m.kind] }}>
              <i />
              <span className="pb-title">{m.title || m.memory_id}</span>
              <span className="pb-meta">
                <b>{m.memory_id}</b> · {ago(m.date) || m.date}
                {m.result && <em className={`res ${m.result.includes("not") ? "bad" : m.result.includes("partly") ? "mid" : "ok"}`}>{m.result}</em>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
