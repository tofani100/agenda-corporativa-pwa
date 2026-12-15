import { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../services/firebase';

const CLOUD_RUN_BASE = (import.meta.env.VITE_CLOUD_RUN_URL || '').replace(/\/$/, '');

export interface ContinuousVoiceRecorderState {
  supported: boolean;
  recordingTarget: string | null;
  transcribingTarget: string | null;
  elapsedSec: number;
  error: string | null;
  startRecording: (
    targetId: string,
    onTranscribed: (text: string) => void,
    storeLabel?: string
  ) => Promise<void>;
  stopRecording: () => void;
  cancelRecording: () => void;
}

function pickBestAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao ler o áudio gravado.'));
    reader.readAsDataURL(blob);
  });
}

export function formatRecordingTimer(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Hook de gravação contínua de voz (MediaRecorder + transcrição Gemini ao finalizar).
 * - Nunca interrompe em pausas de silêncio ou reflexão.
 * - Só finaliza e transcreve quando o usuário toca explicitamente no botão de parar.
 */
export function useContinuousVoiceRecorder(): ContinuousVoiceRecorderState {
  const [recordingTarget, setRecordingTarget] = useState<string | null>(null);
  const [transcribingTarget, setTranscribingTarget] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callbackRef = useRef<((text: string) => void) | null>(null);
  const targetRef = useRef<string | null>(null);
  const storeLabelRef = useRef<string>('');
  const cancelledRef = useRef<boolean>(false);

  const supported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignora
        }
      });
      streamRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignora
      }
    }
    cleanupMedia();
    chunksRef.current = [];
    targetRef.current = null;
    callbackRef.current = null;
    setRecordingTarget(null);
    setElapsedSec(0);
  }, [cleanupMedia]);

  const stopRecording = useCallback(() => {
    cancelledRef.current = false;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupMedia();
        setRecordingTarget(null);
      }
    } else {
      cleanupMedia();
      setRecordingTarget(null);
    }
  }, [cleanupMedia]);

  const startRecording = useCallback(
    async (
      targetId: string,
      onTranscribed: (text: string) => void,
      storeLabel = ''
    ) => {
      if (!supported) {
        setError('Seu navegador não suporta gravação contínua de áudio.');
        return;
      }

      // Se já estava gravando em outro campo, cancela o anterior
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        cancelRecording();
      }

      setError(null);
      cancelledRef.current = false;
      chunksRef.current = [];
      targetRef.current = targetId;
      callbackRef.current = onTranscribed;
      storeLabelRef.current = storeLabel;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;

        const preferredMime = pickBestAudioMimeType();
        const options: MediaRecorderOptions = {};
        if (preferredMime) options.mimeType = preferredMime;
        options.audioBitsPerSecond = 24000;

        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, options);
        } catch {
          recorder = new MediaRecorder(stream);
        }

        recorderRef.current = recorder;

        recorder.ondataavailable = (ev: BlobEvent) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          const wasCancelled = cancelledRef.current;
          const activeTarget = targetRef.current;
          const cb = callbackRef.current;
          const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
          const capturedChunks = [...chunksRef.current];

          cleanupMedia();
          chunksRef.current = [];
          setRecordingTarget(null);
          setElapsedSec(0);

          if (wasCancelled || !activeTarget || capturedChunks.length === 0) {
            return;
          }

          const blob = new Blob(capturedChunks, { type: mimeType });
          if (blob.size < 400) {
            setError('Áudio muito curto. Fale um pouco mais antes de finalizar.');
            return;
          }

          setTranscribingTarget(activeTarget);
          setError(null);

          try {
            const audioBase64 = await blobToBase64(blob);
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken || !CLOUD_RUN_BASE) {
              throw new Error('Sessão ou servidor de transcrição indisponível.');
            }

            const resp = await fetch(`${CLOUD_RUN_BASE}/api/ai/transcribe-audio`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                audioBase64,
                mimeType,
                storeLabel: storeLabelRef.current,
              }),
            });

            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || !data.success) {
              throw new Error(data.error || 'Falha ao transcrever o áudio.');
            }

            const transcript = String(data.text || '').trim();
            if (!transcript) {
              setError('Nenhuma fala detectada na gravação. Tente falar mais próximo ao microfone.');
              return;
            }

            cb?.(transcript);
          } catch (err: any) {
            console.error('[ContinuousVoice Transcribe Error]:', err);
            setError(err?.message || 'Não foi possível transcrever o áudio. Tente novamente.');
          } finally {
            setTranscribingTarget(null);
          }
        };

        // Captura em blocos de 1s continuamente — nunca para no silêncio
        recorder.start(1000);
        setRecordingTarget(targetId);
        setElapsedSec(0);
        timerRef.current = setInterval(() => {
          setElapsedSec((prev) => prev + 1);
        }, 1000);
      } catch (err: any) {
        cleanupMedia();
        setRecordingTarget(null);
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          setError('Permissão do microfone negada. Libere o microfone nas configurações do navegador.');
        } else if (err?.name === 'NotFoundError') {
          setError('Nenhum microfone encontrado neste dispositivo.');
        } else {
          setError('Não foi possível abrir o microfone. Verifique se outro aplicativo está usando o áudio.');
        }
      }
    },
    [supported, cancelRecording, cleanupMedia]
  );

  useEffect(() => {
    return () => {
      cancelRecording();
    };
  }, [cancelRecording]);

  return {
    supported,
    recordingTarget,
    transcribingTarget,
    elapsedSec,
    error,
    startRecording,
    stopRecording,
    cancelRecording,
  };
}
