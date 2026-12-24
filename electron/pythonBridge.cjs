const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');
const { app } = require('electron');

function findPythonExecutable() {
  const candidates = [
    process.env.GAMEASSIST_PYTHON,
    'python',
    'py',
    'python3',
  ].filter(Boolean);

  for (const bin of candidates) {
    try {
      const args = bin === 'py' ? ['-3', '--version'] : ['--version'];
      const res = spawnSync(bin, args, { windowsHide: true, timeout: 4000, encoding: 'utf-8' });
      if (res.status === 0 && /Python\s+3\./i.test((res.stdout || '') + (res.stderr || ''))) {
        return { cmd: bin, prefixArgs: bin === 'py' ? ['-3'] : [] };
      }
    } catch {
      continue;
    }
  }
  return null;
}

function resolveBundledExecutable() {
  const candidates = [
    path.join(process.resourcesPath || '', 'backend', 'bin', 'gameassist-backend.exe'),
    path.join(__dirname, '..', 'backend', 'bin', 'gameassist-backend.exe'),
  ];
  for (const exe of candidates) {
    if (exe && fs.existsSync(exe)) {
      return exe;
    }
  }
  return null;
}

function resolveBackendScript() {
  const packagedPath = path.join(process.resourcesPath || '', 'backend', 'main.py');
  if (app.isPackaged && fs.existsSync(packagedPath)) {
    return packagedPath;
  }
  return path.join(__dirname, '..', 'backend', 'main.py');
}

class PythonBridge {
  constructor() {
    this.proc = null;
    this.pending = new Map();
    this.nextId = 1;
    this.ready = false;
    this.readyPromise = null;
    this.readyResolve = null;
    this.readyReject = null;
    this.shuttingDown = false;
    this.lastError = null;
    this.pythonInfo = null;
  }

  start() {
    if (this.proc && !this.proc.killed) {
      return this.readyPromise;
    }
    this.shuttingDown = false;
    this.ready = false;
    this.lastError = null;

    this.readyPromise = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });

    // Prefer standalone PyInstaller executable when bundled (no system Python required on end-user PC)
    const bundledExe = resolveBundledExecutable();
    let childCmd;
    let args;

    if (bundledExe && app.isPackaged) {
      childCmd = bundledExe;
      args = [];
      this.pythonInfo = { cmd: bundledExe, prefixArgs: [], bundled: true };
    } else {
      const py = findPythonExecutable();
      if (!py) {
        if (bundledExe) {
          childCmd = bundledExe;
          args = [];
          this.pythonInfo = { cmd: bundledExe, prefixArgs: [], bundled: true };
        } else {
          const err = new Error(
            'Python 3 was not found on PATH and no bundled backend executable was found. Install Python 3.10+ or rebuild with npm run build:backend.'
          );
          this.lastError = err.message;
          this.readyReject(err);
          return this.readyPromise;
        }
      } else {
        const scriptPath = resolveBackendScript();
        if (!fs.existsSync(scriptPath)) {
          const err = new Error(`Backend script not found at ${scriptPath}`);
          this.lastError = err.message;
          this.readyReject(err);
          return this.readyPromise;
        }
        childCmd = py.cmd;
        args = [...py.prefixArgs, '-u', scriptPath];
        this.pythonInfo = { ...py, bundled: false };
      }
    }

    const child = spawn(childCmd, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
    });
    this.proc = child;

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }

      if (msg.event === 'ready') {
        this.ready = true;
        if (this.readyResolve) {
          this.readyResolve(true);
          this.readyResolve = null;
        }
        return;
      }

      const pending = this.pending.get(msg.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(msg.id);

      if (msg.ok) {
        pending.resolve(msg.data);
      } else {
        pending.reject(new Error(msg.error || 'Unknown backend error'));
      }
    });

    let stderrBuf = '';
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf-8');
      if (stderrBuf.length > 4000) {
        stderrBuf = stderrBuf.slice(-4000);
      }
    });

    child.on('error', (err) => {
      this.lastError = err.message;
      if (!this.ready && this.readyReject) {
        this.readyReject(err);
        this.readyReject = null;
      }
    });

    child.on('exit', (code) => {
      const reason = stderrBuf.trim() || `Python backend exited with code ${code}`;
      this.ready = false;
      this.proc = null;

      if (!this.shuttingDown && this.readyReject) {
        this.lastError = reason;
        this.readyReject(new Error(reason));
        this.readyReject = null;
      }

      for (const [, p] of this.pending.entries()) {
        clearTimeout(p.timer);
        p.reject(new Error(this.shuttingDown ? 'Application shutting down' : reason));
      }
      this.pending.clear();
    });

    return this.readyPromise;
  }

  async request(action, params = {}, timeoutMs = 15000) {
    if (!this.proc || !this.ready) {
      await this.start();
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Backend request '${action}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.stdin.write(JSON.stringify({ id, action, params }) + '\n', 'utf-8');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  stop() {
    this.shuttingDown = true;
    if (!this.proc) return;
    try {
      this.proc.stdin.write(JSON.stringify({ id: 0, action: 'shutdown' }) + '\n');
    } catch {
      // ignore
    }
    const p = this.proc;
    setTimeout(() => {
      try {
        if (!p.killed) p.kill();
      } catch {
        // ignore
      }
    }, 400);
    this.proc = null;
    this.ready = false;
  }
}

module.exports = { PythonBridge };
