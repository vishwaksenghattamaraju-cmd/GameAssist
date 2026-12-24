import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  buildHardwareInfoFromWebSpec,
  checkWebApiHealth,
  clearWebSpec,
  getApi,
  isDesktopApp,
  loadSavedWebSpec,
  saveWebSpec,
  WEB_SPEC_STORAGE_KEY,
  type UserHardwareSpec,
} from '../lib/api';
import type {
  AppInfo,
  AppSettings,
  HardwareInfo,
  HistoryPoint,
  LibraryGame,
  MetricsSnapshot,
  PageId,
} from '../types';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  text: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  refreshIntervalMs: 1500,
  theme: 'green',
  videoBackground: true,
  videoDimOpacity: 45,
  launchAtStartup: false,
  notifications: true,
  tempUnit: 'C',
  storageUnit: 'GB',
  saveHistory: true,
  historyMaxPoints: 180,
  externalAI: {
    enabled: false,
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    apiKey: '',
  },
};

interface AppContextValue {
  page: PageId;
  setPage: (p: PageId) => void;
  isDesktop: boolean;
  webSpec: UserHardwareSpec | null;
  saveWebHardwareSpec: (spec: UserHardwareSpec) => void;
  clearWebHardwareSpec: () => void;
  webAiConfigured: boolean;
  appInfo: AppInfo | null;
  hardware: HardwareInfo | null;
  metrics: MetricsSnapshot | null;
  history: HistoryPoint[];
  library: LibraryGame[];
  settings: AppSettings;
  monitoring: boolean;
  setMonitoring: (val: boolean) => void;
  backendStatus: 'connecting' | 'online' | 'error';
  backendError: string | null;
  loadingHardware: boolean;
  refreshHardware: () => Promise<void>;
  refreshMetricsOnce: () => Promise<void>;
  clearHistory: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  resetAllSettings: () => Promise<void>;
  setLibrary: React.Dispatch<React.SetStateAction<LibraryGame[]>>;
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isDesktop = isDesktopApp();
  const [page, setPage] = useState<PageId>('dashboard');
  const [webSpec, setWebSpec] = useState<UserHardwareSpec | null>(() => (isDesktop ? null : loadSavedWebSpec()));
  const [webAiConfigured, setWebAiConfigured] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [library, setLibrary] = useState<LibraryGame[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [monitoring, setMonitoring] = useState(true);
  const [backendStatus, setBackendStatus] = useState<'connecting' | 'online' | 'error'>('connecting');
  const [backendError, setBackendError] = useState<string | null>(null);
  const [loadingHardware, setLoadingHardware] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const historyRef = useRef<HistoryPoint[]>([]);
  const samplesSinceSaveRef = useRef(0);
  const notifiedHighRamRef = useRef(false);

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Apply theme accent attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme || 'green');
  }, [settings.theme]);

  const appendHistoryPoint = useCallback(
    (snap: MetricsSnapshot, maxPts: number) => {
      const dt = new Date(snap.timestamp * 1000);
      const label = dt.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const pt: HistoryPoint = {
        ts: snap.timestamp,
        label,
        cpu: snap.cpu.utilization.value,
        gpu: snap.gpu?.utilization.value ?? null,
        ram: snap.memory.percent,
        vram: snap.gpu?.vramPercent.value ?? null,
        cpuTemp: snap.cpu.temperature.value,
        gpuTemp: snap.gpu?.temperature.value ?? null,
        fps: snap.gaming.fps.value,
        frameTime: snap.gaming.frameTimeMs.value,
        diskReadMBs: Number((snap.storage.readBps / (1024 * 1024)).toFixed(2)),
        diskWriteMBs: Number((snap.storage.writeBps / (1024 * 1024)).toFixed(2)),
      };
      const next = [...historyRef.current, pt].slice(-Math.max(30, maxPts));
      historyRef.current = next;
      setHistory(next);
      return next;
    },
    []
  );

  // Initial load: Desktop uses Electron IPC; Web checks FastAPI /api/health & loads saved user specs
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      if (!isDesktop) {
        try {
          const api = getApi();
          const [info, loadedSettings] = await Promise.all([api.getAppInfo(), api.getSettings()]);
          if (cancelled) return;
          setAppInfo(info);
          setSettings(loadedSettings);
          const saved = loadSavedWebSpec();
          if (saved) {
            setWebSpec(saved);
            setHardware(buildHardwareInfoFromWebSpec(saved));
          }
          setLoadingHardware(false);
          const health = await checkWebApiHealth();
          if (cancelled) return;
          setWebAiConfigured(Boolean(health.aiConfigured));
          setBackendStatus('online');
          setBackendError(null);
        } catch (err) {
          if (cancelled) return;
          setBackendStatus('error');
          setBackendError(err instanceof Error ? err.message : String(err));
          setLoadingHardware(false);
        }
        return;
      }

      try {
        const api = getApi();
        const [info, loadedSettings, loadedLib, loadedHist] = await Promise.all([
          api.getAppInfo(),
          api.getSettings(),
          api.getLibrary(),
          api.getHistory(),
        ]);
        if (cancelled) return;
        setAppInfo(info);
        setSettings(loadedSettings);
        setLibrary(loadedLib);
        if (Array.isArray(loadedHist) && loadedHist.length > 0) {
          historyRef.current = loadedHist;
          setHistory(loadedHist);
        }

        // Now wait for Python hardware detection
        setLoadingHardware(true);
        const hw = await api.getHardware(false);
        if (cancelled) return;
        setHardware(hw);
        setBackendStatus('online');
        setBackendError(null);
        setLoadingHardware(false);

        const firstMetrics = await api.getMetrics();
        if (cancelled) return;
        setMetrics(firstMetrics);
        appendHistoryPoint(firstMetrics, loadedSettings.historyMaxPoints || 180);
      } catch (err) {
        if (cancelled) return;
        setBackendStatus('error');
        setBackendError(err instanceof Error ? err.message : String(err));
        setLoadingHardware(false);
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, [appendHistoryPoint, isDesktop]);

  // Sync saved web PC specs if updated in another browser tab
  useEffect(() => {
    if (isDesktop) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== WEB_SPEC_STORAGE_KEY) return;
      const latest = loadSavedWebSpec();
      setWebSpec(latest);
      setHardware(latest ? buildHardwareInfoFromWebSpec(latest) : null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isDesktop]);

  const saveWebHardwareSpec = useCallback(
    (spec: UserHardwareSpec) => {
      saveWebSpec(spec);
      setWebSpec(spec);
      setHardware(buildHardwareInfoFromWebSpec(spec));
      pushToast('success', 'PC specifications saved.');
    },
    [pushToast]
  );

  const clearWebHardwareSpec = useCallback(() => {
    clearWebSpec();
    setWebSpec(null);
    setHardware(null);
    pushToast('info', 'Saved web PC specifications cleared.');
  }, [pushToast]);

  const refreshHardware = useCallback(async () => {
    if (!isDesktop) {
      setLoadingHardware(true);
      try {
        const health = await checkWebApiHealth();
        setWebAiConfigured(Boolean(health.aiConfigured));
        setBackendStatus('online');
        setBackendError(null);
        pushToast('success', 'Connected to GameAssist Web API.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setBackendStatus('error');
        setBackendError(msg);
        pushToast('error', msg);
      } finally {
        setLoadingHardware(false);
      }
      return;
    }
    setLoadingHardware(true);
    try {
      const api = getApi();
      const hw = await api.getHardware(true);
      setHardware(hw);
      setBackendStatus('online');
      setBackendError(null);
      pushToast('success', 'Hardware specifications refreshed.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBackendStatus('error');
      setBackendError(msg);
      pushToast('error', `Hardware refresh failed: ${msg}`);
    } finally {
      setLoadingHardware(false);
    }
  }, [isDesktop, pushToast]);

  const refreshMetricsOnce = useCallback(async () => {
    try {
      const api = getApi();
      const snap = await api.getMetrics();
      setMetrics(snap);
      setBackendStatus('online');
      setBackendError(null);
      appendHistoryPoint(snap, settings.historyMaxPoints || 180);
    } catch (err) {
      setBackendStatus('error');
      setBackendError(err instanceof Error ? err.message : String(err));
    }
  }, [appendHistoryPoint, settings.historyMaxPoints]);

  // Real-time monitoring loop (Desktop Electron only — never runs fake telemetry in browser)
  useEffect(() => {
    if (!isDesktop || !monitoring || backendStatus !== 'online') return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const interval = Math.max(500, settings.refreshIntervalMs || 1500);

    async function tick() {
      if (!active) return;
      try {
        const api = getApi();
        const snap = await api.getMetrics();
        if (!active) return;
        setMetrics(snap);
        const updated = appendHistoryPoint(snap, settings.historyMaxPoints || 180);

        // Periodically persist history even after the rolling window reaches maxPts
        if (settings.saveHistory) {
          samplesSinceSaveRef.current += 1;
          if (samplesSinceSaveRef.current >= 10) {
            samplesSinceSaveRef.current = 0;
            api.saveHistory(updated).catch(() => {});
          }
        }

        // Gentle RAM warning notification (once per spike)
        if (settings.notifications && snap.memory.percent >= 92 && !notifiedHighRamRef.current) {
          notifiedHighRamRef.current = true;
          api.notify('GameAssist — High Memory Usage', `System RAM is at ${snap.memory.percent.toFixed(0)}%. Consider closing background apps before gaming.`);
        } else if (snap.memory.percent < 82) {
          notifiedHighRamRef.current = false;
        }
      } catch (err) {
        if (!active) return;
        setBackendError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) {
          timer = setTimeout(tick, interval);
        }
      }
    }

    timer = setTimeout(tick, interval);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [monitoring, backendStatus, settings.refreshIntervalMs, settings.saveHistory, settings.historyMaxPoints, settings.notifications, appendHistoryPoint]);

  const clearHistory = useCallback(async () => {
    historyRef.current = [];
    samplesSinceSaveRef.current = 0;
    setHistory([]);
    try {
      await getApi().clearHistory();
      pushToast('info', 'Performance history cleared.');
    } catch {
      // ignore
    }
  }, [pushToast]);

  const updateSettings = useCallback(
    async (partial: Partial<AppSettings>) => {
      const api = getApi();
      const merged = await api.saveSettings(partial);
      setSettings(merged);
      pushToast('success', 'Settings saved.');
    },
    [pushToast]
  );

  const resetAllSettings = useCallback(async () => {
    const api = getApi();
    const defaults = await api.resetSettings();
    setSettings(defaults);
    pushToast('info', 'Settings reset to defaults.');
  }, [pushToast]);

  return (
    <AppContext.Provider
      value={{
        page,
        setPage,
        isDesktop,
        webSpec,
        saveWebHardwareSpec,
        clearWebHardwareSpec,
        webAiConfigured,
        appInfo,
        hardware,
        metrics,
        history,
        library,
        settings,
        monitoring,
        setMonitoring,
        backendStatus,
        backendError,
        loadingHardware,
        refreshHardware,
        refreshMetricsOnce,
        clearHistory,
        updateSettings,
        resetAllSettings,
        setLibrary,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
