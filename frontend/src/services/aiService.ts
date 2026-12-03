import { auth } from './firebase';
import { AiParsedTask, AiSmartFilter } from '../types';

const CLOUD_RUN_URL = (import.meta.env.VITE_CLOUD_RUN_URL || '').replace(/\/+$/, '');

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function localParseTaskFallback(text: string): AiParsedTask {
  const now = new Date();
  const due = new Date(now);
  const n = normalize(text);

  if (n.includes('depois de amanha')) due.setDate(due.getDate() + 2);
  else if (n.includes('amanha')) due.setDate(due.getDate() + 1);

  const timeMatch = n.match(/(?:as|a|\b)(\d{1,2})(?:h|:)(\d{2})?\b/);
  if (timeMatch) {
    due.setHours(
      Math.min(23, parseInt(timeMatch[1], 10)),
      timeMatch[2] ? Math.min(59, parseInt(timeMatch[2], 10)) : 0,
      0,
      0
    );
  } else {
    due.setHours(Math.min(22, due.getHours() + 1), 0, 0, 0);
  }

  let priority: 'alta' | 'media' | 'baixa' = 'media';
  if (n.includes('alta') || n.includes('urgente') || n.includes('critico')) priority = 'alta';
  else if (n.includes('baixa') || n.includes('sem pressa')) priority = 'baixa';

  const isGroup =
    n.includes('grupo') || n.includes('equipe') || n.includes('loja') || n.includes('todos');

  let suggestedIcon = 'ClipboardCheck';
  if (n.includes('prec') || n.includes('etiqueta') || n.includes('cartaz')) suggestedIcon = 'Tag';
  else if (n.includes('estoque') || n.includes('mercadoria')) suggestedIcon = 'Package';
  else if (n.includes('arara') || n.includes('moda') || n.includes('roupa')) suggestedIcon = 'Shirt';
  else if (n.includes('crediario') || n.includes('caixa') || n.includes('pix')) suggestedIcon = 'CreditCard';
  else if (n.includes('aviso') || n.includes('avisar')) suggestedIcon = 'Megaphone';
  else if (n.includes('lar') || n.includes('setor') || n.includes('vitrine')) suggestedIcon = 'Store';

  const cleaned = text
    .replace(/^(amanh[ãa]|hoje)\s*/i, '')
    .replace(/^[àa]s?\s*\d{1,2}(?:h|:)\d{0,2}\s*/i, '')
    .replace(/\s*(e\s+)?avisar todo o grupo.*$/i, '')
    .replace(/\s*com prioridade (alta|m[eé]dia|baixa).*$/i, '')
    .trim();

  return {
    title: (cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : text.trim()).slice(0, 110),
    description: text.trim(),
    dueDate: due.toISOString(),
    priority,
    targetTab: isGroup ? 'group' : 'individual',
    suggestedIcon,
    forceRead: n.includes('ciente') || n.includes('leitura obrigatoria'),
  };
}

function localSmartFilterFallback(query: string): AiSmartFilter {
  const n = normalize(query);
  const targetTab = n.includes('grupo')
    ? 'group'
    : n.includes('individual') || n.includes('pessoal')
    ? 'individual'
    : 'all';
  const priority =
    n.includes('urgente') || n.includes('alta')
      ? 'alta'
      : n.includes('media')
      ? 'media'
      : n.includes('baixa')
      ? 'baixa'
      : 'all';
  const status =
    n.includes('nao fiz') || n.includes('pendente') || n.includes('falta')
      ? 'pending'
      : n.includes('conclui') || n.includes('ja fiz')
      ? 'done'
      : n.includes('reagendad')
      ? 'rescheduled'
      : 'all';
  const dateScope = n.includes('hoje')
    ? 'today'
    : n.includes('amanha')
    ? 'tomorrow'
    : n.includes('atrasad')
    ? 'overdue'
    : 'all';

  return {
    targetTab,
    priority,
    status,
    dateScope,
    forceReadOnly: n.includes('ciente'),
    searchKeywords: [],
    explanation: `Filtro inteligente aplicado: "${query}"`,
  };
}

async function getAuthHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return { 'Content-Type': 'application/json' };
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function parseTaskWithAi(text: string): Promise<{ data: AiParsedTask; engine: string }> {
  if (CLOUD_RUN_URL) {
    try {
      const headers = await getAuthHeader();
      const res = await fetch(`${CLOUD_RUN_URL}/api/ai/parse-task`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text,
          currentIso: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.data) {
          return { data: json.data as AiParsedTask, engine: json.engine || 'cloud-run-gemini' };
        }
      }
    } catch (err) {
      console.warn('[AI Cloud Run Offline Fallback]:', err);
    }
  }
  return { data: localParseTaskFallback(text), engine: 'offline-nlp' };
}

export async function buildSmartFilterWithAi(
  query: string
): Promise<{ data: AiSmartFilter; engine: string }> {
  if (CLOUD_RUN_URL) {
    try {
      const headers = await getAuthHeader();
      const res = await fetch(`${CLOUD_RUN_URL}/api/ai/smart-filter`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          query,
          currentIso: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.data) {
          return { data: json.data as AiSmartFilter, engine: json.engine || 'cloud-run-gemini' };
        }
      }
    } catch (err) {
      console.warn('[AI Smart Filter Offline Fallback]:', err);
    }
  }
  return { data: localSmartFilterFallback(query), engine: 'offline-nlp' };
}

export async function dispatchInsistentPushNotification(params: {
  tokens: string[];
  title: string;
  body: string;
  taskId: string;
  forceRead?: boolean;
  triggerLabel?: string;
}): Promise<boolean> {
  if (!CLOUD_RUN_URL || params.tokens.length === 0) return false;
  try {
    const headers = await getAuthHeader();
    const res = await fetch(`${CLOUD_RUN_URL}/api/notifications/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return res.ok;
  } catch {
    return false;
  }
}
