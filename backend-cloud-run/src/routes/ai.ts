import { Router, Response } from 'express';
import { AuthenticatedRequest, requireFirebaseAuth } from '../middleware/auth.js';

export const aiRouter = Router();

const LUCIDE_ICONS = [
  'ClipboardCheck',
  'Tag',
  'Store',
  'Shirt',
  'Package',
  'CreditCard',
  'Megaphone',
  'Users',
  'Smartphone',
  'Truck',
  'FileText',
  'AlertTriangle',
  'CalendarClock',
  'ShoppingBag',
];

// Cascata resiliente de modelos Gemini ativos (troca instantânea sem p-retry lento em caso de pico 503)
const GEMINI_MODEL_CASCADE = [
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-3-flash-preview',
  'gemini-flash-lite-latest',
];

async function callGeminiGenerate(params: {
  prompt: string;
  jsonSchema?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ text: string; model: string }> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY ausente');
  }

  let lastErr: unknown = null;
  for (const model of GEMINI_MODEL_CASCADE) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs || 14000);
    try {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.1,
      };
      if (model.startsWith('gemini-3')) {
        generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
      }
      if (params.jsonSchema) {
        generationConfig.responseMimeType = 'application/json';
        generationConfig.responseSchema = params.jsonSchema;
      }

      let res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
            generationConfig,
          }),
        }
      );

      // Caso algum modelo preview não aceite thinkingLevel, refaz sem thinkingConfig imediatamente
      if (res.status === 400 && generationConfig.thinkingConfig) {
        delete generationConfig.thinkingConfig;
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
              generationConfig,
            }),
          }
        );
      }
      clearTimeout(timer);

      if (!res.ok) {
        const errBody = await res.text();
        lastErr = new Error(`${model} HTTP ${res.status}: ${errBody.slice(0, 160)}`);
        continue;
      }

      const data: any = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const textPart = parts.find((p: any) => typeof p?.text === 'string' && !p?.thought) || parts[0];
      const text = String(textPart?.text || '').trim();
      if (text) {
        return { text, model };
      }
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
  }

  throw lastErr || new Error('Todos os modelos Gemini indisponíveis no momento');
}

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function inferLucideIcon(raw: string): string {
  const n = normalize(raw);
  if (n.includes('medico') || n.includes('consulta') || n.includes('dentista') || n.includes('exame') || n.includes('agend') || n.includes('compromisso')) return 'CalendarClock';
  if (n.includes('prec') || n.includes('etiqueta') || n.includes('cartaz') || n.includes('oferta')) return 'Tag';
  if (n.includes('estoque') || n.includes('mercadoria') || n.includes('receb')) return 'Package';
  if (n.includes('caminhao') || n.includes('entrega') || n.includes('frete') || n.includes('cd')) return 'Truck';
  if (n.includes('arara') || n.includes('roupa') || n.includes('moda') || n.includes('cabide') || n.includes('vestuario')) return 'Shirt';
  if (n.includes('celular') || n.includes('tablet') || n.includes('eletron') || n.includes('video')) return 'Smartphone';
  if (n.includes('crediario') || n.includes('cartao') || n.includes('pix') || n.includes('pdv') || n.includes('caixa')) return 'CreditCard';
  if (n.includes('reuniao') || n.includes('equipe') || n.includes('grupo') || n.includes('alinhamento')) return 'Users';
  if (n.includes('aviso') || n.includes('comunicado') || n.includes('informe') || n.includes('ci ')) return 'Megaphone';
  if (n.includes('relatorio') || n.includes('planilha') || n.includes('pdf') || n.includes('documento')) return 'FileText';
  if (n.includes('urgente') || n.includes('atras') || n.includes('critico')) return 'AlertTriangle';
  if (n.includes('loja') || n.includes('vitrine') || n.includes('setor') || n.includes('lar')) return 'Store';
  if (n.includes('venda') || n.includes('meta')) return 'ShoppingBag';
  return 'ClipboardCheck';
}

function getBrazilNowParts(baseIso?: string): {
  year: number;
  month: number; // 1..12
  day: number;
  hour: number;
  minute: number;
  offsetStr: string;
} {
  if (baseIso) {
    const m = baseIso.match(
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?([+-]\d{2}:\d{2})$/
    );
    if (m) {
      return {
        year: parseInt(m[1], 10),
        month: parseInt(m[2], 10),
        day: parseInt(m[3], 10),
        hour: parseInt(m[4], 10),
        minute: parseInt(m[5], 10),
        offsetStr: m[6],
      };
    }
  }
  const d = baseIso ? new Date(baseIso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const br = new Date(safe.getTime() - 3 * 60 * 60 * 1000);
  return {
    year: br.getUTCFullYear(),
    month: br.getUTCMonth() + 1,
    day: br.getUTCDate(),
    hour: br.getUTCHours(),
    minute: br.getUTCMinutes(),
    offsetStr: '-03:00',
  };
}

function formatLocalDateTime(
  year: number,
  month1: number,
  day: number,
  hour: number,
  minute: number
): string {
  const norm = new Date(Date.UTC(year, month1 - 1, day, hour, minute, 0));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${norm.getUTCFullYear()}-${pad(norm.getUTCMonth() + 1)}-${pad(
    norm.getUTCDate()
  )}T${pad(norm.getUTCHours())}:${pad(norm.getUTCMinutes())}`;
}

function mapDestinoToTab(
  destino: string | undefined,
  currentTab?: string
): 'ci' | 'group' | 'store' | 'individual' {
  const d = (destino || '').trim().toUpperCase();
  if (d === "CI'S" || d === 'CIS' || d === 'CI') return 'ci';
  if (d === 'GGL' || d === 'GRUPO') return 'group';
  if (d === 'LOJA' || d === 'STORE') return 'store';
  if (d === 'EU' || d === 'INDIVIDUAL') return 'individual';
  if (
    currentTab === 'ci' ||
    currentTab === 'group' ||
    currentTab === 'store' ||
    currentTab === 'individual'
  ) {
    return currentTab;
  }
  return 'individual';
}

function mapTabToDestinoLabel(tab?: string): "CI's" | 'GGL' | 'LOJA' | 'Eu' {
  if (tab === 'ci') return "CI's";
  if (tab === 'group') return 'GGL';
  if (tab === 'store') return 'LOJA';
  return 'Eu';
}

function mapQuandoToOffsets(
  gerarPush: boolean,
  quando?: string
): number[] {
  if (!gerarPush) return [];
  if (quando === '1h_antes') return [-60];
  if (quando === 'atraso_30m') return [30];
  return [0];
}

function cleanSpokenFillers(raw: string): string {
  // IMPORTANTE: Nunca usar \b ao redor de letras acentuadas em JS (\b trata 'é', 'ã', 'à' como não-palavra e quebraria "médico"!)
  const cleaned = raw
    .replace(/(^|\s)(é+|né|tipo assim)(\s|[,.!?]|$)/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const cap = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return /[.!?]$/.test(cap) ? cap : `${cap}.`;
}

/**
 * Fallback local determinístico inteligente (caso a rede oscile),
 * capaz de diferenciar horário de lembrete vs horário real do compromisso.
 */
function fallbackParseTask(
  text: string,
  baseIso?: string,
  currentTab?: string
) {
  const ref = getBrazilNowParts(baseIso);
  let year = ref.year;
  let month = ref.month;
  let day = ref.day;
  const n = normalize(text);

  let hasDateOrTime = false;
  if (n.includes('depois de amanha')) {
    day += 2;
    hasDateOrTime = true;
  } else if (n.includes('amanha')) {
    day += 1;
    hasDateOrTime = true;
  } else if (n.includes('hoje')) {
    hasDateOrTime = true;
  } else {
    const dateMatch = text.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (dateMatch) {
      day = parseInt(dateMatch[1], 10);
      month = parseInt(dateMatch[2], 10);
      if (dateMatch[3]) {
        year =
          dateMatch[3].length === 2
            ? 2000 + parseInt(dateMatch[3], 10)
            : parseInt(dateMatch[3], 10);
      }
      hasDateOrTime = true;
    }
  }

  // Extrai TODOS os horários mencionados na fala para diferenciar [horário de lembrete] vs [horário real do evento]
  const timeRegex =
    /(?:as|a|\b)(\d{1,2})\s*(?:(?:h|:)\s*(\d{2})?|horas?(?:\s*e\s*(\d{1,2}))?)(?:\s+da\s+(manha|tarde|noite))?\b/g;
  const foundTimes: Array<{ hour: number; minute: number; index: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = timeRegex.exec(n)) !== null) {
    // Evita confundir "1 hora antes" com "1 hora" de relógio
    const after = n.slice(match.index + match[0].length, match.index + match[0].length + 10);
    if (/^\s*antes\b/.test(after)) continue;
    let h = parseInt(match[1], 10);
    if (h > 23) continue;
    const m = match[2]
      ? parseInt(match[2], 10)
      : match[3]
      ? parseInt(match[3], 10)
      : 0;
    const period = match[4] || '';
    if (h >= 1 && h <= 11 && (period === 'tarde' || period === 'noite')) {
      h += 12;
    }
    foundTimes.push({ hour: h, minute: Math.min(59, m), index: match.index });
  }

  let eventHour = Math.min(22, ref.hour + 1);
  let eventMin = 0;
  let reminderHour: number | null = null;
  let reminderMin: number | null = null;

  if (foundTimes.length >= 2 && /\b(lembre|lembra|avise|avisa|notifique|alerta)\b/.test(n)) {
    // Ex: "Me lembre às 10:00 ... tenho médico às 11:00" -> 1º é lembrete, último é o evento real!
    reminderHour = foundTimes[0].hour;
    reminderMin = foundTimes[0].minute;
    eventHour = foundTimes[foundTimes.length - 1].hour;
    eventMin = foundTimes[foundTimes.length - 1].minute;
    hasDateOrTime = true;
  } else if (foundTimes.length === 1) {
    eventHour = foundTimes[0].hour;
    eventMin = foundTimes[0].minute;
    hasDateOrTime = true;
  } else if (n.includes('meio dia') || n.includes('meio-dia')) {
    eventHour = 12;
    hasDateOrTime = true;
  }

  const prazo = hasDateOrTime
    ? `${formatLocalDateTime(year, month, day, eventHour, eventMin)}:00${ref.offsetStr}`
    : null;

  const gerarPush =
    reminderHour !== null ||
    /\b(1|uma|\d+)\s*(h|hora|horas)\s*antes\b/.test(n) ||
    n.includes('nao posso esquecer') ||
    n.includes('avisar todo') ||
    n.includes('avisar o grupo') ||
    /\b(lembre|lembrar|lembrete|notifica|notifique|avise|avisar|alerta|push)\b/.test(n);

  let quandoNotificar: 'no_horario' | '1h_antes' | 'atraso_30m' = 'no_horario';
  let extraReminderNote = '';

  if (reminderHour !== null && reminderMin !== null) {
    const diffMin = eventHour * 60 + eventMin - (reminderHour * 60 + reminderMin);
    const pad = (x: number) => String(x).padStart(2, '0');
    extraReminderNote = ` Lembrete solicitado para as ${pad(reminderHour)}:${pad(reminderMin)}.`;
    if (diffMin >= 30) {
      quandoNotificar = '1h_antes';
    } else if (diffMin <= -15) {
      quandoNotificar = 'atraso_30m';
    }
  } else if (/\b(1|uma|\d+)\s*(h|hora|horas)\s*antes\b/.test(n) || n.includes('1h antes')) {
    quandoNotificar = '1h_antes';
  } else if (n.includes('atraso') || n.includes('30 min')) {
    quandoNotificar = 'atraso_30m';
  }

  let prioridade: 'alta' | 'media' | 'baixa' = 'media';
  if (n.includes('prioridade alta') || n.includes('urgente') || n.includes('critico') || n.includes('imediato')) {
    prioridade = 'alta';
  } else if (n.includes('prioridade baixa') || n.includes('quando puder') || n.includes('sem pressa')) {
    prioridade = 'baixa';
  }

  const perene =
    n.includes('perene') ||
    n.includes('tarefa fixa') ||
    n.includes('todo dia') ||
    n.includes('diaria') ||
    n.includes('recorrente');

  let targetTab = mapDestinoToTab(undefined, currentTab);
  if (n.includes('comunicado interno') || /\bci\b/.test(n)) targetTab = 'ci';
  else if (n.includes('grupo') || n.includes('ggl') || n.includes('regional') || n.includes('avisar todo')) targetTab = 'group';
  else if (n.includes('loja toda') || n.includes('equipe da loja')) targetTab = 'store';

  const forceRead =
    n.includes('ciente') ||
    n.includes('leitura obrigatoria') ||
    n.includes('confirmar leitura');

  // Usa fronteiras Unicode (^|[^\p{L}\p{N}]) em vez de \b para funcionar perfeitamente com acentos em PT-BR
  const B_START = '(?:^|(?<=[^\\p{L}\\p{N}]))';
  const B_END = '(?=$|[^\\p{L}\\p{N}])';
  let titulo = text
    .replace(new RegExp(`${B_START}(e\\s+)?(quero\\s+que\\s+(voc[êe]\\s+)?)?(me\\s+)?(envie|enviar|mande|mandar|gere|gerar|dispare|disparar|notifique|avise)\\s+(para\\s+mim\\s+|pra\\s+mim\\s+)?(uma?\\s+)?(notifica[çc][ãa]o|alerta|lembrete|push).*$`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}(por\\s+favor|oi|ol[áa])${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}(agende|agendar|crie|criar|cadastre|cadastrar|marque|marcar|coloque|colocar|anote|anotar)(\\s+para\\s+mim|\\s+pra\\s+mim|\\s+na\\s+agenda)?(\\s+que)?${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}(me\\s+)?(lembre|lembra|avise|avisa|notifique|notifica)(\\s+de)?(\\s+que)?${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}(uma|\\d+)\\s*(h|hora|horas)\\s*antes${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}(no\\s+hor[áa]rio|na\\s+hora|com\\s+atraso|n[ãa]o\\s+posso\\s+esquecer)${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}(depois\\s+de\\s+amanh[ãa]|amanh[ãa]|hoje)${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}[àa]s?\\s*\\d{1,2}\\s*(?:(?:h|:)\\s*\\d{0,2}|horas?(?:\\s*e\\s*\\d{1,2})?)(\\s+da\\s+(manh[ãa]|tarde|noite))?${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}da\\s+(manh[ãa]|tarde|noite)${B_END}`, 'giu'), ' ')
    .replace(new RegExp(`${B_START}(eu\\s+terei|terei|eu\\s+tenho|tenho\\s+que|tenho\\s+uma?|tenho|preciso\\s+de|preciso|vou\\s+ter)${B_END}`, 'giu'), ' ')
    .replace(/\s*(e\s+)?avisar todo o (grupo|pessoal|time).*$/iu, ' ')
    .replace(/\s*com prioridade (alta|m[eé]dia|baixa|urgente).*$/iu, ' ')
    .replace(/^(que|de|do|da|em|no|na|para|pra|com|um|uma)\s+/iu, '')
    .replace(new RegExp(`${B_START}com\\s+o\\s+(dr\\.?|doutor)\\s+`, 'giu'), 'Dr. ')
    .replace(new RegExp(`${B_START}com\\s+a\\s+(dra\\.?|doutora)\\s+`, 'giu'), 'Dra. ')
    .replace(/^[,.;:\-\s]+|[,.;:\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (titulo.length < 2) titulo = text.trim().slice(0, 50);
  titulo = (titulo.charAt(0).toUpperCase() + titulo.slice(1)).slice(0, 50);

  const icone = inferLucideIcon(text);
  const descricao = `${cleanSpokenFillers(text)}${extraReminderNote}`.trim();

  return {
    titulo,
    descricao,
    prazo,
    gerarPush,
    quandoNotificar,
    prioridade,
    perene,
    destino: mapTabToDestinoLabel(targetTab),
    icone,
    // Campos legados/internos do frontend
    title: titulo,
    description: descricao,
    dueDate: prazo || `${formatLocalDateTime(year, month, day, eventHour, eventMin)}:00${ref.offsetStr}`,
    hasExplicitDueDate: Boolean(prazo),
    priority: prioridade,
    isPerennial: perene,
    targetTab,
    suggestedIcon: icone,
    forceRead,
    notifyEnabled: gerarPush,
    reminderOffsetsMin: mapQuandoToOffsets(gerarPush, quandoNotificar),
  };
}

function fallbackSmartFilter(query: string) {
  const n = normalize(query);

  let targetTab: 'group' | 'individual' | 'all' = 'all';
  if (n.includes('grupo') || n.includes('loja') || n.includes('equipe')) targetTab = 'group';
  else if (n.includes('individual') || n.includes('pessoal') || n.includes('minha agenda')) targetTab = 'individual';

  let priority: 'alta' | 'media' | 'baixa' | 'all' = 'all';
  if (n.includes('urgente') || n.includes('alta') || n.includes('critica')) priority = 'alta';
  else if (n.includes('media')) priority = 'media';
  else if (n.includes('baixa')) priority = 'baixa';

  let status: 'pending' | 'done' | 'rescheduled' | 'all' = 'all';
  if (n.includes('nao fiz') || n.includes('pendente') || n.includes('falta') || n.includes('aberta')) status = 'pending';
  else if (n.includes('conclui') || n.includes('feita') || n.includes('finalizada') || n.includes('ja fiz')) status = 'done';
  else if (n.includes('reagendad') || n.includes('atrasad')) status = 'rescheduled';

  let dateScope: 'today' | 'tomorrow' | 'overdue' | 'all' = 'all';
  if (n.includes('hoje')) dateScope = 'today';
  else if (n.includes('amanha')) dateScope = 'tomorrow';
  else if (n.includes('atrasad') || n.includes('vencid')) dateScope = 'overdue';

  const forceReadOnly = n.includes('ciente') || n.includes('obrigatori');

  const stopWords = new Set([
    'mostre', 'mostrar', 'so', 'apenas', 'que', 'urgente', 'hoje', 'amanha',
    'grupo', 'individual', 'ainda', 'nao', 'fiz', 'pendente', 'pendentes',
    'tarefas', 'tarefa', 'minhas', 'do', 'da', 'de', 'para', 'com', 'prioridade',
    'alta', 'media', 'baixa', 'concluidas', 'atrasadas', 'loja', 'equipe', 'o', 'a', 'os', 'as'
  ]);

  const keywords = n
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  const parts: string[] = [];
  if (targetTab === 'group') parts.push('Aba Grupo');
  if (targetTab === 'individual') parts.push('Aba Individual');
  if (priority !== 'all') parts.push(`Prioridade ${priority.toUpperCase()}`);
  if (status === 'pending') parts.push('Não concluídas');
  if (status === 'done') parts.push('Concluídas');
  if (dateScope === 'today') parts.push('Prazo Hoje');
  if (dateScope === 'tomorrow') parts.push('Prazo Amanhã');
  if (dateScope === 'overdue') parts.push('Em atraso');
  if (forceReadOnly) parts.push('Exige Ciente');

  return {
    targetTab,
    priority,
    status,
    dateScope,
    forceReadOnly,
    searchKeywords: keywords,
    explanation:
      parts.length > 0
        ? `Filtro IA ativo: ${parts.join(' • ')}`
        : 'Exibindo tarefas correspondentes à sua busca',
  };
}

aiRouter.post('/parse-task', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { text, currentIso, currentTab } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Informe o comando em linguagem natural (text).' });
    return;
  }

  const ref = getBrazilNowParts(typeof currentIso === 'string' ? currentIso : undefined);
  const referenceLocal = formatLocalDateTime(ref.year, ref.month, ref.day, ref.hour, ref.minute);
  const defaultDestino = mapTabToDestinoLabel(currentTab);

  const jsonSchema = {
    type: 'OBJECT',
    properties: {
      titulo: { type: 'STRING' },
      descricao: { type: 'STRING' },
      prazo: { type: 'STRING', nullable: true },
      gerarPush: { type: 'BOOLEAN' },
      quandoNotificar: {
        type: 'STRING',
        enum: ['no_horario', '1h_antes', 'atraso_30m'],
      },
      prioridade: {
        type: 'STRING',
        enum: ['baixa', 'media', 'alta'],
      },
      perene: { type: 'BOOLEAN' },
      destino: {
        type: 'STRING',
        enum: ["CI's", 'GGL', 'LOJA', 'Eu'],
      },
      icone: {
        type: 'STRING',
        enum: LUCIDE_ICONS,
      },
      forceRead: { type: 'BOOLEAN' },
    },
    required: [
      'titulo',
      'descricao',
      'prazo',
      'gerarPush',
      'quandoNotificar',
      'prioridade',
      'perene',
      'destino',
      'icone',
      'forceRead',
    ],
  };

  const prompt = `Você é o Assistente Executivo Inteligente da Agenda Corporativa Pernambucanas (Português do Brasil).
Interprete a fala/texto do usuário e extraia um JSON estrito para preencher o modal "Confirmar Tarefa".

Data/hora atual do dispositivo do usuário: ${referenceLocal} (fuso ${ref.offsetStr})
Aba atual selecionada pelo usuário: "${defaultDestino}"
Entrada falada/digitada: "${text.trim()}"

Siga ESTRITAMENTE estas regras:

1. "titulo" (string, obrigatório):
   - Resumo curto, limpo e profissional da tarefa (idealmente 3 a 7 palavras, MÁXIMO 50 caracteres).
   - NUNCA copie a frase falada inteira, saudações, comandos ("me lembre", "agende para mim", "amanhã", "quero que você", "com prioridade alta") ou horários no título.
   - Exemplo 1: "Me lembre amanhã às 10:00 da manhã tenho médico às 11:00 com o Dr João" -> "Médico Dr. João"
   - Exemplo 2: "Amanhã às 8h30 conferir precificação do setor de Lar e avisar todo o grupo com prioridade alta" -> "Conferir precificação setor de Lar"
   - Exemplo 3: "Agende para mim que às 10 horas da manhã eu terei vídeo quero que você me envie um alerta" -> "Videoconferência"

2. "descricao" (string):
   - Preserve todo o contexto útil ditado pelo usuário em português limpo e profissional (detalhes, nomes, horário real, observações), removendo apenas vícios de fala/hesitações ("é...", "né").
   - Mesmo se a frase for curta, registre aqui o contexto limpo para referência futura.
   - Se o usuário pediu um horário de lembrete específico (ex: lembrar às 10:00 para um médico às 11:00, ou lembrar 2h antes), registre essa observação na descrição (ex: "Consulta médica às 11:00 com o Dr. João. Lembrete solicitado para as 10:00.").

3. "prazo" (string no formato exato "YYYY-MM-DDTHH:mm" ou null):
   - Deve ser SEMPRE a data e o horário REAL do evento/compromisso, e NUNCA o horário do lembrete!
   - Exemplo: "Me lembre amanhã às 10:00 da manhã tenho médico às 11:00 com o Dr João" (sendo hoje 2026-12-08) -> prazo: "2026-12-09T11:00" (11:00, que é o médico, NÃO 10:00!).
   - Se o usuário mencionar apenas a data sem hora (ex: "amanhã"), use "09:00". Se mencionar hora sem data, assuma hoje (${referenceLocal.slice(0, 10)}).
   - Se não mencionar NENHUMA data nem horário, retorne null.

4. "gerarPush" (boolean):
   - true se o usuário usar expressões como "me lembre", "me avise", "notificar", "alerta", "não posso esquecer", "avisar o grupo" ou definir um horário específico de alerta. Caso contrário, false.

5. "quandoNotificar" ("no_horario" | "1h_antes" | "atraso_30m"):
   - Calcule a diferença entre o horário do lembrete pedido e o horário real do evento ("prazo"):
     * Se pedir 1h antes (ex: "1h antes", "uma hora antes", ou pedir para lembrar às 10:00 de um evento às 11:00) -> "1h_antes".
     * Se pedir antecedência diferente de 1h (ex: 30min ou 2h antes) -> "1h_antes" (opção mais próxima) e anote o horário pedido em "descricao".
     * Se pedir aviso em caso de atraso -> "atraso_30m".
     * Se pedir na hora exata ou não especificar antecedência -> "no_horario".

6. "prioridade" ("baixa" | "media" | "alta"):
   - Se citar "alta", "urgente" ou "crítica" -> "alta". Se citar "baixa" -> "baixa". Se não citar -> "media".

7. "perene" (boolean):
   - true APENAS se citar tarefa fixa, perene, permanente ou diária sem prazo. Caso contrário, false.

8. "destino" ("CI's" | "GGL" | "LOJA" | "Eu"):
   - Se for compromisso pessoal (ex: médico, dentista, particular, "pra mim") -> "Eu".
   - Se citar explicitamente Comunicado Interno / CI -> "CI's".
   - Se citar explicitamente avisar todo o grupo / GGL / regional -> "GGL".
   - Se citar explicitamente avisar a loja / equipe da loja -> "LOJA".
   - Caso não especifique outro destino, mantenha "${defaultDestino}".

9. "icone": escolha o ícone mais compatível entre:
   - ClipboardCheck (Checklist / Rotina)
   - Tag (Precificação / Cartaz)
   - Store (Loja / Setor Lar)
   - Shirt (Moda / Araras)
   - Package (Estoque / Recebimento)
   - CreditCard (Crediário / Caixa)
   - Megaphone (Comunicado / Informe)
   - Users (Equipe / Reunião)
   - Smartphone (Eletrônicos / Digital / Vídeo)
   - Truck (Logística / CD)
   - FileText (Relatório / Planilha)
   - AlertTriangle (Urgência Operacional)
   - CalendarClock (Prazo / Agendamento / Médico / Compromisso)
   - ShoppingBag (Vendas / Sacola)

10. "forceRead" (boolean): true somente se pedir confirmação de leitura / "li e estou ciente"; senão false.`;

  try {
    const { text: rawJson, model } = await callGeminiGenerate({
      prompt,
      jsonSchema,
      timeoutMs: 14000,
    });

    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed.titulo === 'string' && parsed.titulo.trim()) {
      const titulo = parsed.titulo.trim().slice(0, 60);
      const descricao = String(parsed.descricao || cleanSpokenFillers(text)).trim();

      let prazoIsoWithOffset: string | null = null;
      if (typeof parsed.prazo === 'string' && parsed.prazo.trim() && parsed.prazo !== 'null') {
        const rawP = parsed.prazo.trim();
        const m = rawP.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/);
        if (m) {
          prazoIsoWithOffset = `${m[1]}:00${ref.offsetStr}`;
        }
      }

      const gerarPush = Boolean(parsed.gerarPush);
      const quandoNotificar: 'no_horario' | '1h_antes' | 'atraso_30m' =
        parsed.quandoNotificar === '1h_antes' || parsed.quandoNotificar === 'atraso_30m'
          ? parsed.quandoNotificar
          : 'no_horario';
      const prioridade: 'baixa' | 'media' | 'alta' =
        parsed.prioridade === 'alta' || parsed.prioridade === 'baixa'
          ? parsed.prioridade
          : 'media';
      const perene = Boolean(parsed.perene);
      const targetTab = mapDestinoToTab(parsed.destino, currentTab);
      const icone = LUCIDE_ICONS.includes(parsed.icone)
        ? parsed.icone
        : inferLucideIcon(text);
      const forceRead = Boolean(parsed.forceRead);

      const defaultFallbackDue = `${formatLocalDateTime(
        ref.year,
        ref.month,
        ref.day,
        Math.min(22, ref.hour + 1),
        0
      )}:00${ref.offsetStr}`;

      res.json({
        success: true,
        engine: model,
        data: {
          titulo,
          descricao,
          prazo: prazoIsoWithOffset,
          gerarPush,
          quandoNotificar,
          prioridade,
          perene,
          destino: mapTabToDestinoLabel(targetTab),
          icone,
          // Campos compatíveis com o frontend
          title: titulo,
          description: descricao,
          dueDate: prazoIsoWithOffset || defaultFallbackDue,
          hasExplicitDueDate: Boolean(prazoIsoWithOffset),
          priority: prioridade,
          isPerennial: perene,
          targetTab,
          suggestedIcon: icone,
          forceRead,
          notifyEnabled: gerarPush,
          reminderOffsetsMin: mapQuandoToOffsets(gerarPush, quandoNotificar),
        },
      });
      return;
    }
  } catch (err: any) {
    console.warn('[AI parse-task fallback]:', err?.message);
  }

  res.json({
    success: true,
    engine: 'retail-nlp-fallback',
    data: fallbackParseTask(text, currentIso, currentTab),
  });
});

aiRouter.post('/smart-filter', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { query, currentIso } = req.body || {};
  if (!query || typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Informe a consulta (query).' });
    return;
  }

  const referenceTime = currentIso || new Date().toISOString();

  try {
    const prompt = `Você é o motor de busca semântica da Agenda Corporativa Pernambucanas.
Converta a frase do colaborador em filtros estruturados de tarefas.
Data atual: ${referenceTime}
Consulta: "${query.trim()}"

Retorne JSON com:
- targetTab: "group" | "individual" | "all"
- priority: "alta" | "media" | "baixa" | "all"
- status: "pending" | "done" | "rescheduled" | "all"
- dateScope: "today" | "tomorrow" | "overdue" | "all"
- forceReadOnly: boolean
- searchKeywords: array de palavras-chave substantivas (sem acentos, minúsculas) ou [] se a busca for só por status/prioridade/data
- explanation: frase amigável em português explicando o filtro aplicado (ex: "Exibindo tarefas urgentes do grupo pendentes para hoje").`;

    const { text: rawJson, model } = await callGeminiGenerate({
      prompt,
      jsonSchema: {
        type: 'OBJECT',
        properties: {
          targetTab: { type: 'STRING', enum: ['group', 'individual', 'all'] },
          priority: { type: 'STRING', enum: ['alta', 'media', 'baixa', 'all'] },
          status: { type: 'STRING', enum: ['pending', 'done', 'rescheduled', 'all'] },
          dateScope: { type: 'STRING', enum: ['today', 'tomorrow', 'overdue', 'all'] },
          forceReadOnly: { type: 'BOOLEAN' },
          searchKeywords: { type: 'ARRAY', items: { type: 'STRING' } },
          explanation: { type: 'STRING' },
        },
        required: [
          'targetTab',
          'priority',
          'status',
          'dateScope',
          'forceReadOnly',
          'searchKeywords',
          'explanation',
        ],
      },
      timeoutMs: 5500,
    });

    const parsed = JSON.parse(rawJson);
    if (parsed && parsed.targetTab) {
      res.json({
        success: true,
        engine: model,
        data: parsed,
      });
      return;
    }
  } catch (err: any) {
    console.warn('[AI smart-filter fallback]:', err?.message);
  }

  res.json({
    success: true,
    engine: 'retail-nlp-fallback',
    data: fallbackSmartFilter(query),
  });
});

function fallbackPolishPtBr(raw: string): string {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => {
      const words = line.trim().split(/\s+/).filter(Boolean);
      const deduped: string[] = [];
      for (const w of words) {
        const prev = deduped[deduped.length - 1];
        if (prev && prev.toLowerCase() === w.toLowerCase()) continue;
        deduped.push(w);
      }
      const joined = deduped.join(' ');
      if (!joined) return '';
      return joined.charAt(0).toUpperCase() + joined.slice(1);
    })
    .filter(Boolean);
  return lines.join('\n');
}

aiRouter.post('/polish-text', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const text = String(req.body?.text || '').trim();
  const mode = String(req.body?.mode || 'notes');
  const storeLabel = String(req.body?.storeLabel || '').trim();

  if (!text) {
    res.status(400).json({ error: 'Texto vazio para revisão.' });
    return;
  }

  const trimmed = text.slice(0, 12000);

  try {
    const styleInstruction =
      mode === 'commitments'
        ? 'Organize como lista de compromissos objetivos, um compromisso por linha (sem numeração ou marcadores extras), prontos para cobrança na próxima visita.'
        : 'Organize em parágrafos claros e objetivos (ou tópicos curtos quando houver vários assuntos), com tom executivo e profissional.';

    const prompt = `Você é um revisor corporativo especialista em Português do Brasil (PT-BR) do varejo (Pernambucanas).
Revise a anotação abaixo, que foi capturada por ditado de voz durante uma visita regional${
      storeLabel ? ` na loja "${storeLabel}"` : ''
    }.

Regras obrigatórias:
1. Corrija ortografia, acentuação, concordância verbal/nominal, pontuação e letras maiúsculas (inclusive nomes próprios, cidades e lojas).
2. Elimine palavras dobradas, gaguejos ou repetições acidentais causadas pelo reconhecimento de voz.
3. NÃO invente fatos, números ou informações que não estejam no texto original.
4. Mantenha 100% do sentido original do Diretor Regional.
5. ${styleInstruction}
6. Retorne APENAS o texto revisado final, sem comentários introdutórios nem aspas.

Texto original:
"""
${trimmed}
"""`;

    const { text: polished, model } = await callGeminiGenerate({
      prompt,
      timeoutMs: 8000,
    });

    if (polished) {
      res.json({
        success: true,
        engine: model,
        polishedText: polished,
      });
      return;
    }
  } catch (err: any) {
    console.warn('[AI polish-text fallback]:', err?.message);
  }

  res.json({
    success: true,
    engine: 'local-fallback',
    polishedText: fallbackPolishPtBr(trimmed),
  });
});
