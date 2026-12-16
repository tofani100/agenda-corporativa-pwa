import React, { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  Upload,
  Trash2,
  Loader2,
  Sparkles,
  Eye,
  BellRing,
  AlertCircle,
  Repeat,
  UserCheck,
  PhoneCall,
  Volume2,
} from 'lucide-react';
import {
  AlertMode,
  AttachmentMeta,
  DisplayTask,
  RecurrenceFreq,
  TaskAssignee,
  TaskPriority,
  TaskRecurrence,
  TaskTab,
} from '../types';
import { TASK_ICON_OPTIONS, DynamicTaskIcon } from '../utils/lucideIconMap';
import { playAlarmPreview } from '../utils/alarmSound';
import { processAndUploadAttachment } from '../services/imageCompressor';
import { fetchStoreMembers } from '../services/storeMembersService';
import { useAdminMode } from '../contexts/AdminModeContext';
import { useAuth } from '../contexts/AuthContext';

export interface TaskFormDraft {
  id?: string;
  targetTab: TaskTab;
  title: string;
  description: string;
  icon: string;
  dueDateIso: string;
  priority: TaskPriority;
  forceRead: boolean;
  isPerennial?: boolean;
  recurrence?: TaskRecurrence | null;
  assignees?: TaskAssignee[];
  notifyEnabled?: boolean;
  alertMode?: AlertMode;
  reminderOffsetsMin: number[];
  attachments: AttachmentMeta[];
}

interface TaskFormModalProps {
  open: boolean;
  initialDraft: TaskFormDraft | null;
  activeStoreCode?: string;
  onClose: () => void;
  onSave: (draft: TaskFormDraft) => Promise<void>;
}

function isoToDateTimeLocal(iso: string): string {
  const d = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${safe.getFullYear()}-${pad(safe.getMonth() + 1)}-${pad(safe.getDate())}T${pad(
    safe.getHours()
  )}:${pad(safe.getMinutes())}`;
}

function dateToInputDay(d: Date | null | undefined): string {
  if (!d || Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function displayTaskToDraft(task: DisplayTask): TaskFormDraft {
  const baseMs = task.baseDueDate.getTime();
  const offsets = (task.reminders || []).map((r) => {
    const diff = Math.round((r.getTime() - baseMs) / 60000);
    if (diff <= -30) return -60;
    if (diff >= 15) return 30;
    return 0;
  });
  const uniqueOffsets = Array.from(new Set(offsets));
  return {
    id: task.id,
    targetTab: task.source,
    title: task.title,
    description: task.description,
    icon: task.icon || 'ClipboardCheck',
    dueDateIso: task.baseDueDate.toISOString(),
    priority: task.priority,
    forceRead: task.forceRead,
    isPerennial: Boolean(task.isPerennial),
    recurrence: task.recurrence || null,
    assignees: task.assignees || [],
    notifyEnabled: Boolean(task.notifyEnabled),
    alertMode: task.alertMode || 'push',
    reminderOffsetsMin: uniqueOffsets.length > 0 ? uniqueOffsets : task.notifyEnabled ? [0] : [],
    attachments: task.attachments || [],
  };
}

export const TaskFormModal: React.FC<TaskFormModalProps> = ({
  open,
  initialDraft,
  activeStoreCode,
  onClose,
  onSave,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const formId = useId();
  const { profile } = useAuth();
  const {
    isAdminMode,
    canUseAdminMode,
    isStoreManager,
    canCreateCiTask,
    canCreateGroupTask,
    canCreateStoreTask,
    canDemandForceReadAndInsistentReminders,
  } = useAdminMode();
  const canAssignStoreMembers = Boolean(canUseAdminMode || isStoreManager);

  const [targetTab, setTargetTab] = useState<TaskTab>('individual');
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [icon, setIcon] = useState<string>('ClipboardCheck');
  const [dueLocal, setDueLocal] = useState<string>(isoToDateTimeLocal(new Date().toISOString()));
  const [priority, setPriority] = useState<TaskPriority>('media');
  const [forceRead, setForceRead] = useState<boolean>(false);
  const [isPerennial, setIsPerennial] = useState<boolean>(false);
  const [recurrenceFreq, setRecurrenceFreq] = useState<RecurrenceFreq>('none');
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [recurrenceEndDate, setRecurrenceEndDate] = useState<string>('');
  const [assignees, setAssignees] = useState<TaskAssignee[]>([]);
  const [storeMembers, setStoreMembers] = useState<TaskAssignee[]>([]);
  const [loadingMembers, setLoadingMembers] = useState<boolean>(false);
  const [notifyEnabled, setNotifyEnabled] = useState<boolean>(false);
  const [alertMode, setAlertMode] = useState<AlertMode>('push');
  const [reminderOffsets, setReminderOffsets] = useState<number[]>([]);
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);

  const [uploading, setUploading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && initialDraft) {
      let allowedTab: TaskTab = initialDraft.targetTab;
      if (allowedTab === 'ci' && !canCreateCiTask) {
        allowedTab = canCreateGroupTask ? 'group' : canCreateStoreTask ? 'store' : 'individual';
      } else if (allowedTab === 'group' && !canCreateGroupTask) {
        allowedTab = canCreateStoreTask ? 'store' : 'individual';
      } else if (allowedTab === 'store' && !canCreateStoreTask) {
        allowedTab = 'individual';
      }

      setTargetTab(allowedTab);
      setTitle(initialDraft.title);
      setDescription(initialDraft.description);
      setIcon(initialDraft.icon || 'ClipboardCheck');
      setDueLocal(isoToDateTimeLocal(initialDraft.dueDateIso));
      setPriority(initialDraft.priority || 'media');
      setForceRead(
        canDemandForceReadAndInsistentReminders ? Boolean(initialDraft.forceRead) : false
      );
      setIsPerennial(Boolean(initialDraft.isPerennial));
      const initRec = initialDraft.isPerennial ? null : initialDraft.recurrence || null;
      const initFreq: RecurrenceFreq =
        initRec?.freq && initRec.freq !== 'none' ? initRec.freq : 'none';
      setRecurrenceFreq(initFreq);
      setRecurrenceDays(
        initRec?.daysOfWeek && initRec.daysOfWeek.length > 0 ? initRec.daysOfWeek : []
      );
      setRecurrenceEndDate(dateToInputDay(initRec?.endDate ?? null));
      setAssignees(Array.isArray(initialDraft.assignees) ? initialDraft.assignees : []);
      const initialNotify = Boolean(initialDraft.notifyEnabled);
      setNotifyEnabled(initialNotify);
      setAlertMode(
        allowedTab === 'individual' &&
          (initialDraft.alertMode === 'alarm' || initialDraft.alertMode === 'call')
          ? initialDraft.alertMode
          : 'push'
      );
      setReminderOffsets(
        initialNotify
          ? initialDraft.reminderOffsetsMin && initialDraft.reminderOffsetsMin.length > 0
            ? initialDraft.reminderOffsetsMin
            : [0]
          : []
      );
      setAttachments(initialDraft.attachments || []);
      setErrorMsg(null);
      setSaving(false);
      setUploading(false);

      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initialDraft, canCreateCiTask, canCreateGroupTask, canCreateStoreTask, canDemandForceReadAndInsistentReminders]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  useEffect(() => {
    if (!open || targetTab !== 'store' || !activeStoreCode || !canAssignStoreMembers) return;
    let cancelled = false;
    setLoadingMembers(true);
    fetchStoreMembers(activeStoreCode)
      .then((list) => {
        if (!cancelled) setStoreMembers(list);
      })
      .catch(() => {
        if (!cancelled) setStoreMembers([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingMembers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetTab, activeStoreCode]);

  const toggleAssignee = (member: TaskAssignee) => {
    const exists = assignees.some((a) => a.email === member.email);
    if (exists) {
      setAssignees((prev) => prev.filter((a) => a.email !== member.email));
      return;
    }
    if (assignees.length >= 3) return;
    setAssignees((prev) => [...prev, member]);
    // Ao selecionar um @apelido, ativa automaticamente a flag de notificação Push (no horário)
    if (!notifyEnabled) {
      setNotifyEnabled(true);
      setReminderOffsets((curr) => (curr.length > 0 ? curr : [0]));
    }
  };

  const toggleReminderOffset = (offsetMin: number) => {
    setReminderOffsets((prev) =>
      prev.includes(offsetMin) ? prev.filter((o) => o !== offsetMin) : [...prev, offsetMin]
    );
  };

  const toggleRecurrenceDay = (dayIdx: number) => {
    setRecurrenceDays((prev) => {
      if (prev.includes(dayIdx)) {
        // Mantém pelo menos 1 dia selecionado quando está em modo Semanal
        return prev.length > 1 ? prev.filter((d) => d !== dayIdx) : prev;
      }
      return [...prev, dayIdx].sort((a, b) => a - b);
    });
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !profile) return;

    if (attachments.length + files.length > 10) {
      setErrorMsg('Limite máximo de 10 anexos por tarefa.');
      e.target.value = '';
      return;
    }

    setUploading(true);
    setErrorMsg(null);
    try {
      const uploaded: AttachmentMeta[] = [];
      for (const file of files) {
        const meta = await processAndUploadAttachment(file, profile.groupId);
        uploaded.push(meta);
      }
      setAttachments((prev) => [...prev, ...uploaded].slice(0, 10));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao otimizar/enviar anexo.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Informe o título da tarefa.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const parsedDue = new Date(dueLocal);
      const safeDue = Number.isNaN(parsedDue.getTime()) ? new Date() : parsedDue;
      let recurrencePayload: TaskRecurrence | null = null;
      if (!isPerennial && recurrenceFreq !== 'none') {
        let parsedEndDate: Date | null = null;
        if (recurrenceEndDate) {
          const [ey, em, ed] = recurrenceEndDate.split('-').map(Number);
          if (ey && em && ed) {
            parsedEndDate = new Date(ey, em - 1, ed, 23, 59, 59, 999);
          }
        }
        recurrencePayload = {
          freq: recurrenceFreq,
          daysOfWeek:
            recurrenceFreq === 'weekly'
              ? recurrenceDays.length > 0
                ? [...recurrenceDays].sort((a, b) => a - b)
                : [safeDue.getDay()]
              : undefined,
          dayOfMonth: recurrenceFreq === 'monthly' ? safeDue.getDate() : undefined,
          endDate: parsedEndDate,
        };
      }

      const savePromise = onSave({
        id: initialDraft?.id,
        targetTab,
        title: title.trim(),
        description: description.trim(),
        icon,
        dueDateIso: isPerennial ? new Date().toISOString() : safeDue.toISOString(),
        priority,
        forceRead:
          (targetTab === 'ci' || targetTab === 'group' || targetTab === 'store') &&
          canDemandForceReadAndInsistentReminders
            ? forceRead
            : false,
        isPerennial,
        recurrence: recurrencePayload,
        assignees: targetTab === 'store' && canAssignStoreMembers ? assignees : [],
        notifyEnabled,
        alertMode: targetTab === 'individual' && notifyEnabled ? alertMode : 'push',
        reminderOffsetsMin:
          notifyEnabled && !isPerennial
            ? reminderOffsets.length > 0
              ? reminderOffsets
              : [0]
            : [],
        attachments,
      });

      // Com cache persistente do Firestore (PWA), a gravação local é instantânea.
      // Aguarda até 2s pelo ACK do servidor; se a rede móvel oscilar, fecha imediatamente e sincroniza em segundo plano.
      await Promise.race([
        savePromise,
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);

      savePromise.catch((bgErr) => {
        console.error('[Background Firestore Sync Error]:', bgErr);
      });

      setSaving(false);
      if (dialogRef.current?.open) {
        dialogRef.current.close();
      } else {
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível salvar a tarefa.');
      setSaving(false);
    }
  };

  const isEditing = Boolean(initialDraft?.id);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'closerequest' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby={titleId}
      className="dialog-flex full-bleed-mobile modal-desktop rounded-none sm:rounded-2xl bg-white text-slate-900 p-0 shadow-2xl border-0 sm:border sm:border-slate-200 overflow-hidden"
    >
      {/* Cabeçalho Fixo (nunca sai da tela) */}
      <div
        className={`px-3.5 py-2.5 text-white flex items-center justify-between shrink-0 safe-top ${
          isAdminMode && (targetTab === 'group' || targetTab === 'store')
            ? 'bg-[#B91C1C]'
            : 'bg-[#003399]'
        }`}
      >
        <h1 id={titleId} className="text-sm sm:text-base font-extrabold flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#FFCC00]" aria-hidden="true" />
          <span>{isEditing ? 'Editar Tarefa' : 'Confirmar Tarefa'}</span>
        </h1>
        <form method="dialog">
          <button
            type="submit"
            aria-label="Fechar formulário de tarefa"
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      {/* Faixa Fixa de Erro (sempre visível logo abaixo do cabeçalho, sem sobreposição) */}
      {errorMsg && (
        <div
          role="alert"
          className="px-3.5 py-2 bg-red-50 border-b border-red-200 text-xs text-red-800 font-bold flex items-start justify-between gap-2 shrink-0"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Fechar aviso de erro"
            className="p-0.5 text-red-600 hover:bg-red-100 rounded-sm shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Corpo Rolável Compacto */}
      <form
        id={formId}
        onSubmit={handleSubmit}
        className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-2.5"
      >
        {/* Destino: CI's vs GGL vs LOJA vs Eu */}
        {!isEditing && (
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#F4F6F9]">
            <button
              type="button"
              disabled={!canCreateCiTask}
              onClick={() => canCreateCiTask && setTargetTab('ci')}
              title={
                !canCreateCiTask
                  ? 'Requer Modo Admin ou permissão de postagem para publicar CI'
                  : undefined
              }
              className={`py-1.5 px-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer disabled:opacity-40 truncate ${
                targetTab === 'ci'
                  ? isAdminMode
                    ? 'bg-[#B91C1C] text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              CI's
            </button>

            <button
              type="button"
              disabled={!canCreateGroupTask}
              onClick={() => canCreateGroupTask && setTargetTab('group')}
              title={
                !canCreateGroupTask
                  ? 'Requer acesso à GGL + Modo Admin ou permissão de postagem'
                  : undefined
              }
              className={`py-1.5 px-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer disabled:opacity-40 truncate ${
                targetTab === 'group'
                  ? isAdminMode
                    ? 'bg-[#B91C1C] text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              GGL
            </button>

            <button
              type="button"
              disabled={!canCreateStoreTask}
              onClick={() => canCreateStoreTask && setTargetTab('store')}
              title={
                !canCreateStoreTask
                  ? 'Requer vínculo a uma Loja + Modo Admin ou permissão de postagem'
                  : undefined
              }
              className={`py-1.5 px-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer disabled:opacity-40 truncate ${
                targetTab === 'store'
                  ? isAdminMode
                    ? 'bg-[#B91C1C] text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              LOJA
            </button>

            <button
              type="button"
              onClick={() => setTargetTab('individual')}
              className={`py-1.5 px-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer truncate ${
                targetTab === 'individual'
                  ? 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Eu
            </button>
          </div>
        )}

        {/* Título */}
        <div>
          <label htmlFor="task-title" className="block text-xs font-bold text-slate-700 mb-1">
            Título da Atividade *
          </label>
          <input
            id="task-title"
            type="text"
            required
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Conferir precificação do setor de Lar"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0044CC]"
          />
        </div>

        {/* Seleção Opcional de Responsável(is) na Loja (@apelido em vermelho) — somente aba LOJA (todos os admins e gerente) */}
        {targetTab === 'store' && activeStoreCode && canAssignStoreMembers && (
          <div
            className={`p-2.5 rounded-xl border transition-colors space-y-1.5 ${
              assignees.length > 0
                ? 'bg-red-50/50 border-red-200'
                : 'bg-[#F4F6F9] border-slate-200/80'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-slate-700">
                <UserCheck className="w-3.5 h-3.5 text-[#DC2626]" aria-hidden="true" />
                <span>Responsável na loja (opcional)</span>
              </span>
              <span className="text-[10px] font-bold text-slate-500">
                {assignees.length > 0 ? `${assignees.length}/3 selecionado(s)` : 'Até 3 colaboradores'}
              </span>
            </div>

            {loadingMembers ? (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 py-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#003399]" aria-hidden="true" />
                <span>Carregando equipe da loja {activeStoreCode}...</span>
              </div>
            ) : storeMembers.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Nenhum colaborador encontrado na loja {activeStoreCode}.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {storeMembers.map((member) => {
                  const selected = assignees.some((a) => a.email === member.email);
                  const limitReached = !selected && assignees.length >= 3;
                  return (
                    <button
                      key={member.email}
                      type="button"
                      disabled={limitReached}
                      onClick={() => toggleAssignee(member)}
                      title={member.name || member.nickname}
                      aria-pressed={selected}
                      className={`px-2.5 py-1 rounded-full text-xs font-extrabold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-[#DC2626] text-white border-[#DC2626] shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-red-300 hover:text-[#DC2626]'
                      }`}
                    >
                      @{member.nickname}
                    </button>
                  );
                })}
              </div>
            )}

            {assignees.length > 0 && (
              <p className="text-[11px] text-slate-600 leading-tight">
                Exibição:{' '}
                <strong className="text-slate-800">{title.trim() || 'Título da tarefa'}</strong>{' '}
                <span className="text-[#DC2626] font-extrabold">
                  {assignees.map((a) => `@${a.nickname}`).join(' ')}
                </span>
                {' · '}Push será enviado apenas para o(s) mencionado(s).
              </p>
            )}
          </div>
        )}

        {/* Prazo (Atraso após) + Flag Perene e Prioridade */}
        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-7">
            <div className="flex items-center justify-between gap-1 mb-1">
              <label htmlFor="task-due" className="text-[11px] sm:text-xs font-bold text-slate-700 truncate">
                {isPerennial ? 'Perene (Sem prazo)' : 'Prazo (Atraso após) *'}
              </label>
              <label
                htmlFor="task-perennial"
                className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#003399] cursor-pointer shrink-0"
              >
                <input
                  id="task-perennial"
                  type="checkbox"
                  checked={isPerennial}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsPerennial(checked);
                    if (checked) setRecurrenceFreq('none');
                  }}
                  className="w-3.5 h-3.5 accent-[#003399]"
                />
                <span>Perene</span>
              </label>
            </div>
            {isPerennial ? (
              <div className="w-full px-2.5 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-[11px] font-bold text-[#003399] truncate">
                Fixa por tempo indeterminado
              </div>
            ) : (
              <input
                id="task-due"
                type="datetime-local"
                required
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
                className="w-full px-2 py-1.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-[#0044CC]"
              />
            )}
          </div>

          <div className="col-span-5">
            <label htmlFor="task-priority" className="block text-xs font-bold text-slate-700 mb-1">
              Prioridade
            </label>
            <select
              id="task-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="w-full px-2 py-1.5 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:border-[#0044CC]"
            >
              <option value="alta">Alta (Urgente)</option>
              <option value="media">Média (Rotina)</option>
              <option value="baixa">Baixa</option>
            </select>
          </div>
        </div>

        {/* Bloco Compacto de Recorrência (mutuamente exclusivo com Perene) */}
        {!isPerennial && (
          <div
            className={`p-2.5 rounded-xl border transition-colors space-y-2 ${
              recurrenceFreq !== 'none'
                ? 'bg-indigo-50/70 border-indigo-200'
                : 'bg-[#F4F6F9] border-slate-200/80'
            }`}
          >
            <div className="grid grid-cols-12 gap-2 items-end">
              <div className={recurrenceFreq !== 'none' ? 'col-span-7' : 'col-span-12'}>
                <label
                  htmlFor="task-recurrence"
                  className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-slate-700 mb-1"
                >
                  <Repeat className="w-3.5 h-3.5 text-[#003399]" aria-hidden="true" />
                  <span>Repetir tarefa</span>
                </label>
                <select
                  id="task-recurrence"
                  value={recurrenceFreq}
                  onChange={(e) => {
                    const nextFreq = e.target.value as RecurrenceFreq;
                    setRecurrenceFreq(nextFreq);
                    if (nextFreq !== 'none') {
                      setIsPerennial(false);
                    }
                    if (nextFreq === 'weekly' && recurrenceDays.length === 0) {
                      const d = new Date(dueLocal);
                      setRecurrenceDays([Number.isNaN(d.getTime()) ? new Date().getDay() : d.getDay()]);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:border-[#0044CC]"
                >
                  <option value="none">Não repetir (tarefa única)</option>
                  <option value="daily">Todos os dias</option>
                  <option value="weekdays">Segunda a Sexta (dias úteis)</option>
                  <option value="weekly">Semanalmente (escolher dias)</option>
                  <option value="monthly">Mensalmente (mesmo dia do mês)</option>
                </select>
              </div>

              {recurrenceFreq !== 'none' && (
                <div className="col-span-5">
                  <label
                    htmlFor="task-recurrence-end"
                    className="block text-[11px] font-bold text-slate-700 mb-1 truncate"
                  >
                    Repetir até (opcional)
                  </label>
                  <input
                    id="task-recurrence-end"
                    type="date"
                    value={recurrenceEndDate}
                    onChange={(e) => setRecurrenceEndDate(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:border-[#0044CC]"
                  />
                </div>
              )}
            </div>

            {recurrenceFreq === 'weekly' && (
              <div className="flex items-center justify-between gap-1 pt-0.5">
                {[
                  { idx: 0, label: 'D', full: 'Domingo' },
                  { idx: 1, label: 'S', full: 'Segunda' },
                  { idx: 2, label: 'T', full: 'Terça' },
                  { idx: 3, label: 'Q', full: 'Quarta' },
                  { idx: 4, label: 'Q', full: 'Quinta' },
                  { idx: 5, label: 'S', full: 'Sexta' },
                  { idx: 6, label: 'S', full: 'Sábado' },
                ].map((day) => {
                  const active = recurrenceDays.includes(day.idx);
                  return (
                    <button
                      key={day.idx}
                      type="button"
                      onClick={() => toggleRecurrenceDay(day.idx)}
                      title={day.full}
                      aria-label={day.full}
                      aria-pressed={active}
                      className={`w-8 h-8 rounded-full text-xs font-extrabold transition cursor-pointer ${
                        active
                          ? 'bg-[#003399] text-white shadow-2xs'
                          : 'bg-white text-slate-600 border border-slate-300 hover:border-[#003399]'
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
            )}

            {recurrenceFreq !== 'none' && (
              <p className="text-[11px] text-slate-600 leading-tight">
                Aparece automaticamente na agenda nos dias programados (sem acumular atrasos de dias anteriores).
              </p>
            )}
          </div>
        )}

        {/* Ícone da Atividade */}
        <div>
          <label htmlFor="task-icon" className="block text-xs font-bold text-slate-700 mb-1">
            Ícone da Operação
          </label>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#003399] flex items-center justify-center shrink-0">
              <DynamicTaskIcon name={icon} className="w-4 h-4" />
            </div>
            <select
              id="task-icon"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
            >
              {TASK_ICON_OPTIONS.map((opt) => (
                <option key={opt.name} value={opt.name}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Descrição */}
        <div>
          <label htmlFor="task-desc" className="block text-xs font-bold text-slate-700 mb-1">
            Descrição / Instruções
          </label>
          <textarea
            id="task-desc"
            rows={2}
            maxLength={3000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Detalhes opcionais, metas ou orientações..."
            className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0044CC]"
          />
        </div>

        {/* Bloco Profissional de Notificações Push (disponível para todas as abas) */}
        <div
          className={`p-3 rounded-xl border transition-colors space-y-2.5 ${
            notifyEnabled
              ? 'bg-blue-50/70 border-blue-200'
              : 'bg-[#F4F6F9] border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="notify-enabled-switch"
              className="flex items-center gap-2 cursor-pointer min-w-0"
            >
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  notifyEnabled
                    ? 'bg-[#003399] text-white'
                    : 'bg-white border border-slate-200 text-slate-400'
                }`}
              >
                <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 leading-tight">
                  Gerar notificação Push
                </p>
                <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                  {notifyEnabled
                    ? isPerennial
                      ? 'Perene (sem prazo): envia aviso único ao publicar.'
                      : 'Dispara somente no horário agendado (não envia ao salvar).'
                    : 'Desativado — apenas registra na agenda sem alertas.'}
                </p>
              </div>
            </label>

            <input
              id="notify-enabled-switch"
              type="checkbox"
              {...({ switch: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              checked={notifyEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setNotifyEnabled(next);
                if (next && reminderOffsets.length === 0) {
                  setReminderOffsets([0]);
                }
              }}
              className="w-4 h-4 accent-[#003399] shrink-0"
            />
          </div>

          {notifyEnabled && !isPerennial && (
            <div className="pt-2 border-t border-blue-200/70 space-y-2.5">
              <div>
                <span className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Quando notificar:
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { offset: 0, label: 'No horário' },
                    { offset: -60, label: '1h antes' },
                    { offset: 30, label: 'Atraso +30m' },
                  ].map((item) => {
                    const active = reminderOffsets.includes(item.offset);
                    return (
                      <button
                        key={item.offset}
                        type="button"
                        onClick={() => toggleReminderOffset(item.offset)}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                          active
                            ? 'bg-[#003399] text-white border-[#003399] shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:border-blue-300'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {targetTab === 'individual' && (
                <div className="pt-2 border-t border-blue-200/70">
                  <span className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    Tipo de alerta (Minha Agenda):
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAlertMode('push')}
                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                        alertMode === 'push'
                          ? 'bg-[#003399] text-white border-[#003399] shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-blue-300'
                      }`}
                    >
                      <BellRing className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Notificação</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlertMode('alarm')}
                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                        alertMode === 'alarm' || alertMode === 'call'
                          ? 'bg-[#FFCC00] text-[#003399] border-[#EAB308] shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-amber-300'
                      }`}
                    >
                      <PhoneCall className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Alarme / Chamada</span>
                    </button>
                  </div>
                  {(alertMode === 'alarm' || alertMode === 'call') && (
                    <div className="mt-2 p-2 rounded-lg bg-amber-50/90 border border-amber-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-[#003399] font-semibold leading-tight">
                          Rajada insistente: até <strong>3 toques</strong> (00:00, +1m, +2m) +
                          tela cheia estilo chamada e voz ao atender.
                        </p>
                        <button
                          type="button"
                          onClick={() => playAlarmPreview()}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-amber-300 text-[10px] font-extrabold text-[#003399] hover:bg-amber-100 transition cursor-pointer"
                        >
                          <Volume2 className="w-3 h-3" aria-hidden="true" />
                          <span>Ouvir</span>
                        </button>
                      </div>
                      <details className="text-[10px] text-slate-600">
                        <summary className="cursor-pointer font-bold text-[#003399] hover:underline">
                          Dica: deixar o som ainda mais alto com tela bloqueada (Android)
                        </summary>
                        <p className="mt-1 leading-relaxed text-slate-600">
                          Segure o ícone <strong>Agenda Pernam</strong> na tela inicial →{' '}
                          <strong>Informações do app</strong> → <strong>Notificações</strong> →{' '}
                          troque o <strong>Som</strong> para um toque longo/alarme do aparelho.
                        </p>
                      </details>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bloco Separado de Governança / Ciência Obrigatória (Gestores em CI's, GGL e LOJA) */}
        {(targetTab === 'ci' || targetTab === 'group' || targetTab === 'store') &&
          canDemandForceReadAndInsistentReminders && (
            <label
              htmlFor="force-read-check"
              className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                forceRead
                  ? 'bg-amber-50 border-[#FFCC00]'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Eye className="w-4 h-4 text-[#003399] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 leading-tight">
                    Exigir confirmação "Li e estou ciente"
                  </p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                    Fixa aviso amarelo no topo até o colaborador confirmar leitura.
                  </p>
                </div>
              </div>
              <input
                id="force-read-check"
                type="checkbox"
                checked={forceRead}
                onChange={(e) => setForceRead(e.target.checked)}
                className="w-4 h-4 accent-[#003399] shrink-0"
              />
            </label>
          )}

        {/* Upload de Múltiplos Anexos Leves */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-slate-700">
              Anexos ({attachments.length}/10) — Planilha ≤10MB, PDF/Vídeo ≤50MB
            </span>
          </div>

          <label
            htmlFor="attachment-input"
            className="flex items-center justify-center gap-2 w-full py-2 px-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-[#0044CC] bg-[#F4F6F9] text-xs font-bold text-[#003399] cursor-pointer transition"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Enviando anexo(s)... aguarde</span>
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>Adicionar Foto, PDF, Planilha ou Vídeo</span>
              </>
            )}
            <input
              id="attachment-input"
              type="file"
              multiple
              accept="image/*,video/*,.pdf,.xlsx,.xls,.csv,.doc,.docx"
              onChange={handleFilesSelected}
              disabled={uploading || attachments.length >= 10}
              className="sr-only"
            />
          </label>

          {attachments.length > 0 && (
            <div className="mt-2 space-y-1.5">
              {attachments.map((att, idx) => (
                <div
                  key={`${att.url}-${idx}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {att.thumbUrl && (
                      <img
                        src={att.thumbUrl}
                        alt=""
                        className="w-6 h-6 rounded-sm object-cover shrink-0"
                      />
                    )}
                    <span className="font-semibold truncate">{att.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    aria-label={`Remover anexo ${att.name}`}
                    className="p-1 text-red-600 hover:bg-red-100 rounded-sm cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </form>

      {/* Rodapé Fixo de Ações (sem sobreposição e sem barra branca sobrando) */}
      <div className="px-3.5 py-2.5 bg-[#F4F6F9] border-t border-slate-200 flex items-center justify-end gap-2 shrink-0 safe-bottom">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="submit"
          form={formId}
          disabled={saving || uploading}
          className={`px-5 py-2 rounded-xl text-xs font-extrabold text-white shadow-xs transition cursor-pointer disabled:opacity-50 ${
            isAdminMode && (targetTab === 'group' || targetTab === 'store')
              ? 'bg-[#B91C1C] hover:bg-red-800'
              : 'bg-[#003399] hover:bg-[#0044CC]'
          }`}
        >
          {saving ? 'Salvando...' : isEditing ? 'Salvar Alterações' : 'Confirmar em 1 Toque'}
        </button>
      </div>
    </dialog>
  );
};
