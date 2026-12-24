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
  checkCompatibility: (opts?: { query?: string; gameId?: string }) => Promise<{
    results?: CompatibilityResult[];
    result?: CompatibilityResult | null;
  }>;
  analyzePerformance: () => Promise<PerformanceAnalysis>;
  askAssistant: (question: string) => Promise<AssistantReply>;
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

export function getApi(): GameAssistBridge {
  if (!window.gameAssist) {
    throw new Error(
      'GameAssist IPC bridge is unavailable. Launch the app through Electron (npm run dev or npm start) rather than a plain browser tab.'
    );
  }
  return window.gameAssist;
}
