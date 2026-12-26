import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Info,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getApi } from '../lib/api';
import type { PerformanceAnalysis } from '../types';

export const PerformanceAnalyzer: React.FC = () => {
  const { backendStatus, setPage, isDesktop, webSpec } = useApp();
  const [analysis, setAnalysis] = useState<PerformanceAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'findings' | 'optimizations'>('findings');

  const runAnalysis = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getApi().analyzePerformance(isDesktop ? undefined : webSpec);
      setAnalysis(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [isDesktop, webSpec]);

  useEffect(() => {
    if (backendStatus === 'online') runAnalysis();
  }, [backendStatus, runAnalysis]);

  if (loading && !analysis) {
    return <div className="ga-card text-sm text-slate-400">Analyzing live system telemetry, processes, and hardware headroom...</div>;
  }

  if (error) {
    return <div className="ga-card border-[#E16B6B]/40 text-sm text-[#F2A3A3]">Analysis failed: {error}</div>;
  }

  if (!analysis) return null;

  const scoreColor =
    analysis.score >= 82 ? '#39B98A' : analysis.score >= 62 ? '#E5A84B' : '#E16B6B';

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Health Score Hero */}
      <div className="ga-card flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div
            className="w-24 h-24 rounded-2xl flex flex-col items-center justify-center border-2 shrink-0"
            style={{
              borderColor: `${scoreColor}88`,
              backgroundColor: `${scoreColor}14`,
              boxShadow: `0 0 28px ${scoreColor}28`,
            }}
          >
            <span className="font-display-gaming text-4xl font-bold text-white leading-none">
              {analysis.score != null ? analysis.score : '—'}
            </span>
            <span className="text-[10px] uppercase tracking-widest text-slate-300 mt-1">
              {analysis.score != null ? '/ 100' : 'Web'}
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-accent" />
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Gaming Readiness Assessment
              </span>
            </div>
            <h3 className="font-display-gaming text-2xl font-bold text-white">{analysis.healthLabel}</h3>
            <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">{analysis.bottleneckNote}</p>
          </div>
        </div>

        <button onClick={runAnalysis} disabled={loading} className="ga-btn-primary shrink-0">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Re-Analyze Now
        </button>
      </div>

      {/* Tabs: Findings vs Safe Optimizations */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex rounded-xl bg-obsidian-900 border border-[#34404D] p-1">
          <button
            onClick={() => setTab('findings')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
              tab === 'findings' ? 'bg-accent/20 text-accent' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Bottleneck & System Findings ({analysis.findings.length})
          </button>
          <button
            onClick={() => setTab('optimizations')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
              tab === 'optimizations' ? 'bg-accent/20 text-accent' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            Safe Optimizations ({analysis.recommendations.length})
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#39B98A]/90">
          <ShieldCheck className="w-4 h-4" />
          <span>Read-only safe advice · No overclocking or registry tweaks</span>
        </div>
      </div>

      {tab === 'findings' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {analysis.findings.length === 0 ? (
            <div className="ga-card lg:col-span-2 flex items-center gap-3 text-[#39B98A]">
              <CheckCircle2 className="w-5 h-5" />
              <span className="text-sm">No significant performance limitations detected right now!</span>
            </div>
          ) : (
            analysis.findings.map((f) => {
              const style =
                f.severity === 'critical'
                  ? 'border-[#E16B6B]/40 bg-[#E16B6B]/5'
                  : f.severity === 'warning'
                  ? 'border-[#E5A84B]/40 bg-[#E5A84B]/5'
                  : 'border-[#34404D]/70 bg-obsidian-850/90';
              const badge =
                f.severity === 'critical'
                  ? 'bg-[#E16B6B]/20 text-[#F2A3A3] border-[#E16B6B]/35'
                  : f.severity === 'warning'
                  ? 'bg-[#E5A84B]/20 text-[#E5A84B] border-[#E5A84B]/35'
                  : 'bg-[#AEBBC8]/15 text-[#D2DCE6] border-[#AEBBC8]/30';
              const Icon = f.severity === 'info' ? Info : AlertTriangle;
              return (
                <div key={f.id} className={`ga-card space-y-2.5 ${style}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon className="w-4 h-4 shrink-0 text-slate-200" />
                      <h4 className="font-semibold text-sm text-white">{f.title}</h4>
                    </div>
                    <span className={`ga-badge border shrink-0 ${badge}`}>{f.category}</span>
                  </div>
                  <p className="text-xs font-mono text-accent">{f.metric}</p>
                  <p className="text-xs text-slate-300 leading-relaxed">{f.detail}</p>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {analysis.recommendations.map((r) => {
            const pBadge =
              r.priority === 'high'
                ? 'bg-[#E16B6B]/15 text-[#F2A3A3] border-[#E16B6B]/35'
                : r.priority === 'medium'
                ? 'bg-[#E5A84B]/15 text-[#E5A84B] border-[#E5A84B]/35'
                : 'bg-[#39B98A]/15 text-[#39B98A] border-[#39B98A]/30';
            return (
              <div key={r.id} className="ga-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`ga-badge border ${pBadge}`}>{r.priority} priority</span>
                    <span className="text-[11px] font-mono text-slate-400">{r.category}</span>
                  </div>
                  <h4 className="text-sm font-semibold text-white">{r.title}</h4>
                  <p className="text-xs text-slate-300 leading-relaxed">{r.detail}</p>
                  <p className="text-[11px] text-accent">Expected benefit: {r.impact}</p>
                </div>
                {r.category === 'Background Load' && (
                  <button onClick={() => setPage('processes')} className="ga-btn-secondary text-xs shrink-0">
                    Open Process Monitor
                  </button>
                )}
              </div>
            );
          })}
          <div className="text-[11px] text-slate-500 px-1 pt-1">{analysis.safetyNote}</div>
        </div>
      )}
    </div>
  );
};
