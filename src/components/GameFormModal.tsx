import React, { useState } from 'react';
import { FolderOpen, Gamepad2, X } from 'lucide-react';
import { getApi } from '../lib/api';
import type { LibraryGame } from '../types';

interface GameFormModalProps {
  initial?: LibraryGame | null;
  onClose: () => void;
  onSaved: (library: LibraryGame[]) => void;
}

export const GameFormModal: React.FC<GameFormModalProps> = ({ initial, onClose, onSaved }) => {
  const [name, setName] = useState(initial?.name || '');
  const [exePath, setExePath] = useState(initial?.exePath || '');
  const [launchArgs, setLaunchArgs] = useState(initial?.launchArgs || '');
  const [genre, setGenre] = useState(initial?.genre || 'Action');
  const [iconDataUrl, setIconDataUrl] = useState<string | null>(initial?.iconDataUrl || null);
  const [notes, setNotes] = useState(initial?.notes || '');
  const [targetFps, setTargetFps] = useState(initial?.profile.targetFps || 60);
  const [resolution, setResolution] = useState(initial?.profile.resolution || '1920x1080');
  const [preset, setPreset] = useState(initial?.profile.preset || 'Balanced');
  const [refreshIntervalMs, setRefreshIntervalMs] = useState(initial?.profile.refreshIntervalMs || 1000);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleBrowse() {
    try {
      const res = await getApi().pickGameExecutable();
      if (res.canceled) return;
      if (res.exePath) setExePath(res.exePath);
      if (res.suggestedName && !name.trim()) setName(res.suggestedName);
      if (res.iconDataUrl) setIconDataUrl(res.iconDataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a game name.');
      return;
    }
    if (!exePath.trim()) {
      setError('Please select or enter the game executable path.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const api = getApi();
      const payload = {
        name: name.trim(),
        exePath: exePath.trim(),
        launchArgs: launchArgs.trim(),
        genre: genre.trim() || 'Game',
        iconDataUrl,
        notes: notes.trim(),
        profile: {
          targetFps: Number(targetFps) || 60,
          resolution,
          preset,
          refreshIntervalMs: Number(refreshIntervalMs) || 1000,
          recordSession: true,
        },
      };
      if (initial) {
        const res = await api.updateGame({ id: initial.id, ...payload });
        if (!res.ok || !res.library) throw new Error(res.error || 'Failed to update game.');
        onSaved(res.library);
      } else {
        const res = await api.addGame(payload);
        onSaved(res.library);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-obsidian-850 border border-obsidian-600/80 shadow-panel overflow-hidden animate-fade-in-up">
        <div className="flex items-center justify-between px-6 py-4 border-b border-obsidian-700/70">
          <div className="flex items-center gap-3">
            {iconDataUrl ? (
              <img src={iconDataUrl} alt="" className="w-8 h-8 rounded-lg object-contain bg-obsidian-900 p-0.5" />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-accent/15 border border-accent/30 flex items-center justify-center">
                <Gamepad2 className="w-4 h-4 text-accent-soft" />
              </div>
            )}
            <h3 className="font-display-gaming text-xl font-bold text-white">
              {initial ? 'Edit Game Profile' : 'Add Game to Library'}
            </h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/40 rounded-xl px-3.5 py-2.5">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Executable Path (.exe / .lnk)</label>
            <div className="flex gap-2">
              <input
                value={exePath}
                onChange={(e) => setExePath(e.target.value)}
                placeholder="C:\Games\MyGame\game.exe"
                className="ga-input font-mono text-xs"
              />
              <button type="button" onClick={handleBrowse} className="ga-btn-secondary shrink-0">
                <FolderOpen className="w-4 h-4" />
                Browse
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Game Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Counter-Strike 2" className="ga-input" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Genre</label>
              <input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="FPS, RPG, Sandbox..." className="ga-input" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Optional Launch Arguments</label>
            <input
              value={launchArgs}
              onChange={(e) => setLaunchArgs(e.target.value)}
              placeholder="-novid -fullscreen"
              className="ga-input font-mono text-xs"
            />
          </div>

          <div className="border-t border-obsidian-700/60 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent-soft mb-3">
              Monitoring & Performance Profile
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Target FPS</label>
                <input
                  type="number"
                  min={24}
                  max={500}
                  value={targetFps}
                  onChange={(e) => setTargetFps(Number(e.target.value))}
                  className="ga-input text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Resolution</label>
                <select value={resolution} onChange={(e) => setResolution(e.target.value)} className="ga-input text-xs">
                  <option value="1280x720">720p</option>
                  <option value="1600x900">900p</option>
                  <option value="1920x1080">1080p</option>
                  <option value="2560x1440">1440p</option>
                  <option value="3840x2160">4K</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Graphics Preset</label>
                <select value={preset} onChange={(e) => setPreset(e.target.value)} className="ga-input text-xs">
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="Balanced">Balanced</option>
                  <option value="High">High</option>
                  <option value="Ultra">Ultra</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Poll Rate</label>
                <select
                  value={refreshIntervalMs}
                  onChange={(e) => setRefreshIntervalMs(Number(e.target.value))}
                  className="ga-input text-xs"
                >
                  <option value={500}>500 ms</option>
                  <option value={1000}>1 sec</option>
                  <option value={2000}>2 sec</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Saved Performance Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Turn off shadows and enable FSR Quality for stable 60 FPS."
              className="ga-input text-xs resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button type="button" onClick={onClose} className="ga-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="ga-btn-primary">
              {saving ? 'Saving...' : initial ? 'Save Changes' : 'Add Game'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
