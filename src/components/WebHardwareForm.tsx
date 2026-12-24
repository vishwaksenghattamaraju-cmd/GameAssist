import React, { useState } from 'react';
import { Cpu, Monitor, Save, Trash2 } from 'lucide-react';
import {
  getBrowserDetectedHints,
  type UserHardwareSpec,
} from '../lib/api';

interface WebHardwareFormProps {
  initial?: UserHardwareSpec | null;
  onSave: (spec: UserHardwareSpec) => void;
  onClear?: () => void;
  compact?: boolean;
}

export const WebHardwareForm: React.FC<WebHardwareFormProps> = ({
  initial,
  onSave,
  onClear,
  compact = false,
}) => {
  const hints = getBrowserDetectedHints();
  const [cpu, setCpu] = useState(initial?.cpu || '');
  const [gpu, setGpu] = useState(initial?.gpu || hints.gpuRendererHint || '');
  const [vramMB, setVramMB] = useState<string>(initial?.vramMB ? String(initial.vramMB) : '');
  const [ramGB, setRamGB] = useState<string>(initial?.ramGB ? String(initial.ramGB) : hints.approxRamGB ? String(hints.approxRamGB) : '16');
  const [storageGB, setStorageGB] = useState<string>(initial?.storageGB != null ? String(initial.storageGB) : '150');
  const [storageType, setStorageType] = useState<UserHardwareSpec['storageType']>(initial?.storageType || 'SSD');
  const [os, setOs] = useState(initial?.os || 'Windows 11 64-bit');
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const ram = Number(ramGB);
    const stor = Number(storageGB);
    const vram = vramMB.trim() ? Number(vramMB) : null;
    if (cpu.trim().length < 2) return setError('Please enter your CPU model.');
    if (gpu.trim().length < 2) return setError('Please enter your GPU model.');
    if (!Number.isFinite(ram) || ram <= 0.5) return setError('Please enter a valid RAM capacity in GB.');
    if (!Number.isFinite(stor) || stor < 0) return setError('Please enter valid available storage in GB.');
    if (vram !== null && (!Number.isFinite(vram) || vram < 128)) return setError('VRAM must be at least 128 MB or left blank.');

    setError(null);
    onSave({
      cpu: cpu.trim(),
      gpu: gpu.trim(),
      vramMB: vram ? Math.round(vram) : null,
      ramGB: ram,
      storageGB: stor,
      storageType,
      os,
      cpuThreads: hints.logicalThreads,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="ga-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-accent-soft" />
            Your PC Specifications (User-Provided)
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Browsers cannot directly read full Windows hardware. Enter your specs once to unlock compatibility checks, safe recommendations, and assistant answers.
          </p>
        </div>
        <span className="ga-badge bg-sky-500/15 text-sky-300 border border-sky-500/30">Web Mode</span>
      </div>

      {/* Transparent browser-detected hints (only what browser genuinely exposes) */}
      {(hints.logicalThreads || hints.approxRamGB || hints.gpuRendererHint) && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 bg-obsidian-950/60 border border-white/10 rounded-xl px-3.5 py-2">
          <Monitor className="w-3.5 h-3.5 text-accent-soft shrink-0" />
          <span className="text-slate-400">Browser-reported hints (please verify):</span>
          {hints.gpuRendererHint && (
            <span className="font-mono text-slate-200">{hints.gpuRendererHint}</span>
          )}
          {hints.logicalThreads && (
            <span className="font-mono text-slate-200">· {hints.logicalThreads} logical threads</span>
          )}
          {hints.approxRamGB && (
            <span className="font-mono text-slate-200">· ~{hints.approxRamGB} GB RAM cap</span>
          )}
        </div>
      )}

      {error && (
        <div className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/40 rounded-xl px-3.5 py-2">
          {error}
        </div>
      )}

      <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2'} gap-3.5`}>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">CPU Model</label>
          <input
            value={cpu}
            onChange={(e) => setCpu(e.target.value)}
            placeholder="e.g., Intel Core i5-12400F / Ryzen 5 5600"
            className="ga-input text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">GPU Model</label>
          <input
            value={gpu}
            onChange={(e) => setGpu(e.target.value)}
            placeholder="e.g., NVIDIA RTX 3060 / Intel HD Graphics 520"
            className="ga-input text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">RAM Capacity (GB)</label>
          <input
            type="number"
            step="0.5"
            min="1"
            value={ramGB}
            onChange={(e) => setRamGB(e.target.value)}
            className="ga-input text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Available Storage (GB)</label>
          <input
            type="number"
            step="1"
            min="0"
            value={storageGB}
            onChange={(e) => setStorageGB(e.target.value)}
            className="ga-input text-xs font-mono"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">VRAM (MB, optional)</label>
          <input
            type="number"
            step="256"
            min="128"
            value={vramMB}
            onChange={(e) => setVramMB(e.target.value)}
            placeholder="e.g., 8192 (auto-inferred if in model name)"
            className="ga-input text-xs font-mono"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Storage Type</label>
            <select
              value={storageType}
              onChange={(e) => setStorageType(e.target.value as UserHardwareSpec['storageType'])}
              className="ga-input text-xs"
            >
              <option value="NVMe SSD">NVMe SSD</option>
              <option value="SSD">SSD</option>
              <option value="HDD">HDD</option>
              <option value="Unknown">Unknown</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Operating System</label>
            <select value={os} onChange={(e) => setOs(e.target.value)} className="ga-input text-xs">
              <option value="Windows 11 64-bit">Windows 11 64-bit</option>
              <option value="Windows 10 64-bit">Windows 10 64-bit</option>
              <option value="Linux 64-bit">Linux 64-bit</option>
              <option value="macOS">macOS</option>
            </select>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-[11px] text-slate-500">
          Saved locally in your browser. Live CPU/GPU usage & temps require the Windows desktop app (.exe).
        </p>
        <div className="flex items-center gap-2">
          {initial && onClear && (
            <button type="button" onClick={onClear} className="ga-btn-secondary text-xs py-1.5 px-3">
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
          <button type="submit" className="ga-btn-primary text-xs py-1.5 px-4">
            <Save className="w-3.5 h-3.5" />
            Save Specs
          </button>
        </div>
      </div>
    </form>
  );
};
