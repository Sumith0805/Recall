# Recall — the on-call teammate who never forgets

## One line
Paste an error. Recall finds the past incident it matches, tells you the fix that worked, and warns you about the fix that didn't.

## The problem
Most outages are repeats. The fix is in an old Slack thread, a postmortem nobody reads, or in the head of someone who is asleep. Each time, on-call starts from zero and often retries the fix that already failed.

## What Recall does
1. **Remembers.** Every incident, postmortem and lesson goes into long-term memory (Hindsight).
2. **Recalls.** A new error is matched against that memory, even when it's worded differently.
3. **Answers with sources.** You get the likely cause, the steps that worked, and the fix that failed last time, each tied to a real past incident ID.
4. **Learns.** Mark a step "worked" or "didn't work", or teach a lesson; the next answer uses it.

## Proof
- **Accuracy:** 10 out of 10 reworded errors matched the right past incident (`evals/recall_eval.py`).
- **Side by side:** Compare mode runs the same error with and without memory. Without memory you get a general guess; with memory you get the exact fix and the trap to avoid.
- **35 automated tests**, including a check that no API key ever reaches the browser or a response.

## Why it's different
- **Echo, a 3D robot companion** that reacts as it works: it listens, thinks, scans its memory and smiles when it finds a match. It grows with your memory (badge, glowing ears, graduation cap).
- **Flashback:** every answer shows *when* this happened before and what fixed it.
- **Safe by default:** passwords, tokens, keys, emails and IPs are hidden before anything is saved. Forget, reset and restore can need an admin password.
- **Fits the workflow:** import old postmortems, back up and restore memory, and send alerts from monitoring to `/api/alert` to get a diagnosis posted to Slack.

## Impact
Each repeat problem solved from memory saves about 45 minutes of on-call time (shown on Home as an estimate). The more the team uses it, the smarter it gets.

## Built with
React + three.js · FastAPI · Hindsight memory · Groq (`gpt-oss-120b`)

## 60-second demo
1. Home: Echo greets you. It shows memories, repeat problems and time saved.
2. Investigate: paste a Postgres "connection slots" error and press Diagnose.
3. Echo thinks, then shows the cause, the steps that worked, the failed fix to avoid, and a Flashback to the original incident.
4. Compare: the same error without memory gives a vague guess; with memory, the exact fix.
5. Memory: Echo holds the memory orb. Back up, restore, or teach it something new.
