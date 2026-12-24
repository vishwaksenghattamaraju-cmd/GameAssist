export function formatBytes(bytes: number | null | undefined, unit: 'GB' | 'GiB' = 'GB', decimals = 1): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return 'Unavailable';
  const base = unit === 'GiB' ? 1024 : 1000;
  const labels = unit === 'GiB' ? ['B', 'KiB', 'MiB', 'GiB', 'TiB'] : ['B', 'KB', 'MB', 'GB', 'TB'];
  if (bytes === 0) return `0 ${labels[0]}`;
  let idx = 0;
  let val = bytes;
  while (val >= base && idx < labels.length - 1) {
    val /= base;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : decimals)} ${labels[idx]}`;
}

export function formatStorageGB(bytes: number | null | undefined, unit: 'GB' | 'GiB' = 'GB'): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return 'Unavailable';
  const div = unit === 'GiB' ? 1024 ** 3 : 1000 ** 3;
  return `${(bytes / div).toFixed(1)} ${unit}`;
}

export function formatTemp(tempC: number | null | undefined, unit: 'C' | 'F' = 'C'): string {
  if (tempC == null || !Number.isFinite(tempC)) return 'Unavailable';
  if (unit === 'F') return `${((tempC * 9) / 5 + 32).toFixed(1)}°F`;
  return `${tempC.toFixed(1)}°C`;
}

export function formatClock(mhz: number | null | undefined): string {
  if (mhz == null || !Number.isFinite(mhz) || mhz <= 0) return 'Unavailable';
  if (mhz >= 1000) return `${(mhz / 1000).toFixed(2)} GHz`;
  return `${Math.round(mhz)} MHz`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return 'Unavailable';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(seconds % 60)}s`;
}

export function formatRate(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps) || bps < 0) return '0 B/s';
  if (bps >= 1024 * 1024 * 1024) return `${(bps / 1024 ** 3).toFixed(2)} GB/s`;
  if (bps >= 1024 * 1024) return `${(bps / 1024 ** 2).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(0)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function themeHex(theme: 'green' | 'blue' | 'purple'): { primary: string; soft: string; alt: string } {
  switch (theme) {
    case 'blue':
      return { primary: '#38bdf8', soft: '#7dd3fc', alt: '#6366f1' };
    case 'purple':
      return { primary: '#a855f7', soft: '#c084fc', alt: '#ec4899' };
    default:
      return { primary: '#10b981', soft: '#4ade80', alt: '#06b6d4' };
  }
}
