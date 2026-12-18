// All calls go to our own server (same origin). No API keys exist in the browser.

const TIMEOUT_MS = 150_000;
const OFFLINE = "I can't reach my brain (the server). Is it running? Start it with: uvicorn backend.main:app --port 8000";
const TIMED_OUT = "My memory is being sleepy: no answer after 2.5 minutes. Hindsight or Groq may be slow right now. Please try again.";

function withTimeout(ms = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), ms);
  return { signal: ctrl.signal, done: () => clearTimeout(timer) };
}

async function detailOf(res) {
  try {
    const data = await res.json();
    if (data && typeof data.detail === "string") return data.detail;
  } catch {
    /* non-JSON reply */
  }
  return `Server error (HTTP ${res.status}).`;
}

async function call(path, body, method) {
  const t = withTimeout();
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method: method || (body === undefined ? "GET" : "POST"),
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(sessionStorage.getItem("recall.admin") ? { "X-Admin-Password": sessionStorage.getItem("recall.admin") } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: t.signal,
    });
    if (!res.ok) {
      const err = new Error(await detailOf(res));
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } catch (e) {
    if (e.name === "TimeoutError" || t.signal.aborted) throw new Error(TIMED_OUT);
    if (e instanceof TypeError) throw new Error(OFFLINE);
    throw e;
  } finally {
    t.done();
  }
}

/* Live progress: the server sends one JSON event per line while it works.
   onEvent gets each event; the promise resolves when the stream ends. */
async function stream(path, body, onEvent) {
  const t = withTimeout();
  try {
    let res;
    try {
      res = await fetch(`/api/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: t.signal,
      });
    } catch (e) {
      throw new Error(t.signal.aborted ? TIMED_OUT : OFFLINE);
    }
    if (!res.ok) throw new Error(await detailOf(res));
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch {
        throw new Error(t.signal.aborted ? TIMED_OUT : "The connection to the server dropped. Please try again.");
      }
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.stage === "error") throw new Error(ev.detail || "Something went wrong on the server.");
        onEvent(ev);
      }
    }
  } finally {
    t.done();
  }
}

// Forget / Reset need the admin password when the server has one set: ask once per tab.
async function admin(run) {
  try {
    return await run();
  } catch (e) {
    if (e.status !== 401) throw e;
    const pw = window.prompt("Admin password (needed to forget or reset memories):");
    if (!pw) throw new Error("Cancelled: the admin password is needed to change shared memory.");
    sessionStorage.setItem("recall.admin", pw);
    try {
      return await run();
    } catch (e2) {
      if (e2.status === 401) sessionStorage.removeItem("recall.admin");
      throw e2;
    }
  }
}

export const api = {
  status: () => call("status"),
  memories: () => call("memories"),
  loadSamples: () => call("load-samples", {}),
  diagnoseStream: (error, memoryOn, onEvent) => stream("diagnose/stream", { error, memory_on: memoryOn }, onEvent),
  compareStream: (error, onEvent) => stream("compare/stream", { error, memory_on: true }, onEvent),
  // steps: [{ index, result: "worked" | "failed" }] — or pass worked: true/false for the whole answer
  feedback: (diagnosisId, { worked = null, steps = [] } = {}) => call("feedback", { diagnosis_id: diagnosisId, worked, steps }),
  teach: (problem, worked, failed) => call("teach", { problem, worked, failed }),
  importPostmortem: (text) => call("import", { text }),
  backup: () => call("backup"),
  alerts: () => call("alerts"),
  sendAlert: (text, source, service) => admin(() => call("alert", { text, source, service })),
  restore: (data) => admin(() => call("restore", data)),
  forget: (memoryId) => admin(() => call(`memories/${encodeURIComponent(memoryId)}`, undefined, "DELETE")),
  reset: () => admin(() => call("reset", {})),
};
