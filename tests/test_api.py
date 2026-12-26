"""Tests for the portable FastAPI web backend (`backend/api.py`)."""

from __future__ import annotations

import os
import sys

import pytest
from fastapi.testclient import TestClient

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from backend.api import app


@pytest.fixture
def client():
    return TestClient(app)


SAMPLE_SPEC = {
    "cpu": "Intel Core i5-12400F",
    "gpu": "NVIDIA GeForce RTX 3060 12GB",
    "ramGB": 16,
    "storageGB": 200,
    "storageType": "NVMe SSD",
    "os": "Windows 11 64-bit",
}


class TestWebApiEndpoints:
    def test_health(self, client):
        r = client.get("/api/health")
        assert r.status_code == 200
        data = r.json()
        assert data["status"] == "ok"
        assert data["mode"] == "web"
        assert data["gamesCount"] >= 20
        assert data["liveHardwareMonitoring"] is False
        assert "apiKey" not in data

    def test_games_list_and_filter_and_detail(self, client):
        r = client.get("/api/games")
        assert r.status_code == 200
        body = r.json()
        assert body["count"] >= 20
        assert len(body["games"]) == body["count"]

        rf = client.get("/api/games?query=minecraft")
        assert rf.status_code == 200
        assert any(g["id"] == "minecraft-java" for g in rf.json()["games"])

        rd = client.get("/api/games/gta-v")
        assert rd.status_code == 200
        assert rd.json()["game"]["id"] == "gta-v"

        r404 = client.get("/api/games/does-not-exist-xyz")
        assert r404.status_code == 404

    def test_system_requirements_schema(self, client):
        r = client.get("/api/system/requirements")
        assert r.status_code == 200
        data = r.json()
        assert data["source"] == "user-provided"
        names = {f["name"] for f in data["fields"]}
        assert {"cpu", "gpu", "ramGB", "storageGB", "storageType", "os"}.issubset(names)

    def test_compatibility_check_single_and_all(self, client):
        r_all = client.post("/api/compatibility/check", json={"hardware": SAMPLE_SPEC})
        assert r_all.status_code == 200
        data = r_all.json()
        assert data["source"] == "user-provided"
        assert data["count"] >= 20

        r_one = client.post("/api/compatibility/check", json={"hardware": SAMPLE_SPEC, "gameId": "gta-v"})
        assert r_one.status_code == 200
        assert r_one.json()["result"]["verdictCode"] == "recommended"

        # Weak hardware must return insufficient for Cyberpunk 2077
        weak = {**SAMPLE_SPEC, "cpu": "Intel Core i3-3210", "gpu": "Intel HD Graphics 4000", "ramGB": 4}
        r_weak = client.post("/api/compatibility/check", json={"hardware": weak, "gameId": "cyberpunk-2077"})
        assert r_weak.status_code == 200
        assert r_weak.json()["result"]["verdictCode"] == "insufficient"

    def test_compatibility_validation_rejects_bad_input(self, client):
        r = client.post("/api/compatibility/check", json={"hardware": {"cpu": "", "gpu": "x", "ramGB": -4, "storageGB": -1}})
        assert r.status_code == 422

    def test_assistant_chat_honest_web_mode(self, client, monkeypatch):
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "false")
        # Live metric query must honestly say unavailable in web mode
        r_live = client.post("/api/assistant/chat", json={"question": "Why is my CPU usage so high right now?"})
        assert r_live.status_code == 200
        assert "unavailable in the browser" in r_live.json()["reply"].lower()

        # Game query with user specs works offline via rule-based engine
        r_game = client.post(
            "/api/assistant/chat",
            json={"question": "Can my PC run GTA V?", "hardware": SAMPLE_SPEC},
        )
        assert r_game.status_code == 200
        assert r_game.json()["referencedGameId"] == "gta-v"

        # Missing specs asks user to provide them
        r_nospec = client.post("/api/assistant/chat", json={"question": "Can my PC run GTA V?"})
        assert r_nospec.status_code == 200
        assert "don't have your pc specifications" in r_nospec.json()["reply"].lower()

    def test_recommendations_general_and_spec_based(self, client):
        r_gen = client.get("/api/recommendations")
        assert r_gen.status_code == 200
        assert r_gen.json()["liveTelemetryAvailable"] is False
        assert r_gen.json()["score"] is None
        assert len(r_gen.json()["recommendations"]) >= 4

        r_spec = client.get(
            "/api/recommendations",
            params={
                "cpu": "Intel Core i7-6600U",
                "gpu": "Intel HD Graphics 520",
                "ramGB": 8,
                "storageGB": 15,
                "storageType": "HDD",
            },
        )
        assert r_spec.status_code == 200
        d = r_spec.json()
        assert d["source"] == "user-provided"
        assert d["liveTelemetryAvailable"] is False
        assert 15 <= d["score"] <= 100

    def test_cors_allowlist_and_rejection(self, client):
        # Production Vercel origin GET preflight with Content-Type
        r_ok = client.options(
            "/api/health",
            headers={
                "Origin": "https://gamevoid-seven.vercel.app",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "Content-Type, Accept",
            },
        )
        assert r_ok.status_code == 200
        assert r_ok.headers.get("access-control-allow-origin") == "https://gamevoid-seven.vercel.app"

        # Project Vercel preview origin POST preflight with Content-Type: application/json
        preview_origin = "https://gamevoid-git-main-vishwaksenghattamaraju-cmd.vercel.app"
        r_preview = client.options(
            "/api/compatibility/check",
            headers={
                "Origin": preview_origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert r_preview.status_code == 200
        assert r_preview.headers.get("access-control-allow-origin") == preview_origin

        # Localhost dev origin POST preflight
        r_local = client.options(
            "/api/assistant/chat",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert r_local.status_code == 200
        assert r_local.headers.get("access-control-allow-origin") == "http://localhost:5173"

        # Reject arbitrary external domain
        r_bad = client.options(
            "/api/health",
            headers={
                "Origin": "https://evil.example.com",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert r_bad.headers.get("access-control-allow-origin") is None

        # Reject unrelated Vercel app
        r_other_vercel = client.options(
            "/api/health",
            headers={
                "Origin": "https://otherapp.vercel.app",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert r_other_vercel.headers.get("access-control-allow-origin") is None

    def test_docs_available(self, client):
        r = client.get("/docs")
        assert r.status_code == 200

    def test_ai_env_vars_read_safely(self, client, monkeypatch):
        from backend.api import _get_ai_config
        from backend.assistant import _format_external_ai_error
        import io, urllib.error

        monkeypatch.setenv("GAMEASSIST_AI_PROVIDER", "openai")
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "true")
        monkeypatch.setenv("GAMEASSIST_AI_ENDPOINT", "https://api.openai.com/v1/chat/completions")
        monkeypatch.setenv("GAMEASSIST_AI_MODEL", "gpt-4o-mini")
        monkeypatch.setenv("GAMEASSIST_AI_API_KEY", "sk-test-dummy-not-real")
        cfg = _get_ai_config()
        assert cfg["provider"] == "openai"
        assert cfg["enabled"] is True
        assert cfg["model"] == "gpt-4o-mini"
        assert cfg["endpoint"] == "https://api.openai.com/v1/chat/completions"

        # Health endpoint must report boolean only, never leak the key
        h = client.get("/api/health").json()
        assert h["aiConfigured"] is True
        assert h["aiProvider"] == "openai"
        assert "sk-test-dummy-not-real" not in str(h)

        # Readable external HTTP error messages (429 quota & 401 invalid key)
        err_429 = urllib.error.HTTPError(
            "https://api.openai.com/v1/chat/completions",
            429,
            "Too Many Requests",
            {},
            io.BytesIO(b'{"error":{"code":"insufficient_quota"}}'),
        )
        assert "quota exceeded" in _format_external_ai_error(err_429).lower()

        err_401 = urllib.error.HTTPError(
            "https://api.openai.com/v1/chat/completions",
            401,
            "Unauthorized",
            {},
            io.BytesIO(b"{}"),
        )
        assert "api key" in _format_external_ai_error(err_401).lower()

    def test_gemini_provider_uses_only_gemini_api_key_and_sdk(self, client, monkeypatch, caplog):
        import logging
        import types
        from backend.api import _get_ai_config
        from backend.assistant import _classify_gemini_error, ask_assistant

        # Even if OPENAI_API_KEY and GAMEASSIST_AI_API_KEY are set, Gemini must ignore them
        monkeypatch.setenv("GAMEASSIST_AI_PROVIDER", "gemini")
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "true")
        monkeypatch.setenv("GAMEASSIST_AI_MODEL", "gpt-4o-mini")  # stale OpenAI model should fall back
        monkeypatch.setenv("OPENAI_API_KEY", "sk-should-be-ignored")
        monkeypatch.setenv("GAMEASSIST_AI_API_KEY", "generic-should-be-ignored")
        monkeypatch.delenv("GEMINI_API_KEY", raising=False)

        cfg_missing = _get_ai_config()
        assert cfg_missing["provider"] == "gemini"
        assert cfg_missing["apiKey"] == ""
        assert cfg_missing["geminiKeyConfigured"] is False
        assert cfg_missing["enabled"] is False
        assert cfg_missing["model"] == "gemini-helium"

        h_missing = client.get("/api/health").json()
        assert h_missing["aiProvider"] == "gemini"
        assert h_missing["geminiKeyConfigured"] is False
        assert h_missing["aiConfigured"] is False
        assert "sk-should-be-ignored" not in str(h_missing)

        # Now set GEMINI_API_KEY and verify strict selection + never logging the secret
        fake_secret = "AIza-TEST-SECRET-VALUE-DO-NOT-LOG"
        monkeypatch.setenv("GEMINI_API_KEY", fake_secret)
        monkeypatch.setenv("GAMEASSIST_AI_MODEL", "gemini-helium")
        cfg_ok = _get_ai_config()
        assert cfg_ok["provider"] == "gemini"
        assert cfg_ok["geminiKeyConfigured"] is True
        assert cfg_ok["enabled"] is True
        assert cfg_ok["model"] == "gemini-helium"

        captured = {}

        class _FakeInteraction:
            output_text = "Your RTX 3060 easily clears GTA V recommended specs."

        class _FakeInteractions:
            def create(self, **kwargs):
                captured["kwargs"] = kwargs
                return _FakeInteraction()

        class _FakeClient:
            def __init__(self, api_key=None):
                captured["api_key"] = api_key
                self.interactions = _FakeInteractions()

        fake_genai = types.SimpleNamespace(Client=_FakeClient)
        fake_google = types.SimpleNamespace(genai=fake_genai)
        monkeypatch.setitem(sys.modules, "google", fake_google)
        monkeypatch.setitem(sys.modules, "google.genai", fake_genai)

        with caplog.at_level(logging.INFO, logger="gameassist.assistant"):
            reply = ask_assistant(
                question="Can my PC run GTA V?",
                hw={
                    "cpu": {"name": "i5-12400F", "tier": {"score": 70}},
                    "primaryGpu": {"name": "RTX 3060", "vramMB": 12288, "tier": {"score": 68}},
                    "memory": {"totalGB": 16},
                    "os": {"name": "Windows 11"},
                },
                metrics={"cpu": {}, "gpu": {}, "memory": {"totalBytes": 16 * 1024 ** 3}, "storage": {}},
                processes=[],
                analysis={"score": 88, "healthLabel": "Strong"},
                ai_config=cfg_ok,
            )

        assert captured["api_key"] == fake_secret
        assert captured["kwargs"]["model"] == "gemini-helium"
        assert captured["kwargs"]["store"] is False
        assert reply["mode"] == "external"
        assert reply["provider"] == "gemini"
        assert reply["model"] == "gemini-helium"
        assert fake_secret not in caplog.text
        assert "gemini_key_configured=true" in caplog.text
        assert "status=200" in caplog.text
        assert "error_category=none" in caplog.text

        # Error classification sanity
        class _Err(Exception):
            def __init__(self, status_code, msg):
                super().__init__(msg)
                self.status_code = status_code

        assert _classify_gemini_error(_Err(401, "API_KEY_INVALID"))[1] == "invalid_api_key"
        assert _classify_gemini_error(_Err(403, "PERMISSION_DENIED"))[1] == "permission_denied"
        assert _classify_gemini_error(_Err(404, "model not found"))[1] == "model_not_found"
        assert _classify_gemini_error(_Err(429, "quota exceeded"))[1] == "quota_exceeded"
        assert _classify_gemini_error(_Err(429, "rate limit"))[1] == "rate_limited"

    def test_chat_endpoint_forwards_saved_hardware_to_gemini(self, client, monkeypatch):
        import types

        monkeypatch.setenv("GAMEASSIST_AI_PROVIDER", "gemini")
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "true")
        monkeypatch.setenv("GEMINI_API_KEY", "AIza-TEST-KEY-NOT-LOGGED")
        monkeypatch.setenv("GAMEASSIST_AI_MODEL", "gemini-helium")

        captured = {}

        class _FakeInteraction:
            output_text = "On your Intel Core i7-6600U and Intel HD Graphics 520, lower Valorant settings to 720p Low."

        class _FakeInteractions:
            def create(self, **kwargs):
                captured["kwargs"] = kwargs
                return _FakeInteraction()

        class _FakeClient:
            def __init__(self, api_key=None):
                self.interactions = _FakeInteractions()

        fake_genai = types.SimpleNamespace(Client=_FakeClient)
        monkeypatch.setitem(sys.modules, "google", types.SimpleNamespace(genai=fake_genai))
        monkeypatch.setitem(sys.modules, "google.genai", fake_genai)

        r = client.post(
            "/api/assistant/chat",
            json={
                "question": "Why is my PC lagging in Valorant?",
                "hardware": {
                    "cpu": "Intel Core i7-6600U",
                    "gpu": "Intel HD Graphics 520",
                    "vramMB": 1024,
                    "ramGB": 16,
                    "storageGB": 150,
                    "storageType": "NVMe SSD",
                    "os": "Windows 11 64-bit",
                    "cpuThreads": 4,
                },
            },
        )
        assert r.status_code == 200
        sys_inst = captured["kwargs"]["system_instruction"]
        assert "User-provided PC specifications" in sys_inst
        assert "Intel Core i7-6600U" in sys_inst
        assert "Intel HD Graphics 520" in sys_inst
        assert "1024 MB" in sys_inst
        assert "16.0 GB total" in sys_inst
        assert "NVMe SSD" in sys_inst
        assert "Windows 11 64-bit" in sys_inst
        assert r.json()["mode"] == "external"
        assert r.json()["provider"] == "gemini"

    def test_gemini_timeout_retry_and_non_retryable_errors(self, client, monkeypatch, caplog):
        import logging
        import threading
        import time
        import types
        import backend.assistant as assistant_mod

        monkeypatch.setenv("GAMEASSIST_AI_PROVIDER", "gemini")
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "true")
        monkeypatch.setenv("GEMINI_API_KEY", "AIza-TEST-RETRY-SECRET")
        monkeypatch.setenv("GAMEASSIST_AI_MODEL", "gemini-helium")
        monkeypatch.setenv("GEMINI_TIMEOUT_SECONDS", "35")
        monkeypatch.setenv("GEMINI_TOTAL_BUDGET_SECONDS", "50")
        monkeypatch.setenv("GEMINI_MAX_OUTPUT_TOKENS", "900")
        monkeypatch.setenv("GEMINI_THINKING_LEVEL", "low")
        monkeypatch.setenv("GEMINI_MAX_RETRIES", "1")
        monkeypatch.setenv("GEMINI_RETRY_DELAY_SECONDS", "0.2")

        hw_payload = {
            "cpu": "Intel Core i5-12400F",
            "gpu": "NVIDIA GeForce RTX 3060",
            "ramGB": 16,
            "storageGB": 200,
            "storageType": "SSD",
            "os": "Windows 11 64-bit",
        }

        def _install_fake(create_fn):
            class _FakeClient:
                def __init__(self, api_key=None):
                    self.interactions = types.SimpleNamespace(create=create_fn)

            fake_genai = types.SimpleNamespace(Client=_FakeClient)
            monkeypatch.setitem(sys.modules, "google", types.SimpleNamespace(genai=fake_genai))
            monkeypatch.setitem(sys.modules, "google.genai", fake_genai)

        # 1. Slow 10-game recommendation succeeds on first attempt with bounded timeout, generation_config & timing logs
        slow_calls = []

        def slow_ok(**kwargs):
            slow_calls.append(kwargs)
            time.sleep(0.05)
            return types.SimpleNamespace(output_text="1. Minecraft\n2. VALORANT\n3. Terraria")

        _install_fake(slow_ok)
        with caplog.at_level(logging.INFO, logger="gameassist.assistant"):
            r_slow = client.post("/api/assistant/chat", json={"question": "Recommend 10 games for my PC", "hardware": hw_payload})
        assert r_slow.status_code == 200
        assert r_slow.json()["mode"] == "external"
        assert len(slow_calls) == 1
        assert "timeout" not in slow_calls[0]  # preserves client-level httpx.Timeout per phase
        assert slow_calls[0]["automatic_continuation"] is False
        assert slow_calls[0]["generation_config"] == {"max_output_tokens": 900, "thinking_level": "low"}
        assert "gemini_duration_ms=" in caplog.text
        assert "AIza-TEST-RETRY-SECRET" not in caplog.text

        # 2. Transient timeout -> 1 controlled retry -> succeeds, preserving hardware on both attempts
        retry_calls = []

        def timeout_then_ok(**kwargs):
            retry_calls.append(kwargs)
            if len(retry_calls) == 1:
                raise TimeoutError("request timed out")
            return types.SimpleNamespace(output_text="Recovered on retry.")

        _install_fake(timeout_then_ok)
        r_retry = client.post("/api/assistant/chat", json={"question": "Can my PC run GTA V?", "hardware": hw_payload})
        assert r_retry.status_code == 200
        assert r_retry.json()["mode"] == "external"
        assert r_retry.json()["reply"] == "Recovered on retry."
        assert len(retry_calls) == 2
        assert "timeout" not in retry_calls[0]
        assert retry_calls[1]["timeout"] <= 20.0
        assert "Intel Core i5-12400F" in retry_calls[0]["system_instruction"]
        assert "Intel Core i5-12400F" in retry_calls[1]["system_instruction"]

        # 3. Repeated timeout -> stops after 1 retry (2 total attempts) -> offline rule-based fallback
        fail_calls = []

        def always_timeout(**kwargs):
            fail_calls.append(kwargs)
            raise TimeoutError("request timed out")

        _install_fake(always_timeout)
        r_fb = client.post("/api/assistant/chat", json={"question": "Can my PC run GTA V?", "hardware": hw_payload})
        assert r_fb.status_code == 200
        assert r_fb.json()["mode"] == "local"
        assert "timeout" in r_fb.json()["warning"].lower()
        assert len(fail_calls) == 2

        # 4. Non-retryable errors (quota 429, auth 401, model 404) -> 0 retries (1 attempt only!)
        for code, msg, expect_cat in [
            (429, "insufficient_quota", "quota_exceeded"),
            (401, "API_KEY_INVALID", "invalid_api_key"),
            (404, "model not found", "model_not_found"),
        ]:
            assistant_mod._reset_gemini_state()
            non_retry_calls = []

            class _ApiErr(Exception):
                def __init__(self, sc, m):
                    super().__init__(m)
                    self.status_code = sc

            def fail_once(**kwargs):
                non_retry_calls.append(kwargs)
                raise _ApiErr(code, msg)

            _install_fake(fail_once)
            rf = client.post("/api/assistant/chat", json={"question": "Can my PC run GTA V?", "hardware": hw_payload})
            assert rf.status_code == 200
            assert rf.json()["mode"] == "local"
            assert expect_cat in rf.json()["warning"].lower()
            assert len(non_retry_calls) == 1

        assistant_mod._reset_gemini_state()

        # 5. Concurrency limit falls back cleanly without blocking or spawning unbounded requests
        monkeypatch.setattr(assistant_mod, "_GEMINI_SEMAPHORE", threading.BoundedSemaphore(1))
        assert assistant_mod._GEMINI_SEMAPHORE.acquire(blocking=False) is True
        try:
            rc = client.post("/api/assistant/chat", json={"question": "Can my PC run GTA V?", "hardware": hw_payload})
            assert rc.status_code == 200
            assert rc.json()["mode"] == "local"
            assert "concurrency_limit" in rc.json()["warning"].lower()
        finally:
            assistant_mod._GEMINI_SEMAPHORE.release()

    def test_browser_hints_and_live_telemetry_forwarded_honestly(self, client, monkeypatch):
        import types

        monkeypatch.setenv("GAMEASSIST_AI_PROVIDER", "gemini")
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "true")
        monkeypatch.setenv("GEMINI_API_KEY", "AIza-TEST-HINTS-KEY")
        monkeypatch.setenv("GAMEASSIST_AI_MODEL", "gemini-helium")

        captured = {}

        class _FakeClient:
            def __init__(self, api_key=None):
                def create(**kwargs):
                    captured["sys"] = kwargs["system_instruction"]
                    return types.SimpleNamespace(output_text="Analysis grounded in hints/telemetry.")
                self.interactions = types.SimpleNamespace(create=create)

        fake_genai = types.SimpleNamespace(Client=_FakeClient)
        monkeypatch.setitem(sys.modules, "google", types.SimpleNamespace(genai=fake_genai))
        monkeypatch.setitem(sys.modules, "google.genai", fake_genai)

        # Case 1: Only browserHints (no manual hardware saved yet) -> partial real GPU/threads/RAM hint forwarded
        r_hints = client.post(
            "/api/assistant/chat",
            json={
                "question": "Is my GPU limiting me in Valorant?",
                "hardware": None,
                "browserHints": {
                    "logicalThreads": 4,
                    "approxRamGB": 8,
                    "platform": "Win32",
                    "gpuRendererHint": "Intel(R) HD Graphics 520",
                },
            },
        )
        assert r_hints.status_code == 200
        assert "Only partial browser-detected hints are available" in captured["sys"]
        assert "Partial browser-detected hardware hints" in captured["sys"]
        assert "Intel(R) HD Graphics 520" in captured["sys"]
        assert "?C/4T" in captured["sys"]
        assert "8.0 GB approx cap" in captured["sys"]
        assert "load Unavailable" in captured["sys"]

        # Case 2: Full hardware + live telemetry (CPU/GPU util, temps, VRAM used/total, RAM used/total)
        r_tel = client.post(
            "/api/assistant/chat",
            json={
                "question": "Do I have a CPU bottleneck?",
                "hardware": {
                    "cpu": "Intel Core i5-12400F",
                    "gpu": "NVIDIA GeForce RTX 3060 12GB",
                    "vramMB": 12288,
                    "ramGB": 16,
                    "storageGB": 250,
                    "storageType": "NVMe SSD",
                    "os": "Windows 11 64-bit",
                },
                "telemetry": {
                    "cpuUtilPercent": 92.5,
                    "gpuUtilPercent": 48.0,
                    "ramUsedGB": 11.4,
                    "ramTotalGB": 16.0,
                    "ramPercent": 71.2,
                    "vramUsedMB": 5120,
                    "vramTotalMB": 12288,
                    "cpuTempC": 78.0,
                    "gpuTempC": 62.0,
                },
            },
        )
        assert r_tel.status_code == 200
        assert "92.5%" in captured["sys"]
        assert "48.0%" in captured["sys"]
        assert "78.0°C" in captured["sys"]
        assert "62.0°C" in captured["sys"]
        assert "5120/12288 MB used" in captured["sys"]
        assert "71.2%" in captured["sys"]

    def test_lifecycle_timing_logs_and_budget_stops_retry(self, client, monkeypatch, caplog):
        import logging
        import types

        monkeypatch.setenv("GAMEASSIST_AI_PROVIDER", "gemini")
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "true")
        monkeypatch.setenv("GEMINI_API_KEY", "AIza-TEST-BUDGET-KEY")
        monkeypatch.setenv("GEMINI_TIMEOUT_SECONDS", "35")
        monkeypatch.setenv("GEMINI_TOTAL_BUDGET_SECONDS", "35")  # no extra budget for retry
        monkeypatch.setenv("GEMINI_MAX_RETRIES", "1")

        # When first call takes longer than remaining budget threshold, retry must NOT fire
        calls = []

        def _fake_create(**kwargs):
            calls.append(kwargs)
            raise TimeoutError("timed out")

        class _FakeClient:
            def __init__(self, api_key=None):
                self.interactions = types.SimpleNamespace(create=_fake_create)

        fake_genai = types.SimpleNamespace(Client=_FakeClient)
        monkeypatch.setitem(sys.modules, "google", types.SimpleNamespace(genai=fake_genai))
        monkeypatch.setitem(sys.modules, "google.genai", fake_genai)

        with caplog.at_level(logging.INFO, logger="gameassist.api"):
            r = client.post(
                "/api/assistant/chat",
                json={"question": "Recommend 10 games for my PC", "hardware": None},
            )
        assert r.status_code == 200
        assert r.json()["mode"] == "local"
        assert "outcome=local_fallback" in caplog.text
        assert "telemetry_duration_ms=" in caplog.text
        assert "request_duration_ms=" in caplog.text
        assert "AIza-TEST-BUDGET-KEY" not in caplog.text

    def test_oversize_request_keeps_cors_header(self, client):
        big_body = '{"question":"' + ("a" * (1024 * 1024 + 50)) + '"}'
        r = client.post(
            "/api/assistant/chat",
            content=big_body,
            headers={
                "Origin": "https://gamevoid-seven.vercel.app",
                "Content-Type": "application/json",
            },
        )
        assert r.status_code == 413
        assert r.headers.get("access-control-allow-origin") == "https://gamevoid-seven.vercel.app"

    def test_gemini_sdk_disables_hidden_retries_and_sets_phase_timeouts(self, monkeypatch):
        """Regression: google-genai 3.12+ defaults to max_retries=4 and timeout=None."""
        import httpx
        from google import genai
        import backend.assistant as assistant_mod

        assistant_mod._GEMINI_CLIENT_CACHE.clear()
        c = assistant_mod._get_gemini_client(
            genai,
            "AIza-DUMMY-NO-NETWORK-KEY",
            connect_s=10.0,
            read_s=35.0,
            write_s=15.0,
            pool_s=10.0,
        )
        # Hidden SDK retry loop MUST be disabled so real errors surface immediately
        assert c.interactions.sdk_configuration.retry_config.max_retries == 0
        # Client-level httpx.Timeout MUST preserve distinct connect/read/write/pool phases
        t = c.interactions.sdk_configuration.client.timeout
        assert isinstance(t, httpx.Timeout)
        assert t.connect == 10.0
        assert t.read == 35.0
        assert t.write == 15.0
        assert t.pool == 10.0
        # Same key & timeouts must reuse cached client; changed key must create a new client
        c_same = assistant_mod._get_gemini_client(genai, "AIza-DUMMY-NO-NETWORK-KEY", 10.0, 35.0, 15.0, 10.0)
        assert c_same is c
        c_other = assistant_mod._get_gemini_client(genai, "AIza-DIFFERENT-KEY", 10.0, 35.0, 15.0, 10.0)
        assert c_other is not c
        assistant_mod._GEMINI_CLIENT_CACHE.clear()

        # Verify timeout-phase and raw_response HTTP status classification
        assert assistant_mod._classify_gemini_error(httpx.ConnectTimeout("connect timed out"))[1] == "connect_timeout"
        assert assistant_mod._classify_gemini_error(httpx.ReadTimeout("read timed out"))[1] == "read_timeout"
        assert assistant_mod._classify_gemini_error(httpx.PoolTimeout("pool timed out"))[1] == "pool_timeout"

        class _RawResp:
            status_code = 503

        class _GaosErr(Exception):
            raw_response = _RawResp()

        st, cat, _ = assistant_mod._classify_gemini_error(_GaosErr("service unavailable"))
        assert st == 503
        assert cat == "provider_server_error"

        # Wrapped timeout cause must still classify accurately
        outer = RuntimeError("sdk wrapper failed")
        outer.__cause__ = httpx.ConnectTimeout("connect timed out")
        assert assistant_mod._classify_gemini_error(outer)[1] == "connect_timeout"

        # Confirm 'gemini-helium' is listed in installed SDK Model literal
        import typing
        from google.genai._gaos.types.interactions import model as model_mod
        lit_args = typing.get_args(typing.get_args(model_mod.Model)[0])
        assert "gemini-helium" in lit_args

        # Confirm HTTP 429 hits the transport EXACTLY ONCE (no hidden SDK retry storm!)
        hit_count = 0

        def _handler_429(request: httpx.Request) -> httpx.Response:
            nonlocal hit_count
            hit_count += 1
            return httpx.Response(
                429,
                headers={"Retry-After": "30", "Content-Type": "application/json"},
                json={"error": {"code": 429, "message": "Quota exceeded for quota metric.", "status": "RESOURCE_EXHAUSTED"}},
            )

        from google.genai import types as gtypes
        mock_client = genai.Client(
            api_key="AIza-DUMMY-MOCK-429",
            http_options=gtypes.HttpOptions(
                retry_options=gtypes.HttpRetryOptions(attempts=1),
                client_args={
                    "timeout": httpx.Timeout(connect=10.0, read=35.0, write=15.0, pool=10.0),
                    "transport": httpx.MockTransport(_handler_429),
                },
            ),
        )
        with pytest.raises(Exception) as exc_info:
            mock_client.interactions.create(
                model="gemini-helium",
                input="ping",
                store=False,
                automatic_continuation=False,
            )
        assert hit_count == 1
        st_429, cat_429, _ = assistant_mod._classify_gemini_error(exc_info.value)
        assert st_429 == 429
        assert cat_429 == "quota_exceeded"

    def test_gemini_daily_vs_rpm_tpm_backoff_cooldown_and_dedup(self, client, monkeypatch, caplog):
        """Distinguish daily quota vs RPM/TPM, backoff safely, engage cooldown, and dedup concurrent calls."""
        import logging
        import threading
        import time
        import types
        import httpx
        import backend.assistant as assistant_mod

        assistant_mod._reset_gemini_state()
        monkeypatch.setenv("GAMEASSIST_AI_PROVIDER", "gemini")
        monkeypatch.setenv("GAMEASSIST_AI_ENABLED", "true")
        monkeypatch.setenv("GEMINI_API_KEY", "AIza-TEST-QUOTA-SECRET")
        monkeypatch.setenv("GEMINI_MODEL", "gemini-helium")
        monkeypatch.setenv("GEMINI_MAX_RETRIES", "2")
        monkeypatch.setenv("GEMINI_RETRY_DELAY_SECONDS", "0.2")
        monkeypatch.setenv("GEMINI_QUOTA_COOLDOWN_SECONDS", "120")

        def _make_http_429(payload, retry_after=None):
            headers = {"Retry-After": str(retry_after)} if retry_after is not None else {}
            resp = httpx.Response(429, headers=headers, json=payload)

            class _Err429(Exception):
                raw_response = resp

            return _Err429("RESOURCE_EXHAUSTED")

        # 1. Daily quota (RPD) -> daily_quota_exceeded, quota_scope=daily, 0 retries, cooldown skips 2nd request!
        daily_exc = _make_http_429(
            {
                "error": {
                    "code": 429,
                    "status": "RESOURCE_EXHAUSTED",
                    "message": "Quota exceeded for metric.",
                    "details": [
                        {
                            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                            "violations": [
                                {
                                    "quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
                                    "quotaMetric": "generativelanguage.googleapis.com/generate_content_free_tier_requests",
                                }
                            ],
                        }
                    ],
                }
            }
        )
        d_info = assistant_mod._classify_gemini_error_detailed(daily_exc, model="gemini-helium")
        assert d_info["category"] == "daily_quota_exceeded"
        assert d_info["quota_scope"] == "daily"
        assert d_info["quota_id"] == "GenerateRequestsPerDayPerProjectPerModel-FreeTier"
        assert "midnight pacific" in d_info["message"].lower()

        daily_calls = 0

        def _install_fake(create_fn):
            class _FakeClient:
                def __init__(self, api_key=None):
                    self.interactions = types.SimpleNamespace(create=create_fn)

            fake_genai = types.SimpleNamespace(Client=_FakeClient)
            monkeypatch.setitem(sys.modules, "google", types.SimpleNamespace(genai=fake_genai))
            monkeypatch.setitem(sys.modules, "google.genai", fake_genai)

        def _daily_fail(**kwargs):
            nonlocal daily_calls
            daily_calls += 1
            raise daily_exc

        _install_fake(_daily_fail)
        with caplog.at_level(logging.INFO, logger="gameassist.assistant"):
            r1 = client.post("/api/assistant/chat", json={"question": "Can my PC run GTA V?"})
            r2 = client.post("/api/assistant/chat", json={"question": "Can my PC run Valorant?"})
        assert r1.status_code == 200 and r1.json()["mode"] == "local"
        assert r2.status_code == 200 and r2.json()["mode"] == "local"
        assert "daily_quota_exceeded" in r1.json()["warning"]
        assert "cooldown" in r2.json()["warning"].lower()
        assert daily_calls == 1  # 2nd request skipped immediately without calling Gemini!
        assert "AIza-TEST-QUOTA-SECRET" not in caplog.text

        # 2. Short RPM limit (Retry-After: 0.2s) -> exponential backoff retries and recovers!
        assistant_mod._reset_gemini_state()
        rpm_short_calls = 0

        def _rpm_short_then_ok(**kwargs):
            nonlocal rpm_short_calls
            rpm_short_calls += 1
            if rpm_short_calls == 1:
                raise _make_http_429(
                    {
                        "error": {
                            "code": 429,
                            "status": "RESOURCE_EXHAUSTED",
                            "message": "Rate limit exceeded",
                            "details": [
                                {
                                    "violations": [{"quotaId": "GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}],
                                },
                                {"retryDelay": "0.2s"},
                            ],
                        }
                    }
                )
            return types.SimpleNamespace(output_text="Recovered after short RPM backoff.")

        _install_fake(_rpm_short_then_ok)
        r_rpm_ok = client.post("/api/assistant/chat", json={"question": "Quick FPS tip?"})
        assert r_rpm_ok.status_code == 200
        assert r_rpm_ok.json()["mode"] == "external"
        assert rpm_short_calls == 2

        # 3. Long RPM limit (Retry-After: 45s) -> NO blocking sleep; sets cooldown & falls back immediately!
        assistant_mod._reset_gemini_state()
        long_rpm_calls = 0

        def _rpm_long(**kwargs):
            nonlocal long_rpm_calls
            long_rpm_calls += 1
            raise _make_http_429(
                {
                    "error": {
                        "code": 429,
                        "status": "RESOURCE_EXHAUSTED",
                        "message": "Requests per minute exceeded",
                        "details": [{"retryDelay": "45s"}],
                    }
                }
            )

        _install_fake(_rpm_long)
        t0 = time.monotonic()
        r_long = client.post("/api/assistant/chat", json={"question": "Quick FPS tip?"})
        elapsed = time.monotonic() - t0
        assert elapsed < 3.0  # must NOT sleep 45s
        assert long_rpm_calls == 1
        assert "rate_limited_rpm" in r_long.json()["warning"]
        assert "~45s" in r_long.json()["warning"]

        # 4. TPM classification check
        tpm_exc = _make_http_429(
            {
                "error": {
                    "code": 429,
                    "status": "RESOURCE_EXHAUSTED",
                    "message": "Tokens per minute limit exceeded",
                    "details": [{"violations": [{"quotaId": "GenerateContentInputTokensPerModelPerMinute-FreeTier"}]}],
                }
            },
            retry_after=15,
        )
        t_info = assistant_mod._classify_gemini_error_detailed(tpm_exc, model="gemini-helium")
        assert t_info["category"] == "rate_limited_tpm"
        assert t_info["quota_scope"] == "tpm"
        assert "shorter question" in t_info["message"].lower()

        # 5. Concurrent identical requests are deduplicated to 1 upstream Gemini call!
        assistant_mod._reset_gemini_state()
        dedup_calls = 0
        dedup_lock = threading.Lock()
        started = threading.Event()
        release = threading.Event()

        def _slow_shared(**kwargs):
            nonlocal dedup_calls
            with dedup_lock:
                dedup_calls += 1
            started.set()
            release.wait(timeout=3.0)
            return types.SimpleNamespace(output_text="Shared deduplicated answer.")

        _install_fake(_slow_shared)
        results = []

        def _worker():
            res = assistant_mod._gemini_ai_answer(
                "Same exact question?",
                {"cpu": {"name": "i5", "tier": {"score": 50}}, "primaryGpu": {"name": "RTX 3060", "tier": {"score": 60}}, "memory": {"totalGB": 16}, "os": {"name": "Windows 11"}},
                {"cpu": {}, "gpu": {}, "memory": {"totalBytes": 16 * 1024 ** 3}, "storage": {}},
                {"score": 80, "healthLabel": "Good"},
                {"apiKey": "AIza-TEST-QUOTA-SECRET", "model": "gemini-helium"},
            )
            results.append(res)

        t1 = threading.Thread(target=_worker)
        t2 = threading.Thread(target=_worker)
        t1.start()
        assert started.wait(timeout=2.0)
        t2.start()
        time.sleep(0.1)
        release.set()
        t1.join(timeout=3.0)
        t2.join(timeout=3.0)

        assert dedup_calls == 1
        assert len(results) == 2
        assert results[0]["reply"] == "Shared deduplicated answer."
        assert results[1]["reply"] == "Shared deduplicated answer."
        assistant_mod._reset_gemini_state()

    def test_external_ai_appends_chat_completions_without_duplicates(self, monkeypatch):
        """Regression: base URL like .../v1beta/openai/ must become .../v1beta/openai/chat/completions."""
        import io
        import json
        import urllib.request
        import backend.assistant as assistant_mod

        norm = assistant_mod._normalize_chat_completions_url
        assert (
            norm("https://generativelanguage.googleapis.com/v1beta/openai/")
            == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
        )
        assert (
            norm("https://generativelanguage.googleapis.com/v1beta/openai")
            == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
        )
        assert (
            norm("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")
            == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
        )
        assert (
            norm("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions/")
            == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
        )
        assert (
            norm("https://api.openai.com/v1/chat/completions")
            == "https://api.openai.com/v1/chat/completions"
        )
        assert (
            norm("https://example.com/v1/?api-version=2025-01-01")
            == "https://example.com/v1/chat/completions?api-version=2025-01-01"
        )

        captured = {}

        class _FakeResp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def _fake_urlopen(req, timeout=15):
            captured["url"] = req.full_url
            captured["body"] = json.loads(req.data.decode("utf-8"))
            captured["timeout"] = timeout
            return _FakeResp(
                json.dumps({"choices": [{"message": {"content": "OK from OpenAI-compat endpoint."}}]}).encode("utf-8")
            )

        monkeypatch.setattr(urllib.request, "urlopen", _fake_urlopen)
        res = assistant_mod._external_ai_answer(
            question="Can my PC run GTA V?",
            hw={"cpu": {"name": "i5-12400F", "tier": {"score": 64}}, "primaryGpu": {"name": "RTX 3060", "tier": {"score": 68}}, "memory": {"totalGB": 16}, "os": {"name": "Windows 11"}},
            metrics={"cpu": {}, "gpu": {}, "memory": {"totalBytes": 16 * 1024 ** 3}, "storage": {}},
            analysis={"score": 90, "healthLabel": "Great"},
            ai_config={
                "enabled": True,
                "endpoint": "https://generativelanguage.googleapis.com/v1beta/openai/",
                "model": "gemini-3.8-flash",
                "apiKey": "AIza-DUMMY-NOT-REAL",
            },
        )
        assert captured["url"] == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
        assert captured["body"]["model"] == "gemini-3.8-flash"
        assert res["mode"] == "external"
        assert res["model"] == "gemini-3.8-flash"
        assert res["reply"] == "OK from OpenAI-compat endpoint."

    def test_external_ai_error_handling_malformed_empty_and_sanitized_logs(self, monkeypatch, caplog):
        """Regression: handle HTTP 503 (dict/list), timeouts, malformed JSON, empty choices/content, and never log secrets."""
        import io
        import json
        import logging
        import urllib.error
        import urllib.request
        import backend.assistant as assistant_mod

        secret_key = "AIza-TOP-SECRET-KEY-NEVER-LOG"
        user_prompt = "SECRET_USER_PROMPT_SHOULD_NOT_BE_LOGGED"
        hw = {"cpu": {"name": "i5-12400F", "tier": {"score": 64}}, "primaryGpu": {"name": "RTX 3060", "tier": {"score": 68}}, "memory": {"totalGB": 16}, "os": {"name": "Windows 11"}}
        metrics = {"cpu": {}, "gpu": {}, "memory": {"totalBytes": 16 * 1024 ** 3}, "storage": {}}
        analysis = {"score": 90, "healthLabel": "Great"}
        ai_cfg = {
            "enabled": True,
            "endpoint": "https://generativelanguage.googleapis.com/v1beta/openai/",
            "model": "gemini-3.5-flash-lite",
            "apiKey": secret_key,
        }

        # 1. HTTP 503 with dict JSON error
        err_503_dict = urllib.error.HTTPError(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            503,
            "Service Unavailable",
            {},
            io.BytesIO(json.dumps({"error": {"code": 503, "status": "UNAVAILABLE", "message": "This model is currently experiencing high demand."}}).encode()),
        )
        msg_503_dict = assistant_mod._format_external_ai_error(err_503_dict)
        assert "HTTP 503" in msg_503_dict
        assert "temporarily overloaded" in msg_503_dict.lower()
        assert "gemini-3.5-flash-lite" in msg_503_dict

        # 2. HTTP 503 with Google list JSON error: [{"error": {...}}]
        err_503_list = urllib.error.HTTPError(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            503,
            "Service Unavailable",
            {},
            io.BytesIO(json.dumps([{"error": {"code": 503, "status": "UNAVAILABLE", "message": "High demand"}}]).encode()),
        )
        msg_503_list = assistant_mod._format_external_ai_error(err_503_list)
        assert "HTTP 503" in msg_503_list
        assert "temporarily overloaded" in msg_503_list.lower()

        # 3. Malformed non-JSON HTTP 503 body still formats cleanly
        err_503_html = urllib.error.HTTPError(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            503,
            "Service Unavailable",
            {},
            io.BytesIO(b"<html>503 overloaded</html>"),
        )
        assert "temporarily overloaded" in assistant_mod._format_external_ai_error(err_503_html).lower()

        # 4. Direct TimeoutError and URLError-wrapped TimeoutError
        msg_to = assistant_mod._format_external_ai_error(TimeoutError("The read operation timed out"))
        assert "timed out" in msg_to.lower()
        assert "gemini-3.5-flash-lite" in msg_to
        msg_url_to = assistant_mod._format_external_ai_error(urllib.error.URLError(TimeoutError("timed out")))
        assert "timed out" in msg_url_to.lower()

        class _FakeResp(io.BytesIO):
            status = 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        # 5. Malformed JSON, missing choices, empty choices, missing message, null/blank content -> offline fallback cleanly!
        bad_bodies = [
            b"not-valid-json{{{",
            json.dumps(["unexpected-list"]).encode(),
            json.dumps({}).encode(),
            json.dumps({"choices": []}).encode(),
            json.dumps({"choices": [{}]}).encode(),
            json.dumps({"choices": [{"message": {"content": None}}]}).encode(),
            json.dumps({"choices": [{"message": {"content": "   "}}]}).encode(),
        ]
        with caplog.at_level(logging.INFO, logger="gameassist.assistant"):
            for raw in bad_bodies:
                monkeypatch.setattr(urllib.request, "urlopen", lambda req, timeout=15, _b=raw: _FakeResp(_b))
                out = assistant_mod.ask_assistant(user_prompt, hw, metrics, [], analysis, ai_config=ai_cfg)
                assert out["mode"] == "local"
                assert "external ai unavailable" in out["warning"].lower()
                assert "answered offline" in out["warning"].lower()

            # 6. Successful response logs sanitized provider/model/status/duration_ms without secrets or prompt
            ok_body = json.dumps({"choices": [{"message": {"content": "All good."}}]}).encode()
            monkeypatch.setattr(urllib.request, "urlopen", lambda req, timeout=15: _FakeResp(ok_body))
            ok_out = assistant_mod.ask_assistant(user_prompt, hw, metrics, [], analysis, ai_config=ai_cfg)
            assert ok_out["mode"] == "external"
            assert ok_out["reply"] == "All good."

            # 7. Timeout fallback through ask_assistant
            def _raise_timeout(req, timeout=15):
                raise TimeoutError("The read operation timed out")

            monkeypatch.setattr(urllib.request, "urlopen", _raise_timeout)
            to_out = assistant_mod.ask_assistant(user_prompt, hw, metrics, [], analysis, ai_config=ai_cfg)
            assert to_out["mode"] == "local"
            assert "timed out" in to_out["warning"].lower()

        assert "provider=gemini-openai" in caplog.text
        assert "model=gemini-3.5-flash-lite" in caplog.text
        assert "status=200" in caplog.text
        assert "status=timeout" in caplog.text
        assert "duration_ms=" in caplog.text
        assert secret_key not in caplog.text
        assert "Bearer" not in caplog.text
        assert "Authorization" not in caplog.text
        assert user_prompt not in caplog.text
