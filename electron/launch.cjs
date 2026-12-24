const { spawn } = require('child_process');
const path = require('path');

// Resolve Electron binary path reliably and strip ELECTRON_RUN_AS_NODE
// (which IDE terminals like VS Code inherit and would break require('electron')).
const electronBinary = require('electron');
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
