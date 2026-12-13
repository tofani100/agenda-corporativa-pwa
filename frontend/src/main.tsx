import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Atualização automática silenciosa do PWA (zero impacto na velocidade de abertura):
// Quando uma nova versão entra em produção, o novo Service Worker ativa em 2º plano
// e recarrega automaticamente 1 única vez sem o usuário precisar atualizar a tela duas vezes.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  const checkSwUpdate = () => {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (reg) reg.update().catch(() => {});
      })
      .catch(() => {});
  };

  window.addEventListener('load', () => {
    setTimeout(checkSwUpdate, 1500);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkSwUpdate();
    }
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
