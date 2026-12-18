import { DatabaseZap, Loader2, RotateCcw, Volume2 } from "lucide-react";
import { Notice } from "../lib.jsx";

export default function Settings({ name, setName, theme, setTheme, voiceOn, setVoiceOn, status, statusError, loadSamples, sample, blocked, onReset }) {
  const missing = status?.missing || [];
  return (
    <div className="settings">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Saved in this browser only.</p>
        </div>
      </header>
      <div className="set-grid">
        <section className="card glass set-card">
          <h3>You</h3>
          <label className="field">
            <span>Your name</span>
            <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="Sumith" />
          </label>
          <div className="set-row">
            <div>
              <b>Echo's voice</b>
              <span>Echo reads its lines aloud with your browser's voice.</span>
            </div>
            <button className={`toggle ${voiceOn ? "on" : ""}`} role="switch" aria-checked={voiceOn} onClick={() => setVoiceOn(!voiceOn)}>
              <span className="toggle-knob" />
              <span>
                <Volume2 size={14} /> {voiceOn ? "On" : "Off"}
              </span>
            </button>
          </div>
        </section>

        <section className="card glass set-card">
          <h3>Connection</h3>
          <dl className="kv">
            <dt>Server</dt>
            <dd className={statusError ? "bad" : "ok"}>{statusError ? "offline" : "online"}</dd>
            <dt>Memory</dt>
            <dd className={missing.length ? "bad" : "ok"}>{missing.length ? `missing ${missing.join(", ")}` : "Hindsight connected"}</dd>
            <dt>Bank</dt>
            <dd className="mono">{status?.bank || "incidents"}</dd>
            <dt>Model</dt>
            <dd className="mono">{status?.model || "openai/gpt-oss-120b"}</dd>
          </dl>
          <p className="muted small">API keys stay on the server. They never reach this page.</p>
        </section>

        <section className="card glass set-card">
          <h3>Demo data</h3>
          <div className="set-row">
            <div>
              <b>Load sample incidents</b>
              <span>15 real-looking incidents. Safe to run twice.</span>
            </div>
            <button className="btn btn-glass" onClick={loadSamples} disabled={sample.busy || blocked}>
              {sample.busy ? <Loader2 size={16} className="spin" /> : <DatabaseZap size={16} />} Load
            </button>
          </div>
          <div className="set-row">
            <div>
              <b>Reset demo</b>
              <span>Forget all feedback and lessons. Keep the incidents.</span>
            </div>
            <button className="btn btn-glass" onClick={onReset} disabled={blocked}>
              <RotateCcw size={16} /> Reset…
            </button>
          </div>
          {sample.msg && <Notice kind={sample.msg.kind}>{sample.msg.text}</Notice>}
        </section>
      </div>
    </div>
  );
}
