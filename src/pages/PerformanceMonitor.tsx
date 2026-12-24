import React, { useState } from 'react';
import {
  Activity,
  Info,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { formatRate, formatStorageGB, formatTemp, themeHex } from '../lib/format';

export const PerformanceMonitor: React.FC = () => {
  const { hardware, metrics, history, settings, updateSettings, clearHistory, isDesktop } = useApp();
  const [windowSize, setWindowSize] = useState<number>(60);
  const colors = themeHex(settings.theme);

  if (!isDesktop) {
    return (
      <div className="ga-card max-w-2xl space-y-3 animate-fade-in-up">
        <div className="flex items-center gap-2 text-sky-300 font-display-gaming text-xl font-bold">
          <Activity className="w-5 h-5" />
          Live Performance Monitoring Requires Windows Desktop App
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Web browsers cannot read real-time CPU usage, GPU utilization, VRAM, temperatures, clock speeds, or disk I/O from your PC.
          GameAssist never displays fake or simulated telemetry on the website.
        </p>
        <p className="text-xs text-slate-400">
          Download and launch <strong className="text-slate-200">GameAssist for Windows (.exe)</strong> for real-time monitoring via Windows PDH, WMI, psutil, and nvidia-smi.
        </p>
      </div>
    );
  }

  const slice = history.slice(-windowSize);
  const hasCpuTemp = metrics?.cpu.temperature.available ?? false;
  const hasGpuTemp = metrics?.gpu?.temperature.available ?? false;
  const hasFps = metrics?.gaming.fps.available ?? false;
  const hasVramPct = metrics?.gpu?.vramPercent.available ?? false;

  const tooltipStyle = {
    backgroundColor: '#0f1420',
    border: '1px solid #232c42',
    borderRadius: '12px',
    fontSize: '12px',
  };

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Control Toolbar */}
      <div className="ga-card py-3.5 px-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="text-slate-400">Refresh Rate:</span>
            <select
              value={settings.refreshIntervalMs}
              onChange={(e) => updateSettings({ refreshIntervalMs: Number(e.target.value) })}
              className="ga-input py-1.5 px-2.5 text-xs w-auto"
            >
              <option value={500}>0.5 sec (Fast)</option>
              <option value={1000}>1.0 sec (Gaming)</option>
              <option value={1500}>1.5 sec (Balanced)</option>
              <option value={2500}>2.5 sec (Light)</option>
              <option value={5000}>5.0 sec (Eco)</option>
            </select>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="text-slate-400">Window:</span>
            <div className="flex rounded-xl bg-obsidian-900 border border-obsidian-700 p-0.5">
              {[30, 60, 120, 180].map((n) => (
                <button
                  key={n}
                  onClick={() => setWindowSize(n)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition ${
                    windowSize === n ? 'bg-accent/20 text-accent-soft' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {n} pts
                </button>
              ))}
            </div>
          </div>
        </div>

        <button onClick={clearHistory} className="ga-btn-secondary py-1.5 px-3 text-xs">
          <Trash2 className="w-3.5 h-3.5" />
          Clear History ({history.length})
        </button>
      </div>

      {/* Main CPU & GPU Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-display-gaming text-lg font-bold text-white">CPU Usage History</h3>
              <p className="text-[11px] text-slate-400">{hardware?.cpu.name}</p>
            </div>
            <span className="font-display-gaming text-2xl font-bold text-accent-soft">
              {metrics?.cpu.utilization.value != null ? `${metrics.cpu.utilization.value.toFixed(1)}%` : 'N/A'}
            </span>
          </div>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={slice} margin={{ top: 5, right: 6, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="pmCpu" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={colors.primary} stopOpacity={0.4} />
                    <stop offset="95%" stopColor={colors.primary} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={30} />
                <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 10 }} unit="%" />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="cpu" name="CPU %" stroke={colors.primary} strokeWidth={2} fill="url(#pmCpu)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {/* Per-core bars */}
          {metrics?.cpu.perCore && metrics.cpu.perCore.length > 0 && (
            <div className="mt-4 pt-3 border-t border-obsidian-700/60">
              <p className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">Per-Thread Utilization</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {metrics.cpu.perCore.map((val, i) => (
                  <div key={i} className="bg-obsidian-900/70 rounded-lg px-2.5 py-1.5 border border-obsidian-700/60">
                    <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-1">
                      <span>T{i}</span>
                      <span className="text-slate-200">{val.toFixed(0)}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-obsidian-950 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${val}%`, backgroundColor: val >= 85 ? '#f43f5e' : colors.primary }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-display-gaming text-lg font-bold text-white">GPU Usage History</h3>
              <p className="text-[11px] text-slate-400">
                {metrics?.gpu?.name || 'No GPU detected'} · {metrics?.gpu?.utilization.source || 'Unavailable'}
              </p>
            </div>
            <span className="font-display-gaming text-2xl font-bold text-sky-400">
              {metrics?.gpu?.utilization.value != null ? `${metrics.gpu.utilization.value.toFixed(1)}%` : 'Unavailable'}
            </span>
          </div>
          {metrics?.gpu?.utilization.available ? (
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={slice} margin={{ top: 5, right: 6, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="pmGpu" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                  <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={30} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 10 }} unit="%" />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="gpu" name="GPU %" stroke="#38bdf8" strokeWidth={2} fill="url(#pmGpu)" isAnimationActive={false} connectNulls />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[220px] flex flex-col items-center justify-center text-center px-6 rounded-xl bg-obsidian-900/60 border border-obsidian-700/60">
              <Info className="w-6 h-6 text-amber-400 mb-2" />
              <p className="text-sm font-semibold text-slate-200">GPU Utilization Unavailable</p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">{metrics?.gpu?.utilization.reason}</p>
            </div>
          )}

          {/* GPU Memory breakdown */}
          <div className="mt-4 pt-3 border-t border-obsidian-700/60 grid grid-cols-3 gap-2 text-xs">
            <div className="bg-obsidian-900/70 rounded-lg p-2.5 border border-obsidian-700/60">
              <p className="text-[10px] text-slate-400 uppercase">Dedicated VRAM</p>
              <p className="font-mono font-semibold text-slate-100 mt-0.5">
                {metrics?.gpu?.vramUsedMB.available && metrics.gpu.vramUsedMB.value != null
                  ? `${metrics.gpu.vramUsedMB.value.toFixed(0)} MB`
                  : 'Unavailable'}
              </p>
            </div>
            <div className="bg-obsidian-900/70 rounded-lg p-2.5 border border-obsidian-700/60">
              <p className="text-[10px] text-slate-400 uppercase">Shared GPU Mem</p>
              <p className="font-mono font-semibold text-sky-300 mt-0.5">
                {metrics?.gpu?.sharedUsedMB.available && metrics.gpu.sharedUsedMB.value != null
                  ? `${metrics.gpu.sharedUsedMB.value.toFixed(0)} MB`
                  : 'Unavailable'}
              </p>
            </div>
            <div className="bg-obsidian-900/70 rounded-lg p-2.5 border border-obsidian-700/60">
              <p className="text-[10px] text-slate-400 uppercase">Board Power</p>
              <p className="font-mono font-semibold text-slate-100 mt-0.5">
                {metrics?.gpu?.powerW.available && metrics.gpu.powerW.value != null
                  ? `${metrics.gpu.powerW.value.toFixed(1)} W`
                  : 'Unavailable'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* RAM & VRAM / Disk I/O */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-display-gaming text-lg font-bold text-white">RAM & VRAM Utilization</h3>
              <p className="text-[11px] text-slate-400">
                {metrics ? `${formatStorageGB(metrics.memory.usedBytes, settings.storageUnit)} / ${formatStorageGB(metrics.memory.totalBytes, settings.storageUnit)}` : ''}
              </p>
            </div>
            <span className="font-display-gaming text-2xl font-bold text-purple-400">
              {metrics ? `${metrics.memory.percent.toFixed(1)}%` : 'N/A'}
            </span>
          </div>
          <div className="h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={slice} margin={{ top: 5, right: 6, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={30} />
                <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 10 }} unit="%" />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="ram" name="RAM %" stroke="#a855f7" strokeWidth={2.2} dot={false} isAnimationActive={false} />
                {hasVramPct && (
                  <Line type="monotone" dataKey="vram" name="VRAM %" stroke="#22d3ee" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
          {!hasVramPct && metrics?.gpu?.vramPercent.reason && (
            <p className="text-[11px] text-slate-400 mt-2 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              {metrics.gpu.vramPercent.reason}
            </p>
          )}
        </div>

        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-display-gaming text-lg font-bold text-white">Disk & Network Throughput</h3>
              <p className="text-[11px] text-slate-400">
                Net Down {formatRate(metrics?.network.rxBps)} · Up {formatRate(metrics?.network.txBps)}
              </p>
            </div>
            <div className="text-right font-mono text-xs">
              <div className="text-emerald-400">R: {formatRate(metrics?.storage.readBps)}</div>
              <div className="text-amber-300">W: {formatRate(metrics?.storage.writeBps)}</div>
            </div>
          </div>
          <div className="h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={slice} margin={{ top: 5, right: 6, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={30} />
                <YAxis tick={{ fill: '#64748b', fontSize: 10 }} unit=" MB/s" />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="diskReadMBs" name="Disk Read MB/s" stroke="#10b981" fill="#10b98122" strokeWidth={2} isAnimationActive={false} />
                <Area type="monotone" dataKey="diskWriteMBs" name="Disk Write MB/s" stroke="#f59e0b" fill="#f59e0b22" strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Temperature & FPS/Frame-Time Honest Panels */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display-gaming text-lg font-bold text-white">CPU & GPU Temperatures</h3>
            <div className="text-xs font-mono flex gap-3">
              <span className="text-amber-300">CPU: {formatTemp(metrics?.cpu.temperature.value, settings.tempUnit)}</span>
              <span className="text-rose-300">GPU: {formatTemp(metrics?.gpu?.temperature.value, settings.tempUnit)}</span>
            </div>
          </div>
          {hasCpuTemp || hasGpuTemp ? (
            <div className="h-[190px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={slice} margin={{ top: 5, right: 6, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                  <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={30} />
                  <YAxis domain={[20, 105]} tick={{ fill: '#64748b', fontSize: 10 }} unit="°C" />
                  <Tooltip contentStyle={tooltipStyle} />
                  {hasCpuTemp && <Line type="monotone" dataKey="cpuTemp" name="CPU °C" stroke="#fbbf24" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />}
                  {hasGpuTemp && <Line type="monotone" dataKey="gpuTemp" name="GPU °C" stroke="#fb7185" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="rounded-xl bg-obsidian-900/60 border border-obsidian-700/60 p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-amber-300 text-sm font-semibold">
                <Info className="w-4 h-4 shrink-0" />
                Temperature Telemetry Unavailable
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                <strong className="text-slate-200">CPU:</strong> {metrics?.cpu.temperature.reason}
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                <strong className="text-slate-200">GPU:</strong> {metrics?.gpu?.temperature.reason}
              </p>
            </div>
          )}
        </div>

        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-accent-soft" />
              FPS & Frame-Time Telemetry
            </h3>
            <span className="ga-badge bg-obsidian-750 text-slate-300 border border-obsidian-600/70">
              {hasFps ? 'Live Capture' : 'Unavailable'}
            </span>
          </div>
          {hasFps ? (
            <div className="h-[190px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={slice} margin={{ top: 5, right: 6, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                  <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={30} />
                  <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="fps" name="FPS" stroke="#4ade80" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                  <Line type="monotone" dataKey="frameTime" name="Frame Time (ms)" stroke="#38bdf8" strokeWidth={1.8} dot={false} isAnimationActive={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="rounded-xl bg-obsidian-900/60 border border-obsidian-700/60 p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-amber-300 text-sm font-semibold">
                <Info className="w-4 h-4 shrink-0" />
                Global FPS & Frame-Time Unavailable
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{metrics?.gaming.fps.reason}</p>
              <p className="text-[11px] text-slate-500">
                GameAssist deliberately never estimates or invents fake FPS numbers.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
