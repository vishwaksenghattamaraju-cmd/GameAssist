# GameAssist – Smart Gaming Assistant

A Windows desktop application built with **React**, **TypeScript**, **Tailwind CSS**, **Electron**, and a **Python** hardware monitoring backend (`psutil`, `WMI`, `pywin32`, Windows PDH GPU counters, and `nvidia-smi`).

GameAssist helps gamers understand their PC hardware, track real-time performance, check game compatibility across 25 popular PC games, manage a personal game library, inspect background processes safely, analyze performance bottlenecks, and receive honest, non-destructive optimization advice.

---

## Key Features

1. **Command Dashboard** — Real-time animated radial gauges (CPU, GPU, RAM), live activity chart, CPU/GPU temperatures & clocks (when exposed), storage usage, Windows version, and system uptime.
2. **Performance Monitor** — Dedicated live graphs for CPU (plus per-thread breakdown), GPU, RAM/VRAM, Disk I/O, network throughput, temperatures, and FPS/frame-time. Sensors not exposed by your hardware or OS honestly show **Unavailable** with a clear explanation (no fabricated values).
3. **Hardware Details** — Full specification sheet covering CPU, multi-GPU adapters (integrated + dedicated, NVIDIA/AMD/Intel), accurate 64-bit VRAM detection, RAM modules, physical SSD/HDD drives & logical volumes, motherboard, BIOS, OS, power plan, and JSON report export.
4. **Game Compatibility Checker** — Searchable database of **25 popular PC games** stored separately in `backend/database/games.json`. Compares CPU, GPU, VRAM, RAM, and free disk space against minimum and recommended specs with clear explanations.
5. **Game Library** — Add installed Windows games (`.exe` / `.lnk` picker with native icon extraction), store custom monitoring profiles (target FPS, resolution, preset, poll rate, notes), edit/remove entries, and launch games directly.
6. **Process Monitor** — Live process list sorted by CPU, RAM, or name, with app-type classification and critical Windows process flags. Never terminates processes automatically; manual closing always requires explicit user confirmation (and extra acknowledgment for core OS processes).
7. **Performance Analyzer & Safe Optimizations** — Estimates potential CPU/GPU/RAM/VRAM/storage/thermal bottlenecks using multi-metric analysis and explains workload dependence. Includes a dedicated **Safe Optimizations** tab (no automatic overclocking, voltage changes, or registry modifications).
8. **Smart Gaming Assistant** — Works **100% offline** using live system telemetry, process data, and game database lookups. Optionally supports an HTTPS OpenAI-compatible external AI API (configurable in Settings).
9. **Settings** — Refresh interval, accent theme (Neon Emerald / Cyber Blue / Electric Purple), temperature & storage units (°C/°F, GB/GiB), startup toggle, desktop notifications, local history persistence, optional AI provider, data folder shortcut, and reset.

---

## Project Structure

```text
game/
├── assets/                  # App icon (SVG & 256×256 PNG for Windows builds)
├── backend/
│   ├── main.py              # Persistent stdin/stdout JSON-lines IPC worker (no open network port)
│   ├── hardware_detector.py # WMI/CIM, Registry 64-bit VRAM, nvidia-smi, CPU/GPU tiering
│   ├── performance_monitor.py # psutil, native Windows PDH GPU counters, nvidia-smi, thermal probes
│   ├── process_monitor.py   # Process classification, critical OS guard, safe termination
│   ├── compatibility.py     # Game requirement comparison engine
│   ├── analyzer.py          # Bottleneck estimation & safe optimization recommendations
│   ├── assistant.py         # Offline rule-based + optional external AI assistant
│   ├── requirements.txt     # Python dependencies
│   └── database/
│       └── games.json       # Expandable database of 25 popular PC games
├── electron/
│   ├── main.cjs             # Secure Electron main process & IPC handlers
│   ├── preload.cjs          # Strict contextBridge API (no raw Node exposure)
│   ├── pythonBridge.cjs     # Manages Python backend lifecycle over pipes
│   └── storage.cjs          # Atomic local JSON persistence in AppData
├── src/
│   ├── components/          # Sidebar, TopBar, GaugeCard, MetricBadge, Toasts, GameFormModal
│   ├── context/AppContext.tsx
│   ├── lib/                 # Typed IPC wrapper & formatters
│   ├── pages/               # All 9 application pages
│   ├── types.ts
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css
├── package.json             # Scripts + electron-builder Windows NSIS & portable config
├── tsconfig.json
├── vite.config.ts
└── tailwind.config.js
```

---

## Prerequisites

- **Windows 10 or Windows 11 (64-bit)**
- **Node.js 18+** (tested on Node v24)
- **Python 3.10+** available on `PATH` (tested on Python 3.15)

---

## Setup & Running Locally

1. **Install Python dependencies:**
   ```powershell
   python -m pip install -r backend/requirements.txt
   ```

2. **Install Node.js / Electron dependencies:**
   ```powershell
   npm install
   ```

3. **Run in development mode (Vite HMR + Electron):**
   ```powershell
   npm run dev
   ```

4. **Build frontend & launch production Electron app:**
   ```powershell
   npm run build
   npm start
   ```

---

## Packaging for Windows (`.exe` / Installer)

GameAssist includes `electron-builder` configuration for both an **NSIS installer** and a **portable executable**:

- **Unpacked directory build (fast test):**
  ```powershell
  npm run pack:win
  ```
- **Windows installer + portable `.exe` in `release/`:**
  ```powershell
  npm run dist:win
  ```

> **Note:** The packaged app bundles `backend/` inside `resources/backend/` and automatically uses the system `python` (or `py -3`) installation to run hardware monitoring. You can override the Python binary path with the `GAMEASSIST_PYTHON` environment variable if needed.

---

## Expanding the Game Compatibility Database

Open `backend/database/games.json` and append a new object inside the `"games"` array with `id`, `title`, `genre`, `releaseYear`, `developer`, `minimum`, `recommended`, and optional `notes`. No frontend or backend code changes are required—GameAssist reads the database dynamically.

---

## Sensor Availability & Security Notes

- **CPU & GPU Temperatures:** Standard unprivileged Windows APIs do not expose die temperatures on all laptops/integrated GPUs. For NVIDIA GPUs, `nvidia-smi` provides live utilization, VRAM, temperature, clock speed, and power draw. For CPU temperature on systems without ACPI thermal zone access, run GameAssist as Administrator or keep **LibreHardwareMonitor** open in the background.
- **FPS & Frame-Time:** Windows does not provide global game FPS without a graphics-layer capture hook (e.g., PresentMon ETW or RTSS). When unavailable, GameAssist explicitly displays **Unavailable** rather than inventing numbers.
- **Electron Security:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict Content-Security-Policy, allow-listed `contextBridge` IPC methods, external navigation guard, and stdin/stdout pipe communication with Python (no open localhost HTTP server).
- **Safety Guarantees:** GameAssist never auto-terminates processes, never performs overclocking or voltage changes, and never edits the Windows registry.
