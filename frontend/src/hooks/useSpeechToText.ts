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

export interface UseSpeechToTextReturn {
  supported: boolean;
  listeningTarget: string | null;
  interimText: string;
  error: string | null;
  startListening: (targetId: string, onFinalChunk: (text: string) => void) => void;
  stopListening: () => void;
}

/**
 * Hook de ditado contínuo Voz-para-Texto (pt-BR) compatível com Chrome Android, Samsung Internet, Edge e Safari.
 * Suporta múltiplos campos na mesma tela identificando o campo ativo por `targetId`.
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

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    activeTargetRef.current = null;
    onChunkRef.current = null;
    setListeningTarget(null);
    setInterimText('');
    if (recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        // ignora erro se já estiver parado
      }
      recRef.current = null;
    }
  }, []);

  const startListening = useCallback(
    (targetId: string, onFinalChunk: (text: string) => void) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setError('Reconhecimento de voz não suportado neste navegador. Use Chrome ou teclado com ditado.');
        return;
      }

      // Se tocar novamente no mesmo campo, interrompe a gravação
      if (activeTargetRef.current === targetId) {
        stopListening();
        return;
      }

      // Encerra qualquer sessão anterior em outro campo
      if (recRef.current) {
        try {
          manualStopRef.current = true;
          recRef.current.stop();
        } catch {
          // noop
        }
        recRef.current = null;
      }

      setError(null);
      setInterimText('');
      manualStopRef.current = false;
      activeTargetRef.current = targetId;
      onChunkRef.current = onFinalChunk;
      setListeningTarget(targetId);

      const rec = new Ctor();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalChunk += text;
          } else {
            interim += text;
          }
        }
        setInterimText(interim.trim());
        const cleaned = finalChunk.trim();
        if (cleaned && onChunkRef.current) {
          onChunkRef.current(cleaned);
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
        } else if (code === 'no-speech') {
          // silêncio temporário — não mostra erro bloqueante
        } else if (code !== 'aborted') {
          setError('Oscilação no microfone. Toque novamente para continuar ditando.');
        }
      };

      rec.onend = () => {
        // No Android Chrome, o reconhecimento encerra após pausas; reinicia automaticamente se usuário não parou
        if (!manualStopRef.current && activeTargetRef.current === targetId) {
          try {
            rec.start();
            return;
          } catch {
            // se não puder reiniciar, finaliza limpo
          }
        }
        if (activeTargetRef.current === targetId) {
          activeTargetRef.current = null;
          setListeningTarget(null);
          setInterimText('');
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
    },
    [stopListening]
  );

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      if (recRef.current) {
        try {
          recRef.current.stop();
        } catch {
          // noop
        }
      }
    };
  }, []);

  return {
    supported,
    listeningTarget,
    interimText,
    error,
    startListening,
    stopListening,
  };
}
