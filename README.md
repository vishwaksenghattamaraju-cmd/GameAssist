# GameAssist – Smart Gaming Assistant (Web + Windows Desktop)

A dual-platform gaming assistant built from **one shared codebase**:

1. **Hosted Web Application** — React + Vite + Tailwind (`dist-web/`) on **Vercel**, backed by a portable **FastAPI** HTTP API (`backend/api.py`) on **Render**.
2. **Windows Desktop Application (`.exe`)** — **Electron** (`dist/`) + hardened IPC bridge communicating with the persistent Python JSON-lines worker (`backend/main.py`) for real-time Windows hardware detection, monitoring, process management, and local game launching.

> **Live Web Frontend:** https://gamevoid-seven.vercel.app  
> **GitHub Repository:** https://github.com/vishwaksenghattamaraju-cmd/GameAssist

---

## Architecture Overview

```text
GameAssist/
├── assets/                     # App icons (SVG & 256×256 PNG)
├── backend/
│   ├── __init__.py
│   ├── api.py                  # Hosted FastAPI HTTP backend (Render / Linux safe)
│   ├── requirements-api.txt    # Portable web API deps (NO Windows-only packages)
│   ├── main.py                 # Electron JSON-lines stdin/stdout IPC worker (Windows)
│   ├── requirements.txt        # Desktop monitoring deps (psutil, wmi, pywin32)
│   ├── tiers.py                # Shared pure-Python CPU/GPU vendor & tier estimators
│   ├── compatibility.py        # Shared compatibility engine
│   ├── analyzer.py             # Shared bottleneck & safe optimization analyzer
│   ├── assistant.py            # Shared offline rule-based + optional HTTPS AI assistant
│   ├── hardware_detector.py    # Windows-only hardware detection (WMI/Registry/nvidia-smi)
│   ├── performance_monitor.py  # Windows-only live telemetry (psutil/PDH/nvidia-smi)
│   ├── process_monitor.py      # Windows-only process monitor & confirmed close guard
│   └── database/
│       └── games.json          # Expandable 25-game requirements database
├── electron/
│   ├── launch.cjs              # Clean launcher (strips ELECTRON_RUN_AS_NODE)
│   ├── main.cjs                # Hardened Electron main process & IPC handlers
│   ├── preload.cjs             # Strict contextBridge API (no raw Node exposure)
│   ├── pythonBridge.cjs        # Uses bundled backend exe when present, else system Python
│   └── storage.cjs             # Atomic local JSON persistence in AppData
├── public/                     # PWA manifest, Service Worker, icons, blurred background.mp4
├── scripts/
│   └── build-backend.ps1       # PyInstaller builder for standalone gameassist-backend.exe
├── src/                        # Single shared React + TypeScript + Tailwind UI
│   ├── lib/api.ts              # Dual-platform client (Electron IPC vs FastAPI HTTP)
│   └── components/WebHardwareForm.tsx # User-provided hardware spec form for Web Mode
├── tests/
│   ├── test_backend.py         # pytest desktop backend & IPC test suite
│   ├── test_api.py             # pytest FastAPI HTTP & CORS test suite
│   └── test_frontend_and_pwa.mjs # Node storage, security, formatter & PWA checks
├── vercel.json                 # Vercel SPA build & rewrite config (dist-web/)
├── vite.config.ts              # Separate output targets: dist/ (desktop) & dist-web/ (web)
├── .env.example                # Safe placeholder template (never commit real keys!)
└── package.json                # Web, Desktop, Backend & Windows Installer scripts
```

### Web Mode vs Windows Desktop Mode

| Feature | Web (Vercel + Render) | Windows Desktop (`.exe`) |
| --- | :---: | :---: |
| Game Database (25 games) | Yes (`GET /api/games`) | Yes (local JSON) |
| Game Compatibility Checker | Yes (user-provided specs) | Yes (auto-detected specs) |
| Safe Optimization Tips | Yes (`GET /api/recommendations`) | Yes (live + static analysis) |
| Smart Gaming Assistant | Yes (server-side AI / rule-based) | Yes (offline / optional AI) |
| Auto CPU / GPU / RAM / Disk Detection | Browser hints only | Full Windows WMI/Registry/nvidia-smi |
| Live CPU / GPU / VRAM / Temps / Disk I/O | Unavailable (never faked) | Live real-time telemetry |
| Process Monitor & Game Library Launcher | Desktop only | Yes |

---

## npm Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev:web` | Start Vite web dev server (`http://localhost:5173`) |
| `npm run build:web` | Type-check and build web bundle into **`dist-web/`** |
| `npm run preview:web` | Preview built web bundle locally (`http://localhost:4173`) |
| `npm run start:api` | Start the cloud/web FastAPI backend (`http://localhost:8000`) |
| `npm run dev:desktop` | Start Vite + Electron desktop app with HMR (`npm run dev`) |
| `npm run build:desktop` | Type-check and build Electron renderer into **`dist/`** |
| `npm run start` | Platform-aware launcher (FastAPI on Render/headless Linux; Electron on desktop) |
| `npm run start:desktop` | Launch production Electron desktop window |
| `npm run build:backend` | Bundle Python IPC backend with PyInstaller (`backend/bin/gameassist-backend.exe`) |
| `npm run pack:win` | Build unpacked Windows desktop folder (`release/win-unpacked/`) |
| `npm run dist:win` | Build Windows **NSIS x64 installer** + portable `.exe` (`release/`) |

---

## Local Development Setup

### 1. Node Dependencies
```powershell
npm install
```

### 2. Web Backend (FastAPI)
```powershell
python -m pip install -r backend/requirements-api.txt
uvicorn backend.api:app --reload --port 8000
```
- Swagger UI docs: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/api/health`

Then in a second terminal:
```powershell
npm run dev:web
```
*(In local dev, `src/lib/api.ts` defaults `VITE_API_BASE_URL` to `http://localhost:8000` if unset.)*

### 3. Windows Desktop (Electron)
```powershell
python -m pip install -r backend/requirements.txt
npm run dev:desktop
```

---

## Render Deployment (Web API)

Create a new **Web Service** on [Render](https://render.com) connected to this GitHub repository:

- **Root Directory:** *(leave blank)*
- **Runtime:** Python 3
- **Build Command:**
  ```bash
  pip install -r backend/requirements-api.txt
  ```
- **Start Command:**
  ```bash
  uvicorn backend.api:app --host 0.0.0.0 --port $PORT
  ```
- **Environment Variables on Render (secrets stay strictly server-side):**
  - `GAMEASSIST_AI_ENABLED` = `false` (set `true` only when providing a valid key)
  - `GAMEASSIST_AI_ENDPOINT` = `https://api.openai.com/v1/chat/completions`
  - `GAMEASSIST_AI_MODEL` = `gpt-4o-mini`
  - `GAMEASSIST_AI_API_KEY` = *(your secret key — never expose in Vercel/Vite)*
  - `GAMEASSIST_CORS_ORIGINS` = *(optional extra comma-separated origins; `https://gamevoid-seven.vercel.app` and localhost dev origins are already allowed)*
  - `GAMEASSIST_RATE_LIMIT_PER_MIN` = `120`

---

## Vercel Frontend Configuration

`vercel.json` is preconfigured with `buildCommand: "npm run build:web"`, `outputDirectory: "dist-web"`, and SPA rewrites.

In **Vercel Project Settings → Environment Variables**, add:

- `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash)*

Redeploy Vercel after setting `VITE_API_BASE_URL`. **Never** put `GAMEASSIST_AI_API_KEY` in Vercel/Vite `VITE_*` variables.

---

## Building the Windows Installer (`.exe`)

To produce a standalone Windows NSIS x64 installer where end users do **not** need Python installed:

```powershell
npm run build:backend
npm run dist:win
```

Output is written to `release/` (`GameAssist-1.0.0-x64.exe` NSIS installer + portable executable).  
If you run `npm run dist:win` without `npm run build:backend`, Electron automatically falls back to using system `python` / `py -3`.

---

## Running Tests

```powershell
python -m pytest -v tests/test_backend.py tests/test_api.py
node tests/test_frontend_and_pwa.mjs
npm run build:web
npm run build:desktop
```

---

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service status, version, game count, AI flag (never exposes secrets) |
| `GET` | `/api/games` | List/search all games from `backend/database/games.json` |
| `GET` | `/api/games/{game_id}` | Details for a single game (`404` if missing) |
| `GET` | `/api/system/requirements` | Supported web hardware input fields & desktop-only feature notes |
| `POST` | `/api/compatibility/check` | Evaluate user-provided PC specs against one or all games |
| `POST` | `/api/assistant/chat` | Rule-based or server-configured AI assistant (never probes server host) |
| `GET` | `/api/recommendations` | Safe optimization tips (general or tailored to user-provided specs) |

---

## Troubleshooting

- **Web app says "Unable to reach GameAssist API":** Verify your Render service is awake (free tier sleeps on idle), `VITE_API_BASE_URL` matches the exact HTTPS URL (no trailing slash), and your frontend domain is allowed by CORS (`https://gamevoid-seven.vercel.app` is included by default).
- **Web app shows "Unavailable" for live CPU/GPU/RAM/temps:** Expected by design — browsers cannot inspect local Windows hardware sensors, and GameAssist never fabricates telemetry. Use the Windows desktop `.exe` for live monitoring.
- **Electron prints `Cannot read properties of undefined (reading 'whenReady')`:** Launch with `npm run start` or `npm run dev:desktop` (which uses `electron/launch.cjs` to clear `ELECTRON_RUN_AS_NODE`).
- **Windows `winCodeSign` symlink error during `electron-builder`:** `build.win.signAndEditExecutable` is set to `false` in `package.json` for local unsigned builds.
