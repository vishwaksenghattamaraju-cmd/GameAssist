import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let cachedPrompt: BeforeInstallPromptEvent | null = null;

export const usePwaInstall = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(cachedPrompt);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  });

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      const evt = e as BeforeInstallPromptEvent;
      cachedPrompt = evt;
      setDeferredPrompt(evt);
    };

    const onInstalled = () => {
      cachedPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    cachedPrompt = null;
    setDeferredPrompt(null);
    return choice.outcome === 'accepted';
  };

  // Hide inside packaged Electron desktop shell where window.gameAssist exists
  const isElectron = typeof window !== 'undefined' && Boolean(window.gameAssist);
  const canInstall = Boolean(deferredPrompt) && !isInstalled && !isElectron;

  return { canInstall, isInstalled, isElectron, install };
};

export const InstallPwaButton: React.FC<{ variant?: 'topbar' | 'card' }> = ({ variant = 'topbar' }) => {
  const { canInstall, install } = usePwaInstall();

  if (!canInstall) return null;

  if (variant === 'card') {
    return (
      <button onClick={install} className="ga-btn-primary text-xs">
        <Download className="w-4 h-4" />
        Install GameAssist
      </button>
    );
  }

  return (
    <button
      onClick={install}
      title="Install GameAssist as a standalone Chrome desktop app"
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent/15 border border-accent/40 text-accent-soft text-xs font-semibold hover:bg-accent/25 hover:shadow-glow transition shrink-0"
    >
      <Download className="w-3.5 h-3.5" />
      <span>Install App</span>
    </button>
  );
};
