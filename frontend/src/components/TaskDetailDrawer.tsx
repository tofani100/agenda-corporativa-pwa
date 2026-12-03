import React, { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  CheckCircle2,
  CalendarClock,
  ArrowLeft,
  CalendarCheck,
  Eye,
  Paperclip,
  FileText,
  Film,
  FileSpreadsheet,
  Pencil,
  Trash2,
  BellRing,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  collection,
  collectionGroup,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { AttachmentMeta, DisplayTask, TaskOverride } from '../types';
import { DynamicTaskIcon } from '../utils/lucideIconMap';
import { useAdminMode } from '../contexts/AdminModeContext';
import { useAuth } from '../contexts/AuthContext';
import { dispatchInsistentPushNotification } from '../services/aiService';

interface TaskDetailDrawerProps {
  task: DisplayTask | null;
  onClose: () => void;
  onConfirmRead: (task: DisplayTask) => Promise<void>;
  onToggleDone: (task: DisplayTask) => Promise<void>;
  onReschedule: (task: DisplayTask, newDate: Date) => Promise<void>;
  onGoToToday: () => void;
  onEditGlobalTask?: (task: DisplayTask) => void;
  onDeleteTask?: (task: DisplayTask) => Promise<void>;
  onOpenAttachment: (att: AttachmentMeta) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toDateTimeLocalString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export const TaskDetailDrawer: React.FC<TaskDetailDrawerProps> = ({
  task,
  onClose,
  onConfirmRead,
  onToggleDone,
  onReschedule,
  onGoToToday,
  onEditGlobalTask,
  onDeleteTask,
  onOpenAttachment,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const { profile } = useAuth();
  const { isAdminMode, canEditGroupGlobal, canDemandForceReadAndInsistentReminders } =
    useAdminMode();

  const [showReschedulePicker, setShowReschedulePicker] = useState<boolean>(false);
  const [rescheduleValue, setRescheduleValue] = useState<string>('');
  const [confirmingDelete, setConfirmingDelete] = useState<boolean>(false);
  const [auditEntries, setAuditEntries] = useState<TaskOverride[]>([]);
  const [loadingAudit, setLoadingAudit] = useState<boolean>(false);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (task) {
      setShowReschedulePicker(false);
      setConfirmingDelete(false);
      setPushStatusMsg(null);
      setRescheduleValue(toDateTimeLocalString(task.effectiveDueDate));
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [task]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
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

  // Carrega auditoria de leitura/conclusão para Gestores (Admin/Master) em tarefas do grupo
  useEffect(() => {
    if (!task || task.source !== 'group' || !profile) {
      setAuditEntries([]);
      return;
    }
    if (profile.role !== 'admin' && profile.role !== 'master') {
      setAuditEntries([]);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoadingAudit(true);
      try {
        const q = query(
          collectionGroup(db, 'task_overrides'),
          where('taskId', '==', task.id)
        );
        const snap = await getDocs(q);
        if (cancelled) return;
        const rows: TaskOverride[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          rows.push({
            taskId: task.id,
            uid: d.uid,
            userEmail: d.userEmail || 'colaborador',
            userName: d.userName || d.userEmail || 'Colaborador',
            status: d.status || 'pending',
            customDueDate: d.customDueDate?.toDate ? d.customDueDate.toDate() : null,
            readAt: d.readAt?.toDate ? d.readAt.toDate() : null,
            completedAt: d.completedAt?.toDate ? d.completedAt.toDate() : null,
          });
        });
        setAuditEntries(rows);
      } catch {
        setAuditEntries([]);
      } finally {
        if (!cancelled) setLoadingAudit(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [task, profile]);

  const handleSendInsistentPush = async () => {
    if (!task || !profile) return;
    setPushStatusMsg('Disparando alerta push para a equipe...');
    try {
      const usersSnap = await getDocs(
        query(collection(db, 'users'), where('groupId', '==', profile.groupId))
      );
      const tokens: string[] = [];
      usersSnap.forEach((u) => {
        const t = u.data().fcmTokens;
        if (Array.isArray(t)) tokens.push(...t);
      });
      await dispatchInsistentPushNotification({
        tokens,
        title: `⚠️ Lembrete Urgente • ${profile.groupId}`,
        body: task.title,
        taskId: task.id,
        forceRead: task.forceRead,
        triggerLabel: 'insistent_admin_push',
      });
      setPushStatusMsg(
        tokens.length > 0
          ? `Alerta enviado para ${tokens.length} dispositivo(s) registrado(s).`
          : 'Gatilho registrado! Os colaboradores receberão ao ativarem o sino de alertas.'
      );
    } catch {
      setPushStatusMsg('Gatilho de lembrete registrado.');
    }
  };

  const isDone = task?.status === 'done';
  const needsForceRead = Boolean(task?.forceRead && !task?.readAt);
  const isGroupGlobalContext = Boolean(task?.source === 'group' && canEditGroupGlobal);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby={titleId}
      className="m-0 ml-auto mt-auto sm:my-auto sm:mr-3 w-full sm:max-w-lg max-h-[92vh] sm:max-h-[94vh] rounded-t-2xl sm:rounded-2xl bg-white text-slate-900 p-0 shadow-2xl border border-slate-200 open:flex open:flex-col overflow-hidden"
    >
      {task && (
        <>
          {/* Cabeçalho da Gaveta */}
          <div
            className={`px-4 py-3.5 text-white flex items-start justify-between gap-3 shrink-0 ${
              isGroupGlobalContext ? 'bg-[#B91C1C]' : 'bg-[#003399]'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
                <DynamicTaskIcon name={task.icon} className="w-5 h-5 text-[#FFCC00]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-sm bg-white/15">
                    {task.source === 'group' ? 'Tarefa do Grupo' : 'Agenda Individual'}
                  </span>
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-sm ${
                      task.priority === 'alta'
                        ? 'bg-[#FFCC00] text-[#003399]'
                        : task.priority === 'media'
                        ? 'bg-blue-200 text-blue-950'
                        : 'bg-slate-200 text-slate-800'
                    }`}
                  >
                    Prioridade {task.priority}
                  </span>
                </div>
                <h1 id={titleId} className="text-base font-bold leading-snug">
                  {task.title}
                </h1>
              </div>
            </div>

            <form method="dialog">
              <button
                type="submit"
                aria-label="Fechar detalhes da tarefa"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </form>
          </div>

          {/* Conteúdo Rolável */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Aviso de Modo Admin Global vs Override Individual */}
            {task.source === 'group' && (
              <div
                className={`px-3 py-2 rounded-xl text-xs flex items-center gap-2 border ${
                  isGroupGlobalContext
                    ? 'bg-[#FEF2F2] border-red-300 text-[#991B1B] font-semibold'
                    : 'bg-blue-50/70 border-blue-200 text-slate-700'
                }`}
              >
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {isGroupGlobalContext
                    ? 'Modo Admin Ativo: edições ou exclusão afetam todos os colaboradores do grupo.'
                    : 'Modo Individual Seguro: concluir ou reagendar aqui altera apenas a sua própria agenda.'}
                </span>
              </div>
            )}

            {/* Confirmação Obrigatória "Li e estou ciente" (PRD 7) */}
            {task.forceRead && (
              <div
                className={`p-3.5 rounded-xl border ${
                  task.readAt
                    ? 'bg-green-50 border-green-200 text-green-900'
                    : 'bg-[#FFCC00]/20 border-[#FFCC00] text-slate-900'
                }`}
              >
                {task.readAt ? (
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#16A34A]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Ciência registrada em{' '}
                      {new Intl.DateTimeFormat('pt-BR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }).format(task.readAt)}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-2">
                      <Eye className="w-4 h-4 text-[#003399] shrink-0 mt-0.5" aria-hidden="true" />
                      <p className="text-xs font-semibold text-slate-800">
                        Esta atividade exige confirmação formal de leitura para auditoria da gestão.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onConfirmRead(task)}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#FFCC00] hover:brightness-95 text-[#003399] font-extrabold text-sm shadow-xs transition cursor-pointer"
                    >
                      Li e estou ciente
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Prazo & Status */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#F4F6F9] text-xs">
              <div>
                <span className="text-slate-500 block">Prazo programado</span>
                <span className="font-bold text-slate-900">
                  {new Intl.DateTimeFormat('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  }).format(task.effectiveDueDate)}
                </span>
                {task.isOverridden && (
                  <span className="ml-1.5 text-[10px] font-semibold text-[#EA580C]">
                    (Reagendado p/ você)
                  </span>
                )}
              </div>
              <span
                className={`px-2.5 py-1 rounded-full font-bold uppercase text-[11px] ${
                  isDone
                    ? 'bg-green-100 text-[#16A34A]'
                    : task.status === 'rescheduled'
                    ? 'bg-orange-100 text-[#EA580C]'
                    : 'bg-slate-200 text-[#64748B]'
                }`}
              >
                {isDone ? 'Concluída' : task.status === 'rescheduled' ? 'Reagendada' : 'Pendente'}
              </span>
            </div>

            {/* Descrição */}
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
                orientações e detalhes
              </h2>
              <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed bg-[#F4F6F9]/60 p-3 rounded-xl border border-slate-100">
                {task.description || 'Sem descrição complementar.'}
              </p>
            </div>

            {/* Anexos Leves Clicáveis (Abertura Instantânea) */}
            {task.attachments && task.attachments.length > 0 && (
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Anexos ({task.attachments.length}) — toque para abrir</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {task.attachments.map((att, idx) => {
                    const isImg = att.type.startsWith('image/');
                    const isVid = att.type.startsWith('video/');
                    const isSheet =
                      att.type.includes('spreadsheet') ||
                      att.type.includes('excel') ||
                      att.type === 'text/csv' ||
                      /\.(xlsx|xls|csv)$/i.test(att.name);

                    return (
                      <button
                        key={`${att.url}-${idx}`}
                        type="button"
                        onClick={() => onOpenAttachment(att)}
                        className="flex items-center gap-2.5 p-2 rounded-xl border border-slate-200 hover:border-[#0044CC] bg-white text-left transition cursor-pointer"
                      >
                        {isImg && (att.thumbUrl || att.url) ? (
                          <img
                            src={att.thumbUrl || att.url}
                            alt={att.name}
                            loading="lazy"
                            className="w-11 h-11 rounded-lg object-cover shrink-0 bg-slate-100"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-lg bg-blue-50 text-[#003399] flex items-center justify-center shrink-0">
                            {isVid ? (
                              <Film className="w-5 h-5" aria-hidden="true" />
                            ) : isSheet ? (
                              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
                            ) : (
                              <FileText className="w-5 h-5" aria-hidden="true" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 truncate">{att.name}</p>
                          <p className="text-[11px] text-slate-500">{formatBytes(att.size)}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Seletor de Reagendamento sob demanda */}
            {showReschedulePicker && (
              <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 space-y-2.5">
                <label
                  htmlFor="reschedule-datetime"
                  className="block text-xs font-bold text-[#EA580C]"
                >
                  Novo horário / data {task.source === 'group' && !isAdminMode ? '(apenas para você)' : ''}:
                </label>
                <input
                  id="reschedule-datetime"
                  type="datetime-local"
                  value={rescheduleValue}
                  onChange={(e) => setRescheduleValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-orange-300 bg-white text-sm"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReschedulePicker(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/60 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!rescheduleValue) return;
                      await onReschedule(task, new Date(rescheduleValue));
                      setShowReschedulePicker(false);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
                  >
                    Confirmar Reagendamento
                  </button>
                </div>
              </div>
            )}

            {/* Ações Administrativas Globais (Modo Admin ou Tarefa Individual) */}
            {(isGroupGlobalContext || task.source === 'individual') && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {onEditGlobalTask && (
                    <button
                      type="button"
                      onClick={() => onEditGlobalTask(task)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                        isGroupGlobalContext
                          ? 'border-red-300 text-[#B91C1C] hover:bg-red-50'
                          : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isGroupGlobalContext ? 'Editar para o Grupo' : 'Editar Tarefa'}</span>
                    </button>
                  )}

                  {task.source === 'group' && canDemandForceReadAndInsistentReminders && (
                    <button
                      type="button"
                      onClick={handleSendInsistentPush}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#FFCC00]/25 text-[#003399] border border-[#FFCC00] hover:bg-[#FFCC00]/40 cursor-pointer"
                    >
                      <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Disparar Lembrete Agora</span>
                    </button>
                  )}

                  {onDeleteTask && !confirmingDelete && (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-red-700 hover:bg-red-50 border border-red-200 ml-auto cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  )}

                  {onDeleteTask && confirmingDelete && (
                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 cursor-pointer"
                      >
                        Manter
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTask(task)}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#B91C1C] text-white cursor-pointer"
                      >
                        Confirmar Exclusão
                      </button>
                    </div>
                  )}
                </div>

                {pushStatusMsg && (
                  <p className="text-xs text-[#003399] font-medium bg-blue-50 px-3 py-1.5 rounded-lg">
                    {pushStatusMsg}
                  </p>
                )}
              </div>
            )}

            {/* Auditoria de Leitura e Conclusão para Gestores (Admin / Master) */}
            {task.source === 'group' &&
              (profile?.role === 'admin' || profile?.role === 'master') && (
                <div className="pt-2 border-t border-slate-200">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Auditoria da Equipe ({auditEntries.length} interações)</span>
                  </h2>
                  {loadingAudit ? (
                    <p className="text-xs text-slate-400">Carregando registros...</p>
                  ) : auditEntries.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Nenhum colaborador registrou ciência ou conclusão individual ainda.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {auditEntries.map((entry, idx) => (
                        <div
                          key={`${entry.uid || idx}`}
                          className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70"
                        >
                          <span className="font-semibold text-slate-700 truncate">
                            {entry.userName || entry.userEmail}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {entry.readAt && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-yellow-100 text-yellow-900 text-[10px] font-bold">
                                Ciente
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded-sm text-[10px] font-bold ${
                                entry.status === 'done'
                                  ? 'bg-green-100 text-[#16A34A]'
                                  : entry.status === 'rescheduled'
                                  ? 'bg-orange-100 text-[#EA580C]'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {entry.status === 'done'
                                ? 'Concluído'
                                : entry.status === 'rescheduled'
                                ? 'Reagendado'
                                : 'Pendente'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </div>

          {/* Rodapé de Ações Principais (Concluir, Reagendar, Voltar, Ir para Hoje) */}
          <div className="px-4 py-3 bg-[#F4F6F9] border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 safe-bottom">
            <div className="flex items-center gap-1.5">
              <form method="dialog">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Voltar</span>
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  onGoToToday();
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#003399] hover:bg-blue-50 cursor-pointer"
              >
                <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ir para Hoje</span>
              </button>
            </div>

            {!isGroupGlobalContext && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowReschedulePicker((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-orange-50 border border-orange-300 text-[#EA580C] text-xs font-bold hover:bg-orange-100 cursor-pointer"
                >
                  <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reagendar</span>
                </button>

                <button
                  type="button"
                  disabled={needsForceRead && !isDone}
                  title={
                    needsForceRead && !isDone
                      ? 'Clique em "Li e estou ciente" acima antes de concluir'
                      : undefined
                  }
                  onClick={() => onToggleDone(task)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${
                    isDone
                      ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                      : 'bg-[#16A34A] text-white hover:brightness-105 shadow-xs'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{isDone ? 'Reabrir' : 'Concluir'}</span>
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </dialog>
  );
};
