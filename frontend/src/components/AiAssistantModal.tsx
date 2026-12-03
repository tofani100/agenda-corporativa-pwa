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
import { AiParsedTask, AiSmartFilter } from '../types';
import { buildSmartFilterWithAi, parseTaskWithAi } from '../services/aiService';

interface AiAssistantModalProps {
  open: boolean;
  initialMode?: 'create' | 'filter';
  onClose: () => void;
  onParsedTaskReady: (parsed: AiParsedTask) => void;
  onApplySmartFilter: (filter: AiSmartFilter, rawQuery: string) => void;
  onOpenManualCreate: () => void;
}

export const AiAssistantModal: React.FC<AiAssistantModalProps> = ({
  open,
  initialMode = 'create',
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
  const [listening, setListening] = useState<boolean>(false);
  const [processing, setProcessing] = useState<boolean>(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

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
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      setListening(false);
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      setListening(false);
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
  }, [onClose]);

  const toggleVoiceInput = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec) {
      setStatusHint(
        'Reconhecimento de voz nativo indisponível neste navegador; digite seu pedido abaixo.'
      );
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'pt-BR';
    rec.interimResults = true;
    rec.continuous = false;

    rec.onstart = () => {
      setListening(true);
      setStatusHint('Ouvindo... fale normalmente no chão de loja.');
    };

    rec.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setInputText(transcript);
    };

    rec.onerror = () => {
      setListening(false);
      setStatusHint('Não foi possível capturar o áudio. Verifique a permissão do microfone.');
    };

    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    rec.start();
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
    if (!inputText.trim() || processing) return;

    setProcessing(true);
    setStatusHint(null);
    try {
      if (mode === 'create') {
        const { data } = await parseTaskWithAi(inputText.trim());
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
      className="m-auto w-[95vw] max-w-lg rounded-2xl bg-white text-slate-900 p-0 shadow-2xl border border-slate-200 open:flex open:flex-col overflow-hidden"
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
                className="w-full px-3 py-2.5 pr-12 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0044CC]"
              />
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label={listening ? 'Parar gravação de voz' : 'Ditar por voz'}
                title="Entrada por Voz"
                className={`absolute right-2.5 bottom-2.5 p-2 rounded-xl transition cursor-pointer ${
                  listening
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-[#FFCC00] text-[#003399] hover:brightness-95'
                }`}
              >
                {listening ? (
                  <MicOff className="w-4 h-4" aria-hidden="true" />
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

          {statusHint && (
            <p className="text-xs font-medium text-[#003399] bg-blue-50 px-3 py-1.5 rounded-lg">
              {statusHint}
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
              disabled={!inputText.trim() || processing}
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
