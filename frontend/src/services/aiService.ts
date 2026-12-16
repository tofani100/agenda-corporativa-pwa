import { auth } from './firebase';
import { AiParsedTask, AiSmartFilter, TaskTab } from '../types';

const CLOUD_RUN_URL = (import.meta.env.VITE_CLOUD_RUN_URL || '').replace(/\/+$/, '');

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function toLocalIsoWithOffset(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const oh = pad(Math.floor(abs / 60));
  const om = pad(abs % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:00${sign}${oh}:${om}`;
}

function localParseTaskFallback(text: string): AiParsedTask {
  const now = new Date();
  const due = new Date(now);
  const n = normalize(text);

  if (n.includes('depois de amanha')) due.setDate(due.getDate() + 2);
  else if (n.includes('amanha')) due.setDate(due.getDate() + 1);

  const timeMatch =
    n.match(/(?:as|a|\b)(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b/) ||
    n.match(/(?:as|a|\b)(\d{1,2})\s*horas?(?:\s*e\s*(\d{1,2}))?\b/) ||
    n.match(/\bas\s+(\d{1,2})(?:\s+da\s+(?:manha|tarde|noite))?\b/);
  if (timeMatch) {
    let h = Math.min(23, parseInt(timeMatch[1], 10));
    const m = timeMatch[2] ? Math.min(59, parseInt(timeMatch[2], 10)) : 0;
    if (h >= 1 && h <= 11 && (n.includes('da tarde') || n.includes('da noite'))) {
      h += 12;
    }
    due.setHours(h, m, 0, 0);
  } else {
    due.setHours(Math.min(22, due.getHours() + 1), 0, 0, 0);
  }

  let priority: 'alta' | 'media' | 'baixa' = 'media';
  if (n.includes('alta') || n.includes('urgente') || n.includes('critico')) priority = 'alta';
  else if (n.includes('baixa') || n.includes('sem pressa')) priority = 'baixa';

  const isGroup =
    n.includes('grupo') || n.includes('equipe') || n.includes('loja toda') || n.includes('todos');

  const wantsOneHourBefore =
    /\b(1|uma)\s*(h|hora)\s*antes\b/.test(n) || n.includes('1h antes');
  const wantsOnTime = n.includes('no horario') || n.includes('na hora');
  const wantsOverdue = n.includes('atraso') || n.includes('30 min');
  const wantsAlarm =
    /\b(me\s+ligue|me\s+liga|ligue\s+para\s+mim|ligue\s+pra\s+mim|liga[çc][ãa]o|telefon[ae]|toque\s+(um\s+)?alarme|com\s+alarme|alarme|despertador|tocar\s+alto|chamada)\b/.test(
      n
    );
  const notifyEnabled =
    wantsAlarm ||
    wantsOneHourBefore ||
    wantsOnTime ||
    wantsOverdue ||
    /\b(lembre|lembrar|lembrete|notifica|notifique|avise|avisar|alerta|push)\b/.test(n);

  const reminderOffsetsMin: number[] = [];
  if (notifyEnabled) {
    if (wantsOneHourBefore) reminderOffsetsMin.push(-60);
    if (wantsOnTime) reminderOffsetsMin.push(0);
    if (wantsOverdue) reminderOffsetsMin.push(30);
    if (reminderOffsetsMin.length === 0) reminderOffsetsMin.push(0);
  }

  let suggestedIcon = 'ClipboardCheck';
  if (n.includes('prec') || n.includes('etiqueta') || n.includes('cartaz')) suggestedIcon = 'Tag';
  else if (n.includes('estoque') || n.includes('mercadoria')) suggestedIcon = 'Package';
  else if (n.includes('arara') || n.includes('moda') || n.includes('roupa')) suggestedIcon = 'Shirt';
  else if (n.includes('crediario') || n.includes('caixa') || n.includes('pix')) suggestedIcon = 'CreditCard';
  else if (n.includes('aviso') || n.includes('avisar')) suggestedIcon = 'Megaphone';
  else if (n.includes('lar') || n.includes('setor') || n.includes('vitrine')) suggestedIcon = 'Store';

  let cleaned = text
    .replace(/\b(e\s+)?(quero\s+que\s+(voc[êe]\s+)?)?(me\s+)?(envie|enviar|mande|mandar|gere|gerar|dispare|disparar|notifique|avise)\s+(para\s+mim\s+|pra\s+mim\s+)?(uma?\s+)?(notifica[çc][ãa]o|alerta|lembrete|push).*$/gi, ' ')
    .replace(/\b(agende|agendar|crie|criar|cadastre|cadastrar|marque|marcar|coloque|colocar|anote|anotar)(\s+para\s+mim|\s+pra\s+mim|\s+na\s+agenda)?(\s+que)?\b/gi, ' ')
    .replace(/\b(me\s+)?(ligue|liga|chame|chama)(\s+para\s+mim|\s+pra\s+mim)?(\s+de|\s+para|\s+que)?\b/gi, ' ')
    .replace(/\b(com\s+|toque\s+um?\s+|ative\s+o?\s+)?(alarme|despertador|liga[çc][ãa]o)\b/gi, ' ')
    .replace(/\b(me\s+)?(lembre|lembra|avise|avisa|notifique|notifica)(\s+de)?(\s+que)?\b/gi, ' ')
    .replace(/\b(uma|1)\s*(h|hora)\s*antes\b/gi, ' ')
    .replace(/\b(no\s+hor[áa]rio|na\s+hora)\b/gi, ' ')
    .replace(/\b(depois\s+de\s+amanh[ãa]|amanh[ãa]|hoje)\b/gi, ' ')
    .replace(/\b(eu\s+terei|terei|eu\s+tenho|tenho\s+que|tenho\s+uma?|tenho|preciso\s+de|preciso|vou\s+ter)\b/gi, ' ')
    .replace(/\b[àa]s?\s*\d{1,2}\s*(?:(?:h|:)\s*\d{0,2}|horas?(?:\s*e\s*\d{1,2})?)(\s+da\s+(manh[ãa]|tarde|noite))?\b/gi, ' ')
    .replace(/\bda\s+(manh[ãa]|tarde|noite)\b/gi, ' ')
    .replace(/\s*(e\s+)?avisar todo o grupo.*$/i, ' ')
    .replace(/\s*com prioridade (alta|m[eé]dia|baixa).*$/i, ' ')
    .replace(/^(que|de|do|da|em|no|na|para|pra|com|um|uma)\s+/i, '')
    .replace(/^[,.;:\-\s]+|[,.;:\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 2) cleaned = text.trim().slice(0, 60);
  cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);

  return {
    title: cleaned.slice(0, 80),
    description: '',
    dueDate: toLocalIsoWithOffset(due),
    priority,
    targetTab: isGroup ? 'group' : 'individual',
    suggestedIcon,
    forceRead: n.includes('ciente') || n.includes('leitura obrigatoria'),
    notifyEnabled,
    alertMode: wantsAlarm && !isGroup ? 'alarm' : 'push',
    reminderOffsetsMin,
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

export async function parseTaskWithAi(
  text: string,
  currentTab?: TaskTab
): Promise<{ data: AiParsedTask; engine: string }> {
  if (CLOUD_RUN_URL) {
    try {
      const headers = await getAuthHeader();
      const res = await fetch(`${CLOUD_RUN_URL}/api/ai/parse-task`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text,
          currentIso: toLocalIsoWithOffset(new Date()),
          currentTab: currentTab || 'individual',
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
