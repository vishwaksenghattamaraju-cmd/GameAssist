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
  const { page, backendStatus, backendError, refreshHardware, isDesktop } = useApp();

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

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#080D13]">
      {/* Static Metallic Night ambient background (no video rendered or loaded) */}
      <div aria-hidden="true" className="static-metallic-bg" />

      {/* Sharp foreground application shell */}
      <div className="main-content flex h-full w-full overflow-hidden">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <TopBar />
          <main
            className={`flex-1 px-6 py-5 ${
              page === 'assistant' ? 'flex flex-col min-h-0 overflow-hidden' : 'overflow-y-auto'
            }`}
          >
            {backendStatus === 'error' && (
              <div className="mb-5 shrink-0 ga-card border-[#E16B6B]/50 bg-[#E16B6B]/10 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-[#E16B6B] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-semibold text-[#F4B4B4]">
                    {isDesktop ? 'Monitoring Backend Connection Error' : 'Web API Connection Error'}
                  </h3>
                    <p className="text-xs text-[#9BA8B5] mt-0.5 font-mono break-all">{backendError}</p>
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
