"""Portable FastAPI HTTP backend for the hosted GameAssist web application.

Runs cleanly on Linux hosts (Render) without any Windows-only dependencies
(no wmi, no pywin32, no psutil host inspection). Uses user-provided PC
specifications and reuses shared compatibility, analysis, and assistant logic.

Start from repo root:
    uvicorn backend.api:app --host 0.0.0.0 --port $PORT
"""

from __future__ import annotations

import logging
import os
import re
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict, List, Literal, Optional

logging.basicConfig(
    level=os.getenv("GAMEASSIST_LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("gameassist.api")

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend.analyzer import analyze_performance
from backend.assistant import ask_assistant
from backend.compatibility import check_all_games, check_single_game, load_games
from backend.tiers import (
    detect_gpu_vendor,
    estimate_cpu_tier,
    estimate_gpu_tier,
    infer_vram_mb,
    is_integrated_gpu,
)

APP_VERSION = "1.0.0"
MAX_REQUEST_BYTES = 1 * 1024 * 1024  # 1 MB max body size
RATE_LIMIT_PER_MIN = max(10, int(os.getenv("GAMEASSIST_RATE_LIMIT_PER_MIN", "120")))

DEFAULT_ALLOWED_ORIGINS = [
    "https://gamevoid-seven.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]

# Scoped strictly to this project's Vercel preview deployments (never arbitrary origins or wildcards)
DEFAULT_VERCEL_PREVIEW_REGEX = r"^https://gamevoid(?:-[a-z0-9-]+)?\.vercel\.app$"


def _get_allowed_origins() -> List[str]:
    extra = os.getenv("GAMEASSIST_CORS_ORIGINS", "")
    origins = list(DEFAULT_ALLOWED_ORIGINS)
    for item in extra.split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned and cleaned != "*" and cleaned not in origins:
            origins.append(cleaned)
    return origins


def _get_allowed_origin_regex() -> Optional[str]:
    custom = os.getenv("GAMEASSIST_CORS_ORIGIN_REGEX", "").strip()
    if custom:
        # Reject overly permissive wildcard patterns
        if custom in (".*", "^.*$", ".+", "^.+$", "*"):
            return DEFAULT_VERCEL_PREVIEW_REGEX
        try:
            re.compile(custom)
            return custom
        except re.error:
            return DEFAULT_VERCEL_PREVIEW_REGEX
    return DEFAULT_VERCEL_PREVIEW_REGEX


DEFAULT_GEMINI_MODEL = "gemini-helium"


def _get_ai_config() -> Dict[str, Any]:
    """Read server-side AI configuration strictly per provider.

    When GAMEASSIST_AI_PROVIDER=gemini, authentication uses ONLY GEMINI_API_KEY
    (never OPENAI_API_KEY or GAMEASSIST_AI_API_KEY).
    """
    raw_enabled = os.getenv("GAMEASSIST_AI_ENABLED", "false").strip().lower()
    enabled_flag = raw_enabled in ("1", "true", "yes", "on")
    provider = os.getenv("GAMEASSIST_AI_PROVIDER", "openai").strip().lower() or "openai"
    raw_model = os.getenv("GAMEASSIST_AI_MODEL", "").strip()

    gemini_key_present = bool(os.getenv("GEMINI_API_KEY", "").strip())

    if provider == "gemini":
        # Strictly read GEMINI_API_KEY only — never fall back to OpenAI/generic keys
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if raw_model and (raw_model.startswith("gemini-") or raw_model.startswith("gemma-")):
            model = raw_model
        else:
            model = DEFAULT_GEMINI_MODEL
        return {
            "provider": "gemini",
            "enabled": enabled_flag and bool(api_key),
            "endpoint": "",
            "model": model,
            "apiKey": api_key,
            "geminiKeyConfigured": gemini_key_present,
        }

    # OpenAI-compatible provider (explicit non-Gemini path)
    endpoint = os.getenv("GAMEASSIST_AI_ENDPOINT", "https://api.openai.com/v1/chat/completions").strip()
    model = raw_model or "gpt-4o-mini"
    api_key = os.getenv("GAMEASSIST_AI_API_KEY", "").strip()
    return {
        "provider": provider,
        "enabled": enabled_flag and bool(api_key) and endpoint.startswith("https://"),
        "endpoint": endpoint,
        "model": model,
        "apiKey": api_key,
        "geminiKeyConfigured": gemini_key_present,
    }


def _log_ai_startup_status() -> None:
    cfg = _get_ai_config()
    logger.info(
        "AI config loaded | provider=%s gemini_key_configured=%s model=%s ai_enabled=%s",
        cfg["provider"],
        str(cfg["geminiKeyConfigured"]).lower(),
        cfg["model"],
        str(cfg["enabled"]).lower(),
    )


_log_ai_startup_status()


app = FastAPI(
    title="GameAssist API",
    description=(
        "Cloud-hosted HTTP API for the GameAssist web application. "
        "Evaluates game compatibility, safe optimization recommendations, and AI assistance "
        "using user-provided PC specifications (never probes the server host)."
    ),
    version=APP_VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
)

_ALLOWED_ORIGINS = _get_allowed_origins()
_ALLOWED_ORIGIN_REGEX = _get_allowed_origin_regex()
_COMPILED_ORIGIN_REGEX = re.compile(_ALLOWED_ORIGIN_REGEX) if _ALLOWED_ORIGIN_REGEX else None


def _cors_headers_if_allowed(request: Request) -> Dict[str, str]:
    origin = (request.headers.get("origin") or "").strip()
    if not origin:
        return {}
    if origin in _ALLOWED_ORIGINS or (_COMPILED_ORIGIN_REGEX and _COMPILED_ORIGIN_REGEX.match(origin)):
        return {
            "Access-Control-Allow-Origin": origin,
            "Vary": "Origin",
        }
    return {}


# Simple in-memory sliding-window rate limiter per client IP
_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)


@app.middleware("http")
async def security_middleware(request: Request, call_next):
    # Skip size/rate checks for CORS preflight & health probe
    if request.method != "OPTIONS" and request.url.path != "/api/health":
        # Content-Length guard
        cl = request.headers.get("content-length")
        if cl and cl.isdigit() and int(cl) > MAX_REQUEST_BYTES:
            return JSONResponse(
                status_code=413,
                content={"error": "Request payload is too large (max 1 MB)."},
                headers=_cors_headers_if_allowed(request),
            )

        # Rate limit guard
        client_ip = (request.client.host if request.client else "unknown") or "unknown"
        now = time.monotonic()
        bucket = _rate_buckets[client_ip]
        while bucket and now - bucket[0] > 60.0:
            bucket.popleft()
        if len(bucket) >= RATE_LIMIT_PER_MIN:
            return JSONResponse(
                status_code=429,
                content={"error": "Too many requests. Please wait a moment and try again."},
                headers=_cors_headers_if_allowed(request),
            )
        bucket.append(now)

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


# Register CORSMiddleware AFTER security_middleware so it wraps outermost (LIFO)
# and ensures CORS headers are attached even on middleware-generated 413/429 responses.
app.add_middleware(
    CORSMiddleware,
    allow_origins=_ALLOWED_ORIGINS,
    allow_origin_regex=_ALLOWED_ORIGIN_REGEX,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
    max_age=600,
)


@app.exception_handler(Exception)
async def safe_exception_handler(request: Request, _exc: Exception):
    # Never expose internal tracebacks in HTTP responses, while keeping CORS headers intact
    return JSONResponse(
        status_code=500,
        content={"error": "An unexpected server error occurred. Please try again."},
        headers=_cors_headers_if_allowed(request),
    )


# ---------------------------------------------------------------------------
# Request Models (Pydantic)
# ---------------------------------------------------------------------------
class UserHardwareSpec(BaseModel):
    cpu: str = Field(..., min_length=2, max_length=160, description="CPU model name, e.g. Intel Core i5-12400F")
    gpu: str = Field(..., min_length=2, max_length=160, description="GPU model name, e.g. NVIDIA GeForce RTX 3060")
    vramMB: Optional[int] = Field(default=None, ge=128, le=131072, description="Optional VRAM in MB")
    ramGB: float = Field(..., gt=0.5, le=2048, description="System RAM capacity in GB")
    storageGB: float = Field(..., ge=0, le=100000, description="Available free storage in GB")
    storageType: Literal["NVMe SSD", "SSD", "HDD", "Unknown"] = Field(default="SSD")
    os: str = Field(default="Windows 11 64-bit", min_length=2, max_length=80)
    cpuCores: Optional[int] = Field(default=None, ge=1, le=256)
    cpuThreads: Optional[int] = Field(default=None, ge=1, le=512)


class CompatibilityCheckRequest(BaseModel):
    hardware: UserHardwareSpec
    gameId: Optional[str] = Field(default=None, max_length=80)
    query: str = Field(default="", max_length=120)


class BrowserHints(BaseModel):
    logicalThreads: Optional[int] = Field(default=None, ge=1, le=512)
    approxRamGB: Optional[float] = Field(default=None, gt=0, le=2048)
    platform: Optional[str] = Field(default=None, max_length=80)
    gpuRendererHint: Optional[str] = Field(default=None, max_length=160)


class LiveTelemetryInput(BaseModel):
    cpuUtilPercent: Optional[float] = Field(default=None, ge=0, le=100)
    gpuUtilPercent: Optional[float] = Field(default=None, ge=0, le=100)
    ramUsedGB: Optional[float] = Field(default=None, ge=0, le=2048)
    ramTotalGB: Optional[float] = Field(default=None, gt=0, le=2048)
    ramPercent: Optional[float] = Field(default=None, ge=0, le=100)
    vramUsedMB: Optional[float] = Field(default=None, ge=0, le=131072)
    vramTotalMB: Optional[float] = Field(default=None, gt=0, le=131072)
    cpuTempC: Optional[float] = Field(default=None, ge=-20, le=150)
    gpuTempC: Optional[float] = Field(default=None, ge=-20, le=150)
    cpuClockMHz: Optional[float] = Field(default=None, gt=0, le=15000)
    gpuClockMHz: Optional[float] = Field(default=None, gt=0, le=15000)


class AssistantChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    hardware: Optional[UserHardwareSpec] = None
    browserHints: Optional[BrowserHints] = None
    telemetry: Optional[LiveTelemetryInput] = None


# ---------------------------------------------------------------------------
# Helpers — strictly derived from user-provided specs (never server host!)
# ---------------------------------------------------------------------------
def _build_hardware_from_spec(spec: UserHardwareSpec) -> Dict[str, Any]:
    cpu_tier = estimate_cpu_tier(spec.cpu, spec.cpuCores, spec.cpuThreads, None)
    vendor = detect_gpu_vendor(spec.gpu)
    integrated = is_integrated_gpu(spec.gpu, vendor)
    vram_mb = spec.vramMB if spec.vramMB is not None else infer_vram_mb(spec.gpu, integrated)
    gpu_tier = estimate_gpu_tier(spec.gpu, vram_mb, vendor, integrated)

    ram_bytes = int(spec.ramGB * (1024 ** 3))
    free_bytes = int(spec.storageGB * (1024 ** 3))
    has_ssd = spec.storageType in ("NVMe SSD", "SSD")

    gpu_obj = {
        "id": "user-gpu-0",
        "index": 0,
        "nvidiaIndex": None,
        "name": spec.gpu.strip(),
        "vendor": vendor,
        "type": "Integrated" if integrated else "Dedicated",
        "isIntegrated": integrated,
        "vramMB": vram_mb,
        "vramSource": "User-provided" if spec.vramMB is not None else ("Inferred from model name" if vram_mb else None),
        "tier": gpu_tier,
    }

    return {
        "source": "user-provided",
        "hostname": "Web Profile (User Input)",
        "cpu": {
            "name": spec.cpu.strip(),
            "vendor": "Unknown",
            "cores": spec.cpuCores,
            "threads": spec.cpuThreads,
            "tier": cpu_tier,
        },
        "gpus": [gpu_obj],
        "primaryGpu": gpu_obj,
        "hasMultiGpu": False,
        "memory": {
            "totalBytes": ram_bytes,
            "installedBytes": ram_bytes,
            "totalGB": round(spec.ramGB, 2),
        },
        "storage": {
            "totalBytes": free_bytes,
            "freeBytes": free_bytes,
            "usedBytes": 0,
            "hasSSD": has_ssd,
            "volumes": [{"device": "User Storage", "freeBytes": free_bytes, "totalBytes": free_bytes}],
            "physicalDisks": [{"model": spec.storageType, "mediaType": spec.storageType, "sizeBytes": free_bytes}],
        },
        "os": {"name": spec.os.strip(), "version": "", "build": "", "architecture": "64-bit"},
    }


def _empty_web_metrics(hardware: Dict[str, Any]) -> Dict[str, Any]:
    """Honest placeholder metrics structure containing None — zero fake readings."""
    free_bytes = (hardware.get("storage") or {}).get("freeBytes", 0)
    total_ram = (hardware.get("memory") or {}).get("totalBytes")
    return {
        "cpu": {
            "utilization": {"value": None, "available": False, "reason": "Live CPU monitoring requires the Windows desktop app."},
            "clockMHz": {"value": None, "available": False, "reason": "Live CPU clock requires the Windows desktop app."},
            "temperature": {"value": None, "available": False, "reason": "Live CPU temperature requires the Windows desktop app."},
        },
        "gpu": {
            "utilization": {"value": None, "available": False, "reason": "Live GPU monitoring requires the Windows desktop app."},
            "temperature": {"value": None, "available": False, "reason": "Live GPU temperature requires the Windows desktop app."},
            "vramUsedMB": {"value": None, "available": False, "reason": "Live VRAM usage requires the Windows desktop app."},
            "vramPercent": {"value": None, "available": False, "reason": "Live VRAM usage requires the Windows desktop app."},
            "vramTotalMB": (hardware.get("primaryGpu") or {}).get("vramMB"),
        },
        "memory": {
            "totalBytes": total_ram,
            "usedBytes": None,
            "availableBytes": None,
            "percent": None,
        },
        "storage": {
            "freeBytes": free_bytes,
            "volumes": [],
        },
    }


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health():
    ai_cfg = _get_ai_config()
    return {
        "status": "ok",
        "service": "GameAssist Web API",
        "version": APP_VERSION,
        "mode": "web",
        "gamesCount": len(load_games()),
        "aiProvider": ai_cfg["provider"],
        "aiModel": ai_cfg["model"],
        "geminiKeyConfigured": ai_cfg["geminiKeyConfigured"],
        "aiConfigured": ai_cfg["enabled"],
        "liveHardwareMonitoring": False,
    }


@app.get("/api/games")
def list_games(query: str = Query(default="", max_length=120)):
    games = load_games()
    q = query.strip().lower()
    if q:
        games = [
            g for g in games
            if q in g["title"].lower()
            or q in g.get("genre", "").lower()
            or q in g.get("developer", "").lower()
        ]
    return {"count": len(games), "games": games}


@app.get("/api/games/{game_id}")
def get_game(game_id: str):
    games = load_games()
    found = next((g for g in games if g["id"].lower() == game_id.strip().lower()), None)
    if not found:
        raise HTTPException(status_code=404, detail=f"Game '{game_id}' was not found.")
    return {"game": found}


@app.get("/api/system/requirements")
def system_requirements_schema():
    return {
        "source": "user-provided",
        "fields": [
            {"name": "cpu", "label": "CPU Model", "type": "string", "required": True, "example": "Intel Core i5-12400F"},
            {"name": "gpu", "label": "GPU Model", "type": "string", "typeHint": "Dedicated or Integrated", "required": True, "example": "NVIDIA GeForce RTX 3060"},
            {"name": "vramMB", "label": "VRAM (MB)", "type": "number", "required": False, "example": 12288},
            {"name": "ramGB", "label": "System RAM (GB)", "type": "number", "required": True, "example": 16},
            {"name": "storageGB", "label": "Available Storage (GB)", "type": "number", "required": True, "example": 150},
            {"name": "storageType", "label": "Storage Type", "type": "select", "options": ["NVMe SSD", "SSD", "HDD", "Unknown"]},
            {"name": "os", "label": "Operating System", "type": "select", "options": ["Windows 11 64-bit", "Windows 10 64-bit", "Linux 64-bit", "macOS"]},
        ],
        "browserHintsSupported": ["navigator.hardwareConcurrency (logical threads)", "navigator.deviceMemory (coarse RAM hint on Chromium)"],
        "desktopOnlyFeatures": [
            "Automatic Windows CPU, GPU, RAM, DIMM, and disk detection",
            "Live CPU/GPU utilization, clocks, VRAM, and temperatures",
            "Running background process monitor and safe task closing",
            "Local game library executable launching with native icon extraction",
        ],
        "note": "Web mode never probes the cloud server's hardware. Enter your own PC specs for accurate compatibility checks.",
    }


@app.post("/api/compatibility/check")
def compatibility_check(body: CompatibilityCheckRequest):
    hw = _build_hardware_from_spec(body.hardware)
    if body.gameId:
        single = check_single_game(body.gameId, hw)
        if not single:
            raise HTTPException(status_code=404, detail=f"Game '{body.gameId}' was not found.")
        return {"source": "user-provided", "hardwareSummary": hw, "result": single}
    results = check_all_games(hw, query=body.query)
    return {"source": "user-provided", "hardwareSummary": hw, "count": len(results), "results": results}


def _merge_telemetry(base_metrics: Dict[str, Any], tel: Optional[LiveTelemetryInput]) -> Dict[str, Any]:
    if not tel:
        return base_metrics
    if tel.cpuUtilPercent is not None:
        base_metrics["cpu"]["utilization"] = {"value": round(tel.cpuUtilPercent, 1), "available": True, "source": "client-telemetry", "reason": None}
    if tel.cpuClockMHz is not None:
        base_metrics["cpu"]["clockMHz"] = {"value": round(tel.cpuClockMHz, 0), "available": True, "source": "client-telemetry", "reason": None}
    if tel.cpuTempC is not None:
        base_metrics["cpu"]["temperature"] = {"value": round(tel.cpuTempC, 1), "available": True, "source": "client-telemetry", "reason": None}
    if tel.gpuUtilPercent is not None:
        base_metrics["gpu"]["utilization"] = {"value": round(tel.gpuUtilPercent, 1), "available": True, "source": "client-telemetry", "reason": None}
    if tel.gpuTempC is not None:
        base_metrics["gpu"]["temperature"] = {"value": round(tel.gpuTempC, 1), "available": True, "source": "client-telemetry", "reason": None}
    if tel.vramUsedMB is not None:
        base_metrics["gpu"]["vramUsedMB"] = {"value": round(tel.vramUsedMB, 0), "available": True, "source": "client-telemetry", "reason": None}
    if tel.vramTotalMB is not None:
        base_metrics["gpu"]["vramTotalMB"] = round(tel.vramTotalMB, 0)
    if tel.vramUsedMB is not None and base_metrics["gpu"].get("vramTotalMB"):
        pct = max(0.0, min(100.0, (tel.vramUsedMB / base_metrics["gpu"]["vramTotalMB"]) * 100.0))
        base_metrics["gpu"]["vramPercent"] = {"value": round(pct, 1), "available": True, "source": "client-telemetry", "reason": None}
    if tel.ramTotalGB is not None:
        base_metrics["memory"]["totalBytes"] = int(tel.ramTotalGB * (1024 ** 3))
    if tel.ramUsedGB is not None:
        base_metrics["memory"]["usedBytes"] = int(tel.ramUsedGB * (1024 ** 3))
        if base_metrics["memory"].get("totalBytes"):
            avail = max(0, base_metrics["memory"]["totalBytes"] - base_metrics["memory"]["usedBytes"])
            base_metrics["memory"]["availableBytes"] = avail
    if tel.ramPercent is not None:
        base_metrics["memory"]["percent"] = round(tel.ramPercent, 1)
    elif tel.ramUsedGB is not None and tel.ramTotalGB:
        base_metrics["memory"]["percent"] = round(max(0.0, min(100.0, (tel.ramUsedGB / tel.ramTotalGB) * 100.0)), 1)
    return base_metrics


def _build_hardware_from_browser_hints(hints: BrowserHints) -> Dict[str, Any]:
    gpu_name = (hints.gpuRendererHint or "").strip()
    if gpu_name:
        vendor = detect_gpu_vendor(gpu_name)
        integrated = is_integrated_gpu(gpu_name, vendor)
        vram_mb = infer_vram_mb(gpu_name, integrated)
        gpu_tier = estimate_gpu_tier(gpu_name, vram_mb, vendor, integrated)
        gpu_obj = {
            "id": "browser-gpu-0",
            "index": 0,
            "nvidiaIndex": None,
            "name": gpu_name,
            "vendor": vendor,
            "type": "Integrated" if integrated else "Dedicated",
            "isIntegrated": integrated,
            "vramMB": vram_mb,
            "tier": gpu_tier,
        }
    else:
        gpu_obj = {"name": "Unavailable (not exposed by browser)", "vramMB": None, "isIntegrated": False, "tier": {"score": 0, "label": "Unknown"}}

    ram_bytes = int(hints.approxRamGB * (1024 ** 3)) if hints.approxRamGB else None
    return {
        "source": "browser-detected",
        "hostname": "Browser Hints (Partial)",
        "cpu": {
            "name": "Unavailable (exact model not exposed by browser)",
            "vendor": "Unknown",
            "cores": None,
            "threads": hints.logicalThreads,
            "tier": {"score": 0, "label": "Unknown"},
        },
        "gpus": [gpu_obj],
        "primaryGpu": gpu_obj,
        "hasMultiGpu": False,
        "memory": {
            "totalBytes": ram_bytes,
            "installedBytes": 0,
            "totalGB": hints.approxRamGB or 0,
        },
        "storage": {"totalBytes": None, "freeBytes": None, "volumes": [], "hasSSD": True},
        "os": {"name": hints.platform or "Unavailable (browser-reported)"},
    }


@app.post("/api/assistant/chat")
def assistant_chat(body: AssistantChatRequest):
    req_start = time.monotonic()
    q = body.question.strip()
    if not q:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    ai_cfg = _get_ai_config()
    has_hints = bool(
        body.browserHints
        and (
            body.browserHints.logicalThreads
            or body.browserHints.approxRamGB
            or body.browserHints.gpuRendererHint
        )
    )

    tel_start = time.monotonic()
    if body.hardware:
        hw = _build_hardware_from_spec(body.hardware)
        if body.browserHints and not hw["cpu"].get("threads") and body.browserHints.logicalThreads:
            hw["cpu"]["threads"] = body.browserHints.logicalThreads
        metrics = _merge_telemetry(_empty_web_metrics(hw), body.telemetry)
        analysis = analyze_performance(hw, metrics, [])
    elif has_hints and body.browserHints:
        hw = _build_hardware_from_browser_hints(body.browserHints)
        metrics = _merge_telemetry(_empty_web_metrics(hw), body.telemetry)
        analysis = {"score": None, "healthLabel": "Partial browser-detected hardware hints (confirm full specs for exact checks)"}
    else:
        hw = {
            "source": "missing",
            "cpu": {"name": "Not provided yet", "tier": {"score": 0, "label": "Unknown"}},
            "primaryGpu": {"name": "Not provided yet", "vramMB": None, "isIntegrated": False, "tier": {"score": 0, "label": "Unknown"}},
            "memory": {"totalBytes": None, "totalGB": 0},
            "storage": {"freeBytes": None, "volumes": [], "hasSSD": True},
            "os": {"name": "Not provided yet"},
        }
        metrics = _merge_telemetry(_empty_web_metrics(hw), body.telemetry)
        analysis = {"score": 0, "healthLabel": "Enter your PC specs for tailored analysis"}
    telemetry_ms = int((time.monotonic() - tel_start) * 1000)

    # If user asks live telemetry questions without desktop app, give an honest clear answer
    low = q.lower()
    if not ai_cfg["enabled"] and any(
        k in low for k in ("why is my cpu usage", "current cpu", "current gpu", "how hot", "temperature right now", "live usage")
    ):
        total_ms = int((time.monotonic() - req_start) * 1000)
        logger.info(
            "Assistant chat complete | provider=%s outcome=local_only telemetry_duration_ms=%d request_duration_ms=%d failure_reason=none",
            ai_cfg["provider"],
            telemetry_ms,
            total_ms,
        )
        return {
            "mode": "local",
            "source": "web",
            "reply": (
                "Live CPU/GPU utilization, temperatures, and running process readings are **unavailable in the browser version** "
                "because browsers cannot safely inspect your local Windows system.\n\n"
                "For real-time monitoring, download and run the **GameAssist Windows Desktop app (.exe)**. "
                "On this website, you can still enter your PC specs to check **Game Compatibility**, get **Safe Optimization Tips**, "
                "and ask questions about which games suit your build!"
            ),
        }

    # If user hasn't entered hardware specs yet and asks a hardware-specific local question
    if not body.hardware and not ai_cfg["enabled"] and any(
        k in low for k in ("can my pc run", "suitable for my pc", "which games", "limiting", "bottleneck", "how much ram", "is my gpu")
    ):
        total_ms = int((time.monotonic() - req_start) * 1000)
        logger.info(
            "Assistant chat complete | provider=%s outcome=local_only telemetry_duration_ms=%d request_duration_ms=%d failure_reason=missing_specs",
            ai_cfg["provider"],
            telemetry_ms,
            total_ms,
        )
        return {
            "mode": "local",
            "source": "web",
            "reply": (
                "I don't have your PC specifications yet — browsers can't automatically detect your exact CPU/GPU/VRAM.\n\n"
                "Enter your **CPU, GPU, RAM, and available storage** in the **Hardware Specs** panel (on **Dashboard** or **Game Compatibility**), "
                "and I'll give you accurate compatibility verdicts and tailored recommendations!"
            ),
        }

    reply = ask_assistant(
        question=q,
        hw=hw,
        metrics=metrics,
        processes=[],
        analysis=analysis,
        ai_config=ai_cfg if ai_cfg["enabled"] else None,
    )
    gemini_ms = reply.pop("geminiDurationMs", None)
    total_ms = int((time.monotonic() - req_start) * 1000)
    outcome = "external_ok" if reply.get("mode") == "external" else ("local_fallback" if reply.get("warning") else "local_only")
    logger.info(
        "Assistant chat complete | provider=%s gemini_key_configured=%s model=%s hardware_provided=%s browser_hints_provided=%s telemetry_provided=%s outcome=%s telemetry_duration_ms=%d gemini_duration_ms=%s request_duration_ms=%d",
        ai_cfg["provider"],
        str(ai_cfg["geminiKeyConfigured"]).lower(),
        ai_cfg["model"],
        str(body.hardware is not None).lower(),
        str(has_hints).lower(),
        str(body.telemetry is not None).lower(),
        outcome,
        telemetry_ms,
        gemini_ms if gemini_ms is not None else "none",
        total_ms,
    )
    reply["source"] = "web"
    return reply


@app.get("/api/recommendations")
def get_recommendations(
    cpu: Optional[str] = Query(default=None, max_length=160),
    gpu: Optional[str] = Query(default=None, max_length=160),
    vramMB: Optional[int] = Query(default=None, ge=128, le=131072),
    ramGB: Optional[float] = Query(default=None, gt=0.5, le=2048),
    storageGB: Optional[float] = Query(default=None, ge=0, le=100000),
    storageType: Literal["NVMe SSD", "SSD", "HDD", "Unknown"] = Query(default="SSD"),
    os_name: str = Query(default="Windows 11 64-bit", alias="os", max_length=80),
):
    if cpu and gpu and ramGB is not None and storageGB is not None:
        spec = UserHardwareSpec(
            cpu=cpu,
            gpu=gpu,
            vramMB=vramMB,
            ramGB=ramGB,
            storageGB=storageGB,
            storageType=storageType,
            os=os_name,
        )
        hw = _build_hardware_from_spec(spec)
        metrics = _empty_web_metrics(hw)
        analysis = analyze_performance(hw, metrics, [])
        return {
            "source": "user-provided",
            "liveTelemetryAvailable": False,
            **analysis,
        }

    # General safe baseline optimization guidance (zero fake specs or measurements)
    return {
        "source": "general-guidance",
        "liveTelemetryAvailable": False,
        "score": None,
        "healthLabel": "General Safe Gaming Guidance",
        "bottleneckNote": (
            "Enter your PC specifications to receive hardware-specific analysis, or run the GameAssist Windows Desktop app "
            "for live CPU/GPU bottleneck estimation."
        ),
        "safetyNote": (
            "GameAssist only recommends safe, reversible actions. It never performs automatic overclocking, "
            "voltage changes, registry edits, or automatic process termination."
        ),
        "findings": [],
        "recommendations": [
            {
                "id": "gpu-drivers",
                "priority": "high",
                "category": "Maintenance",
                "title": "Keep official GPU drivers up to date",
                "detail": "Download drivers directly from NVIDIA, AMD, or Intel for game-day fixes and stability improvements.",
                "impact": "Improves compatibility and prevents crashes in newer releases.",
            },
            {
                "id": "upscaling-shadows",
                "priority": "medium",
                "category": "In-Game Settings",
                "title": "Lower shadows & enable upscaling (FSR / DLSS / XeSS)",
                "detail": "Shadows, volumetric fog, and ray tracing have the largest GPU cost for modest visual differences.",
                "impact": "Meaningfully raises frame rate on most GPUs.",
            },
            {
                "id": "bg-apps",
                "priority": "medium",
                "category": "Background Load",
                "title": "Close unused heavy apps before gaming",
                "detail": "Extra browser tabs, updaters, and recording tools consume RAM and CPU threads.",
                "impact": "Reduces stutters and improves frame pacing.",
            },
            {
                "id": "storage-headroom",
                "priority": "low",
                "category": "Storage",
                "title": "Keep 15–20% free disk space on your game drive",
                "detail": "SSDs and shader caches slow down when drives are nearly full.",
                "impact": "Sustains faster loading and smoother texture streaming.",
            },
            {
                "id": "game-mode-cap",
                "priority": "low",
                "category": "In-Game Settings",
                "title": "Enable Windows Game Mode & cap FPS to your monitor refresh rate",
                "detail": "Reduces unnecessary GPU heat, fan noise, and power draw.",
                "impact": "More consistent frame pacing and lower thermals.",
            },
        ],
    }
