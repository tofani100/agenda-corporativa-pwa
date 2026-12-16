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
  const isAlarm = data.alertMode === 'alarm' || data.alertMode === 'call';
  const title = notif.title || (isAlarm ? '📞 Alarme • Agenda Pernambucanas' : 'Agenda Corporativa • Pernambucanas');
  const body = notif.body || 'Nova atualização na sua agenda corporativa.';

  const targetUrl =
    data.url ||
    (data.taskId
      ? `/?task=${encodeURIComponent(data.taskId)}${
          data.tab ? `&tab=${encodeURIComponent(data.tab)}` : ''
        }${isAlarm ? '&alarm=1' : ''}`
      : '/');

  const options = {
    body,
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-96x96.png',
    tag: data.taskId
      ? isAlarm
        ? `alarm-${data.taskId}-${data.triggerLabel || Date.now()}`
        : `task-${data.taskId}`
      : `agenda-pernam-${Date.now()}`,
    silent: false,
    renotify: true,
    vibrate: isAlarm
      ? [700, 300, 700, 300, 700, 300, 700]
      : data.forceRead === 'true'
      ? [250, 100, 250, 100, 250]
      : [180, 80, 180],
    requireInteraction: isAlarm || data.forceRead === 'true',
    ...(isAlarm
      ? {
          actions: [
            { action: 'answer', title: '📞 Atender' },
            { action: 'snooze', title: '⏰ +10 min' },
          ],
        }
      : {}),
    data: {
      url: targetUrl,
      taskId: data.taskId || '',
      tab: data.tab || '',
      alertMode: isAlarm ? data.alertMode : 'push',
      title,
      body,
    },
  };

  const showSafeNotification = () =>
    self.registration.showNotification(title, options).catch(() =>
      self.registration.showNotification(title, {
        body: options.body,
        icon: '/icons/icon-192x192.png',
        badge: '/icons/badge-96x96.png',
        vibrate: options.vibrate,
        requireInteraction: options.requireInteraction,
        data: options.data,
      })
    );

  const tasks = [showSafeNotification()];

  // Se houver janela do PWA aberta, dispara imediatamente a tela cheia estilo Chamada Recebida
  if (isAlarm) {
    tasks.push(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            if (client.url.startsWith(self.location.origin)) {
              client.postMessage({
                type: 'INCOMING_ALARM_CALL',
                taskId: data.taskId || '',
                tab: data.tab || 'individual',
                title,
                body,
              });
            }
          }
        })
        .catch(() => {})
    );
  }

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
  const notifData = event.notification.data || {};
  let targetUrl = notifData.url || '/';

  if (event.action === 'answer') {
    const sep = targetUrl.includes('?') ? '&' : '?';
    targetUrl = `${targetUrl}${sep}autoAnswer=1`;
  } else if (event.action === 'snooze') {
    const sep = targetUrl.includes('?') ? '&' : '?';
    targetUrl = `${targetUrl}${sep}snooze=10`;
  }

  const fullUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            if (notifData.alertMode === 'alarm' || notifData.alertMode === 'call') {
              client.postMessage({
                type: 'INCOMING_ALARM_CALL',
                taskId: notifData.taskId || '',
                tab: notifData.tab || 'individual',
                title: notifData.title || '',
                body: notifData.body || '',
                autoAnswer: event.action === 'answer',
                snoozeMinutes: event.action === 'snooze' ? 10 : 0,
              });
            }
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
