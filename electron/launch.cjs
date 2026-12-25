const { spawn } = require('child_process');
const path = require('path');

function isCloudHeadless() {
  return (
    Boolean(process.env.RENDER) ||
    Boolean(process.env.RENDER_SERVICE_ID) ||
    (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
  );
}

function launchElectron() {
  if (isCloudHeadless()) {
    console.error(
      '[GameAssist] Electron desktop launcher cannot run on Render or headless cloud servers.\n' +
        'For the cloud backend, use: uvicorn backend.api:app --host 0.0.0.0 --port $PORT'
    );
    process.exit(1);
  }

  // Dynamically load Electron only when actually running on a desktop machine.
  let electronBinary;
  try {
    electronBinary = require('electron');
  } catch (err) {
    console.error(
      '[GameAssist] Electron is not installed or failed to install correctly.\n' +
        'This is only needed for the Windows desktop app — run `npm install` on your desktop machine.\n' +
        `Details: ${err.message}`
    );
    process.exit(1);
  }

  if (typeof electronBinary !== 'string') {
    console.error('[GameAssist] Invalid Electron binary path returned by require("electron").');
    process.exit(1);
  }

  // Strip ELECTRON_RUN_AS_NODE (inherited by IDE terminals like VS Code).
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;

  if (process.argv.includes('--dev')) {
    env.VITE_DEV_SERVER_URL = env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  }

  const child = spawn(electronBinary, [path.join(__dirname, '..')], {
    stdio: 'inherit',
    env,
    windowsHide: false,
  });

  child.on('exit', (code) => process.exit(code ?? 0));
  child.on('error', (err) => {
    console.error('Failed to launch Electron:', err);
    process.exit(1);
  });
}

launchElectron();
