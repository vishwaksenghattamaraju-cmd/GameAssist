import React from 'react';
import { Info } from 'lucide-react';

interface GaugeCardProps {
  title: string;
  subtitle: string;
  percent: number | null;
  valueText: string;
  color: string;
  footerLeft?: string;
  footerRight?: string;
  unavailableReason?: string | null;
  source?: string | null;
}

export const GaugeCard: React.FC<GaugeCardProps> = ({
  title,
  subtitle,
  percent,
  valueText,
  color,
  footerLeft,
  footerRight,
  unavailableReason,
  source,
}) => {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 0.75; // 270 deg radial gauge
  const arcLength = circumference * arcFraction;
  const clamped = percent != null ? Math.max(0, Math.min(100, percent)) : 0;
  const dashOffset = arcLength * (1 - clamped / 100);

  return (
    <div className="ga-card-hover flex flex-col justify-between relative overflow-hidden">
      <div
        className="absolute -top-12 -right-12 w-32 h-32 rounded-full blur-3xl opacity-15 pointer-events-none"
        style={{ backgroundColor: color }}
      />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</p>
          <p className="text-xs text-slate-500 truncate mt-0.5" title={subtitle}>
            {subtitle}
          </p>
        </div>
        {source && (
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-obsidian-750/90 text-slate-400 border border-obsidian-600/60 shrink-0">
            {source}
          </span>
        )}
      </div>

      <div className="my-3 flex items-center justify-center">
        <div className="relative w-[136px] h-[116px]">
          <svg viewBox="0 0 140 140" className="w-full h-full overflow-visible">
            <g transform="rotate(135 70 70)">
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke="rgba(148,163,184,0.14)"
                strokeWidth="11"
                strokeLinecap="round"
                strokeDasharray={`${arcLength} ${circumference}`}
              />
              {percent != null && (
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={color}
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeDasharray={`${arcLength} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  style={{
                    transition: 'stroke-dashoffset 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
                    filter: `drop-shadow(0 0 8px ${color}66)`,
                  }}
                />
              )}
            </g>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pt-2">
            <span className="font-display-gaming text-3xl font-bold text-white leading-none">
              {valueText}
            </span>
            <span className="text-[10px] uppercase tracking-widest text-slate-400 mt-1">
              {percent != null ? 'Utilization' : 'Unavailable'}
            </span>
          </div>
        </div>
      </div>

      {unavailableReason ? (
        <div className="flex items-start gap-1.5 text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="line-clamp-2">{unavailableReason}</span>
        </div>
      ) : (
        <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-obsidian-700/60">
          <span className="font-mono truncate">{footerLeft || '—'}</span>
          <span className="font-mono text-slate-200 shrink-0 ml-2">{footerRight || ''}</span>
        </div>
      )}
    </div>
  );
};
