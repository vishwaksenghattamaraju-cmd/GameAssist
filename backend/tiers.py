"""Portable, dependency-free CPU/GPU detection and gaming tier estimation helpers.

Shared by both the Windows Electron IPC backend (`hardware_detector.py`) and the
hosted Linux FastAPI web backend (`api.py`). Contains zero Windows-only imports.
"""

from __future__ import annotations

import re
from typing import Any, Dict, Optional


def detect_gpu_vendor(name: str) -> str:
    low = (name or "").lower()
    if any(k in low for k in ("nvidia", "geforce", "rtx", "gtx", "quadro", "titan")):
        return "NVIDIA"
    if any(k in low for k in ("amd", "radeon", "rx ", "vega", "ryzen")):
        return "AMD"
    if any(k in low for k in ("intel", "uhd", "iris", "hd graphics", "arc ")):
        return "Intel"
    return "Other"


def is_integrated_gpu(name: str, vendor: str) -> bool:
    low = (name or "").lower()
    if vendor == "Intel":
        # Intel Arc A/B series are discrete
        if re.search(r"\barc\s+[ab]\d{3}", low):
            return False
        return True
    if vendor == "AMD":
        if any(k in low for k in ("rx ", "radeon pro", "vega 56", "vega 64", "r9 ", "r7 ")):
            return False
        if re.search(
            r"radeon\(tm\)\s*graphics|vega\s*\d+|radeon\s+r[2-5]\b|610m|680m|740m|760m|780m|890m",
            low,
        ):
            return True
    if vendor == "NVIDIA":
        return False
    return True


def estimate_cpu_tier(
    name: str,
    cores: Optional[int] = None,
    threads: Optional[int] = None,
    max_mhz: Optional[float] = None,
) -> Dict[str, Any]:
    """Heuristic gaming CPU tier score (12-100) for requirement comparisons.

    Transparently labeled as an estimate based on model family, core/thread count, and clock.
    """
    low = (name or "").lower()
    score = 28.0

    if cores:
        score += min(cores, 16) * 2.8
    if cores and threads:
        score += min(max(threads - cores, 0), 16) * 1.1

    if max_mhz:
        ghz = max_mhz / 1000.0
        score += max(0.0, min(ghz - 2.0, 3.8)) * 5.0

    m_intel = re.search(r"i([3579])-(\d{4,5})([a-z]*)", low)
    if m_intel:
        tier_num = int(m_intel.group(1))
        model_num = m_intel.group(2)
        suffix = m_intel.group(3)
        gen = int(model_num[:2]) if len(model_num) == 5 else int(model_num[0])
        gen_bonus = {
            3: -6, 4: -4, 5: -2, 6: 0, 7: 2, 8: 6, 9: 9,
            10: 12, 11: 15, 12: 20, 13: 24, 14: 26,
        }.get(gen, 4)
        tier_bonus = {3: -2, 5: 3, 7: 7, 9: 11}.get(tier_num, 0)
        suffix_pen = -10 if "u" in suffix or "y" in suffix else (-4 if "p" in suffix else 0)
        # Sensible core hint when user provides only CPU name on web
        inferred_cores = cores if cores else {3: 4, 5: 6, 7: 8, 9: 12}.get(tier_num, 4)
        if not cores and gen <= 7 and tier_num <= 7 and "u" in suffix:
            inferred_cores = 2
        elif not cores and gen <= 7 and tier_num <= 7:
            inferred_cores = 4
        score = 32 + gen_bonus + tier_bonus + suffix_pen + min(inferred_cores, 16) * 1.5
    elif re.search(r"core\s+ultra\s+([579])", low):
        u_num = int(re.search(r"core\s+ultra\s+([579])", low).group(1))
        score = {5: 76, 7: 86, 9: 94}.get(u_num, 76)
    elif "ryzen" in low:
        m_amd = re.search(r"ryzen\s+([3579])\s*(\d{4})([a-z0-9]*)", low)
        if m_amd:
            tier_num = int(m_amd.group(1))
            series = int(m_amd.group(2)[0])
            suffix = m_amd.group(3)
            series_bonus = {
                1: 4, 2: 7, 3: 13, 4: 13, 5: 20, 6: 22, 7: 28, 8: 27, 9: 32,
            }.get(series, 10)
            tier_bonus = {3: 0, 5: 6, 7: 11, 9: 16}.get(tier_num, 4)
            x3d_bonus = 8 if "x3d" in suffix else 0
            u_pen = -8 if "u" in suffix else 0
            score = 34 + series_bonus + tier_bonus + x3d_bonus + u_pen
    elif any(k in low for k in ("pentium", "celeron", "athlon", "a4-", "a6-", "a8-", "a10-")):
        score = min(score, 26)
    elif "xeon" in low:
        score = max(40, min(score, 78))

    score_int = int(max(12, min(100, round(score))))
    if score_int >= 85:
        label = "Enthusiast"
    elif score_int >= 68:
        label = "High-End Gaming"
    elif score_int >= 50:
        label = "Mid-Range Gaming"
    elif score_int >= 35:
        label = "Entry-Level / Older"
    else:
        label = "Low-Power / Office"
    return {"score": score_int, "label": label}


def estimate_gpu_tier(
    name: str,
    vram_mb: Optional[int],
    vendor: str,
    is_integrated: bool,
) -> Dict[str, Any]:
    """Heuristic gaming GPU tier score (8-100) for compatibility comparisons."""
    low = (name or "").lower()
    score = 15

    patterns = [
        # NVIDIA RTX 50/40/30/20/16/10/900/700
        (r"rtx\s*5090", 100), (r"rtx\s*5080", 98), (r"rtx\s*5070", 94),
        (r"rtx\s*4090", 99), (r"rtx\s*4080", 96), (r"rtx\s*4070\s*ti", 92), (r"rtx\s*4070", 88),
        (r"rtx\s*4060\s*ti", 80), (r"rtx\s*4060", 75), (r"rtx\s*4050", 66),
        (r"rtx\s*3090", 92), (r"rtx\s*3080", 88), (r"rtx\s*3070\s*ti", 83), (r"rtx\s*3070", 80),
        (r"rtx\s*3060\s*ti", 75), (r"rtx\s*3060", 68), (r"rtx\s*3050", 58),
        (r"rtx\s*2080", 80), (r"rtx\s*2070", 73), (r"rtx\s*2060", 66),
        (r"gtx\s*1660", 57), (r"gtx\s*1650", 48),
        (r"gtx\s*1080", 68), (r"gtx\s*1070", 60), (r"gtx\s*1060", 52), (r"gtx\s*1050\s*ti", 43), (r"gtx\s*1050", 38),
        (r"gtx\s*980", 53), (r"gtx\s*970", 48), (r"gtx\s*960", 38), (r"gtx\s*950", 33),
        (r"gtx\s*780|gtx\s*770", 36), (r"gtx\s*750", 29), (r"gtx\s*660", 26),
        (r"gt\s*1030|mx\s*450|mx\s*550", 28), (r"mx\s*150|mx\s*250|mx\s*350", 22),
        # AMD RX
        (r"rx\s*7900", 95), (r"rx\s*7800", 86), (r"rx\s*7700", 79), (r"rx\s*7600", 70),
        (r"rx\s*6950|rx\s*6900", 88), (r"rx\s*6800", 83), (r"rx\s*6750|rx\s*6700", 76), (r"rx\s*6650|rx\s*6600", 68),
        (r"rx\s*6500", 48), (r"rx\s*6400", 42),
        (r"rx\s*5700", 69), (r"rx\s*5600", 63), (r"rx\s*5500", 52),
        (r"rx\s*590|rx\s*580", 49), (r"rx\s*570", 45), (r"rx\s*480|rx\s*470", 42),
        (r"vega\s*64|vega\s*56", 55),
        # Intel Arc & Integrated
        (r"arc\s*b580", 71), (r"arc\s*a770", 70), (r"arc\s*a750", 66), (r"arc\s*a580", 56), (r"arc\s*a380", 40),
        (r"radeon\s*890m|780m", 38), (r"radeon\s*760m|680m", 33),
        (r"iris\s*xe|iris\s*plus", 26), (r"uhd\s*(?:graphics\s*)?(?:770|750|730)", 20),
        (r"(?:uhd|hd)\s*(?:graphics\s*)?(?:630|620)", 17),
        (r"(?:hd)\s*(?:graphics\s*)?(?:520|530|5500|5000)", 14),
        (r"(?:hd)\s*(?:graphics\s*)?(?:4000|4400|4600|3000)", 10),
    ]
    matched = False
    for pat, val in patterns:
        if re.search(pat, low):
            score = val
            matched = True
            if "laptop" in low or "max-q" in low or re.search(r"\b\d{4}m\b", low):
                score -= 6
            break

    if not matched:
        if is_integrated:
            score = 18
        elif vram_mb:
            if vram_mb >= 12000:
                score = 78
            elif vram_mb >= 8000:
                score = 64
            elif vram_mb >= 6000:
                score = 54
            elif vram_mb >= 4000:
                score = 42
            elif vram_mb >= 2000:
                score = 30
            else:
                score = 20

    score_int = int(max(8, min(100, round(score))))
    if score_int >= 82:
        label = "Enthusiast (1440p/4K)"
    elif score_int >= 65:
        label = "High-End (1080p/1440p)"
    elif score_int >= 45:
        label = "Mid-Range (1080p)"
    elif score_int >= 28:
        label = "Entry-Level (720p/1080p Low)"
    else:
        label = "Integrated / Light Gaming"
    return {"score": score_int, "label": label}


def infer_vram_mb(name: str, is_integrated: bool) -> Optional[int]:
    """Return None when unknown unless explicitly stated in model name (e.g., 'RTX 3060 12GB')."""
    m = re.search(r"\b(\d{1,2})\s*gb\b", (name or "").lower())
    if m:
        gb = int(m.group(1))
        if 1 <= gb <= 48:
            return gb * 1024
    return None
