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

function fallbackParseTask(text: string, baseIso?: string) {
  const now = baseIso ? new Date(baseIso) : new Date();
  const due = new Date(now);
  const n = normalize(text);

  if (n.includes('depois de amanha')) {
    due.setDate(due.getDate() + 2);
  } else if (n.includes('amanha')) {
    due.setDate(due.getDate() + 1);
  } else {
    const dateMatch = text.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (dateMatch) {
      const day = parseInt(dateMatch[1], 10);
      const month = parseInt(dateMatch[2], 10) - 1;
      const year = dateMatch[3]
        ? dateMatch[3].length === 2
          ? 2000 + parseInt(dateMatch[3], 10)
          : parseInt(dateMatch[3], 10)
        : due.getFullYear();
      due.setFullYear(year, month, day);
    }
  }

  const timeMatch = n.match(/(?:as|a|às|\b)(\d{1,2})(?:h|:)(\d{2})?\b/);
  if (timeMatch) {
    const h = Math.min(23, Math.max(0, parseInt(timeMatch[1], 10)));
    const m = timeMatch[2] ? Math.min(59, Math.max(0, parseInt(timeMatch[2], 10))) : 0;
    due.setHours(h, m, 0, 0);
  } else if (n.includes('manha')) {
    due.setHours(9, 0, 0, 0);
  } else if (n.includes('tarde')) {
    due.setHours(14, 0, 0, 0);
  } else if (n.includes('fechamento') || n.includes('noite')) {
    due.setHours(19, 0, 0, 0);
  } else {
    due.setHours(Math.min(22, due.getHours() + 1), 0, 0, 0);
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

  const cleanedTitle = text
    .replace(/^(amanh[ãa]|hoje|depois de amanh[ãa])\s*/i, '')
    .replace(/^[àa]s?\s*\d{1,2}(?:h|:)\d{0,2}\s*/i, '')
    .replace(/\s*(e\s+)?avisar todo o grupo.*$/i, '')
    .replace(/\s*com prioridade (alta|m[eé]dia|baixa).*$/i, '')
    .trim();

  const finalTitle =
    cleanedTitle.length >= 4
      ? cleanedTitle.charAt(0).toUpperCase() + cleanedTitle.slice(1)
      : text.trim().slice(0, 90);

  return {
    title: finalTitle.slice(0, 120),
    description: `Criada via Assistente IA: "${text.trim()}"`,
    dueDate: due.toISOString(),
    priority,
    targetTab: (isGroup ? 'group' : 'individual') as 'group' | 'individual',
    suggestedIcon: inferLucideIcon(text),
    forceRead,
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

  const referenceTime = currentIso || new Date().toISOString();

  try {
    const ai = getGenAiClient();
    const prompt = `Você é o assistente corporativo de operações de loja da Pernambucanas.
Converta o pedido do colaborador em uma tarefa estruturada.
Data/hora atual de referência (ISO 8601): ${referenceTime}
Pedido do colaborador: "${text.trim()}"

Regras:
- title: título objetivo de 1 linha (máx 90 caracteres), começando com verbo ou substantivo claro.
- description: resumo operacional claro e completo da atividade solicitada.
- dueDate: data/hora calculada em formato ISO 8601 com fuso horário local preservado ou UTC.
- priority: estritamente "alta", "media" ou "baixa".
- targetTab: "group" se mencionar grupo, equipe, loja toda ou avisar todos; caso contrário "individual".
- suggestedIcon: escolha 1 ícone da lista [${LUCIDE_ICONS.join(', ')}].
- forceRead: true se pedir confirmação de leitura / ciência obrigatória; senão false.`;

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ['alta', 'media', 'baixa'] },
              targetTab: { type: Type.STRING, enum: ['group', 'individual'] },
              suggestedIcon: { type: Type.STRING },
              forceRead: { type: Type.BOOLEAN },
            },
            required: ['title', 'description', 'dueDate', 'priority', 'targetTab', 'suggestedIcon'],
          },
        },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Gemini timeout')), 7000)),
    ]);

    const parsed = JSON.parse(response.text || '{}');
    if (parsed && parsed.title && parsed.dueDate) {
      res.json({
        success: true,
        engine: 'gemini-2.5-flash',
        data: {
          title: String(parsed.title).slice(0, 120),
          description: String(parsed.description || text),
          dueDate: parsed.dueDate,
          priority: ['alta', 'media', 'baixa'].includes(parsed.priority) ? parsed.priority : 'media',
          targetTab: parsed.targetTab === 'group' ? 'group' : 'individual',
          suggestedIcon: LUCIDE_ICONS.includes(parsed.suggestedIcon)
            ? parsed.suggestedIcon
            : inferLucideIcon(text),
          forceRead: Boolean(parsed.forceRead),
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
    data: fallbackParseTask(text, referenceTime),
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
