import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Gamepad2,
  Info,
  Search,
  XCircle,
} from 'lucide-react';
import { WebHardwareForm } from '../components/WebHardwareForm';
import { useApp } from '../context/AppContext';
import { getApi } from '../lib/api';
import type { CompatibilityResult, GameDatabaseEntry } from '../types';

const VERDICT_STYLES: Record<
  CompatibilityResult['verdictCode'],
  { badge: string; icon: React.FC<{ className?: string }>; label: string }
> = {
  recommended: {
    badge: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35',
    icon: CheckCircle2,
    label: 'Recommended',
  },
  minimum: {
    badge: 'bg-sky-500/15 text-sky-300 border border-sky-500/35',
    icon: CheckCircle2,
    label: 'Minimum',
  },
  issues: {
    badge: 'bg-amber-500/15 text-amber-300 border border-amber-500/35',
    icon: AlertTriangle,
    label: 'Potential Issues',
  },
  insufficient: {
    badge: 'bg-rose-500/15 text-rose-300 border border-rose-500/35',
    icon: XCircle,
    label: 'Insufficient',
  },
};

export const GameCompatibility: React.FC = () => {
  const { hardware, backendStatus, isDesktop, webSpec, saveWebHardwareSpec, clearWebHardwareSpec } = useApp();
  const [results, setResults] = useState<CompatibilityResult[]>([]);
  const [browseGames, setBrowseGames] = useState<GameDatabaseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | CompatibilityResult['verdictCode']>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (backendStatus !== 'online') return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    if (!isDesktop && !webSpec) {
      getApi()
        .getGamesDatabase()
        .then((res) => {
          if (cancelled) return;
          setBrowseGames(res.games || []);
          setResults([]);
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    getApi()
      .checkCompatibility(isDesktop ? undefined : { hardware: webSpec || undefined })
      .then((res) => {
        if (cancelled) return;
        const list = res.results || [];
        setResults(list);
        if (list.length > 0 && !selectedId) {
          setSelectedId(list[0].game.id);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [backendStatus, hardware?.detectedAt, isDesktop, webSpec]);

  const counts = useMemo(() => {
    const c = { all: results.length, recommended: 0, minimum: 0, issues: 0, insufficient: 0 };
    for (const r of results) c[r.verdictCode]++;
    return c;
  }, [results]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return results.filter((r) => {
      if (filter !== 'all' && r.verdictCode !== filter) return false;
      if (!q) return true;
      return (
        r.game.title.toLowerCase().includes(q) ||
        r.game.genre.toLowerCase().includes(q) ||
        r.game.developer.toLowerCase().includes(q)
      );
    });
  }, [results, query, filter]);

  const selected = useMemo(
    () => results.find((r) => r.game.id === selectedId) || filtered[0] || null,
    [results, filtered, selectedId]
  );

  if (loading) {
    return <div className="ga-card text-sm text-slate-400">Analyzing {hardware?.cpu.name || 'your PC'} against game database...</div>;
  }

  if (error) {
    return <div className="ga-card border-rose-500/40 text-sm text-rose-300">Failed to load compatibility database: {error}</div>;
  }

  if (!isDesktop && !webSpec) {
    const q = query.trim().toLowerCase();
    const list = browseGames.filter(
      (g) => !q || g.title.toLowerCase().includes(q) || g.genre.toLowerCase().includes(q)
    );
    return (
      <div className="space-y-5 animate-fade-in-up">
        <WebHardwareForm onSave={saveWebHardwareSpec} compact />
        <div className="ga-card p-4 flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Browse 25 games in the database..."
              className="ga-input pl-10"
            />
          </div>
          <span className="text-xs text-slate-400">{list.length} games</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {list.map((g) => (
            <div key={g.id} className="ga-card p-4 space-y-2">
              <div className="flex items-center gap-3">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${g.accent || '#10b981'}22` }}
                >
                  <Gamepad2 className="w-4 h-4" style={{ color: g.accent || '#4ade80' }} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{g.title}</p>
                  <p className="text-[11px] text-slate-400">{g.genre} · {g.releaseYear}</p>
                </div>
              </div>
              <div className="text-[11px] text-slate-400 space-y-0.5">
                <p><strong className="text-slate-300">Min:</strong> {g.minimum.ramGB} GB RAM · {g.minimum.storageGB} GB disk</p>
                <p><strong className="text-slate-300">Rec:</strong> {g.recommended.ramGB} GB RAM · {g.recommended.vramMB / 1024} GB VRAM</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      {!isDesktop && webSpec && (
        <div className="ga-card py-3 px-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-300">
            Comparing <strong className="text-white">user-provided specs:</strong> {webSpec.cpu} · {webSpec.gpu} · {webSpec.ramGB} GB RAM · {webSpec.storageGB} GB free
          </span>
          <button onClick={clearWebHardwareSpec} className="text-accent-soft hover:underline">
            Edit Specs
          </button>
        </div>
      )}
      {/* Search & Filters */}
      <div className="ga-card p-4 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 25 popular PC games, genres, developers..."
            className="ga-input pl-10"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            ['all', `All (${counts.all})`],
            ['recommended', `Recommended (${counts.recommended})`],
            ['minimum', `Minimum (${counts.minimum})`],
            ['issues', `Issues (${counts.issues})`],
            ['insufficient', `Insufficient (${counts.insufficient})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                filter === key
                  ? 'bg-accent/15 text-accent-soft border-accent/40'
                  : 'bg-obsidian-900 text-slate-400 border-obsidian-700 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5 items-start">
        {/* Game List */}
        <div className="xl:col-span-2 space-y-2 max-h-[68vh] overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <div className="ga-card text-center text-sm text-slate-400 py-8">No games match your filter.</div>
          ) : (
            filtered.map((r) => {
              const st = VERDICT_STYLES[r.verdictCode];
              const Icon = st.icon;
              const isSelected = selected?.game.id === r.game.id;
              return (
                <button
                  key={r.game.id}
                  onClick={() => setSelectedId(r.game.id)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-obsidian-800 border-accent/50 shadow-glow'
                      : 'bg-obsidian-850/85 border-obsidian-700/70 hover:border-obsidian-600'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-white/10"
                      style={{ backgroundColor: `${r.game.accent || '#10b981'}22` }}
                    >
                      <Gamepad2 className="w-5 h-5" style={{ color: r.game.accent || '#4ade80' }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{r.game.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {r.game.genre} · {r.game.releaseYear}
                      </p>
                    </div>
                  </div>
                  <span className={`ga-badge shrink-0 ${st.badge}`}>
                    <Icon className="w-3 h-3" />
                    {st.label}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Game Detail Comparison */}
        {selected && (
          <div className="xl:col-span-3 ga-card space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-obsidian-700/60">
              <div>
                <h3 className="font-display-gaming text-2xl font-bold text-white">{selected.game.title}</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {selected.game.developer} · {selected.game.genre} · {selected.game.releaseYear}
                </p>
              </div>
              <span className={`ga-badge text-xs py-1 px-3 ${VERDICT_STYLES[selected.verdictCode].badge}`}>
                {selected.verdict}
              </span>
            </div>

            <div className="rounded-xl bg-obsidian-900/75 border border-obsidian-700/70 p-4 text-xs text-slate-200 leading-relaxed">
              {selected.summary}
            </div>

            {/* Component checks */}
            <div className="space-y-3">
              {selected.checks.map((c) => {
                const chipClass =
                  c.status === 'recommended'
                    ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35'
                    : c.status === 'minimum'
                    ? 'text-sky-300 bg-sky-500/15 border-sky-500/35'
                    : 'text-rose-300 bg-rose-500/15 border-rose-500/35';
                const label =
                  c.status === 'recommended'
                    ? 'Meets Rec'
                    : c.status === 'minimum'
                    ? 'Meets Min'
                    : 'Below Min';
                return (
                  <div key={c.component} className="rounded-xl bg-obsidian-900/60 border border-obsidian-700/60 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{c.component}</span>
                      <span className={`ga-badge border ${chipClass}`}>{label}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      <div className="rounded-lg bg-obsidian-950/70 p-2">
                        <span className="text-slate-500 block">Your PC</span>
                        <span className="text-slate-100 font-medium">{c.yours}</span>
                      </div>
                      <div className="rounded-lg bg-obsidian-950/70 p-2">
                        <span className="text-slate-500 block">Minimum</span>
                        <span className="text-slate-300">{c.minimum}</span>
                      </div>
                      <div className="rounded-lg bg-obsidian-950/70 p-2">
                        <span className="text-slate-500 block">Recommended</span>
                        <span className="text-slate-300">{c.recommended}</span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-400">{c.explanation}</p>
                  </div>
                );
              })}
            </div>

            {selected.game.notes && (
              <div className="flex items-start gap-2 text-xs text-sky-200 bg-sky-500/10 border border-sky-500/25 rounded-xl px-3.5 py-2.5">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-400" />
                <span>
                  <strong>Game Note:</strong> {selected.game.notes}
                </span>
              </div>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">{selected.disclaimer}</p>
          </div>
        )}
      </div>
    </div>
  );
};
