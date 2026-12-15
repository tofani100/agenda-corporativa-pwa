import React, { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  Sparkles,
  Mic,
  MicOff,
  Loader2,
  PlusCircle,
  Filter,
  Send,
} from 'lucide-react';
import { AiParsedTask, AiSmartFilter, TaskTab } from '../types';
import { buildSmartFilterWithAi, parseTaskWithAi } from '../services/aiService';
import { mergeSpeechText } from '../hooks/useSpeechToText';
import {
  formatRecordingTimer,
  useContinuousVoiceRecorder,
} from '../hooks/useContinuousVoiceRecorder';

interface AiAssistantModalProps {
  open: boolean;
  initialMode?: 'create' | 'filter';
  currentTab?: TaskTab;
  onClose: () => void;
  onParsedTaskReady: (parsed: AiParsedTask) => void;
  onApplySmartFilter: (filter: AiSmartFilter, rawQuery: string) => void;
  onOpenManualCreate: () => void;
}

export const AiAssistantModal: React.FC<AiAssistantModalProps> = ({
  open,
  initialMode = 'create',
  currentTab = 'individual',
  onClose,
  onParsedTaskReady,
  onApplySmartFilter,
  onOpenManualCreate,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const titleId = useId();

  const [mode, setMode] = useState<'create' | 'filter'>(initialMode);
  const [inputText, setInputText] = useState<string>('');
  const [processing, setProcessing] = useState<boolean>(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);

  const {
    supported: speechSupported,
    recordingTarget,
    transcribingTarget,
    elapsedSec,
    error: speechError,
    startRecording,
    stopRecording,
    cancelRecording,
  } = useContinuousVoiceRecorder();
  const isRecording = recordingTarget === 'ai_prompt';
  const isTranscribing = transcribingTarget === 'ai_prompt';

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setStatusHint(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      cancelRecording();
      dialog.close();
    }
  }, [open, cancelRecording]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      cancelRecording();
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    let handleBackdropClick: ((event: MouseEvent) => void) | null = null;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      handleBackdropClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) dialog.close();
      };
      dialog.addEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (handleBackdropClick) dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [onClose, cancelRecording]);

  const toggleVoiceInput = () => {
    if (isTranscribing) return;

    if (!speechSupported) {
      setStatusHint(
        'Gravação contínua de voz indisponível neste navegador; digite seu pedido abaixo.'
      );
      return;
    }

    if (isRecording) {
      stopRecording();
      setStatusHint(null);
      return;
    }

    setStatusHint(null);
    void startRecording('ai_prompt', (transcript) => {
      setInputText((prev) => mergeSpeechText(prev, transcript));
    });
  };

  // IME-safe Enter-to-submit (Modern Web Guidance: ime-safe-enter-submit)
  const handleTextareaKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (event.nativeEvent.isComposing || (event.nativeEvent as any).keyCode === 229) {
        return;
      }
      formRef.current?.requestSubmit();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRecording || isTranscribing) return;
    if (!inputText.trim() || processing) return;

    setProcessing(true);
    setStatusHint(null);
    try {
      if (mode === 'create') {
        const { data } = await parseTaskWithAi(inputText.trim(), currentTab);
        setInputText('');
        onClose();
        onParsedTaskReady(data);
      } else {
        const raw = inputText.trim();
        const { data } = await buildSmartFilterWithAi(raw);
        setInputText('');
        onClose();
        onApplySmartFilter(data, raw);
      }
    } catch {
      setStatusHint('Não foi possível processar com a IA agora. Tente novamente.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby={titleId}
      className="dialog-flex m-auto w-[95vw] max-w-lg rounded-2xl bg-white text-slate-900 p-0 shadow-2xl border border-slate-200 overflow-hidden"
    >
      {/* Cabeçalho IA */}
      <div className="px-4 py-3.5 bg-[#003399] text-white flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[#FFCC00] text-[#003399] flex items-center justify-center">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-sm font-extrabold">
              Assistente Inteligente Gemini
            </h1>
            <p className="text-[11px] text-white/80">Voz ou texto rápido para operação de loja</p>
          </div>
        </div>

        <form method="dialog">
          <button
            type="submit"
            aria-label="Fechar assistente de IA"
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      <div className="p-4 space-y-3.5">
        {/* Seletor Criar vs Filtrar */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F4F6F9]">
          <button
            type="button"
            onClick={() => setMode('create')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              mode === 'create'
                ? 'bg-[#003399] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Criar por Voz / Texto</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('filter')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              mode === 'filter'
                ? 'bg-[#003399] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filtrar Inteligente</span>
          </button>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="ai-prompt-input" className="block text-xs font-bold text-slate-700 mb-1">
              {mode === 'create'
                ? 'Descreva ou dite a tarefa:'
                : 'O que você deseja ver na sua agenda agora?'}
            </label>
            <div className="relative">
              <textarea
                id="ai-prompt-input"
                rows={3}
                {...({ autofocus: '' } as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
                placeholder={
                  mode === 'create'
                    ? 'Ex: "Amanhã às 8h30 conferir precificação do setor de Lar e avisar todo o grupo com prioridade alta"'
                    : 'Ex: "Mostre só o que é urgente hoje do grupo que ainda não fiz"'
                }
                className={`w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0044CC] ${
                  isRecording ? 'pr-24' : 'pr-12'
                }`}
              />
              <button
                type="button"
                onClick={toggleVoiceInput}
                disabled={isTranscribing}
                aria-label={
                  isRecording
                    ? 'Parar gravação e transcrever'
                    : isTranscribing
                      ? 'Transcrevendo áudio'
                      : 'Ditar por voz'
                }
                title={isRecording ? 'Parar e transcrever áudio' : 'Entrada por Voz Contínua'}
                className={`absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-xl font-bold text-xs transition cursor-pointer disabled:opacity-70 ${
                  isRecording
                    ? 'px-2.5 py-2 bg-red-600 text-white animate-pulse shadow-sm'
                    : isTranscribing
                      ? 'p-2 bg-[#003399] text-white'
                      : 'p-2 bg-[#FFCC00] text-[#003399] hover:brightness-95'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : isRecording ? (
                  <>
                    <MicOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">{formatRecordingTimer(elapsedSec)}</span>
                  </>
                ) : (
                  <Mic className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Sugestões de 1 toque */}
          <div className="flex flex-wrap gap-1.5">
            {(mode === 'create'
              ? [
                  'Amanhã às 8h30 conferir precificação do setor de Lar e avisar todo o grupo com prioridade alta',
                  'Hoje às 14h auditar fila do crediário e tablets',
                ]
              : [
                  'Mostre só o que é urgente hoje do grupo que ainda não fiz',
                  'Tarefas com leitura obrigatória pendentes',
                ]
            ).map((sample, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setInputText(sample)}
                className="text-left text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-[#003399] transition cursor-pointer"
              >
                “{sample.slice(0, 58)}...”
              </button>
            ))}
          </div>

          {isRecording && (
            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-[#B91C1C] font-semibold flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#B91C1C] animate-ping shrink-0" />
              <span>
                Gravando ({formatRecordingTimer(elapsedSec)}) — pode pausar para pensar; toque no
                botão vermelho quando terminar para transcrever.
              </span>
            </div>
          )}

          {isTranscribing && (
            <div className="px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-[#003399] font-semibold flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
              <span>Transcrevendo sua fala com Gemini...</span>
            </div>
          )}

          {(statusHint || speechError) && (
            <p className="text-xs font-medium text-[#003399] bg-blue-50 px-3 py-1.5 rounded-lg">
              {statusHint || speechError}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenManualCreate();
              }}
              className="text-xs font-bold text-[#003399] hover:underline cursor-pointer"
            >
              Abrir formulário manual
            </button>

            <button
              type="submit"
              disabled={!inputText.trim() || processing || isRecording || isTranscribing}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FFCC00] text-[#003399] font-extrabold text-xs shadow-xs hover:brightness-95 disabled:opacity-50 cursor-pointer"
            >
              {processing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Processando IA...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{mode === 'create' ? 'Gerar Tarefa' : 'Aplicar Filtro IA'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
};
