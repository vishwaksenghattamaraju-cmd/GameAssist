"""Windows hardware detection module for GameAssist.

Uses WMI/CIM, Windows Registry, psutil, and nvidia-smi (when present) to gather
accurate CPU, multi-GPU, RAM, storage, motherboard, display, and OS details.
Never fabricates unavailable specifications.
"""

from __future__ import annotations

import datetime
import json
import os
import platform
import re
import shutil
import subprocess
import time
from typing import Any, Dict, List, Optional

import psutil

try:
    import pythoncom  # type: ignore
    import wmi  # type: ignore

    HAS_WMI = True
except Exception:
    pythoncom = None
    wmi = None
    HAS_WMI = False

try:
    import winreg
except Exception:
    winreg = None


def _run_cmd(args: List[str], timeout: float = 5.0) -> Optional[str]:
    try:
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        res = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
            creationflags=creationflags,
            encoding="utf-8",
            errors="replace",
        )
        if res.returncode == 0:
            return res.stdout.strip()
    except Exception:
        return None
    return None


def find_nvidia_smi() -> Optional[str]:
    path = shutil.which("nvidia-smi")
    if path:
        return path
    for candidate in (
        r"C:\Windows\System32\nvidia-smi.exe",
        r"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe",
    ):
        if os.path.isfile(candidate):
            return candidate
    return None


def _query_nvidia_static() -> List[Dict[str, Any]]:
    smi = find_nvidia_smi()
    if not smi:
        return []
    out = _run_cmd(
        [
            smi,
            "--query-gpu=index,name,memory.total,driver_version,pci.bus_id,clocks.max.graphics",
            "--format=csv,noheader,nounits",
        ],
        timeout=4.0,
    )
    if not out:
        return []
    gpus: List[Dict[str, Any]] = []
    for line in out.splitlines():
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 4:
            continue
        try:
            mem_mb = int(float(parts[2])) if parts[2] not in ("", "[N/A]", "N/A") else None
        except Exception:
            mem_mb = None
        try:
            max_clk = int(float(parts[5])) if len(parts) > 5 and parts[5] not in ("", "[N/A]", "N/A") else None
        except Exception:
            max_clk = None
        gpus.append(
            {
                "nvidiaIndex": int(parts[0]) if parts[0].isdigit() else len(gpus),
                "name": parts[1],
                "vramMB": mem_mb,
                "driverVersion": parts[3] if parts[3] not in ("", "N/A") else None,
                "maxClockMHz": max_clk,
            }
        )
    return gpus


def _read_registry_gpu_vram() -> Dict[str, int]:
    """Read 64-bit HardwareInformation.qwMemorySize from Windows display class key.

    Win32_VideoController.AdapterRAM is a 32-bit unsigned int and caps at 4 GB;
    this registry value provides accurate VRAM for modern >4 GB GPUs.
    """
    result: Dict[str, int] = {}
    if not winreg:
        return result
    base_key = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, base_key) as root:
            idx = 0
            while True:
                try:
                    sub_name = winreg.EnumKey(root, idx)
                    idx += 1
                except OSError:
                    break
                if not re.match(r"^\d{4}$", sub_name):
                    continue
                try:
                    with winreg.OpenKey(root, sub_name) as sub:
                        desc = None
                        for name_val in ("DriverDesc", "HardwareInformation.AdapterString"):
                            try:
                                val, _ = winreg.QueryValueEx(sub, name_val)
                                if isinstance(val, bytes):
                                    desc = val.decode("utf-16-le", errors="ignore").strip("\x00 ")
                                else:
                                    desc = str(val).strip("\x00 ")
                                if desc:
                                    break
                            except OSError:
                                continue
                        qw = None
                        try:
                            val, _ = winreg.QueryValueEx(sub, "HardwareInformation.qwMemorySize")
                            if isinstance(val, int) and val > 0:
                                qw = val
                        except OSError:
                            pass
                        if qw is None:
                            try:
                                val, _ = winreg.QueryValueEx(sub, "HardwareInformation.MemorySize")
                                if isinstance(val, bytes) and len(val) in (4, 8):
                                    qw = int.from_bytes(val, "little")
                                elif isinstance(val, int) and val > 0:
                                    qw = val
                            except OSError:
                                pass
                        if desc and qw and qw > 0:
                            result[desc.lower()] = int(qw // (1024 * 1024))
                except OSError:
                    continue
    except OSError:
        pass
    return result


def _detect_gpu_vendor(name: str) -> str:
    low = (name or "").lower()
    if any(k in low for k in ("nvidia", "geforce", "rtx", "gtx", "quadro", "titan")):
        return "NVIDIA"
    if any(k in low for k in ("amd", "radeon", "rx ", "vega", "ryzen")):
        return "AMD"
    if any(k in low for k in ("intel", "uhd", "iris", "hd graphics", "arc ")):
        return "Intel"
    return "Other"


def _is_integrated_gpu(name: str, vendor: str) -> bool:
    low = (name or "").lower()
    if vendor == "Intel":
        # Intel Arc A/B series are discrete
        if re.search(r"\barc\s+[ab]\d{3}", low):
            return False
        return True
    if vendor == "AMD":
        if any(k in low for k in ("rx ", "radeon pro", "vega 56", "vega 64", "r9 ", "r7 ")):
            return False
        if re.search(r"radeon\(tm\)\s*graphics|vega\s*\d+|radeon\s+r[2-5]\b|610m|680m|740m|760m|780m|890m", low):
            return True
    if vendor == "NVIDIA":
        return False
    return True


def estimate_cpu_tier(name: str, cores: int, threads: int, max_mhz: Optional[float]) -> Dict[str, Any]:
    """Heuristic gaming CPU tier score (0-100) for requirement comparisons.

    Transparently labeled as an estimate based on model family, core/thread count, and clock.
    """
    low = (name or "").lower()
    score = 28

    # Base from core/thread count
    score += min(cores, 16) * 2.8
    score += min(max(threads - cores, 0), 16) * 1.1

    # Clock bonus
    if max_mhz:
        ghz = max_mhz / 1000.0
        score += max(0.0, min(ghz - 2.0, 3.8)) * 5.0

    # Generation / family hints
    m_intel = re.search(r"i([3579])-(\d{4,5})([a-z]*)", low)
    if m_intel:
        tier_num = int(m_intel.group(1))
        model_num = m_intel.group(2)
        suffix = m_intel.group(3)
        gen = int(model_num[:2]) if len(model_num) == 5 else int(model_num[0])
        gen_bonus = {3: -6, 4: -4, 5: -2, 6: 0, 7: 2, 8: 6, 9: 9, 10: 12, 11: 15, 12: 20, 13: 24, 14: 26}.get(gen, 4)
        tier_bonus = {3: -2, 5: 3, 7: 7, 9: 11}.get(tier_num, 0)
        suffix_pen = -10 if "u" in suffix or "y" in suffix else (-4 if "p" in suffix else 0)
        score = 32 + gen_bonus + tier_bonus + suffix_pen + min(cores, 16) * 1.5
    elif re.search(r"core\s+ultra\s+([579])", low):
        u_num = int(re.search(r"core\s+ultra\s+([579])", low).group(1))
        score = {5: 76, 7: 86, 9: 94}.get(u_num, 76)
    elif "ryzen" in low:
        m_amd = re.search(r"ryzen\s+([3579])\s*(\d{4})([a-z0-9]*)", low)
        if m_amd:
            tier_num = int(m_amd.group(1))
            series = int(m_amd.group(2)[0])
            suffix = m_amd.group(3)
            series_bonus = {1: 4, 2: 7, 3: 13, 4: 13, 5: 20, 6: 22, 7: 28, 8: 27, 9: 32}.get(series, 10)
            tier_bonus = {3: 0, 5: 6, 7: 11, 9: 16}.get(tier_num, 4)
            x3d_bonus = 8 if "x3d" in suffix else 0
            u_pen = -8 if "u" in suffix else 0
            score = 34 + series_bonus + tier_bonus + x3d_bonus + u_pen
    elif any(k in low for k in ("pentium", "celeron", "athlon", "a4-", "a6-", "a8-", "a10-")):
        score = min(score, 26)
    elif "xeon" in low:
        score = max(40, min(score, 78))

    score = int(max(12, min(100, round(score))))
    if score >= 85:
        label = "Enthusiast"
    elif score >= 68:
        label = "High-End Gaming"
    elif score >= 50:
        label = "Mid-Range Gaming"
    elif score >= 35:
        label = "Entry-Level / Older"
    else:
        label = "Low-Power / Office"
    return {"score": score, "label": label}


def estimate_gpu_tier(name: str, vram_mb: Optional[int], vendor: str, is_integrated: bool) -> Dict[str, Any]:
    """Heuristic gaming GPU tier score (0-100) for compatibility comparisons."""
    low = (name or "").lower()
    score = 15

    # Explicit known GPU family matching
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
            # Laptop suffix small adjustment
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

    score = int(max(8, min(100, round(score))))
    if score >= 82:
        label = "Enthusiast (1440p/4K)"
    elif score >= 65:
        label = "High-End (1080p/1440p)"
    elif score >= 45:
        label = "Mid-Range (1080p)"
    elif score >= 28:
        label = "Entry-Level (720p/1080p Low)"
    else:
        label = "Integrated / Light Gaming"
    return {"score": score, "label": label}


def _get_active_power_plan() -> Optional[str]:
    out = _run_cmd(["powercfg", "/getactivescheme"], timeout=3.0)
    if not out:
        return None
    m = re.search(r"\(([^)]+)\)", out)
    return m.group(1) if m else out


def _get_physical_disk_types() -> Dict[str, str]:
    """Best-effort query for NVMe/SSD/HDD media type via PowerShell Get-PhysicalDisk."""
    out = _run_cmd(
        [
            "powershell",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-PhysicalDisk | Select-Object FriendlyName, MediaType, BusType | ConvertTo-Json -Compress",
        ],
        timeout=6.0,
    )
    if not out:
        return {}
    try:
        data = json.loads(out)
        if isinstance(data, dict):
            data = [data]
        mapping: Dict[str, str] = {}
        for d in data:
            name = str(d.get("FriendlyName") or "").strip().lower()
            bus = str(d.get("BusType") or "").strip()
            media = str(d.get("MediaType") or "").strip()
            if name:
                if "NVMe" in bus:
                    mapping[name] = "NVMe SSD"
                elif media and media != "Unspecified":
                    mapping[name] = media
                elif bus:
                    mapping[name] = bus
        return mapping
    except Exception:
        return {}


def _format_wmi_date(raw: Optional[str]) -> Optional[str]:
    if not raw or len(raw) < 8:
        return None
    try:
        return f"{raw[0:4]}-{raw[4:6]}-{raw[6:8]}"
    except Exception:
        return None


def detect_hardware() -> Dict[str, Any]:
    """Collect comprehensive static hardware specifications for the Windows PC."""
    if HAS_WMI and pythoncom:
        try:
            pythoncom.CoInitialize()
        except Exception:
            pass

    wmi_conn = None
    if HAS_WMI and wmi:
        try:
            wmi_conn = wmi.WMI()
        except Exception:
            wmi_conn = None

    # --- CPU ---
    cpu_name = platform.processor() or "Unknown CPU"
    cpu_vendor = "Unknown"
    cpu_socket = None
    cpu_l2_kb = None
    cpu_l3_kb = None
    cpu_max_mhz = None
    cpu_base_mhz = None
    cpu_virtualization = None
    cpu_cores = psutil.cpu_count(logical=False) or 1
    cpu_threads = psutil.cpu_count(logical=True) or cpu_cores

    if wmi_conn:
        try:
            procs = wmi_conn.Win32_Processor()
            if procs:
                p = procs[0]
                cpu_name = (p.Name or cpu_name).strip()
                cpu_vendor = (p.Manufacturer or cpu_vendor).strip()
                cpu_socket = getattr(p, "SocketDesignation", None)
                cpu_l2_kb = getattr(p, "L2CacheSize", None)
                cpu_l3_kb = getattr(p, "L3CacheSize", None)
                cpu_max_mhz = float(p.MaxClockSpeed) if getattr(p, "MaxClockSpeed", None) else None
                # Win32_Processor.MaxClockSpeed reflects nominal/rated clock; don't conflate with turbo boost
                cpu_base_mhz = None
                cpu_virtualization = getattr(p, "VirtualizationFirmwareEnabled", None)
                if getattr(p, "NumberOfCores", None):
                    cpu_cores = int(p.NumberOfCores)
                if getattr(p, "NumberOfLogicalProcessors", None):
                    cpu_threads = int(p.NumberOfLogicalProcessors)
        except Exception:
            pass

    if cpu_max_mhz is None:
        try:
            freq = psutil.cpu_freq()
            if freq:
                cpu_max_mhz = freq.max or freq.current
                cpu_base_mhz = freq.current
        except Exception:
            pass

    cpu_tier = estimate_cpu_tier(cpu_name, cpu_cores, cpu_threads, cpu_max_mhz)

    # --- GPUs (multi-GPU support) ---
    reg_vram = _read_registry_gpu_vram()
    nv_gpus = _query_nvidia_static()
    gpus: List[Dict[str, Any]] = []

    if wmi_conn:
        try:
            controllers = wmi_conn.Win32_VideoController()
            for idx, c in enumerate(controllers):
                name = (getattr(c, "Name", None) or f"GPU {idx}").strip()
                vendor = _detect_gpu_vendor(name)
                integrated = _is_integrated_gpu(name, vendor)

                # Determine most accurate VRAM (MB)
                vram_mb: Optional[int] = None
                vram_source = "WMI"
                adapter_ram = getattr(c, "AdapterRAM", None)
                if adapter_ram is not None:
                    raw_ram = int(adapter_ram)
                    # Guard against signed 32-bit negative wrap on 4 GB adapters
                    if raw_ram < 0:
                        raw_ram = raw_ram & 0xFFFFFFFF
                    if raw_ram > 0:
                        vram_mb = int(raw_ram // (1024 * 1024))
                # Registry 64-bit value overrides 32-bit WMI cap
                low_name = name.lower()
                if low_name in reg_vram and reg_vram[low_name] > (vram_mb or 0):
                    vram_mb = reg_vram[low_name]
                    vram_source = "Windows Registry"

                driver_version = getattr(c, "DriverVersion", None)
                driver_date = _format_wmi_date(getattr(c, "DriverDate", None))
                video_proc = getattr(c, "VideoProcessor", None)
                horiz = getattr(c, "CurrentHorizontalResolution", None)
                vert = getattr(c, "CurrentVerticalResolution", None)
                refresh = getattr(c, "CurrentRefreshRate", None)

                # Match nvidia-smi data if available
                nv_match = None
                for nv in nv_gpus:
                    if nv["name"].lower() in low_name or low_name in nv["name"].lower():
                        nv_match = nv
                        break
                if nv_match:
                    if nv_match.get("vramMB"):
                        vram_mb = nv_match["vramMB"]
                        vram_source = "nvidia-smi"
                    if nv_match.get("driverVersion"):
                        driver_version = nv_match["driverVersion"]

                tier = estimate_gpu_tier(name, vram_mb, vendor, integrated)
                gpus.append(
                    {
                        "id": f"gpu-{idx}",
                        "index": idx,
                        "nvidiaIndex": nv_match["nvidiaIndex"] if nv_match else None,
                        "name": name,
                        "vendor": vendor,
                        "type": "Integrated" if integrated else "Dedicated",
                        "isIntegrated": integrated,
                        "vramMB": vram_mb,
                        "vramSource": vram_source if vram_mb else None,
                        "vramNote": (
                            "Shared system memory reported by driver"
                            if integrated and vram_mb and vram_mb <= 2048
                            else None
                        ),
                        "driverVersion": driver_version,
                        "driverDate": driver_date,
                        "videoProcessor": video_proc,
                        "maxClockMHz": nv_match.get("maxClockMHz") if nv_match else None,
                        "resolution": f"{horiz}x{vert}" if horiz and vert else None,
                        "refreshRateHz": int(refresh) if refresh else None,
                        "status": getattr(c, "Status", None) or "OK",
                        "tier": tier,
                    }
                )
        except Exception:
            pass

    # Fallback if WMI returned no GPU but nvidia-smi found one
    if not gpus and nv_gpus:
        for nv in nv_gpus:
            tier = estimate_gpu_tier(nv["name"], nv["vramMB"], "NVIDIA", False)
            gpus.append(
                {
                    "id": f"gpu-{nv['nvidiaIndex']}",
                    "index": nv["nvidiaIndex"],
                    "nvidiaIndex": nv["nvidiaIndex"],
                    "name": nv["name"],
                    "vendor": "NVIDIA",
                    "type": "Dedicated",
                    "isIntegrated": False,
                    "vramMB": nv["vramMB"],
                    "vramSource": "nvidia-smi",
                    "vramNote": None,
                    "driverVersion": nv["driverVersion"],
                    "driverDate": None,
                    "videoProcessor": None,
                    "maxClockMHz": nv.get("maxClockMHz"),
                    "resolution": None,
                    "refreshRateHz": None,
                    "status": "OK",
                    "tier": tier,
                }
            )

    # Sort primary GPU first (dedicated highest tier first)
    primary_gpu = None
    if gpus:
        primary_gpu = max(
            gpus,
            key=lambda g: (0 if g["isIntegrated"] else 1, g["tier"]["score"], g["vramMB"] or 0),
        )

    # --- RAM ---
    vm = psutil.virtual_memory()
    ram_modules: List[Dict[str, Any]] = []
    if wmi_conn:
        try:
            for idx, m in enumerate(wmi_conn.Win32_PhysicalMemory()):
                cap = int(getattr(m, "Capacity", 0) or 0)
                speed = getattr(m, "ConfiguredClockSpeed", None) or getattr(m, "Speed", None)
                ram_modules.append(
                    {
                        "slot": getattr(m, "DeviceLocator", None) or f"DIMM {idx + 1}",
                        "capacityBytes": cap,
                        "speedMHz": int(speed) if speed else None,
                        "manufacturer": (getattr(m, "Manufacturer", None) or "Unknown").strip(),
                        "partNumber": (getattr(m, "PartNumber", None) or "").strip() or None,
                    }
                )
        except Exception:
            pass

    # --- Storage ---
    disk_types = _get_physical_disk_types()
    physical_disks: List[Dict[str, Any]] = []
    if wmi_conn:
        try:
            for d in wmi_conn.Win32_DiskDrive():
                model = (getattr(d, "Model", None) or "Unknown Drive").strip()
                size = int(getattr(d, "Size", 0) or 0)
                iface = (getattr(d, "InterfaceType", None) or "").strip() or None
                media_type = disk_types.get(model.lower())
                if not media_type:
                    low_m = model.lower()
                    if "nvme" in low_m:
                        media_type = "NVMe SSD"
                    elif "ssd" in low_m:
                        media_type = "SSD"
                    else:
                        media_type = (getattr(d, "MediaType", None) or "Unknown").strip()
                physical_disks.append(
                    {
                        "model": model,
                        "sizeBytes": size,
                        "interface": iface,
                        "mediaType": media_type,
                        "status": getattr(d, "Status", None) or "OK",
                    }
                )
        except Exception:
            pass

    volumes: List[Dict[str, Any]] = []
    total_storage_bytes = 0
    free_storage_bytes = 0
    for part in psutil.disk_partitions(all=False):
        opts_low = (part.opts or "").lower()
        if "cdrom" in opts_low or "removable" in opts_low or part.fstype == "":
            continue
        if "fixed" not in opts_low and opts_low != "":
            continue
        try:
            usage = psutil.disk_usage(part.mountpoint)
            volumes.append(
                {
                    "device": part.device,
                    "mountpoint": part.mountpoint,
                    "fstype": part.fstype,
                    "totalBytes": usage.total,
                    "usedBytes": usage.used,
                    "freeBytes": usage.free,
                    "percent": round(usage.percent, 1),
                }
            )
            total_storage_bytes += usage.total
            free_storage_bytes += usage.free
        except Exception:
            continue

    # --- OS / Motherboard / BIOS ---
    os_caption = f"Windows {platform.release()}"
    os_version = platform.version()
    os_build = platform.version().split(".")[-1] if "." in platform.version() else ""
    os_install_date = None
    motherboard = None
    bios_info = None
    system_model = None

    if wmi_conn:
        try:
            os_list = wmi_conn.Win32_OperatingSystem()
            if os_list:
                o = os_list[0]
                os_caption = (getattr(o, "Caption", None) or os_caption).strip()
                os_version = (getattr(o, "Version", None) or os_version).strip()
                os_build = (getattr(o, "BuildNumber", None) or os_build).strip()
                os_install_date = _format_wmi_date(getattr(o, "InstallDate", None))
        except Exception:
            pass
        try:
            bb = wmi_conn.Win32_BaseBoard()
            if bb:
                b = bb[0]
                motherboard = {
                    "manufacturer": (getattr(b, "Manufacturer", None) or "Unknown").strip(),
                    "product": (getattr(b, "Product", None) or "Unknown").strip(),
                    "version": (getattr(b, "Version", None) or "").strip() or None,
                }
        except Exception:
            pass
        try:
            bi = wmi_conn.Win32_BIOS()
            if bi:
                b = bi[0]
                bios_info = {
                    "manufacturer": (getattr(b, "Manufacturer", None) or "Unknown").strip(),
                    "version": (getattr(b, "SMBIOSBIOSVersion", None) or "").strip() or None,
                    "releaseDate": _format_wmi_date(getattr(b, "ReleaseDate", None)),
                }
        except Exception:
            pass
        try:
            cs = wmi_conn.Win32_ComputerSystem()
            if cs:
                c = cs[0]
                mfr = (getattr(c, "Manufacturer", None) or "").strip()
                mdl = (getattr(c, "Model", None) or "").strip()
                if mfr or mdl:
                    system_model = f"{mfr} {mdl}".strip()
        except Exception:
            pass

    boot_time = psutil.boot_time()
    power_plan = _get_active_power_plan()
    has_nvidia_smi = find_nvidia_smi() is not None

    return {
        "detectedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "hostname": platform.node(),
        "systemModel": system_model,
        "cpu": {
            "name": cpu_name,
            "vendor": cpu_vendor,
            "cores": cpu_cores,
            "threads": cpu_threads,
            "baseClockMHz": round(cpu_base_mhz, 0) if cpu_base_mhz else None,
            "maxClockMHz": round(cpu_max_mhz, 0) if cpu_max_mhz else None,
            "architecture": platform.machine(),
            "socket": cpu_socket,
            "l2CacheKB": cpu_l2_kb,
            "l3CacheKB": cpu_l3_kb,
            "virtualizationEnabled": cpu_virtualization,
            "tier": cpu_tier,
        },
        "gpus": gpus,
        "primaryGpu": primary_gpu,
        "hasMultiGpu": len(gpus) > 1,
        "memory": {
            "totalBytes": vm.total,
            "totalGB": round(vm.total / (1024 ** 3), 2),
            "installedBytes": sum(m["capacityBytes"] for m in ram_modules) or vm.total,
            "moduleCount": len(ram_modules),
            "maxSpeedMHz": max((m["speedMHz"] or 0 for m in ram_modules), default=0) or None,
            "modules": ram_modules,
        },
        "storage": {
            "totalBytes": total_storage_bytes,
            "freeBytes": free_storage_bytes,
            "usedBytes": max(0, total_storage_bytes - free_storage_bytes),
            "volumes": volumes,
            "physicalDisks": physical_disks,
            "hasSSD": any(
                "ssd" in (d.get("mediaType") or "").lower() or "nvme" in (d.get("mediaType") or "").lower()
                for d in physical_disks
            ),
        },
        "os": {
            "name": os_caption,
            "version": os_version,
            "build": os_build,
            "architecture": platform.architecture()[0],
            "installDate": os_install_date,
            "bootTime": boot_time,
            "uptimeSeconds": int(max(0, time.time() - boot_time)),
        },
        "motherboard": motherboard,
        "bios": bios_info,
        "powerPlan": power_plan,
        "capabilities": {
            "wmi": wmi_conn is not None,
            "nvidiaSmi": has_nvidia_smi,
            "platform": platform.system(),
        },
    }
