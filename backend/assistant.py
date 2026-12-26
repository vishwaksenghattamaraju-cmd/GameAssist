"""Built-in Smart Gaming Assistant using live system data and local rules.

Works completely offline with zero external API keys. Optionally supports an
OpenAI-compatible HTTPS API when the user enables it and provides credentials.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import random
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from email.utils import parsedate_to_datetime
from typing import Any, Dict, List, Optional

logger = logging.getLogger("gameassist.assistant")

try:
    from .compatibility import check_all_games, check_single_game, load_games
except ImportError:
    from compatibility import check_all_games, check_single_game, load_games

DEFAULT_GEMINI_MODEL = "gemini-helium"
DEFAULT_GEMINI_CONNECT_TIMEOUT_SECONDS = 10.0
DEFAULT_GEMINI_TIMEOUT_SECONDS = 35.0
DEFAULT_GEMINI_WRITE_TIMEOUT_SECONDS = 15.0
DEFAULT_GEMINI_POOL_TIMEOUT_SECONDS = 10.0
DEFAULT_GEMINI_TOTAL_BUDGET_SECONDS = 50.0
DEFAULT_GEMINI_RETRY_DELAY_SECONDS = 1.0
DEFAULT_GEMINI_MAX_RETRY_BACKOFF_SECONDS = 8.0
DEFAULT_GEMINI_MAX_OUTPUT_TOKENS = 900
DEFAULT_GEMINI_THINKING_LEVEL = "low"
DEFAULT_GEMINI_QUOTA_COOLDOWN_SECONDS = 300.0
DEFAULT_GEMINI_RATE_LIMIT_COOLDOWN_SECONDS = 20.0
VALID_THINKING_LEVELS = {"minimal", "low", "medium", "high"}
TRANSIENT_GEMINI_ERRORS = {
    "timeout",
    "connect_timeout",
    "read_timeout",
    "write_timeout",
    "pool_timeout",
    "network_error",
    "provider_server_error",
}
RETRYABLE_RATE_LIMIT_ERRORS = {
    "rate_limited",
    "rate_limited_rpm",
    "rate_limited_tpm",
}
QUOTA_EXHAUSTED_ERRORS = {
    "daily_quota_exceeded",
    "quota_exceeded",
}
SAFE_QUOTA_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,120}$")

_GEMINI_CLIENT_LOCK = threading.Lock()
_GEMINI_CLIENT_CACHE: Dict[tuple, Any] = {}

_GEMINI_STATE_LOCK = threading.Lock()
# Maps (key_digest, model) -> (expires_monotonic, category, safe_message, quota_scope)
_GEMINI_COOLDOWN: Dict[tuple, tuple[float, str, str, str]] = {}
# Maps (key_digest, model, request_digest) -> {"event": Event, "result": dict|None, "error": str|None}
_GEMINI_INFLIGHT: Dict[tuple, Dict[str, Any]] = {}


def _reset_gemini_state() -> None:
    """Clear in-memory cooldowns and in-flight entries (primarily for tests)."""
    with _GEMINI_STATE_LOCK:
        _GEMINI_COOLDOWN.clear()
        _GEMINI_INFLIGHT.clear()


def _get_gemini_quota_cooldown() -> float:
    try:
        val = float(os.getenv("GEMINI_QUOTA_COOLDOWN_SECONDS", str(DEFAULT_GEMINI_QUOTA_COOLDOWN_SECONDS)))
        return max(30.0, min(3600.0, val))
    except Exception:
        return DEFAULT_GEMINI_QUOTA_COOLDOWN_SECONDS


def _get_gemini_connect_timeout() -> float:
    try:
        val = float(os.getenv("GEMINI_CONNECT_TIMEOUT_SECONDS", str(DEFAULT_GEMINI_CONNECT_TIMEOUT_SECONDS)))
        return max(3.0, min(30.0, val))
    except Exception:
        return DEFAULT_GEMINI_CONNECT_TIMEOUT_SECONDS


def _get_gemini_timeout() -> float:
    try:
        val = float(os.getenv("GEMINI_TIMEOUT_SECONDS", str(DEFAULT_GEMINI_TIMEOUT_SECONDS)))
        return max(10.0, min(90.0, val))
    except Exception:
        return DEFAULT_GEMINI_TIMEOUT_SECONDS


def _get_gemini_write_timeout() -> float:
    try:
        val = float(os.getenv("GEMINI_WRITE_TIMEOUT_SECONDS", str(DEFAULT_GEMINI_WRITE_TIMEOUT_SECONDS)))
        return max(5.0, min(60.0, val))
    except Exception:
        return DEFAULT_GEMINI_WRITE_TIMEOUT_SECONDS


def _get_gemini_pool_timeout() -> float:
    try:
        val = float(os.getenv("GEMINI_POOL_TIMEOUT_SECONDS", str(DEFAULT_GEMINI_POOL_TIMEOUT_SECONDS)))
        return max(3.0, min(30.0, val))
    except Exception:
        return DEFAULT_GEMINI_POOL_TIMEOUT_SECONDS


def _get_gemini_total_budget(primary_timeout: float) -> float:
    try:
        val = float(os.getenv("GEMINI_TOTAL_BUDGET_SECONDS", str(DEFAULT_GEMINI_TOTAL_BUDGET_SECONDS)))
        return max(primary_timeout, min(90.0, val))
    except Exception:
        return max(primary_timeout, DEFAULT_GEMINI_TOTAL_BUDGET_SECONDS)


def _get_gemini_max_output_tokens() -> int:
    try:
        val = int(os.getenv("GEMINI_MAX_OUTPUT_TOKENS", str(DEFAULT_GEMINI_MAX_OUTPUT_TOKENS)))
        return max(200, min(2500, val))
    except Exception:
        return DEFAULT_GEMINI_MAX_OUTPUT_TOKENS


def _get_gemini_thinking_level() -> Optional[str]:
    raw = os.getenv("GEMINI_THINKING_LEVEL", DEFAULT_GEMINI_THINKING_LEVEL).strip().lower()
    if raw in ("none", "default", ""):
        return None
    return raw if raw in VALID_THINKING_LEVELS else DEFAULT_GEMINI_THINKING_LEVEL


def _get_gemini_max_retries() -> int:
    try:
        val = int(os.getenv("GEMINI_MAX_RETRIES", "1"))
        return max(0, min(2, val))
    except Exception:
        return 1


def _get_gemini_retry_delay() -> float:
    try:
        val = float(os.getenv("GEMINI_RETRY_DELAY_SECONDS", str(DEFAULT_GEMINI_RETRY_DELAY_SECONDS)))
        return max(0.2, min(5.0, val))
    except Exception:
        return DEFAULT_GEMINI_RETRY_DELAY_SECONDS


def _get_max_concurrent_gemini() -> int:
    try:
        val = int(os.getenv("GEMINI_MAX_CONCURRENT", "4"))
        return max(1, min(20, val))
    except Exception:
        return 4


_GEMINI_SEMAPHORE = threading.BoundedSemaphore(_get_max_concurrent_gemini())


def _fmt_gb(b: Optional[float]) -> str:
    if b is None:
        return "Unavailable"
    return f"{b / (1024 ** 3):.1f} GB"


def _build_system_summary(hw: Dict[str, Any], metrics: Dict[str, Any]) -> str:
    cpu = hw.get("cpu") or {}
    gpu = hw.get("primaryGpu") or {}
    mem = metrics.get("memory") or {}
    hw_mem = hw.get("memory") or {}
    stor_hw = hw.get("storage") or {}
    disks = stor_hw.get("physicalDisks") or []
    storage_type = disks[0].get("mediaType") if disks else None
    source = hw.get("source") or "auto-detected"
    is_web_user_spec = source == "user-provided"
    is_browser_hints = source == "browser-detected"

    cpu_util = (metrics.get("cpu", {}).get("utilization") or {}).get("value")
    gpu_util = ((metrics.get("gpu") or {}).get("utilization") or {}).get("value")
    cpu_temp = (metrics.get("cpu", {}).get("temperature") or {}).get("value")
    gpu_temp = ((metrics.get("gpu") or {}).get("temperature") or {}).get("value")
    vram_used = ((metrics.get("gpu") or {}).get("vramUsedMB") or {}).get("value")
    vram_total = ((metrics.get("gpu") or {}).get("vramTotalMB")) or gpu.get("vramMB")
    has_live_tel = any(v is not None for v in (cpu_util, gpu_util, cpu_temp, gpu_temp, mem.get("usedBytes")))

    if is_browser_hints:
        source_label = "Partial browser-detected hardware hints (Web Mode — exact CPU model, VRAM, storage & live telemetry unavailable)"
    elif is_web_user_spec:
        source_label = (
            "User-provided PC specifications + client telemetry"
            if has_live_tel
            else "User-provided PC specifications (Web Mode — live telemetry is NOT available)"
        )
    elif source == "missing":
        source_label = "No hardware specifications provided yet"
    else:
        source_label = "Auto-detected Windows hardware + live telemetry (Desktop Mode)"

    vram_str = (
        f"{int(vram_used)}/{int(vram_total)} MB used"
        if vram_used is not None and vram_total
        else (f"{int(vram_total)} MB" if vram_total else "Unknown")
    )

    total_ram_bytes = mem.get("totalBytes") if mem.get("totalBytes") is not None else hw_mem.get("totalBytes")
    ram_line = (
        f"RAM: {_fmt_gb(mem.get('usedBytes'))} used / {_fmt_gb(total_ram_bytes)} total "
        f"({mem.get('percent')}%, {_fmt_gb(mem.get('availableBytes'))} available)"
        if mem.get("usedBytes") is not None and mem.get("percent") is not None
        else f"RAM: {_fmt_gb(total_ram_bytes)} {'approx cap (browser hint)' if is_browser_hints else 'total (live usage unavailable in web mode)'}"
    )
    free_bytes = (metrics.get("storage") or {}).get("freeBytes")
    if free_bytes is None:
        free_bytes = stor_hw.get("freeBytes")
    storage_line = f"Storage free: {_fmt_gb(free_bytes)}" + (f" ({storage_type})" if storage_type else "")

    return (
        f"Source: {source_label}\n"
        f"CPU: {cpu.get('name', 'Unknown')} ({cpu.get('cores') or '?'}C/{cpu.get('threads') or '?'}T, "
        f"tier {cpu.get('tier', {}).get('score', '?')}/100, load {f'{cpu_util}%' if cpu_util is not None else 'Unavailable'}, "
        f"temp {f'{cpu_temp}°C' if cpu_temp is not None else 'Unavailable'})\n"
        f"GPU: {gpu.get('name', 'Unknown')} ({gpu.get('type', '?')}, VRAM {vram_str}, "
        f"tier {gpu.get('tier', {}).get('score', '?')}/100, load {f'{gpu_util}%' if gpu_util is not None else 'Unavailable'}, "
        f"temp {f'{gpu_temp}°C' if gpu_temp is not None else 'Unavailable'})\n"
        f"{ram_line}\n"
        f"{storage_line}\n"
        f"OS: {(hw.get('os') or {}).get('name', 'Windows')}"
    )


def _local_answer(
    question: str,
    hw: Dict[str, Any],
    metrics: Dict[str, Any],
    processes: List[Dict[str, Any]],
    analysis: Dict[str, Any],
) -> Dict[str, Any]:
    q = (question or "").strip()
    low = q.lower()

    cpu = hw.get("cpu") or {}
    gpu = hw.get("primaryGpu") or {}
    mem = metrics.get("memory") or {}
    cpu_util = (metrics.get("cpu", {}).get("utilization") or {}).get("value")
    cpu_temp = (metrics.get("cpu", {}).get("temperature") or {}).get("value")
    cpu_clk = (metrics.get("cpu", {}).get("clockMHz") or {}).get("value")
    gpu_snap = metrics.get("gpu") or {}
    gpu_util = (gpu_snap.get("utilization") or {}).get("value")
    gpu_temp = (gpu_snap.get("temperature") or {}).get("value")
    vram_used = (gpu_snap.get("vramUsedMB") or {}).get("value")
    vram_total = gpu_snap.get("vramTotalMB") or gpu.get("vramMB")

    # 1. Check if the user asks about a specific game ("Can my PC run X?")
    games = load_games()
    matched_game = None
    # Common aliases
    aliases = {
        "gta 5": "gta-v",
        "gta v": "gta-v",
        "gtav": "gta-v",
        "grand theft auto": "gta-v",
        "csgo": "cs2",
        "cs 2": "cs2",
        "counter strike": "cs2",
        "lol": "league-of-legends",
        "witcher": "the-witcher-3",
        "red dead": "rdr2",
        "rdr 2": "rdr2",
        "bg3": "baldurs-gate-3",
        "warzone": "cod-warzone",
        "call of duty": "cod-warzone",
        "minecraft": "minecraft-java",
        "r6": "rainbow-six-siege",
        "siege": "rainbow-six-siege",
        "forza": "forza-horizon-5",
        "hogwarts": "hogwarts-legacy",
        "cyberpunk": "cyberpunk-2077",
        "genshin": "genshin-impact",
        "ow2": "overwatch-2",
        "overwatch": "overwatch-2",
        "apex": "apex-legends",
        "helldivers": "helldivers-2",
    }
    for alias, gid in aliases.items():
        if re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", low):
            matched_game = check_single_game(gid, hw)
            break
    if not matched_game:
        for g in games:
            title_low = g["title"].lower()
            id_low = g["id"].replace("-", " ")
            if re.search(rf"(?<![a-z0-9]){re.escape(title_low)}(?![a-z0-9])", low) or re.search(
                rf"(?<![a-z0-9]){re.escape(id_low)}(?![a-z0-9])", low
            ):
                matched_game = check_single_game(g["id"], hw)
                break

    if matched_game:
        if hw.get("source") == "missing":
            g = matched_game["game"]
            return {
                "mode": "local",
                "reply": (
                    f"To check if your PC can run **{g['title']}**, enter your **CPU, GPU, RAM, and available storage** "
                    "in the **Hardware Specs** panel (on **Dashboard** or **Game Compatibility**), or use the **GameAssist Windows Desktop app (.exe)**."
                ),
                "referencedGameId": g["id"],
            }
        g = matched_game["game"]
        lines = [
            f"**{g['title']} — {matched_game['verdict']}**",
            "",
            matched_game["summary"],
            "",
            "**Hardware Breakdown:**",
        ]
        for c in matched_game["checks"]:
            icon = "✅" if c["status"] == "recommended" else ("⚠️" if c["status"] == "minimum" else "❌")
            lines.append(f"- {icon} **{c['component']}**: {c['yours']} (Min: {c['minimum']} | Rec: {c['recommended']})")
        if g.get("notes"):
            lines.extend(["", f"**Tip:** {g['notes']}"])
        return {"mode": "local", "reply": "\n".join(lines), "referencedGameId": g["id"]}

    # 2. Which games are suitable for my PC?
    if any(k in low for k in ("which games", "what games", "suitable", "recommend game", "games can i run", "best games")):
        results = check_all_games(hw)
        rec = [r["game"]["title"] for r in results if r["verdictCode"] == "recommended"]
        mn = [r["game"]["title"] for r in results if r["verdictCode"] == "minimum"]
        lines = [
            f"Based on your **{cpu.get('name', 'CPU')}**, **{gpu.get('name', 'GPU')}**, and **{_fmt_gb(mem.get('totalBytes'))} RAM**:",
            "",
        ]
        if rec:
            lines.append(f"**Meets Recommended ({len(rec)}):** " + ", ".join(rec[:10]) + (f" (+{len(rec)-10} more)" if len(rec) > 10 else ""))
        if mn:
            lines.append(f"**Meets Minimum ({len(mn)}):** " + ", ".join(mn[:8]) + (f" (+{len(mn)-8} more)" if len(mn) > 8 else ""))
        if not rec and not mn:
            lines.append("Your current GPU/CPU falls below most modern AAA minimums. Lightweight indie and 2D games will run best.")
        lines.extend(["", "Open **Game Compatibility** in the sidebar to inspect every requirement side by side."])
        return {"mode": "local", "reply": "\n".join(lines)}

    # 3. GPU performance question
    if "gpu" in low and any(k in low for k in ("normal", "performing", "good", "hot", "usage", "temp", "vram")):
        lines = [
            f"**GPU Status: {gpu.get('name', 'Unknown')} ({gpu.get('type', 'GPU')})**",
            f"- **Utilization:** {f'{gpu_util:.1f}%' if gpu_util is not None else 'Unavailable'}",
            f"- **VRAM:** {f'{int(vram_used)} / {int(vram_total)} MB' if vram_used is not None and vram_total else (f'{int(vram_total)} MB reported' if vram_total else 'Unavailable')}",
            f"- **Temperature:** {f'{gpu_temp:.0f}°C' if gpu_temp is not None else 'Unavailable (not exposed by this adapter via standard Windows APIs)'}",
            "",
        ]
        if gpu_util is not None:
            if gpu_util < 25:
                lines.append("At idle or desktop load, low GPU utilization is completely normal.")
            elif gpu_util >= 90:
                lines.append("GPU utilization is very high right now. Inside a game that's expected when GPU-limited; outside a game, check background video, browser hardware acceleration, or recording apps.")
            else:
                lines.append("Your GPU is currently handling moderate load normally.")
        if gpu.get("isIntegrated"):
            lines.append("Note: This is an integrated GPU sharing system RAM, so demanding 3D games will require lowered resolution/settings.")
        return {"mode": "local", "reply": "\n".join(lines)}

    # 4. Why is my CPU usage high?
    if "cpu" in low and any(k in low for k in ("high", "usage", "100", "hot", "slow", "why")):
        top_procs = sorted(processes, key=lambda p: p.get("cpuPercent", 0), reverse=True)[:5]
        lines = [
            f"**Current CPU Status:** {cpu.get('name', 'CPU')} at **{f'{cpu_util:.1f}%' if cpu_util is not None else 'Unavailable'}**"
            + (f" ({int(cpu_clk)} MHz)" if cpu_clk else "")
            + (f", temp {cpu_temp:.0f}°C" if cpu_temp is not None else ", temp Unavailable"),
            "",
            "**Top CPU consumers right now:**",
        ]
        for p in top_procs:
            tag = " *(System)*" if p.get("isCritical") else ""
            lines.append(f"- `{p['name']}` (PID {p['pid']}): **{p['cpuPercent']}% CPU**, {int(p['memoryMB'])} MB RAM{tag}")
        lines.extend([
            "",
            "You can inspect or safely close non-system apps from **Process Monitor** (manual confirmation required).",
        ])
        return {"mode": "local", "reply": "\n".join(lines)}

    # 5. RAM availability
    if "ram" in low or "memory" in low:
        top_mem = sorted(processes, key=lambda p: p.get("memoryBytes", 0), reverse=True)[:4]
        lines = [
            f"**Memory Status:** **{_fmt_gb(mem.get('availableBytes'))} available** out of {_fmt_gb(mem.get('totalBytes'))} total ({mem.get('percent', '?')}% used).",
            "",
            "**Largest RAM consumers right now:**",
        ]
        for p in top_mem:
            lines.append(f"- `{p['name']}`: **{int(p['memoryMB'])} MB** ({p['memoryPercent']}%)")
        mem_pct = mem.get("percent")
        if mem_pct is not None and mem_pct >= 80:
            lines.append("\nMemory pressure is elevated—closing unused browser tabs or heavy background apps will free space quickly.")
        elif mem_pct is not None:
            lines.append("\nYou currently have healthy free memory headroom.")
        return {"mode": "local", "reply": "\n".join(lines)}

    # 6. Bottleneck / what is limiting my gaming performance?
    if any(k in low for k in ("limit", "bottleneck", "holding back", "upgrade", "weakest", "slow")):
        cpu_score = (cpu.get("tier") or {}).get("score", 0)
        gpu_score = (gpu.get("tier") or {}).get("score", 0)
        ram_gb = float((hw.get("memory") or {}).get("totalGB") or 0)
        lines = [
            f"**Gaming Balance Overview (Health Score: {analysis.get('score', '?')}/100):**",
            f"- **CPU Estimate:** {cpu.get('name', 'Unknown')} — Tier **{cpu_score}/100** ({cpu.get('tier', {}).get('label', '?')})",
            f"- **GPU Estimate:** {gpu.get('name', 'Unknown')} — Tier **{gpu_score}/100** ({gpu.get('tier', {}).get('label', '?')})",
            f"- **RAM:** **{ram_gb:.1f} GB** total ({_fmt_gb(mem.get('availableBytes'))} currently free)",
            "",
        ]
        if gpu_score + 12 < cpu_score:
            lines.append(
                f"On paper, your **GPU ({gpu.get('name')})** has less gaming headroom than your CPU in typical 3D titles. "
                "However, exact bottlenecks depend on the game, resolution, and settings—esports games at low settings lean more on the CPU."
            )
        elif cpu_score + 12 < gpu_score:
            lines.append(
                f"On paper, your **CPU ({cpu.get('name')})** may become a limiting factor before your GPU in CPU-heavy games "
                "or at high frame rates (1080p Low). Exact bottlenecks always depend on the workload."
            )
        else:
            lines.append("Your CPU and GPU tiers are reasonably balanced. Real-world bottlenecks will vary per game and resolution.")
        if ram_gb < 12:
            lines.append("- **RAM note:** Upgrading to 16 GB helps prevent stuttering in modern open-world titles.")
        if gpu.get("isIntegrated"):
            lines.append("- **Integrated graphics note:** Adding or upgrading to a dedicated GPU yields the largest 3D gaming boost.")
        return {"mode": "local", "reply": "\n".join(lines)}

    # 7. Settings to lower for better FPS
    if any(k in low for k in ("fps", "settings", "lower", "boost", "optimize", "stutter", "lag")):
        recs = [
            "1. **Resolution / Upscaling:** Use FSR, DLSS, or XeSS (Quality/Balanced), or step down from 1440p/1080p to 1080p/720p.",
            "2. **Shadows & Volumetric Fog:** Usually the biggest GPU performance cost for minimal visual loss when reduced to Medium/Low.",
            "3. **Ray Tracing & Ambient Occlusion:** Turn off RT and drop AO/Reflections to Low for immediate FPS gains.",
            "4. **Texture Quality:** Lower only if VRAM or shared GPU memory is getting full.",
            "5. **Anti-Aliasing & Post-Processing:** Disable motion blur/film grain and pick a lightweight AA mode (FXAA/TAA).",
            "6. **Background Apps:** Close browsers, overlays, and updaters via **Process Monitor** before playing.",
        ]
        if gpu.get("isIntegrated"):
            recs.insert(0, f"*Tip for {gpu.get('name')}:* Start at **720p Low preset** and scale resolution up gradually.")
        return {
            "mode": "local",
            "reply": "**Safe Settings to Lower for Better FPS:**\n\n" + "\n".join(recs)
            + "\n\n*(No automatic overclocking, voltage, or registry tweaks are applied.)*",
        }

    # Default overview response with real specs
    return {
        "mode": "local",
        "reply": (
            "Here is your live system snapshot:\n\n"
            f"```\n{_build_system_summary(hw, metrics)}\n```\n\n"
            "**Try asking me:**\n"
            "- *Can my PC run GTA V?*\n"
            "- *Is my GPU performing normally?*\n"
            "- *Why is my CPU usage so high?*\n"
            "- *How much RAM is available?*\n"
            "- *What hardware is limiting my gaming performance?*\n"
            "- *What settings should I lower for better FPS?*\n"
            "- *Which games are suitable for my PC?*"
        ),
    }


def _build_system_prompt(hw: Dict[str, Any], metrics: Dict[str, Any], analysis: Dict[str, Any]) -> str:
    source = hw.get("source") or "auto-detected"
    if source == "user-provided":
        note = (
            "These specifications were manually entered by the user in Web Mode; live CPU/GPU usage, "
            "clocks, temperatures, FPS, and running processes are unavailable unless explicitly listed below — state that clearly if asked."
        )
    elif source == "browser-detected":
        note = (
            "Only partial browser-detected hints are available (exact CPU model, VRAM, storage, and live telemetry are unavailable). "
            "State these limits clearly and suggest entering full PC specs for exact compatibility checks."
        )
    elif source == "missing":
        note = (
            "No hardware specifications or live telemetry were provided. "
            "Do not guess the user's PC specs; ask them to enter their specs in GameAssist or use the Windows desktop app."
        )
    else:
        note = "These specifications and telemetry were detected directly from the user's Windows PC."
    return (
        "You are GameAssist, a concise, accurate Windows PC gaming assistant. "
        f"{note} Never fabricate FPS, usage, specs, or temperature readings. "
        "Only recommend safe, reversible optimizations (no overclocking, voltage, or registry edits). "
        "Keep answers concise and scannable; for multi-game recommendations, use one short bullet per game (title, playability estimate, and key setting tip).\n\n"
        f"SYSTEM SNAPSHOT:\n{_build_system_summary(hw, metrics)}\n"
        f"Health Score: {analysis.get('score')}/100 ({analysis.get('healthLabel')})"
    )


def _build_gemini_http_options(
    genai_mod: Any,
    connect_s: float,
    read_s: float,
    write_s: float,
    pool_s: float,
) -> Any:
    """Build explicit google-genai HttpOptions with hidden SDK retries disabled.

    google-genai 3.12+ defaults to RetryConfig(max_retries=4, retry_connection_errors=True),
    which can silently execute up to 5 HTTP attempts inside one call and mask real
    429/503/connect errors as a generic timeout. Setting attempts=1 disables hidden
    retries so our outer controlled retry loop handles transient failures explicitly.

    Passing httpx.Timeout via client_args (and leaving per-call timeout=None on the
    primary attempt) preserves separate connect/read/write/pool timeouts instead of
    letting _coerce_timeout_ms flatten all phases to max(connect, read, write, pool).
    """
    types_mod = getattr(genai_mod, "types", None)
    if types_mod is None or not hasattr(types_mod, "HttpOptions"):
        return None

    client_args: Dict[str, Any] = {}
    try:
        import httpx

        client_args["timeout"] = httpx.Timeout(
            connect=connect_s,
            read=read_s,
            write=write_s,
            pool=pool_s,
        )
    except ImportError:
        pass

    kwargs: Dict[str, Any] = {}
    if client_args:
        kwargs["client_args"] = client_args
    if hasattr(types_mod, "HttpRetryOptions"):
        kwargs["retry_options"] = types_mod.HttpRetryOptions(attempts=1)

    return types_mod.HttpOptions(**kwargs)


def _get_gemini_client(
    genai_mod: Any,
    api_key: str,
    connect_s: float,
    read_s: float,
    write_s: float,
    pool_s: float,
) -> Any:
    """Return a cached, thread-safe google-genai Client reusing its HTTP/TLS pool."""
    # Digest is used solely as an in-memory cache key and is never logged.
    key_digest = hashlib.sha256(api_key.encode("utf-8")).digest()
    client_cls = genai_mod.Client
    cache_key = (id(client_cls), key_digest, connect_s, read_s, write_s, pool_s)
    with _GEMINI_CLIENT_LOCK:
        cached = _GEMINI_CLIENT_CACHE.get(cache_key)
        if cached is not None:
            return cached
        http_options = _build_gemini_http_options(genai_mod, connect_s, read_s, write_s, pool_s)
        if http_options is not None:
            client = client_cls(api_key=api_key, http_options=http_options)
        else:
            client = client_cls(api_key=api_key)
        # Keep the cache bounded if keys or timeouts rotate
        if len(_GEMINI_CLIENT_CACHE) >= 4:
            _GEMINI_CLIENT_CACHE.clear()
        _GEMINI_CLIENT_CACHE[cache_key] = client
        return client


def _extract_http_status(exc: BaseException) -> Optional[int]:
    """Extract an HTTP status code across google-genai, GAOS, and httpx exceptions."""
    for target in (exc, getattr(exc, "__cause__", None), getattr(exc, "__context__", None)):
        if target is None:
            continue
        for attr in ("status_code", "code"):
            val = getattr(target, attr, None)
            if isinstance(val, int) and 100 <= val <= 599:
                return val
        for resp_attr in ("raw_response", "response"):
            resp = getattr(target, resp_attr, None)
            if resp is not None:
                sc = getattr(resp, "status_code", None)
                if isinstance(sc, int) and 100 <= sc <= 599:
                    return sc
    return None


def _timeout_phase(exc: BaseException) -> Optional[str]:
    """Classify httpx/OS timeout exceptions by phase without losing wrapped causes."""
    for target in (exc, getattr(exc, "__cause__", None), getattr(exc, "__context__", None)):
        if target is None:
            continue
        name = type(target).__name__.lower()
        if name == "connecttimeout":
            return "connect_timeout"
        if name == "readtimeout":
            return "read_timeout"
        if name == "writetimeout":
            return "write_timeout"
        if name == "pooltimeout":
            return "pool_timeout"
        if isinstance(target, TimeoutError):
            return "timeout"
        msg = str(target).lower()
        if "connect timeout" in msg or "connecttimeout" in msg:
            return "connect_timeout"
        if "read timeout" in msg or "readtimeout" in msg:
            return "read_timeout"
        if "pool timeout" in msg or "pooltimeout" in msg:
            return "pool_timeout"
        if "write timeout" in msg or "writetimeout" in msg:
            return "write_timeout"
        if "timeout" in msg or "timed out" in msg:
            return "timeout"
    return None


def _parse_retry_delay_value(raw: Any) -> Optional[float]:
    """Parse HTTP Retry-After or google.rpc.RetryInfo retryDelay (e.g. '12s', '2.5s')."""
    if raw is None:
        return None
    text = str(raw).strip()
    if not text:
        return None
    if text.endswith("s") and len(text) > 1:
        num = text[:-1].strip()
        try:
            val = float(num)
            return val if val >= 0 else None
        except ValueError:
            pass
    try:
        val = float(text)
        return val if val >= 0 else None
    except ValueError:
        pass
    try:
        dt = parsedate_to_datetime(text)
        delta = dt.timestamp() - time.time()
        return max(0.0, delta)
    except Exception:
        return None


def _extract_gemini_error_details(exc: BaseException) -> Dict[str, Any]:
    """Safely extract structured status/quota/retry metadata from Gemini SDK errors.

    Never returns API keys, request prompts, or raw unparsed response bodies.
    """
    info: Dict[str, Any] = {
        "status": _extract_http_status(exc),
        "error_status": None,
        "error_message": "",
        "quota_ids": [],
        "quota_metrics": [],
        "retry_after_s": None,
    }
    messages: List[str] = []

    def _consume_payload(payload: Any) -> None:
        if not isinstance(payload, dict):
            return
        err = payload.get("error") if isinstance(payload.get("error"), dict) else payload
        if not info["error_status"] and isinstance(err.get("status"), str):
            info["error_status"] = err["status"].strip().upper()[:64]
        if isinstance(err.get("message"), str) and err["message"].strip():
            messages.append(err["message"].strip())
        details = err.get("details")
        if isinstance(details, list):
            for item in details:
                if not isinstance(item, dict):
                    continue
                if info["retry_after_s"] is None and item.get("retryDelay") is not None:
                    parsed = _parse_retry_delay_value(item.get("retryDelay"))
                    if parsed is not None:
                        info["retry_after_s"] = parsed
                violations = item.get("violations")
                if isinstance(violations, list):
                    for v in violations:
                        if not isinstance(v, dict):
                            continue
                        qid = v.get("quotaId")
                        if isinstance(qid, str) and SAFE_QUOTA_ID_RE.match(qid.strip()):
                            info["quota_ids"].append(qid.strip())
                        qm = v.get("quotaMetric")
                        if isinstance(qm, str) and SAFE_QUOTA_ID_RE.match(qm.strip()):
                            info["quota_metrics"].append(qm.strip())
                        if isinstance(v.get("description"), str) and v["description"].strip():
                            messages.append(v["description"].strip())

    for target in (exc, getattr(exc, "__cause__", None), getattr(exc, "__context__", None)):
        if target is None:
            continue
        raw_str = str(target).strip()
        if raw_str:
            messages.append(raw_str)
        # Check SDK response JSON / data attributes
        for attr in ("response_json", "data"):
            val = getattr(target, attr, None)
            if isinstance(val, dict):
                _consume_payload(val)
            elif hasattr(val, "model_dump"):
                try:
                    _consume_payload(val.model_dump())
                except Exception:
                    pass
        # Check raw body string if present
        body = getattr(target, "body", None)
        if isinstance(body, str) and body.strip().startswith("{"):
            try:
                _consume_payload(json.loads(body))
            except Exception:
                pass
        # Check HTTP response headers & JSON body
        for resp_attr in ("raw_response", "response"):
            resp = getattr(target, resp_attr, None)
            if resp is None:
                continue
            headers = getattr(resp, "headers", None)
            if headers is not None and info["retry_after_s"] is None:
                for h_name in ("Retry-After", "retry-after"):
                    h_val = headers.get(h_name)
                    if h_val is not None:
                        parsed = _parse_retry_delay_value(h_val)
                        if parsed is not None:
                            info["retry_after_s"] = parsed
                        break
            try:
                resp_text = getattr(resp, "text", None)
                if isinstance(resp_text, str) and resp_text.strip().startswith("{"):
                    _consume_payload(json.loads(resp_text))
            except Exception:
                pass

    info["error_message"] = " | ".join(messages)[:1200]
    info["quota_ids"] = list(dict.fromkeys(info["quota_ids"]))[:5]
    info["quota_metrics"] = list(dict.fromkeys(info["quota_metrics"]))[:5]
    return info


def _classify_gemini_error_detailed(exc: Exception, model: str = DEFAULT_GEMINI_MODEL) -> Dict[str, Any]:
    """Classify Gemini errors with quota scope (daily vs rpm vs tpm) and retry delay."""
    details = _extract_gemini_error_details(exc)
    status: Optional[int] = details["status"]
    err_status: str = (details["error_status"] or "").upper()
    msg_low: str = (details["error_message"] or str(exc)).lower()
    quota_blob = " ".join(details["quota_ids"] + details["quota_metrics"]).lower()
    combined = f"{quota_blob} {msg_low}"
    retry_after_s: Optional[float] = details["retry_after_s"]
    primary_quota_id: Optional[str] = details["quota_ids"][0] if details["quota_ids"] else None

    def _result(cat: str, safe_msg: str, quota_scope: str = "none", override_status: Optional[int] = None) -> Dict[str, Any]:
        return {
            "status": status if status is not None else override_status,
            "category": cat,
            "message": safe_msg,
            "quota_scope": quota_scope,
            "quota_id": primary_quota_id,
            "retry_after_s": retry_after_s,
        }

    if status == 401 or "api_key_invalid" in combined or "invalid api key" in combined or "unauthenticated" in combined:
        return _result("invalid_api_key", "invalid or unauthorized GEMINI_API_KEY", override_status=401)
    if status == 403 or "permission_denied" in combined or "forbidden" in combined:
        return _result("permission_denied", "Gemini API permission denied for this key or model", override_status=403)
    if status == 404 or "not_found" in combined or ("model" in combined and "not found" in combined):
        return _result("model_not_found", f"selected Gemini model '{model}' was not found", override_status=404)

    is_rate_or_quota = (
        status == 429
        or err_status == "RESOURCE_EXHAUSTED"
        or "resource_exhausted" in combined
        or "quota" in combined
        or "rate limit" in combined
        or "rate_limit" in combined
    )
    if is_rate_or_quota:
        is_daily = any(
            tok in combined
            for tok in ("perday", "per_day", "per day", "requestsperday", "tokensperday", "rpd", "tpd", "daily quota", "daily limit")
        )
        is_zero_or_billing = any(
            tok in combined
            for tok in ("limit: 0", "limit:0", "insufficient_quota", "billing", "exceeded your current quota")
        )
        is_tpm = any(
            tok in combined
            for tok in ("tokensperminute", "tokens_per_minute", "tokens per minute", "tpm")
        )
        is_rpm = any(
            tok in combined
            for tok in ("requestsperminute", "requests_per_minute", "requests per minute", "rpm")
        )
        wait_label = f"~{int(max(1, round(retry_after_s)))}s" if retry_after_s is not None else "a minute"

        if is_daily:
            return _result(
                "daily_quota_exceeded",
                f"daily Gemini API quota reached for {model} (resets at midnight Pacific time; check Google AI Studio quota)",
                quota_scope="daily",
                override_status=429,
            )
        if is_zero_or_billing or ("quota" in combined and not is_rpm and not is_tpm):
            return _result(
                "quota_exceeded",
                "Gemini API quota exhausted (check your Google AI Studio plan, billing, or quota limits)",
                quota_scope="quota",
                override_status=429,
            )
        if is_tpm:
            return _result(
                "rate_limited_tpm",
                f"Gemini tokens-per-minute (TPM) limit reached — wait {wait_label} or ask a shorter question",
                quota_scope="tpm",
                override_status=429,
            )
        if is_rpm:
            return _result(
                "rate_limited_rpm",
                f"Gemini requests-per-minute (RPM) limit reached — wait {wait_label} and try again",
                quota_scope="rpm",
                override_status=429,
            )
        return _result(
            "rate_limited",
            f"Gemini API rate limit reached (too many requests) — wait {wait_label} and try again",
            quota_scope="rpm" if retry_after_s is not None and retry_after_s <= 120 else "unknown",
            override_status=429,
        )

    if status == 400 or "invalid_argument" in combined:
        return _result("invalid_request", "Gemini API rejected the request parameters", override_status=400)

    t_phase = _timeout_phase(exc)
    if t_phase == "connect_timeout":
        return _result("connect_timeout", "Gemini API connection timed out")
    if t_phase == "read_timeout":
        return _result("read_timeout", "Gemini API response timed out")
    if t_phase == "write_timeout":
        return _result("write_timeout", "Gemini API request upload timed out")
    if t_phase == "pool_timeout":
        return _result("pool_timeout", "Gemini API connection pool timed out")
    if t_phase == "timeout":
        return _result("timeout", "Gemini API request timed out")

    if status and status >= 500:
        return _result("provider_server_error", f"Gemini API server error (HTTP {status})")
    if "connection" in combined or "network" in combined or "dns" in combined:
        return _result("network_error", "network error connecting to Gemini API")
    return _result("provider_error", type(exc).__name__)


def _classify_gemini_error(exc: Exception) -> tuple[Optional[int], str, str]:
    """Return (http_status, error_category, safe_message). Never includes API keys."""
    info = _classify_gemini_error_detailed(exc)
    return info["status"], info["category"], info["message"]


def _compute_backoff_seconds(attempt: int, base_delay_s: float, retry_after_s: Optional[float] = None) -> float:
    """Exponential backoff with small jitter, honoring Retry-After when larger."""
    exp = min(DEFAULT_GEMINI_MAX_RETRY_BACKOFF_SECONDS, base_delay_s * (2 ** max(0, attempt - 1)))
    jitter = random.uniform(0.0, min(0.5, exp * 0.25))
    computed = exp + jitter
    if retry_after_s is not None and retry_after_s > computed:
        return retry_after_s
    return computed


def _get_active_cooldown(cooldown_key: tuple) -> Optional[tuple[str, str, str, int]]:
    """Return (category, safe_message, quota_scope, remaining_seconds) if in cooldown."""
    now = time.monotonic()
    with _GEMINI_STATE_LOCK:
        entry = _GEMINI_COOLDOWN.get(cooldown_key)
        if not entry:
            return None
        expires_at, cat, msg, scope = entry
        if now >= expires_at:
            _GEMINI_COOLDOWN.pop(cooldown_key, None)
            return None
        return cat, msg, scope, max(1, int(round(expires_at - now)))


def _set_cooldown(cooldown_key: tuple, seconds: float, category: str, message: str, scope: str) -> None:
    if seconds <= 0:
        return
    with _GEMINI_STATE_LOCK:
        if len(_GEMINI_COOLDOWN) >= 32:
            _GEMINI_COOLDOWN.clear()
        _GEMINI_COOLDOWN[cooldown_key] = (time.monotonic() + seconds, category, message, scope)


def _gemini_ai_answer(
    question: str,
    hw: Dict[str, Any],
    metrics: Dict[str, Any],
    analysis: Dict[str, Any],
    ai_config: Dict[str, Any],
) -> Dict[str, Any]:
    """Call Google Gemini strictly with GEMINI_API_KEY via the official google-genai SDK."""
    api_key = (ai_config.get("apiKey") or "").strip()
    model = (ai_config.get("model") or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
    if not api_key:
        logger.warning(
            "AI call skipped | provider=gemini gemini_key_configured=false model=%s error_category=missing_api_key",
            model,
        )
        raise ValueError("GEMINI_API_KEY is not configured.")

    try:
        from google import genai
    except ImportError as exc:
        logger.error(
            "AI SDK missing | provider=gemini gemini_key_configured=true model=%s error_category=sdk_missing",
            model,
        )
        raise RuntimeError("google-genai SDK is not installed on the server.") from exc

    sys_prompt = _build_system_prompt(hw, metrics, analysis)
    connect_timeout_s = _get_gemini_connect_timeout()
    timeout_s = _get_gemini_timeout()
    write_timeout_s = _get_gemini_write_timeout()
    pool_timeout_s = _get_gemini_pool_timeout()
    total_budget_s = _get_gemini_total_budget(timeout_s)
    max_retries = _get_gemini_max_retries()
    retry_delay_s = _get_gemini_retry_delay()
    max_output_tokens = _get_gemini_max_output_tokens()
    thinking_level = _get_gemini_thinking_level()
    total_attempts = 1 + max_retries
    deadline = time.monotonic() + total_budget_s

    # Hashes stay strictly in memory for cooldown/deduplication keys and are never logged.
    key_digest = hashlib.sha256(api_key.encode("utf-8")).digest()
    cooldown_key = (key_digest, model)
    req_digest = hashlib.sha256(f"{sys_prompt}\0{question}".encode("utf-8")).digest()
    inflight_key = (key_digest, model, req_digest)

    # 1. Fast-fail if quota or rate-limit cooldown is active (0 HTTP requests sent)
    active_cd = _get_active_cooldown(cooldown_key)
    if active_cd is not None:
        cd_cat, cd_msg, cd_scope, cd_rem = active_cd
        logger.info(
            "AI call skipped | provider=gemini gemini_key_configured=true model=%s status=cooldown error_category=%s quota_scope=%s cooldown_remaining_s=%d gemini_duration_ms=0",
            model,
            cd_cat,
            cd_scope,
            cd_rem,
        )
        raise RuntimeError(f"{cd_cat}: {cd_msg} (retry cooldown ~{cd_rem}s remaining)")

    # 2. Deduplicate identical concurrent Gemini requests so we never waste quota
    is_owner = False
    with _GEMINI_STATE_LOCK:
        existing = _GEMINI_INFLIGHT.get(inflight_key)
        if existing is None:
            existing = {"event": threading.Event(), "result": None, "error": None}
            _GEMINI_INFLIGHT[inflight_key] = existing
            is_owner = True

    if not is_owner:
        wait_cap = min(15.0, total_budget_s)
        finished = existing["event"].wait(timeout=wait_cap)
        if finished and existing["result"] is not None:
            logger.info(
                "AI call deduplicated | provider=gemini gemini_key_configured=true model=%s status=200 error_category=none",
                model,
            )
            return dict(existing["result"])
        if finished and existing["error"] is not None:
            raise RuntimeError(existing["error"])
        raise RuntimeError("rate_limited: duplicate request already in progress; please wait a moment")

    generation_config: Dict[str, Any] = {"max_output_tokens": max_output_tokens}
    if thinking_level:
        generation_config["thinking_level"] = thinking_level

    if not _GEMINI_SEMAPHORE.acquire(blocking=False):
        err_str = "concurrency_limit: too many simultaneous Gemini requests"
        logger.warning(
            "AI call skipped | provider=gemini gemini_key_configured=true model=%s status=busy error_category=concurrency_limit gemini_duration_ms=0",
            model,
        )
        with _GEMINI_STATE_LOCK:
            existing["error"] = err_str
            existing["event"].set()
            _GEMINI_INFLIGHT.pop(inflight_key, None)
        raise RuntimeError(err_str)

    overall_start = time.monotonic()
    shared_result: Optional[Dict[str, Any]] = None
    shared_error: Optional[str] = None
    try:
        client = _get_gemini_client(genai, api_key, connect_timeout_s, timeout_s, write_timeout_s, pool_timeout_s)
        last_error: Optional[Dict[str, Any]] = None

        for attempt in range(1, total_attempts + 1):
            remaining = deadline - time.monotonic()
            if remaining < 5.0:
                logger.warning(
                    "AI retry skipped | provider=gemini model=%s attempt=%d/%d error_category=budget_exhausted remaining_ms=%d",
                    model,
                    attempt,
                    total_attempts,
                    int(max(0.0, remaining) * 1000),
                )
                break

            attempt_start = time.monotonic()
            # Keep per-call timeout=None on attempt 1 so google-genai preserves the
            # client-level httpx.Timeout(connect, read, write, pool) per phase instead
            # of flattening all phases via _coerce_timeout_ms. Cap retry attempts if
            # the remaining total budget is smaller than the configured read timeout.
            call_kwargs: Dict[str, Any] = {
                "model": model,
                "system_instruction": sys_prompt,
                "input": question,
                "generation_config": generation_config,
                "store": False,
                "automatic_continuation": False,
            }
            if attempt > 1 or remaining < timeout_s:
                call_kwargs["timeout"] = min(remaining, timeout_s) if attempt == 1 else min(remaining, 20.0)

            try:
                interaction = client.interactions.create(**call_kwargs)
            except Exception as exc:
                attempt_ms = int((time.monotonic() - attempt_start) * 1000)
                total_ms = int((time.monotonic() - overall_start) * 1000)
                err_info = _classify_gemini_error_detailed(exc, model=model)
                last_error = err_info
                category = err_info["category"]
                http_status = err_info["status"]
                safe_msg = err_info["message"]
                quota_scope = err_info["quota_scope"]
                quota_id = err_info["quota_id"] or "none"
                retry_after_s = err_info["retry_after_s"]

                rem_after = deadline - time.monotonic()
                cooldown_applied_s = 0.0
                backoff_s = 0.0
                will_retry = False

                if attempt < total_attempts and category in TRANSIENT_GEMINI_ERRORS:
                    backoff_s = _compute_backoff_seconds(attempt, retry_delay_s)
                    if rem_after >= (backoff_s + 10.0):
                        will_retry = True
                elif category in RETRYABLE_RATE_LIMIT_ERRORS:
                    # Only retry short per-minute rate limits that safely fit inside our budget
                    if attempt < total_attempts and retry_after_s is not None and retry_after_s <= 12.0:
                        backoff_s = _compute_backoff_seconds(attempt, retry_delay_s, retry_after_s=retry_after_s)
                        if rem_after >= (backoff_s + 10.0):
                            will_retry = True
                    if not will_retry:
                        cooldown_applied_s = (
                            max(5.0, min(120.0, retry_after_s))
                            if retry_after_s is not None
                            else DEFAULT_GEMINI_RATE_LIMIT_COOLDOWN_SECONDS
                        )
                        _set_cooldown(cooldown_key, cooldown_applied_s, category, safe_msg, quota_scope)
                elif category in QUOTA_EXHAUSTED_ERRORS:
                    # Never retry exhausted daily/billing quota; engage circuit-breaker cooldown
                    default_cd = _get_gemini_quota_cooldown()
                    cooldown_applied_s = max(default_cd, min(900.0, retry_after_s)) if retry_after_s is not None else default_cd
                    _set_cooldown(cooldown_key, cooldown_applied_s, category, safe_msg, quota_scope)

                logger.warning(
                    "AI call failed | provider=gemini gemini_key_configured=true model=%s attempt=%d/%d status=%s exc_type=%s error_category=%s quota_scope=%s quota_id=%s retry_after_s=%s backoff_ms=%d cooldown_s=%d will_retry=%s connect_timeout_s=%.1f read_timeout_s=%.1f attempt_ms=%d gemini_duration_ms=%d",
                    model,
                    attempt,
                    total_attempts,
                    http_status if http_status is not None else "none",
                    type(exc).__name__,
                    category,
                    quota_scope,
                    quota_id,
                    f"{retry_after_s:.1f}" if retry_after_s is not None else "none",
                    int(backoff_s * 1000),
                    int(round(cooldown_applied_s)),
                    str(will_retry).lower(),
                    connect_timeout_s,
                    timeout_s,
                    attempt_ms,
                    total_ms,
                )

                if will_retry:
                    time.sleep(backoff_s)
                    continue
                shared_error = f"{category}: {safe_msg}"
                raise RuntimeError(shared_error) from exc

            attempt_ms = int((time.monotonic() - attempt_start) * 1000)
            total_ms = int((time.monotonic() - overall_start) * 1000)
            reply = (getattr(interaction, "output_text", None) or "").strip()
            if not reply:
                shared_error = "empty_response: Gemini returned no text output"
                logger.warning(
                    "AI call empty | provider=gemini gemini_key_configured=true model=%s attempt=%d/%d status=200 error_category=empty_response attempt_ms=%d gemini_duration_ms=%d",
                    model,
                    attempt,
                    total_attempts,
                    attempt_ms,
                    total_ms,
                )
                raise RuntimeError(shared_error)

            logger.info(
                "AI call ok | provider=gemini gemini_key_configured=true model=%s attempt=%d/%d status=200 error_category=none thinking=%s max_tokens=%d connect_timeout_s=%.1f read_timeout_s=%.1f attempt_ms=%d gemini_duration_ms=%d",
                model,
                attempt,
                total_attempts,
                thinking_level or "default",
                max_output_tokens,
                connect_timeout_s,
                timeout_s,
                attempt_ms,
                total_ms,
            )
            shared_result = {
                "mode": "external",
                "provider": "gemini",
                "model": model,
                "reply": reply,
                "geminiDurationMs": total_ms,
            }
            return dict(shared_result)

        if last_error:
            shared_error = f"{last_error['category']}: {last_error['message']}"
            raise RuntimeError(shared_error)
        shared_error = "timeout: Gemini request exceeded total time budget"
        raise RuntimeError(shared_error)
    finally:
        _GEMINI_SEMAPHORE.release()
        with _GEMINI_STATE_LOCK:
            existing["result"] = shared_result
            existing["error"] = shared_error
            existing["event"].set()
            _GEMINI_INFLIGHT.pop(inflight_key, None)


def _normalize_chat_completions_url(endpoint: str) -> str:
    """Ensure OpenAI-compatible base URLs end with '/chat/completions' without duplicates."""
    raw = (endpoint or "").strip()
    if not raw:
        return "https://api.openai.com/v1/chat/completions"
    parsed = urllib.parse.urlsplit(raw)
    path = parsed.path.rstrip("/")
    if not path.endswith("/chat/completions"):
        path = f"{path}/chat/completions" if path else "/chat/completions"
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, path, parsed.query, parsed.fragment))


def _extract_external_error_obj(parsed: Any) -> Optional[Dict[str, Any]]:
    """Safely extract an error dict from OpenAI-compat dict or Google list error payloads."""
    candidate = parsed
    if isinstance(candidate, list):
        candidate = candidate[0] if candidate else None
    if not isinstance(candidate, dict):
        return None
    err = candidate.get("error")
    if isinstance(err, dict):
        return err
    if "code" in candidate or "status" in candidate or "message" in candidate:
        return candidate
    return None


def _is_external_timeout(exc: BaseException) -> bool:
    """Detect direct or URLError-wrapped socket/read timeouts."""
    if isinstance(exc, TimeoutError):
        return True
    if isinstance(exc, urllib.error.URLError):
        reason = getattr(exc, "reason", None)
        if isinstance(reason, TimeoutError):
            return True
        if reason is not None and "timed out" in str(reason).lower():
            return True
    msg = str(exc).lower()
    return "timed out" in msg or "read operation timed out" in msg


def _external_ai_answer(
    question: str,
    hw: Dict[str, Any],
    metrics: Dict[str, Any],
    analysis: Dict[str, Any],
    ai_config: Dict[str, Any],
) -> Dict[str, Any]:
    api_key = (ai_config.get("apiKey") or "").strip()
    endpoint = _normalize_chat_completions_url(
        ai_config.get("endpoint") or "https://api.openai.com/v1/chat/completions"
    )
    model = (ai_config.get("model") or "gpt-4o-mini").strip()

    if not api_key:
        raise ValueError("External AI API key is not configured.")
    if not endpoint.startswith("https://"):
        raise ValueError("External AI endpoint must use HTTPS.")

    host = (urllib.parse.urlsplit(endpoint).netloc or "").lower()
    provider_label = "gemini-openai" if "generativelanguage.googleapis.com" in host else "openai-compatible"
    sys_prompt = _build_system_prompt(hw, metrics, analysis)

    payload = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": question},
            ],
            "temperature": 0.4,
            "max_tokens": 500,
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    t0 = time.monotonic()
    timeout_s = 15
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            http_status = getattr(resp, "status", 200) or 200
            raw_body = resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        duration_ms = int((time.monotonic() - t0) * 1000)
        logger.warning(
            "External AI failed | provider=%s model=%s status=%d error_category=http_error duration_ms=%d",
            provider_label,
            model,
            exc.code,
            duration_ms,
        )
        raise
    except Exception as exc:
        duration_ms = int((time.monotonic() - t0) * 1000)
        is_to = _is_external_timeout(exc)
        logger.warning(
            "External AI failed | provider=%s model=%s status=%s error_category=%s duration_ms=%d",
            provider_label,
            model,
            "timeout" if is_to else "error",
            "timeout" if is_to else type(exc).__name__,
            duration_ms,
        )
        raise

    duration_ms = int((time.monotonic() - t0) * 1000)
    try:
        data = json.loads(raw_body)
    except (ValueError, TypeError) as exc:
        logger.warning(
            "External AI failed | provider=%s model=%s status=%d error_category=malformed_json duration_ms=%d",
            provider_label,
            model,
            http_status,
            duration_ms,
        )
        raise ValueError("External AI returned a malformed JSON response.") from exc

    if not isinstance(data, dict):
        logger.warning(
            "External AI failed | provider=%s model=%s status=%d error_category=malformed_response duration_ms=%d",
            provider_label,
            model,
            http_status,
            duration_ms,
        )
        raise ValueError("External AI returned an unexpected response structure.")

    choices = data.get("choices")
    if not isinstance(choices, list) or not choices:
        logger.warning(
            "External AI failed | provider=%s model=%s status=%d error_category=missing_choices duration_ms=%d",
            provider_label,
            model,
            http_status,
            duration_ms,
        )
        raise ValueError("External AI response did not include any choices.")

    first = choices[0]
    message = first.get("message") if isinstance(first, dict) else None
    content = message.get("content") if isinstance(message, dict) else None
    reply = content.strip() if isinstance(content, str) else ""
    if not reply:
        logger.warning(
            "External AI failed | provider=%s model=%s status=%d error_category=empty_content duration_ms=%d",
            provider_label,
            model,
            http_status,
            duration_ms,
        )
        raise ValueError("External AI returned an empty response.")

    logger.info(
        "External AI ok | provider=%s model=%s status=%d duration_ms=%d",
        provider_label,
        model,
        http_status,
        duration_ms,
    )
    return {"mode": "external", "provider": "openai", "model": model, "reply": reply}


def _format_external_ai_error(exc: Exception) -> str:
    if isinstance(exc, urllib.error.HTTPError):
        code = exc.code
        detail = ""
        try:
            raw = exc.read().decode("utf-8", errors="ignore")
            parsed = json.loads(raw)
            err_obj = _extract_external_error_obj(parsed)
            if err_obj is not None:
                err_code = str(err_obj.get("code") or err_obj.get("type") or "").lower()
                err_status = str(err_obj.get("status") or "").upper()
                err_msg = str(err_obj.get("message") or "").lower()
                if err_code == "insufficient_quota" or "insufficient_quota" in err_msg:
                    detail = "quota exceeded"
                elif code == 503 or err_status == "UNAVAILABLE" or "high demand" in err_msg:
                    detail = "model is temporarily overloaded — please retry shortly or try a lighter model (e.g., gemini-3.5-flash-lite)"
                elif code == 401:
                    detail = "invalid or unauthorized API key"
                elif code == 403:
                    detail = "access forbidden for this key or model"
                elif code == 429:
                    detail = "rate limit or quota exceeded"
                elif code == 404:
                    detail = "model or endpoint not found"
        except Exception:
            pass
        if not detail:
            detail = {
                401: "invalid or unauthorized API key",
                403: "access forbidden",
                404: "model or endpoint not found",
                429: "rate limit or quota exceeded",
                503: "model is temporarily overloaded — please retry shortly or try a lighter model (e.g., gemini-3.5-flash-lite)",
            }.get(code, exc.reason or "request failed")
        return f"HTTP {code}: {detail}"
    if _is_external_timeout(exc):
        return (
            "request timed out after 15s — retry shortly or switch to a lighter model "
            "(e.g., gemini-3.5-flash-lite)"
        )
    if isinstance(exc, urllib.error.URLError):
        reason = getattr(exc, "reason", None)
        return f"network error connecting to external AI ({type(reason).__name__ if reason else 'URLError'})"
    return str(exc)


def ask_assistant(
    question: str,
    hw: Dict[str, Any],
    metrics: Dict[str, Any],
    processes: List[Dict[str, Any]],
    analysis: Dict[str, Any],
    ai_config: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    if ai_config and ai_config.get("enabled"):
        provider = str(ai_config.get("provider") or "openai").strip().lower()
        if provider == "gemini":
            if ai_config.get("apiKey"):
                try:
                    return _gemini_ai_answer(question, hw, metrics, analysis, ai_config)
                except Exception as exc:
                    local = _local_answer(question, hw, metrics, processes, analysis)
                    local["warning"] = (
                        f"External AI unavailable ({exc}). "
                        "Answered offline using GameAssist's built-in analyzer."
                    )
                    return local
            local = _local_answer(question, hw, metrics, processes, analysis)
            local["warning"] = (
                "Gemini provider is selected, but GEMINI_API_KEY is not configured. "
                "Answered offline using GameAssist's built-in analyzer."
            )
            return local
        if ai_config.get("apiKey"):
            try:
                return _external_ai_answer(question, hw, metrics, analysis, ai_config)
            except Exception as exc:
                local = _local_answer(question, hw, metrics, processes, analysis)
                local["warning"] = (
                    f"External AI unavailable ({_format_external_ai_error(exc)}). "
                    "Answered offline using GameAssist's built-in analyzer."
                )
                return local
    return _local_answer(question, hw, metrics, processes, analysis)
