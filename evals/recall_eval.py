"""Accuracy check: does Echo find the right past incident?

Ten errors, written differently from the stored incidents (other services, other
wording, extra noise). For each one we know which incident(s) a good answer should
cite. Run against a running server with the sample incidents loaded:

    python evals/recall_eval.py            # default http://localhost:8000
    python evals/recall_eval.py https://your-app.onrender.com

It prints a pass/fail line per case and the overall hit rate.
"""

import json
import sys
import time
import urllib.request

CASES = [
    ("checkout-api: OperationalError FATAL: sorry, too many clients already, pods scaling up during sale", {"INC-001", "INC-006", "INC-012"}),
    ("next build failing in CI: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory", {"INC-002", "INC-010"}),
    ("python requests.exceptions.SSLError: certificate verify failed: certificate has expired when calling partner API", {"INC-003", "INC-013"}),
    ("cart-service cannot reach cache: Error 111 connecting to redis:6379. Connection refused after the node upgrade", {"INC-004"}),
    ("docker build: no space left on device while extracting layer on the CI runner", {"INC-005"}),
    ("pod email-worker in CrashLoopBackOff, Back-off restarting failed container", {"INC-007"}),
    ("browser console: blocked by CORS policy: No 'Access-Control-Allow-Origin' header on the cart endpoint", {"INC-008"}),
    ("nginx 504 Gateway Time-out: upstream timed out while reading response header from upstream on big CSV export", {"INC-009"}),
    ("container killed OOMKilled exit code 137, memory limit 512Mi exceeded in the indexer job", {"INC-014"}),
    ("migration stuck: ERROR: canceling statement due to lock timeout SQLSTATE 55P03", {"INC-015"}),
]


def diagnose(base, text):
    req = urllib.request.Request(
        f"{base}/api/diagnose",
        data=json.dumps({"error": text, "memory_on": True}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read())


def main(base="http://localhost:8000"):
    hits = 0
    started = time.time()
    for i, (text, expected) in enumerate(CASES, 1):
        t = time.time()
        try:
            res = diagnose(base, text)["result"]
            cited = {m["memory_id"] for m in res.get("used_memories", [])}
            ok = bool(cited & expected)
        except Exception as exc:  # network or server error counts as a miss
            cited, ok = {f"error: {exc}"}, False
        hits += ok
        print(f"{'PASS' if ok else 'FAIL'}  {i:2}. expected {sorted(expected)}  cited {sorted(cited)}  ({time.time() - t:.1f}s)")
    print(f"\nFound the right past incident in {hits}/{len(CASES)} cases ({hits / len(CASES):.0%}) in {time.time() - started:.0f}s.")
    return hits


if __name__ == "__main__":
    main(*(sys.argv[1:2]))
