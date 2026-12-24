import React, { useState } from 'react';
import {
  Bell,
  Bot,
  Database,
  FolderOpen,
  Palette,
  RotateCcw,
  Sliders,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { InstallPwaButton, usePwaInstall } from '../components/InstallPwaButton';
import { getApi } from '../lib/api';
import type { ThemeId } from '../types';

export const Settings: React.FC = () => {
  const { settings, updateSettings, resetAllSettings, clearHistory, appInfo, pushToast } = useApp();
  const { canInstall, isInstalled, isElectron } = usePwaInstall();
  const [aiKey, setAiKey] = useState(settings.externalAI.apiKey || '');
  const [aiEndpoint, setAiEndpoint] = useState(settings.externalAI.endpoint || 'https://api.openai.com/v1/chat/completions');
  const [aiModel, setAiModel] = useState(settings.externalAI.model || 'gpt-4o-mini');
  const [confirmReset, setConfirmReset] = useState(false);

  const themes: Array<{ id: ThemeId; name: string; swatch: string }> = [
    { id: 'green', name: 'Neon Emerald', swatch: 'bg-emerald-500' },
    { id: 'blue', name: 'Cyber Blue', swatch: 'bg-sky-400' },
    { id: 'purple', name: 'Electric Purple', swatch: 'bg-purple-500' },
  ];

  async function saveAiConfig() {
    await updateSettings({
      externalAI: {
        ...settings.externalAI,
        apiKey: aiKey.trim(),
        endpoint: aiEndpoint.trim() || 'https://api.openai.com/v1/chat/completions',
        model: aiModel.trim() || 'gpt-4o-mini',
      },
    });
  }

  return (
    <div className="space-y-5 max-w-4xl animate-fade-in-up">
      {/* Monitoring & Units */}
      <div className="ga-card space-y-4">
        <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
          <Sliders className="w-4 h-4 text-accent-soft" />
          Monitoring & Display Units
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Refresh Interval</label>
            <select
              value={settings.refreshIntervalMs}
              onChange={(e) => updateSettings({ refreshIntervalMs: Number(e.target.value) })}
              className="ga-input text-xs"
            >
              <option value={500}>500 ms (Fastest)</option>
              <option value={1000}>1 second</option>
              <option value={1500}>1.5 seconds (Default)</option>
              <option value={2500}>2.5 seconds</option>
              <option value={5000}>5 seconds (Low Overhead)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Temperature Unit</label>
            <select
              value={settings.tempUnit}
              onChange={(e) => updateSettings({ tempUnit: e.target.value as 'C' | 'F' })}
              className="ga-input text-xs"
            >
              <option value="C">Celsius (°C)</option>
              <option value="F">Fahrenheit (°F)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Storage / Memory Unit</label>
            <select
              value={settings.storageUnit}
              onChange={(e) => updateSettings({ storageUnit: e.target.value as 'GB' | 'GiB' })}
              className="ga-input text-xs"
            >
              <option value="GB">Decimal (GB / MB)</option>
              <option value="GiB">Binary (GiB / MiB)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Accent Theme */}
      <div className="ga-card space-y-4">
        <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
          <Palette className="w-4 h-4 text-accent-soft" />
          Application Accent Theme
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {themes.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                onClick={() => updateSettings({ theme: t.id })}
                className={`p-3.5 rounded-xl border flex items-center gap-3 transition ${
                  active
                    ? 'bg-obsidian-800 border-accent shadow-glow'
                    : 'bg-obsidian-900 border-obsidian-700 hover:border-obsidian-500'
                }`}
              >
                <span className={`w-5 h-5 rounded-full ${t.swatch} ring-2 ring-white/20`} />
                <span className="text-xs font-semibold text-white">{t.name}</span>
              </button>
            );
          })}
        </div>

        <div className="pt-3 border-t border-obsidian-700/60 space-y-3 text-xs">
          <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-obsidian-900/60 border border-obsidian-700/60 cursor-pointer">
            <div>
              <p className="font-semibold text-slate-100">Animated Video Background</p>
              <p className="text-[11px] text-slate-400">Loop the custom MP4 background behind the translucent interface.</p>
            </div>
            <input
              type="checkbox"
              checked={settings.videoBackground !== false}
              onChange={(e) => updateSettings({ videoBackground: e.target.checked })}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>
          {settings.videoBackground !== false && (
            <div className="px-3 space-y-1.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Background Dim Overlay</span>
                <span className="font-mono text-slate-200">{settings.videoDimOpacity ?? 48}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={85}
                step={2}
                value={settings.videoDimOpacity ?? 48}
                onChange={(e) => updateSettings({ videoDimOpacity: Number(e.target.value) })}
                className="w-full accent-emerald-500 cursor-pointer"
              />
            </div>
          )}
        </div>
      </div>

      {/* Startup & Notifications */}
      <div className="ga-card space-y-4">
        <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
          <Bell className="w-4 h-4 text-accent-soft" />
          Startup & Notifications
        </h3>
        <div className="space-y-3 text-xs">
          <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-obsidian-900/70 border border-obsidian-700/60 cursor-pointer">
            <div>
              <p className="font-semibold text-slate-100">Launch GameAssist on Windows Startup</p>
              <p className="text-[11px] text-slate-400">Applies automatically in the packaged Windows desktop build.</p>
            </div>
            <input
              type="checkbox"
              checked={settings.launchAtStartup}
              onChange={(e) => updateSettings({ launchAtStartup: e.target.checked })}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>
          <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-obsidian-900/70 border border-obsidian-700/60 cursor-pointer">
            <div>
              <p className="font-semibold text-slate-100">Desktop Performance Alerts</p>
              <p className="text-[11px] text-slate-400">Notify gently when system RAM exceeds 92%.</p>
            </div>
            <input
              type="checkbox"
              checked={settings.notifications}
              onChange={(e) => updateSettings({ notifications: e.target.checked })}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>
          <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-obsidian-900/70 border border-obsidian-700/60 cursor-pointer">
            <div>
              <p className="font-semibold text-slate-100">Persist Monitoring History Locally</p>
              <p className="text-[11px] text-slate-400">Keep recent performance trends across app restarts (stored locally only).</p>
            </div>
            <input
              type="checkbox"
              checked={settings.saveHistory}
              onChange={(e) => updateSettings({ saveHistory: e.target.checked })}
              className="w-4 h-4 accent-emerald-500"
            />
          </label>
        </div>
      </div>

      {/* Optional External AI (Desktop stores locally; Web uses server-side Render env vars) */}
      {!isElectron ? (
        <div className="ga-card space-y-2">
          <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-sky-400" />
            AI Assistant Security (Web Mode)
          </h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            In Web Mode, AI requests are routed securely through the GameAssist FastAPI backend. API keys are never entered in or exposed to the browser — configure <code className="font-mono text-accent-soft">GAMEASSIST_AI_*</code> variables on your Render service.
          </p>
        </div>
      ) : (
      <div className="ga-card space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-sky-400" />
            Optional External AI API
          </h3>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.externalAI.enabled}
              onChange={(e) =>
                updateSettings({ externalAI: { ...settings.externalAI, enabled: e.target.checked } })
              }
              className="accent-sky-400"
            />
            Enable
          </label>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          GameAssist's built-in assistant works completely offline. Enabling an external OpenAI-compatible API requires an active internet connection and valid API credentials stored locally on your PC.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">HTTPS Endpoint</label>
            <input value={aiEndpoint} onChange={(e) => setAiEndpoint(e.target.value)} className="ga-input text-xs font-mono" />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Model Name</label>
            <input value={aiModel} onChange={(e) => setAiModel(e.target.value)} className="ga-input text-xs font-mono" />
          </div>
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">API Key</label>
          <input
            type="password"
            value={aiKey}
            onChange={(e) => setAiKey(e.target.value)}
            placeholder="sk-..."
            className="ga-input text-xs font-mono"
          />
        </div>
        <div className="flex justify-end">
          <button onClick={saveAiConfig} className="ga-btn-secondary text-xs">
            Save AI Configuration
          </button>
        </div>
      </div>
      )}

      {/* Data Storage & Reset */}
      <div className="ga-card space-y-4">
        <h3 className="font-display-gaming text-lg font-bold text-white flex items-center gap-2">
          <Database className="w-4 h-4 text-accent-soft" />
          Data Storage & Reset
        </h3>
        <p className="text-xs text-slate-400 font-mono truncate" title={appInfo?.dataDir}>
          Local storage folder: {appInfo?.dataDir || 'AppData/GameAssist/data'}
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={() => getApi().openDataFolder().catch(() => pushToast('error', 'Could not open folder.'))}
            className="ga-btn-secondary text-xs"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open Data Folder
          </button>
          <button onClick={clearHistory} className="ga-btn-secondary text-xs">
            <Trash2 className="w-3.5 h-3.5" />
            Clear Performance History
          </button>
          <button onClick={() => setConfirmReset(true)} className="ga-btn-danger text-xs">
            <RotateCcw className="w-3.5 h-3.5" />
            Reset All Settings
          </button>
        </div>
      </div>

      {/* Progressive Web App Installation */}
      {!isElectron && (
        <div className="ga-card space-y-3">
          <h3 className="font-display-gaming text-lg font-bold text-white">
            Desktop App Installation (Chrome PWA)
          </h3>
          {isInstalled ? (
            <p className="text-xs text-emerald-300">
              GameAssist is already installed as a standalone application.
            </p>
          ) : canInstall ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-300">
                Install GameAssist to launch it in its own standalone window from your desktop or Start menu.
              </p>
              <InstallPwaButton variant="card" />
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Open this localhost URL in Google Chrome and click the install icon in the address bar (or Menu → Save and share → Install GameAssist).
            </p>
          )}
        </div>
      )}

      {confirmReset && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ga-card max-w-md w-full space-y-4">
            <h3 className="font-display-gaming text-xl font-bold text-white">Reset Application Settings?</h3>
            <p className="text-xs text-slate-300">
              All preferences (theme, refresh rate, units, and AI config) will revert to defaults. Your Game Library will be preserved.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmReset(false)} className="ga-btn-secondary">Cancel</button>
              <button
                onClick={async () => {
                  await resetAllSettings();
                  setAiKey('');
                  setConfirmReset(false);
                }}
                className="ga-btn-danger"
              >
                Reset Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
