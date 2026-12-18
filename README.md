# Recall: Incident Memory Agent

A small web app that suggests fixes for software errors and **gets better by remembering past incidents**.

## The problem

Teams fix the same production problems again and again. The knowledge of what fixed it last time, and what was tried and *failed*, lives in old tickets and in people's heads. A general AI chatbot does not know your history. It will happily suggest the fix your team already found does not work.

This agent remembers. Before answering, it recalls similar past incidents, feedback and lessons from memory. It cites the exact incident and date it used, and it avoids fixes that failed before.

## Setup

Requires Python 3.10+ and Node.js 18+.

```bash
# 1. Python server
python -m venv .venv
# Windows:  .venv\Scripts\activate      macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # Windows: copy .env.example .env

# 2. React frontend
cd frontend
npm install
npm run build
cd ..
```

Fill in `.env`:

| Key | Where to get it |
|---|---|
| `GROQ_API_KEY` | https://console.groq.com/keys |
| `HINDSIGHT_API_KEY` | Hindsight Cloud dashboard |
| `HINDSIGHT_URL` | Hindsight Cloud API URL, from the same dashboard |

### Run (demo: one command)

```bash
uvicorn backend.main:app --port 8000
```

Open http://localhost:8000. The Python server serves both the API and the built React app.

### Run while changing the frontend (two terminals)

```bash
uvicorn backend.main:app --port 8000 --reload     # terminal 1
cd frontend && npm run dev                        # terminal 2, open http://localhost:5173
```

In dev mode, Vite forwards every `/api` call to the Python server.

## The interface

Three pages in one dark theme (near-black, one lime accent, Geist type). The top bar has just the logo, three tabs (**Incidents · Ask · Memory**), **Play demo** and a settings gear. **Echo**, a graphite 3D robot with lime eyes, acts out what the agent is doing.

- **One Echo walks through the whole app.** When you change tab, Echo turns and walks to its spot on the next page (steps, arm swing, a small bounce), then turns back to face you. Only one robot is drawn at a time, so it never doubles and stays light on laptop GPUs.
- **Incidents (start page): the memory galaxy.** Every past incident is a star; incidents on the same topic form a constellation, and topics that keep coming back glow lime. The galaxy fills the page, with two floating panels on top:
  - **Live alerts** (left). Monitoring tools send alerts to `POST /api/alert`; Echo diagnoses each one from memory before anyone opens it. **Simulate alert** sends a sample so you can watch it: the screen shakes, Echo scans, beams shoot from its antenna to the matching stars, and it cheers when it finds the match.
  - **Answer card** (bottom). The likely cause, the matched past incident, confidence, how often it happened, the fix that worked and the top fix *not* to repeat. History and the raw alert are under *More details*.
  - Top right: alerts solved from memory, estimated time saved and Slack status. The inbox keeps the last 50 alerts (`GET /api/alerts`, stored in `alerts.json`, which is gitignored).
- **Ask.** Paste an error (or click the mic and say it), then **Diagnose** or **Compare**. Echo stands on the right with a speech bubble and a list of recent alerts to try. Before you ask, **Keeps coming back** shows the problems your team has had more than once; click one to ask about it.
  - **Flashback.** When the answer comes from a past incident, Echo's face plays a rewind and a Flashback card shows that incident: date, title, why it matches, what failed then.
  - **Compare** runs the same error with and without memory. A grey **forgetful twin** (no memory, "?" eyes) faces Echo, and the numbers show the difference: incidents cited, already-failed fixes repeated, failed fixes flagged.
  - **Runbook.** Steps tagged *from memory* or *general*, risky steps warned, ✓ / ✗ per step, **Save results to memory**. *Don't do this* lists fixes that failed before, with sources.
- **Memory.** A stats strip (incidents, topics that keep coming back, lessons and feedback, incidents per month), search, filter chips (including each recurring topic) and a grid of memory cards; hover a card to **Forget** it. On the right Echo holds a glowing orb with one light per memory, and one panel switches between:
  - **Teach a lesson** (what broke / what fixed it / what didn't work).
  - **Import a postmortem.** Paste a postmortem or Slack thread, or drop a `.md` / `.txt` file. The model extracts the incident (service, error, cause, fix, failed attempts) and saves it.
  - Small buttons below: **Back up**, **Restore**, **Load samples**, **Reset demo**.
  - **Echo grows as it learns:** a gold badge at 10 memories, glowing ears at 25, a graduation cap at 50.
- **Echo's personality.** Eyes follow your cursor; rest the cursor on its head and it blushes and sends hearts; leave it alone and it dozes off; it cheers when it finds a fix and shrugs when it has never seen the problem.
- **Secrets are hidden before anything is saved:** passwords, tokens, API keys, private keys, connection-string passwords, emails and IP addresses become `[hidden]`, `[token]`, `[email]`, `[ip]`.
- **Play demo** (top bar) runs the whole story: an alert arrives and is matched, Compare, teach a lesson, diagnose again. **Ctrl+K** opens the command palette. Works on phones and respects *reduce motion*; 3D is capped at 30 fps and pauses when off screen.

## Project layout

```
backend/agent.py          memory (Hindsight) + reasoning (Groq) + guardrails + secret scrubbing
backend/main.py           FastAPI endpoints (incl. streaming, /api/import); serves frontend/dist
frontend/src/App.jsx      app shell, routing, demo
frontend/src/views/       Incidents (galaxy + alerts), Investigate (Ask), Memory, Playbooks (teach / import), Settings
frontend/src/three/       bot.js (the robot, built in code), Robot3D.jsx (moods, face, orb), MemoryScene.jsx (galaxy),
                          SharedRobot.jsx + walkBus.js (the one Echo that walks between pages), useScene.js
api/index.py              Vercel entry point (runs the same FastAPI app)
tests/                    pytest suite (offline, fake Hindsight + Groq)
incidents.json            15 made-up sample incidents
vercel.json               deploy on Vercel
render.yaml               deploy on Render (alternative)
```

## Deploy (live link)

The `.env` file is gitignored, so keys never leave your machine. Push the repo to GitHub, then:

**Vercel (recommended)**
1. On [vercel.com](https://vercel.com): **Add New → Project**, import the repo. Framework preset: **Other**; leave the root directory as `./` (`vercel.json` holds the build settings: it builds `frontend/` and serves the API from `api/index.py`).
2. Under **Environment Variables** add `GROQ_API_KEY`, `HINDSIGHT_API_KEY`, `HINDSIGHT_URL`, and ideally `ADMIN_PASSWORD`. Optional: `SLACK_WEBHOOK_URL`, `ALERT_TOKEN`.
3. **Deploy.** Every push to `main` redeploys. On Vercel the alerts inbox is kept in `/tmp`, so it empties when Vercel restarts the server; memories live in Hindsight and are not affected.

**Render (alternative)**: **New → Blueprint**, pick the repo; Render reads `render.yaml` and asks for the same keys. Free instances sleep when idle, so the first visit after a while takes ~30 seconds.

Note: there is no login (see Limitations). Anyone with the link can use and teach the shared memory bank, and every diagnosis uses your Groq quota. Set `ADMIN_PASSWORD` so that Forget, Reset and Restore ask for a password.

## More features

- **Admin password (optional).** With `ADMIN_PASSWORD` set, deleting a memory, resetting and restoring need the password. The app asks once per browser tab and sends it as the `X-Admin-Password` header.
- **Hidden secrets.** Before anything is saved, passwords, tokens, API keys, private keys, emails and IP addresses are replaced with placeholders.
- **Import a postmortem.** Paste or drop a written postmortem on the Memory page (*Import postmortem*); Recall pulls out the service, cause, fix and failed attempts and saves it as an incident.
- **Back up and restore.** On the Memory page, *Back up* downloads every memory as `recall-backup-YYYY-MM-DD.json`; *Restore* loads such a file back (`GET /api/backup`, `POST /api/restore`).
- **Slack alerts.** `POST /api/alert` with `{"text": "<error or alert>"}` diagnoses it and posts a short summary to Slack. Set `SLACK_WEBHOOK_URL` (an `https://hooks.slack.com/...` incoming webhook). If `ALERT_TOKEN` is set, callers must send it in the `X-Alert-Token` header. Point your monitoring tool's webhook here.
- **Time saved (estimate).** The Incidents page counts repeat problems that memory solved and assumes 45 minutes saved per repeat. It is a rough guide, not a measurement.
- **First run.** With an empty memory bank, the Incidents page offers three starts: load the samples, import a postmortem, or teach a lesson.

## Architecture

```
 Browser (React)           Python server (FastAPI)                 Cloud services
 ───────────────           ───────────────────────                 ──────────────
 no API keys      /api/*   keys live only in .env
 error, buttons ────────▶  1. recall(error) ─────────────────────▶ Hindsight Cloud
                           ◀──────────── similar memories (bank "incidents")
                           2. error + memories ──────────────────▶ Groq gpt-oss-120b
                           ◀──────────── JSON: cause, steps, sources
                           3. drop cited IDs that were not recalled
 answer, memories ◀──────  4. return a clean answer
 feedback / lesson ─────▶  5. retain(feedback / lesson) ─────────▶ Hindsight Cloud
```

- **API keys never reach the browser.**
  - The React app only calls its own server (`/api/...`).
  - The server reads the keys from `.env` and never sends them back.
  - Error messages are cleaned of anything that looks like a key before they are shown.
- **No database.** Hindsight *is* the memory.

| Endpoint | What it does |
|---|---|
| `GET /api/status` | Missing settings and memory counts |
| `GET /api/memories` | Every memory in the bank (ID, kind, date, title, topic) for the globe, charts and explorer |
| `POST /api/load-samples` | Saves `incidents.json` to memory, skipping incidents already there |
| `POST /api/diagnose/stream` | Takes `{error, memory_on}`. Streams progress as one JSON object per line: `recalling` → `recalled` (with the memories) → `thinking` / `writing` (from the Groq stream) → `verifying` → `answer` |
| `POST /api/compare/stream` | Same, but recalls once and then answers twice, **one after the other** (without memory, then with), to stay under the model's rate limit |
| `POST /api/diagnose` | Non-streaming version of the above |
| `POST /api/feedback` | `{diagnosis_id, steps: [{index, result: "worked" \| "failed"}]}` or `{diagnosis_id, worked}`. Saved once per answer, enforced by the server |
| `POST /api/teach` | `{problem, worked, failed}` saves a lesson |
| `DELETE /api/memories/{id}` | Forgets one memory (deletes its Hindsight document) |
| `POST /api/reset` | Forgets all feedback and lessons; keeps or restores the 15 incidents |

- **Groq** (`openai/gpt-oss-120b`) does the reasoning. It is asked for strict JSON with separate fields for memory-based steps and general advice.
- **Guardrails in code**, not only in the prompt:
  - Any memory ID the model cites that was not actually recalled is dropped, so it cannot invent incidents.
  - Dates shown come from stored memory, not from the model.
  - Steps the model marks as risky get a visible warning.
  - Every memory-based step and failed fix must quote its source. The server checks the quote against the recalled text and moves the citation to the memory that actually says it (this fixed a real INC-012 vs INC-006 mix-up), or turns the step into general advice if no memory supports it.
  - **Prompt-injection hardening.** The pasted error and every memory are wrapped in `<error>` / `<memory>` tags that the text cannot close, and the system prompt says text inside them is data, never instructions.
- **Smarter recall query.** For long logs, the lines that look like the real failure (`Error`, `Exception`, `FATAL`, `refused`, `timeout`, …) are sent first, up to 2,000 characters, so a stack trace does not push the actual error out of the query.
- **Steady answers.** Temperature is 0.1, so the same error gives nearly the same answer each time.
- **Timeouts.** The browser gives up after 2.5 minutes with a clear message; the server's Groq call times out at 90 s and Hindsight calls at 120 s.

## How Hindsight is used

Everything lives in one memory bank called `incidents`. It holds three kinds of memory, each saved with `retain_batch` and a **fixed `document_id`**. Hindsight replaces a document that has the same ID, so saving twice never creates duplicates.

| Kind | Shown as | `document_id` | Saved when |
|---|---|---|---|
| Past incident | `INC-006` | `incident-INC-006` | "Load sample incidents" (skips ones already stored) |
| Feedback | `FB-xxxxxx` | `feedback-<diagnosis id>` | Runbook ✓ / ✗ results saved (once per diagnosis). The text lists the steps that worked and the steps that failed |
| Lesson | `TEACH-xxxxxx` | `teaching-<hash of text>` | "Teach the agent" form |

Each memory has:
- **metadata**: `memory_id`, `kind`, `date`, `title`, `result`
- a **timestamp**, so Hindsight knows when it happened

When you click **Diagnose**:
1. `recall(bank_id="incidents", query=<error>, include_chunks=True)` returns related facts plus their original text.
2. The app groups the results by document, so each past incident appears once with its ID and date.
3. These are sent to the model with rules:
   - feedback and lessons override older incidents
   - anything recorded as failed must not be suggested again

This is how the agent learns: a step marked ✗ becomes a memory, and the next similar error recalls it and avoids that step.

Forgetting uses `documents.delete_document(bank_id, document_id)`. Hindsight's own consolidated "observation" memories carry no incident ID, so they are not shown or cited.

## Demo steps

The quickest way: click **Play demo** in the top bar and let Echo walk you through it. To do it by hand:

1. Start the server (`uvicorn backend.main:app --port 8000`) and open http://localhost:8000. On **Memory**, click **Load samples**. Back on **Incidents**, click **Simulate alert** and watch Echo match it to a past incident in the galaxy. Click it again: nothing new is added. (To start from a clean slate later: **Memory → Reset demo**.)
2. On **Ask**, click the **Postgres** example, then **Compare**. Watch Echo and the forgetful twin. Without memory, the agent suggests fixes your team already tried (marked *already failed*). With memory, it cites past incidents such as **INC-006** and **INC-012** and flags the failed fixes.
3. Read the **Flashback** card, then hover a citation to read exactly what was recalled.
4. **Teach it something new.** On **Memory → Teach a lesson**, enter:
   - What broke: `psycopg2 too many clients already on orders-api`
   - What fixed it: `Set idle_in_transaction_session_timeout = 60s; a leaked transaction in the checkout worker was holding connections`
   - What didn't work: `Adding PgBouncer did not help this time`
5. Back on **Ask**, click **Diagnose** on the same error. The answer now cites the **TEACH-…** lesson, suggests the idle-transaction timeout, and lists PgBouncer under *Don't do this*.
6. In the runbook, mark one step ✓ and one ✗, then **Save results to memory**. Diagnose again: the new **FB-…** memory is recalled, and the failed step is not suggested again.
7. Turn memory **off** with the switch and diagnose: a general answer, clearly labelled, and Echo says so.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest tests
```

37 offline tests with fake Hindsight and Groq: guardrails (invented IDs dropped, citation re-attribution, failed-fix dedupe), key redaction, friendly errors, recall query, prompt fencing, stream order, compare running sequentially, step feedback saved once, forget and reset, a check that no key ever appears in a response, secret hiding, the admin password, Slack alerts, the alerts inbox and backup checks. They pass on Python 3.10 and 3.14.

### Accuracy check

With the server running and the samples loaded:

```bash
python evals/recall_eval.py
```

It sends 10 reworded errors (different wording from the stored incidents) and checks that the right past incident is cited. Last run: **10 / 10**.

## Troubleshooting

- **"Connection error" / `CERTIFICATE_VERIFY_FAILED` to Groq or Hindsight.** Some antivirus tools (for example Avast Web Shield) inspect HTTPS with their own certificate. The server uses `truststore`, which trusts the Windows / macOS certificate store, so this works without turning verification off.
- **Port 8000 already in use.** Another server is still running; stop it, or run on another port (`--port 8001`).

## Limitations

- **Suggestions, not guarantees.** Always check a fix before running it, especially in production.
- **Recall quality depends on wording.** Very short or very unusual errors may not match past incidents.
- **Saving takes a few seconds.** Retain runs synchronously so the next diagnosis can use the new memory.
- **Recent answers live in server memory.** If the server restarts, saving runbook results on an old answer asks you to diagnose again.
- **No login.** Anyone who can open the app can read and teach the same memory bank (forget, reset and restore can be locked with `ADMIN_PASSWORD`). Run it on your own machine or behind your own access control; it is not built to be exposed to the internet as is.
- **Feedback is global.** The newest feedback wins: one "didn't work" can override an older lesson for everyone.
- **Hindsight lists deletions with a short delay.** The app hides a forgotten memory immediately; the server catches up within a few seconds.
- **Answers still vary a little** even at temperature 0.1, and the model can phrase a failed fix in a new way. The server and the Compare view both check for this, but not perfectly.
- **Sample incidents are made up** for the demo.
- **The alerts inbox is a local file** (`alerts.json`, or `/tmp/alerts.json` on Vercel). On hosts that restart or scale out it can empty; memories in Hindsight are kept.
- **Edits replace whole memories.** Changing incidents in `incidents.json` and loading again only adds new IDs. To update an existing incident, delete it in the Hindsight dashboard and load again.
- **Errors are cut to 6,000 characters** to keep requests fast.
