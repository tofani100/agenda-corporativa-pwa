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
  ShieldCheck,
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
import { dispatchWebPushToScope } from '../services/webPush';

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
  const {
    isAdminMode,
    canEditCiGlobal,
    canEditGroupGlobal,
    canEditStoreGlobal,
    canDemandForceReadAndInsistentReminders,
  } = useAdminMode();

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

    let listener: ((event: MouseEvent) => void) | null = null;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      listener = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) dialog.close();
      };
      dialog.addEventListener('click', listener);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (listener) dialog.removeEventListener('click', listener);
    };
  }, [onClose]);

  useEffect(() => {
    if (!task || (task.source !== 'group' && task.source !== 'store') || !profile) {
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
            userChapa: d.userChapa || '',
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
    setPushStatusMsg('Disparando alerta push em 2º plano...');
    try {
      const scope =
        task.source === 'store' ? 'store' : task.source === 'ci' ? 'ci' : 'group';
      const scopeLabel =
        task.source === 'store'
          ? `Loja ${task.storeCode || profile.storeCode}`
          : task.source === 'ci'
          ? `CI • ${task.groupId || profile.groupId || 'GGL'}`
          : task.groupId || profile.groupId || 'GGL';
      const res = await dispatchWebPushToScope({
        scope,
        groupId: task.groupId || profile.groupId || '',
        storeCode: task.storeCode || profile.storeCode || '',
        title: `⚠️ Alerta • ${scopeLabel}`,
        body: task.title,
        taskId: task.id,
        forceRead: task.forceRead,
        triggerLabel: 'insistent_admin_push',
      });
      setPushStatusMsg(
        res.sentCount > 0
          ? `Alerta enviado para ${res.sentCount} dispositivo(s) em segundo plano!`
          : 'Nenhum dispositivo da equipe ativou alertas Push ainda.'
      );
    } catch {
      setPushStatusMsg('Erro ao disparar alerta push.');
    }
  };

  const isPerennial = Boolean(task?.isPerennial);
  const isDone = !isPerennial && task?.status === 'done';
  const isOverdue = Boolean(
    task && !isDone && !isPerennial && task.effectiveDueDate.getTime() < Date.now()
  );
  const needsForceRead = Boolean(task?.forceRead && !task?.readAt);
  const isSharedTask = task?.source === 'ci' || task?.source === 'group' || task?.source === 'store';
  const isGroupGlobalContext = Boolean(
    (task?.source === 'ci' && canEditCiGlobal) ||
      (task?.source === 'group' && canEditGroupGlobal) ||
      (task?.source === 'store' && canEditStoreGlobal)
  );

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby={titleId}
      className="dialog-flex full-bleed-mobile drawer-desktop rounded-none sm:rounded-l-2xl bg-white text-slate-900 p-0 shadow-2xl border-0 sm:border-l sm:border-slate-200 overflow-hidden"
    >
      {task && (
        <>
          {/* Cabeçalho Compacto Preenchendo 100% da Largura */}
          <div
            className={`px-3.5 py-2 text-white shrink-0 safe-top ${
              isGroupGlobalContext ? 'bg-[#B91C1C]' : 'bg-[#003399]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-sm bg-white/15 whitespace-nowrap">
                  {task.source === 'ci'
                    ? `CI • ${task.groupId || 'GGL'}`.trim()
                    : task.source === 'group'
                    ? `${task.groupId || 'GGL'}`.trim()
                    : task.source === 'store'
                    ? `Loja ${task.storeCode || ''}`.trim()
                    : 'Eu'}
                </span>
                <span
                  className={`text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-sm whitespace-nowrap ${
                    task.priority === 'alta'
                      ? 'bg-[#FFCC00] text-[#003399]'
                      : task.priority === 'media'
                      ? 'bg-blue-200 text-blue-950'
                      : 'bg-slate-200 text-slate-800'
                  }`}
                >
                  Prioridade {task.priority}
                </span>
                {isSharedTask && (
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-sm whitespace-nowrap ${
                      isGroupGlobalContext
                        ? 'bg-red-950/60 text-amber-200'
                        : 'bg-emerald-500/25 text-emerald-100'
                    }`}
                  >
                    {isGroupGlobalContext ? (
                      <>
                        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                        <span>Edição Global</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                        <span>Individual Seguro</span>
                      </>
                    )}
                  </span>
                )}
              </div>

              <form method="dialog" className="shrink-0">
                <button
                  type="submit"
                  aria-label="Fechar detalhes da tarefa"
                  className="p-1 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>

          {/* Faixa de Destaque do Título em Amarelo */}
          <div className="px-3.5 py-2.5 bg-[#FFCC00] text-[#003399] shrink-0 border-b border-amber-400/60">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#003399] flex items-center justify-center shrink-0 shadow-2xs">
                <DynamicTaskIcon name={task.icon} className="w-4 h-4 text-[#FFCC00]" />
              </div>
              <h1 id={titleId} className="text-sm sm:text-base font-extrabold leading-tight text-[#003399]">
                {task.title}
              </h1>
            </div>
          </div>

          {/* Corpo de Alta Densidade (máximo de informação visível sem rolar, sem estouro horizontal) */}
          <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3.5 py-3 space-y-2.5">
            {/* Confirmação Obrigatória "Li e estou ciente" */}
            {task.forceRead && (
              <div
                className={`px-3 py-2 rounded-xl border ${
                  task.readAt
                    ? 'bg-green-50 border-green-200 text-green-900'
                    : 'bg-[#FFCC00]/20 border-[#FFCC00] text-slate-900'
                }`}
              >
                {task.readAt ? (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#16A34A]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Ciência confirmada em{' '}
                      {new Intl.DateTimeFormat('pt-BR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }).format(task.readAt)}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-[#003399] shrink-0" aria-hidden="true" />
                      <span className="text-xs font-bold text-slate-800">
                        Confirmação formal de leitura exigida:
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onConfirmRead(task)}
                      className="py-1.5 px-3.5 rounded-lg bg-[#FFCC00] hover:brightness-95 text-[#003399] font-extrabold text-xs shadow-2xs transition cursor-pointer shrink-0"
                    >
                      Li e estou ciente
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Faixa Compacta em 1 Linha: Prazo + Status */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F4F6F9] border border-slate-200/70 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-slate-500 font-medium">Prazo:</span>
                {isPerennial ? (
                  <span className="font-extrabold text-[#003399] truncate">
                    Indeterminado (Perene)
                  </span>
                ) : (
                  <>
                    <span className="font-extrabold text-slate-900 whitespace-nowrap">
                      {new Intl.DateTimeFormat('pt-BR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }).format(task.effectiveDueDate)}
                    </span>
                    {task.isOverridden && (
                      <span className="text-[10px] font-bold text-[#EA580C] truncate">
                        (Só p/ você)
                      </span>
                    )}
                  </>
                )}
              </div>
              <span
                className={`px-2 py-0.5 rounded-full font-extrabold uppercase text-[10px] shrink-0 ${
                  isPerennial
                    ? 'bg-blue-100 text-[#003399]'
                    : isDone
                    ? 'bg-green-100 text-[#16A34A]'
                    : isOverdue
                    ? 'bg-[#DC2626] text-white'
                    : task.status === 'rescheduled'
                    ? 'bg-orange-100 text-[#EA580C]'
                    : 'bg-slate-200 text-[#64748B]'
                }`}
              >
                {isPerennial
                  ? 'Perene'
                  : isDone
                  ? 'Concluída'
                  : isOverdue
                  ? 'Atrasada'
                  : task.status === 'rescheduled'
                  ? 'Reagendada'
                  : 'Pendente'}
              </span>
            </div>

            {/* Orientações e Detalhes */}
            <div>
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Orientações e detalhes
              </h2>
              <div className="text-sm text-slate-800 whitespace-pre-line leading-snug bg-[#F4F6F9]/60 px-3 py-2.5 rounded-xl border border-slate-200/60">
                {task.description || 'Sem descrição complementar.'}
              </div>
            </div>

            {/* Anexos Clicáveis Compactos */}
            {task.attachments && task.attachments.length > 0 && (
              <div>
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
                  <Paperclip className="w-3 h-3" aria-hidden="true" />
                  <span>Anexos ({task.attachments.length}) — toque para abrir</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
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
                            className="w-9 h-9 rounded-lg object-cover shrink-0 bg-slate-100"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#003399] flex items-center justify-center shrink-0">
                            {isVid ? (
                              <Film className="w-4 h-4" aria-hidden="true" />
                            ) : isSheet ? (
                              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <FileText className="w-4 h-4" aria-hidden="true" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 truncate">{att.name}</p>
                          <p className="text-[10px] text-slate-500">{formatBytes(att.size)}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Seletor de Reagendamento Inline */}
            {showReschedulePicker && (
              <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200 space-y-2">
                <label
                  htmlFor="reschedule-datetime"
                  className="block text-xs font-bold text-[#EA580C]"
                >
                  Nova data/hora {isSharedTask && !isAdminMode ? '(só para você)' : ''}:
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="reschedule-datetime"
                    type="datetime-local"
                    value={rescheduleValue}
                    onChange={(e) => setRescheduleValue(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-orange-300 bg-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!rescheduleValue) return;
                      await onReschedule(task, new Date(rescheduleValue));
                      setShowReschedulePicker(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#EA580C] text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Salvar
                  </button>
                </div>
              </div>
            )}

            {/* Controles de Edição / Lembrete Push / Exclusão */}
            {(isGroupGlobalContext || task.source === 'individual') && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {onEditGlobalTask && (
                    <button
                      type="button"
                      onClick={() => onEditGlobalTask(task)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                        isGroupGlobalContext
                          ? 'border-red-300 text-[#B91C1C] hover:bg-red-50'
                          : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {isGroupGlobalContext
                          ? task.source === 'store'
                            ? 'Editar p/ Loja'
                            : 'Editar p/ Grupo'
                          : 'Editar'}
                      </span>
                    </button>
                  )}

                  {isSharedTask && canDemandForceReadAndInsistentReminders && (
                    <button
                      type="button"
                      onClick={handleSendInsistentPush}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#FFCC00]/25 text-[#003399] border border-[#FFCC00] hover:bg-[#FFCC00]/40 cursor-pointer"
                    >
                      <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Lembrete Push</span>
                    </button>
                  )}

                  {onDeleteTask && !confirmingDelete && (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-red-700 hover:bg-red-50 border border-red-200 ml-auto cursor-pointer"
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
                        className="px-2 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTask(task)}
                        className="px-2.5 py-1 rounded-md text-xs font-bold bg-[#B91C1C] text-white cursor-pointer"
                      >
                        Confirmar
                      </button>
                    </div>
                  )}
                </div>

                {pushStatusMsg && (
                  <p className="text-[11px] text-[#003399] font-semibold bg-blue-50 px-2.5 py-1 rounded-lg">
                    {pushStatusMsg}
                  </p>
                )}
              </div>
            )}

            {/* Auditoria Compacta da Equipe (1 linha quando vazia) */}
            {isSharedTask &&
              (profile?.role === 'admin' || profile?.role === 'master') && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Auditoria da Equipe</span>
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {loadingAudit ? 'Carregando...' : `${auditEntries.length} interações`}
                    </span>
                  </div>

                  {auditEntries.length > 0 && (
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {auditEntries.map((entry, idx) => (
                        <div
                          key={`${entry.uid || idx}`}
                          className="flex items-center justify-between gap-2 text-xs px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/70"
                        >
                          <span className="font-semibold text-slate-700 truncate">
                            {entry.userChapa ? `${entry.userChapa} • ` : ''}
                            {entry.userName || entry.userEmail}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {entry.readAt && (
                              <span className="px-1.5 py-0.2 rounded-sm bg-yellow-100 text-yellow-900 text-[10px] font-bold">
                                Ciente
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.2 rounded-sm text-[10px] font-bold ${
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

          {/* Rodapé Responsivo ajustado 100% à largura da tela (sem estouro no mobile) */}
          <div className="w-full max-w-full px-2 py-2 bg-[#F4F6F9] border-t border-slate-200 shrink-0 safe-bottom overflow-hidden">
            <div
              className={`grid ${
                isGroupGlobalContext || isPerennial ? 'grid-cols-2' : 'grid-cols-4'
              } gap-1.5 w-full`}
            >
              <form method="dialog" className="min-w-0">
                <button
                  type="submit"
                  className="w-full min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 py-1.5 sm:h-9 px-1 sm:px-2.5 rounded-lg bg-white border border-slate-300 text-[10px] sm:text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Voltar</span>
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  onGoToToday();
                  onClose();
                }}
                className="w-full min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 py-1.5 sm:h-9 px-1 sm:px-2.5 rounded-lg bg-white border border-slate-300 text-[10px] sm:text-xs font-bold text-[#003399] hover:bg-blue-50 cursor-pointer"
              >
                <CalendarCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Hoje</span>
              </button>

              {!isGroupGlobalContext && !isPerennial && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowReschedulePicker((v) => !v)}
                    className="w-full min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 py-1.5 sm:h-9 px-1 sm:px-2.5 rounded-lg bg-orange-50 border border-orange-300 text-[#EA580C] text-[10px] sm:text-xs font-bold hover:bg-orange-100 cursor-pointer"
                  >
                    <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">Reagendar</span>
                  </button>

                  <button
                    type="button"
                    disabled={needsForceRead && !isDone}
                    title={
                      needsForceRead && !isDone
                        ? 'Toque em "Li e estou ciente" antes de concluir'
                        : undefined
                    }
                    onClick={() => onToggleDone(task)}
                    className={`w-full min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 py-1.5 sm:h-9 px-1 sm:px-2.5 rounded-lg text-[10px] sm:text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${
                      isDone
                        ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                        : 'bg-[#16A34A] text-white hover:brightness-105 shadow-2xs'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{isDone ? 'Reabrir' : 'Concluir'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </dialog>
  );
};
