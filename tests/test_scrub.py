import pytest
"""Secrets are blanked before anything is saved to memory."""

from backend.agent import scrub_secrets


def test_hides_common_secrets():
    text = (
        "db password=hunter2xx at postgres://app:S3cret@10.0.3.7:5432/db, mail ops@acme.io, "
        "Authorization: Bearer abcdefghijkl, key AKIAABCDEFGHIJKLMNOP, token: ghp_abcdefghijklmn123"
    )
    out = scrub_secrets(text)
    for leaked in ("hunter2xx", "S3cret", "10.0.3.7", "ops@acme.io", "abcdefghijkl", "AKIAABCDEFGHIJKLMNOP", "ghp_abcdefghijklmn123"):
        assert leaked not in out


def test_keeps_useful_text():
    text = "FATAL: too many clients already on 127.0.0.1:5432; raised max_connections to 200"
    assert scrub_secrets(text) == text


def test_hides_private_key_block():
    key = "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----"
    assert scrub_secrets(f"oops {key} pasted") == "oops [private key] pasted"


def test_forget_and_reset_need_admin_password_when_set(client, monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "open-sesame")
    assert client.post("/api/reset").status_code == 401
    assert client.delete("/api/memories/INC-001").status_code == 401
    assert client.post("/api/reset", headers={"X-Admin-Password": "wrong"}).status_code == 401
    assert client.post("/api/reset", headers={"X-Admin-Password": "open-sesame"}).status_code == 200


def _fake_diag(*_):
    return {
        "id": "d1",
        "result": {
            "relevant_memory_found": True,
            "used_memories": [{"memory_id": "INC-012", "date": "2026-08-05", "kind": "incident"}],
            "likely_cause": "connection slots exhausted",
            "fix_steps": [{"step": "Route clients through PgBouncer"}],
            "failed_before": [{"attempt": "Restart Postgres", "memory_id": "INC-001"}],
            "confidence": "high",
        },
    }


@pytest.fixture(autouse=True)
def _alerts_in_tmp(tmp_path, monkeypatch):
    from backend import main

    monkeypatch.setattr(main, "ALERTS_FILE", tmp_path / "alerts.json")


def test_alert_posts_a_slack_summary(client, monkeypatch):
    from backend import agent

    sent = []
    monkeypatch.setattr(agent, "diagnose", _fake_diag)
    monkeypatch.setattr(agent, "post_to_slack", lambda text: sent.append(text) or True)
    r = client.post("/api/alert", json={"text": "FATAL: remaining connection slots are reserved"})
    assert r.status_code == 200 and r.json()["posted_to_slack"] is True
    assert "INC-012" in sent[0] and "Restart Postgres" in sent[0]


def test_alert_token_is_checked_when_set(client, monkeypatch):
    monkeypatch.setenv("ALERT_TOKEN", "t0ken")
    assert client.post("/api/alert", json={"text": "x"}).status_code == 401


def test_alerts_inbox_keeps_the_newest_first_and_hides_secrets(client, monkeypatch):
    from backend import agent

    monkeypatch.setattr(agent, "diagnose", _fake_diag)
    monkeypatch.setattr(agent, "post_to_slack", lambda text: False)
    client.post("/api/alert", json={"text": "first alert password=hunter2", "source": "PagerDuty", "service": "checkout-api"})
    client.post("/api/alert", json={"text": "second alert"})
    got = client.get("/api/alerts").json()["alerts"]
    assert [a["text"] for a in got][0] == "second alert"
    assert "hunter2" not in got[1]["text"] and got[1]["source"] == "PagerDuty"
    assert got[1]["diagnosis"]["result"]["relevant_memory_found"] is True


def test_app_can_send_alerts_with_the_admin_password(client, monkeypatch):
    from backend import agent

    monkeypatch.setenv("ALERT_TOKEN", "t0ken")
    monkeypatch.setenv("ADMIN_PASSWORD", "pw")
    monkeypatch.setattr(agent, "diagnose", _fake_diag)
    monkeypatch.setattr(agent, "post_to_slack", lambda text: False)
    assert client.post("/api/alert", json={"text": "x"}, headers={"X-Admin-Password": "pw"}).status_code == 200


def test_restore_rejects_files_that_are_not_backups(client):
    assert client.post("/api/restore", json={"format": "nope", "memories": []}).status_code == 400
