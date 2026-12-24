import React from 'react';
import { HelpCircle } from 'lucide-react';

interface MetricBadgeProps {
  label: string;
  value: string | null;
  available: boolean;
  reason?: string | null;
  source?: string | null;
  sublabel?: string;
}

export const MetricBadge: React.FC<MetricBadgeProps> = ({
  label,
  value,
  available,
  reason,
  source,
  sublabel,
}) => {
  return (
    <div className="rounded-xl bg-obsidian-900/70 border border-obsidian-700/70 p-3.5 flex flex-col justify-between gap-1.5 group relative">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</span>
        {available && source ? (
          <span className="text-[10px] font-mono text-emerald-400/90">{source}</span>
        ) : !available && reason ? (
          <span title={reason} className="text-amber-400/80 cursor-help">
            <HelpCircle className="w-3.5 h-3.5" />
          </span>
        ) : null}
      </div>
      <div className="font-display-gaming text-2xl font-bold leading-tight">
        {available && value != null ? (
          <span className="text-white">{value}</span>
        ) : (
          <span className="text-slate-500 text-lg font-medium">Unavailable</span>
        )}
      </div>
      {available && sublabel ? (
        <p className="text-[11px] text-slate-400 truncate">{sublabel}</p>
      ) : !available && reason ? (
        <p className="text-[11px] text-slate-500 leading-snug line-clamp-2" title={reason}>
          {reason}
        </p>
      ) : null}
    </div>
  );
};
