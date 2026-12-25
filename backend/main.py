"""Persistent JSON-lines stdin/stdout IPC backend for GameAssist Electron app.

No network port is opened. Electron communicates securely over standard pipes.
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
import traceback
from typing import Any, Dict, List

# Ensure backend directory is importable regardless of cwd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from analyzer import analyze_performance
from assistant import ask_assistant
from compatibility import check_all_games, check_single_game, load_games
from hardware_detector import detect_hardware
from performance_monitor import PerformanceMonitor
from process_monitor import ProcessMonitor


def _send(obj: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


class BackendServer:
    def __init__(self) -> None:
        self.hardware: Dict[str, Any] = detect_hardware()
        self.monitor = PerformanceMonitor(self.hardware)
        self.proc_monitor = ProcessMonitor()
        self.last_metrics: Dict[str, Any] = self.monitor.sample()

    def handle(self, action: str, params: Dict[str, Any]) -> Any:
        if action == "ping":
            return {"ok": True, "pid": os.getpid()}

        if action == "get_hardware":
            if params.get("refresh"):
                self.hardware = detect_hardware()
                self.monitor.set_hardware(self.hardware)
            return self.hardware

        if action == "get_metrics":
            self.last_metrics = self.monitor.sample()
            return self.last_metrics

        if action == "get_processes":
            raw_limit = params.get("limit", 120)
            limit = max(1, min(500, int(raw_limit)))
            sort_by = str(params.get("sortBy", "cpu"))
            if sort_by not in ("cpu", "memory", "name"):
                sort_by = "cpu"
            return self.proc_monitor.list_processes(limit=limit, sort_by=sort_by)

        if action == "terminate_process":
            raw_pid = params.get("pid")
            if isinstance(raw_pid, bool) or raw_pid is None or not str(raw_pid).isdigit():
                raise ValueError("A valid positive integer PID is required.")
            pid = int(raw_pid)
            force = bool(params.get("force", False))
            confirmed = bool(params.get("confirmed", False))
            return self.proc_monitor.terminate_process(pid=pid, force=force, confirmed=confirmed)

        if action == "get_games":
            return {"games": load_games()}

        if action == "check_compatibility":
            query = str(params.get("query", ""))
            game_id = params.get("gameId")
            if game_id:
                single = check_single_game(str(game_id), self.hardware)
                return {"result": single}
            return {"results": check_all_games(self.hardware, query=query)}

        if action == "analyze_performance":
            metrics = self.monitor.sample()
            self.last_metrics = metrics
            proc_data = self.proc_monitor.list_processes(limit=60, sort_by="cpu")
            return analyze_performance(self.hardware, metrics, proc_data["processes"])

        if action == "ask_assistant":
            question = str(params.get("question", "")).strip()
            ai_config = params.get("aiConfig")
            # Bound live telemetry collection so slow WMI/PDH/process scans never block AI responses
            tel_box: Dict[str, Any] = {"metrics": self.last_metrics, "procs": []}
            tel_start = time.monotonic()

            def _gather() -> None:
                try:
                    m = self.monitor.sample()
                    tel_box["metrics"] = m
                    self.last_metrics = m
                except Exception:
                    pass
                try:
                    tel_box["procs"] = self.proc_monitor.list_processes(limit=40, sort_by="cpu").get("processes", [])
                except Exception:
                    pass

            t = threading.Thread(target=_gather, daemon=True)
            t.start()
            t.join(timeout=2.5)
            tel_ms = int((time.monotonic() - tel_start) * 1000)
            if t.is_alive():
                sys.stderr.write(f"[GameAssist] Telemetry fallback triggered after {tel_ms}ms; using cached metrics.\n")
                sys.stderr.flush()

            metrics = tel_box["metrics"]
            procs: List[Dict[str, Any]] = tel_box["procs"]
            analysis = analyze_performance(self.hardware, metrics, procs)
            return ask_assistant(
                question=question,
                hw=self.hardware,
                metrics=metrics,
                processes=procs,
                analysis=analysis,
                ai_config=ai_config,
            )

        raise ValueError(f"Unknown backend action: {action}")


def main() -> None:
    server = BackendServer()
    _send({"event": "ready", "version": "1.0.0"})

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            action = str(req.get("action", ""))
            params = req.get("params") or {}
            if action == "shutdown":
                server.monitor.close()
                _send({"id": req_id, "ok": True, "data": {"bye": True}})
                break
            data = server.handle(action, params)
            _send({"id": req_id, "ok": True, "data": data})
        except Exception as exc:
            _send(
                {
                    "id": req_id,
                    "ok": False,
                    "error": str(exc),
                    "trace": traceback.format_exc(limit=3),
                }
            )


if __name__ == "__main__":
    main()
