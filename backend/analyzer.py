"""Intelligent gaming performance analyzer & safe optimization advisor.

Carefully avoids claiming a definite bottleneck from a single metric. Explains
that real-world bottlenecks depend on the game, resolution, settings, and workload.
Only suggests safe, non-destructive optimizations (no overclocking, voltage, or registry tweaks).
"""

from __future__ import annotations

from typing import Any, Dict, List


def analyze_performance(
    hardware: Dict[str, Any],
    metrics: Dict[str, Any],
    processes: List[Dict[str, Any]],
) -> Dict[str, Any]:
    findings: List[Dict[str, Any]] = []
    recommendations: List[Dict[str, Any]] = []
    score = 100

    cpu_hw = hardware.get("cpu") or {}
    gpu_hw = hardware.get("primaryGpu") or {}
    mem_hw = hardware.get("memory") or {}
    stor_hw = hardware.get("storage") or {}

    cpu_util = (metrics.get("cpu", {}).get("utilization") or {}).get("value")
    cpu_temp = (metrics.get("cpu", {}).get("temperature") or {}).get("value")
    cpu_clk = (metrics.get("cpu", {}).get("clockMHz") or {}).get("value")
    cpu_max_clk = cpu_hw.get("maxClockMHz")

    gpu_snap = metrics.get("gpu") or {}
    gpu_util = (gpu_snap.get("utilization") or {}).get("value")
    gpu_temp = (gpu_snap.get("temperature") or {}).get("value")
    vram_pct = (gpu_snap.get("vramPercent") or {}).get("value")

    ram_pct_raw = (metrics.get("memory") or {}).get("percent")
    ram_pct = float(ram_pct_raw) if ram_pct_raw is not None else None
    ram_total_gb = float(mem_hw.get("totalGB") or 0)
    avail_bytes = (metrics.get("memory") or {}).get("availableBytes")
    ram_avail_gb = round(float(avail_bytes) / (1024 ** 3), 1) if avail_bytes is not None else None

    # --- 1. CPU & GPU Utilization / Potential Bottleneck Analysis ---
    if cpu_util is not None and gpu_util is not None:
        if cpu_util >= 85 and gpu_util < 65:
            score -= 18
            findings.append(
                {
                    "id": "potential-cpu-bound",
                    "severity": "warning",
                    "category": "Bottleneck Estimate",
                    "title": "Possible CPU-Bound Workload",
                    "metric": f"CPU {cpu_util:.0f}% vs GPU {gpu_util:.0f}%",
                    "detail": (
                        "CPU usage is currently high while GPU usage has headroom. This pattern can indicate a "
                        "CPU-limited workload, though a single snapshot cannot confirm a permanent bottleneck—it "
                        "depends heavily on the specific game, resolution, frame-rate cap, and background apps."
                    ),
                }
            )
            recommendations.append(
                {
                    "id": "reduce-cpu-load",
                    "priority": "high",
                    "category": "Background Load",
                    "title": "Reduce background CPU activity before gaming",
                    "detail": "Close unnecessary browsers, launchers, or updater tasks competing for CPU threads.",
                    "impact": "Improves frame pacing and reduces sudden stutters.",
                }
            )
        elif gpu_util >= 90 and cpu_util < 70:
            score -= 10
            findings.append(
                {
                    "id": "potential-gpu-bound",
                    "severity": "info",
                    "category": "Bottleneck Estimate",
                    "title": "GPU Working Near Full Capacity",
                    "metric": f"GPU {gpu_util:.0f}% vs CPU {cpu_util:.0f}%",
                    "detail": (
                        "High GPU utilization with moderate CPU usage typically indicates a GPU-limited scene—often "
                        "normal while gaming at higher settings or resolutions. Exact bottleneck behavior depends "
                        "on the game engine, resolution, and graphics preset."
                    ),
                }
            )
            recommendations.append(
                {
                    "id": "lower-gpu-settings",
                    "priority": "medium",
                    "category": "In-Game Settings",
                    "title": "Adjust GPU-heavy graphics settings",
                    "detail": "Lower shadows, volumetric fog, ambient occlusion, ray tracing, or switch on upscaling (FSR/DLSS/XeSS) to gain FPS safely.",
                    "impact": "Directly raises frame rate when GPU utilization is maxed out.",
                }
            )
        elif cpu_util >= 85:
            score -= 16
            findings.append(
                {
                    "id": "high-cpu-load",
                    "severity": "warning",
                    "category": "CPU",
                    "title": "High Current CPU Utilization",
                    "metric": f"{cpu_util:.0f}%",
                    "detail": "Overall CPU load is elevated right now. Sustained high CPU usage outside a game can steal frame-time headroom and cause micro-stutters.",
                }
            )

    elif cpu_util is not None and cpu_util >= 85:
        score -= 16
        findings.append(
            {
                "id": "high-cpu-only",
                "severity": "warning",
                "category": "CPU",
                "title": "High Current CPU Utilization",
                "metric": f"{cpu_util:.0f}%",
                "detail": "CPU utilization is high. Combined with GPU metrics this helps estimate workload balance; check the Process Monitor to see which apps are active.",
            }
        )

    # --- 2. Integrated / Low-Tier GPU Advisory ---
    if gpu_hw.get("isIntegrated"):
        score -= 14
        findings.append(
            {
                "id": "integrated-gpu",
                "severity": "info",
                "category": "Hardware Capability",
                "title": "Integrated Graphics Detected",
                "metric": gpu_hw.get("name", "Integrated GPU"),
                "detail": (
                    f"{gpu_hw.get('name', 'Your GPU')} shares system RAM and has limited 3D throughput compared to "
                    "dedicated gaming GPUs. Esports, indie, and older titles run best at 720p–1080p Low/Medium settings."
                ),
            }
        )
        recommendations.append(
            {
                "id": "igpu-settings",
                "priority": "medium",
                "category": "In-Game Settings",
                "title": "Optimize for integrated graphics",
                "detail": "Play at 720p or 900p with low shadows, disabled anti-aliasing, and performance upscaling where supported.",
                "impact": "Substantially improves smoothness on integrated GPUs.",
            }
        )

    # --- 3. VRAM Pressure ---
    if vram_pct is not None and vram_pct >= 88:
        score -= 12
        findings.append(
            {
                "id": "high-vram",
                "severity": "warning",
                "category": "GPU Memory",
                "title": "High VRAM Utilization",
                "metric": f"{vram_pct:.0f}%",
                "detail": "Dedicated GPU memory is nearly full. Running out of VRAM can force texture swapping to system RAM, resulting in heavy frame-time spikes.",
            }
        )
        recommendations.append(
            {
                "id": "lower-textures",
                "priority": "high",
                "category": "In-Game Settings",
                "title": "Lower Texture Quality to free VRAM",
                "detail": "Reducing Texture Quality by one notch (e.g., Ultra → High or High → Medium) sharply drops VRAM usage.",
                "impact": "Prevents stuttering from VRAM overflow.",
            }
        )

    # --- 4. RAM Capacity & Current Usage ---
    if ram_pct is not None and ram_pct >= 85:
        score -= 18
        avail_text = f"{ram_avail_gb:.1f} GiB free" if ram_avail_gb is not None else "availability unknown"
        findings.append(
            {
                "id": "high-ram-usage",
                "severity": "critical",
                "category": "Memory",
                "title": "High Memory Pressure",
                "metric": f"{ram_pct:.0f}% used ({avail_text})",
                "detail": "System memory is nearly full. Windows may begin paging active data to disk, causing severe stutters and slow alt-tabbing.",
            }
        )
        recommendations.append(
            {
                "id": "close-ram-apps",
                "priority": "high",
                "category": "Background Load",
                "title": "Close memory-heavy background apps",
                "detail": "Open the Process Monitor and close unused browser tabs, Electron apps, or editors consuming hundreds of MB before launching a game.",
                "impact": "Frees RAM and prevents disk paging stutter.",
            }
        )
    elif ram_total_gb < 8.5:
        score -= 15
        findings.append(
            {
                "id": "low-ram-total",
                "severity": "warning",
                "category": "Memory",
                "title": "Limited Total System RAM",
                "metric": f"{ram_total_gb:.1f} GB total",
                "detail": "Modern AAA games increasingly require 12–16 GB of system RAM. With 8 GB or less, keeping background apps closed is essential.",
            }
        )

    # --- 5. Storage Free Space & SSD ---
    volumes = (metrics.get("storage") or {}).get("volumes") or []
    low_drives = [
        v for v in volumes
        if v.get("totalBytes", 0) > 0
        and ((v.get("percent") is not None and v.get("percent") >= 85) or v.get("freeBytes", 0) < 20 * (1024 ** 3))
    ]
    if low_drives:
        score -= 12
        drv = low_drives[0]
        free_gb = round(drv["freeBytes"] / (1024 ** 3), 1)
        findings.append(
            {
                "id": "low-storage",
                "severity": "warning",
                "category": "Storage",
                "title": f"Low Free Space on {drv['device']}",
                "metric": f"{free_gb:.1f} GB free ({drv['percent']:.0f}% full)",
                "detail": "Keeping drives near capacity slows SSD write performance, shader caching, and Windows virtual memory paging, and leaves little room for game updates.",
            }
        )
        recommendations.append(
            {
                "id": "free-storage",
                "priority": "medium",
                "category": "Storage",
                "title": f"Free up space on {drv['device']}",
                "detail": "Uninstall unused games, clear temporary downloads, or use Windows Disk Cleanup to keep at least 15–20% free space.",
                "impact": "Maintains consistent SSD speed and smoother game updates.",
            }
        )

    if not stor_hw.get("hasSSD"):
        score -= 8
        findings.append(
            {
                "id": "no-ssd",
                "severity": "info",
                "category": "Storage",
                "title": "No SSD Detected",
                "metric": "Mechanical HDD / Unknown",
                "detail": "Mechanical hard drives cause slower loading times and texture streaming in modern open-world titles.",
            }
        )

    # --- 6. Thermal / Throttling Indicators (only when sensors exist) ---
    if cpu_temp is not None and cpu_temp >= 90:
        score -= 22
        findings.append(
            {
                "id": "cpu-hot",
                "severity": "critical",
                "category": "Thermals",
                "title": "Elevated CPU Temperature (Possible Throttling)",
                "metric": f"{cpu_temp:.0f}°C",
                "detail": "CPU temperature is very high. Many processors reduce clock speed above 90°C to protect hardware.",
            }
        )
        recommendations.append(
            {
                "id": "cooling-check",
                "priority": "high",
                "category": "Cooling & Airflow",
                "title": "Check CPU cooling and airflow",
                "detail": "Ensure vents and fans are clean and unobstructed, and elevate laptops for better intake airflow.",
                "impact": "Helps sustain boost clocks and prevent thermal throttling.",
            }
        )
    elif gpu_temp is not None and gpu_temp >= 86:
        score -= 18
        findings.append(
            {
                "id": "gpu-hot",
                "severity": "warning",
                "category": "Thermals",
                "title": "High GPU Temperature",
                "metric": f"{gpu_temp:.0f}°C",
                "detail": "GPU temperature is approaching typical thermal throttling thresholds (85–90°C).",
            }
        )
        recommendations.append(
            {
                "id": "gpu-cooling",
                "priority": "high",
                "category": "Cooling & Airflow",
                "title": "Improve GPU airflow",
                "detail": "Clean dust filters, verify case fans are spinning, and consider capping FPS to your monitor's refresh rate.",
                "impact": "Reduces sustained heat and fan noise.",
            }
        )
    elif cpu_temp is None and gpu_temp is None:
        findings.append(
            {
                "id": "thermal-unavailable",
                "severity": "info",
                "category": "Thermals",
                "title": "Temperature Sensors Unavailable",
                "metric": "Not exposed",
                "detail": (
                    "Thermal throttling checks require live CPU/GPU temperature readings. On this system, standard "
                    "unprivileged Windows APIs did not expose die temperatures (run with LibreHardwareMonitor or as "
                    "Administrator if supported)."
                ),
            }
        )

    # Low clock indicator when under load
    if cpu_util is not None and cpu_util >= 70 and cpu_clk and cpu_max_clk and cpu_clk < cpu_max_clk * 0.65:
        findings.append(
            {
                "id": "low-clock-under-load",
                "severity": "warning",
                "category": "Power / Clocks",
                "title": "CPU Clock Below Rated Speed Under Load",
                "metric": f"{int(cpu_clk)} MHz / {int(cpu_max_clk)} MHz",
                "detail": (
                    "CPU frequency is noticeably lower than its rated clock while busy. This can be caused by "
                    "Windows Power Saver mode, battery power, or thermal/power-limit throttling."
                ),
            }
        )
        recommendations.append(
            {
                "id": "power-plan",
                "priority": "medium",
                "category": "Power Settings",
                "title": "Plug in charger & check Windows Power Mode",
                "detail": "Use Balanced or High Performance power mode while plugged in during gaming sessions.",
                "impact": "Prevents unnecessary CPU downclocking.",
            }
        )

    # --- 7. Heavy Background Processes ---
    heavy_bg = [
        p for p in processes
        if not p.get("isCritical")
        and p.get("type") not in ("System", "Game")
        and ((p.get("cpuPercent") or 0) >= 8.0 or (p.get("memoryMB") or 0) >= 600)
    ]
    heavy_bg.sort(key=lambda x: ((x.get("cpuPercent") or 0) * 10 + (x.get("memoryMB") or 0) / 100), reverse=True)
    if heavy_bg:
        top = heavy_bg[:3]
        names = ", ".join(f"{p['name']} ({p['cpuPercent']}% CPU / {int(p['memoryMB'])} MB)" for p in top)
        findings.append(
            {
                "id": "heavy-bg-procs",
                "severity": "info",
                "category": "Background Processes",
                "title": "Resource-Heavy Background Apps Detected",
                "metric": f"{len(heavy_bg)} apps",
                "detail": f"Notable active non-system processes: {names}.",
            }
        )
        recommendations.append(
            {
                "id": "review-bg-apps",
                "priority": "medium",
                "category": "Background Load",
                "title": "Review heavy background processes",
                "detail": "Close apps you aren't using during gameplay via Process Monitor (manual confirmation required; no apps are closed automatically).",
                "impact": "Reclaims CPU cycles and RAM safely.",
            }
        )

    # --- Always include helpful safe baseline recommendations ---
    recommendations.append(
        {
            "id": "gpu-drivers",
            "priority": "low",
            "category": "Maintenance",
            "title": "Keep GPU drivers up to date",
            "detail": (
                f"Download official drivers for your {gpu_hw.get('vendor', 'GPU')} adapter "
                f"({gpu_hw.get('name', 'GPU')}) directly from the manufacturer for game-day optimizations and stability fixes."
            ),
            "impact": "Improves compatibility and prevents crashes in newer releases.",
        }
    )
    recommendations.append(
        {
            "id": "safe-fps-cap",
            "priority": "low",
            "category": "In-Game Settings",
            "title": "Enable Game Mode & cap frame rate to your display",
            "detail": "Windows Game Mode prioritizes active games safely, and capping FPS to your monitor refresh rate lowers unnecessary heat and power draw.",
            "impact": "Smoother frame pacing with lower thermal load.",
        }
    )

    score = int(max(15, min(100, score)))
    if score >= 82:
        health_label = "Strong Gaming Readiness"
    elif score >= 62:
        health_label = "Moderate Headroom"
    else:
        health_label = "Performance Constraints Detected"

    # Sort findings by severity
    sev_order = {"critical": 0, "warning": 1, "info": 2}
    findings.sort(key=lambda f: sev_order.get(f["severity"], 3))
    pri_order = {"high": 0, "medium": 1, "low": 2}
    recommendations.sort(key=lambda r: pri_order.get(r["priority"], 3))

    return {
        "score": score,
        "healthLabel": health_label,
        "bottleneckNote": (
            "Bottleneck analysis is workload-dependent: a PC can be GPU-limited in a demanding 3D RPG "
            "and CPU-limited in a competitive shooter at low settings. Monitor both CPU and GPU usage "
            "while your game is actively running for the most meaningful reading."
        ),
        "safetyNote": (
            "GameAssist only recommends safe, reversible actions. It never performs automatic overclocking, "
            "voltage changes, registry edits, or automatic process termination."
        ),
        "findings": findings,
        "recommendations": recommendations,
    }
