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
    <header className="h-[68px] shrink-0 px-6 border-b border-[#34404D]/80 bg-[#0D141D]/80 backdrop-blur-xl flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h2 className="font-display-gaming text-2xl font-bold text-[#F2F4F7] leading-tight truncate">
          {meta.title}
        </h2>
        <p className="text-xs text-[#9BA8B5] truncate">{meta.subtitle}</p>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {/* Live quick telemetry pills */}
        {backendStatus === 'online' && metrics && (
          <div className="hidden lg:flex items-center gap-2">
            <div className="px-3 py-1.5 rounded-xl bg-[#141E29] border border-[#34404D] text-xs font-mono flex items-center gap-2">
              <span className="text-[#9BA8B5]">CPU</span>
              <span className={cpuVal != null && cpuVal >= 85 ? 'text-[#E16B6B] font-semibold' : 'text-accent font-semibold'}>
                {cpuVal != null ? `${cpuVal.toFixed(0)}%` : 'N/A'}
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-[#141E29] border border-[#34404D] text-xs font-mono flex items-center gap-2">
              <span className="text-[#9BA8B5]">GPU</span>
              <span className={gpuVal != null && gpuVal >= 90 ? 'text-[#E5A84B] font-semibold' : 'text-[#AEBBC8] font-semibold'}>
                {gpuVal != null ? `${gpuVal.toFixed(0)}%` : 'N/A'}
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-[#141E29] border border-[#34404D] text-xs font-mono flex items-center gap-2">
              <span className="text-[#9BA8B5]">RAM</span>
              <span className={ramPct != null && ramPct >= 85 ? 'text-[#E16B6B] font-semibold' : 'text-[#D2DCE6] font-semibold'}>
                {ramPct != null ? `${ramPct.toFixed(0)}%` : 'N/A'}
              </span>
            </div>
          </div>
        )}

        {/* Status badge */}
        {backendStatus === 'online' ? (
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#39B98A]/10 border border-[#39B98A]/35 text-[11px] font-medium text-[#39B98A]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isDesktop ? hardware?.hostname || 'Connected' : 'Web Mode'}</span>
          </div>
        ) : backendStatus === 'error' ? (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#E16B6B]/15 border border-[#E16B6B]/40 text-[11px] font-medium text-[#E16B6B]">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Offline</span>
          </div>
        ) : null}

        <InstallPwaButton variant="topbar" />

        <button
          onClick={() => refreshHardware()}
          disabled={loadingHardware}
          title="Re-scan system hardware"
          className="p-2 rounded-xl bg-[#1B2734] border border-[#34404D] text-[#AEBBC8] hover:text-accent hover:border-accent/50 transition disabled:opacity-40"
        >
          <RefreshCw className={`w-4 h-4 ${loadingHardware ? 'animate-spin text-accent' : ''}`} />
        </button>
      </div>
    </header>
  );
};
