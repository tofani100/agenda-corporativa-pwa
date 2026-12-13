import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function emitVersionJsonPlugin(): Plugin {
  return {
    name: 'emit-version-json',
    writeBundle(options) {
      const outDir = options.dir || 'dist';
      const versionSrc = fs.readFileSync(path.resolve(__dirname, 'src/version.ts'), 'utf8');
      const match = versionSrc.match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
      const version = match ? match[1] : 'unknown';
      fs.writeFileSync(
        path.join(outDir, 'version.json'),
        JSON.stringify({ version, builtAt: new Date().toISOString() }),
        'utf8'
      );
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    emitVersionJsonPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false, // Utilizamos public/manifest.webmanifest customizado conforme PRD
      includeAssets: [
        'manifest.webmanifest',
        'push-sw.js',
        'icons/badge-96x96.png',
        'icons/icon-192x192.png',
        'icons/icon-512x512.png',
        'icons/apple-touch-icon.png',
      ],
      workbox: {
        importScripts: ['/push-sw.js'],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
        globIgnores: ['**/version.json'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            // Cache inteligente de anexos recém-abertos (WebP, PDF, Planilhas) para reabertura instantânea em 4G instável
            urlPattern: ({ url }) =>
              url.pathname.includes('/api/storage/object/') ||
              url.hostname.includes('firebasestorage.googleapis.com') ||
              url.hostname.includes('firebasestorage.app'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'pernam-attachments-cache-v1',
              expiration: {
                maxEntries: 80,
                maxAgeSeconds: 14 * 24 * 60 * 60, // 14 dias
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Worker do pdf.js carregado sob demanda
            urlPattern: ({ url }) => url.href.includes('pdf.worker'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'pernam-pdfjs-worker-v1',
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    target: 'esnext',
    outDir: 'dist',
  },
});
