import {
  collection,
  collectionGroup,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { DisplayTask } from '../types';

export interface AuditPersonItem {
  email: string;
  uid?: string;
  name: string;
  chapa: string;
  jobTitle: string;
  storeCode: string;
  storeName: string;
  isAware: boolean;
  readAt: Date | null;
  status: 'pending' | 'done' | 'rescheduled';
}

export interface AuditStoreItem {
  storeCode: string;
  storeName: string;
  label: string; // ex.: "730 São José dos Pinhais"
  totalPeople: number;
  awarePeople: number;
  isAware: boolean; // true se >= 1 representante da loja confirmou ciência
  latestReadAt: Date | null;
  awareNames: string[];
}

export interface TaskAuditReport {
  scope: 'ci' | 'group' | 'store';
  scopeLabel: string;
  people: AuditPersonItem[];
  stores: AuditStoreItem[];
  totalPeople: number;
  awarePeopleCount: number;
  pendingPeopleCount: number;
  totalStores: number;
  awareStoresCount: number;
  pendingStoresCount: number;
  fetchedAt: Date;
}

interface CachedMember {
  email: string;
  name: string;
  chapa: string;
  jobTitle: string;
  groupId: string;
  hasGroupAccess: boolean;
  storeCode: string;
  storeName: string;
  active: boolean;
}

interface CachedStore {
  code: string;
  name: string;
  groupId: string;
  active: boolean;
}

// Cache leve em memória (10 minutos) para evitar reler authorized_users e stores a cada auditoria
const CACHE_TTL_MS = 10 * 60 * 1000;
const membersCache = new Map<string, { ts: number; items: CachedMember[] }>();
const storesCache = new Map<string, { ts: number; items: CachedStore[] }>();

async function getScopeMembers(
  scope: 'ci' | 'group' | 'store',
  groupId: string,
  storeCode: string,
  forceRefresh = false
): Promise<CachedMember[]> {
  const key = scope === 'store' ? `store:${storeCode}` : `group:${groupId}`;
  const cached = membersCache.get(key);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  const q =
    scope === 'store'
      ? query(
          collection(db, 'authorized_users'),
          where('storeCode', '==', storeCode)
        )
      : query(
          collection(db, 'authorized_users'),
          where('groupId', '==', groupId)
        );

  const snap = await getDocs(q);
  const items: CachedMember[] = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data();
    if (d.active === false) return;
    items.push({
      email: (d.email || docSnap.id || '').toLowerCase().trim(),
      name: d.nickname || d.name || d.displayName || docSnap.id,
      chapa: d.chapa || '',
      jobTitle: d.jobTitle || '',
      groupId: d.groupId || '',
      hasGroupAccess: d.hasGroupAccess !== false,
      storeCode: d.storeCode || '',
      storeName: d.storeName || '',
      active: d.active !== false,
    });
  });

  membersCache.set(key, { ts: Date.now(), items });
  return items;
}

async function getGroupStores(
  groupId: string,
  forceRefresh = false
): Promise<CachedStore[]> {
  if (!groupId) return [];
  const cached = storesCache.get(groupId);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  const q = query(collection(db, 'stores'), where('groupId', '==', groupId));
  const snap = await getDocs(q);
  const items: CachedStore[] = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data();
    if (d.active === false) return;
    items.push({
      code: String(d.code || docSnap.id || '').trim(),
      name: String(d.name || '').trim(),
      groupId: String(d.groupId || ''),
      active: d.active !== false,
    });
  });

  items.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
  storesCache.set(groupId, { ts: Date.now(), items });
  return items;
}

function buildStoreLabel(code: string, name: string): string {
  const cleanCode = code.trim();
  const cleanName = name.trim();
  if (!cleanCode) return cleanName || 'Regional / Sem loja';
  if (!cleanName) return `Loja ${cleanCode}`;
  // Evita duplicar o código caso storeName já comece com o número (ex.: "730 São José dos Pinhais")
  if (cleanName.startsWith(cleanCode)) return cleanName;
  return `${cleanCode} ${cleanName}`;
}

export async function fetchTaskAuditReport(
  task: DisplayTask,
  fallbackGroupId: string,
  fallbackStoreCode: string,
  forceRefresh = false
): Promise<TaskAuditReport> {
  const scope: 'ci' | 'group' | 'store' =
    task.source === 'store' ? 'store' : task.source === 'ci' ? 'ci' : 'group';
  const groupId = task.groupId || fallbackGroupId || '';
  const storeCode = task.storeCode || fallbackStoreCode || '';

  const [rawMembers, groupStores, overridesSnap] = await Promise.all([
    getScopeMembers(scope, groupId, storeCode, forceRefresh),
    scope === 'store' ? Promise.resolve([]) : getGroupStores(groupId, forceRefresh),
    getDocs(
      query(collectionGroup(db, 'task_overrides'), where('taskId', '==', task.id))
    ),
  ]);

  // Indexa interações por e-mail (normalizado)
  const overridesByEmail = new Map<
    string,
    {
      uid: string;
      email: string;
      name: string;
      chapa: string;
      readAt: Date | null;
      status: 'pending' | 'done' | 'rescheduled';
    }
  >();

  overridesSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const email = String(d.userEmail || '').toLowerCase().trim();
    const readAt = d.readAt?.toDate ? d.readAt.toDate() : null;
    const status =
      d.status === 'done' || d.status === 'rescheduled' ? d.status : 'pending';
    const key = email || String(d.uid || docSnap.id);
    const existing = overridesByEmail.get(key);
    // Preserva o registro com readAt preenchido caso haja duplicidade improvável
    if (!existing || (readAt && !existing.readAt)) {
      overridesByEmail.set(key, {
        uid: d.uid || '',
        email,
        name: d.userName || email || 'Colaborador',
        chapa: d.userChapa || '',
        readAt,
        status,
      });
    }
  });

  // Filtra impactados conforme o escopo da tarefa
  const creatorEmail = (task.createdByEmail || '').toLowerCase().trim();
  const assigneeEmailSet =
    scope === 'store' && task.assignees && task.assignees.length > 0
      ? new Set(task.assignees.map((a) => a.email.toLowerCase().trim()))
      : null;

  const impactedMembers = rawMembers.filter((m) => {
    if (scope === 'group') return m.hasGroupAccess;
    if (assigneeEmailSet) {
      return assigneeEmailSet.has(m.email) || (Boolean(creatorEmail) && m.email === creatorEmail);
    }
    return true;
  });

  const storeNameByCode = new Map<string, string>();
  for (const st of groupStores) {
    storeNameByCode.set(st.code, st.name);
  }

  const seenEmails = new Set<string>();
  const people: AuditPersonItem[] = [];

  for (const m of impactedMembers) {
    seenEmails.add(m.email);
    const ov = overridesByEmail.get(m.email);
    const isCreatorMember = Boolean(creatorEmail && m.email === creatorEmail);
    const resolvedReadAt = ov?.readAt || (isCreatorMember ? task.createdAt || new Date() : null);
    const resolvedStoreName =
      m.storeName || (m.storeCode ? storeNameByCode.get(m.storeCode) || '' : '');
    people.push({
      email: m.email,
      uid: ov?.uid,
      name: m.name || ov?.name || m.email,
      chapa: m.chapa || ov?.chapa || '',
      jobTitle: m.jobTitle || '',
      storeCode: m.storeCode || '',
      storeName: resolvedStoreName,
      isAware: Boolean(resolvedReadAt),
      readAt: resolvedReadAt,
      status: ov?.status || 'pending',
    });
  }

  // Inclui eventualmente alguém que deu ciência mas cujo email não estava no filtro (ex.: Master de fora da loja)
  overridesByEmail.forEach((ov, key) => {
    if (ov.email && seenEmails.has(ov.email)) return;
    if (!ov.readAt) return;
    // Garante isolamento: se for tarefa de loja, só adiciona se já não temos
    if (scope === 'store') return;
    people.push({
      email: ov.email || key,
      uid: ov.uid,
      name: ov.name,
      chapa: ov.chapa,
      jobTitle: '',
      storeCode: '',
      storeName: '',
      isAware: true,
      readAt: ov.readAt,
      status: ov.status,
    });
  });

  people.sort((a, b) => {
    if (a.storeCode !== b.storeCode) {
      return a.storeCode.localeCompare(b.storeCode, 'pt-BR', { numeric: true });
    }
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  // Agrupamento por Lojas (para CI's e GGL)
  const storeMap = new Map<string, AuditStoreItem>();

  if (scope !== 'store') {
    for (const st of groupStores) {
      storeMap.set(st.code, {
        storeCode: st.code,
        storeName: st.name,
        label: buildStoreLabel(st.code, st.name),
        totalPeople: 0,
        awarePeople: 0,
        isAware: false,
        latestReadAt: null,
        awareNames: [],
      });
    }

    for (const p of people) {
      if (!p.storeCode) continue;
      let item = storeMap.get(p.storeCode);
      if (!item) {
        item = {
          storeCode: p.storeCode,
          storeName: p.storeName,
          label: buildStoreLabel(p.storeCode, p.storeName),
          totalPeople: 0,
          awarePeople: 0,
          isAware: false,
          latestReadAt: null,
          awareNames: [],
        };
        storeMap.set(p.storeCode, item);
      }
      item.totalPeople += 1;
      if (p.isAware) {
        item.awarePeople += 1;
        item.isAware = true; // Critério aprovado: >= 1 representante da loja
        item.awareNames.push(p.name);
        if (
          p.readAt &&
          (!item.latestReadAt || p.readAt.getTime() > item.latestReadAt.getTime())
        ) {
          item.latestReadAt = p.readAt;
        }
      }
    }
  }

  const stores = Array.from(storeMap.values()).sort((a, b) =>
    a.storeCode.localeCompare(b.storeCode, 'pt-BR', { numeric: true })
  );

  const awarePeopleCount = people.filter((p) => p.isAware).length;
  const awareStoresCount = stores.filter((s) => s.isAware).length;

  const scopeLabel =
    scope === 'store'
      ? `Loja ${storeCode}`
      : scope === 'ci'
      ? `CI • ${groupId || 'GGL'}`
      : groupId || 'GGL';

  return {
    scope,
    scopeLabel,
    people,
    stores,
    totalPeople: people.length,
    awarePeopleCount,
    pendingPeopleCount: people.length - awarePeopleCount,
    totalStores: stores.length,
    awareStoresCount,
    pendingStoresCount: stores.length - awareStoresCount,
    fetchedAt: new Date(),
  };
}

export function formatAuditShareText(
  task: DisplayTask,
  report: TaskAuditReport,
  viewMode: 'stores' | 'people',
  filter: 'pending' | 'aware'
): string {
  const isPending = filter === 'pending';
  const headerTitle = isPending
    ? `📋 *Pendência de Ciência — ${report.scopeLabel}*`
    : `✅ *Ciência Confirmada — ${report.scopeLabel}*`;

  if (viewMode === 'stores' && report.scope !== 'store') {
    const filtered = report.stores.filter((s) => (isPending ? !s.isAware : s.isAware));
    const lines = filtered.map((s) => `• ${s.label}`);
    const summary = `${report.awareStoresCount}/${report.totalStores} lojas cientes (${report.pendingStoresCount} pendentes)`;
    const sectionTitle = isPending
      ? '*Ainda NÃO deram ciência:*'
      : '*Já deram ciência:*';

    return [
      headerTitle,
      `*Comunicado:* ${task.title}`,
      `*Resumo:* ${summary}`,
      '',
      sectionTitle,
      ...(lines.length > 0 ? lines : ['• Nenhum registro nesta lista.']),
    ].join('\n');
  }

  const filtered = report.people.filter((p) => (isPending ? !p.isAware : p.isAware));
  const lines = filtered.map((p) => {
    const storeSuffix =
      report.scope !== 'store' && p.storeCode
        ? ` — ${buildStoreLabel(p.storeCode, p.storeName)}`
        : '';
    const chapaPrefix = p.chapa ? `${p.chapa} ` : '';
    return `• ${chapaPrefix}${p.name}${storeSuffix}`;
  });
  const summary = `${report.awarePeopleCount}/${report.totalPeople} colaboradores cientes (${report.pendingPeopleCount} pendentes)`;
  const sectionTitle = isPending
    ? '*Ainda NÃO deram ciência:*'
    : '*Já deram ciência:*';

  return [
    headerTitle,
    `*Comunicado:* ${task.title}`,
    `*Resumo:* ${summary}`,
    '',
    sectionTitle,
    ...(lines.length > 0 ? lines : ['• Nenhum registro nesta lista.']),
  ].join('\n');
}
