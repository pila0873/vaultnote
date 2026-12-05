import type { CapacitorConfig } from '@capacitor/cli';

// webDir points at the shared UI bundle built in the repo root (`npm run build`).
// If `dist/` is missing, switch this to 'www' for the boot stub (see README).
const config: CapacitorConfig = {
  appId: 'app.vaultnote',
  appName: 'vaultnote',
  webDir: '../../dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // Нативный HTTP для fetch: GitHub API не отдаёт CORS-заголовки в WebView
    // надёжно, а обновления и синхронизация должны работать на телефоне.
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
