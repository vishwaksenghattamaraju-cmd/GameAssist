import React from 'react';
import {
  Activity,
  Bot,
  Clock,
  Cpu,
  Gamepad2,
  Gauge,
  HardDrive,
  MemoryStick,
  MonitorCog,
  Play,
  Thermometer,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GaugeCard } from '../components/GaugeCard';
import { MetricBadge } from '../components/MetricBadge';
import { WebHardwareForm } from '../components/WebHardwareForm';
import { useApp } from '../context/AppContext';
import { formatClock, formatStorageGB, formatTemp, formatUptime, themeHex } from '../lib/format';

export const Dashboard: React.FC = () => {
  const { hardware, metrics, history, settings, setPage, library, isDesktop, webSpec, saveWebHardwareSpec, clearWebHardwareSpec } = useApp();
  const colors = themeHex(settings.theme);

  if (!isDesktop) {
    return (
      <div className="space-y-5 animate-fade-in-up">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="ga-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">CPU / GPU Live Usage</p>
            <p className="font-display-gaming text-2xl font-bold text-slate-400 mt-2">Desktop Only</p>
            <p className="text-[11px] text-slate-500 mt-1">Browsers cannot read real-time CPU, GPU, or temperature sensors.</p>
          </div>
          <div className="ga-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Your Hardware Profile</p>
            <p className="font-display-gaming text-2xl font-bold text-white mt-2 truncate">
              {webSpec ? `${webSpec.ramGB} GB · ${webSpec.storageType}` : 'Not Entered Yet'}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 truncate">
              {webSpec ? `${webSpec.cpu} / ${webSpec.gpu}` : 'Enter your PC specs below to run compatibility checks.'}
            </p>
          </div>
          <div className="ga-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Mode</p>
            <p className="font-display-gaming text-2xl font-bold text-sky-400 mt-2">Web Edition</p>
            <p className="text-[11px] text-slate-400 mt-1">No simulated metrics — live telemetry requires Windows (.exe).</p>
          </div>
        </div>

        <WebHardwareForm
          initial={webSpec}
          onSave={saveWebHardwareSpec}
          onClear={clearWebHardwareSpec}
          compact
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button onClick={() => setPage('compatibility')} className="ga-card-hover text-left flex items-center gap-4 group">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Gamepad2 className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white group-hover:text-accent-soft transition">Check Game Compatibility</p>
              <p className="text-xs text-slate-400">Compare your PC specs against 25 popular games</p>
            </div>
          </button>
          <button onClick={() => setPage('analyzer')} className="ga-card-hover text-left flex items-center gap-4 group">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Gauge className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white group-hover:text-amber-300 transition">Safe Recommendations</p>
              <p className="text-xs text-slate-400">Hardware-aware tips with zero risky tweaks</p>
            </div>
          </button>
          <button onClick={() => setPage('assistant')} className="ga-card-hover text-left flex items-center gap-4 group">
            <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white group-hover:text-sky-300 transition">Ask Gaming Assistant</p>
              <p className="text-xs text-slate-400">Powered by the GameAssist FastAPI backend</p>
            </div>
          </button>
        </div>
      </div>
    );
  }

  if (!hardware || !metrics) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 animate-pulse">
        {[1, 2, 3].map((i) => (
          <div key={i} className="ga-card h-56 bg-obsidian-850/60" />
        ))}
        <div className="ga-card md:col-span-3 h-72 bg-obsidian-850/60" />
      </div>
    );
  }

  const cpuUtil = metrics.cpu.utilization.value;
  const gpuSnap = metrics.gpu;
  const gpuUtil = gpuSnap?.utilization.value ?? null;
  const ramPct = metrics.memory.percent;

  const totalStorage = metrics.storage.totalBytes;
  const freeStorage = metrics.storage.freeBytes;
  const usedStorage = metrics.storage.usedBytes;
  const storagePct = totalStorage > 0 ? Math.round((usedStorage / totalStorage) * 100) : 0;

  const chartData = history.slice(-45);

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Top Radial Gauges */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <GaugeCard
          title="CPU Utilization"
          subtitle={hardware.cpu.name}
          percent={cpuUtil}
          valueText={cpuUtil != null ? `${cpuUtil.toFixed(0)}%` : 'N/A'}
          color={cpuUtil != null && cpuUtil >= 85 ? '#f43f5e' : colors.primary}
          source={metrics.cpu.utilization.source}
          footerLeft={formatClock(metrics.cpu.clockMHz.value)}
          footerRight={`${hardware.cpu.cores}C / ${hardware.cpu.threads}T`}
          unavailableReason={metrics.cpu.utilization.reason}
        />

        <GaugeCard
          title="GPU Utilization"
          subtitle={hardware.primaryGpu?.name || 'No GPU detected'}
          percent={gpuUtil}
          valueText={gpuUtil != null ? `${gpuUtil.toFixed(0)}%` : 'N/A'}
          color={gpuUtil != null && gpuUtil >= 90 ? '#f59e0b' : '#38bdf8'}
          source={gpuSnap?.utilization.source === 'Windows PDH GPU Engine' ? 'PDH' : gpuSnap?.utilization.source}
          footerLeft={hardware.primaryGpu?.type || 'GPU'}
          footerRight={
            gpuSnap?.vramPercent.available && gpuSnap.vramPercent.value != null
              ? `VRAM ${gpuSnap.vramPercent.value.toFixed(0)}%`
              : hardware.primaryGpu?.vramMB
              ? `${(hardware.primaryGpu.vramMB / 1024).toFixed(1)} GB`
              : 'Shared'
          }
          unavailableReason={gpuSnap?.utilization.reason}
        />

        <GaugeCard
          title="Memory (RAM)"
          subtitle={`${formatStorageGB(metrics.memory.usedBytes, settings.storageUnit)} used of ${formatStorageGB(metrics.memory.totalBytes, settings.storageUnit)}`}
          percent={ramPct}
          valueText={`${ramPct.toFixed(0)}%`}
          color={ramPct >= 85 ? '#f43f5e' : '#a855f7'}
          source="psutil"
          footerLeft={`Free: ${formatStorageGB(metrics.memory.availableBytes, settings.storageUnit)}`}
          footerRight={hardware.memory.maxSpeedMHz ? `${hardware.memory.maxSpeedMHz} MHz` : ''}
        />
      </div>

      {/* Temperatures, Clocks, Uptime, FPS */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricBadge
          label="CPU Temp"
          value={formatTemp(metrics.cpu.temperature.value, settings.tempUnit)}
          available={metrics.cpu.temperature.available}
          source={metrics.cpu.temperature.source}
          reason={metrics.cpu.temperature.reason}
        />
        <MetricBadge
          label="GPU Temp"
          value={formatTemp(gpuSnap?.temperature.value ?? null, settings.tempUnit)}
          available={Boolean(gpuSnap?.temperature.available)}
          source={gpuSnap?.temperature.source}
          reason={gpuSnap?.temperature.reason}
        />
        <MetricBadge
          label="CPU Clock"
          value={formatClock(metrics.cpu.clockMHz.value)}
          available={metrics.cpu.clockMHz.available}
          source={metrics.cpu.clockMHz.source}
          sublabel={hardware.cpu.maxClockMHz ? `Rated max ${formatClock(hardware.cpu.maxClockMHz)}` : undefined}
          reason={metrics.cpu.clockMHz.reason}
        />
        <MetricBadge
          label="GPU Clock"
          value={formatClock(gpuSnap?.clockMHz.value ?? null)}
          available={Boolean(gpuSnap?.clockMHz.available)}
          source={gpuSnap?.clockMHz.source}
          reason={gpuSnap?.clockMHz.reason}
        />
        <MetricBadge
          label="System Uptime"
          value={formatUptime(metrics.uptimeSeconds)}
          available={true}
          source="Live"
          sublabel={`${metrics.processCount} active processes`}
        />
      </div>

      {/* Live Trend Chart + Quick Specs */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="ga-card xl:col-span-2 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-accent-soft" />
                Live CPU / GPU / RAM Activity
              </h3>
              <p className="text-xs text-slate-400">
                Updating every {(settings.refreshIntervalMs / 1000).toFixed(1)}s — {history.length} samples captured
              </p>
            </div>
            <button onClick={() => setPage('monitor')} className="ga-btn-secondary text-xs py-1.5 px-3">
              Open Monitor
            </button>
          </div>

          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashCpu" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={colors.primary} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={colors.primary} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="dashGpu" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={28} />
                <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 10 }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f1420',
                    border: '1px solid #232c42',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cpu"
                  name="CPU %"
                  stroke={colors.primary}
                  strokeWidth={2}
                  fill="url(#dashCpu)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="gpu"
                  name="GPU %"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  fill="url(#dashGpu)"
                  isAnimationActive={false}
                  connectNulls
                />
                <Area
                  type="monotone"
                  dataKey="ram"
                  name="RAM %"
                  stroke="#a855f7"
                  strokeWidth={1.7}
                  fill="transparent"
                  strokeDasharray="4 3"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* System Profile Card */}
        <div className="ga-card flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display-gaming text-lg font-bold text-white">System Summary</h3>
              <button onClick={() => setPage('hardware')} className="text-xs text-accent-soft hover:underline">
                Full Specs
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-2.5">
                <Cpu className="w-4 h-4 text-accent-soft shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-slate-400">Processor</p>
                  <p className="text-slate-100 font-medium truncate" title={hardware.cpu.name}>
                    {hardware.cpu.name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Tier {hardware.cpu.tier.score}/100 · {hardware.cpu.tier.label}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Zap className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-slate-400">Graphics {hardware.hasMultiGpu ? `(${hardware.gpus.length} GPUs)` : ''}</p>
                  <p className="text-slate-100 font-medium truncate" title={hardware.primaryGpu?.name}>
                    {hardware.primaryGpu?.name || 'Unknown GPU'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {hardware.primaryGpu?.type} · Tier {hardware.primaryGpu?.tier.score ?? '?'}/100
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <MemoryStick className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-slate-400">Memory</p>
                  <p className="text-slate-100 font-medium">
                    {formatStorageGB(hardware.memory.totalBytes, settings.storageUnit)} Total
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <MonitorCog className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-slate-400">Operating System</p>
                  <p className="text-slate-100 font-medium truncate">
                    {hardware.os.name} (Build {hardware.os.build})
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Storage Bar */}
          <div className="pt-3 border-t border-obsidian-700/60">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="flex items-center gap-1.5 text-slate-300 font-medium">
                <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                Total Storage
              </span>
              <span className="font-mono text-slate-300">
                {formatStorageGB(freeStorage, settings.storageUnit)} free
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-obsidian-950 overflow-hidden border border-obsidian-700/70">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  storagePct >= 88 ? 'bg-rose-500' : storagePct >= 75 ? 'bg-amber-400' : 'bg-accent'
                }`}
                style={{ width: `${storagePct}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-slate-500 mt-1 font-mono">
              <span>{storagePct}% used</span>
              <span>{formatStorageGB(totalStorage, settings.storageUnit)} total</span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          onClick={() => setPage('compatibility')}
          className="ga-card-hover text-left flex items-center gap-4 group"
        >
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Gamepad2 className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white group-hover:text-accent-soft transition">Check Game Compatibility</p>
            <p className="text-xs text-slate-400">Test 25 popular PC games against your hardware</p>
          </div>
        </button>

        <button
          onClick={() => setPage('analyzer')}
          className="ga-card-hover text-left flex items-center gap-4 group"
        >
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
            <Gauge className="w-5 h-5 text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white group-hover:text-amber-300 transition">Run Performance Analyzer</p>
            <p className="text-xs text-slate-400">Find bottlenecks & safe optimization tips</p>
          </div>
        </button>

        <button
          onClick={() => setPage('assistant')}
          className="ga-card-hover text-left flex items-center gap-4 group"
        >
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-sky-400" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white group-hover:text-sky-300 transition">Ask Gaming Assistant</p>
            <p className="text-xs text-slate-400">Offline answers using live PC telemetry</p>
          </div>
        </button>
      </div>

      {/* Recent Library Shortcut */}
      {library.length > 0 && (
        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display-gaming text-base font-bold text-white flex items-center gap-2">
              <Play className="w-4 h-4 text-accent-soft" />
              Your Game Library ({library.length})
            </h3>
            <button onClick={() => setPage('library')} className="text-xs text-accent-soft hover:underline">
              Manage Library
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {library.slice(0, 4).map((g) => (
              <button
                key={g.id}
                onClick={() => setPage('library')}
                className="flex items-center gap-3 p-2.5 rounded-xl bg-obsidian-900/70 border border-obsidian-700/70 hover:border-accent/40 transition text-left"
              >
                {g.iconDataUrl ? (
                  <img src={g.iconDataUrl} alt="" className="w-9 h-9 rounded-lg object-contain bg-obsidian-950 p-0.5 shrink-0" />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-obsidian-800 flex items-center justify-center shrink-0">
                    <Gamepad2 className="w-4 h-4 text-accent-soft" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{g.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    {g.profile.preset} · {g.profile.targetFps} FPS target
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quiet transparent footer note when temp/FPS unavailable */}
      {(!metrics.cpu.temperature.available || !metrics.gaming.fps.available) && (
        <div className="flex items-center gap-2.5 text-[11px] text-slate-400 px-3 py-2 rounded-xl bg-obsidian-900/50 border border-obsidian-700/50">
          <Thermometer className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            Sensors not exposed by this hardware/OS (such as die temperature or global FPS without an active overlay)
            are honestly marked <strong className="text-slate-200">Unavailable</strong> instead of displaying fabricated values.
          </span>
          <span className="ml-auto flex items-center gap-1 font-mono text-slate-500 shrink-0">
            <Clock className="w-3 h-3" /> {new Date(metrics.timestamp * 1000).toLocaleTimeString()}
          </span>
        </div>
      )}
    </div>
  );
};
