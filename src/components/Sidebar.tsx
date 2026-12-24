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
  Sparkles,
} from 'lucide-react';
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
        ? 'bg-sky-400 shadow-[0_0_8px_#38bdf8]'
        : monitoring
        ? 'bg-emerald-400 shadow-[0_0_8px_#4ade80]'
        : 'bg-amber-400'
      : backendStatus === 'connecting'
      ? 'bg-sky-400 animate-pulse'
      : 'bg-rose-500';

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
    <aside className="w-[252px] shrink-0 bg-obsidian-950/65 backdrop-blur-xl border-r border-white/10 flex flex-col select-none">
      {/* Brand header */}
      <div className="px-5 pt-5 pb-4 border-b border-obsidian-700/60">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent/25 to-accent-alt/20 border border-accent/40 flex items-center justify-center shadow-glow">
            <Sparkles className="w-5 h-5 text-accent-soft" />
          </div>
          <div>
            <h1 className="font-display-gaming text-xl font-bold tracking-wider text-white leading-none">
              GAME<span className="text-accent-soft">ASSIST</span>
            </h1>
            <p className="text-[11px] text-slate-400 mt-1">Smart Gaming Assistant</p>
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
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 group ${
                active
                  ? 'bg-accent/15 text-accent-soft border border-accent/35 shadow-[0_0_20px_rgb(var(--accent-rgb)/0.12)]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-obsidian-800/80 border border-transparent'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] shrink-0 transition-transform ${
                  active ? 'text-accent-soft' : 'text-slate-500 group-hover:text-slate-300'
                }`}
              />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {item.id === 'library' && library.length > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-obsidian-750 text-slate-300">
                  {library.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Monitoring status & toggle */}
      <div className="p-3.5 border-t border-obsidian-700/60 bg-obsidian-950/50 space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <span className={`w-2 h-2 rounded-full ${statusColor}`} />
            <span>{statusLabel}</span>
          </div>
          <span className="text-[10px] font-mono text-slate-500">v1.0</span>
        </div>
        {isDesktop ? (
          <button
            onClick={() => setMonitoring(!monitoring)}
            disabled={backendStatus !== 'online'}
            className={`w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold border transition-all disabled:opacity-40 ${
              monitoring
                ? 'bg-obsidian-800 text-slate-200 border-obsidian-600 hover:border-amber-500/50 hover:text-amber-300'
                : 'bg-accent/15 text-accent-soft border-accent/40 hover:bg-accent/25'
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
          <div className="text-[11px] text-slate-400 text-center py-1 px-2 rounded-lg bg-obsidian-900/70 border border-white/10">
            Live metrics require Desktop (.exe)
          </div>
        )}
      </div>
    </aside>
  );
};
