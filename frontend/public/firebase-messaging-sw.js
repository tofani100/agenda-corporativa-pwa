/* Service Worker para Notificações Push em Background (Firebase Cloud Messaging) */
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: 'Agenda Pernambucanas', body: event.data.text() } };
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || 'Agenda Corporativa • Pernambucanas';
  const options = {
    body: notif.body || 'Nova atualização na sua agenda corporativa.',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/icon-192x192.png',
    tag: data.taskId ? `task-${data.taskId}` : 'agenda-pernam-alert',
    renotify: true,
    requireInteraction: data.forceRead === 'true',
    data: {
      url: data.taskId ? `/?task=${encodeURIComponent(data.taskId)}` : '/',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
