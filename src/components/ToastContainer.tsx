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
            ? 'border-[#39B98A]/45 bg-[#141E29]/95 text-[#39B98A]'
            : t.type === 'error'
            ? 'border-[#E16B6B]/50 bg-[#141E29]/95 text-[#E16B6B]'
            : t.type === 'warning'
            ? 'border-[#E5A84B]/50 bg-[#141E29]/95 text-[#E5A84B]'
            : 'border-[#AEBBC8]/45 bg-[#141E29]/95 text-[#AEBBC8]';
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
