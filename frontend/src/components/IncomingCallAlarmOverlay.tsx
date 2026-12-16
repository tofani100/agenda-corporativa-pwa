import React, { useEffect, useState } from 'react';
import {
  Phone,
  PhoneOff,
  VolumeX,
  Volume2,
  Clock,
  CheckCircle2,
  AlarmClock,
  ExternalLink,
} from 'lucide-react';
import { DisplayTask } from '../types';
import {
  speakTaskReminder,
  startAlarmRingtone,
  stopAlarmRingtone,
  stopSpeakingReminder,
} from '../utils/alarmSound';

export interface ActiveAlarmCall {
  task: DisplayTask;
  autoAnswer?: boolean;
}

interface IncomingCallAlarmOverlayProps {
  alarm: ActiveAlarmCall | null;
  onAcknowledge?: (task: DisplayTask) => void;
  onDismiss: () => void;
  onSnooze: (task: DisplayTask, minutes: number) => Promise<void> | void;
  onComplete: (task: DisplayTask) => Promise<void> | void;
  onOpenTask: (task: DisplayTask) => void;
}

export const IncomingCallAlarmOverlay: React.FC<IncomingCallAlarmOverlayProps> = ({
  alarm,
  onAcknowledge,
  onDismiss,
  onSnooze,
  onComplete,
  onOpenTask,
}) => {
  const [answered, setAnswered] = useState(false);
  const [muted, setMuted] = useState(false);
  const [busyAction, setBusyAction] = useState<'snooze' | 'complete' | null>(null);

  useEffect(() => {
    if (!alarm) {
      stopAlarmRingtone();
      stopSpeakingReminder();
      setAnswered(false);
      setMuted(false);
      setBusyAction(null);
      return;
    }

    if (alarm.autoAnswer) {
      stopAlarmRingtone();
      setAnswered(true);
      setMuted(false);
      onAcknowledge?.(alarm.task);
      speakTaskReminder(alarm.task.title, alarm.task.description);
    } else {
      setAnswered(false);
      setMuted(false);
      startAlarmRingtone();
    }

    return () => {
      stopAlarmRingtone();
      stopSpeakingReminder();
    };
  }, [alarm]);

  if (!alarm) return null;

  const { task } = alarm;
  const formattedTime = task.effectiveDueDate.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const handleMuteToggle = () => {
    if (muted) {
      setMuted(false);
      if (!answered) startAlarmRingtone();
    } else {
      setMuted(true);
      stopAlarmRingtone();
      stopSpeakingReminder();
    }
  };

  const handleAnswer = () => {
    stopAlarmRingtone();
    setAnswered(true);
    setMuted(false);
    onAcknowledge?.(task);
    speakTaskReminder(task.title, task.description);
  };

  const handleDecline = () => {
    stopAlarmRingtone();
    stopSpeakingReminder();
    onAcknowledge?.(task);
    onDismiss();
  };

  const handleSnoozeClick = async () => {
    stopAlarmRingtone();
    stopSpeakingReminder();
    setBusyAction('snooze');
    try {
      await onSnooze(task, 10);
    } finally {
      setBusyAction(null);
      onDismiss();
    }
  };

  const handleCompleteClick = async () => {
    stopAlarmRingtone();
    stopSpeakingReminder();
    setBusyAction('complete');
    try {
      await onComplete(task);
    } finally {
      setBusyAction(null);
      onDismiss();
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Alarme de chamada recebida"
      className="fixed inset-0 z-[9999] bg-gradient-to-b from-[#071530] via-[#0B1E45] to-[#050E22] text-white flex flex-col items-center justify-between px-6 py-10 safe-top safe-bottom select-none"
    >
      {/* Cabeçalho estilo chamada recebida */}
      <div className="text-center space-y-1">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FFCC00]/90">
          {answered ? 'Lembrete Atendido' : 'Chamada recebida'}
        </p>
        <p className="text-xs text-white/60">Agenda Corporativa • Minha Agenda (Eu)</p>
      </div>

      {/* Centro: Avatar pulsante + Título da tarefa */}
      <div className="flex flex-col items-center text-center max-w-sm w-full space-y-5">
        <div className="relative flex items-center justify-center">
          {!answered && (
            <>
              <span className="absolute w-40 h-40 rounded-full bg-[#FFCC00]/15 animate-ping" />
              <span className="absolute w-32 h-32 rounded-full bg-[#0044CC]/35 animate-pulse" />
            </>
          )}
          <div className="relative w-28 h-28 rounded-full bg-white/10 border-4 border-[#FFCC00] shadow-2xl overflow-hidden flex items-center justify-center">
            <img
              src="/icons/icon-192x192.png"
              alt="Agenda Pernambucanas"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-extrabold text-[#FFCC00]">
            <AlarmClock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Horário: {formattedTime}</span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight text-white break-words">
            {task.title}
          </h2>

          {task.description && (
            <p className="text-sm text-white/75 line-clamp-3 leading-relaxed">
              {task.description}
            </p>
          )}
        </div>
      </div>

      {/* Controles inferiores */}
      <div className="w-full max-w-sm space-y-6">
        {!answered ? (
          <>
            <div className="flex items-center justify-around gap-6">
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={handleDecline}
                  aria-label="Recusar alarme"
                  className="w-18 h-18 rounded-3xl bg-red-600 hover:bg-red-500 active:scale-95 text-white shadow-xl shadow-red-900/40 flex items-center justify-center transition cursor-pointer"
                >
                  <PhoneOff className="w-8 h-8" aria-hidden="true" />
                </button>
                <span className="text-sm font-semibold text-white/85">Recusar</span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={handleAnswer}
                  aria-label="Atender alarme"
                  className="w-18 h-18 rounded-3xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white shadow-xl shadow-emerald-900/40 flex items-center justify-center transition animate-bounce cursor-pointer"
                >
                  <Phone className="w-8 h-8" aria-hidden="true" />
                </button>
                <span className="text-sm font-semibold text-white/85">Atender</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-6 pt-1">
              <button
                type="button"
                onClick={handleMuteToggle}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white/85 transition cursor-pointer"
              >
                {muted ? (
                  <>
                    <Volume2 className="w-4 h-4 text-[#FFCC00]" aria-hidden="true" />
                    <span>Ativar som</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                    <span>Silenciar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleSnoozeClick}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-[#FFCC00] transition cursor-pointer disabled:opacity-50"
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
                <span>{busyAction === 'snooze' ? 'Adiando...' : 'Adiar +10 min'}</span>
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleCompleteClick}
              disabled={busyAction !== null}
              className="w-full py-3.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-white font-extrabold text-sm shadow-lg flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              <span>{busyAction === 'complete' ? 'Concluindo...' : 'Marcar como Concluída'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleSnoozeClick}
                disabled={busyAction !== null}
                className="py-3 px-3 rounded-2xl bg-white/12 hover:bg-white/20 text-[#FFCC00] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
                <span>Adiar +10 min</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  stopSpeakingReminder();
                  onDismiss();
                  onOpenTask(task);
                }}
                className="py-3 px-3 rounded-2xl bg-white/12 hover:bg-white/20 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                <span>Ver Tarefa</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleDecline}
              className="w-full py-2.5 text-xs font-bold text-white/65 hover:text-white transition cursor-pointer"
            >
              Fechar Alarme
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
