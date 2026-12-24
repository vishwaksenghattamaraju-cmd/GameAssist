import React from 'react';
import { RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { InstallPwaButton } from './InstallPwaButton';
import type { PageId } from '../types';

const PAGE_TITLES: Record<PageId, { title: string; subtitle: string }> = {
  dashboard: { title: 'Command Dashboard', subtitle: 'Real-time overview of your gaming PC hardware and performance' },
  monitor: { title: 'Performance Monitor', subtitle: 'Live telemetry streams, history charts, and sensor availability' },
  hardware: { title: 'Hardware Details', subtitle: 'Detected CPU, multi-GPU, memory modules, storage, and OS specs' },
  compatibility: { title: 'Game Compatibility', subtitle: 'Compare your PC against minimum & recommended requirements' },
  library: { title: 'Game Library', subtitle: 'Manage installed games, launch profiles, and saved settings' },
  processes: { title: 'Process Monitor', subtitle: 'Inspect running tasks and safely close non-system apps' },
  analyzer: { title: 'Performance Analyzer', subtitle: 'Bottleneck estimates and safe optimization recommendations' },
  assistant: { title: 'Smart Gaming Assistant', subtitle: 'Ask questions backed by your live system specifications' },
  settings: { title: 'Settings', subtitle: 'Customize telemetry refresh rate, themes, units, and storage' },
};

export const TopBar: React.FC = () => {
  const { page, metrics, hardware, backendStatus, refreshHardware, loadingHardware, isDesktop } = useApp();
  const meta = PAGE_TITLES[page];

  const cpuVal = metrics?.cpu.utilization.value;
  const gpuVal = metrics?.gpu?.utilization.value;
  const ramPct = metrics?.memory.percent;

  return (
    <header className="h-[68px] shrink-0 px-6 border-b border-white/10 bg-obsidian-950/55 backdrop-blur-xl flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h2 className="font-display-gaming text-2xl font-bold text-white leading-tight truncate">
          {meta.title}
        </h2>
        <p className="text-xs text-slate-400 truncate">{meta.subtitle}</p>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {/* Live quick telemetry pills */}
        {backendStatus === 'online' && metrics && (
          <div className="hidden lg:flex items-center gap-2">
            <div className="px-3 py-1.5 rounded-xl bg-obsidian-800/90 border border-obsidian-700/80 text-xs font-mono flex items-center gap-2">
              <span className="text-slate-400">CPU</span>
              <span className={cpuVal != null && cpuVal >= 85 ? 'text-rose-400 font-semibold' : 'text-accent-soft font-semibold'}>
                {cpuVal != null ? `${cpuVal.toFixed(0)}%` : 'N/A'}
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-obsidian-800/90 border border-obsidian-700/80 text-xs font-mono flex items-center gap-2">
              <span className="text-slate-400">GPU</span>
              <span className={gpuVal != null && gpuVal >= 90 ? 'text-amber-300 font-semibold' : 'text-sky-300 font-semibold'}>
                {gpuVal != null ? `${gpuVal.toFixed(0)}%` : 'N/A'}
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-obsidian-800/90 border border-obsidian-700/80 text-xs font-mono flex items-center gap-2">
              <span className="text-slate-400">RAM</span>
              <span className={ramPct != null && ramPct >= 85 ? 'text-rose-400 font-semibold' : 'text-purple-300 font-semibold'}>
                {ramPct != null ? `${ramPct.toFixed(0)}%` : 'N/A'}
              </span>
            </div>
          </div>
        )}

        {/* Status badge */}
        {backendStatus === 'online' ? (
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-medium text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isDesktop ? hardware?.hostname || 'Connected' : 'Web Mode'}</span>
          </div>
        ) : backendStatus === 'error' ? (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-[11px] font-medium text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Offline</span>
          </div>
        ) : null}

        <InstallPwaButton variant="topbar" />

        <button
          onClick={() => refreshHardware()}
          disabled={loadingHardware}
          title="Re-scan system hardware"
          className="p-2 rounded-xl bg-obsidian-800 border border-obsidian-700 text-slate-300 hover:text-accent-soft hover:border-accent/40 transition disabled:opacity-40"
        >
          <RefreshCw className={`w-4 h-4 ${loadingHardware ? 'animate-spin text-accent-soft' : ''}`} />
        </button>
      </div>
    </header>
  );
};
