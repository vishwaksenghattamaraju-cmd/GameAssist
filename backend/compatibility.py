"""Game compatibility checker backed by the expandable JSON game database."""

from __future__ import annotations

import json
import os
import sys
from typing import Any, Dict, List, Optional


def _db_path() -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, "database", "games.json")


def load_games() -> List[Dict[str, Any]]:
    try:
        with open(_db_path(), "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return list(data.get("games", []))
    except Exception:
        return []


def _compare_component(
    component: str,
    yours_label: str,
    yours_val: float,
    min_label: str,
    min_val: float,
    rec_label: str,
    rec_val: float,
    unit: str = "",
) -> Dict[str, Any]:
    if yours_val >= rec_val:
        status = "recommended"
        explanation = f"Your {component} ({yours_label}) meets or exceeds the recommended spec ({rec_label})."
    elif yours_val >= min_val:
        status = "minimum"
        gap = rec_val - yours_val
        explanation = (
            f"Your {component} ({yours_label}) meets the minimum ({min_label}) but falls short of the recommended "
            f"spec ({rec_label}). Expect reduced settings or lower frame rates"
            + (f" (~{gap:.0f}{unit} below recommended)." if unit else ".")
        )
    else:
        status = "insufficient"
        explanation = (
            f"Your {component} ({yours_label}) is below the minimum requirement ({min_label}). "
            "This component is likely to cause poor performance, stuttering, or launch issues."
        )
    return {
        "component": component,
        "status": status,
        "yours": yours_label,
        "yoursValue": yours_val,
        "minimum": min_label,
        "minimumValue": min_val,
        "recommended": rec_label,
        "recommendedValue": rec_val,
        "explanation": explanation,
    }


def evaluate_game(game: Dict[str, Any], hardware: Dict[str, Any]) -> Dict[str, Any]:
    cpu = hardware.get("cpu") or {}
    gpu = hardware.get("primaryGpu") or {}
    memory = hardware.get("memory") or {}
    storage = hardware.get("storage") or {}

    cpu_score = float((cpu.get("tier") or {}).get("score") or 20)
    gpu_score = float((gpu.get("tier") or {}).get("score") or 12)
    raw_vram = gpu.get("vramMB")
    vram_mb: Optional[float] = float(raw_vram) if raw_vram is not None and float(raw_vram) > 0 else None
    is_integrated = bool(gpu.get("isIntegrated"))

    # Use installedBytes (when available) or small hardware-reserved tolerance so
    # a 16 GB PC reporting 15.8 GB usable isn't falsely flagged below a 16 GB spec.
    installed_bytes = float(memory.get("installedBytes") or 0)
    usable_ram_gb = float(memory.get("totalGB") or 0)
    ram_gb = max(usable_ram_gb, round(installed_bytes / (1024 ** 3), 2)) if installed_bytes > 0 else usable_ram_gb
    ram_min_ok_factor = 0.94  # Accounts for BIOS/iGPU hardware-reserved memory

    # Best available free space on any single drive (binary GiB matches Windows Explorer "GB")
    volumes = storage.get("volumes") or []
    best_drive = max(volumes, key=lambda v: (v.get("freeBytes") or 0), default=None)
    raw_free = best_drive.get("freeBytes") if best_drive else storage.get("freeBytes")
    free_gb = round(float(raw_free or 0) / (1024 ** 3), 1)
    best_drive_name = best_drive.get("device", "Disk") if best_drive else "Disk"

    mn = game["minimum"]
    rc = game["recommended"]

    # VRAM check handles unknown VRAM honestly and notes shared system RAM for integrated GPUs
    if vram_mb is None:
        vram_check = {
            "component": "VRAM",
            "status": "minimum",
            "yours": "Unavailable",
            "yoursValue": 0,
            "minimum": f"{mn['vramMB']} MB",
            "minimumValue": float(mn["vramMB"]),
            "recommended": f"{rc['vramMB']} MB",
            "recommendedValue": float(rc["vramMB"]),
            "explanation": (
                "VRAM capacity could not be read from the driver. Verify dedicated video memory manually before purchasing."
            ),
        }
    else:
        vram_check = _compare_component(
            "VRAM",
            f"{int(vram_mb)} MB" + (" (shared)" if is_integrated else ""),
            vram_mb,
            f"{mn['vramMB']} MB",
            float(mn["vramMB"]),
            f"{rc['vramMB']} MB",
            float(rc["vramMB"]),
            unit=" MB",
        )
        if is_integrated:
            vram_check["explanation"] += (
                " Note: Integrated GPUs borrow system RAM dynamically, which is slower than dedicated VRAM."
            )

    # RAM check with hardware-reserved tolerance
    if ram_gb >= float(rc["ramGB"]) * ram_min_ok_factor:
        ram_status = "recommended"
        ram_exp = f"Your RAM ({usable_ram_gb:.1f} GB usable / {ram_gb:.1f} GB installed) meets or exceeds the recommended spec ({rc['ramGB']} GB)."
    elif ram_gb >= float(mn["ramGB"]) * ram_min_ok_factor:
        ram_status = "minimum"
        ram_exp = f"Your RAM ({usable_ram_gb:.1f} GB usable) meets the minimum ({mn['ramGB']} GB) but is below recommended ({rc['ramGB']} GB)."
    else:
        ram_status = "insufficient"
        ram_exp = f"Your RAM ({usable_ram_gb:.1f} GB usable) is below the minimum requirement ({mn['ramGB']} GB)."

    checks = [
        _compare_component(
            "CPU",
            f"{cpu.get('name', 'Unknown')} (Tier {int(cpu_score)}/100)",
            cpu_score,
            mn["cpu"],
            float(mn["cpuScore"]),
            rc["cpu"],
            float(rc["cpuScore"]),
        ),
        _compare_component(
            "GPU",
            f"{gpu.get('name', 'Unknown')} (Tier {int(gpu_score)}/100)",
            gpu_score,
            mn["gpu"],
            float(mn["gpuScore"]),
            rc["gpu"],
            float(rc["gpuScore"]),
        ),
        vram_check,
        {
            "component": "RAM",
            "status": ram_status,
            "yours": f"{usable_ram_gb:.1f} GB usable" + (f" ({ram_gb:.0f} GB installed)" if ram_gb - usable_ram_gb >= 0.3 else ""),
            "yoursValue": ram_gb,
            "minimum": f"{mn['ramGB']} GB",
            "minimumValue": float(mn["ramGB"]),
            "recommended": f"{rc['ramGB']} GB",
            "recommendedValue": float(rc["ramGB"]),
            "explanation": ram_exp,
        },
        _compare_component(
            "Storage",
            f"{free_gb:.1f} GiB free on {best_drive_name}",
            free_gb,
            f"{mn['storageGB']} GB free",
            float(mn["storageGB"]),
            f"{rc['storageGB']} GB free",
            float(rc["storageGB"]),
            unit=" GB",
        ),
    ]

    statuses = {c["component"]: c["status"] for c in checks}
    core_statuses = [statuses["CPU"], statuses["GPU"], statuses["RAM"]]
    insufficient_comps = [c["component"] for c in checks if c["status"] == "insufficient"]
    minimum_comps = [c["component"] for c in checks if c["status"] == "minimum"]

    if all(c["status"] == "recommended" for c in checks):
        verdict = "Meets Recommended Requirements"
        verdict_code = "recommended"
        summary = (
            f"Your PC meets or exceeds the recommended specs for {game['title']}. "
            "Actual FPS will still depend on your target resolution, graphics preset, and background load."
        )
    elif "insufficient" in core_statuses:
        verdict = "Insufficient Hardware"
        verdict_code = "insufficient"
        summary = (
            f"Your PC falls below the minimum requirement for {', '.join(insufficient_comps)}. "
            "Expect major performance issues, low frame rates, or inability to run comfortably."
        )
    elif insufficient_comps:
        # e.g., only Storage or VRAM (shared iGPU) is below min
        verdict = "Potential Performance Issues"
        verdict_code = "issues"
        summary = (
            f"Core CPU/GPU/RAM meet the minimum baseline, but {', '.join(insufficient_comps)} is below "
            f"minimum for {game['title']}. Address that limitation before expecting smooth gameplay."
        )
    elif any(s == "minimum" for s in core_statuses) and (
        gpu_score <= float(mn["gpuScore"]) + 5 or cpu_score <= float(mn["cpuScore"]) + 5
    ):
        verdict = "Potential Performance Issues"
        verdict_code = "issues"
        summary = (
            f"Your PC barely clears the minimum requirements for {game['title']} "
            f"({', '.join(minimum_comps)} below recommended). Lower resolution and graphics settings are advised."
        )
    else:
        verdict = "Meets Minimum Requirements"
        verdict_code = "minimum"
        summary = (
            f"Your PC meets the minimum specs for {game['title']} and should be playable. "
            f"Upgrading or lowering settings can help compensate for {', '.join(minimum_comps) or 'headroom'}."
        )

    return {
        "game": game,
        "verdict": verdict,
        "verdictCode": verdict_code,
        "summary": summary,
        "checks": checks,
        "disclaimer": (
            "Hardware tier comparisons are estimates based on component family, core count, VRAM, and published specs. "
            "Real-world FPS varies by resolution, graphics preset, driver version, and game patches."
        ),
    }


def check_all_games(hardware: Dict[str, Any], query: str = "") -> List[Dict[str, Any]]:
    games = load_games()
    q = (query or "").strip().lower()
    if q:
        games = [
            g for g in games
            if q in g["title"].lower() or q in g.get("genre", "").lower() or q in g.get("developer", "").lower()
        ]
    return [evaluate_game(g, hardware) for g in games]


def check_single_game(game_id_or_name: str, hardware: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    games = load_games()
    key = (game_id_or_name or "").strip().lower()
    for g in games:
        if g["id"].lower() == key or g["title"].lower() == key:
            return evaluate_game(g, hardware)
    for g in games:
        if key and (key in g["title"].lower() or key in g["id"].lower()):
            return evaluate_game(g, hardware)
    return None
