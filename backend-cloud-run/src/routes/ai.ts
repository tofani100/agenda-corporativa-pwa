import { Router, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { AuthenticatedRequest, requireFirebaseAuth } from '../middleware/auth.js';

export const aiRouter = Router();

const LUCIDE_ICONS = [
  'ClipboardCheck',
  'Tag',
  'Package',
  'ShoppingBag',
  'Sparkles',
  'AlertTriangle',
  'Megaphone',
  'Users',
  'CreditCard',
  'FileText',
  'CalendarClock',
  'Store',
  'Truck',
  'Shirt',
  'Smartphone',
  'CheckCircle2',
];

function getGenAiClient(): GoogleGenAI {
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
  }
  return new GoogleGenAI({
    vertexai: true,
    project: process.env.GCP_PROJECT_ID || 'golden-formula-bv7sv',
    location: process.env.GCP_VERTEX_LOCATION || 'us-central1',
  });
}

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function inferLucideIcon(raw: string): string {
  const n = normalize(raw);
  if (n.includes('prec') || n.includes('etiqueta') || n.includes('cartaz') || n.includes('oferta')) return 'Tag';
  if (n.includes('estoque') || n.includes('caixa') || n.includes('mercadoria') || n.includes('receb')) return 'Package';
  if (n.includes('caminhao') || n.includes('entrega') || n.includes('frete') || n.includes('cd')) return 'Truck';
  if (n.includes('arara') || n.includes('roupa') || n.includes('moda') || n.includes('cabide') || n.includes('vestuario')) return 'Shirt';
  if (n.includes('celular') || n.includes('tablet') || n.includes('eletron')) return 'Smartphone';
  if (n.includes('crediario') || n.includes('cartao') || n.includes('pix') || n.includes('pdv')) return 'CreditCard';
  if (n.includes('reuniao') || n.includes('equipe') || n.includes('grupo') || n.includes('alinhamento')) return 'Users';
  if (n.includes('aviso') || n.includes('comunicado') || n.includes('informe') || n.includes('avisar')) return 'Megaphone';
  if (n.includes('relatorio') || n.includes('planilha') || n.includes('pdf') || n.includes('documento')) return 'FileText';
  if (n.includes('urgente') || n.includes('atras') || n.includes('critico')) return 'AlertTriangle';
  if (n.includes('loja') || n.includes('vitrine') || n.includes('setor') || n.includes('lar')) return 'Store';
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
  // Se o cliente já enviou ISO local com offset (ex: 2026-12-08T08:05:00-03:00), preserva exatamente os dígitos locais!
  if (baseIso) {
    const m = baseIso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?([+-]\d{2}:\d{2})$/);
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
  // Converte UTC para America/Sao_Paulo (-03:00)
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

function formatIsoWithOffset(
  year: number,
  month1: number,
  day: number,
  hour: number,
  minute: number,
  offsetStr = '-03:00'
): string {
  // Normaliza overflow de dias/meses usando UTC puro sem interferência do fuso do servidor
  const norm = new Date(Date.UTC(year, month1 - 1, day, hour, minute, 0));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${norm.getUTCFullYear()}-${pad(norm.getUTCMonth() + 1)}-${pad(
    norm.getUTCDate()
  )}T${pad(norm.getUTCHours())}:${pad(norm.getUTCMinutes())}:00${offsetStr}`;
}

function detectNotificationIntent(text: string): {
  notifyEnabled: boolean;
  reminderOffsetsMin: number[];
} {
  const n = normalize(text);
  const wantsOneHourBefore =
    /\b(1|uma)\s*(h|hora)\s*antes\b/.test(n) || n.includes('1h antes');
  const wantsOnTime =
    n.includes('no horario') || n.includes('na hora') || n.includes('pontualmente');
  const wantsOverdue =
    n.includes('atraso') || n.includes('30 min') || n.includes('meia hora depois');
  const wantsNotify =
    wantsOneHourBefore ||
    wantsOnTime ||
    wantsOverdue ||
    /\b(lembre|lembrar|lembrete|notifica|notifique|avise|avisar|alerta|push)\b/.test(n);

  if (!wantsNotify) {
    return { notifyEnabled: false, reminderOffsetsMin: [] };
  }

  const offsets: number[] = [];
  if (wantsOneHourBefore) offsets.push(-60);
  if (wantsOnTime) offsets.push(0);
  if (wantsOverdue) offsets.push(30);
  if (offsets.length === 0) offsets.push(0);

  return { notifyEnabled: true, reminderOffsetsMin: offsets };
}

function fallbackParseTask(text: string, baseIso?: string) {
  const ref = getBrazilNowParts(baseIso);
  let year = ref.year;
  let month = ref.month;
  let day = ref.day;
  let hour = Math.min(22, ref.hour + 1);
  let minute = 0;
  const n = normalize(text);

  if (n.includes('depois de amanha')) {
    day += 2;
  } else if (n.includes('amanha')) {
    day += 1;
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
    }
  }

  // Suporta "10:00", "10h", "10h30", "10 horas", "às 10 da manhã"
  const timeMatch =
    n.match(/(?:as|a|\b)(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b/) ||
    n.match(/(?:as|a|\b)(\d{1,2})\s*horas?(?:\s*e\s*(\d{1,2}))?\b/) ||
    n.match(/\bas\s+(\d{1,2})(?:\s+da\s+(?:manha|tarde|noite))?\b/);
  if (timeMatch) {
    let h = Math.min(23, Math.max(0, parseInt(timeMatch[1], 10)));
    const m = timeMatch[2] ? Math.min(59, Math.max(0, parseInt(timeMatch[2], 10))) : 0;
    if (h >= 1 && h <= 11 && (n.includes('da tarde') || n.includes('da noite'))) {
      h += 12;
    }
    hour = h;
    minute = m;
  } else if (n.includes('meio dia') || n.includes('meio-dia')) {
    hour = 12;
  } else if (n.includes('manha')) {
    hour = 9;
  } else if (n.includes('tarde')) {
    hour = 14;
  } else if (n.includes('fechamento') || n.includes('noite')) {
    hour = 19;
  }

  let priority: 'alta' | 'media' | 'baixa' = 'media';
  if (n.includes('prioridade alta') || n.includes('urgente') || n.includes('critico') || n.includes('imediato')) {
    priority = 'alta';
  } else if (n.includes('prioridade baixa') || n.includes('quando puder') || n.includes('sem pressa')) {
    priority = 'baixa';
  }

  const isGroup =
    n.includes('grupo') ||
    n.includes('equipe') ||
    n.includes('todos') ||
    n.includes('loja toda') ||
    n.includes('avisar todo');

  const forceRead =
    n.includes('ciente') ||
    n.includes('leitura obrigatoria') ||
    n.includes('confirmar leitura');

  const { notifyEnabled, reminderOffsetsMin } = detectNotificationIntent(text);

  // Remove frases de comando, data, horário e instruções de notificação — deixando APENAS o assunto central
  let cleanedTitle = text
    // Corta cláusulas de pedido de alerta/notificação do meio até o fim
    .replace(/\b(e\s+)?(quero\s+que\s+(voc[êe]\s+)?)?(me\s+)?(envie|enviar|mande|mandar|gere|gerar|dispare|disparar|notifique|avise)\s+(para\s+mim\s+|pra\s+mim\s+)?(uma?\s+)?(notifica[çc][ãa]o|alerta|lembrete|push).*$/gi, ' ')
    .replace(/\b(por favor|oi|ol[áa])\b/gi, ' ')
    .replace(/\b(agende|agendar|crie|criar|cadastre|cadastrar|marque|marcar|coloque|colocar|anote|anotar)(\s+para\s+mim|\s+pra\s+mim|\s+na\s+agenda)?(\s+que)?\b/gi, ' ')
    .replace(/\b(me\s+)?(lembre|lembra|avise|avisa|notifique|notifica)(\s+de)?(\s+que)?\b/gi, ' ')
    .replace(/\b(uma|1)\s*(h|hora)\s*antes\b/gi, ' ')
    .replace(/\b(no\s+hor[áa]rio|na\s+hora|com\s+atraso)\b/gi, ' ')
    .replace(/\b(depois\s+de\s+amanh[ãa]|amanh[ãa]|hoje)\b/gi, ' ')
    .replace(/\b(eu\s+terei|terei|eu\s+tenho|tenho\s+que|tenho\s+uma?|tenho|preciso\s+de|preciso|vou\s+ter|haver[áa]|vai\s+ter)\b/gi, ' ')
    .replace(/\b[àa]s?\s*\d{1,2}\s*(?:(?:h|:)\s*\d{0,2}|horas?(?:\s*e\s*\d{1,2})?)(\s+da\s+(manh[ãa]|tarde|noite))?\b/gi, ' ')
    .replace(/\bda\s+(manh[ãa]|tarde|noite)\b/gi, ' ')
    .replace(/\s*(e\s+)?avisar todo o grupo.*$/i, ' ')
    .replace(/\s*com prioridade (alta|m[eé]dia|baixa).*$/i, ' ')
    .replace(/^(que|de|do|da|em|no|na|para|pra|com|um|uma)\s+/i, '')
    .replace(/^[,.;:\-\s]+|[,.;:\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanedTitle.length < 2) {
    cleanedTitle = text.trim().slice(0, 60);
  }
  cleanedTitle = cleanedTitle.charAt(0).toUpperCase() + cleanedTitle.slice(1);

  return {
    title: cleanedTitle.slice(0, 80),
    description: '',
    dueDate: formatIsoWithOffset(year, month, day, hour, minute, ref.offsetStr),
    priority,
    targetTab: (isGroup ? 'group' : 'individual') as 'group' | 'individual',
    suggestedIcon: inferLucideIcon(text),
    forceRead,
    notifyEnabled,
    reminderOffsetsMin,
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
    explanation: parts.length > 0 ? `Filtro IA ativo: ${parts.join(' • ')}` : 'Exibindo tarefas correspondentes à sua busca',
  };
}

aiRouter.post('/parse-task', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { text, currentIso } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Informe o comando em linguagem natural (text).' });
    return;
  }

  const ref = getBrazilNowParts(typeof currentIso === 'string' ? currentIso : undefined);
  const referenceLocalIso = formatIsoWithOffset(
    ref.year,
    ref.month,
    ref.day,
    ref.hour,
    ref.minute,
    ref.offsetStr
  );
  const localIntent = detectNotificationIntent(text);

  try {
    const ai = getGenAiClient();
    const prompt = `Você é um assistente pessoal executivo inteligente (Português do Brasil) da Agenda Corporativa Pernambucanas.
Converta o comando falado pelo usuário em uma tarefa limpa e ultra-objetiva — aja como um assistente humano executivo, NUNCA copie a frase ditada.

Data/hora atual do usuário (fuso ${ref.offsetStr}): ${referenceLocalIso}
Comando falado: "${text.trim()}"

Regras obrigatórias:
1. title: título ULTRA-CURTO e DIRETO (2 a 6 palavras, máx 50 caracteres) contendo APENAS o assunto/ação central da tarefa.
   - PROIBIDO colocar palavras de data ("hoje", "amanhã", "segunda") no título — a data já vai em dueDate.
   - PROIBIDO colocar horários ("às 10h", "10 horas da manhã", "às 08:00") no título — o horário já vai em dueDate.
   - PROIBIDO colocar frases de comando ou notificação ("agende para mim", "me lembre", "eu terei", "quero que você me envie um alerta", "uma hora antes").
   - Exemplos perfeitos:
     * "Agende para mim que às 10 horas da manhã eu terei vídeo quero que você me envie um alerta" -> title: "Videoconferência" (ou "Vídeo")
     * "Me lembre que amanhã eu tenho médico às 8:00 da manhã envie uma notificação uma hora antes" -> title: "Consulta médica"
     * "Amanhã às 14h tenho reunião de resultados com gerentes" -> title: "Reunião de resultados com gerentes"
2. description: resumo breve apenas se houver detalhes extras relevantes além do título; se o título já resume tudo, retorne "" (string vazia). NUNCA escreva "Criada via Assistente IA".
3. dueDate: data e HORA DO COMPROMISSO/PRAZO no formato ISO 8601 com o MESMO fuso horário "${ref.offsetStr}" (ex: "2026-12-09T10:00:00${ref.offsetStr}").
   - NUNCA subtraia 1 hora do dueDate quando o usuário pedir "notificar 1 hora antes"! O dueDate é a hora do evento, e a antecedência vai em reminderOffsetsMin ([-60]).
   - NUNCA retorne fuso "Z" (UTC). Use sempre "${ref.offsetStr}".
4. notifyEnabled: true se o usuário pediu para lembrar, notificar, avisar ou enviar alerta/push; caso contrário false.
5. reminderOffsetsMin: lista de inteiros escolhidos entre [-60, 0, 30]:
   - -60 = 1 hora antes (use quando pedir "1 hora antes" / "uma hora antes")
   - 0 = no horário exato (use quando pedir "no horário" ou um lembrete genérico sem antecedência específica)
   - 30 = 30 minutos após atraso
   - Se notifyEnabled for false, retorne [].
6. priority: estritamente "alta", "media" ou "baixa".
7. targetTab: "group" se mencionar grupo, equipe, GGL ou avisar todos; "store" se mencionar só a loja; caso contrário "individual".
8. suggestedIcon: escolha 1 ícone da lista [${LUCIDE_ICONS.join(', ')}].
9. forceRead: true somente se pedir confirmação de leitura / "li e estou ciente"; senão false.`;

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingBudget: 0 },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ['alta', 'media', 'baixa'] },
              targetTab: { type: Type.STRING, enum: ['group', 'store', 'individual'] },
              suggestedIcon: { type: Type.STRING },
              forceRead: { type: Type.BOOLEAN },
              notifyEnabled: { type: Type.BOOLEAN },
              reminderOffsetsMin: { type: Type.ARRAY, items: { type: Type.INTEGER } },
            },
            required: [
              'title',
              'description',
              'dueDate',
              'priority',
              'targetTab',
              'suggestedIcon',
              'notifyEnabled',
              'reminderOffsetsMin',
            ],
          },
        },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Gemini timeout')), 8000)),
    ]);

    const parsed = JSON.parse(response.text || '{}');
    if (parsed && parsed.title && parsed.dueDate) {
      // Garante que dueDate nunca chegue com "Z" deslocando -3h no Brasil
      let safeDueDate = String(parsed.dueDate).trim();
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z$/i.test(safeDueDate)) {
        safeDueDate = safeDueDate.replace(/(\.\d+)?Z$/i, ref.offsetStr);
      } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(safeDueDate)) {
        safeDueDate = `${safeDueDate}${ref.offsetStr}`;
      }

      const rawOffsets = Array.isArray(parsed.reminderOffsetsMin)
        ? parsed.reminderOffsetsMin
            .map((v: unknown) => Number(v))
            .filter((v: number) => v === -60 || v === 0 || v === 30)
        : [];
      const finalNotify = Boolean(parsed.notifyEnabled || localIntent.notifyEnabled);
      const finalOffsets = finalNotify
        ? rawOffsets.length > 0
          ? Array.from(new Set(rawOffsets))
          : localIntent.reminderOffsetsMin.length > 0
          ? localIntent.reminderOffsetsMin
          : [0]
        : [];

      res.json({
        success: true,
        engine: 'gemini-2.5-flash',
        data: {
          title: String(parsed.title).trim().slice(0, 90),
          description: String(parsed.description || '').trim(),
          dueDate: safeDueDate,
          priority: ['alta', 'media', 'baixa'].includes(parsed.priority) ? parsed.priority : 'media',
          targetTab:
            parsed.targetTab === 'group' || parsed.targetTab === 'store'
              ? parsed.targetTab
              : 'individual',
          suggestedIcon: LUCIDE_ICONS.includes(parsed.suggestedIcon)
            ? parsed.suggestedIcon
            : inferLucideIcon(text),
          forceRead: Boolean(parsed.forceRead),
          notifyEnabled: finalNotify,
          reminderOffsetsMin: finalOffsets,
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
    data: fallbackParseTask(text, referenceLocalIso),
  });
});

aiRouter.post('/smart-filter', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { query, currentIso } = req.body || {};
  if (!query || typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Informe o filtro desejado (query).' });
    return;
  }

  const referenceTime = currentIso || new Date().toISOString();

  try {
    const ai = getGenAiClient();
    const prompt = `Você é o assistente de filtragem inteligente da Agenda Corporativa Pernambucanas.
Traduza o pedido do colaborador em filtros estruturados.
Data/hora atual: ${referenceTime}
Pedido: "${query.trim()}"`;

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              targetTab: { type: Type.STRING, enum: ['group', 'individual', 'all'] },
              priority: { type: Type.STRING, enum: ['alta', 'media', 'baixa', 'all'] },
              status: { type: Type.STRING, enum: ['pending', 'done', 'rescheduled', 'all'] },
              dateScope: { type: Type.STRING, enum: ['today', 'tomorrow', 'overdue', 'all'] },
              forceReadOnly: { type: Type.BOOLEAN },
              searchKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              explanation: { type: Type.STRING },
            },
            required: ['targetTab', 'priority', 'status', 'dateScope', 'forceReadOnly', 'searchKeywords', 'explanation'],
          },
        },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Gemini timeout')), 6500)),
    ]);

    const parsed = JSON.parse(response.text || '{}');
    if (parsed && parsed.targetTab) {
      res.json({
        success: true,
        engine: 'gemini-2.5-flash',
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

/**
 * POST /api/ai/polish-text
 * Revisa e corrige anotações ditadas por voz em Português do Brasil profissional
 * (pontuação, ortografia, acentuação, remoção de palavras dobradas), sem inventar informações.
 */
aiRouter.post('/polish-text', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const text = String(req.body?.text || '').trim();
  const mode = String(req.body?.mode || 'notes'); // 'notes' | 'commitments'
  const storeLabel = String(req.body?.storeLabel || '').trim();

  if (!text) {
    res.status(400).json({ error: 'Texto vazio para revisão.' });
    return;
  }

  const trimmed = text.slice(0, 12000);

  try {
    const ai = getGenAiClient();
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

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini polish timeout')), 9500)
      ),
    ]);

    const polished = (response.text || '').trim();
    if (polished) {
      res.json({
        success: true,
        engine: 'gemini-2.5-flash',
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
