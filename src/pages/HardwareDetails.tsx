import React from 'react';
import {
  Cpu,
  Download,
  HardDrive,
  MemoryStick,
  Monitor,
  Server,
  Zap,
} from 'lucide-react';
import { WebHardwareForm } from '../components/WebHardwareForm';
import { useApp } from '../context/AppContext';
import { getApi, getBrowserDetectedHints } from '../lib/api';
import { formatClock, formatStorageGB, formatUptime } from '../lib/format';

const SpecRow: React.FC<{ label: string; value: string | number | null | undefined }> = ({ label, value }) => (
  <div className="flex items-center justify-between py-2 border-b border-obsidian-700/40 last:border-b-0 text-xs gap-4">
    <span className="text-slate-400 shrink-0">{label}</span>
    <span className="text-slate-100 font-mono text-right truncate" title={String(value ?? 'Unavailable')}>
      {value != null && value !== '' ? value : 'Unavailable'}
    </span>
  </div>
);

export const HardwareDetails: React.FC = () => {
  const { hardware, metrics, settings, pushToast, isDesktop, webSpec, saveWebHardwareSpec, clearWebHardwareSpec } = useApp();

  if (!isDesktop) {
    const hints = getBrowserDetectedHints();
    return (
      <div className="space-y-5 animate-fade-in-up">
        <WebHardwareForm initial={webSpec} onSave={saveWebHardwareSpec} onClear={clearWebHardwareSpec} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="ga-card">
            <h3 className="font-display-gaming text-lg font-bold text-white mb-3">Browser-Detected Hints (Approximate)</h3>
            <SpecRow label="Logical Threads (navigator.hardwareConcurrency)" value={hints.logicalThreads} />
            <SpecRow label="Device Memory Cap (navigator.deviceMemory)" value={hints.approxRamGB ? `~${hints.approxRamGB} GB` : null} />
            <SpecRow label="Browser Platform" value={hints.platform} />
          </div>
          <div className="ga-card">
            <h3 className="font-display-gaming text-lg font-bold text-white mb-3">Desktop-Only Detection</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Exact CPU/GPU model names, 64-bit VRAM, RAM DIMM modules, SSD/NVMe media types, motherboard/BIOS details,
              and live sensor readings require the <strong className="text-slate-200">GameAssist Windows Desktop app (.exe)</strong>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!hardware) {
    return <div className="ga-card text-sm text-slate-400">Scanning Windows hardware specifications...</div>;
  }

  async function handleExport() {
    try {
      const res = await getApi().exportReport({ exportedAt: new Date().toISOString(), hardware, metrics });
      if (res.ok && res.filePath) {
        pushToast('success', `Report exported to ${res.filePath}`);
      }
    } catch (err) {
      pushToast('error', `Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-slate-400">
            Last scanned: <span className="font-mono text-slate-200">{new Date(hardware.detectedAt).toLocaleString()}</span>
            {hardware.systemModel ? ` · ${hardware.systemModel}` : ''}
          </p>
        </div>
        <button onClick={handleExport} className="ga-btn-secondary text-xs py-1.5 px-3.5">
          <Download className="w-3.5 h-3.5" />
          Export JSON Report
        </button>
      </div>

      {/* CPU & OS */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-accent-soft" />
              Processor (CPU)
            </h3>
            <span className="ga-badge bg-accent/15 text-accent-soft border border-accent/30">
              Tier {hardware.cpu.tier.score}/100
            </span>
          </div>
          <SpecRow label="Model" value={hardware.cpu.name} />
          <SpecRow label="Vendor" value={hardware.cpu.vendor} />
          <SpecRow label="Physical Cores / Threads" value={`${hardware.cpu.cores} Cores / ${hardware.cpu.threads} Threads`} />
          <SpecRow label="Base / Max Clock" value={formatClock(hardware.cpu.maxClockMHz)} />
          <SpecRow label="Architecture" value={hardware.cpu.architecture} />
          <SpecRow label="Socket" value={hardware.cpu.socket} />
          <SpecRow label="L2 / L3 Cache" value={`${hardware.cpu.l2CacheKB ?? '?'} KB / ${hardware.cpu.l3CacheKB ?? '?'} KB`} />
          <SpecRow label="Virtualization" value={hardware.cpu.virtualizationEnabled == null ? 'Unavailable' : hardware.cpu.virtualizationEnabled ? 'Enabled' : 'Disabled'} />
          <SpecRow label="Gaming Class (Estimate)" value={hardware.cpu.tier.label} />
        </div>

        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-emerald-400" />
              Operating System & Platform
            </h3>
            <span className="ga-badge bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              {hardware.os.architecture}
            </span>
          </div>
          <SpecRow label="Windows Edition" value={hardware.os.name} />
          <SpecRow label="Version / Build" value={`${hardware.os.version} (Build ${hardware.os.build})`} />
          <SpecRow label="Hostname" value={hardware.hostname} />
          <SpecRow label="System Model" value={hardware.systemModel} />
          <SpecRow label="Install Date" value={hardware.os.installDate} />
          <SpecRow label="Uptime" value={formatUptime(metrics?.uptimeSeconds ?? hardware.os.uptimeSeconds)} />
          <SpecRow label="Active Power Plan" value={hardware.powerPlan} />
          <SpecRow
            label="Motherboard"
            value={hardware.motherboard ? `${hardware.motherboard.manufacturer} ${hardware.motherboard.product}` : null}
          />
          <SpecRow
            label="BIOS"
            value={hardware.bios ? `${hardware.bios.version || 'Unknown'} (${hardware.bios.releaseDate || 'n/a'})` : null}
          />
        </div>
      </div>

      {/* GPUs (Multi-GPU cards) */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-sky-400" />
          <h3 className="font-display-gaming text-lg font-bold text-white">
            Graphics Adapters ({hardware.gpus.length})
          </h3>
          {hardware.hasMultiGpu && (
            <span className="ga-badge bg-sky-500/15 text-sky-300 border border-sky-500/30">Multi-GPU Detected</span>
          )}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {hardware.gpus.map((gpu) => {
            const isPrimary = hardware.primaryGpu?.id === gpu.id;
            return (
              <div key={gpu.id} className={`ga-card ${isPrimary ? 'border-sky-500/40' : ''}`}>
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-white text-sm truncate">{gpu.name}</h4>
                    <p className="text-[11px] text-slate-400">
                      {gpu.vendor} · {gpu.type} Graphics {isPrimary ? '· Primary for games' : ''}
                    </p>
                  </div>
                  <span
                    className={`ga-badge shrink-0 ${
                      gpu.isIntegrated
                        ? 'bg-slate-700/60 text-slate-300 border border-slate-600/60'
                        : 'bg-sky-500/15 text-sky-300 border border-sky-500/35'
                    }`}
                  >
                    {gpu.type}
                  </span>
                </div>
                <SpecRow
                  label="VRAM"
                  value={gpu.vramMB ? `${gpu.vramMB} MB (${(gpu.vramMB / 1024).toFixed(1)} GB)` : 'Unavailable'}
                />
                <SpecRow label="VRAM Source" value={gpu.vramSource} />
                <SpecRow label="Driver Version" value={gpu.driverVersion} />
                <SpecRow label="Driver Date" value={gpu.driverDate} />
                <SpecRow
                  label="Current Display Mode"
                  value={gpu.resolution ? `${gpu.resolution}${gpu.refreshRateHz ? ` @ ${gpu.refreshRateHz} Hz` : ''}` : null}
                />
                <SpecRow label="Gaming Tier (Estimate)" value={`${gpu.tier.score}/100 · ${gpu.tier.label}`} />
                {gpu.vramNote && (
                  <p className="text-[11px] text-amber-300/85 mt-2 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                    {gpu.vramNote}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Memory & Storage */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
              <MemoryStick className="w-4 h-4 text-purple-400" />
              Memory Modules ({hardware.memory.moduleCount || 'Unknown'})
            </h3>
            <span className="font-mono text-xs text-purple-300">
              {formatStorageGB(hardware.memory.totalBytes, settings.storageUnit)}
            </span>
          </div>
          {hardware.memory.modules.length > 0 ? (
            <div className="space-y-2.5">
              {hardware.memory.modules.map((m, i) => (
                <div key={i} className="rounded-xl bg-obsidian-900/70 border border-obsidian-700/60 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{m.slot}</span>
                    <span className="font-mono text-purple-300">
                      {formatStorageGB(m.capacityBytes, settings.storageUnit)}
                      {m.speedMHz ? ` · ${m.speedMHz} MHz` : ''}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {m.manufacturer} {m.partNumber ? `· ${m.partNumber}` : ''}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">Detailed DIMM module metadata was not exposed by WMI.</p>
          )}
        </div>

        <div className="ga-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-amber-400" />
              Storage Drives & Volumes
            </h3>
            <span className={`ga-badge ${hardware.storage.hasSSD ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'}`}>
              {hardware.storage.hasSSD ? 'SSD Detected' : 'HDD / Unknown'}
            </span>
          </div>
          <div className="space-y-3">
            {hardware.storage.volumes.map((v) => (
              <div key={v.device} className="rounded-xl bg-obsidian-900/70 border border-obsidian-700/60 p-3">
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-semibold text-white">{v.device} <span className="text-slate-500 font-normal">({v.fstype})</span></span>
                  <span className="font-mono text-slate-300">
                    {formatStorageGB(v.freeBytes, settings.storageUnit)} free / {formatStorageGB(v.totalBytes, settings.storageUnit)}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-obsidian-950 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${v.percent >= 88 ? 'bg-rose-500' : v.percent >= 75 ? 'bg-amber-400' : 'bg-accent'}`}
                    style={{ width: `${v.percent}%` }}
                  />
                </div>
              </div>
            ))}
            {hardware.storage.physicalDisks.length > 0 && (
              <div className="pt-2 border-t border-obsidian-700/50 space-y-1.5">
                {hardware.storage.physicalDisks.map((d, i) => (
                  <div key={i} className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="flex items-center gap-1.5 truncate">
                      <Server className="w-3 h-3 text-slate-500 shrink-0" />
                      <span className="truncate">{d.model}</span>
                    </span>
                    <span className="font-mono text-slate-300 shrink-0 ml-2">
                      {d.mediaType} · {formatStorageGB(d.sizeBytes, settings.storageUnit)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
