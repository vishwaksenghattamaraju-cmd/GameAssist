/**
 * Central dual-platform API client for GameAssist.
 *
 * - Desktop Mode (Electron): detects `window.gameAssist` and uses local IPC.
 * - Web Mode (Browser / Vercel): calls the hosted FastAPI backend at `VITE_API_BASE_URL`.
 *
 * Zero Electron or Node.js modules are imported here so browser bundles stay clean.
 */

import type {
  AppInfo,
  AppSettings,
  AssistantReply,
  CompatibilityResult,
  GameDatabaseEntry,
  HardwareInfo,
  HistoryPoint,
  LibraryGame,
  MetricsSnapshot,
  PerformanceAnalysis,
  ProcessItem,
} from '../types';

export interface UserHardwareSpec {
  cpu: string;
  gpu: string;
  vramMB?: number | null;
  ramGB: number;
  storageGB: number;
  storageType: 'NVMe SSD' | 'SSD' | 'HDD' | 'Unknown';
  os: string;
  cpuCores?: number | null;
  cpuThreads?: number | null;
}

export interface BrowserDetectedHints {
  logicalThreads: number | null;
  approxRamGB: number | null;
  platform: string | null;
}

interface GameAssistBridge {
  getAppInfo: () => Promise<AppInfo>;
  openDataFolder: () => Promise<{ ok: boolean }>;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  exportReport: (payload: unknown) => Promise<{ ok?: boolean; canceled?: boolean; filePath?: string }>;
  notify: (title: string, body: string) => Promise<{ ok: boolean }>;
  getHardware: (refresh?: boolean) => Promise<HardwareInfo>;
  getMetrics: () => Promise<MetricsSnapshot>;
  getHistory: () => Promise<HistoryPoint[]>;
  saveHistory: (points: HistoryPoint[]) => Promise<HistoryPoint[]>;
  clearHistory: () => Promise<HistoryPoint[]>;
  getProcesses: (opts?: { limit?: number; sortBy?: 'cpu' | 'memory' | 'name' }) => Promise<{
    totalCount: number;
    processes: ProcessItem[];
  }>;
  terminateProcess: (opts: { pid: number; force?: boolean; confirmed: boolean }) => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
    canForce?: boolean;
  }>;
  getGamesDatabase: () => Promise<{ games: GameDatabaseEntry[] }>;
  checkCompatibility: (opts?: { query?: string; gameId?: string; hardware?: UserHardwareSpec }) => Promise<{
    results?: CompatibilityResult[];
    result?: CompatibilityResult | null;
  }>;
  analyzePerformance: (spec?: UserHardwareSpec | null) => Promise<PerformanceAnalysis>;
  askAssistant: (question: string, spec?: UserHardwareSpec | null) => Promise<AssistantReply>;
  getLibrary: () => Promise<LibraryGame[]>;
  addGame: (game: Partial<LibraryGame>) => Promise<{ entry: LibraryGame; library: LibraryGame[] }>;
  updateGame: (game: Partial<LibraryGame> & { id: string }) => Promise<{
    ok: boolean;
    entry?: LibraryGame;
    library?: LibraryGame[];
    error?: string;
  }>;
  removeGame: (id: string) => Promise<{ ok: boolean; library: LibraryGame[] }>;
  pickGameExecutable: () => Promise<{
    canceled: boolean;
    exePath?: string;
    suggestedName?: string;
    iconDataUrl?: string | null;
  }>;
  launchGame: (id: string) => Promise<{ ok: boolean; error?: string; game?: LibraryGame; library?: LibraryGame[] }>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  resetSettings: () => Promise<AppSettings>;
}

declare global {
  interface Window {
    gameAssist?: GameAssistBridge;
  }
}

export const WEB_SPEC_STORAGE_KEY = 'gameassist_web_hardware_spec_v1';
const WEB_SETTINGS_STORAGE_KEY = 'gameassist_web_settings_v1';

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.gameAssist);
}

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return 'http://localhost:8000';
  }
  return '';
}

export function getBrowserDetectedHints(): BrowserDetectedHints {
  if (typeof navigator === 'undefined') {
    return { logicalThreads: null, approxRamGB: null, platform: null };
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    logicalThreads: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    approxRamGB: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    platform: nav.platform || null,
  };
}

export function loadSavedWebSpec(): UserHardwareSpec | null {
  try {
    const raw = localStorage.getItem(WEB_SPEC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserHardwareSpec>;
    if (!parsed.cpu || !parsed.gpu || typeof parsed.ramGB !== 'number' || typeof parsed.storageGB !== 'number') {
      return null;
    }
    return {
      cpu: parsed.cpu,
      gpu: parsed.gpu,
      vramMB: parsed.vramMB ?? null,
      ramGB: parsed.ramGB,
      storageGB: parsed.storageGB,
      storageType: parsed.storageType || 'SSD',
      os: parsed.os || 'Windows 11 64-bit',
      cpuCores: parsed.cpuCores ?? null,
      cpuThreads: parsed.cpuThreads ?? null,
    };
  } catch {
    return null;
  }
}

export function saveWebSpec(spec: UserHardwareSpec): void {
  localStorage.setItem(WEB_SPEC_STORAGE_KEY, JSON.stringify(spec));
}

export function clearWebSpec(): void {
  localStorage.removeItem(WEB_SPEC_STORAGE_KEY);
}

async function webFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const base = getApiBaseUrl();
  if (!base) {
    throw new Error(
      'Web API URL is not configured. Set VITE_API_BASE_URL in your Vercel environment variables pointing to your Render backend.'
    );
  }
  const hasBody = init?.body != null;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...((init?.headers as Record<string, string>) || {}),
  };

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      mode: 'cors',
      credentials: 'omit',
      headers,
    });
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    throw new Error(
      `Unable to reach GameAssist API at ${base}${path}${detail}. Check network connectivity, CORS settings, and CSP connect-src.`
    );
  }
  if (!res.ok) {
    let msg = `API request failed (HTTP ${res.status})`;
    try {
      const body = await res.json();
      msg = body.error || body.detail || msg;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return (await res.json()) as T;
}

export interface WebHealthResponse {
  status: string;
  service: string;
  version: string;
  mode: string;
  gamesCount: number;
  aiConfigured: boolean;
  liveHardwareMonitoring: boolean;
}

export async function checkWebApiHealth(): Promise<WebHealthResponse> {
  const data = await webFetch<WebHealthResponse>('/api/health');
  if (!data || data.status !== 'ok') {
    throw new Error('GameAssist API health check returned an unexpected status.');
  }
  return data;
}

const WEB_DEFAULT_SETTINGS: AppSettings = {
  refreshIntervalMs: 1500,
  theme: 'green',
  videoBackground: true,
  videoDimOpacity: 45,
  launchAtStartup: false,
  notifications: true,
  tempUnit: 'C',
  storageUnit: 'GB',
  saveHistory: false,
  historyMaxPoints: 180,
  externalAI: {
    enabled: false,
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    apiKey: '',
  },
};

function readWebSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(WEB_SETTINGS_STORAGE_KEY);
    if (!raw) return WEB_DEFAULT_SETTINGS;
    return { ...WEB_DEFAULT_SETTINGS, ...JSON.parse(raw), externalAI: WEB_DEFAULT_SETTINGS.externalAI };
  } catch {
    return WEB_DEFAULT_SETTINGS;
  }
}

export function buildHardwareInfoFromWebSpec(spec: UserHardwareSpec): HardwareInfo {
  const ramBytes = Math.round(spec.ramGB * 1024 ** 3);
  const storageBytes = Math.round(spec.storageGB * 1024 ** 3);
  const hints = getBrowserDetectedHints();
  return {
    detectedAt: new Date().toISOString(),
    hostname: 'Web Profile (User Provided)',
    systemModel: null,
    cpu: {
      name: spec.cpu,
      vendor: 'User Provided',
      cores: spec.cpuCores ?? 0,
      threads: spec.cpuThreads ?? hints.logicalThreads ?? 0,
      baseClockMHz: null,
      maxClockMHz: null,
      architecture: '64-bit',
      socket: null,
      l2CacheKB: null,
      l3CacheKB: null,
      virtualizationEnabled: null,
      tier: { score: 0, label: 'Calculated on server' },
    },
    gpus: [
      {
        id: 'user-gpu-0',
        index: 0,
        nvidiaIndex: null,
        name: spec.gpu,
        vendor: 'User Provided',
        type: 'Dedicated',
        isIntegrated: false,
        vramMB: spec.vramMB ?? null,
        vramSource: spec.vramMB ? 'User Provided' : null,
        vramNote: 'Entered manually in web mode.',
        driverVersion: null,
        driverDate: null,
        videoProcessor: null,
        maxClockMHz: null,
        resolution: null,
        refreshRateHz: null,
        status: 'User Provided',
        tier: { score: 0, label: 'Calculated on server' },
      },
    ],
    primaryGpu: null,
    hasMultiGpu: false,
    memory: {
      totalBytes: ramBytes,
      totalGB: spec.ramGB,
      installedBytes: ramBytes,
      moduleCount: 0,
      maxSpeedMHz: null,
      modules: [],
    },
    storage: {
      totalBytes: storageBytes,
      freeBytes: storageBytes,
      usedBytes: 0,
      volumes: [{ device: 'User Storage', mountpoint: '', fstype: spec.storageType, totalBytes: storageBytes, usedBytes: 0, freeBytes: storageBytes, percent: 0 }],
      physicalDisks: [{ model: spec.storageType, sizeBytes: storageBytes, interface: null, mediaType: spec.storageType, status: 'User Provided' }],
      hasSSD: spec.storageType === 'SSD' || spec.storageType === 'NVMe SSD',
    },
    os: {
      name: spec.os,
      version: '',
      build: '',
      architecture: '64-bit',
      installDate: null,
      bootTime: 0,
      uptimeSeconds: 0,
    },
    motherboard: null,
    bios: null,
    powerPlan: null,
    capabilities: { wmi: false, nvidiaSmi: false, platform: 'web' },
  };
}

const DESKTOP_ONLY_MSG = 'This feature requires the GameAssist Windows Desktop app (.exe).';

const webBridge: GameAssistBridge = {
  getAppInfo: async () => ({
    name: 'GameAssist (Web)',
    version: '1.0.0',
    electron: '',
    chrome: '',
    node: '',
    platform: 'web',
    dataDir: 'Browser LocalStorage',
    backendReady: true,
    backendError: null,
  }),
  openDataFolder: async () => ({ ok: false }),
  openExternal: async (url) => {
    if (url.startsWith('https://')) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return { ok: true };
    }
    return { ok: false };
  },
  exportReport: async () => ({ canceled: true }),
  notify: async () => ({ ok: false }),
  getHardware: async () => {
    const spec = loadSavedWebSpec();
    if (!spec) throw new Error('No hardware profile entered yet.');
    return buildHardwareInfoFromWebSpec(spec);
  },
  getMetrics: async () => {
    throw new Error('Live system monitoring is only available in the Windows desktop app.');
  },
  getHistory: async () => [],
  saveHistory: async () => [],
  clearHistory: async () => [],
  getProcesses: async () => {
    throw new Error(DESKTOP_ONLY_MSG);
  },
  terminateProcess: async () => ({ ok: false, error: DESKTOP_ONLY_MSG }),
  getGamesDatabase: () => webFetch<{ games: GameDatabaseEntry[] }>('/api/games'),
  checkCompatibility: async (opts = {}) => {
    const spec = opts.hardware || loadSavedWebSpec();
    if (!spec) {
      // Fall back to browsing the game list if no spec entered yet
      throw new Error('Enter your PC specifications first to compare hardware requirements.');
    }
    return webFetch('/api/compatibility/check', {
      method: 'POST',
      body: JSON.stringify({
        hardware: spec,
        gameId: opts.gameId || null,
        query: opts.query || '',
      }),
    });
  },
  analyzePerformance: async (spec) => {
    const active = spec || loadSavedWebSpec();
    if (!active) {
      return webFetch<PerformanceAnalysis>('/api/recommendations');
    }
    const params = new URLSearchParams({
      cpu: active.cpu,
      gpu: active.gpu,
      ramGB: String(active.ramGB),
      storageGB: String(active.storageGB),
      storageType: active.storageType,
      os: active.os,
    });
    if (active.vramMB) params.set('vramMB', String(active.vramMB));
    return webFetch<PerformanceAnalysis>(`/api/recommendations?${params.toString()}`);
  },
  askAssistant: async (question, spec) => {
    const active = spec !== undefined ? spec : loadSavedWebSpec();
    return webFetch<AssistantReply>('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ question, hardware: active || null }),
    });
  },
  getLibrary: async () => [],
  addGame: async () => {
    throw new Error(DESKTOP_ONLY_MSG);
  },
  updateGame: async () => ({ ok: false, error: DESKTOP_ONLY_MSG }),
  removeGame: async () => ({ ok: false, library: [] }),
  pickGameExecutable: async () => ({ canceled: true }),
  launchGame: async () => ({ ok: false, error: DESKTOP_ONLY_MSG }),
  getSettings: async () => readWebSettings(),
  saveSettings: async (partial) => {
    const next = { ...readWebSettings(), ...partial, externalAI: WEB_DEFAULT_SETTINGS.externalAI };
    localStorage.setItem(WEB_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    return next;
  },
  resetSettings: async () => {
    localStorage.removeItem(WEB_SETTINGS_STORAGE_KEY);
    return WEB_DEFAULT_SETTINGS;
  },
};

export function getApi(): GameAssistBridge {
  if (typeof window !== 'undefined' && window.gameAssist) {
    return window.gameAssist;
  }
  return webBridge;
}
