import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { auth, db } from './firebase';

const CLOUD_RUN_BASE = (import.meta.env.VITE_CLOUD_RUN_URL || '').replace(/\/$/, '');
const ENV_VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();

export interface StoredWebPushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type WebPushStatus =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported'
  | 'ios-needs-install';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as any).standalone)
  );
}

export function getWebPushStatus(): WebPushStatus {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIosDevice() && !isStandalonePwa()) {
    return 'ios-needs-install';
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'default';
}

async function resolveVapidPublicKey(): Promise<string | null> {
  if (ENV_VAPID_PUBLIC_KEY) return ENV_VAPID_PUBLIC_KEY;
  if (!CLOUD_RUN_BASE) return null;
  try {
    const res = await fetch(`${CLOUD_RUN_BASE}/api/notifications/vapid-public-key`);
    if (!res.ok) return null;
    const json = await res.json();
    return typeof json.publicKey === 'string' && json.publicKey ? json.publicKey : null;
  } catch {
    return null;
  }
}

function serializeSubscription(sub: PushSubscription): StoredWebPushSub | null {
  const json = sub.toJSON();
  const endpoint = json.endpoint || '';
  const p256dh = json.keys?.p256dh || '';
  const authKey = json.keys?.auth || '';
  if (!endpoint || !p256dh || !authKey) return null;
  return { endpoint, p256dh, auth: authKey };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`Tempo esgotado em: ${label}`)), ms)
    ),
  ]);
}

async function persistSubscriptionToUser(uid: string, subObj: StoredWebPushSub): Promise<void> {
  const userRef = doc(db, 'users', uid);
  let currentSubs: StoredWebPushSub[] = [];
  try {
    const snap = await withTimeout(getDoc(userRef), 3000, 'leitura de perfil');
    if (snap.exists() && Array.isArray(snap.data().webPushSubs)) {
      currentSubs = snap.data().webPushSubs.filter(
        (s: any) => s && typeof s.endpoint === 'string' && s.endpoint !== subObj.endpoint
      );
    }
  } catch {
    // Segue apenas com a nova assinatura
  }
  const updatedSubs = [subObj, ...currentSubs].slice(0, 5);
  const writePromise = setDoc(
    userRef,
    {
      webPushSubs: updatedSubs,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  // Com cache persistente do Firestore (PWA), aguarda até 2.5s pelo ACK e conclui otimisticamente
  await Promise.race([writePromise, new Promise((r) => setTimeout(r, 2500))]);
  writePromise.catch((err) => console.warn('[WebPush Save Sync]:', err));
}

/**
 * Solicita permissão de notificação, inscreve o dispositivo no PushManager do SW unificado
 * e salva a assinatura Web Push em /users/{uid}.webPushSubs.
 */
export async function subscribeUserToWebPush(
  uid: string
): Promise<{ ok: boolean; status: WebPushStatus; subscription?: StoredWebPushSub; message?: string }> {
  const status = getWebPushStatus();
  if (status === 'ios-needs-install') {
    return {
      ok: false,
      status,
      message:
        'No iPhone, toque em Compartilhar (↑) → "Adicionar à Tela de Início" e abra pelo ícone instalado para ativar notificações.',
    };
  }
  if (status === 'unsupported') {
    return {
      ok: false,
      status,
      message: 'Este navegador não suporta notificações Web Push.',
    };
  }

  let permission: NotificationPermission | 'timeout' = Notification.permission;
  if (permission === 'default') {
    try {
      // No Samsung Internet WebAPK, Notification.requestPermission() pode travar mesmo com permissão ativa no Android.
      // Se der timeout em 4s, seguimos direto para pushManager.subscribe() para aproveitar a permissão nativa do SO.
      permission = await withTimeout(Notification.requestPermission(), 4000, 'permissão');
    } catch {
      permission = 'timeout';
    }
  }

  if (permission === 'denied') {
    return {
      ok: false,
      status: 'denied',
      message:
        'Permissão de notificações bloqueada. Libere nas configurações do navegador ou do celular.',
    };
  }

  const vapidKey = await resolveVapidPublicKey();
  if (!vapidKey) {
    return { ok: false, status: 'unsupported', message: 'Chave VAPID indisponível.' };
  }

  try {
    let registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((resolve) =>
        setTimeout(() => resolve(registration!), 5000)
      ),
    ]);

    const appServerKey = urlBase64ToUint8Array(vapidKey);
    let subscription = await readyReg.pushManager.getSubscription();

    // Se existir assinatura antiga (ex: chave FCM anterior), tenta renovar com a chave VAPID atual
    if (subscription) {
      const existingKey = subscription.options?.applicationServerKey;
      if (existingKey) {
        const existingBytes = new Uint8Array(existingKey);
        const sameKey =
          existingBytes.length === appServerKey.length &&
          existingBytes.every((b, idx) => b === appServerKey[idx]);
        if (!sameKey) {
          await subscription.unsubscribe().catch(() => {});
          subscription = null;
        }
      }
    }

    if (!subscription) {
      subscription = await withTimeout(
        readyReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        }),
        10000,
        'inscrição Push do navegador'
      );
    }

    const serialized = serializeSubscription(subscription);
    if (!serialized) {
      return { ok: false, status: 'default', message: 'Falha ao ler chaves da assinatura Push.' };
    }

    await persistSubscriptionToUser(uid, serialized);
    return { ok: true, status: 'granted', subscription: serialized };
  } catch (err: any) {
    console.warn('[WebPush Subscribe Error]:', err);
    const isSamsung = /SamsungBrowser/i.test(navigator.userAgent);
    return {
      ok: false,
      status: 'default',
      message: isSamsung
        ? 'O Samsung Internet bloqueou o Push neste WebAPK. Instale ou abra pelo Google Chrome para receber notificações em 2º plano.'
        : err?.message || 'Não foi possível registrar este dispositivo para Push.',
    };
  }
}

export async function unsubscribeDeviceWebPush(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      regs.map(async (reg) => {
        try {
          const sub = await reg.pushManager?.getSubscription();
          if (sub) await sub.unsubscribe();
        } catch {
          // ignora erro pontual
        }
      })
    );
  } catch {
    // ignora
  }
}

/**
 * Sincroniza silenciosamente a assinatura do dispositivo quando a permissão já foi concedida.
 */
export async function syncExistingWebPushSubscription(uid: string): Promise<boolean> {
  if (getWebPushStatus() !== 'granted') return false;
  try {
    const res = await subscribeUserToWebPush(uid);
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Avisa o Cloud Run (fire-and-forget) para atualizar o cache de agendamentos imediatamente
 * quando uma tarefa com Push/Alarme é criada, editada, adiada ou confirmada.
 */
export async function notifyScheduleChanged(refreshUsers = false): Promise<void> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken || !CLOUD_RUN_BASE) return;
    await fetch(`${CLOUD_RUN_BASE}/api/notifications/sync-schedule`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ refreshUsers }),
    });
  } catch {
    // silencioso
  }
}

/**
 * Envia uma notificação Web Push real de teste para o próprio dispositivo atual.
 */
export async function sendSelfTestWebPush(uid: string): Promise<{ ok: boolean; message: string }> {
  const subRes = await subscribeUserToWebPush(uid);
  if (!subRes.ok || !subRes.subscription) {
    return {
      ok: false,
      message: subRes.message || 'Ative as notificações primeiro.',
    };
  }

  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken || !CLOUD_RUN_BASE) {
    return { ok: false, message: 'Sessão indisponível para envio de teste.' };
  }

  const res = await fetch(`${CLOUD_RUN_BASE}/api/notifications/test`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ subscription: subRes.subscription }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    return {
      ok: false,
      message: data.error || 'Falha ao disparar notificação de teste.',
    };
  }

  return {
    ok: true,
    message: 'Notificação de teste enviada! Ela chegará mesmo se você minimizar ou fechar o app.',
  };
}

/**
 * Coleta as assinaturas Web Push da equipe (GGL ou Loja) e dispara via Cloud Run.
 */
export async function dispatchWebPushToScope(params: {
  scope: 'ci' | 'group' | 'store';
  groupId: string;
  storeCode?: string;
  assigneeEmails?: string[];
  title: string;
  body: string;
  taskId?: string;
  forceRead?: boolean;
  triggerLabel?: string;
}): Promise<{ sentCount: number; totalDevices: number }> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken || !CLOUD_RUN_BASE) {
    return { sentCount: 0, totalDevices: 0 };
  }

  try {
    const targetQuery =
      params.scope === 'store' && params.storeCode
        ? query(collection(db, 'users'), where('storeCode', '==', params.storeCode))
        : query(collection(db, 'users'), where('groupId', '==', params.groupId));

    const wlQuery =
      params.scope === 'store' && params.storeCode
        ? query(collection(db, 'authorized_users'), where('storeCode', '==', params.storeCode))
        : query(collection(db, 'authorized_users'), where('groupId', '==', params.groupId));

    const [snap, wlSnap] = await Promise.all([
      getDocs(targetQuery),
      getDocs(wlQuery).catch(() => null),
    ]);

    const activeEmails = new Set<string>();
    if (wlSnap) {
      wlSnap.forEach((aDoc) => {
        const ad = aDoc.data();
        if (ad.active === true) {
          const em = String(ad.email || aDoc.id || '').toLowerCase().trim();
          if (em) activeEmails.add(em);
        }
      });
    }

    const assigneeFilterSet =
      params.assigneeEmails && params.assigneeEmails.length > 0
        ? new Set(params.assigneeEmails.map((e) => e.toLowerCase().trim()).filter(Boolean))
        : null;

    const subscriptions: StoredWebPushSub[] = [];
    snap.forEach((uDoc) => {
      const uData = uDoc.data();
      const email = String(uData.email || '').toLowerCase().trim();
      if (wlSnap && (!email || !activeEmails.has(email))) {
        return;
      }
      if (assigneeFilterSet && (!email || !assigneeFilterSet.has(email))) {
        return;
      }
      const subs = uData.webPushSubs;
      if (Array.isArray(subs)) {
        for (const s of subs) {
          if (s && typeof s.endpoint === 'string' && s.p256dh && s.auth) {
            subscriptions.push({
              endpoint: s.endpoint,
              p256dh: s.p256dh,
              auth: s.auth,
            });
          }
        }
      }
    });

    if (subscriptions.length === 0) {
      return { sentCount: 0, totalDevices: 0 };
    }

    const res = await fetch(`${CLOUD_RUN_BASE}/api/notifications/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        subscriptions,
        title: params.title,
        body: params.body,
        taskId: params.taskId || '',
        tab: params.scope,
        forceRead: Boolean(params.forceRead),
        triggerLabel: params.triggerLabel || 'task_created',
      }),
    });

    const data = await res.json().catch(() => ({}));
    return {
      sentCount: Number(data.sentCount || 0),
      totalDevices: subscriptions.length,
    };
  } catch (err) {
    console.warn('[WebPush Scope Dispatch Info]:', err);
    return { sentCount: 0, totalDevices: 0 };
  }
}

export function updateAppBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  try {
    if (count > 0 && typeof (navigator as any).setAppBadge === 'function') {
      (navigator as any).setAppBadge(count).catch(() => {});
    } else if (typeof (navigator as any).clearAppBadge === 'function') {
      (navigator as any).clearAppBadge().catch(() => {});
    }
  } catch {
    // Ignora navegadores sem App Badging API
  }
}
