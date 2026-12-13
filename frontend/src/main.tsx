import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { APP_VERSION } from './version';

// Atualização automática garantida do PWA (zero impacto na velocidade de abertura):
// 1) Abertura continua instantânea pelo cache local.
// 2) Em 2º plano, consulta /version.json (40 bytes, sem cache). Se houver versão mais nova
//    no servidor, limpa o precache antigo do Service Worker, atualiza o SW e recarrega 1 única vez.
if (typeof window !== 'undefined') {
  let reloading = false;
  let lastVersionCheckMs = 0;

  const triggerCleanReload = async (targetVersion?: string) => {
    if (reloading) return;
    if (targetVersion) {
      const guardKey = `pernam_reloaded_${targetVersion}`;
      try {
        if (sessionStorage.getItem(guardKey) === '1') return;
        sessionStorage.setItem(guardKey, '1');
      } catch {
        // ignora se sessionStorage estiver indisponível
      }
    }
    reloading = true;
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.includes('workbox-precache'))
            .map((k) => caches.delete(k))
        );
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          regs.map(async (reg) => {
            try {
              await reg.update();
              if (reg.waiting) {
                reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              }
            } catch {
              // ignora falha pontual
            }
          })
        );
      }
    } catch {
      // fallback direto para reload
    }
    window.location.reload();
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }

  const checkForNewVersion = async () => {
    const now = Date.now();
    // Evita checagens repetidas em menos de 20s
    if (now - lastVersionCheckMs < 20_000) return;
    lastVersionCheckMs = now;

    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        regs.forEach((reg) => {
          reg.update().catch(() => {});
        });
      }

      const resp = await fetch(`/version.json?t=${now}`, { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && typeof data.version === 'string' && data.version !== APP_VERSION) {
        await triggerCleanReload(data.version);
      }
    } catch {
      // Offline ou rede instável: mantém funcionamento local normalmente
    }
  };

  window.addEventListener('load', () => {
    setTimeout(() => {
      void checkForNewVersion();
    }, 1500);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForNewVersion();
    }
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
