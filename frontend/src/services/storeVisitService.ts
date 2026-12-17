import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import {
  StoreVisit,
  StructuralChecklistItem,
  UserProfile,
  VisitCommitmentItem,
  VisitProfileType,
} from '../types';

export const DEFAULT_STRUCTURAL_QUESTIONS: Array<{ id: string; question: string }> = [
  {
    id: 'vendas_geral',
    question: 'Como está o resultado de venda geral da loja?',
  },
  {
    id: 'limpeza_loja',
    question: 'Limpeza geral da loja (salão, provadores, banheiros e fachada)',
  },
  {
    id: 'organizacao_area_vendas',
    question: 'Organização dos produtos na área de vendas',
  },
  {
    id: 'organizacao_pontos_focais',
    question: 'Organização e pontos focais (vitrines, mesas e destaques)',
  },
];

export function createDefaultStructuralChecklist(): StructuralChecklistItem[] {
  return DEFAULT_STRUCTURAL_QUESTIONS.map((q) => ({
    id: q.id,
    question: q.question,
    answer: '',
    status: '',
  }));
}

export function buildStoreManagerEmail(storeCode: string): string {
  const digits = String(storeCode || '').replace(/\D/g, '');
  if (!digits) return '';
  return `ger${digits}@pernambucanas.com.br`;
}

export function buildStoreDisplayLabel(storeCode: string, storeName: string): string {
  const c = String(storeCode || '').trim();
  const n = String(storeName || '').trim();
  if (!c) return n || 'Loja';
  if (!n) return `Loja ${c}`;
  if (n.startsWith(c)) return n;
  return `${c} ${n}`;
}

export async function fetchStoreVisits(
  storeCode: string,
  ownerUid?: string
): Promise<StoreVisit[]> {
  if (!storeCode) return [];
  // Para perfis regionais (Diretor Regional / VM - Regional), isola estritamente pelas visitas do próprio autor
  // (sem orderBy composto para não exigir índice composto; ordenamos localmente por visitDate desc)
  const q = ownerUid
    ? query(
        collection(db, 'store_visits'),
        where('storeCode', '==', storeCode),
        where('createdBy', '==', ownerUid)
      )
    : query(
        collection(db, 'store_visits'),
        where('storeCode', '==', storeCode),
        orderBy('visitDate', 'desc')
      );
  const snap = await getDocs(q);
  const items: StoreVisit[] = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data();
    const visitDate = d.visitDate?.toDate ? d.visitDate.toDate() : new Date();
    const createdAt = d.createdAt?.toDate ? d.createdAt.toDate() : visitDate;
    const updatedAt = d.updatedAt?.toDate ? d.updatedAt.toDate() : null;
    items.push({
      id: docSnap.id,
      storeCode: String(d.storeCode || storeCode),
      storeName: String(d.storeName || ''),
      groupId: String(d.groupId || ''),
      visitProfileType: d.visitProfileType === 'vm' ? 'vm' : 'director',
      visitDate,
      freeNotes: String(d.freeNotes || ''),
      structuralChecklist:
        Array.isArray(d.structuralChecklist) && d.structuralChecklist.length > 0
          ? d.structuralChecklist.map((item: any, idx: number) => ({
              id: String(item.id || `q_${idx}`),
              question: String(item.question || ''),
              answer: String(item.answer || ''),
              status:
                item.status === 'ok' ||
                item.status === 'atencao' ||
                item.status === 'critico'
                  ? item.status
                  : '',
            }))
          : createDefaultStructuralChecklist(),
      commitments: Array.isArray(d.commitments)
        ? d.commitments.map((c: any, idx: number) => ({
            id: String(c.id || `c_${idx}`),
            text: String(c.text || ''),
            done: Boolean(c.done),
            createdAt: String(c.createdAt || createdAt.toISOString()),
            doneAt: c.doneAt ? String(c.doneAt) : null,
          }))
        : [],
      createdBy: String(d.createdBy || ''),
      createdByName: String(d.createdByName || ''),
      createdByEmail: String(d.createdByEmail || ''),
      createdAt,
      updatedAt,
    });
  });
  items.sort((a, b) => b.visitDate.getTime() - a.visitDate.getTime());
  return items;
}

export async function createStoreVisit(
  storeCode: string,
  storeName: string,
  groupId: string,
  profile: UserProfile,
  visitProfileType: VisitProfileType = 'director'
): Promise<StoreVisit> {
  const now = new Date();
  const structuralChecklist = createDefaultStructuralChecklist();
  const payload = {
    storeCode,
    storeName,
    groupId,
    visitProfileType,
    visitDate: Timestamp.fromDate(now),
    freeNotes: '',
    structuralChecklist,
    commitments: [] as VisitCommitmentItem[],
    createdBy: profile.uid,
    createdByName: profile.nickname || profile.name || profile.email,
    createdByEmail: profile.email.toLowerCase(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const ref = await addDoc(collection(db, 'store_visits'), payload);
  return {
    id: ref.id,
    storeCode,
    storeName,
    groupId,
    visitProfileType,
    visitDate: now,
    freeNotes: '',
    structuralChecklist,
    commitments: [],
    createdBy: profile.uid,
    createdByName: payload.createdByName,
    createdByEmail: payload.createdByEmail,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateStoreVisit(
  visitId: string,
  patch: {
    freeNotes?: string;
    structuralChecklist?: StructuralChecklistItem[];
    commitments?: VisitCommitmentItem[];
    visitDate?: Date;
  }
): Promise<void> {
  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.freeNotes !== undefined) {
    updatePayload.freeNotes = patch.freeNotes.slice(0, 20000);
  }
  if (patch.structuralChecklist !== undefined) {
    updatePayload.structuralChecklist = patch.structuralChecklist.slice(0, 30);
  }
  if (patch.commitments !== undefined) {
    updatePayload.commitments = patch.commitments.slice(0, 50);
  }
  if (patch.visitDate !== undefined) {
    updatePayload.visitDate = Timestamp.fromDate(patch.visitDate);
  }
  await updateDoc(doc(db, 'store_visits', visitId), updatePayload);
}

export async function deleteStoreVisit(visitId: string): Promise<void> {
  await deleteDoc(doc(db, 'store_visits', visitId));
}

export function formatStoreVisitReportText(visit: StoreVisit): string {
  const storeLabel = buildStoreDisplayLabel(visit.storeCode, visit.storeName);
  const dateStr = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(visit.visitDate);

  const lines: string[] = [
    `📋 *Relatório de Visita Regional — ${storeLabel}*`,
    `📅 *Data/Hora:* ${dateStr}`,
    `👤 *Regional:* ${visit.createdByName || visit.createdByEmail}`,
    '',
  ];

  const notes = visit.freeNotes.trim();
  if (notes) {
    lines.push('📝 *1. Checklist — Relato da Visita*');
    lines.push(notes);
    lines.push('');
  }

  const answeredStructural = visit.structuralChecklist.filter(
    (item) => item.answer.trim() || item.status
  );
  if (answeredStructural.length > 0) {
    lines.push('🏪 *2. Checklist Estrutural*');
    const statusMap: Record<string, string> = {
      ok: '✅ OK',
      atencao: '⚠️ Atenção',
      critico: '🔴 Crítico',
    };
    for (const item of answeredStructural) {
      const badge = item.status ? ` [${statusMap[item.status] || item.status}]` : '';
      lines.push(`• *${item.question}*${badge}`);
      if (item.answer.trim()) {
        lines.push(`  ${item.answer.trim()}`);
      }
    }
    lines.push('');
  }

  if (visit.commitments.length > 0) {
    const doneCount = visit.commitments.filter((c) => c.done).length;
    lines.push(
      `🤝 *3. Compromissos para Próxima Visita (${doneCount}/${visit.commitments.length} atendidos)*`
    );
    for (const c of visit.commitments) {
      const mark = c.done ? '✅ [Atendido]' : '⬜ [Pendente]';
      lines.push(`${mark} ${c.text}`);
    }
    lines.push('');
  }

  if (!notes && answeredStructural.length === 0 && visit.commitments.length === 0) {
    lines.push('_Nenhum apontamento registrado nesta visita ainda._');
  }

  return lines.join('\n').trim();
}

export async function polishVisitText(
  text: string,
  mode: 'notes' | 'commitments',
  storeLabel: string
): Promise<string> {
  const clean = text.trim();
  if (!clean) return text;

  const cloudRunBase = (import.meta.env.VITE_CLOUD_RUN_URL || '').replace(/\/+$/, '');
  if (!cloudRunBase || !auth.currentUser) {
    return clean;
  }

  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(`${cloudRunBase}/api/ai/polish-text`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ text: clean, mode, storeLabel }),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const json = await res.json();
  return typeof json?.polishedText === 'string' && json.polishedText.trim()
    ? json.polishedText.trim()
    : clean;
}
