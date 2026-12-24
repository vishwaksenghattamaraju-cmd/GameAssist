const { contextBridge, ipcRenderer } = require('electron');

// Strict, explicit allow-listed IPC API. No raw Node or ipcRenderer exposed.
contextBridge.exposeInMainWorld('gameAssist', {
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  openDataFolder: () => ipcRenderer.invoke('app:openDataFolder'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  exportReport: (payload) => ipcRenderer.invoke('app:exportReport', payload),
  notify: (title, body) => ipcRenderer.invoke('app:notify', { title, body }),

  // Hardware & Live Monitoring
  getHardware: (refresh = false) => ipcRenderer.invoke('sys:getHardware', { refresh }),
  getMetrics: () => ipcRenderer.invoke('sys:getMetrics'),
  getHistory: () => ipcRenderer.invoke('sys:getHistory'),
  saveHistory: (points) => ipcRenderer.invoke('sys:saveHistory', points),
  clearHistory: () => ipcRenderer.invoke('sys:clearHistory'),

  // Processes
  getProcesses: (opts = {}) => ipcRenderer.invoke('proc:list', opts),
  terminateProcess: (opts) => ipcRenderer.invoke('proc:terminate', opts),

  // Compatibility & Games DB
  getGamesDatabase: () => ipcRenderer.invoke('games:database'),
  checkCompatibility: (opts = {}) => ipcRenderer.invoke('games:checkCompatibility', opts),

  // Analyzer & Assistant
  analyzePerformance: () => ipcRenderer.invoke('ai:analyze'),
  askAssistant: (question) => ipcRenderer.invoke('ai:ask', { question }),

  // Personal Game Library
  getLibrary: () => ipcRenderer.invoke('library:list'),
  addGame: (game) => ipcRenderer.invoke('library:add', game),
  updateGame: (game) => ipcRenderer.invoke('library:update', game),
  removeGame: (id) => ipcRenderer.invoke('library:remove', id),
  pickGameExecutable: () => ipcRenderer.invoke('library:pickExe'),
  launchGame: (id) => ipcRenderer.invoke('library:launch', id),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial) => ipcRenderer.invoke('settings:save', partial),
  resetSettings: () => ipcRenderer.invoke('settings:reset'),
});
