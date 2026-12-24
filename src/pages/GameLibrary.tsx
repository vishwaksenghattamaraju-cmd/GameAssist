import React, { useState } from 'react';
import {
  Edit3,
  Gamepad2,
  Play,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { GameFormModal } from '../components/GameFormModal';
import { useApp } from '../context/AppContext';
import { getApi } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import type { LibraryGame } from '../types';

export const GameLibrary: React.FC = () => {
  const { library, setLibrary, pushToast, updateSettings, isDesktop } = useApp();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LibraryGame | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<LibraryGame | null>(null);
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  if (!isDesktop) {
    return (
      <div className="ga-card max-w-2xl space-y-3 animate-fade-in-up">
        <div className="flex items-center gap-2 text-sky-300 font-display-gaming text-xl font-bold">
          <Gamepad2 className="w-5 h-5" />
          Local Game Library Requires Windows Desktop App
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Browsers cannot browse local `.exe` paths, extract native Windows executable icons, or launch desktop games directly.
          Run <strong className="text-slate-200">GameAssist for Windows (.exe)</strong> to manage and launch installed games.
        </p>
      </div>
    );
  }

  const filtered = library.filter((g) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return g.name.toLowerCase().includes(q) || g.genre.toLowerCase().includes(q);
  });

  async function handleLaunch(game: LibraryGame) {
    setLaunchingId(game.id);
    try {
      const res = await getApi().launchGame(game.id);
      if (!res.ok) {
        pushToast('error', res.error || `Could not launch ${game.name}`);
        return;
      }
      if (res.library) setLibrary(res.library);
      if (game.profile.refreshIntervalMs) {
        await updateSettings({ refreshIntervalMs: game.profile.refreshIntervalMs });
      }
      pushToast('success', `Launched ${game.name} with ${game.profile.preset} monitoring profile.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setLaunchingId(null);
    }
  }

  async function handleDelete(game: LibraryGame) {
    try {
      const res = await getApi().removeGame(game.id);
      setLibrary(res.library);
      pushToast('info', `Removed ${game.name} from your library.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setConfirmDelete(null);
    }
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Toolbar */}
      <div className="ga-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter your installed games..."
            className="ga-input pl-10"
          />
        </div>
        <button
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          className="ga-btn-primary"
        >
          <Plus className="w-4 h-4" />
          Add Game
        </button>
      </div>

      {/* Empty state */}
      {library.length === 0 ? (
        <div className="ga-card py-16 text-center flex flex-col items-center justify-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-accent/15 border border-accent/30 flex items-center justify-center">
            <Gamepad2 className="w-8 h-8 text-accent-soft" />
          </div>
          <h3 className="font-display-gaming text-2xl font-bold text-white">Your Game Library is Empty</h3>
          <p className="text-sm text-slate-400 max-w-md">
            Add installed Windows games (.exe or .lnk shortcuts) to launch them directly from GameAssist with custom monitoring profiles and saved graphics notes.
          </p>
          <button
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
            className="ga-btn-primary mt-2"
          >
            <Plus className="w-4 h-4" />
            Add Your First Game
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="ga-card py-12 text-center text-sm text-slate-400">No games match "{search}".</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((game) => (
            <div key={game.id} className="ga-card-hover flex flex-col justify-between gap-4">
              <div className="flex items-start gap-3.5">
                {game.iconDataUrl ? (
                  <img
                    src={game.iconDataUrl}
                    alt=""
                    className="w-14 h-14 rounded-xl object-contain bg-obsidian-950 p-1.5 border border-obsidian-700 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-accent/20 to-obsidian-900 border border-accent/30 flex items-center justify-center shrink-0">
                    <Gamepad2 className="w-7 h-7 text-accent-soft" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="font-display-gaming text-xl font-bold text-white truncate" title={game.name}>
                    {game.name}
                  </h3>
                  <p className="text-xs text-slate-400">{game.genre}</p>
                  <p className="text-[11px] font-mono text-slate-500 truncate mt-1" title={game.exePath}>
                    {game.exePath}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-lg bg-obsidian-900/75 border border-obsidian-700/60 p-2 text-center">
                  <span className="text-slate-500 block">Preset</span>
                  <span className="text-slate-100 font-semibold">{game.profile.preset}</span>
                </div>
                <div className="rounded-lg bg-obsidian-900/75 border border-obsidian-700/60 p-2 text-center">
                  <span className="text-slate-500 block">Target</span>
                  <span className="text-accent-soft font-mono font-semibold">{game.profile.targetFps} FPS</span>
                </div>
                <div className="rounded-lg bg-obsidian-900/75 border border-obsidian-700/60 p-2 text-center">
                  <span className="text-slate-500 block">Res</span>
                  <span className="text-slate-100 font-mono">{game.profile.resolution.split('x')[1]}p</span>
                </div>
              </div>

              {game.notes && (
                <p className="text-xs text-slate-400 line-clamp-2 bg-obsidian-900/50 rounded-lg px-3 py-2 border border-obsidian-700/40">
                  {game.notes}
                </p>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-obsidian-700/60 gap-2">
                <span className="text-[11px] text-slate-500 truncate">
                  Played {game.launchCount}× · {formatRelativeTime(game.lastLaunchedAt)}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => {
                      setEditing(game);
                      setModalOpen(true);
                    }}
                    title="Edit profile"
                    className="p-2 rounded-xl bg-obsidian-800 border border-obsidian-700 text-slate-300 hover:text-white hover:border-accent/40 transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setConfirmDelete(game)}
                    title="Remove game"
                    className="p-2 rounded-xl bg-obsidian-800 border border-obsidian-700 text-slate-300 hover:text-rose-300 hover:border-rose-500/40 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleLaunch(game)}
                    disabled={launchingId === game.id}
                    className="ga-btn-primary py-1.5 px-3.5 text-xs"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {launchingId === game.id ? 'Launching' : 'Launch'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <GameFormModal
          initial={editing}
          onClose={() => setModalOpen(false)}
          onSaved={(lib) => {
            setLibrary(lib);
            pushToast('success', editing ? 'Game profile updated.' : 'Game added to your library.');
          }}
        />
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ga-card max-w-md w-full space-y-4">
            <h3 className="font-display-gaming text-xl font-bold text-white">Remove Game Profile?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              This removes <strong>{confirmDelete.name}</strong> from GameAssist's library only. Your installed game files on disk will not be touched.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(null)} className="ga-btn-secondary">Cancel</button>
              <button onClick={() => handleDelete(confirmDelete)} className="ga-btn-danger">Remove Profile</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
