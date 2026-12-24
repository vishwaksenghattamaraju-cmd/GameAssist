import React from 'react';
import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
      {toasts.map((t) => {
        const style =
          t.type === 'success'
            ? 'border-emerald-500/40 bg-obsidian-850/95 text-emerald-200'
            : t.type === 'error'
            ? 'border-rose-500/45 bg-obsidian-850/95 text-rose-200'
            : t.type === 'warning'
            ? 'border-amber-500/45 bg-obsidian-850/95 text-amber-200'
            : 'border-sky-500/40 bg-obsidian-850/95 text-sky-200';
        const Icon =
          t.type === 'success'
            ? CheckCircle2
            : t.type === 'error'
            ? AlertCircle
            : t.type === 'warning'
            ? AlertTriangle
            : Info;
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-panel backdrop-blur-md animate-fade-in-up ${style}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed flex-1 text-slate-100">{t.text}</p>
            <button onClick={() => dismissToast(t.id)} className="text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
