const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULT_SETTINGS = {
  refreshIntervalMs: 1500,
  theme: 'green', // 'green' | 'blue' | 'purple'
  videoBackground: true,
  videoDimOpacity: 45,
  launchAtStartup: false,
  notifications: true,
  tempUnit: 'C', // 'C' | 'F'
  storageUnit: 'GB', // 'GB' | 'GiB'
  saveHistory: true,
  historyMaxPoints: 180,
  externalAI: {
    enabled: false,
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    apiKey: '',
  },
};

function getDataDir() {
  const dir = path.join(app.getPath('userData'), 'data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function filePath(name) {
  return path.join(getDataDir(), `${name}.json`);
}

function readJson(name, fallback) {
  try {
    const fp = filePath(name);
    if (!fs.existsSync(fp)) return fallback;
    const raw = fs.readFileSync(fp, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(name, data) {
  const fp = filePath(name);
  const tmp = `${fp}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmp, payload, 'utf-8');
  try {
    fs.renameSync(tmp, fp);
  } catch (err) {
    // On Windows (antivirus / OneDrive sync locks), renameSync can throw EPERM/EBUSY.
    if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EEXIST')) {
      fs.writeFileSync(fp, payload, 'utf-8');
      try {
        fs.unlinkSync(tmp);
      } catch {
        // ignore leftover tmp cleanup failure
      }
      return;
    }
    throw err;
  }
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function deepMergeSettings(incoming) {
  const raw = incoming && typeof incoming === 'object' ? incoming : {};
  const rawAi = raw.externalAI && typeof raw.externalAI === 'object' ? raw.externalAI : {};
  const endpointCandidate =
    typeof rawAi.endpoint === 'string' && rawAi.endpoint.trim().startsWith('https://')
      ? rawAi.endpoint.trim()
      : DEFAULT_SETTINGS.externalAI.endpoint;

  return {
    refreshIntervalMs: clampNum(raw.refreshIntervalMs, 500, 60000, DEFAULT_SETTINGS.refreshIntervalMs),
    theme: ['green', 'blue', 'purple'].includes(raw.theme) ? raw.theme : DEFAULT_SETTINGS.theme,
    videoBackground: typeof raw.videoBackground === 'boolean' ? raw.videoBackground : DEFAULT_SETTINGS.videoBackground,
    videoDimOpacity: clampNum(raw.videoDimOpacity, 10, 90, DEFAULT_SETTINGS.videoDimOpacity),
    launchAtStartup: typeof raw.launchAtStartup === 'boolean' ? raw.launchAtStartup : DEFAULT_SETTINGS.launchAtStartup,
    notifications: typeof raw.notifications === 'boolean' ? raw.notifications : DEFAULT_SETTINGS.notifications,
    tempUnit: raw.tempUnit === 'F' ? 'F' : 'C',
    storageUnit: raw.storageUnit === 'GiB' ? 'GiB' : 'GB',
    saveHistory: typeof raw.saveHistory === 'boolean' ? raw.saveHistory : DEFAULT_SETTINGS.saveHistory,
    historyMaxPoints: clampNum(raw.historyMaxPoints, 30, 360, DEFAULT_SETTINGS.historyMaxPoints),
    externalAI: {
      enabled: typeof rawAi.enabled === 'boolean' ? rawAi.enabled : false,
      endpoint: endpointCandidate,
      model: typeof rawAi.model === 'string' && rawAi.model.trim() ? rawAi.model.trim().slice(0, 100) : DEFAULT_SETTINGS.externalAI.model,
      apiKey: typeof rawAi.apiKey === 'string' ? rawAi.apiKey.trim().slice(0, 300) : '',
    },
  };
}

function getSettings() {
  const saved = readJson('settings', {});
  return deepMergeSettings(saved);
}

function saveSettings(partial) {
  const current = getSettings();
  const next = deepMergeSettings({
    ...current,
    ...partial,
    externalAI: {
      ...current.externalAI,
      ...(partial && partial.externalAI ? partial.externalAI : {}),
    },
  });
  writeJsonAtomic('settings', next);
  return next;
}

function resetSettings() {
  writeJsonAtomic('settings', DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, externalAI: { ...DEFAULT_SETTINGS.externalAI } };
}

function getLibrary() {
  const data = readJson('library', []);
  return Array.isArray(data) ? data : [];
}

function saveLibrary(games) {
  writeJsonAtomic('library', games);
  return games;
}

function getHistory() {
  const data = readJson('history', []);
  return Array.isArray(data) ? data : [];
}

function saveHistory(points) {
  const trimmed = Array.isArray(points) ? points.slice(-360) : [];
  writeJsonAtomic('history', trimmed);
  return trimmed;
}

function clearHistory() {
  writeJsonAtomic('history', []);
  return [];
}

module.exports = {
  DEFAULT_SETTINGS,
  getDataDir,
  getSettings,
  saveSettings,
  resetSettings,
  getLibrary,
  saveLibrary,
  getHistory,
  saveHistory,
  clearHistory,
};
