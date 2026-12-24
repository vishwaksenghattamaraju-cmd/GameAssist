import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ToastContainer';
import { TopBar } from './components/TopBar';
import { AppProvider, useApp } from './context/AppContext';
import { Dashboard } from './pages/Dashboard';
import { GameCompatibility } from './pages/GameCompatibility';
import { GameLibrary } from './pages/GameLibrary';
import { GamingAssistant } from './pages/GamingAssistant';
import { HardwareDetails } from './pages/HardwareDetails';
import { PerformanceAnalyzer } from './pages/PerformanceAnalyzer';
import { PerformanceMonitor } from './pages/PerformanceMonitor';
import { ProcessMonitor } from './pages/ProcessMonitor';
import { Settings } from './pages/Settings';

const MainShell: React.FC = () => {
  const { page, backendStatus, backendError, refreshHardware, settings, isDesktop } = useApp();

  const renderPage = () => {
    switch (page) {
      case 'dashboard':
        return <Dashboard />;
      case 'monitor':
        return <PerformanceMonitor />;
      case 'hardware':
        return <HardwareDetails />;
      case 'compatibility':
        return <GameCompatibility />;
      case 'library':
        return <GameLibrary />;
      case 'processes':
        return <ProcessMonitor />;
      case 'analyzer':
        return <PerformanceAnalyzer />;
      case 'assistant':
        return <GamingAssistant />;
      case 'settings':
        return <Settings />;
      default:
        return <Dashboard />;
    }
  };

  const showVideo = settings.videoBackground !== false;
  const dimOpacity = Math.max(10, Math.min(90, settings.videoDimOpacity ?? 45)) / 100;

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-obsidian-950">
      {/* Full-bleed blurred animated video background (isolated layer) */}
      {showVideo && (
        <video
          src="./background.mp4"
          autoPlay
          loop
          muted
          playsInline
          aria-hidden="true"
          className="background-video"
        />
      )}
      {/* Semi-transparent dark overlay + subtle accent grid */}
      <div
        aria-hidden="true"
        className="background-overlay bg-gaming-grid"
        style={{ backgroundColor: showVideo ? `rgba(5, 8, 15, ${dimOpacity})` : '#07090e' }}
      />

      {/* Sharp foreground application shell */}
      <div className="main-content flex h-full w-full overflow-hidden">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <TopBar />
          <main className="flex-1 overflow-y-auto px-6 py-5">
            {backendStatus === 'error' && (
              <div className="mb-5 ga-card border-rose-500/45 bg-rose-500/10 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-semibold text-rose-200">
                    {isDesktop ? 'Monitoring Backend Connection Error' : 'Web API Connection Error'}
                  </h3>
                    <p className="text-xs text-slate-300 mt-0.5 font-mono break-all">{backendError}</p>
                  </div>
                </div>
                <button onClick={() => refreshHardware()} className="ga-btn-secondary text-xs">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Connection
                </button>
              </div>
            )}
            {renderPage()}
          </main>
        </div>
      </div>
      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <MainShell />
    </AppProvider>
  );
}
