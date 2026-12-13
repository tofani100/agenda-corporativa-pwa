/* Handler Unificado de Notificações Web Push em Segundo Plano (importado pelo /sw.js do VitePWA) */

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = {
      notification: {
        title: 'Agenda Pernambucanas',
        body: event.data.text(),
      },
    };
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || 'Agenda Corporativa • Pernambucanas';
  const targetUrl =
    data.url ||
    (data.taskId
      ? `/?task=${encodeURIComponent(data.taskId)}${
          data.tab ? `&tab=${encodeURIComponent(data.tab)}` : ''
        }`
      : '/');

  const options = {
    body: notif.body || 'Nova atualização na sua agenda corporativa.',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-96x96.png',
    tag: data.taskId ? `task-${data.taskId}` : `agenda-pernam-${Date.now()}`,
    renotify: true,
    vibrate: data.forceRead === 'true' ? [250, 100, 250, 100, 250] : [180, 80, 180],
    requireInteraction: data.forceRead === 'true',
    data: {
      url: targetUrl,
      taskId: data.taskId || '',
      tab: data.tab || '',
    },
  };

  const showSafeNotification = () =>
    self.registration.showNotification(title, options).catch(() =>
      self.registration.showNotification(title, {
        body: options.body,
        icon: '/icons/icon-192x192.png',
        data: options.data,
      })
    );

  const tasks = [showSafeNotification()];

  if (
    typeof self.navigator !== 'undefined' &&
    typeof self.navigator.setAppBadge === 'function'
  ) {
    const count = typeof data.badgeCount === 'number' && data.badgeCount > 0 ? data.badgeCount : 1;
    tasks.push(self.navigator.setAppBadge(count).catch(() => {}));
  }

  event.waitUntil(Promise.all(tasks));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  const fullUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            if ('navigate' in client) {
              client.navigate(fullUrl).catch(() => {});
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(fullUrl);
        }
      })
  );
});
