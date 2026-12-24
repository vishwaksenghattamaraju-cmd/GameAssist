export type PageId =
  | 'dashboard'
  | 'monitor'
  | 'hardware'
  | 'compatibility'
  | 'library'
  | 'processes'
  | 'analyzer'
  | 'assistant'
  | 'settings';

export type ThemeId = 'green' | 'blue' | 'purple';

export interface MetricValue {
  value: number | null;
  available: boolean;
  source: string | null;
  reason: string | null;
  unit?: string | null;
}

export interface TierEstimate {
  score: number;
  label: string;
}

export interface GpuHardware {
  id: string;
  index: number;
  nvidiaIndex: number | null;
  name: string;
  vendor: string;
  type: 'Dedicated' | 'Integrated';
  isIntegrated: boolean;
  vramMB: number | null;
  vramSource: string | null;
  vramNote: string | null;
  driverVersion: string | null;
  driverDate: string | null;
  videoProcessor: string | null;
  maxClockMHz: number | null;
  resolution: string | null;
  refreshRateHz: number | null;
  status: string;
  tier: TierEstimate;
}

export interface RamModule {
  slot: string;
  capacityBytes: number;
  speedMHz: number | null;
  manufacturer: string;
  partNumber: string | null;
}

export interface StorageVolume {
  device: string;
  mountpoint: string;
  fstype: string;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  percent: number;
}

export interface PhysicalDisk {
  model: string;
  sizeBytes: number;
  interface: string | null;
  mediaType: string;
  status: string;
}

export interface HardwareInfo {
  detectedAt: string;
  hostname: string;
  systemModel: string | null;
  cpu: {
    name: string;
    vendor: string;
    cores: number;
    threads: number;
    baseClockMHz: number | null;
    maxClockMHz: number | null;
    architecture: string;
    socket: string | null;
    l2CacheKB: number | null;
    l3CacheKB: number | null;
    virtualizationEnabled: boolean | null;
    tier: TierEstimate;
  };
  gpus: GpuHardware[];
  primaryGpu: GpuHardware | null;
  hasMultiGpu: boolean;
  memory: {
    totalBytes: number;
    totalGB: number;
    installedBytes: number;
    moduleCount: number;
    maxSpeedMHz: number | null;
    modules: RamModule[];
  };
  storage: {
    totalBytes: number;
    freeBytes: number;
    usedBytes: number;
    volumes: StorageVolume[];
    physicalDisks: PhysicalDisk[];
    hasSSD: boolean;
  };
  os: {
    name: string;
    version: string;
    build: string;
    architecture: string;
    installDate: string | null;
    bootTime: number;
    uptimeSeconds: number;
  };
  motherboard: { manufacturer: string; product: string; version: string | null } | null;
  bios: { manufacturer: string; version: string | null; releaseDate: string | null } | null;
  powerPlan: string | null;
  capabilities: {
    wmi: boolean;
    nvidiaSmi: boolean;
    platform: string;
  };
}

export interface GpuSnapshot {
  id: string;
  name: string;
  vendor: string;
  type: string;
  isIntegrated: boolean;
  utilization: MetricValue;
  vramUsedMB: MetricValue;
  vramTotalMB: number | null;
  vramPercent: MetricValue;
  sharedUsedMB: MetricValue;
  temperature: MetricValue;
  clockMHz: MetricValue;
  powerW: MetricValue;
}

export interface MetricsSnapshot {
  timestamp: number;
  cpu: {
    utilization: MetricValue;
    perCore: number[];
    clockMHz: MetricValue;
    temperature: MetricValue;
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    percent: number;
    swapTotalBytes: number;
    swapUsedBytes: number;
    swapPercent: number;
  };
  gpu: GpuSnapshot | null;
  gpus: GpuSnapshot[];
  storage: {
    totalBytes: number;
    freeBytes: number;
    usedBytes: number;
    readBps: number;
    writeBps: number;
    volumes: Array<{
      device: string;
      totalBytes: number;
      usedBytes: number;
      freeBytes: number;
      percent: number;
    }>;
  };
  network: {
    rxBps: number;
    txBps: number;
  };
  gaming: {
    fps: MetricValue;
    frameTimeMs: MetricValue;
  };
  uptimeSeconds: number;
  processCount: number;
}

export interface HistoryPoint {
  ts: number;
  label: string;
  cpu: number | null;
  gpu: number | null;
  ram: number;
  vram: number | null;
  cpuTemp: number | null;
  gpuTemp: number | null;
  fps: number | null;
  frameTime: number | null;
  diskReadMBs: number;
  diskWriteMBs: number;
}

export interface ProcessItem {
  pid: number;
  name: string;
  cpuPercent: number;
  memoryBytes: number;
  memoryMB: number;
  memoryPercent: number;
  type: string;
  status: string;
  exe: string | null;
  isCritical: boolean;
  criticalReason: string | null;
}

export interface GameRequirementSet {
  cpu: string;
  cpuScore: number;
  gpu: string;
  gpuScore: number;
  vramMB: number;
  ramGB: number;
  storageGB: number;
  os: string;
}

export interface GameDatabaseEntry {
  id: string;
  title: string;
  genre: string;
  releaseYear: number;
  developer: string;
  accent?: string;
  minimum: GameRequirementSet;
  recommended: GameRequirementSet;
  notes?: string;
}

export interface ComponentCheck {
  component: string;
  status: 'recommended' | 'minimum' | 'insufficient';
  yours: string;
  yoursValue: number;
  minimum: string;
  minimumValue: number;
  recommended: string;
  recommendedValue: number;
  explanation: string;
}

export interface CompatibilityResult {
  game: GameDatabaseEntry;
  verdict: string;
  verdictCode: 'recommended' | 'minimum' | 'issues' | 'insufficient';
  summary: string;
  checks: ComponentCheck[];
  disclaimer: string;
}

export interface LibraryGameProfile {
  targetFps: number;
  resolution: string;
  preset: string;
  refreshIntervalMs: number;
  recordSession: boolean;
}

export interface LibraryGame {
  id: string;
  name: string;
  exePath: string;
  launchArgs: string;
  genre: string;
  iconDataUrl: string | null;
  notes: string;
  profile: LibraryGameProfile;
  launchCount: number;
  lastLaunchedAt: string | null;
  addedAt: string;
}

export interface AnalysisFinding {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  metric: string;
  detail: string;
}

export interface OptimizationRec {
  id: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  detail: string;
  impact: string;
}

export interface PerformanceAnalysis {
  score: number;
  healthLabel: string;
  bottleneckNote: string;
  safetyNote: string;
  findings: AnalysisFinding[];
  recommendations: OptimizationRec[];
}

export interface AssistantReply {
  mode: 'local' | 'external';
  model?: string;
  reply: string;
  warning?: string;
  referencedGameId?: string;
}

export interface AppSettings {
  refreshIntervalMs: number;
  theme: ThemeId;
  videoBackground: boolean;
  videoDimOpacity: number;
  launchAtStartup: boolean;
  notifications: boolean;
  tempUnit: 'C' | 'F';
  storageUnit: 'GB' | 'GiB';
  saveHistory: boolean;
  historyMaxPoints: number;
  externalAI: {
    enabled: boolean;
    endpoint: string;
    model: string;
    apiKey: string;
  };
}

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  dataDir: string;
  backendReady: boolean;
  backendError: string | null;
}
