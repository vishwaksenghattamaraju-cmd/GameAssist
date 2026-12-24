import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Register Service Worker for Chrome PWA installation & offline shell caching.
// Runs on http://localhost, http://127.0.0.1, or https: (skipped inside file:// Electron builds).
if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.protocol === 'http:')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        console.info('[GameAssist PWA] Service Worker registered:', reg.scope);
      })
      .catch((err) => {
        console.warn('[GameAssist PWA] Service Worker registration skipped:', err);
      });
  });
}
