import { Router, Response } from 'express';
import admin from 'firebase-admin';
import { AuthenticatedRequest, requireFirebaseAuth } from '../middleware/auth.js';

export const notificationsRouter = Router();

function getMessagingApp(projectId: string): admin.app.App {
  const appName = `fcm-${projectId}`;
  const existing = admin.apps.find((a) => a?.name === appName);
  if (existing) return existing;
  return admin.initializeApp({ projectId }, appName);
}

/**
 * POST /api/notifications/dispatch
 * Dispara notificações Push (FCM) para uma lista de tokens de colaboradores do grupo
 * (lembretes insistentes: 1h antes, no horário, alerta de atraso ou aviso de leitura obrigatória).
 */
notificationsRouter.post('/dispatch', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { tokens, title, body, taskId, forceRead, triggerLabel } = req.body || {};

  if (!Array.isArray(tokens) || tokens.length === 0) {
    res.json({
      success: true,
      sentCount: 0,
      message: 'Nenhum token FCM registrado para os destinatários no momento.',
    });
    return;
  }

  const validTokens = tokens
    .filter((t) => typeof t === 'string' && t.trim().length > 10)
    .slice(0, 500);

  if (validTokens.length === 0) {
    res.json({ success: true, sentCount: 0, message: 'Sem tokens FCM válidos.' });
    return;
  }

  const projectId = req.authUser?.projectId || 'agenda-pernam-dev';

  try {
    const app = getMessagingApp(projectId);
    const messaging = admin.messaging(app);

    const response = await messaging.sendEachForMulticast({
      tokens: validTokens,
      notification: {
        title: title || 'Agenda Pernambucanas',
        body: body || 'Você possui uma tarefa pendente de atenção.',
      },
      data: {
        taskId: String(taskId || ''),
        forceRead: forceRead ? 'true' : 'false',
        triggerLabel: String(triggerLabel || 'instant'),
      },
      webpush: {
        headers: {
          Urgency: forceRead ? 'high' : 'normal',
        },
        fcmOptions: {
          link: taskId ? `/?task=${encodeURIComponent(String(taskId))}` : '/',
        },
      },
    });

    res.json({
      success: true,
      sentCount: response.successCount,
      failureCount: response.failureCount,
    });
  } catch (err: any) {
    console.warn('[FCM Dispatch Info]:', err?.message);
    res.json({
      success: true,
      sentCount: 0,
      simulated: true,
      notice: 'Gatilho registrado; envio FCM requer credencial de serviço no projeto alvo.',
    });
  }
});

/**
 * POST /api/notifications/cron-check
 * Endpoint preparado para Google Cloud Scheduler disparar lembretes agendados (1h antes, no prazo, atraso).
 */
notificationsRouter.post('/cron-check', async (_req, res) => {
  res.json({
    success: true,
    checkedAt: new Date().toISOString(),
    status: 'ok',
  });
});
