"""Comprehensive QA, Accuracy, Regression & Security Test Suite for GameAssist backend."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time

import pytest

BACKEND_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "backend")
sys.path.insert(0, BACKEND_DIR)

from analyzer import analyze_performance
from assistant import ask_assistant
from compatibility import check_all_games, check_single_game, evaluate_game, load_games
from hardware_detector import (
    _detect_gpu_vendor,
    _is_integrated_gpu,
    detect_hardware,
    estimate_cpu_tier,
    estimate_gpu_tier,
)
from performance_monitor import PerformanceMonitor
from process_monitor import ProcessMonitor, classify_process, is_critical_process


# ---------------------------------------------------------------------------
# 1. Hardware Detection & Tiering
# ---------------------------------------------------------------------------
class TestHardwareDetection:
    def test_detect_hardware_real_fields(self):
        hw = detect_hardware()
        assert hw["cpu"]["name"] and "Unknown" not in hw["cpu"]["name"]
        assert hw["cpu"]["cores"] >= 1
        assert hw["cpu"]["threads"] >= hw["cpu"]["cores"]
        assert hw["memory"]["totalBytes"] > 1024 ** 3
        assert hw["memory"]["totalGB"] > 1
        assert len(hw["gpus"]) >= 1
        assert hw["primaryGpu"] is not None
        assert len(hw["storage"]["volumes"]) >= 1
        assert hw["os"]["name"] and "Windows" in hw["os"]["name"]
        # Regression: baseClockMHz must not silently duplicate maxClockMHz
        assert hw["cpu"]["baseClockMHz"] is None or hw["cpu"]["baseClockMHz"] != hw["cpu"]["maxClockMHz"]

    def test_gpu_vendor_and_integration_detection(self):
        assert _detect_gpu_vendor("NVIDIA GeForce RTX 4070") == "NVIDIA"
        assert _detect_gpu_vendor("AMD Radeon RX 7800 XT") == "AMD"
        assert _detect_gpu_vendor("Intel(R) HD Graphics 520") == "Intel"
        assert _is_integrated_gpu("Intel(R) HD Graphics 520", "Intel") is True
        assert _is_integrated_gpu("Intel(R) Arc A770", "Intel") is False
        assert _is_integrated_gpu("AMD Radeon(TM) Graphics", "AMD") is True
        assert _is_integrated_gpu("AMD Radeon RX 6600", "AMD") is False
        assert _is_integrated_gpu("NVIDIA GeForce GTX 1060", "NVIDIA") is False

    def test_intel_hd_520_regex_regression(self):
        tier = estimate_gpu_tier("Intel(R) HD Graphics 520", 1024, "Intel", True)
        assert tier["score"] == 14
        assert "Integrated" in tier["label"]

    def test_cpu_and_gpu_tier_bounds(self):
        for name, c, t, mhz in [
            ("Intel Celeron N4020", 2, 2, 1100),
            ("Intel Core i7-6600U", 2, 4, 2808),
            ("AMD Ryzen 7 7800X3D", 8, 16, 5000),
        ]:
            res = estimate_cpu_tier(name, c, t, mhz)
            assert 12 <= res["score"] <= 100
        for name, vram, vendor, integ in [
            ("Intel HD Graphics 4000", 512, "Intel", True),
            ("NVIDIA GeForce RTX 4090", 24576, "NVIDIA", False),
            ("AMD Radeon RX 6600", 8192, "AMD", False),
        ]:
            res = estimate_gpu_tier(name, vram, vendor, integ)
            assert 8 <= res["score"] <= 100


# ---------------------------------------------------------------------------
# 2. Live Performance Monitoring & No-Fabrication Guarantees
# ---------------------------------------------------------------------------
class TestPerformanceMonitor:
    def test_sample_ranges_and_no_fabrication(self):
        hw = detect_hardware()
        mon = PerformanceMonitor(hw)
        try:
            time.sleep(0.25)
            m = mon.sample()
            cpu = m["cpu"]["utilization"]["value"]
            assert 0.0 <= cpu <= 100.0
            assert 0.0 <= m["memory"]["percent"] <= 100.0
            assert m["memory"]["usedBytes"] + m["memory"]["availableBytes"] >= m["memory"]["totalBytes"] * 0.85
            assert m["uptimeSeconds"] > 0
            # FPS must be honestly unavailable when no capture hook runs
            if not m["gaming"]["fps"]["available"]:
                assert m["gaming"]["fps"]["value"] is None
                assert m["gaming"]["fps"]["reason"]
            # Any unavailable temperature must carry an explanation
            if not m["cpu"]["temperature"]["available"]:
                assert m["cpu"]["temperature"]["value"] is None
                assert m["cpu"]["temperature"]["reason"]
            if m["gpu"] and m["gpu"]["utilization"]["available"]:
                assert 0.0 <= m["gpu"]["utilization"]["value"] <= 100.0
        finally:
            mon.close()

    def test_multi_gpu_pdh_does_not_misattribute_vram(self):
        fake_hw = {
            "gpus": [
                {"id": "gpu-0", "nvidiaIndex": None, "name": "Intel UHD 630", "vendor": "Intel", "type": "Integrated", "isIntegrated": True, "vramMB": 1024},
                {"id": "gpu-1", "nvidiaIndex": None, "name": "AMD Radeon RX 6600", "vendor": "AMD", "type": "Dedicated", "isIntegrated": False, "vramMB": 8192},
            ],
            "primaryGpu": {"id": "gpu-1"},
        }
        mon = PerformanceMonitor(fake_hw)
        try:
            if mon.pdh.available:
                m = mon.sample()
                for g in m["gpus"]:
                    assert g["utilization"]["source"] == "Windows PDH GPU Engine (combined)"
                    assert g["vramUsedMB"]["available"] is False
                    assert g["vramPercent"]["available"] is False
        finally:
            mon.close()


# ---------------------------------------------------------------------------
# 3. Process Monitor Safeguards
# ---------------------------------------------------------------------------
class TestProcessMonitor:
    def test_classification_and_critical_guards(self):
        assert classify_process("chrome.exe", None) == "Browser"
        assert classify_process("discord.exe", None) == "Communication"
        assert classify_process("steam.exe", None) == "Game Launcher"
        assert classify_process("csrss.exe", r"C:\Windows\System32\csrss.exe") == "System"
        crit, reason = is_critical_process("lsass.exe", 900, set())
        assert crit is True and reason
        crit_pid4, _ = is_critical_process("System", 4, set())
        assert crit_pid4 is True
        crit_chrome, _ = is_critical_process("chrome.exe", 12345, set())
        assert crit_chrome is False

    def test_terminate_safeguards(self):
        pm = ProcessMonitor()
        assert pm.terminate_process(12345, confirmed=False)["ok"] is False
        assert pm.terminate_process(-5, confirmed=True)["ok"] is False
        assert pm.terminate_process(True, confirmed=True)["ok"] is False  # type: ignore[arg-type]
        assert pm.terminate_process(0, confirmed=True)["ok"] is False
        assert pm.terminate_process(4, confirmed=True)["ok"] is False
        assert pm.terminate_process(os.getpid(), confirmed=True)["ok"] is False

    def test_list_processes_limit_clamp(self):
        pm = ProcessMonitor()
        res = pm.list_processes(limit=5, sort_by="memory")
        assert len(res["processes"]) <= 5
        assert res["totalCount"] >= len(res["processes"])


# ---------------------------------------------------------------------------
# 4. Game Database Integrity & Compatibility Scenarios
# ---------------------------------------------------------------------------
def _make_hw(cpu_score, gpu_score, vram_mb, ram_gb, free_gb, integrated=False, installed_bytes=None):
    return {
        "cpu": {"name": f"Test CPU {cpu_score}", "tier": {"score": cpu_score, "label": "Test"}},
        "primaryGpu": {"name": f"Test GPU {gpu_score}", "vramMB": vram_mb, "isIntegrated": integrated, "tier": {"score": gpu_score, "label": "Test"}},
        "memory": {"totalGB": ram_gb, "installedBytes": installed_bytes or int(ram_gb * 1024 ** 3)},
        "storage": {"volumes": [{"device": "C:\\", "freeBytes": int(free_gb * 1024 ** 3)}], "freeBytes": int(free_gb * 1024 ** 3)},
    }


class TestCompatibility:
    def test_games_database_integrity(self):
        games = load_games()
        assert len(games) >= 20
        ids = [g["id"] for g in games]
        assert len(ids) == len(set(ids)), "Duplicate game IDs found"
        for g in games:
            for tier_key in ("minimum", "recommended"):
                req = g[tier_key]
                assert req["cpuScore"] > 0 and req["gpuScore"] > 0
                assert req["ramGB"] > 0 and req["storageGB"] > 0 and req["vramMB"] > 0
            # Recommended must be >= minimum
            assert g["recommended"]["cpuScore"] >= g["minimum"]["cpuScore"]
            assert g["recommended"]["gpuScore"] >= g["minimum"]["gpuScore"]
            assert g["recommended"]["ramGB"] >= g["minimum"]["ramGB"]

    def test_exceeds_recommended(self):
        g = load_games()[0]
        res = evaluate_game(g, _make_hw(95, 95, 16384, 32, 500))
        assert res["verdictCode"] == "recommended"

    def test_below_min_cpu(self):
        gta = check_single_game("gta-v", _make_hw(10, 60, 8192, 16, 200))
        assert gta is not None and gta["verdictCode"] == "insufficient"

    def test_below_min_gpu(self):
        cp = check_single_game("cyberpunk-2077", _make_hw(80, 14, 1024, 16, 200, integrated=True))
        assert cp is not None and cp["verdictCode"] == "insufficient"

    def test_insufficient_ram(self):
        hl = check_single_game("hogwarts-legacy", _make_hw(80, 80, 8192, 4, 200))
        assert hl is not None and hl["verdictCode"] == "insufficient"

    def test_hardware_reserved_ram_tolerance_regression(self):
        # 16 GB installed reporting 15.8 GB usable must still meet a 16 GB RAM requirement!
        hl = check_single_game(
            "hogwarts-legacy",
            _make_hw(80, 80, 8192, 15.8, 200, installed_bytes=16 * 1024 ** 3),
        )
        ram_check = next(c for c in hl["checks"] if c["component"] == "RAM")
        assert ram_check["status"] == "recommended"

    def test_insufficient_storage(self):
        rdr = check_single_game("rdr2", _make_hw(80, 80, 8192, 16, 30))
        assert rdr is not None and rdr["verdictCode"] == "issues"

    def test_unknown_vram_handled_honestly(self):
        g = load_games()[0]
        res = evaluate_game(g, _make_hw(80, 80, None, 16, 200))
        vram_check = next(c for c in res["checks"] if c["component"] == "VRAM")
        assert vram_check["yours"] == "Unavailable"


# ---------------------------------------------------------------------------
# 5. Analyzer & Assistant Logic Validation
# ---------------------------------------------------------------------------
class TestAnalyzerAndAssistant:
    def test_analyzer_handles_missing_metrics_without_zero_coercion(self):
        hw = _make_hw(50, 50, 4096, 16, 200)
        hw["storage"]["hasSSD"] = True
        empty_metrics = {
            "cpu": {"utilization": {"value": None}, "temperature": {"value": None}, "clockMHz": {"value": None}},
            "gpu": {"utilization": {"value": None}, "temperature": {"value": None}, "vramPercent": {"value": None}},
            "memory": {"percent": None, "availableBytes": None},
            "storage": {"volumes": [{"device": "C:\\", "totalBytes": 0, "freeBytes": 0, "percent": None}]},
        }
        res = analyze_performance(hw, empty_metrics, [])
        assert 15 <= res["score"] <= 100
        # Must NOT report high memory pressure or low storage when metrics are missing/zero total
        ids = {f["id"] for f in res["findings"]}
        assert "high-ram-usage" not in ids
        assert "low-storage" not in ids

    def test_assistant_word_boundary_regression(self):
        hw = _make_hw(40, 20, 2048, 16, 200)
        metrics = {
            "cpu": {"utilization": {"value": 25.0}, "temperature": {"value": None}, "clockMHz": {"value": 2400}},
            "gpu": {"utilization": {"value": 5.0}, "temperature": {"value": None}, "vramUsedMB": {"value": None}, "vramTotalMB": 2048},
            "memory": {"totalBytes": 16 * 1024 ** 3, "usedBytes": 6 * 1024 ** 3, "availableBytes": 10 * 1024 ** 3, "percent": 37.5},
            "storage": {"freeBytes": 200 * 1024 ** 3},
        }
        analysis = {"score": 80, "healthLabel": "Good"}
        # "lollipop" must NOT trigger League of Legends ("lol")!
        r_lollipop = ask_assistant("I have a lollipop and DDR6 memory", hw, metrics, [], analysis)
        assert r_lollipop.get("referencedGameId") is None
        # Real alias "GTA V" must match gta-v
        r_gta = ask_assistant("Can my PC run GTA V?", hw, metrics, [], analysis)
        assert r_gta.get("referencedGameId") == "gta-v"


# ---------------------------------------------------------------------------
# 6. End-to-End JSON-Lines IPC Protocol & Error Validation
# ---------------------------------------------------------------------------
class TestIpcProtocol:
    def test_ipc_roundtrip_and_invalid_inputs(self):
        proc = subprocess.Popen(
            [sys.executable, "-u", os.path.join(BACKEND_DIR, "main.py")],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
        )
        try:
            ready = json.loads(proc.stdout.readline())
            assert ready["event"] == "ready"

            def rpc(req_id, action, params=None):
                proc.stdin.write(json.dumps({"id": req_id, "action": action, "params": params or {}}) + "\n")
                proc.stdin.flush()
                return json.loads(proc.stdout.readline())

            assert rpc(1, "ping")["ok"] is True
            assert rpc(2, "nonexistent_action")["ok"] is False
            assert rpc(3, "terminate_process", {"pid": "abc", "confirmed": True})["ok"] is False
            assert rpc(4, "terminate_process", {"pid": True, "confirmed": True})["ok"] is False
            assert rpc(5, "terminate_process", {"pid": 4, "confirmed": True})["data"]["ok"] is False
            assert rpc(6, "get_processes", {"limit": 99999, "sortBy": "invalid"})["ok"] is True
            assert rpc(7, "shutdown")["ok"] is True
            proc.wait(timeout=5)
        finally:
            if proc.poll() is None:
                proc.kill()
