import { Router, Response } from 'express';
import { createRequire } from 'node:module';
import type WebPushType from 'web-push';
import { AuthenticatedRequest, requireFirebaseAuth } from '../middleware/auth.js';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof WebPushType;

export const notificationsRouter = Router();

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:tofani100@gmail.com';

let vapidConfigured = false;
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    vapidConfigured = true;
    console.log('[WebPush] VAPID configurado com sucesso.');
  } catch (err: any) {
    console.error('[WebPush] Erro ao configurar VAPID:', err?.message);
  }
}

interface IncomingSubscription {
  endpoint: string;
  p256dh?: string;
  auth?: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
}

function normalizeSubscription(raw: IncomingSubscription): WebPushType.PushSubscription | null {
  if (!raw || typeof raw.endpoint !== 'string' || !raw.endpoint.startsWith('https://')) {
    return null;
  }
  const p256dh = raw.keys?.p256dh || raw.p256dh || '';
  const auth = raw.keys?.auth || raw.auth || '';
  if (!p256dh || !auth) return null;
  return {
    endpoint: raw.endpoint.trim(),
    keys: {
      p256dh: p256dh.trim(),
      auth: auth.trim(),
    },
  };
}

/**
 * GET /api/notifications/vapid-public-key
 * Retorna a chave pública VAPID para inscrição Web Push do navegador.
 */
notificationsRouter.get('/vapid-public-key', (_req, res) => {
  res.json({
    configured: vapidConfigured,
    publicKey: VAPID_PUBLIC_KEY || null,
  });
});

/**
 * POST /api/notifications/dispatch
 * Dispara notificações Web Push reais (W3C Push + VAPID) para dispositivos inscritos
 * (Android PWA, iOS 16.4+ PWA na Tela de Início e PC Chrome/Edge/Firefox — mesmo com o app fechado).
 */
notificationsRouter.post(
  '/dispatch',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const {
      subscriptions,
      title,
      body,
      taskId,
      tab,
      forceRead,
      triggerLabel,
      url,
      badgeCount,
    } = req.body || {};

    if (!vapidConfigured) {
      res.status(503).json({
        success: false,
        sentCount: 0,
        error: 'Chaves VAPID não configuradas no servidor Cloud Run.',
      });
      return;
    }

    if (!Array.isArray(subscriptions) || subscriptions.length === 0) {
      res.json({
        success: true,
        sentCount: 0,
        failureCount: 0,
        expiredEndpoints: [],
        message: 'Nenhum dispositivo inscrito para notificações Web Push nos destinatários.',
      });
      return;
    }

    // Deduplica por endpoint e limita a 500 dispositivos por disparo
    const seen = new Set<string>();
    const validSubs: WebPushType.PushSubscription[] = [];
    for (const raw of subscriptions) {
      const normalized = normalizeSubscription(raw);
      if (normalized && !seen.has(normalized.endpoint)) {
        seen.add(normalized.endpoint);
        validSubs.push(normalized);
        if (validSubs.length >= 500) break;
      }
    }

    if (validSubs.length === 0) {
      res.json({
        success: true,
        sentCount: 0,
        failureCount: 0,
        expiredEndpoints: [],
        message: 'Nenhuma assinatura Web Push válida encontrada.',
      });
      return;
    }

    const targetUrl =
      typeof url === 'string' && url.startsWith('/')
        ? url
        : taskId
        ? `/?task=${encodeURIComponent(String(taskId))}${
            tab ? `&tab=${encodeURIComponent(String(tab))}` : ''
          }`
        : '/';

    const payloadJson = JSON.stringify({
      notification: {
        title: String(title || 'Agenda Pernambucanas').slice(0, 120),
        body: String(body || 'Você possui uma nova atualização na agenda corporativa.').slice(0, 240),
      },
      data: {
        taskId: String(taskId || ''),
        tab: String(tab || ''),
        forceRead: forceRead ? 'true' : 'false',
        triggerLabel: String(triggerLabel || 'instant'),
        url: targetUrl,
        badgeCount: typeof badgeCount === 'number' ? badgeCount : undefined,
      },
    });

    const expiredEndpoints: string[] = [];
    let sentCount = 0;
    let failureCount = 0;

    await Promise.all(
      validSubs.map(async (sub) => {
        try {
          await webpush.sendNotification(sub, payloadJson, {
            TTL: 60 * 60 * 12, // 12 horas de entrega garantida caso o celular esteja sem sinal
            urgency: forceRead ? 'high' : 'normal',
          });
          sentCount++;
        } catch (err: any) {
          failureCount++;
          const status = err?.statusCode;
          if (status === 404 || status === 410) {
            expiredEndpoints.push(sub.endpoint);
          } else {
            console.warn('[WebPush Send Error]:', status, err?.body || err?.message);
          }
        }
      })
    );

    res.json({
      success: true,
      sentCount,
      failureCount,
      expiredEndpoints,
    });
  }
);

/**
 * POST /api/notifications/test
 * Envia uma notificação Web Push real imediata para a assinatura do próprio usuário (validação em 1 toque).
 */
notificationsRouter.post(
  '/test',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const { subscription } = req.body || {};
    if (!vapidConfigured) {
      res.status(503).json({ success: false, error: 'VAPID não configurado.' });
      return;
    }

    const sub = normalizeSubscription(subscription);
    if (!sub) {
      res.status(400).json({ success: false, error: 'Assinatura Web Push inválida.' });
      return;
    }

    const payloadJson = JSON.stringify({
      notification: {
        title: '✅ Alertas Push Ativos • Agenda Pernambucanas',
        body: 'Perfeito! Você receberá avisos de CI\'s, GGL e Loja mesmo com o app fechado.',
      },
      data: {
        taskId: '',
        tab: '',
        forceRead: 'false',
        triggerLabel: 'self_test',
        url: '/',
      },
    });

    try {
      await webpush.sendNotification(sub, payloadJson, { TTL: 300, urgency: 'high' });
      res.json({ success: true, sentCount: 1 });
    } catch (err: any) {
      const status = err?.statusCode || 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error: err?.body || err?.message || 'Falha ao enviar push de teste.',
        expired: status === 404 || status === 410,
      });
    }
  }
);

/**
 * POST /api/notifications/cron-check
 * Endpoint preparado para Google Cloud Scheduler disparar lembretes agendados.
 */
notificationsRouter.post('/cron-check', async (_req, res) => {
  res.json({
    success: true,
    vapidConfigured,
    checkedAt: new Date().toISOString(),
    status: 'ok',
  });
});
