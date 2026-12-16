import { Router, Response } from 'express';
import { createRequire } from 'node:module';
import type WebPushType from 'web-push';
import admin from 'firebase-admin';
import { AuthenticatedRequest, requireFirebaseAuth } from '../middleware/auth.js';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof WebPushType;

export const notificationsRouter = Router();

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:tofani100@gmail.com';
const CRON_SECRET = process.env.CRON_SECRET || '';
const MONITORED_PROJECTS = (
  process.env.ALLOWED_FIREBASE_PROJECTS || 'agenda-pernam-prod,agenda-pernam-dev'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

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

function getFirestoreForProject(projectId: string): admin.firestore.Firestore {
  const appName = `fs-${projectId}`;
  const existing = admin.apps.find((a) => a?.name === appName);
  const app = existing || admin.initializeApp({ projectId }, appName);
  return admin.firestore(app);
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

async function sendWebPushBatch(
  subs: WebPushType.PushSubscription[],
  payloadObj: {
    title: string;
    body: string;
    taskId?: string;
    tab?: string;
    forceRead?: boolean;
    alertMode?: 'push' | 'alarm' | 'call';
    triggerLabel?: string;
    url?: string;
    badgeCount?: number;
  }
): Promise<{ sentCount: number; failureCount: number; expiredEndpoints: string[] }> {
  const seen = new Set<string>();
  const uniqueSubs: WebPushType.PushSubscription[] = [];
  for (const s of subs) {
    if (!seen.has(s.endpoint)) {
      seen.add(s.endpoint);
      uniqueSubs.push(s);
      if (uniqueSubs.length >= 500) break;
    }
  }

  if (uniqueSubs.length === 0) {
    return { sentCount: 0, failureCount: 0, expiredEndpoints: [] };
  }

  const isAlarm = payloadObj.alertMode === 'alarm' || payloadObj.alertMode === 'call';
  const targetUrl =
    typeof payloadObj.url === 'string' && payloadObj.url.startsWith('/')
      ? payloadObj.url
      : payloadObj.taskId
      ? `/?task=${encodeURIComponent(String(payloadObj.taskId))}${
          payloadObj.tab ? `&tab=${encodeURIComponent(String(payloadObj.tab))}` : ''
        }${isAlarm ? '&alarm=1' : ''}`
      : '/';

  const payloadJson = JSON.stringify({
    notification: {
      title: String(payloadObj.title || 'Agenda Pernambucanas').slice(0, 120),
      body: String(payloadObj.body || 'Você possui uma tarefa pendente de atenção.').slice(0, 240),
    },
    data: {
      taskId: String(payloadObj.taskId || ''),
      tab: String(payloadObj.tab || ''),
      forceRead: payloadObj.forceRead ? 'true' : 'false',
      alertMode: isAlarm ? payloadObj.alertMode : 'push',
      triggerLabel: String(payloadObj.triggerLabel || 'instant'),
      url: targetUrl,
      badgeCount: typeof payloadObj.badgeCount === 'number' ? payloadObj.badgeCount : undefined,
    },
  });

  const expiredEndpoints: string[] = [];
  let sentCount = 0;
  let failureCount = 0;

  await Promise.all(
    uniqueSubs.map(async (sub) => {
      try {
        await webpush.sendNotification(sub, payloadJson, {
          TTL: 60 * 60 * 12,
          urgency: payloadObj.forceRead || isAlarm ? 'high' : 'normal',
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

  return { sentCount, failureCount, expiredEndpoints };
}

/**
 * GET /api/notifications/vapid-public-key
 */
notificationsRouter.get('/vapid-public-key', (_req, res) => {
  res.json({
    configured: vapidConfigured,
    publicKey: VAPID_PUBLIC_KEY || null,
  });
});

/**
 * POST /api/notifications/dispatch
 * Disparo imediato autenticado (ex: nova tarefa criada ou botão "Lembrete Push").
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

    const validSubs: WebPushType.PushSubscription[] = [];
    for (const raw of subscriptions) {
      const normalized = normalizeSubscription(raw);
      if (normalized) validSubs.push(normalized);
    }

    const result = await sendWebPushBatch(validSubs, {
      title,
      body,
      taskId,
      tab,
      forceRead,
      triggerLabel,
      url,
      badgeCount,
    });

    res.json({ success: true, ...result });
  }
);

/**
 * POST /api/notifications/test
 * Envia uma notificação Web Push real imediata para a assinatura do próprio usuário.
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

    const result = await sendWebPushBatch([sub], {
      title: '✅ Alertas Push Ativos • Agenda Pernambucanas',
      body: "Perfeito! Você receberá avisos de CI's, GGL, Loja e Eu mesmo com o app fechado.",
      triggerLabel: 'self_test',
      forceRead: true,
      url: '/',
    });

    if (req.authUser?.projectId) {
      projectUsersCache.delete(req.authUser.projectId);
    }
    if (result.sentCount > 0) {
      res.json({ success: true, sentCount: result.sentCount });
    } else {
      res.status(500).json({
        success: false,
        error: 'Falha ao entregar push de teste ao navegador.',
        expired: result.expiredEndpoints.length > 0,
      });
    }
  }
);

/**
 * POST /api/notifications/sync-schedule
 * Invalida o cache em memória do Cloud Run imediatamente quando o usuário cria/edita/adia/confirma
 * uma tarefa com Push/Alarme — garantindo disparo no minuto exato com 95% menos leituras no Firestore.
 */
notificationsRouter.post(
  '/sync-schedule',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const proj = req.authUser?.projectId;
    if (proj) {
      projectTasksCache.delete(proj);
      if (req.body?.refreshUsers === true) {
        projectUsersCache.delete(proj);
      }
    } else {
      projectTasksCache.clear();
      if (req.body?.refreshUsers === true) {
        projectUsersCache.clear();
      }
    }
    res.json({ success: true, projectId: proj || 'all' });
  }
);

interface CachedUserSubs {
  uid: string;
  email: string;
  groupId: string;
  storeCode: string;
  subs: WebPushType.PushSubscription[];
}

interface CachedTaskCandidate {
  scope: 'ci' | 'group' | 'store' | 'individual';
  taskId: string;
  title: string;
  dueMs: number;
  remindersMs: number[];
  forceRead: boolean;
  groupId?: string;
  storeCode?: string;
  ownerUid?: string;
  scopeLabel: string;
  cycleKey?: string;
  assigneeEmails?: string[];
  alertMode?: 'push' | 'alarm' | 'call';
  alarmAckMs?: number;
}

const USERS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 min (96x/dia em vez de 1.440x/dia -> -93% leituras)
const TASKS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min (144x/dia + invalidação instantânea via /sync-schedule)
const projectUsersCache = new Map<string, { fetchedAt: number; usersWithPush: CachedUserSubs[] }>();
const projectTasksCache = new Map<string, { fetchedAt: number; cycleKey: string; items: CachedTaskCandidate[] }>();
const sentLogMemoryCache = new Set<string>();

async function processScheduledPushesForProject(projectId: string) {
  const fs = getFirestoreForProject(projectId);
  const nowMs = Date.now();
  // Janela de disparo: últimos 5 minutos até +30s à frente (garante entrega exata sem perder nenhum minuto)
  const triggerWindowStart = nowMs - 5 * 60 * 1000;
  const triggerWindowEnd = nowMs + 30 * 1000;

  // Janela de busca de dueDate estendida para cobrir cache de 10 min + Atraso (+30m), No horário (0m) e 1h antes (-60m)
  const queryDueStart = admin.firestore.Timestamp.fromMillis(nowMs - 45 * 60 * 1000);
  const queryDueEnd = admin.firestore.Timestamp.fromMillis(nowMs + 80 * 60 * 1000);

  // 1. Carrega Whitelist ativa + assinaturas Web Push com cache em RAM de 15 min (-93% leituras Firestore)
  let usersWithPush: CachedUserSubs[];
  const cachedUsers = projectUsersCache.get(projectId);
  if (cachedUsers && nowMs - cachedUsers.fetchedAt < USERS_CACHE_TTL_MS) {
    usersWithPush = cachedUsers.usersWithPush;
  } else {
    const [authSnap, usersSnap] = await Promise.all([
      fs.collection('authorized_users').get(),
      fs.collection('users').get(),
    ]);

    const activeWhitelist = new Map<
      string,
      { groupId: string; storeCode: string; hasGroupAccess: boolean; jobTitle: string; role: string }
    >();
    authSnap.forEach((aDoc) => {
      const ad = aDoc.data();
      if (ad.active !== true) return;
      const email = String(ad.email || aDoc.id || '').toLowerCase().trim();
      if (!email) return;
      activeWhitelist.set(email, {
        groupId: String(ad.groupId || ''),
        storeCode: String(ad.storeCode || ''),
        hasGroupAccess: ad.hasGroupAccess !== false,
        jobTitle: String(ad.jobTitle || ''),
        role: String(ad.role || 'user'),
      });
    });

    usersWithPush = [];
    usersSnap.forEach((uDoc) => {
      const d = uDoc.data();
      const email = String(d.email || '').toLowerCase().trim();
      const wl = email ? activeWhitelist.get(email) : undefined;

      if (!wl) {
        if (Array.isArray(d.webPushSubs) && d.webPushSubs.length > 0) {
          fs.doc(`users/${uDoc.id}`)
            .set({ webPushSubs: [] }, { merge: true })
            .catch(() => {});
        }
        return;
      }

      if (!Array.isArray(d.webPushSubs) || d.webPushSubs.length === 0) return;
      const subs: WebPushType.PushSubscription[] = [];
      for (const raw of d.webPushSubs) {
        const norm = normalizeSubscription(raw);
        if (norm) subs.push(norm);
      }
      if (subs.length > 0) {
        usersWithPush.push({
          uid: uDoc.id,
          email,
          groupId: wl.groupId || String(d.groupId || ''),
          storeCode: wl.storeCode || String(d.storeCode || ''),
          subs,
        });
      }
    });

    projectUsersCache.set(projectId, { fetchedAt: nowMs, usersWithPush });
  }

  if (usersWithPush.length === 0) {
    return { projectId, subscribedUsers: 0, notificationsSent: 0, triggersFired: 0 };
  }

  let notificationsSent = 0;
  let triggersFired = 0;

  const isUserDoneForTask = async (
    uid: string,
    taskId: string,
    cycleKey?: string
  ): Promise<boolean> => {
    try {
      const ov = await fs.doc(`users/${uid}/task_overrides/${taskId}`).get();
      if (!ov.exists) return false;
      const ovData = ov.data();
      if (cycleKey) {
        return Array.isArray(ovData?.completedCycles) && ovData.completedCycles.includes(cycleKey);
      }
      return ovData?.status === 'done';
    } catch {
      return false;
    }
  };

  // Helpers de Recorrência no fuso America/Sao_Paulo (UTC-3)
  const brNow = new Date(nowMs - 3 * 60 * 60 * 1000);
  const brYear = brNow.getUTCFullYear();
  const brMonth = brNow.getUTCMonth();
  const brDay = brNow.getUTCDate();
  const brDow = brNow.getUTCDay();
  const todayBrDayStartMs = Date.UTC(brYear, brMonth, brDay);
  const todayCycleKey = `${brYear}-${String(brMonth + 1).padStart(2, '0')}-${String(brDay).padStart(2, '0')}`;

  const projectRecurringForToday = (
    baseDueMs: number,
    rec: any
  ): { projectedDueMs: number } | null => {
    if (!rec || typeof rec !== 'object') return null;
    const freq = rec.freq;
    if (freq !== 'daily' && freq !== 'weekdays' && freq !== 'weekly' && freq !== 'monthly') {
      return null;
    }
    const brBase = new Date(baseDueMs - 3 * 60 * 60 * 1000);
    const baseDayStartMs = Date.UTC(
      brBase.getUTCFullYear(),
      brBase.getUTCMonth(),
      brBase.getUTCDate()
    );
    if (todayBrDayStartMs < baseDayStartMs) return null;

    if (rec.endDate?.toMillis) {
      const brEnd = new Date(rec.endDate.toMillis() - 3 * 60 * 60 * 1000);
      const endDayStartMs = Date.UTC(
        brEnd.getUTCFullYear(),
        brEnd.getUTCMonth(),
        brEnd.getUTCDate()
      );
      if (todayBrDayStartMs > endDayStartMs) return null;
    }

    let matches = false;
    if (freq === 'daily') {
      matches = true;
    } else if (freq === 'weekdays') {
      matches = brDow >= 1 && brDow <= 5;
    } else if (freq === 'weekly') {
      const days: number[] =
        Array.isArray(rec.daysOfWeek) && rec.daysOfWeek.length > 0
          ? rec.daysOfWeek
          : [brBase.getUTCDay()];
      matches = days.includes(brDow);
    } else if (freq === 'monthly') {
      const desiredDay =
        typeof rec.dayOfMonth === 'number' && rec.dayOfMonth >= 1 && rec.dayOfMonth <= 31
          ? rec.dayOfMonth
          : brBase.getUTCDate();
      const lastDayOfMonth = new Date(Date.UTC(brYear, brMonth + 1, 0)).getUTCDate();
      matches = brDay === Math.min(desiredDay, lastDayOfMonth);
    }

    if (!matches) return null;

    const projectedDueMs = Date.UTC(
      brYear,
      brMonth,
      brDay,
      brBase.getUTCHours() + 3,
      brBase.getUTCMinutes(),
      0,
      0
    );
    return { projectedDueMs };
  };

  const evaluateTaskTriggers = async (params: {
    scope: 'ci' | 'group' | 'store' | 'individual';
    taskId: string;
    title: string;
    dueMs: number;
    remindersMs: number[];
    forceRead: boolean;
    groupId?: string;
    storeCode?: string;
    ownerUid?: string;
    scopeLabel: string;
    cycleKey?: string;
    assigneeEmails?: string[];
    alertMode?: 'push' | 'alarm' | 'call';
    alarmAckMs?: number;
  }) => {
    const triggers: Array<{
      key: string;
      timeMs: number;
      baseTimeMs: number;
      prefix: string;
      burstStep?: number;
    }> = [];
    const isAlarmMode = params.alertMode === 'alarm' || params.alertMode === 'call';

    if (params.remindersMs.length === 0) {
      triggers.push({
        key: 'due',
        timeMs: params.dueMs,
        baseTimeMs: params.dueMs,
        prefix: '⏰ No horário',
        burstStep: 1,
      });
    } else {
      for (const rMs of params.remindersMs) {
        const diffMin = Math.round((rMs - params.dueMs) / 60000);
        if (Math.abs(diffMin) < 2) {
          triggers.push({
            key: 'due',
            timeMs: rMs,
            baseTimeMs: rMs,
            prefix: '⏰ No horário',
            burstStep: 1,
          });
        } else {
          const prefix =
            diffMin < 0
              ? `🔔 Em ${Math.abs(diffMin)} min`
              : `⚠️ Atrasada (+${diffMin}m)`;
          triggers.push({
            key: `rem_${diffMin}`,
            timeMs: rMs,
            baseTimeMs: rMs,
            prefix,
            burstStep: 1,
          });
        }
      }
    }

    // Rajada Insistente (3 toques: 0 min, +1 min e +2 min) para tarefas da aba Eu em modo Alarme
    if (params.scope === 'individual' && isAlarmMode) {
      const baseTriggers = [...triggers];
      for (const bt of baseTriggers) {
        triggers.push({
          key: `${bt.key}_b2`,
          timeMs: bt.timeMs + 60_000,
          baseTimeMs: bt.timeMs,
          prefix: '📞 Chamada Insistente (2/3)',
          burstStep: 2,
        });
        triggers.push({
          key: `${bt.key}_b3`,
          timeMs: bt.timeMs + 120_000,
          baseTimeMs: bt.timeMs,
          prefix: '🚨 Último Chamado (3/3)',
          burstStep: 3,
        });
      }
    }

    for (const trg of triggers) {
      if (trg.timeMs < triggerWindowStart || trg.timeMs > triggerWindowEnd) continue;

      // Cancela os toques 2/3 e 3/3 SOMENTE se o usuário atendeu/recusou/adiou DEPOIS do disparo inicial
      if (
        isAlarmMode &&
        trg.burstStep &&
        trg.burstStep > 1 &&
        params.alarmAckMs &&
        params.alarmAckMs >= trg.baseTimeMs
      ) {
        continue;
      }

      const minuteBucket = Math.floor(trg.timeMs / 60000);
      const logId = `${params.scope}_${params.taskId}_${trg.key}_${minuteBucket}`;
      const memLogKey = `${projectId}:${logId}`;
      if (sentLogMemoryCache.has(memLogKey)) continue;

      const logRef = fs.doc(`sent_push_logs/${logId}`);
      const existingLog = await logRef.get();
      if (existingLog.exists) {
        sentLogMemoryCache.add(memLogKey);
        continue;
      }

      // Seleciona destinatários que pertencem ao escopo e ainda não concluíram
      const assigneeSet =
        params.assigneeEmails && params.assigneeEmails.length > 0
          ? new Set(params.assigneeEmails.map((e) => e.toLowerCase().trim()))
          : null;
      const candidateUsers = usersWithPush.filter((u) => {
        if (params.scope === 'individual') return u.uid === params.ownerUid;
        if (params.scope === 'store') {
          if (!params.storeCode || u.storeCode !== params.storeCode) return false;
          if (assigneeSet) return Boolean(u.email && assigneeSet.has(u.email));
          return true;
        }
        return Boolean(params.groupId && u.groupId === params.groupId);
      });

      const targetSubs: WebPushType.PushSubscription[] = [];
      for (const u of candidateUsers) {
        if (params.scope !== 'individual') {
          const done = await isUserDoneForTask(u.uid, params.taskId, params.cycleKey);
          if (done) continue;
        }
        targetSubs.push(...u.subs);
      }

      if (targetSubs.length === 0) continue;

      const alarmTitlePrefix =
        trg.burstStep && trg.burstStep > 1
          ? trg.prefix
          : `📞 Alarme (1/3)`;
      const res = await sendWebPushBatch(targetSubs, {
        title: isAlarmMode
          ? `${alarmTitlePrefix} • ${params.scopeLabel}`
          : `${trg.prefix} • ${params.scopeLabel}`,
        body: params.title,
        taskId: params.taskId,
        tab: params.scope,
        forceRead: params.forceRead || trg.key === 'due' || isAlarmMode,
        alertMode: params.alertMode || 'push',
        triggerLabel: `scheduled_${trg.key}`,
      });

      // Remove automaticamente assinaturas expiradas (404/410) de users/{uid}.webPushSubs
      if (res.expiredEndpoints.length > 0) {
        const expiredSet = new Set(res.expiredEndpoints);
        for (const u of candidateUsers) {
          const hadExpired = u.subs.some((s) => expiredSet.has(s.endpoint));
          if (!hadExpired) continue;
          const remaining = u.subs
            .filter((s) => !expiredSet.has(s.endpoint))
            .map((s) => ({
              endpoint: s.endpoint,
              p256dh: s.keys.p256dh,
              auth: s.keys.auth,
            }));
          u.subs = u.subs.filter((s) => !expiredSet.has(s.endpoint));
          fs.doc(`users/${u.uid}`)
            .set({ webPushSubs: remaining }, { merge: true })
            .catch(() => {});
        }
      }

      await logRef.set({
        projectId,
        scope: params.scope,
        taskId: params.taskId,
        triggerKey: trg.key,
        sentCount: res.sentCount,
        failureCount: res.failureCount,
        sentAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      if (sentLogMemoryCache.size > 5000) sentLogMemoryCache.clear();
      sentLogMemoryCache.add(memLogKey);

      notificationsSent += res.sentCount;
      triggersFired++;
    }
  };

  // 2. Carrega tarefas candidatas com cache em RAM de 10 min (invalidação instantânea via /sync-schedule)
  let candidates: CachedTaskCandidate[];
  const cachedTasks = projectTasksCache.get(projectId);
  if (
    cachedTasks &&
    cachedTasks.cycleKey === todayCycleKey &&
    nowMs - cachedTasks.fetchedAt < TASKS_CACHE_TTL_MS
  ) {
    candidates = cachedTasks.items;
  } else {
    candidates = [];

    // 2a. Coleções compartilhadas: ci_tasks, group_tasks, store_tasks
    const sharedDefs: Array<{ col: string; scope: 'ci' | 'group' | 'store' }> = [
      { col: 'ci_tasks', scope: 'ci' },
      { col: 'group_tasks', scope: 'group' },
      { col: 'store_tasks', scope: 'store' },
    ];

    for (const def of sharedDefs) {
      const [snap, recSnap] = await Promise.all([
        fs
          .collection(def.col)
          .where('dueDate', '>=', queryDueStart)
          .where('dueDate', '<=', queryDueEnd)
          .get(),
        fs
          .collection(def.col)
          .where('recurrence.freq', 'in', ['daily', 'weekdays', 'weekly', 'monthly'])
          .get(),
      ]);

      for (const tDoc of snap.docs) {
        const d = tDoc.data();
        if (d.isPerennial === true) continue;
        if (def.scope === 'store' && d.sharedStatus === 'done') continue;
        if (d.recurrence?.freq && d.recurrence.freq !== 'none') continue;
        if (d.notifyEnabled !== true) continue;
        const dueMs = d.dueDate?.toMillis ? d.dueDate.toMillis() : 0;
        if (!dueMs) continue;
        const remindersMs = Array.isArray(d.reminders)
          ? d.reminders
              .map((r: any) => (r?.toMillis ? r.toMillis() : 0))
              .filter((ms: number) => ms > 0)
          : [];
        const scopeLabel =
          def.scope === 'store'
            ? `Loja ${d.storeCode || ''}`.trim()
            : def.scope === 'ci'
            ? `CI • ${d.groupId || 'GGL'}`
            : String(d.groupId || 'GGL');

        const rawAssignees: Array<{ email?: string; nickname?: string }> = Array.isArray(d.assignees)
          ? d.assignees
          : [];
        const assigneeEmails = rawAssignees
          .map((a) => String(a?.email || '').toLowerCase().trim())
          .filter(Boolean);
        const assigneeMentions = rawAssignees
          .map((a) => (a?.nickname ? `@${String(a.nickname).trim()}` : ''))
          .filter(Boolean)
          .join(' ');
        const formattedTitle = assigneeMentions
          ? `${String(d.title || 'Tarefa agendada')} ${assigneeMentions}`
          : String(d.title || 'Tarefa agendada');

        candidates.push({
          scope: def.scope,
          taskId: tDoc.id,
          title: formattedTitle,
          dueMs,
          remindersMs,
          forceRead: Boolean(d.forceRead),
          groupId: String(d.groupId || ''),
          storeCode: String(d.storeCode || ''),
          scopeLabel,
          assigneeEmails:
            def.scope === 'store' && assigneeEmails.length > 0 ? assigneeEmails : undefined,
        });
      }

      for (const tDoc of recSnap.docs) {
        const d = tDoc.data();
        if (d.isPerennial === true || d.notifyEnabled !== true) continue;
        if (
          def.scope === 'store' &&
          Array.isArray(d.sharedCompletedCycles) &&
          d.sharedCompletedCycles.includes(todayCycleKey)
        ) {
          continue;
        }
        const baseDueMs = d.dueDate?.toMillis ? d.dueDate.toMillis() : 0;
        if (!baseDueMs) continue;
        const projected = projectRecurringForToday(baseDueMs, d.recurrence);
        if (!projected) continue;

        const rawRemindersMs = Array.isArray(d.reminders)
          ? d.reminders
              .map((r: any) => (r?.toMillis ? r.toMillis() : 0))
              .filter((ms: number) => ms > 0)
          : [];
        const projectedRemindersMs = rawRemindersMs.map(
          (rMs: number) => projected.projectedDueMs + (rMs - baseDueMs)
        );
        const scopeLabel =
          def.scope === 'store'
            ? `Loja ${d.storeCode || ''}`.trim()
            : def.scope === 'ci'
            ? `CI • ${d.groupId || 'GGL'}`
            : String(d.groupId || 'GGL');

        const rawRecAssignees: Array<{ email?: string; nickname?: string }> = Array.isArray(
          d.assignees
        )
          ? d.assignees
          : [];
        const recAssigneeEmails = rawRecAssignees
          .map((a) => String(a?.email || '').toLowerCase().trim())
          .filter(Boolean);
        const recAssigneeMentions = rawRecAssignees
          .map((a) => (a?.nickname ? `@${String(a.nickname).trim()}` : ''))
          .filter(Boolean)
          .join(' ');
        const formattedRecTitle = recAssigneeMentions
          ? `${String(d.title || 'Tarefa recorrente')} ${recAssigneeMentions}`
          : String(d.title || 'Tarefa recorrente');

        candidates.push({
          scope: def.scope,
          taskId: tDoc.id,
          title: formattedRecTitle,
          dueMs: projected.projectedDueMs,
          remindersMs: projectedRemindersMs,
          forceRead: Boolean(d.forceRead),
          groupId: String(d.groupId || ''),
          storeCode: String(d.storeCode || ''),
          scopeLabel,
          cycleKey: todayCycleKey,
          assigneeEmails:
            def.scope === 'store' && recAssigneeEmails.length > 0 ? recAssigneeEmails : undefined,
        });
      }
    }

    // 2b. Tarefas individuais (Eu) dos usuários com Push ativo
    for (const u of usersWithPush) {
      const [indSnap, indRecSnap] = await Promise.all([
        fs
          .collection(`users/${u.uid}/individual_tasks`)
          .where('dueDate', '>=', queryDueStart)
          .where('dueDate', '<=', queryDueEnd)
          .get(),
        fs
          .collection(`users/${u.uid}/individual_tasks`)
          .where('recurrence.freq', 'in', ['daily', 'weekdays', 'weekly', 'monthly'])
          .get(),
      ]);

      for (const tDoc of indSnap.docs) {
        const d = tDoc.data();
        if (d.isPerennial === true || d.status === 'done') continue;
        if (d.recurrence?.freq && d.recurrence.freq !== 'none') continue;
        if (d.notifyEnabled !== true) continue;
        const dueMs = d.dueDate?.toMillis ? d.dueDate.toMillis() : 0;
        if (!dueMs) continue;
        const remindersMs = Array.isArray(d.reminders)
          ? d.reminders
              .map((r: any) => (r?.toMillis ? r.toMillis() : 0))
              .filter((ms: number) => ms > 0)
          : [];

        candidates.push({
          scope: 'individual',
          taskId: tDoc.id,
          title: String(d.title || 'Lembrete pessoal'),
          dueMs,
          remindersMs,
          forceRead: false,
          ownerUid: u.uid,
          scopeLabel: 'Minha Agenda (Eu)',
          alertMode: d.alertMode === 'alarm' || d.alertMode === 'call' ? d.alertMode : 'push',
          alarmAckMs: d.alarmAckAt?.toMillis ? d.alarmAckAt.toMillis() : 0,
        });
      }

      for (const tDoc of indRecSnap.docs) {
        const d = tDoc.data();
        if (d.isPerennial === true || d.notifyEnabled !== true) continue;
        if (Array.isArray(d.completedCycles) && d.completedCycles.includes(todayCycleKey)) continue;
        const baseDueMs = d.dueDate?.toMillis ? d.dueDate.toMillis() : 0;
        if (!baseDueMs) continue;
        const projected = projectRecurringForToday(baseDueMs, d.recurrence);
        if (!projected) continue;

        const rawRemindersMs = Array.isArray(d.reminders)
          ? d.reminders
              .map((r: any) => (r?.toMillis ? r.toMillis() : 0))
              .filter((ms: number) => ms > 0)
          : [];
        const projectedRemindersMs = rawRemindersMs.map(
          (rMs: number) => projected.projectedDueMs + (rMs - baseDueMs)
        );

        candidates.push({
          scope: 'individual',
          taskId: tDoc.id,
          title: String(d.title || 'Lembrete recorrente'),
          dueMs: projected.projectedDueMs,
          remindersMs: projectedRemindersMs,
          forceRead: false,
          ownerUid: u.uid,
          scopeLabel: 'Minha Agenda (Eu)',
          cycleKey: todayCycleKey,
          alertMode: d.alertMode === 'alarm' || d.alertMode === 'call' ? d.alertMode : 'push',
          alarmAckMs: d.alarmAckAt?.toMillis ? d.alarmAckAt.toMillis() : 0,
        });
      }
    }

    projectTasksCache.set(projectId, {
      fetchedAt: nowMs,
      cycleKey: todayCycleKey,
      items: candidates,
    });
  }

  for (const item of candidates) {
    await evaluateTaskTriggers(item);
  }

  return {
    projectId,
    subscribedUsers: usersWithPush.length,
    triggersFired,
    notificationsSent,
  };
}

/**
 * POST /api/notifications/cron-check
 * Chamado a cada 1 minuto pelo Google Cloud Scheduler para disparar notificações agendadas.
 */
notificationsRouter.post('/cron-check', async (req, res) => {
  if (CRON_SECRET) {
    const provided = String(req.headers['x-cron-secret'] || '');
    if (provided !== CRON_SECRET) {
      res.status(401).json({ success: false, error: 'Unauthorized cron caller' });
      return;
    }
  }

  if (!vapidConfigured) {
    res.status(503).json({ success: false, error: 'VAPID não configurado' });
    return;
  }

  const results: any[] = [];
  for (const proj of MONITORED_PROJECTS) {
    try {
      const r = await processScheduledPushesForProject(proj);
      results.push(r);
    } catch (err: any) {
      console.error(`[CronCheck ${proj} Error]:`, err?.message);
      results.push({ projectId: proj, error: err?.message || 'failed' });
    }
  }

  res.json({
    success: true,
    checkedAt: new Date().toISOString(),
    results,
  });
});
