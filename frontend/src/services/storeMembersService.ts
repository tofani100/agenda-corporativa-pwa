import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from './firebase';
import { TaskAssignee } from '../types';

const CACHE_TTL_MS = 10 * 60 * 1000;
const storeMembersCache = new Map<string, { ts: number; items: TaskAssignee[] }>();

function deriveNickname(rawNickname: unknown, rawName: unknown, email: string): string {
  const nick = typeof rawNickname === 'string' ? rawNickname.trim() : '';
  if (nick) return nick.replace(/^@+/, '');
  const full = typeof rawName === 'string' ? rawName.trim() : '';
  if (full) {
    const firstWord = full.split(/\s+/)[0];
    if (firstWord) return firstWord.replace(/^@+/, '');
  }
  return (email.split('@')[0] || 'colaborador').slice(0, 30);
}

/**
 * Busca sob demanda os colaboradores ativos de uma loja (authorized_users)
 * com cache em memória de 10 minutos para zero impacto na abertura da agenda.
 */
export async function fetchStoreMembers(
  storeCode: string,
  forceRefresh = false
): Promise<TaskAssignee[]> {
  const cleanCode = (storeCode || '').trim();
  if (!cleanCode) return [];

  const cached = storeMembersCache.get(cleanCode);
  if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  const q = query(
    collection(db, 'authorized_users'),
    where('storeCode', '==', cleanCode)
  );
  const snap = await getDocs(q);
  const items: TaskAssignee[] = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data();
    if (d.active === false) return;
    const email = String(d.email || docSnap.id || '').toLowerCase().trim();
    if (!email) return;
    const name = String(d.name || d.displayName || d.nickname || email).trim();
    const nickname = deriveNickname(d.nickname, name, email);
    const chapa = typeof d.chapa === 'string' ? d.chapa.trim() : '';
    items.push({
      email,
      nickname,
      name,
      ...(chapa ? { chapa } : {}),
    });
  });

  items.sort((a, b) => a.nickname.localeCompare(b.nickname, 'pt-BR', { sensitivity: 'base' }));
  storeMembersCache.set(cleanCode, { ts: Date.now(), items });
  return items;
}
