import React from 'react';
import {
  Check,
  Paperclip,
  Clock,
  AlertCircle,
  Eye,
  RotateCcw,
  Pin,
  Repeat,
  Lock,
  ChevronUp,
  ChevronDown,
  GripVertical,
  PhoneCall,
} from 'lucide-react';
import { DisplayTask } from '../types';
import { DynamicTaskIcon } from '../utils/lucideIconMap';
import { formatRecurrenceBadge, isRecurringTask } from '../utils/recurrence';
import { useAdminMode } from '../contexts/AdminModeContext';

interface TaskRowProps {
  task: DisplayTask;
  canComplete?: boolean;
  onToggleDone: (task: DisplayTask) => void;
  onSelectTask: (task: DisplayTask) => void;
  canReorder?: boolean;
  isFirst?: boolean;
  isLast?: boolean;
  isDragging?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDragStartTask?: () => void;
  onDragOverTask?: (e: React.DragEvent) => void;
  onDropTask?: () => void;
  onDragEndTask?: () => void;
}

export const TaskRow: React.FC<TaskRowProps> = ({
  task,
  canComplete = true,
  onToggleDone,
  onSelectTask,
  canReorder = false,
  isFirst = false,
  isLast = false,
  isDragging = false,
  onMoveUp,
  onMoveDown,
  onDragStartTask,
  onDragOverTask,
  onDropTask,
  onDragEndTask,
}) => {
  const { isAdminMode } = useAdminMode();

  const now = new Date();
  const isPerennial = Boolean(task.isPerennial);
  const isRecurring = !isPerennial && isRecurringTask(task.recurrence);
  const recurrenceLabel = isRecurring ? formatRecurrenceBadge(task.recurrence) : '';
  const isDone = !isPerennial && task.status === 'done';
  const isOverdue = !isDone && !isPerennial && task.effectiveDueDate.getTime() < now.getTime();
  const isRescheduled = !isPerennial && task.status === 'rescheduled';
  const needsForceRead = task.forceRead && !task.readAt;
  const hasAttachments = task.attachments && task.attachments.length > 0;

  const timeFormatted = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(task.effectiveDueDate);

  const isGlobalAdminRow =
    isAdminMode && (task.source === 'ci' || task.source === 'group' || task.source === 'store');

  // Cores Semânticas Auxiliares (PRD 2.1):
  // Verde (#16A34A) concluído | Laranja (#EA580C) reagendado/atrasado | Cinza (#64748B) pendente
  const statusColor = isDone
    ? 'text-[#16A34A]'
    : isOverdue || isRescheduled
    ? 'text-[#EA580C]'
    : 'text-[#64748B]';

  return (
    <div
      draggable={canReorder}
      onDragStart={canReorder ? onDragStartTask : undefined}
      onDragOver={canReorder ? onDragOverTask : undefined}
      onDrop={canReorder ? onDropTask : undefined}
      onDragEnd={canReorder ? onDragEndTask : undefined}
      onClick={() => onSelectTask(task)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectTask(task);
        }
      }}
      className={`group flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 h-[52px] py-1 bg-white border rounded-xl transition cursor-pointer select-none ${
        isDragging ? 'opacity-50 ring-2 ring-[#B91C1C]' : ''
      } ${
        isGlobalAdminRow
          ? 'border-red-300 hover:border-[#B91C1C] bg-white/95'
          : needsForceRead
          ? 'border-[#FFCC00] ring-1 ring-[#FFCC00]/60'
          : isDone
          ? 'border-slate-200/80 opacity-80'
          : 'border-slate-200 hover:border-[#0044CC]/50 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
      }`}
    >
      {canReorder && (
        <span
          title="Arraste para reordenar ou use as setas à direita"
          className="hidden sm:flex items-center justify-center text-red-400 cursor-grab active:cursor-grabbing shrink-0 -ml-1"
        >
          <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      )}
      {/* 1. [Checkbox compacto, Cadeado p/ delegada a outro ou Pin fixo para tarefas Perenes] */}
      {isPerennial ? (
        <span
          title="Informação perene (fixa por tempo indeterminado)"
          className="w-4 h-4 flex items-center justify-center shrink-0 text-[#003399]"
        >
          <Pin className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      ) : !canComplete ? (
        isDone ? (
          <span
            onClick={(e) => e.stopPropagation()}
            title={
              task.sharedCompletedBy
                ? `Concluída por ${task.sharedCompletedBy}`
                : 'Tarefa concluída (ação restrita ao responsável, criador ou Gerente)'
            }
            aria-label="Tarefa concluída"
            className="w-4 h-4 rounded-sm bg-[#16A34A] border-2 border-[#16A34A] text-white flex items-center justify-center shrink-0 cursor-not-allowed opacity-90"
          >
            <Check className="w-2.5 h-2.5 stroke-[3.5]" aria-hidden="true" />
          </span>
        ) : (
          <span
            onClick={(e) => e.stopPropagation()}
            title="Apenas o(s) colaborador(es) mencionado(s), quem criou ou o Gerente pode concluir"
            aria-label="Conclusão restrita ao responsável, criador ou Gerente"
            className="w-4 h-4 rounded-sm border border-slate-200 bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 cursor-not-allowed"
          >
            <Lock className="w-2.5 h-2.5" aria-hidden="true" />
          </span>
        )
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (needsForceRead && !isDone) {
              // Se exigir "Li e estou ciente" antes, abre a gaveta para confirmar leitura
              onSelectTask(task);
              return;
            }
            onToggleDone(task);
          }}
          aria-label={isDone ? `Reabrir tarefa ${task.title}` : `Concluir tarefa ${task.title}`}
          className={`w-4 h-4 rounded-sm border-2 flex items-center justify-center shrink-0 transition cursor-pointer ${
            isDone
              ? 'bg-[#16A34A] border-[#16A34A] text-white'
              : isGlobalAdminRow
              ? 'border-red-400 hover:border-[#B91C1C] bg-red-50/50'
              : 'border-slate-300 hover:border-[#003399] bg-white'
          }`}
        >
          {isDone && <Check className="w-2.5 h-2.5 stroke-[3.5]" aria-hidden="true" />}
        </button>
      )}

      {/* 2. [Ícone da Atividade / Anexo] */}
      <div
        className={`relative w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
          isDone
            ? 'bg-green-50 text-[#16A34A]'
            : task.priority === 'alta'
            ? 'bg-[#FFCC00]/25 text-[#003399]'
            : isGlobalAdminRow
            ? 'bg-red-50 text-[#B91C1C]'
            : 'bg-slate-100 text-[#003399]'
        }`}
      >
        <DynamicTaskIcon name={task.icon} className="w-4 h-4" aria-hidden="true" />
        {hasAttachments && (
          <span
            title={`${task.attachments.length} anexo(s)`}
            className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#003399] text-white flex items-center justify-center shadow-xs"
          >
            <Paperclip className="w-2.5 h-2.5" aria-hidden="true" />
          </span>
        )}
      </div>

      {/* 3. [Título com quebra proporcional em até 2 linhas + @apelido em vermelho se houver] */}
      <div className="flex-1 min-w-0">
        <p
          className={`text-[13px] sm:text-sm font-semibold leading-[1.2] line-clamp-2 break-words ${
            isDone ? 'line-through text-slate-400' : 'text-slate-900'
          }`}
        >
          <span>{task.title}</span>
          {task.assignees && task.assignees.length > 0 && (
            <span
              className={`ml-1.5 font-extrabold ${
                isDone ? 'text-red-400' : 'text-[#DC2626]'
              }`}
            >
              {task.assignees.map((a) => `@${a.nickname}`).join(' ')}
            </span>
          )}
        </p>
      </div>

      {/* 4. [Horário / Prazo] — oculto no mobile e oculto para tarefas Perenes */}
      {!isPerennial && (
        <div className={`hidden sm:flex items-center gap-1 text-xs font-semibold shrink-0 ${statusColor}`}>
          {isRescheduled ? (
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{timeFormatted}</span>
        </div>
      )}

      {/* 5. [Indicador de Status / Perene / Atrasada / Ciência / Alarme] */}
      <div className="flex items-center gap-1 shrink-0">
        {task.source === 'individual' &&
          task.notifyEnabled &&
          (task.alertMode === 'alarm' || task.alertMode === 'call') &&
          !isDone && (
            <span
              title="Alarme / Chamada ativo"
              className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#FFCC00] text-[#003399] shadow-2xs"
            >
              <PhoneCall className="w-3 h-3" aria-hidden="true" />
            </span>
          )}
        {isPerennial && (
          <span
            title="Informação perene (fixa por tempo indeterminado)"
            className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-blue-100 text-[#003399] text-[10px] font-extrabold uppercase tracking-tight"
          >
            Fixa
          </span>
        )}

        {isRecurring && (
          <span
            title={`Tarefa recorrente (${recurrenceLabel})`}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-indigo-100 text-[#003399] text-[10px] font-extrabold tracking-tight"
          >
            <Repeat className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{recurrenceLabel}</span>
          </span>
        )}

        {isOverdue && (
          <span
            title="Tarefa atrasada"
            aria-label="Atrasada"
            className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-[#DC2626] text-white text-[10px] font-extrabold uppercase tracking-tight"
          >
            AT
          </span>
        )}

        {task.forceRead && (
          <span
            title={
              needsForceRead
                ? 'Confirmação de leitura obrigatória pendente'
                : 'Tarefa com pedido de confirmação de leitura'
            }
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#FFCC00] text-[#003399] text-[10px] font-extrabold uppercase"
          >
            <Eye className="w-3 h-3" aria-hidden="true" />
            <span className="hidden sm:inline">Ciente</span>
          </span>
        )}

        {!isDone && task.priority === 'alta' && !needsForceRead && !isOverdue && (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm bg-[#FFCC00] text-[#003399] text-[10px] font-extrabold uppercase">
            Alta
          </span>
        )}

        {isDone ? (
          <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" title="Concluída" />
        ) : isOverdue || isRescheduled ? (
          <AlertCircle
            className="hidden sm:block w-4 h-4 text-[#EA580C]"
            aria-label={isOverdue ? 'Atrasada' : 'Reagendada'}
          />
        ) : (
          <span className="hidden sm:block w-2 h-2 rounded-full bg-[#64748B]/50" title="Pendente" />
        )}

        {/* Controles compactos de reordenação no Modo Admin (1 toque no mobile e desktop) */}
        {canReorder && (
          <div
            className="flex flex-col items-center justify-center gap-0.5 ml-0.5 pl-1 border-l border-red-200/80 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={isFirst}
              onClick={(e) => {
                e.stopPropagation();
                onMoveUp?.();
              }}
              aria-label={`Subir posição de ${task.title}`}
              title="Mover para cima"
              className="p-0.5 rounded-sm bg-red-50 hover:bg-red-100 text-[#B91C1C] disabled:opacity-25 disabled:cursor-default cursor-pointer transition"
            >
              <ChevronUp className="w-3.5 h-3.5 stroke-[2.75]" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={isLast}
              onClick={(e) => {
                e.stopPropagation();
                onMoveDown?.();
              }}
              aria-label={`Descer posição de ${task.title}`}
              title="Mover para baixo"
              className="p-0.5 rounded-sm bg-red-50 hover:bg-red-100 text-[#B91C1C] disabled:opacity-25 disabled:cursor-default cursor-pointer transition"
            >
              <ChevronDown className="w-3.5 h-3.5 stroke-[2.75]" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
