import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  RefreshCw,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getApi } from '../lib/api';
import type { ProcessItem } from '../types';

export const ProcessMonitor: React.FC = () => {
  const { backendStatus, monitoring, pushToast, isDesktop } = useApp();
  const [processes, setProcesses] = useState<ProcessItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [sortBy, setSortBy] = useState<'cpu' | 'memory' | 'name'>('cpu');
  const [search, setSearch] = useState('');
  const [hideSystem, setHideSystem] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmTarget, setConfirmTarget] = useState<ProcessItem | null>(null);
  const [acknowledgedCritical, setAcknowledgedCritical] = useState(false);
  const [busyKill, setBusyKill] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await getApi().getProcesses({ limit: 150, sortBy });
      setProcesses(res.processes);
      setTotalCount(res.totalCount);
      setLoading(false);
    } catch {
      setLoading(false);
    }
  }, [sortBy]);

  useEffect(() => {
    if (!isDesktop || backendStatus !== 'online') return;
    load();
    if (!monitoring) return;
    const id = setInterval(load, 2500);
    return () => clearInterval(id);
  }, [isDesktop, backendStatus, monitoring, load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return processes.filter((p) => {
      if (hideSystem && p.type === 'System') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q) ||
        String(p.pid).includes(q)
      );
    });
  }, [processes, search, hideSystem]);

  if (!isDesktop) {
    return (
      <div className="ga-card max-w-2xl space-y-3 animate-fade-in-up">
        <div className="flex items-center gap-2 text-sky-300 font-display-gaming text-xl font-bold">
          <ShieldAlert className="w-5 h-5" />
          Process Monitor Requires Windows Desktop App
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          For security, web browsers cannot list or terminate operating system processes on your computer.
          Use the <strong className="text-slate-200">GameAssist Windows Desktop app (.exe)</strong> to inspect active background processes safely.
        </p>
      </div>
    );
  }

  async function handleConfirmTerminate(force = false) {
    if (!confirmTarget) return;
    if (confirmTarget.isCritical && !acknowledgedCritical) return;
    setBusyKill(true);
    try {
      const res = await getApi().terminateProcess({
        pid: confirmTarget.pid,
        force,
        confirmed: true,
      });
      if (res.ok) {
        pushToast('success', res.message || `Closed ${confirmTarget.name}.`);
        setConfirmTarget(null);
        setAcknowledgedCritical(false);
        await load();
      } else {
        pushToast('error', res.error || 'Could not terminate process.');
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKill(false);
    }
  }

  return (
    <div className="space-y-4 animate-fade-in-up">
      {/* Safety banner */}
      <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-obsidian-850 border border-obsidian-700/70 text-xs text-slate-300">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
        <span>
          GameAssist <strong className="text-white">never terminates processes automatically</strong>. Closing a process always requires your explicit confirmation, and critical Windows services are clearly flagged.
        </span>
      </div>

      {/* Toolbar */}
      <div className="ga-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search process name, type, or PID..."
            className="ga-input pl-10"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none px-2">
            <input
              type="checkbox"
              checked={hideSystem}
              onChange={(e) => setHideSystem(e.target.checked)}
              className="rounded border-obsidian-600 bg-obsidian-900 accent-emerald-500"
            />
            Hide System
          </label>

          <div className="flex items-center gap-1 rounded-xl bg-obsidian-900 border border-obsidian-700 p-0.5 text-xs">
            <ArrowDownWideNarrow className="w-3.5 h-3.5 text-slate-500 ml-2 mr-1" />
            {(['cpu', 'memory', 'name'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setSortBy(k)}
                className={`px-2.5 py-1 rounded-lg capitalize font-medium transition ${
                  sortBy === k ? 'bg-accent/20 text-accent-soft' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {k === 'memory' ? 'RAM' : k}
              </button>
            ))}
          </div>

          <button onClick={load} className="ga-btn-secondary py-1.5 px-3 text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="ga-card p-0 overflow-hidden">
        <div className="px-5 py-3 border-b border-obsidian-700/60 flex items-center justify-between text-xs text-slate-400">
          <span>
            Showing <strong className="text-slate-200">{filtered.length}</strong> of {totalCount} active processes
          </span>
          <span className="font-mono text-[11px]">Sorted by {sortBy.toUpperCase()}</span>
        </div>

        <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-obsidian-900/95 backdrop-blur border-b border-obsidian-700/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2.5 px-5 font-semibold">Process</th>
                <th className="py-2.5 px-3 font-semibold">PID</th>
                <th className="py-2.5 px-3 font-semibold">Type</th>
                <th className="py-2.5 px-3 font-semibold text-right">CPU %</th>
                <th className="py-2.5 px-3 font-semibold text-right">RAM</th>
                <th className="py-2.5 px-5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-obsidian-700/40">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Reading live Windows processes...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No matching processes found.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const typeColor =
                    p.type === 'System'
                      ? 'bg-slate-700/50 text-slate-300 border-slate-600/60'
                      : p.type === 'Game'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : p.type === 'Browser'
                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                      : p.type === 'Game Launcher'
                      ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                      : 'bg-obsidian-750 text-slate-300 border-obsidian-600/60';
                  return (
                    <tr key={p.pid} className="hover:bg-obsidian-800/60 transition">
                      <td className="py-2.5 px-5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-slate-100 truncate max-w-[260px]" title={p.exe || p.name}>
                            {p.name}
                          </span>
                          {p.isCritical && (
                            <span
                              title={p.criticalReason || 'Critical system process'}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0"
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              Core
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-400">{p.pid}</td>
                      <td className="py-2.5 px-3">
                        <span className={`ga-badge border normal-case tracking-normal text-[10px] ${typeColor}`}>
                          {p.type}
                        </span>
                      </td>
                      <td className={`py-2.5 px-3 font-mono text-right font-semibold ${p.cpuPercent >= 15 ? 'text-rose-400' : p.cpuPercent >= 5 ? 'text-amber-300' : 'text-slate-300'}`}>
                        {p.cpuPercent.toFixed(1)}%
                      </td>
                      <td className={`py-2.5 px-3 font-mono text-right ${p.memoryMB >= 500 ? 'text-purple-300 font-semibold' : 'text-slate-300'}`}>
                        {p.memoryMB >= 1024 ? `${(p.memoryMB / 1024).toFixed(2)} GB` : `${p.memoryMB.toFixed(0)} MB`}
                      </td>
                      <td className="py-2.5 px-5 text-right">
                        <button
                          onClick={() => {
                            setAcknowledgedCritical(false);
                            setConfirmTarget(p);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-rose-500/10 text-rose-300 border border-rose-500/25 hover:bg-rose-500/25 transition"
                        >
                          <XCircle className="w-3 h-3" />
                          End Task
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Explicit Confirmation Modal */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ga-card max-w-md w-full space-y-4 animate-fade-in-up">
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${confirmTarget.isCritical ? 'bg-amber-500/20 border border-amber-500/40' : 'bg-rose-500/15 border border-rose-500/35'}`}>
                <AlertTriangle className={`w-5 h-5 ${confirmTarget.isCritical ? 'text-amber-300' : 'text-rose-400'}`} />
              </div>
              <div>
                <h3 className="font-display-gaming text-xl font-bold text-white">
                  Close {confirmTarget.name}?
                </h3>
                <p className="text-xs text-slate-400 font-mono">
                  PID {confirmTarget.pid} · {confirmTarget.type} · {confirmTarget.memoryMB.toFixed(0)} MB RAM
                </p>
              </div>
            </div>

            {confirmTarget.isCritical ? (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 text-xs text-amber-200 space-y-2.5">
                <p className="font-semibold">Warning: Critical System Process</p>
                <p className="leading-relaxed">{confirmTarget.criticalReason}</p>
                <label className="flex items-start gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={acknowledgedCritical}
                    onChange={(e) => setAcknowledgedCritical(e.target.checked)}
                    className="mt-0.5 accent-amber-500"
                  />
                  <span>I understand this may crash Windows or GameAssist and still want to proceed.</span>
                </label>
              </div>
            ) : (
              <p className="text-xs text-slate-300 leading-relaxed">
                Any unsaved work inside <strong>{confirmTarget.name}</strong> may be lost when closing it.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setConfirmTarget(null)} className="ga-btn-secondary">
                Cancel
              </button>
              <button
                onClick={() => handleConfirmTerminate(false)}
                disabled={busyKill || (confirmTarget.isCritical && !acknowledgedCritical)}
                className="ga-btn-danger"
              >
                {busyKill ? 'Closing...' : 'Confirm End Task'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
