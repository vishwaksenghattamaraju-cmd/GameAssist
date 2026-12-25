const { spawn, spawnSync } = require('child_process');
const path = require('path');

/**
 * Platform-aware entrypoint for `npm start`.
 *
 * - On Render / headless Linux cloud environments, NEVER import or launch Electron.
 *   Instead, launch the portable FastAPI backend (`uvicorn backend.api:app`).
 * - On desktop environments (Windows/macOS/desktop Linux), delegate to Electron.
 */
const isCloudHeadless =
  Boolean(process.env.RENDER) ||
  Boolean(process.env.RENDER_SERVICE_ID) ||
  (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY);

if (isCloudHeadless) {
  const port = String(process.env.PORT || '8000');
  const pythonCandidates = [process.env.GAMEASSIST_PYTHON, 'python3', 'python'].filter(Boolean);
  let pythonBin = null;
  for (const bin of pythonCandidates) {
    const check = spawnSync(bin, ['-c', 'import uvicorn, fastapi'], { encoding: 'utf-8' });
    if (check.status === 0) {
      pythonBin = bin;
      break;
    }
  }
  if (!pythonBin) {
    console.error(
      '[GameAssist] Cloud/headless environment detected (Electron disabled), but Python 3 was not found.\n' +
        'Configure Render as a Python Web Service with:\n' +
        '  Build Command: pip install -r backend/requirements-api.txt\n' +
        '  Start Command: uvicorn backend.api:app --host 0.0.0.0 --port $PORT'
    );
    process.exit(1);
  }

  console.log(`[GameAssist] Cloud/headless mode detected — starting FastAPI backend on port ${port} (Electron skipped).`);
  const child = spawn(
    pythonBin,
    ['-m', 'uvicorn', 'backend.api:app', '--host', '0.0.0.0', '--port', port],
    {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
    }
  );
  child.on('exit', (code) => process.exit(code ?? 0));
  child.on('error', (err) => {
    console.error('[GameAssist] Failed to start FastAPI backend:', err.message);
    process.exit(1);
  });
} else {
  // Desktop environment: delegate lazily to Electron launcher
  require(path.join(__dirname, '..', 'electron', 'launch.cjs'));
}
