import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();

// 1. Verify PWA manifest.webmanifest
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public', 'manifest.webmanifest'), 'utf-8'));
assert.equal(manifest.name, 'GameAssist');
assert.equal(manifest.short_name, 'GameAssist');
assert.equal(manifest.display, 'standalone');
assert.equal(manifest.start_url, '/');
assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.type === 'image/png'));
assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png'));
assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
console.log('PASS: manifest.webmanifest schema');

// 2. Verify storage.cjs validation & corrupt-JSON recovery using mocked Electron userData dir
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameassist-audit-'));
fs.mkdirSync(path.join(tmpDir, 'data'), { recursive: true });
// Seed corrupted settings JSON
fs.writeFileSync(path.join(tmpDir, 'data', 'settings.json'), '{not valid json', 'utf-8');

const storageCode = fs.readFileSync(path.join(root, 'electron', 'storage.cjs'), 'utf-8');
const mod = { exports: {} };
const sandbox = {
  module: mod,
  exports: mod.exports,
  require: (id) => {
    if (id === 'electron') return { app: { getPath: () => tmpDir } };
    if (id === 'fs') return fs;
    if (id === 'path') return path;
    throw new Error(`Unexpected require: ${id}`);
  },
};
vm.runInNewContext(storageCode, sandbox);
const storage = mod.exports;

const recovered = storage.getSettings();
assert.equal(recovered.refreshIntervalMs, 1500);
assert.equal(recovered.theme, 'green');
assert.equal(recovered.videoDimOpacity, 45);
console.log('PASS: storage.cjs corrupt JSON recovery');

const clamped = storage.saveSettings({
  refreshIntervalMs: 5, // below min 500 -> clamped
  videoDimOpacity: 999, // above max 90 -> clamped
  theme: 'neon-invalid', // invalid -> default 'green'
  tempUnit: 'K', // invalid -> default 'C'
  storageUnit: 'TB', // invalid -> default 'GB'
  historyMaxPoints: 50000, // above max 360 -> clamped
  externalAI: { enabled: true, endpoint: 'http://insecure.example.com', model: 'm', apiKey: 'k' },
});
assert.equal(clamped.refreshIntervalMs, 500);
assert.equal(clamped.videoDimOpacity, 90);
assert.equal(clamped.theme, 'green');
assert.equal(clamped.tempUnit, 'C');
assert.equal(clamped.storageUnit, 'GB');
assert.equal(clamped.historyMaxPoints, 360);
assert.equal(clamped.externalAI.endpoint, 'https://api.openai.com/v1/chat/completions');
console.log('PASS: storage.cjs clamping & HTTPS endpoint enforcement');

fs.rmSync(tmpDir, { recursive: true, force: true });

// 3. Verify built CSS & HTML security invariants
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
assert.ok(html.includes("worker-src 'self'"));
assert.ok(html.includes("media-src 'self'"));
assert.ok(html.includes('https://gameassist-api.onrender.com'));
assert.ok(html.includes('http://localhost:8000'));
assert.ok(!html.includes('connect-src *'));
assert.ok(html.includes('manifest.webmanifest'));

const mainCjs = fs.readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf-8');
assert.ok(mainCjs.includes('contextIsolation: true'));
assert.ok(mainCjs.includes('nodeIntegration: false'));
assert.ok(mainCjs.includes('sandbox: true'));
assert.ok(mainCjs.includes('webSecurity: true'));
assert.ok(mainCjs.includes('stat.isFile()'));
console.log('PASS: Electron & CSP security invariants');

// 4. Verify formatter edge cases (mirror check against actual src/lib/format.ts regex presence)
const fmtSrc = fs.readFileSync(path.join(root, 'src', 'lib', 'format.ts'), 'utf-8');
assert.ok((fmtSrc.match(/Number\.isFinite/g) || []).length >= 6, 'All formatters must guard with Number.isFinite');
console.log('PASS: format.ts Number.isFinite guards');

console.log('=== ALL FRONTEND/ELECTRON/PWA CHECKS PASSED ===');
