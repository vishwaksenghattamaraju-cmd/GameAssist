"""Real-time Windows performance monitoring module for GameAssist.

Reads genuine hardware telemetry via psutil, Windows PDH GPU Performance Counters
(works across Intel, AMD, and NVIDIA GPUs), nvidia-smi (when an NVIDIA GPU is present),
and WMI thermal namespaces (ACPI / LibreHardwareMonitor / OpenHardwareMonitor).

Never fabricates temperatures, clocks, GPU stats, FPS, or frame times.
When a sensor is unavailable, returns available=False with a clear explanation.
"""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import os
import re
import subprocess
import time
from typing import Any, Dict, List, Optional

import psutil

from hardware_detector import find_nvidia_smi

try:
    import pythoncom  # type: ignore
    import wmi  # type: ignore

    HAS_WMI = True
except Exception:
    pythoncom = None
    wmi = None
    HAS_WMI = False


# ---------------------------------------------------------------------------
# Lightweight native Windows PDH client for fast GPU Engine & Memory metrics
# ---------------------------------------------------------------------------
PDH_FMT_DOUBLE = 0x00000200
PDH_FMT_LARGE = 0x00000400
PDH_MORE_DATA = 0x800007D2


class _PDH_FMT_COUNTERVALUE_DOUBLE(ctypes.Structure):
    _fields_ = [("CStatus", wt.DWORD), ("doubleValue", ctypes.c_double)]


class _PDH_FMT_COUNTERVALUE_ITEM_W(ctypes.Structure):
    _fields_ = [("szName", wt.LPWSTR), ("FmtValue", _PDH_FMT_COUNTERVALUE_DOUBLE)]


class WindowsGpuPdhMonitor:
    """Queries Windows 10/11 GPU Engine and GPU Adapter Memory PDH counters."""

    def __init__(self) -> None:
        self.available = False
        self._pdh = None
        self._query = wt.HANDLE()
        self._eng_counter = wt.HANDLE()
        self._ded_counter = wt.HANDLE()
        self._shr_counter = wt.HANDLE()
        self._primed = False
        self._init()

    def _init(self) -> None:
        if os.name != "nt":
            return
        try:
            pdh = ctypes.WinDLL("pdh.dll")
            pdh.PdhOpenQueryW.argtypes = [wt.LPCWSTR, ctypes.c_size_t, ctypes.POINTER(wt.HANDLE)]
            pdh.PdhOpenQueryW.restype = ctypes.c_long
            pdh.PdhAddEnglishCounterW.argtypes = [
                wt.HANDLE,
                wt.LPCWSTR,
                ctypes.c_size_t,
                ctypes.POINTER(wt.HANDLE),
            ]
            pdh.PdhAddEnglishCounterW.restype = ctypes.c_long
            pdh.PdhCollectQueryData.argtypes = [wt.HANDLE]
            pdh.PdhCollectQueryData.restype = ctypes.c_long
            pdh.PdhGetFormattedCounterArrayW.argtypes = [
                wt.HANDLE,
                wt.DWORD,
                ctypes.POINTER(wt.DWORD),
                ctypes.POINTER(wt.DWORD),
                ctypes.c_void_p,
            ]
            pdh.PdhGetFormattedCounterArrayW.restype = ctypes.c_long

            if pdh.PdhOpenQueryW(None, 0, ctypes.byref(self._query)) != 0:
                return
            r1 = pdh.PdhAddEnglishCounterW(
                self._query,
                r"\GPU Engine(*)\Utilization Percentage",
                0,
                ctypes.byref(self._eng_counter),
            )
            r2 = pdh.PdhAddEnglishCounterW(
                self._query,
                r"\GPU Adapter Memory(*)\Dedicated Usage",
                0,
                ctypes.byref(self._ded_counter),
            )
            r3 = pdh.PdhAddEnglishCounterW(
                self._query,
                r"\GPU Adapter Memory(*)\Shared Usage",
                0,
                ctypes.byref(self._shr_counter),
            )
            if r1 == 0 or r2 == 0 or r3 == 0:
                self._pdh = pdh
                self.available = True
                # Prime first sample so next read has a valid rate delta
                pdh.PdhCollectQueryData(self._query)
                self._primed = True
        except Exception:
            self.available = False

    def _read_array(self, counter: wt.HANDLE) -> Dict[str, float]:
        if not self._pdh or not counter:
            return {}
        buf_size = wt.DWORD(0)
        item_count = wt.DWORD(0)
        status = self._pdh.PdhGetFormattedCounterArrayW(
            counter, PDH_FMT_DOUBLE, ctypes.byref(buf_size), ctypes.byref(item_count), None
        )
        if (status & 0xFFFFFFFF) != PDH_MORE_DATA and status != 0:
            return {}
        if buf_size.value == 0:
            return {}
        buf = (ctypes.c_byte * buf_size.value)()
        status = self._pdh.PdhGetFormattedCounterArrayW(
            counter,
            PDH_FMT_DOUBLE,
            ctypes.byref(buf_size),
            ctypes.byref(item_count),
            ctypes.byref(buf),
        )
        if status != 0:
            return {}
        items = ctypes.cast(buf, ctypes.POINTER(_PDH_FMT_COUNTERVALUE_ITEM_W))
        result: Dict[str, float] = {}
        for i in range(item_count.value):
            name = items[i].szName or ""
            val = float(items[i].FmtValue.doubleValue)
            if val >= 0:
                result[name] = val
        return result

    def sample(self) -> Optional[Dict[str, Any]]:
        if not self.available or not self._pdh:
            return None
        try:
            rc = self._pdh.PdhCollectQueryData(self._query)
            if rc != 0:
                return None

            eng_vals = self._read_array(self._eng_counter)
            ded_vals = self._read_array(self._ded_counter)
            shr_vals = self._read_array(self._shr_counter)

            # Aggregate per adapter LUID and engine type (Task Manager style: max engine util per LUID)
            luid_engines: Dict[str, Dict[str, float]] = {}
            for name, val in eng_vals.items():
                m_luid = re.search(r"luid_(0x[0-9a-fA-F]+_0x[0-9a-fA-F]+)", name)
                m_eng = re.search(r"engtype_([^_]+)", name)
                luid = m_luid.group(1) if m_luid else "default"
                eng = (m_eng.group(1) if m_eng else "other").lower()
                luid_engines.setdefault(luid, {})
                luid_engines[luid][eng] = luid_engines[luid].get(eng, 0.0) + val

            dedicated_bytes = 0.0
            shared_bytes = 0.0
            luid_mem: Dict[str, Dict[str, float]] = {}
            for name, val in ded_vals.items():
                m_luid = re.search(r"luid_(0x[0-9a-fA-F]+_0x[0-9a-fA-F]+)", name)
                luid = m_luid.group(1) if m_luid else "default"
                luid_mem.setdefault(luid, {"dedicated": 0.0, "shared": 0.0})
                luid_mem[luid]["dedicated"] += val
                dedicated_bytes += val
            for name, val in shr_vals.items():
                m_luid = re.search(r"luid_(0x[0-9a-fA-F]+_0x[0-9a-fA-F]+)", name)
                luid = m_luid.group(1) if m_luid else "default"
                luid_mem.setdefault(luid, {"dedicated": 0.0, "shared": 0.0})
                luid_mem[luid]["shared"] += val
                shared_bytes += val

            adapter_utils: Dict[str, float] = {}
            for luid, engines in luid_engines.items():
                peak = max(engines.values()) if engines else 0.0
                adapter_utils[luid] = round(min(100.0, peak), 1)

            overall_util = max(adapter_utils.values()) if adapter_utils else 0.0
            return {
                "overallUtilPercent": round(min(100.0, overall_util), 1),
                "dedicatedUsedBytes": int(dedicated_bytes),
                "sharedUsedBytes": int(shared_bytes),
                "adapters": {
                    luid: {
                        "utilPercent": adapter_utils.get(luid, 0.0),
                        "dedicatedUsedBytes": int(luid_mem.get(luid, {}).get("dedicated", 0.0)),
                        "sharedUsedBytes": int(luid_mem.get(luid, {}).get("shared", 0.0)),
                    }
                    for luid in set(adapter_utils.keys()) | set(luid_mem.keys())
                },
            }
        except Exception:
            return None


def _metric(
    value: Optional[float],
    source: Optional[str] = None,
    reason: Optional[str] = None,
    unit: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "value": value,
        "available": value is not None,
        "source": source if value is not None else None,
        "reason": None if value is not None else (reason or "Not exposed by hardware or OS"),
        "unit": unit,
    }


class PerformanceMonitor:
    """Maintains stateful delta counters and returns live system telemetry snapshots."""

    def __init__(self, hardware: Optional[Dict[str, Any]] = None) -> None:
        self.hardware = hardware or {}
        self.pdh = WindowsGpuPdhMonitor()
        self.nvidia_smi = find_nvidia_smi()
        self._last_time = time.monotonic()
        self._last_disk = self._safe_disk_io()
        self._last_net = self._safe_net_io()
        # Prime psutil CPU percent
        psutil.cpu_percent(interval=None)
        psutil.cpu_percent(interval=None, percpu=True)
        # Cache thermal probe result to avoid slow WMI failures every tick
        self._cpu_temp_backoff_until = 0.0
        self._last_cpu_temp_reason = "CPU temperature sensor not yet probed."
        # Cache RTSS/PresentMon process detection to avoid scanning all PIDs every tick
        self._rtss_cache_until = 0.0
        self._rtss_detected = False

    def close(self) -> None:
        if self.pdh and self.pdh.available and self.pdh._pdh and self.pdh._query:
            try:
                self.pdh._pdh.PdhCloseQuery.argtypes = [wt.HANDLE]
                self.pdh._pdh.PdhCloseQuery(self.pdh._query)
                self.pdh.available = False
            except Exception:
                pass

    def set_hardware(self, hardware: Dict[str, Any]) -> None:
        self.hardware = hardware

    def _safe_disk_io(self):
        try:
            return psutil.disk_io_counters()
        except Exception:
            return None

    def _safe_net_io(self):
        try:
            return psutil.net_io_counters()
        except Exception:
            return None

    def _read_nvidia_live(self) -> List[Dict[str, Any]]:
        if not self.nvidia_smi:
            return []
        try:
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            res = subprocess.run(
                [
                    self.nvidia_smi,
                    "--query-gpu=index,name,utilization.gpu,utilization.memory,memory.used,memory.total,temperature.gpu,clocks.current.graphics,clocks.current.memory,power.draw",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                text=True,
                timeout=2.0,
                creationflags=creationflags,
                encoding="utf-8",
                errors="replace",
            )
            if res.returncode != 0 or not res.stdout.strip():
                return []
            out: List[Dict[str, Any]] = []
            for line in res.stdout.strip().splitlines():
                p = [x.strip() for x in line.split(",")]
                if len(p) < 7:
                    continue

                def _f(idx: int) -> Optional[float]:
                    if idx >= len(p) or p[idx] in ("", "[N/A]", "N/A", "Not Supported"):
                        return None
                    try:
                        return float(p[idx])
                    except Exception:
                        return None

                out.append(
                    {
                        "index": int(p[0]) if p[0].isdigit() else len(out),
                        "name": p[1],
                        "utilPercent": _f(2),
                        "memControllerPercent": _f(3),
                        "vramUsedMB": _f(4),
                        "vramTotalMB": _f(5),
                        "tempC": _f(6),
                        "clockMHz": _f(7),
                        "memClockMHz": _f(8),
                        "powerW": _f(9),
                    }
                )
            return out
        except Exception:
            return []

    def _read_cpu_temperature(self) -> Dict[str, Any]:
        now = time.monotonic()
        if now < self._cpu_temp_backoff_until:
            return _metric(None, reason=self._last_cpu_temp_reason, unit="°C")

        if HAS_WMI and wmi:
            try:
                if pythoncom:
                    pythoncom.CoInitialize()
            except Exception:
                pass
            # 1. Try LibreHardwareMonitor / OpenHardwareMonitor if user runs it
            for ns in (r"root\LibreHardwareMonitor", r"root\OpenHardwareMonitor"):
                try:
                    c = wmi.WMI(namespace=ns)
                    sensors = c.Sensor()
                    cpu_temps = []
                    for s in sensors:
                        if getattr(s, "SensorType", "") == "Temperature" and "cpu" in str(getattr(s, "Parent", "")).lower():
                            val = getattr(s, "Value", None)
                            if val is not None and 10.0 <= float(val) <= 120.0:
                                cpu_temps.append((str(getattr(s, "Name", "")), float(val)))
                    if cpu_temps:
                        # Prefer Package / Tdie / Tctl
                        preferred = [t for t in cpu_temps if any(k in t[0].lower() for k in ("package", "tctl", "tdie", "core average"))]
                        chosen = preferred[0][1] if preferred else max(t[1] for t in cpu_temps)
                        return _metric(round(chosen, 1), source=ns.split("\\")[-1], unit="°C")
                except Exception:
                    continue

            # 2. Try standard Windows ACPI thermal zone
            try:
                c = wmi.WMI(namespace=r"root\wmi")
                zones = c.MSAcpi_ThermalZoneTemperature()
                temps = []
                for z in zones:
                    raw = getattr(z, "CurrentTemperature", None)
                    if raw:
                        celsius = (float(raw) / 10.0) - 273.15
                        if 10.0 <= celsius <= 115.0:
                            temps.append(celsius)
                if temps:
                    return _metric(round(max(temps), 1), source="ACPI Thermal Zone", unit="°C")
                self._last_cpu_temp_reason = (
                    "Your system BIOS/firmware does not expose CPU temperature via standard Windows ACPI thermal zones. "
                    "Running GameAssist as Administrator or having LibreHardwareMonitor open enables CPU sensor readings."
                )
            except Exception as exc:
                msg = str(exc)
                if "access denied" in msg.lower() or "0x80041003" in msg.lower():
                    self._last_cpu_temp_reason = (
                        "Reading CPU temperature on Windows requires Administrator privileges or a companion sensor "
                        "provider (e.g., LibreHardwareMonitor)."
                    )
                else:
                    self._last_cpu_temp_reason = (
                        "CPU temperature is not exposed by this hardware through standard Windows WMI APIs. "
                        "Install/run LibreHardwareMonitor for direct MSR/super-I/O readings."
                    )
        else:
            self._last_cpu_temp_reason = "WMI Python library is unavailable in this environment."

        # Back off repeated expensive failing WMI calls for 30 seconds
        self._cpu_temp_backoff_until = now + 30.0
        return _metric(None, reason=self._last_cpu_temp_reason, unit="°C")

    def _read_fps_and_frametime(self) -> Dict[str, Any]:
        """Honestly report FPS/frame-time availability without fabricating values."""
        now = time.monotonic()
        if now >= self._rtss_cache_until:
            self._rtss_cache_until = now + 10.0
            rtss_running = False
            try:
                for p in psutil.process_iter(["name"]):
                    nm = (p.info.get("name") or "").lower()
                    if nm in ("rtss.exe", "rtsshooksloader64.exe", "presentmon.exe"):
                        rtss_running = True
                        break
            except Exception:
                pass
            self._rtss_detected = rtss_running

        if self._rtss_detected:
            reason = (
                "An external capture utility (RTSS/PresentMon) was detected, but direct shared-memory/ETW "
                "frame capture requires an active fullscreen/borderless game hook and administrator permission."
            )
        else:
            reason = (
                "Windows does not expose global game FPS or frame-time without a graphics-layer capture hook "
                "(such as PresentMon ETW or RivaTuner Statistics Server). Start a game with a supported overlay "
                "to measure real FPS."
            )
        return {
            "fps": _metric(None, reason=reason, unit="FPS"),
            "frameTimeMs": _metric(None, reason=reason, unit="ms"),
        }

    def sample(self) -> Dict[str, Any]:
        now_wall = time.time()
        now_mono = time.monotonic()
        dt = max(0.05, now_mono - self._last_time)
        self._last_time = now_mono

        # CPU
        cpu_percent = round(psutil.cpu_percent(interval=None), 1)
        per_core = [round(v, 1) for v in psutil.cpu_percent(interval=None, percpu=True)]
        cpu_clock_mhz: Optional[float] = None
        cpu_clock_reason = "CPU frequency is not exposed by this OS/driver."
        try:
            freq = psutil.cpu_freq()
            if freq and freq.current and freq.current > 0:
                cpu_clock_mhz = round(freq.current, 0)
        except Exception:
            pass
        cpu_temp = self._read_cpu_temperature()

        # RAM
        vm = psutil.virtual_memory()
        swap = psutil.swap_memory()

        # Disk I/O rates
        cur_disk = self._safe_disk_io()
        disk_read_bps = 0.0
        disk_write_bps = 0.0
        if cur_disk and self._last_disk:
            disk_read_bps = max(0.0, (cur_disk.read_bytes - self._last_disk.read_bytes) / dt)
            disk_write_bps = max(0.0, (cur_disk.write_bytes - self._last_disk.write_bytes) / dt)
        self._last_disk = cur_disk

        # Network I/O rates
        cur_net = self._safe_net_io()
        net_rx_bps = 0.0
        net_tx_bps = 0.0
        if cur_net and self._last_net:
            net_rx_bps = max(0.0, (cur_net.bytes_recv - self._last_net.bytes_recv) / dt)
            net_tx_bps = max(0.0, (cur_net.bytes_sent - self._last_net.bytes_sent) / dt)
        self._last_net = cur_net

        # Storage live free space
        storage_total = 0
        storage_free = 0
        volumes = []
        for part in psutil.disk_partitions(all=False):
            if "cdrom" in part.opts or part.fstype == "":
                continue
            try:
                u = psutil.disk_usage(part.mountpoint)
                storage_total += u.total
                storage_free += u.free
                volumes.append(
                    {
                        "device": part.device,
                        "totalBytes": u.total,
                        "usedBytes": u.used,
                        "freeBytes": u.free,
                        "percent": round(u.percent, 1),
                    }
                )
            except Exception:
                continue

        # GPU telemetry (multi-GPU: nvidia-smi + Windows PDH counters)
        nv_live = self._read_nvidia_live()
        pdh_live = self.pdh.sample()
        hw_gpus = self.hardware.get("gpus") or []

        gpu_snapshots: List[Dict[str, Any]] = []
        if hw_gpus:
            for g in hw_gpus:
                nv_match = None
                if g.get("nvidiaIndex") is not None:
                    nv_match = next((n for n in nv_live if n["index"] == g["nvidiaIndex"]), None)

                if nv_match:
                    raw_util = nv_match["utilPercent"]
                    util_clamped = round(max(0.0, min(100.0, raw_util)), 1) if raw_util is not None else None
                    util = _metric(util_clamped, source="nvidia-smi", unit="%")
                    vram_used_mb = nv_match["vramUsedMB"]
                    vram_total_mb = nv_match["vramTotalMB"] or g.get("vramMB")
                    vram_pct = (
                        round(max(0.0, min(100.0, (vram_used_mb / vram_total_mb) * 100.0)), 1)
                        if vram_used_mb is not None and vram_total_mb is not None and vram_total_mb > 0
                        else None
                    )
                    temp = _metric(
                        round(nv_match["tempC"], 1) if nv_match["tempC"] is not None else None,
                        source="nvidia-smi",
                        reason="NVIDIA driver did not report GPU temperature.",
                        unit="°C",
                    )
                    clk = _metric(
                        round(nv_match["clockMHz"], 0) if nv_match["clockMHz"] is not None else None,
                        source="nvidia-smi",
                        reason="NVIDIA driver did not report current graphics clock.",
                        unit="MHz",
                    )
                    power = _metric(
                        round(nv_match["powerW"], 1) if nv_match["powerW"] is not None else None,
                        source="nvidia-smi",
                        reason="Power telemetry not supported by this GPU.",
                        unit="W",
                    )
                    gpu_snapshots.append(
                        {
                            "id": g["id"],
                            "name": g["name"],
                            "vendor": g["vendor"],
                            "type": g["type"],
                            "isIntegrated": g["isIntegrated"],
                            "utilization": util,
                            "vramUsedMB": _metric(round(vram_used_mb, 0) if vram_used_mb is not None else None, source="nvidia-smi", unit="MB"),
                            "vramTotalMB": vram_total_mb,
                            "vramPercent": _metric(vram_pct, source="nvidia-smi", unit="%"),
                            "sharedUsedMB": _metric(None, reason="Shared GPU memory breakdown provided via Windows PDH.", unit="MB"),
                            "temperature": temp,
                            "clockMHz": clk,
                            "powerW": power,
                        }
                    )
                else:
                    # Intel / AMD / fallback via Windows PDH counters
                    if pdh_live:
                        multi_pdh = sum(1 for x in hw_gpus if x.get("nvidiaIndex") is None) > 1
                        util_source = (
                            "Windows PDH GPU Engine (combined)" if multi_pdh else "Windows PDH GPU Engine"
                        )
                        util_val = round(max(0.0, min(100.0, float(pdh_live["overallUtilPercent"]))), 1)
                        ded_mb = round(max(0.0, pdh_live["dedicatedUsedBytes"] / (1024 * 1024)), 1)
                        shr_mb = round(max(0.0, pdh_live["sharedUsedBytes"] / (1024 * 1024)), 1)
                        vram_total_mb = g.get("vramMB")
                        # Avoid falsely attributing combined multi-adapter VRAM to a single adapter
                        if multi_pdh:
                            ded_metric = _metric(
                                None,
                                reason="Multiple non-NVIDIA GPUs detected; Windows PDH cannot uniquely bind VRAM usage to each adapter without vendor APIs.",
                                unit="MB",
                            )
                            vram_pct_metric = _metric(
                                None,
                                reason="Per-adapter VRAM % is unavailable across multiple non-NVIDIA GPUs via generic PDH.",
                                unit="%",
                            )
                        else:
                            vram_pct = (
                                round(max(0.0, min(100.0, (ded_mb / vram_total_mb) * 100.0)), 1)
                                if vram_total_mb and vram_total_mb > 0 and ded_mb > 0
                                else None
                            )
                            vram_reason = (
                                "Integrated graphics use dynamically shared system RAM rather than fixed dedicated VRAM."
                                if g.get("isIntegrated") and ded_mb == 0
                                else None
                            )
                            ded_metric = _metric(
                                ded_mb if ded_mb > 0 else None,
                                source="Windows PDH GPU Memory",
                                reason=vram_reason,
                                unit="MB",
                            )
                            vram_pct_metric = _metric(
                                vram_pct,
                                source="Windows PDH GPU Memory",
                                reason=vram_reason,
                                unit="%",
                            )
                        gpu_snapshots.append(
                            {
                                "id": g["id"],
                                "name": g["name"],
                                "vendor": g["vendor"],
                                "type": g["type"],
                                "isIntegrated": g["isIntegrated"],
                                "utilization": _metric(util_val, source=util_source, unit="%"),
                                "vramUsedMB": ded_metric,
                                "vramTotalMB": vram_total_mb,
                                "vramPercent": vram_pct_metric,
                                "sharedUsedMB": _metric(
                                    None if multi_pdh else shr_mb,
                                    source="Windows PDH GPU Memory",
                                    reason="Per-adapter shared memory breakdown unavailable across multiple non-NVIDIA GPUs." if multi_pdh else None,
                                    unit="MB",
                                ),
                                "temperature": _metric(
                                    None,
                                    reason=f"{g['name']} does not expose GPU temperature via standard Windows APIs without vendor-specific kernel tools.",
                                    unit="°C",
                                ),
                                "clockMHz": _metric(
                                    None,
                                    reason=f"{g['name']} does not expose real-time GPU clock speed via standard unprivileged Windows APIs.",
                                    unit="MHz",
                                ),
                                "powerW": _metric(
                                    None,
                                    reason="GPU board power draw is not exposed by standard Windows APIs for this adapter.",
                                    unit="W",
                                ),
                            }
                        )
                    else:
                        gpu_snapshots.append(
                            {
                                "id": g["id"],
                                "name": g["name"],
                                "vendor": g["vendor"],
                                "type": g["type"],
                                "isIntegrated": g["isIntegrated"],
                                "utilization": _metric(None, reason="Windows GPU Engine PDH counters are unavailable on this system.", unit="%"),
                                "vramUsedMB": _metric(None, reason="GPU memory counters are unavailable.", unit="MB"),
                                "vramTotalMB": g.get("vramMB"),
                                "vramPercent": _metric(None, reason="GPU memory counters are unavailable.", unit="%"),
                                "sharedUsedMB": _metric(None, reason="GPU shared memory counters are unavailable.", unit="MB"),
                                "temperature": _metric(None, reason="GPU temperature sensor not exposed by Windows APIs.", unit="°C"),
                                "clockMHz": _metric(None, reason="GPU clock speed not exposed by Windows APIs.", unit="MHz"),
                                "powerW": _metric(None, reason="GPU power draw not exposed.", unit="W"),
                            }
                        )

        primary_id = (self.hardware.get("primaryGpu") or {}).get("id")
        primary_gpu_snap = next((g for g in gpu_snapshots if g["id"] == primary_id), gpu_snapshots[0] if gpu_snapshots else None)

        fps_data = self._read_fps_and_frametime()
        uptime_seconds = int(max(0, now_wall - psutil.boot_time()))

        return {
            "timestamp": now_wall,
            "cpu": {
                "utilization": _metric(cpu_percent, source="psutil", unit="%"),
                "perCore": per_core,
                "clockMHz": _metric(cpu_clock_mhz, source="psutil", reason=cpu_clock_reason, unit="MHz"),
                "temperature": cpu_temp,
            },
            "memory": {
                "totalBytes": vm.total,
                "usedBytes": vm.used,
                "availableBytes": vm.available,
                "percent": round(vm.percent, 1),
                "swapTotalBytes": swap.total,
                "swapUsedBytes": swap.used,
                "swapPercent": round(swap.percent, 1),
            },
            "gpu": primary_gpu_snap,
            "gpus": gpu_snapshots,
            "storage": {
                "totalBytes": storage_total,
                "freeBytes": storage_free,
                "usedBytes": max(0, storage_total - storage_free),
                "readBps": round(disk_read_bps, 0),
                "writeBps": round(disk_write_bps, 0),
                "volumes": volumes,
            },
            "network": {
                "rxBps": round(net_rx_bps, 0),
                "txBps": round(net_tx_bps, 0),
            },
            "gaming": fps_data,
            "uptimeSeconds": uptime_seconds,
            "processCount": len(psutil.pids()),
        }
