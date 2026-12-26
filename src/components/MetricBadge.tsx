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
    <div className="rounded-xl bg-[#0D141D]/80 border border-[#34404D]/80 p-3.5 flex flex-col justify-between gap-1.5 group relative">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9BA8B5]">{label}</span>
        {available && source ? (
          <span className="text-[10px] font-mono text-[#39B98A]">{source}</span>
        ) : !available && reason ? (
          <span title={reason} className="text-[#E5A84B] cursor-help">
            <HelpCircle className="w-3.5 h-3.5" />
          </span>
        ) : null}
      </div>
      <div className="font-display-gaming text-2xl font-bold leading-tight">
        {available && value != null ? (
          <span className="text-[#F2F4F7]">{value}</span>
        ) : (
          <span className="text-[#7B8A99] text-lg font-medium">Unavailable</span>
        )}
      </div>
      {available && sublabel ? (
        <p className="text-[11px] text-[#9BA8B5] truncate">{sublabel}</p>
      ) : !available && reason ? (
        <p className="text-[11px] text-[#7B8A99] leading-snug line-clamp-2" title={reason}>
          {reason}
        </p>
      ) : null}
    </div>
  );
};
