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
        className="absolute -top-12 -right-12 w-28 h-28 rounded-full blur-3xl opacity-[0.07] pointer-events-none"
        style={{ backgroundColor: color }}
      />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#9BA8B5]">{title}</p>
          <p className="text-xs text-[#7B8A99] truncate mt-0.5" title={subtitle}>
            {subtitle}
          </p>
        </div>
        {source && (
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#1B2734] text-[#AEBBC8] border border-[#34404D] shrink-0">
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
                stroke="rgba(174,187,200,0.16)"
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
                    filter: `drop-shadow(0 0 4px ${color}40)`,
                  }}
                />
              )}
            </g>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pt-2">
            <span className="font-display-gaming text-[26px] font-bold text-[#F2F4F7] leading-none">
              {valueText}
            </span>
            <span className="text-[10px] uppercase tracking-widest text-[#9BA8B5] mt-1">
              {percent != null ? 'Utilization' : 'Unavailable'}
            </span>
          </div>
        </div>
      </div>

      {unavailableReason ? (
        <div className="flex items-start gap-1.5 text-[11px] text-[#E5A84B] bg-[#E5A84B]/10 border border-[#E5A84B]/30 rounded-lg px-2.5 py-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="line-clamp-2">{unavailableReason}</span>
        </div>
      ) : (
        <div className="flex items-center justify-between text-xs text-[#9BA8B5] pt-2 border-t border-[#34404D]/70">
          <span className="font-mono truncate">{footerLeft || '—'}</span>
          <span className="font-mono text-[#F2F4F7] shrink-0 ml-2">{footerRight || ''}</span>
        </div>
      )}
    </div>
  );
};
