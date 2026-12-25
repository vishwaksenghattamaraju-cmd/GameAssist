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
  gpuRendererHint: string | null;
}

export interface LiveTelemetryPayload {
  cpuUtilPercent?: number | null;
  gpuUtilPercent?: number | null;
  ramUsedGB?: number | null;
  ramTotalGB?: number | null;
  ramPercent?: number | null;
  vramUsedMB?: number | null;
  vramTotalMB?: number | null;
  cpuTempC?: number | null;
  gpuTempC?: number | null;
  cpuClockMHz?: number | null;
  gpuClockMHz?: number | null;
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
  askAssistant: (
    question: string,
    spec?: UserHardwareSpec | null,
    telemetry?: LiveTelemetryPayload | null
  ) => Promise<AssistantReply>;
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

let cachedGpuHint: string | null | undefined;

function detectWebGlGpuHint(): string | null {
  if (cachedGpuHint !== undefined) return cachedGpuHint;
  if (typeof document === 'undefined') {
    cachedGpuHint = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedGpuHint = null;
      return null;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) {
      cachedGpuHint = null;
      return null;
    }
    const raw = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').trim();
    if (!raw || raw.toLowerCase() === 'unknown' || raw.toLowerCase().includes('swiftshader')) {
      cachedGpuHint = null;
      return null;
    }
    // Clean Chromium ANGLE wrapper: "ANGLE (Intel, Intel(R) HD Graphics 520 Direct3D11 vs_5_0 ps_5_0, ...)"
    const angleMatch = raw.match(/^ANGLE\s*\([^,]+,\s*([^,(]+?)(?:\s+Direct3D|\s+OpenGL|\s+Vulkan|\s+Metal|\s+vs_|\s*\(|,|$)/i);
    const cleaned = (angleMatch ? angleMatch[1] : raw).replace(/\s+/g, ' ').trim();
    cachedGpuHint = cleaned.length >= 3 ? cleaned.slice(0, 140) : null;
    return cachedGpuHint;
  } catch {
    cachedGpuHint = null;
    return null;
  }
}

export function getBrowserDetectedHints(): BrowserDetectedHints {
  if (typeof navigator === 'undefined') {
    return { logicalThreads: null, approxRamGB: null, platform: null, gpuRendererHint: null };
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    logicalThreads: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    approxRamGB: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    platform: nav.platform || null,
    gpuRendererHint: detectWebGlGpuHint(),
  };
}

export function loadSavedWebSpec(): UserHardwareSpec | null {
  try {
    const raw = localStorage.getItem(WEB_SPEC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const cpu = typeof parsed.cpu === 'string' ? parsed.cpu.trim() : '';
    const gpu = typeof parsed.gpu === 'string' ? parsed.gpu.trim() : '';
    const ramGB = Number(parsed.ramGB);
    const storageGB = Number(parsed.storageGB);
    const rawVram = parsed.vramMB != null && parsed.vramMB !== '' ? Number(parsed.vramMB) : null;
    const rawThreads = parsed.cpuThreads != null && parsed.cpuThreads !== '' ? Number(parsed.cpuThreads) : null;
    const rawCores = parsed.cpuCores != null && parsed.cpuCores !== '' ? Number(parsed.cpuCores) : null;
    if (cpu.length < 2 || gpu.length < 2 || !Number.isFinite(ramGB) || ramGB <= 0.5 || !Number.isFinite(storageGB) || storageGB < 0) {
      return null;
    }
    const validStorageTypes = ['NVMe SSD', 'SSD', 'HDD', 'Unknown'] as const;
    const storageType = validStorageTypes.includes(parsed.storageType as (typeof validStorageTypes)[number])
      ? (parsed.storageType as UserHardwareSpec['storageType'])
      : 'SSD';
    return {
      cpu,
      gpu,
      vramMB: rawVram != null && Number.isFinite(rawVram) && rawVram >= 128 ? Math.round(rawVram) : null,
      ramGB,
      storageGB,
      storageType,
      os: typeof parsed.os === 'string' && parsed.os.trim() ? parsed.os.trim() : 'Windows 11 64-bit',
      cpuCores: rawCores != null && Number.isFinite(rawCores) && rawCores >= 1 ? Math.round(rawCores) : null,
      cpuThreads: rawThreads != null && Number.isFinite(rawThreads) && rawThreads >= 1 ? Math.round(rawThreads) : null,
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

async function webFetch<T>(path: string, init?: RequestInit, timeoutMs = 20000): Promise<T> {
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      mode: 'cors',
      credentials: 'omit',
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      const hint = path.startsWith('/api/health')
        ? 'The Render backend may still be waking up from sleep — please retry in a few seconds.'
        : 'The AI response took too long — please retry or ask a shorter question.';
      throw new Error(`Request to ${path} timed out after ${Math.round(timeoutMs / 1000)}s. ${hint}`);
    }
    throw new Error(
      `Unable to reach ${base}${path}. Confirm you are online and hard-refresh the app (Ctrl+Shift+R) if an older cached version is open.`
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let msg = `API request failed (HTTP ${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.error === 'string') {
        msg = body.error;
      } else if (typeof body.detail === 'string') {
        msg = body.detail;
      } else if (Array.isArray(body.detail) && body.detail.length > 0) {
        msg = body.detail
          .map((item: { msg?: string; loc?: Array<string | number> }) => {
            const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : '';
            return field ? `${field}: ${item.msg || 'invalid value'}` : item.msg || 'invalid input';
          })
          .join('; ');
      }
    } catch {
      // ignore non-JSON body
    }
    if (res.status === 429 && msg.startsWith('API request failed')) {
      msg = 'Rate limit reached. Please wait a moment and try again.';
    }
    throw new Error(msg);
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
  const data = await webFetch<WebHealthResponse>('/api/health', undefined, 45000);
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
  askAssistant: async (question, spec, telemetry) => {
    // Use ?? so passing null never blocks falling back to saved specs in localStorage.
    // 75s exceeds the backend's 50s total Gemini time budget so backend fallback always arrives first.
    const active = spec ?? loadSavedWebSpec();
    const hints = getBrowserDetectedHints();
    const hasHints = Boolean(hints.logicalThreads || hints.approxRamGB || hints.gpuRendererHint || hints.platform);
    return webFetch<AssistantReply>(
      '/api/assistant/chat',
      {
        method: 'POST',
        body: JSON.stringify({
          question,
          hardware: active || null,
          browserHints: hasHints ? hints : null,
          telemetry: telemetry || null,
        }),
      },
      75000
    );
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
