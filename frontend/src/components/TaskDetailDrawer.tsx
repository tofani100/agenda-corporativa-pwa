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
  Store,
  RefreshCw,
  Share2,
  Copy,
  Check,
  MessageCircle,
  Loader2,
  Repeat,
  Lock,
} from 'lucide-react';
import { AttachmentMeta, DisplayTask } from '../types';
import { DynamicTaskIcon } from '../utils/lucideIconMap';
import { formatRecurrenceBadge, isRecurringTask } from '../utils/recurrence';
import { useAdminMode } from '../contexts/AdminModeContext';
import { useAuth } from '../contexts/AuthContext';
import { CalendarDateTimePicker } from './CalendarDateTimePicker';
import { dispatchWebPushToScope } from '../services/webPush';
import {
  fetchTaskAuditReport,
  formatAuditShareText,
  TaskAuditReport,
} from '../services/auditService';

interface TaskDetailDrawerProps {
  task: DisplayTask | null;
  canComplete?: boolean;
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
  canComplete = true,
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
    canUseAdminMode,
    canEditCiGlobal,
    canEditGroupGlobal,
    canEditStoreGlobal,
    canDemandForceReadAndInsistentReminders,
  } = useAdminMode();

  const [showReschedulePicker, setShowReschedulePicker] = useState<boolean>(false);
  const [rescheduleValue, setRescheduleValue] = useState<string>('');
  const [confirmingDelete, setConfirmingDelete] = useState<boolean>(false);
  const [auditReport, setAuditReport] = useState<TaskAuditReport | null>(null);
  const [auditOpen, setAuditOpen] = useState<boolean>(false);
  const [loadingAudit, setLoadingAudit] = useState<boolean>(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<'pending' | 'aware'>('pending');
  const [auditViewMode, setAuditViewMode] = useState<'stores' | 'people'>('stores');
  const [copiedAudit, setCopiedAudit] = useState<boolean>(false);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (task) {
      setShowReschedulePicker(false);
      setConfirmingDelete(false);
      setPushStatusMsg(null);
      setAuditReport(null);
      setAuditOpen(false);
      setAuditError(null);
      setAuditFilter('pending');
      setAuditViewMode(task.source === 'store' ? 'people' : 'stores');
      setCopiedAudit(false);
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

  const handleLoadAudit = async (forceRefresh = false) => {
    if (!task || !profile) return;
    setAuditOpen(true);
    setLoadingAudit(true);
    setAuditError(null);
    try {
      const report = await fetchTaskAuditReport(
        task,
        profile.groupId || '',
        profile.storeCode || '',
        forceRefresh
      );
      setAuditReport(report);
      // Em CI's/GGL, se não houver lojas cadastradas no grupo, alterna automaticamente para Pessoas
      if (report.scope !== 'store' && report.stores.length === 0) {
        setAuditViewMode('people');
      }
    } catch (err: any) {
      console.error('[Auditoria da Equipe]:', err);
      setAuditError(
        'Não foi possível carregar a auditoria agora. Tente atualizar em instantes.'
      );
    } finally {
      setLoadingAudit(false);
    }
  };

  const getAuditSharePayload = () => {
    if (!task || !auditReport) return '';
    return formatAuditShareText(task, auditReport, auditViewMode, auditFilter);
  };

  const handleShareWhatsApp = () => {
    const text = getAuditSharePayload();
    if (!text) return;
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleShareNativeOrEmail = async () => {
    const text = getAuditSharePayload();
    if (!text || !task || !auditReport) return;
    const subject = `Auditoria de Ciência — ${task.title} (${auditReport.scopeLabel})`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: subject, text });
        return;
      } catch {
        // usuário cancelou ou navegador bloqueou share; cai para mailto apenas se não foi AbortError
      }
    }
    const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
      text
    )}`;
    window.location.href = mailto;
  };

  const handleCopyAudit = async () => {
    const text = getAuditSharePayload();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAudit(true);
      setTimeout(() => setCopiedAudit(false), 2000);
    } catch {
      // fallback silencioso
    }
  };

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
                <span>{task.title}</span>
                {task.assignees && task.assignees.length > 0 && (
                  <span className="ml-1.5 text-[#DC2626] font-black">
                    {task.assignees.map((a) => `@${a.nickname}`).join(' ')}
                  </span>
                )}
              </h1>
            </div>
          </div>

          {/* Corpo de Alta Densidade (máximo de informação visível sem rolar, sem estouro horizontal) */}
          <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3.5 py-3 space-y-2.5">
            {/* Confirmação Obrigatória "Li e estou ciente" — exibida somente enquanto o usuário específico ainda NÃO confirmou */}
            {task.forceRead && !task.readAt && (
              <div className="px-3 py-2 rounded-xl border bg-[#FFCC00]/20 border-[#FFCC00] text-slate-900">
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
              </div>
            )}

            {/* Responsável(is) atribuído(s) na Loja */}
            {task.assignees && task.assignees.length > 0 && (
              <div className="flex items-center flex-wrap gap-1.5 px-3 py-2 rounded-xl bg-red-50/70 border border-red-200/80 text-xs">
                <span className="text-slate-600 font-semibold">Responsável:</span>
                {task.assignees.map((a) => (
                  <span
                    key={a.email}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-red-200 text-[#DC2626] font-extrabold text-[11px]"
                  >
                    @{a.nickname}
                    {a.name && a.name.toLowerCase() !== a.nickname.toLowerCase() && (
                      <span className="text-slate-500 font-medium">({a.name})</span>
                    )}
                  </span>
                ))}
                {isDone && task.sharedCompletedBy && (
                  <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-[#16A34A]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Concluída por {task.sharedCompletedBy}</span>
                  </span>
                )}
              </div>
            )}

            {/* Faixa Compacta em 1 Linha: Prazo + Status */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F4F6F9] border border-slate-200/70 text-xs">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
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
                    {isRecurringTask(task.recurrence) && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-indigo-100 text-[#003399] text-[10px] font-extrabold whitespace-nowrap">
                        <Repeat className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{formatRecurrenceBadge(task.recurrence)}</span>
                      </span>
                    )}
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
                  Nova data/hora{' '}
                  {task.source === 'store' &&
                  task.assignees &&
                  task.assignees.length > 0 &&
                  canUseAdminMode
                    ? `(reagenda e notifica ${task.assignees.map((a) => `@${a.nickname}`).join(', ')})`
                    : isSharedTask && !isAdminMode
                    ? '(só para você)'
                    : isSharedTask
                    ? '(para toda a equipe)'
                    : ''}
                  :
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <CalendarDateTimePicker
                      id="reschedule-datetime"
                      value={rescheduleValue}
                      onChange={setRescheduleValue}
                      className="border-orange-300"
                    />
                  </div>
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

            {/* Auditoria da Equipe sob demanda (somente quando "Li e estou ciente" está ativo, para Admin/Master) */}
            {isSharedTask &&
              task.forceRead &&
              (profile?.role === 'admin' || profile?.role === 'master') && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-[#003399]" aria-hidden="true" />
                      <span>Auditoria da Equipe</span>
                    </span>

                    {!auditOpen ? (
                      <button
                        type="button"
                        onClick={() => handleLoadAudit(false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#003399] hover:bg-[#0044CC] text-white text-[11px] font-bold shadow-2xs transition cursor-pointer"
                      >
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        <span>Ver Auditoria</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleLoadAudit(true)}
                        disabled={loadingAudit}
                        aria-label="Atualizar auditoria"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${loadingAudit ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>Atualizar</span>
                      </button>
                    )}
                  </div>

                  {auditOpen && loadingAudit && !auditReport && (
                    <div className="flex items-center justify-center gap-2 py-4 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#003399]" aria-hidden="true" />
                      <span>Consultando impactados e ciências...</span>
                    </div>
                  )}

                  {auditOpen && auditError && (
                    <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                      {auditError}
                    </div>
                  )}

                  {auditOpen && auditReport && (() => {
                    const isStoreMode =
                      auditViewMode === 'stores' && auditReport.scope !== 'store';
                    const total = isStoreMode
                      ? auditReport.totalStores
                      : auditReport.totalPeople;
                    const awareCount = isStoreMode
                      ? auditReport.awareStoresCount
                      : auditReport.awarePeopleCount;
                    const pendingCount = isStoreMode
                      ? auditReport.pendingStoresCount
                      : auditReport.pendingPeopleCount;
                    const pct = total > 0 ? Math.round((awareCount / total) * 100) : 0;

                    const filteredStores = isStoreMode
                      ? auditReport.stores.filter((s) =>
                          auditFilter === 'pending' ? !s.isAware : s.isAware
                        )
                      : [];
                    const filteredPeople = !isStoreMode
                      ? auditReport.people.filter((p) =>
                          auditFilter === 'pending' ? !p.isAware : p.isAware
                        )
                      : [];

                    return (
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                        {/* Resumo + Barra de Progresso */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-extrabold text-slate-800">
                              {awareCount} de {total}{' '}
                              {isStoreMode ? 'lojas cientes' : 'pessoas cientes'}
                            </span>
                            <span className="font-extrabold text-[#003399]">{pct}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                pct === 100 ? 'bg-[#16A34A]' : 'bg-[#003399]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        {/* Filtros Rápidos: Não Ciente / Ciente + Alternador Lojas / Pessoas */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5">
                            <button
                              type="button"
                              onClick={() => setAuditFilter('pending')}
                              className={`px-2 py-1 rounded-md text-[11px] font-extrabold transition cursor-pointer ${
                                auditFilter === 'pending'
                                  ? 'bg-[#B91C1C] text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Não Ciente ({pendingCount})
                            </button>
                            <button
                              type="button"
                              onClick={() => setAuditFilter('aware')}
                              className={`px-2 py-1 rounded-md text-[11px] font-extrabold transition cursor-pointer ${
                                auditFilter === 'aware'
                                  ? 'bg-[#16A34A] text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Ciente ({awareCount})
                            </button>
                          </div>

                          {auditReport.scope !== 'store' && auditReport.stores.length > 0 && (
                            <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5">
                              <button
                                type="button"
                                onClick={() => setAuditViewMode('stores')}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                                  auditViewMode === 'stores'
                                    ? 'bg-[#003399] text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                <Store className="w-3 h-3" aria-hidden="true" />
                                <span>Lojas</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setAuditViewMode('people')}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                                  auditViewMode === 'people'
                                    ? 'bg-[#003399] text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                <Users className="w-3 h-3" aria-hidden="true" />
                                <span>Pessoas</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Lista de Impactados */}
                        <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                          {isStoreMode ? (
                            filteredStores.length > 0 ? (
                              filteredStores.map((st) => (
                                <div
                                  key={st.storeCode}
                                  className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/80"
                                >
                                  <div className="min-w-0">
                                    <p className="font-bold text-slate-800 truncate">
                                      {st.label}
                                    </p>
                                    {st.isAware && st.awareNames.length > 0 && (
                                      <p className="text-[10px] text-slate-500 truncate">
                                        {st.awareNames.join(', ')}
                                        {st.latestReadAt
                                          ? ` • ${new Intl.DateTimeFormat('pt-BR', {
                                              day: '2-digit',
                                              month: '2-digit',
                                              hour: '2-digit',
                                              minute: '2-digit',
                                            }).format(st.latestReadAt)}`
                                          : ''}
                                      </p>
                                    )}
                                  </div>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-sm text-[10px] font-extrabold shrink-0 ${
                                      st.isAware
                                        ? 'bg-green-100 text-[#16A34A]'
                                        : 'bg-red-100 text-[#B91C1C]'
                                    }`}
                                  >
                                    {st.isAware
                                      ? st.totalPeople > 1
                                        ? `Ciente (${st.awarePeople}/${st.totalPeople})`
                                        : 'Ciente'
                                      : 'Não Ciente'}
                                  </span>
                                </div>
                              ))
                            ) : (
                              <p className="text-center text-xs text-slate-500 py-3">
                                {auditFilter === 'pending'
                                  ? 'Todas as lojas já confirmaram ciência!'
                                  : 'Nenhuma loja confirmou ciência ainda.'}
                              </p>
                            )
                          ) : filteredPeople.length > 0 ? (
                            filteredPeople.map((p) => (
                              <div
                                key={p.email}
                                className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/80"
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-800 truncate">
                                    {p.chapa ? `${p.chapa} • ` : ''}
                                    {p.name}
                                  </p>
                                  <p className="text-[10px] text-slate-500 truncate">
                                    {p.storeCode
                                      ? `${p.storeCode}${p.storeName ? ` ${p.storeName}` : ''}`
                                      : p.jobTitle || p.email}
                                    {p.isAware && p.readAt
                                      ? ` • ${new Intl.DateTimeFormat('pt-BR', {
                                          day: '2-digit',
                                          month: '2-digit',
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        }).format(p.readAt)}`
                                      : ''}
                                  </p>
                                </div>
                                <span
                                  className={`px-1.5 py-0.5 rounded-sm text-[10px] font-extrabold shrink-0 ${
                                    p.isAware
                                      ? 'bg-green-100 text-[#16A34A]'
                                      : 'bg-red-100 text-[#B91C1C]'
                                  }`}
                                >
                                  {p.isAware ? 'Ciente' : 'Não Ciente'}
                                </span>
                              </div>
                            ))
                          ) : (
                            <p className="text-center text-xs text-slate-500 py-3">
                              {auditFilter === 'pending'
                                ? 'Todos os colaboradores já confirmaram ciência!'
                                : 'Nenhum colaborador confirmou ciência ainda.'}
                            </p>
                          )}
                        </div>

                        {/* Barra de Encaminhamento / Cobrança Direta (WhatsApp, E-mail/Share, Copiar) */}
                        <div className="pt-1.5 border-t border-slate-200/80 grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={handleShareWhatsApp}
                            className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-[#16A34A] hover:bg-green-700 text-white text-[11px] font-extrabold shadow-2xs transition cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>WhatsApp</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleShareNativeOrEmail}
                            className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-[#003399] hover:bg-[#0044CC] text-white text-[11px] font-extrabold shadow-2xs transition cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>E-mail / Apps</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleCopyAudit}
                            className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-extrabold transition cursor-pointer"
                          >
                            {copiedAudit ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />
                                <span className="text-[#16A34A]">Copiado!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Copiar</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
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
                    disabled={!canComplete || (needsForceRead && !isDone)}
                    title={
                      !canComplete
                        ? 'Apenas o(s) colaborador(es) mencionado(s), quem criou ou o Gerente pode concluir'
                        : needsForceRead && !isDone
                        ? 'Toque em "Li e estou ciente" antes de concluir'
                        : undefined
                    }
                    onClick={() => canComplete && onToggleDone(task)}
                    className={`w-full min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 py-1.5 sm:h-9 px-1 sm:px-2.5 rounded-lg text-[10px] sm:text-xs font-extrabold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      !canComplete
                        ? 'bg-slate-200 text-slate-500'
                        : isDone
                        ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                        : 'bg-[#16A34A] text-white hover:brightness-105 shadow-2xs'
                    }`}
                  >
                    {!canComplete ? (
                      <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">
                      {!canComplete ? 'Restrito' : isDone ? 'Reabrir' : 'Concluir'}
                    </span>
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
