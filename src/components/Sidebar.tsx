import React from 'react';
import {
  Activity,
  Bot,
  Cpu,
  Gamepad2,
  Gauge,
  LayoutDashboard,
  Library,
  ListChecks,
  Pause,
  Play,
  Settings,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useApp } from '../context/AppContext';
import type { PageId } from '../types';

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'monitor', label: 'Performance Monitor', icon: Activity },
  { id: 'hardware', label: 'Hardware Details', icon: Cpu },
  { id: 'compatibility', label: 'Game Compatibility', icon: Gamepad2 },
  { id: 'library', label: 'Game Library', icon: Library },
  { id: 'processes', label: 'Process Monitor', icon: ListChecks },
  { id: 'analyzer', label: 'Performance Analyzer', icon: Gauge },
  { id: 'assistant', label: 'Gaming Assistant', icon: Bot },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC = () => {
  const { page, setPage, monitoring, setMonitoring, backendStatus, library, isDesktop } = useApp();

  const statusColor =
    backendStatus === 'online'
      ? !isDesktop
        ? 'bg-[#39B98A]'
        : monitoring
        ? 'bg-[#39B98A]'
        : 'bg-[#E5A84B]'
      : backendStatus === 'connecting'
      ? 'bg-[#AEBBC8] animate-pulse'
      : 'bg-[#E16B6B]';

  const statusLabel =
    backendStatus === 'online'
      ? !isDesktop
        ? 'Web API Online'
        : monitoring
        ? 'Live Monitoring'
        : 'Paused'
      : backendStatus === 'connecting'
      ? 'Initializing...'
      : !isDesktop
      ? 'API Offline'
      : 'Backend Error';

  return (
    <aside className="w-[252px] shrink-0 bg-[#0D141D]/90 backdrop-blur-xl border-r border-[#34404D]/85 flex flex-col select-none">
      {/* Brand header */}
      <div className="px-5 pt-5 pb-4 border-b border-[#34404D]/70">
        <div className="flex items-center gap-3">
          <BrandLogo size={38} className="shrink-0 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]" />
          <div>
            <h1 className="font-display-gaming text-xl font-bold tracking-wider text-[#F2F4F7] leading-none">
              GAME<span className="text-accent">ASSIST</span>
            </h1>
            <p className="text-[11px] text-[#9BA8B5] mt-1">Smart Gaming Assistant</p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setPage(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 group relative ${
                active
                  ? 'bg-accent/15 text-[#F2F4F7] border border-accent/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  : 'text-[#9BA8B5] hover:text-[#F2F4F7] hover:bg-[#1B2734]/75 border border-transparent'
              }`}
            >
              {active && (
                <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent" />
              )}
              <Icon
                className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                  active ? 'text-accent' : 'text-[#AEBBC8]/75 group-hover:text-[#AEBBC8]'
                }`}
              />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {item.id === 'library' && library.length > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-[#1B2734] text-[#AEBBC8] border border-[#34404D]">
                  {library.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Monitoring status & toggle */}
      <div className="p-3.5 border-t border-[#34404D]/70 bg-[#080D13]/55 space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2 text-xs font-medium text-[#F2F4F7]">
            <span className={`w-2 h-2 rounded-full ${statusColor}`} />
            <span>{statusLabel}</span>
          </div>
          <span className="text-[10px] font-mono text-[#7B8A99]">v1.0</span>
        </div>
        {isDesktop ? (
          <button
            onClick={() => setMonitoring(!monitoring)}
            disabled={backendStatus !== 'online'}
            className={`w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold border transition-all disabled:opacity-40 ${
              monitoring
                ? 'bg-[#1B2734] text-[#F2F4F7] border-[#34404D] hover:border-[#E5A84B]/60 hover:text-[#E5A84B]'
                : 'bg-accent/15 text-accent border-accent/45 hover:bg-accent/25'
            }`}
          >
            {monitoring ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                Pause Monitoring
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                Resume Monitoring
              </>
            )}
          </button>
        ) : (
          <div className="text-[11px] text-[#9BA8B5] text-center py-1 px-2 rounded-lg bg-[#141E29]/80 border border-[#34404D]/80">
            Live metrics require Desktop (.exe)
          </div>
        )}
      </div>
    </aside>
  );
};
