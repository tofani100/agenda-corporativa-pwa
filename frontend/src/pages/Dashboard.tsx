import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  Timestamp,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Users,
  User,
  Sparkles,
  Plus,
  Eye,
  X,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react';
import { db } from '../services/firebase';
import {
  AiParsedTask,
  AiSmartFilter,
  AttachmentMeta,
  DisplayTask,
  GroupTask,
  IndividualTask,
  TaskOverride,
  TaskTab,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useAdminMode } from '../contexts/AdminModeContext';
import { TaskRow } from '../components/TaskRow';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import {
  TaskFormDraft,
  TaskFormModal,
  displayTaskToDraft,
} from '../components/TaskFormModal';
import { AttachmentViewer } from '../components/AttachmentViewer';
import { AiAssistantModal } from '../components/AiAssistantModal';

interface DashboardProps {
  selectedDate: Date;
  onGoToToday: () => void;
  aiModalRequest: { open: boolean; mode: 'create' | 'filter' };
  onCloseAiModalRequest: () => void;
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const Dashboard: React.FC<DashboardProps> = ({
  selectedDate,
  onGoToToday,
  aiModalRequest,
  onCloseAiModalRequest,
}) => {
  const { profile } = useAuth();
  const { isAdminMode, canCreateGroupTask, canEditGroupGlobal } = useAdminMode();

  const [activeTab, setActiveTab] = useState<TaskTab>('group');
  const [groupTasks, setGroupTasks] = useState<GroupTask[]>([]);
  const [overridesMap, setOverridesMap] = useState<Record<string, TaskOverride>>({});
  const [individualTasks, setIndividualTasks] = useState<IndividualTask[]>([]);

  const [selectedTaskId, setSelectedTaskId] = useState<{
    id: string;
    source: TaskTab;
  } | null>(null);
  const [activeAttachment, setActiveAttachment] = useState<AttachmentMeta | null>(null);

  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [formDraft, setFormDraft] = useState<TaskFormDraft | null>(null);

  const [activeSmartFilter, setActiveSmartFilter] = useState<AiSmartFilter | null>(null);
  const [seedingDemo, setSeedingDemo] = useState<boolean>(false);
  const [aiDirectOpenState, setAiDirectOpen] = useState<boolean>(false);

  // 1. Escuta em tempo real das tarefas do Grupo (usando índice composto groupId ASC + dueDate ASC)
  useEffect(() => {
    if (!profile?.groupId) return;
    const q = query(
      collection(db, 'group_tasks'),
      where('groupId', '==', profile.groupId),
      orderBy('dueDate', 'asc')
    );

    const unsub = onSnapshot(q, (snap) => {
      const items: GroupTask[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          groupId: d.groupId,
          title: d.title || '',
          description: d.description || '',
          icon: d.icon || 'ClipboardCheck',
          dueDate: d.dueDate?.toDate ? d.dueDate.toDate() : new Date(),
          priority: d.priority || 'media',
          forceRead: Boolean(d.forceRead),
          reminders: Array.isArray(d.reminders)
            ? d.reminders.map((r: any) => (r?.toDate ? r.toDate() : new Date(r)))
            : [],
          attachments: Array.isArray(d.attachments) ? d.attachments : [],
          createdBy: d.createdBy || '',
          createdByName: d.createdByName || '',
          createdAt: d.createdAt?.toDate ? d.createdAt.toDate() : new Date(),
        });
      });
      setGroupTasks(items);
    });

    return () => unsub();
  }, [profile?.groupId]);

  // 2. Escuta dos overrides individuais (/users/{uid}/task_overrides)
  useEffect(() => {
    if (!profile?.uid) return;
    const unsub = onSnapshot(
      collection(db, 'users', profile.uid, 'task_overrides'),
      (snap) => {
        const map: Record<string, TaskOverride> = {};
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          map[docSnap.id] = {
            taskId: docSnap.id,
            status: d.status || 'pending',
            customDueDate: d.customDueDate?.toDate ? d.customDueDate.toDate() : null,
            readAt: d.readAt?.toDate ? d.readAt.toDate() : null,
            completedAt: d.completedAt?.toDate ? d.completedAt.toDate() : null,
          };
        });
        setOverridesMap(map);
      }
    );
    return () => unsub();
  }, [profile?.uid]);

  // 3. Escuta da agenda individual privada (/users/{uid}/individual_tasks)
  useEffect(() => {
    if (!profile?.uid) return;
    const q = query(
      collection(db, 'users', profile.uid, 'individual_tasks'),
      orderBy('dueDate', 'asc')
    );
    const unsub = onSnapshot(q, (snap) => {
      const items: IndividualTask[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          title: d.title || '',
          description: d.description || '',
          icon: d.icon || 'ClipboardCheck',
          dueDate: d.dueDate?.toDate ? d.dueDate.toDate() : new Date(),
          customDueDate: d.customDueDate?.toDate ? d.customDueDate.toDate() : null,
          priority: d.priority || 'media',
          status: d.status || 'pending',
          attachments: Array.isArray(d.attachments) ? d.attachments : [],
          completedAt: d.completedAt?.toDate ? d.completedAt.toDate() : null,
          createdAt: d.createdAt?.toDate ? d.createdAt.toDate() : new Date(),
        });
      });
      setIndividualTasks(items);
    });
    return () => unsub();
  }, [profile?.uid]);

  // Mescla GroupTasks + TaskOverrides individuais
  const mergedGroupTasks: DisplayTask[] = useMemo(() => {
    return groupTasks.map((gt) => {
      const ov = overridesMap[gt.id];
      const effectiveDue = !isAdminMode && ov?.customDueDate ? ov.customDueDate : gt.dueDate;
      return {
        id: gt.id,
        source: 'group',
        groupId: gt.groupId,
        title: gt.title,
        description: gt.description,
        icon: gt.icon,
        baseDueDate: gt.dueDate,
        effectiveDueDate: effectiveDue,
        priority: gt.priority,
        status: ov?.status || 'pending',
        forceRead: gt.forceRead,
        readAt: ov?.readAt || null,
        completedAt: ov?.completedAt || null,
        reminders: gt.reminders,
        attachments: gt.attachments,
        createdBy: gt.createdBy,
        createdByName: gt.createdByName,
        isOverridden: Boolean(ov?.customDueDate),
      };
    });
  }, [groupTasks, overridesMap, isAdminMode]);

  const mergedIndividualTasks: DisplayTask[] = useMemo(() => {
    return individualTasks.map((it) => ({
      id: it.id,
      source: 'individual',
      title: it.title,
      description: it.description,
      icon: it.icon,
      baseDueDate: it.dueDate,
      effectiveDueDate: it.customDueDate || it.dueDate,
      priority: it.priority,
      status: it.status,
      forceRead: false,
      readAt: null,
      completedAt: it.completedAt || null,
      reminders: [],
      attachments: it.attachments,
      isOverridden: Boolean(it.customDueDate),
    }));
  }, [individualTasks]);

  // Tarefas com forceRead === true ainda não confirmadas pelo colaborador (Banner Amarelo Fixo PRD 7)
  const pendingForceReadTasks = useMemo(
    () => mergedGroupTasks.filter((t) => t.forceRead && !t.readAt),
    [mergedGroupTasks]
  );

  // Filtragem por data selecionada ou por Filtro Inteligente de IA
  const visibleTasks = useMemo(() => {
    const basePool =
      activeSmartFilter && activeSmartFilter.targetTab === 'all'
        ? [...mergedGroupTasks, ...mergedIndividualTasks]
        : activeTab === 'group'
        ? mergedGroupTasks
        : mergedIndividualTasks;

    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const filtered = basePool.filter((t) => {
      if (activeSmartFilter) {
        if (activeSmartFilter.priority !== 'all' && t.priority !== activeSmartFilter.priority) {
          return false;
        }
        if (activeSmartFilter.status !== 'all' && t.status !== activeSmartFilter.status) {
          return false;
        }
        if (activeSmartFilter.forceReadOnly && (!t.forceRead || t.readAt)) {
          return false;
        }
        if (
          activeSmartFilter.dateScope === 'today' &&
          !isSameCalendarDay(t.effectiveDueDate, now)
        ) {
          return false;
        }
        if (
          activeSmartFilter.dateScope === 'tomorrow' &&
          !isSameCalendarDay(t.effectiveDueDate, tomorrow)
        ) {
          return false;
        }
        if (
          activeSmartFilter.dateScope === 'overdue' &&
          (t.status === 'done' || t.effectiveDueDate.getTime() >= now.getTime())
        ) {
          return false;
        }
        if (activeSmartFilter.searchKeywords.length > 0) {
          const hay = `${t.title} ${t.description}`
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
          const matchAny = activeSmartFilter.searchKeywords.some((kw) => hay.includes(kw));
          if (!matchAny) return false;
        }
        return true;
      }

      return isSameCalendarDay(t.effectiveDueDate, selectedDate);
    });

    const priorityRank = { alta: 0, media: 1, baixa: 2 };
    return filtered.sort((a, b) => {
      if (a.status === 'done' && b.status !== 'done') return 1;
      if (a.status !== 'done' && b.status === 'done') return -1;
      if (activeSmartFilter && priorityRank[a.priority] !== priorityRank[b.priority]) {
        return priorityRank[a.priority] - priorityRank[b.priority];
      }
      return a.effectiveDueDate.getTime() - b.effectiveDueDate.getTime();
    });
  }, [
    mergedGroupTasks,
    mergedIndividualTasks,
    activeTab,
    selectedDate,
    activeSmartFilter,
  ]);

  const groupDayPendingCount = useMemo(
    () =>
      mergedGroupTasks.filter(
        (t) => isSameCalendarDay(t.effectiveDueDate, selectedDate) && t.status !== 'done'
      ).length,
    [mergedGroupTasks, selectedDate]
  );

  const individualDayPendingCount = useMemo(
    () =>
      mergedIndividualTasks.filter(
        (t) => isSameCalendarDay(t.effectiveDueDate, selectedDate) && t.status !== 'done'
      ).length,
    [mergedIndividualTasks, selectedDate]
  );

  const activeSelectedTask: DisplayTask | null = useMemo(() => {
    if (!selectedTaskId) return null;
    const pool = selectedTaskId.source === 'group' ? mergedGroupTasks : mergedIndividualTasks;
    return pool.find((t) => t.id === selectedTaskId.id) || null;
  }, [selectedTaskId, mergedGroupTasks, mergedIndividualTasks]);

  // Grava confirmação "Li e estou ciente" em task_overrides para auditoria do gestor
  const handleConfirmRead = async (task: DisplayTask) => {
    if (!profile || task.source !== 'group') return;
    const ref = doc(db, 'users', profile.uid, 'task_overrides', task.id);
    const existing = overridesMap[task.id];
    await setDoc(
      ref,
      {
        taskId: task.id,
        groupTaskId: task.id,
        groupId: profile.groupId,
        uid: profile.uid,
        userEmail: profile.email,
        userName: profile.name,
        status: existing?.status || 'pending',
        readAt: serverTimestamp(),
        ...(existing ? {} : { createdAt: serverTimestamp() }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  };

  // Conclusão: Fora do Modo Admin, tarefas de Grupo gravam ESTRITAMENTE em task_overrides
  const handleToggleDone = async (task: DisplayTask) => {
    if (!profile) return;
    const nextDone = task.status !== 'done';

    if (task.source === 'group') {
      const ref = doc(db, 'users', profile.uid, 'task_overrides', task.id);
      const existing = overridesMap[task.id];
      await setDoc(
        ref,
        {
          taskId: task.id,
          groupTaskId: task.id,
          groupId: profile.groupId,
          uid: profile.uid,
          userEmail: profile.email,
          userName: profile.name,
          status: nextDone ? 'done' : 'pending',
          completedAt: nextDone ? serverTimestamp() : null,
          ...(existing ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      return;
    }

    const ref = doc(db, 'users', profile.uid, 'individual_tasks', task.id);
    await updateDoc(ref, {
      status: nextDone ? 'done' : 'pending',
      completedAt: nextDone ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  };

  // Reagendamento: Fora do Modo Admin em tarefas do Grupo, grava APENAS em task_overrides
  const handleReschedule = async (task: DisplayTask, newDate: Date) => {
    if (!profile) return;

    if (task.source === 'group') {
      if (canEditGroupGlobal) {
        await updateDoc(doc(db, 'group_tasks', task.id), {
          dueDate: Timestamp.fromDate(newDate),
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const ref = doc(db, 'users', profile.uid, 'task_overrides', task.id);
      const existing = overridesMap[task.id];
      await setDoc(
        ref,
        {
          taskId: task.id,
          groupTaskId: task.id,
          groupId: profile.groupId,
          uid: profile.uid,
          userEmail: profile.email,
          userName: profile.name,
          status: 'rescheduled',
          customDueDate: Timestamp.fromDate(newDate),
          ...(existing ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      return;
    }

    await updateDoc(doc(db, 'users', profile.uid, 'individual_tasks', task.id), {
      status: 'rescheduled',
      customDueDate: Timestamp.fromDate(newDate),
      dueDate: Timestamp.fromDate(newDate),
      updatedAt: serverTimestamp(),
    });
  };

  const handleSaveTaskDraft = async (draft: TaskFormDraft) => {
    if (!profile) return;
    const dueDateObj = new Date(draft.dueDateIso);
    const dueTs = Timestamp.fromDate(dueDateObj);

    const reminderTimestamps = (draft.reminderOffsetsMin || []).map((offsetMin) =>
      Timestamp.fromDate(new Date(dueDateObj.getTime() + offsetMin * 60 * 1000))
    );

    if (draft.targetTab === 'group') {
      if (draft.id) {
        await updateDoc(doc(db, 'group_tasks', draft.id), {
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'group_tasks'), {
          groupId: profile.groupId,
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          createdBy: profile.uid,
          createdByName: profile.name,
          createdByEmail: profile.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveTab('group');
      }
      return;
    }

    if (draft.id) {
      await updateDoc(doc(db, 'users', profile.uid, 'individual_tasks', draft.id), {
        title: draft.title,
        description: draft.description,
        icon: draft.icon,
        dueDate: dueTs,
        priority: draft.priority,
        attachments: draft.attachments,
        updatedAt: serverTimestamp(),
      });
    } else {
      await addDoc(collection(db, 'users', profile.uid, 'individual_tasks'), {
        uid: profile.uid,
        createdBy: profile.uid,
        title: draft.title,
        description: draft.description,
        icon: draft.icon,
        dueDate: dueTs,
        priority: draft.priority,
        status: 'pending',
        attachments: draft.attachments,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveTab('individual');
    }
  };

  const handleDeleteTask = async (task: DisplayTask) => {
    if (!profile) return;
    if (task.source === 'group') {
      if (!canEditGroupGlobal) return;
      await deleteDoc(doc(db, 'group_tasks', task.id));
    } else {
      await deleteDoc(doc(db, 'users', profile.uid, 'individual_tasks', task.id));
    }
    setSelectedTaskId(null);
  };

  const openBlankTaskModal = () => {
    const base = new Date(selectedDate);
    const now = new Date();
    base.setHours(Math.min(22, now.getHours() + 1), 0, 0, 0);

    setFormDraft({
      targetTab: activeTab === 'group' && canCreateGroupTask ? 'group' : 'individual',
      title: '',
      description: '',
      icon: 'ClipboardCheck',
      dueDateIso: base.toISOString(),
      priority: 'media',
      forceRead: false,
      reminderOffsetsMin: [],
      attachments: [],
    });
    setFormOpen(true);
  };

  const handleAiParsedTask = (parsed: AiParsedTask) => {
    setFormDraft({
      targetTab: parsed.targetTab === 'group' && canCreateGroupTask ? 'group' : 'individual',
      title: parsed.title,
      description: parsed.description,
      icon: parsed.suggestedIcon || 'ClipboardCheck',
      dueDateIso: parsed.dueDate,
      priority: parsed.priority,
      forceRead: Boolean(parsed.forceRead),
      reminderOffsetsMin: parsed.priority === 'alta' ? [-60, 0] : [],
      attachments: [],
    });
    setFormOpen(true);
  };

  const handleSeedInitialStoreRoutine = async () => {
    if (!profile || !canCreateGroupTask) return;
    setSeedingDemo(true);
    try {
      const base = new Date(selectedDate);
      const makeTime = (h: number, m: number) => {
        const d = new Date(base);
        d.setHours(h, m, 0, 0);
        return Timestamp.fromDate(d);
      };

      const samples = [
        {
          title: 'Comunicado Geral: Nova Campanha Setor Lar & Cama Mesa Banho',
          description:
            'Conferir todos os cartazes promocionais amarelos nas ilhas centrais antes da abertura e validar etiquetas eletrônicas.',
          icon: 'Megaphone',
          dueDate: makeTime(8, 30),
          priority: 'alta',
          forceRead: true,
        },
        {
          title: 'Auditoria de Precificação e Reposição de Grade (Moda Feminina)',
          description:
            'Garantir cabides alinhados do PP ao GG e reposição das peças de giro rápido do estoque.',
          icon: 'Tag',
          dueDate: makeTime(10, 0),
          priority: 'alta',
          forceRead: false,
        },
        {
          title: 'Check-in Tablets Crediário Digital & Biometria',
          description:
            'Verificar bateria acima de 80% nos tablets de abordagem e conexão Wi-Fi corporativa.',
          icon: 'CreditCard',
          dueDate: makeTime(14, 0),
          priority: 'media',
          forceRead: false,
        },
      ];

      for (const s of samples) {
        await addDoc(collection(db, 'group_tasks'), {
          groupId: profile.groupId,
          ...s,
          reminders: [],
          attachments: [],
          createdBy: profile.uid,
          createdByName: profile.name,
          createdByEmail: profile.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } finally {
      setSeedingDemo(false);
    }
  };

  return (
    <div
      className={`flex-1 transition-colors duration-200 ${
        isAdminMode ? 'bg-[#FEF2F2]' : 'bg-[#F4F6F9]'
      }`}
    >
      {/* Banner Amarelo Fixo p/ Tarefas com Confirmação de Leitura Obrigatória (forceRead: true) */}
      {pendingForceReadTasks.length > 0 && (
        <div className="bg-[#FFCC00] border-b border-amber-400 text-[#003399] px-3 py-2 shadow-xs">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="text-xs font-extrabold truncate">
                Leitura Obrigatória Pendente ({pendingForceReadTasks.length}): “
                {pendingForceReadTasks[0].title}”
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                setSelectedTaskId({
                  id: pendingForceReadTasks[0].id,
                  source: 'group',
                })
              }
              className="px-2.5 py-1 rounded-lg bg-[#003399] text-white text-[11px] font-extrabold shrink-0 cursor-pointer"
            >
              Ler e Dar Ciência
            </button>
          </div>
        </div>
      )}

      <main className="max-w-5xl mx-auto px-3 pt-3 pb-20 space-y-2.5">
        {/* Estrutura de 2 Abas (GRUPO vs INDIVIDUAL) */}
        <div className="grid grid-cols-2 gap-2 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
          <button
            type="button"
            onClick={() => {
              setActiveTab('group');
              if (activeSmartFilter?.targetTab === 'individual') setActiveSmartFilter(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              activeTab === 'group'
                ? isAdminMode
                  ? 'bg-[#B91C1C] text-white shadow-xs'
                  : 'bg-[#003399] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-4 h-4" aria-hidden="true" />
            <span>GRUPO</span>
            {groupDayPendingCount > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  activeTab === 'group'
                    ? 'bg-[#FFCC00] text-[#003399]'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {groupDayPendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('individual');
              if (activeSmartFilter?.targetTab === 'group') setActiveSmartFilter(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              activeTab === 'individual'
                ? 'bg-[#003399] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <User className="w-4 h-4" aria-hidden="true" />
            <span>INDIVIDUAL</span>
            {individualDayPendingCount > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  activeTab === 'individual'
                    ? 'bg-[#FFCC00] text-[#003399]'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {individualDayPendingCount}
              </span>
            )}
          </button>
        </div>

        {/* Barra de Filtro Inteligente IA ativo */}
        {activeSmartFilter && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-blue-950 text-white text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#FFCC00] shrink-0" aria-hidden="true" />
              <span className="font-semibold truncate">{activeSmartFilter.explanation}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSmartFilter(null)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              <span>Limpar</span>
            </button>
          </div>
        )}

        {/* Lista Compacta de Alta Densidade (~52px por linha) */}
        {visibleTasks.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#003399] flex items-center justify-center mx-auto">
              {activeSmartFilter ? (
                <CheckCircle2 className="w-6 h-6 text-[#16A34A]" aria-hidden="true" />
              ) : (
                <ClipboardList className="w-6 h-6" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800">
                {activeSmartFilter
                  ? 'Nenhuma tarefa encontrada para este filtro inteligente'
                  : activeTab === 'group'
                  ? 'Nenhuma atividade do Grupo programada para esta data'
                  : 'Sua agenda individual está livre nesta data'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Toque no botão amarelo de IA para criar por voz ou texto em segundos.
              </p>
            </div>

            {activeTab === 'group' &&
              groupTasks.length === 0 &&
              canCreateGroupTask &&
              !activeSmartFilter && (
                <button
                  type="button"
                  disabled={seedingDemo}
                  onClick={handleSeedInitialStoreRoutine}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#003399] text-xs font-extrabold transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {seedingDemo
                      ? 'Gerando rotina inicial...'
                      : 'Carregar Rotina Exemplo da Loja'}
                  </span>
                </button>
              )}
          </div>
        ) : (
          <div className="space-y-1.5">
            {visibleTasks.map((task) => (
              <TaskRow
                key={`${task.source}-${task.id}`}
                task={task}
                onToggleDone={handleToggleDone}
                onSelectTask={(t) => setSelectedTaskId({ id: t.id, source: t.source })}
              />
            ))}
          </div>
        )}
      </main>

      {/* Botões Flutuantes (FAB Amarelo Destaque #FFCC00 — IA + Nova Tarefa) */}
      <div
        style={{ bottom: 'max(1.25rem, calc(env(safe-area-inset-bottom, 0px) + 1rem))' }}
        className="fixed right-4 z-20 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={openBlankTaskModal}
          aria-label="Criar nova tarefa manualmente"
          title="Nova Tarefa Manual"
          className={`w-11 h-11 rounded-full text-white shadow-lg flex items-center justify-center transition cursor-pointer ${
            isAdminMode ? 'bg-[#B91C1C] hover:bg-red-800' : 'bg-[#003399] hover:bg-[#0044CC]'
          }`}
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            setFormOpen(false);
            setSelectedTaskId(null);
            // Abre o Assistente de IA no modo Criação por Voz/Texto
            setAiDirectOpen(true);
          }}
          aria-label="Abrir Assistente de Inteligência Artificial para criar ou filtrar tarefas"
          className="h-12 px-4 rounded-full bg-[#FFCC00] hover:brightness-95 text-[#003399] font-extrabold text-xs sm:text-sm shadow-xl flex items-center gap-2 border border-amber-300 transition cursor-pointer"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>IA / Voz</span>
        </button>
      </div>

      {/* Modal Assistente IA (acionado pelo FAB ou pelo botão Busca/IA do Header) */}
      <AiModalController
        externalRequest={aiModalRequest}
        onCloseExternal={onCloseAiModalRequest}
        directOpen={aiDirectOpenState}
        onCloseDirect={() => setAiDirectOpen(false)}
        onParsedTaskReady={handleAiParsedTask}
        onApplySmartFilter={(filter) => {
          if (filter.targetTab === 'group') setActiveTab('group');
          if (filter.targetTab === 'individual') setActiveTab('individual');
          setActiveSmartFilter(filter);
        }}
        onOpenManualCreate={openBlankTaskModal}
      />

      {/* Gaveta de Detalhamento sob demanda */}
      <TaskDetailDrawer
        task={activeSelectedTask}
        onClose={() => setSelectedTaskId(null)}
        onConfirmRead={handleConfirmRead}
        onToggleDone={handleToggleDone}
        onReschedule={handleReschedule}
        onGoToToday={onGoToToday}
        onEditGlobalTask={
          activeSelectedTask &&
          (activeSelectedTask.source === 'individual' || canEditGroupGlobal)
            ? (t) => {
                setSelectedTaskId(null);
                setFormDraft(displayTaskToDraft(t));
                setFormOpen(true);
              }
            : undefined
        }
        onDeleteTask={
          activeSelectedTask &&
          (activeSelectedTask.source === 'individual' || canEditGroupGlobal)
            ? handleDeleteTask
            : undefined
        }
        onOpenAttachment={(att) => setActiveAttachment(att)}
      />

      {/* Modal de Confirmação / Edição de Tarefa */}
      <TaskFormModal
        open={formOpen}
        initialDraft={formDraft}
        onClose={() => setFormOpen(false)}
        onSave={handleSaveTaskDraft}
      />

      {/* Visualizador Instantâneo de Anexos (Lightbox WebP + PDF.js + Vídeo + XLSX) */}
      <AttachmentViewer
        attachment={activeAttachment}
        onClose={() => setActiveAttachment(null)}
      />
    </div>
  );
};

interface AiModalControllerProps {
  externalRequest: { open: boolean; mode: 'create' | 'filter' };
  onCloseExternal: () => void;
  directOpen: boolean;
  onCloseDirect: () => void;
  onParsedTaskReady: (parsed: AiParsedTask) => void;
  onApplySmartFilter: (filter: AiSmartFilter, rawQuery: string) => void;
  onOpenManualCreate: () => void;
}

const AiModalController: React.FC<AiModalControllerProps> = ({
  externalRequest,
  onCloseExternal,
  directOpen,
  onCloseDirect,
  onParsedTaskReady,
  onApplySmartFilter,
  onOpenManualCreate,
}) => {
  const isOpen = externalRequest.open || directOpen;
  const mode = externalRequest.open ? externalRequest.mode : 'create';

  return (
    <AiAssistantModal
      open={isOpen}
      initialMode={mode}
      onClose={() => {
        if (externalRequest.open) onCloseExternal();
        if (directOpen) onCloseDirect();
      }}
      onParsedTaskReady={onParsedTaskReady}
      onApplySmartFilter={onApplySmartFilter}
      onOpenManualCreate={onOpenManualCreate}
    />
  );
};
