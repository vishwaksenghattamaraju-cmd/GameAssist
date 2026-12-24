"""Background process monitor and safe user-confirmed process termination."""

from __future__ import annotations

import os
from typing import Any, Dict, List, Set

import psutil

CRITICAL_SYSTEM_PROCESSES: Set[str] = {
    "system",
    "system idle process",
    "registry",
    "memory compression",
    "secure system",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "dwm.exe",
    "explorer.exe",
    "fontdrvhost.exe",
    "audiodg.exe",
    "spoolsv.exe",
    "conhost.exe",
    "sihost.exe",
    "taskhostw.exe",
    "runtimebroker.exe",
    "ctfmon.exe",
    "dllhost.exe",
    "searchindexer.exe",
    "msmpeng.exe",
    "securityhealthservice.exe",
    "sgrmbroker.exe",
    "lsm.exe",
    "wlanext.exe",
    "dashost.exe",
    "wudfhost.exe",
    "tiworker.exe",
    "trustedinstaller.exe",
}

BROWSERS = {"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe", "operagx.exe", "vivaldi.exe"}
COMMUNICATION = {"discord.exe", "slack.exe", "teams.exe", "ms-teams.exe", "telegram.exe", "whatsapp.exe", "zoom.exe", "skype.exe"}
LAUNCHERS = {
    "steam.exe", "steamwebhelper.exe", "epicgameslauncher.exe", "battle.net.exe", "origin.exe",
    "eadesktop.exe", "upc.exe", "gogalaxy.exe", "riotclientservices.exe", "xboxpcapp.exe",
}
MEDIA = {"spotify.exe", "vlc.exe", "obs64.exe", "obs32.exe", "wmplayer.exe", "music.ui.exe", "netflix.exe"}
GAME_HINTS = (
    "gta5", "cyberpunk", "valorant", "cs2", "csgo", "minecraft", "javaw", "fortnite",
    "eldenring", "witcher3", "rdr2", "apex", "overwatch", "dota2", "league", "rocketleague",
    "bg3", "starfield", "hogwarts", "warzone", "cod.exe", "helldivers", "palworld",
)


def classify_process(name: str, exe: str | None) -> str:
    low = (name or "").lower()
    exe_low = (exe or "").lower()
    if low in CRITICAL_SYSTEM_PROCESSES or exe_low.startswith(r"c:\windows\system32") or exe_low.startswith(r"c:\windows\syswow64"):
        return "System"
    if low in BROWSERS:
        return "Browser"
    if low in COMMUNICATION:
        return "Communication"
    if low in LAUNCHERS:
        return "Game Launcher"
    if low in MEDIA:
        return "Media / Streaming"
    if any(h in low for h in GAME_HINTS) or "\\steamapps\\common\\" in exe_low or "\\epic games\\" in exe_low:
        return "Game"
    if any(k in low for k in ("code.exe", "devenv", "terminal", "powershell", "cmd.exe", "python", "node.exe")):
        return "Development / Tool"
    return "Background App"


def is_critical_process(name: str, pid: int, protected_pids: Set[int]) -> tuple[bool, str | None]:
    low = (name or "").lower()
    if pid in (0, 4):
        return True, "Windows kernel/core system process. Cannot be terminated."
    if pid in protected_pids:
        return True, "GameAssist application or backend process."
    if low in CRITICAL_SYSTEM_PROCESSES:
        return True, f"{name} is a core Windows operating system process. Closing it may cause instability, black screen, or a system crash."
    return False, None


class ProcessMonitor:
    def __init__(self) -> None:
        self._proc_cache: Dict[int, psutil.Process] = {}
        self._protected_pids: Set[int] = {os.getpid()}
        try:
            parent = psutil.Process(os.getpid()).parent()
            if parent:
                self._protected_pids.add(parent.pid)
        except Exception:
            pass
        # Prime cpu_percent across existing processes
        for p in psutil.process_iter(["pid"]):
            try:
                p.cpu_percent(interval=None)
                self._proc_cache[p.pid] = p
            except Exception:
                continue

    def list_processes(self, limit: int = 120, sort_by: str = "cpu") -> Dict[str, Any]:
        limit = max(1, min(500, int(limit)))
        ncpu = max(1, psutil.cpu_count(logical=True) or 1)
        items: List[Dict[str, Any]] = []
        seen: Set[int] = set()

        for p in psutil.process_iter(["pid", "name", "memory_info", "memory_percent", "exe", "status"]):
            pid = p.info.get("pid")
            if pid is None:
                continue
            seen.add(pid)
            name = p.info.get("name") or f"PID {pid}"
            if name.lower() == "system idle process":
                continue

            cached = self._proc_cache.get(pid, p)
            self._proc_cache[pid] = cached
            try:
                raw_cpu = cached.cpu_percent(interval=None)
                cpu_pct = round(min(100.0, raw_cpu / ncpu), 1)
            except Exception:
                cpu_pct = 0.0

            mem_info = p.info.get("memory_info")
            rss_bytes = int(mem_info.rss) if mem_info else 0
            mem_pct = round(float(p.info.get("memory_percent") or 0.0), 1)
            exe = p.info.get("exe")
            app_type = classify_process(name, exe)
            critical, crit_reason = is_critical_process(name, pid, self._protected_pids)

            items.append(
                {
                    "pid": pid,
                    "name": name,
                    "cpuPercent": cpu_pct,
                    "memoryBytes": rss_bytes,
                    "memoryMB": round(rss_bytes / (1024 * 1024), 1),
                    "memoryPercent": mem_pct,
                    "type": app_type,
                    "status": p.info.get("status") or "running",
                    "exe": exe,
                    "isCritical": critical,
                    "criticalReason": crit_reason,
                }
            )

        # Clean dead PIDs from cache
        for dead in set(self._proc_cache.keys()) - seen:
            self._proc_cache.pop(dead, None)

        if sort_by == "memory":
            items.sort(key=lambda x: (x["memoryBytes"], x["cpuPercent"]), reverse=True)
        elif sort_by == "name":
            items.sort(key=lambda x: x["name"].lower())
        else:
            items.sort(key=lambda x: (x["cpuPercent"], x["memoryBytes"]), reverse=True)

        return {
            "totalCount": len(items),
            "processes": items[:limit],
        }

    def terminate_process(self, pid: int, force: bool = False, confirmed: bool = False) -> Dict[str, Any]:
        """Safely terminate a process only when explicitly confirmed by the user."""
        if not confirmed:
            return {"ok": False, "error": "Explicit user confirmation is required to close a process."}
        if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
            return {"ok": False, "error": "Invalid process ID."}
        if pid in (0, 4):
            return {"ok": False, "error": "Cannot terminate core Windows kernel processes."}
        if pid in self._protected_pids:
            return {"ok": False, "error": "Cannot terminate GameAssist itself from the process monitor."}

        try:
            proc = psutil.Process(pid)
            name = proc.name()
            if force:
                proc.kill()
            else:
                proc.terminate()
            try:
                proc.wait(timeout=2.5)
            except psutil.TimeoutExpired:
                if not force:
                    return {
                        "ok": False,
                        "error": f"{name} (PID {pid}) did not respond to a normal close request. You can try Force Close if needed.",
                        "canForce": True,
                    }
            return {"ok": True, "message": f"Closed {name} (PID {pid})."}
        except psutil.NoSuchProcess:
            return {"ok": True, "message": f"Process PID {pid} is no longer running."}
        except psutil.AccessDenied:
            return {
                "ok": False,
                "error": f"Access denied when trying to close PID {pid}. Protected system or elevated processes require Administrator privileges.",
            }
        except Exception as exc:
            return {"ok": False, "error": f"Failed to close process PID {pid}: {exc}"}
