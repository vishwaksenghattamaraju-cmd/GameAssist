import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Supports separate targets from the same codebase:
// - Default / desktop mode (`vite build`): builds into `dist/` with relative `./` paths for Electron `file://`
// - Web mode (`vite build --mode web`): builds into `dist-web/` with `/` paths for Vercel SPA hosting
export default defineConfig(({ mode }) => {
  const isWeb = mode === 'web';
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  let extraConnectOrigin = '';
  if (env.VITE_API_BASE_URL) {
    try {
      const parsed = new URL(env.VITE_API_BASE_URL);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        extraConnectOrigin = parsed.origin;
      }
    } catch {
      extraConnectOrigin = '';
    }
  }

  return {
    plugins: [
      react(),
      {
        name: 'inject-api-origin-csp',
        transformIndexHtml(html) {
          if (!extraConnectOrigin || html.includes(extraConnectOrigin)) return html;
          return html.replace(
            "connect-src 'self'",
            `connect-src 'self' ${extraConnectOrigin}`
          );
        },
      },
    ],
    base: isWeb ? '/' : './',
    appType: 'spa',
    server: {
      host: true,
      port: 5173,
      strictPort: true,
      watch: {
        ignored: ['**/public/*.mp4', '**/release/**', '**/dist-web/**'],
      },
    },
    preview: {
      host: true,
      port: 4173,
      strictPort: true,
    },
    build: {
      outDir: isWeb ? 'dist-web' : 'dist',
      emptyOutDir: true,
    },
  };
});
