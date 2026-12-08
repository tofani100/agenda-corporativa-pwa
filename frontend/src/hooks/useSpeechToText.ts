import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function normalizeToken(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Remove repetições imediatas dentro do próprio trecho falado (ex: "registro registro das" -> "registro das")
 * e faz fusão inteligente com o final do texto anterior para eliminar sobreposição cumulativa do Android.
 */
export function mergeSpeechText(prevText: string, rawChunk: string): string {
  const cleanedRaw = rawChunk.replace(/\s+/g, ' ').trim();
  if (!cleanedRaw) return prevText;

  // 1. Deduplica palavras ou pequenas sequências repetidas consecutivamente dentro do próprio chunk
  const rawWords = cleanedRaw.split(' ');
  const dedupedWords: string[] = [];
  for (let i = 0; i < rawWords.length; i++) {
    const wNorm = normalizeToken(rawWords[i]);
    const prevNorm =
      dedupedWords.length > 0 ? normalizeToken(dedupedWords[dedupedWords.length - 1]) : '';
    if (wNorm && wNorm === prevNorm) continue;
    dedupedWords.push(rawWords[i]);
  }

  // Deduplica frases curtas repetidas em sequência (2 a 6 palavras)
  const finalWords: string[] = [];
  let idx = 0;
  while (idx < dedupedWords.length) {
    let skipped = false;
    for (let len = 6; len >= 2; len--) {
      if (finalWords.length >= len && idx + len <= dedupedWords.length) {
        let match = true;
        for (let k = 0; k < len; k++) {
          if (
            normalizeToken(finalWords[finalWords.length - len + k]) !==
            normalizeToken(dedupedWords[idx + k])
          ) {
            match = false;
            break;
          }
        }
        if (match) {
          idx += len;
          skipped = true;
          break;
        }
      }
    }
    if (!skipped) {
      finalWords.push(dedupedWords[idx]);
      idx += 1;
    }
  }

  const chunkWords = finalWords;
  if (chunkWords.length === 0) return prevText;

  const trimmedPrev = prevText.trimEnd();
  if (!trimmedPrev) {
    const first = chunkWords.join(' ');
    return first.charAt(0).toUpperCase() + first.slice(1);
  }

  // 2. Verifica sobreposição entre o final de prevText e o início de chunkWords (bug clássico do Android)
  const prevWords = trimmedPrev.split(/\s+/);
  const maxOverlap = Math.min(12, prevWords.length, chunkWords.length);
  let overlapLen = 0;

  for (let len = maxOverlap; len >= 1; len--) {
    let matches = true;
    for (let k = 0; k < len; k++) {
      if (
        normalizeToken(prevWords[prevWords.length - len + k]) !==
        normalizeToken(chunkWords[k])
      ) {
        matches = false;
        break;
      }
    }
    if (matches) {
      overlapLen = len;
      break;
    }
  }

  const remainder = chunkWords.slice(overlapLen);
  if (remainder.length === 0) {
    return prevText;
  }

  const addition = remainder.join(' ');
  const endsWithNewline = prevText.endsWith('\n');
  const endsWithSentencePunct = /[.!?]\s*$/.test(trimmedPrev);
  const formattedAddition =
    endsWithNewline || endsWithSentencePunct
      ? addition.charAt(0).toUpperCase() + addition.slice(1)
      : addition;

  const sep = endsWithNewline ? '' : ' ';
  return `${prevText.endsWith(' ') || endsWithNewline ? prevText : trimmedPrev}${sep}${formattedAddition}`;
}

export interface UseSpeechToTextReturn {
  supported: boolean;
  listeningTarget: string | null;
  interimText: string;
  error: string | null;
  startListening: (targetId: string, onFinalChunk: (text: string) => void) => void;
  stopListening: () => void;
}

/**
 * Hook de ditado contínuo Voz-para-Texto (pt-BR) calibrado para Android Chrome, Samsung Internet, Edge e Safari.
 * No Android, usa ciclos curtos (continuous=false) com reinício automático e deduplicação de sobreposição
 * para impedir definitivamente a duplicação de palavras do Chromium mobile.
 */
export function useSpeechToText(): UseSpeechToTextReturn {
  const [supported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [listeningTarget, setListeningTarget] = useState<string | null>(null);
  const [interimText, setInterimText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const activeTargetRef = useRef<string | null>(null);
  const onChunkRef = useRef<((text: string) => void) | null>(null);
  const manualStopRef = useRef<boolean>(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    activeTargetRef.current = null;
    onChunkRef.current = null;
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    setListeningTarget(null);
    setInterimText('');
    if (recRef.current) {
      try {
        recRef.current.onresult = null;
        recRef.current.onend = null;
        recRef.current.onerror = null;
        recRef.current.stop();
      } catch {
        // ignora erro se já estiver parado
      }
      recRef.current = null;
    }
  }, []);

  const launchCycle = useCallback((targetId: string) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || manualStopRef.current || activeTargetRef.current !== targetId) return;

    const isAndroid =
      typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

    const rec = new Ctor();
    rec.lang = 'pt-BR';
    // No Android, continuous=false impede o bug do Chromium mobile que reenvia resultados cumulativos duplicados
    rec.continuous = !isAndroid;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    // Rastreia índices já confirmados nesta instância para nunca emitir o mesmo resultado 2 vezes
    const emittedIndices = new Set<number>();

    rec.onresult = (event) => {
      if (manualStopRef.current || activeTargetRef.current !== targetId) return;

      let interim = '';
      const newFinals: string[] = [];

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = (res[0]?.transcript || '').trim();
        if (!text) continue;

        if (res.isFinal) {
          if (!emittedIndices.has(i)) {
            emittedIndices.add(i);
            newFinals.push(text);
          }
        } else {
          interim = interim ? `${interim} ${text}` : text;
        }
      }

      setInterimText(interim);

      if (newFinals.length > 0 && onChunkRef.current) {
        const combined = newFinals.join(' ').trim();
        if (combined) {
          onChunkRef.current(combined);
        }
      }
    };

    rec.onerror = (ev) => {
      const code = ev?.error || '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setError('Permissão do microfone negada. Libere o microfone nas configurações do navegador.');
        manualStopRef.current = true;
        activeTargetRef.current = null;
        setListeningTarget(null);
        setInterimText('');
      } else if (code === 'no-speech' || code === 'aborted') {
        // silêncio temporário ou parada normal — reinicia limpo no onend
      } else {
        setError('Oscilação no microfone. Toque novamente para continuar ditando.');
      }
    };

    rec.onend = () => {
      if (recRef.current === rec) {
        recRef.current = null;
      }
      setInterimText('');
      if (!manualStopRef.current && activeTargetRef.current === targetId) {
        // Pequena pausa (120ms) antes do próximo ciclo evita captura duplicada do buffer de áudio no Android
        restartTimerRef.current = setTimeout(() => {
          launchCycle(targetId);
        }, 120);
      } else if (activeTargetRef.current === targetId) {
        activeTargetRef.current = null;
        setListeningTarget(null);
      }
    };

    recRef.current = rec;
    try {
      rec.start();
    } catch {
      setError('Não foi possível iniciar o microfone agora.');
      activeTargetRef.current = null;
      setListeningTarget(null);
    }
  }, []);

  const startListening = useCallback(
    (targetId: string, onFinalChunk: (text: string) => void) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setError(
          'Reconhecimento de voz não suportado neste navegador. Use Chrome ou o ditado do teclado.'
        );
        return;
      }

      // Se tocar novamente no mesmo campo, interrompe a gravação
      if (activeTargetRef.current === targetId) {
        stopListening();
        return;
      }

      // Encerra qualquer sessão anterior em outro campo
      stopListening();

      setError(null);
      setInterimText('');
      manualStopRef.current = false;
      activeTargetRef.current = targetId;
      onChunkRef.current = onFinalChunk;
      setListeningTarget(targetId);

      launchCycle(targetId);
    },
    [launchCycle, stopListening]
  );

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  return {
    supported,
    listeningTarget,
    interimText,
    error,
    startListening,
    stopListening,
  };
}
