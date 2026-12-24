import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  writeBatch,
} from 'firebase/firestore';
import {
  Megaphone,
  Users,
  Store,
  User,
  Sparkles,
  Plus,
  Eye,
  X,
  CheckCircle2,
  ClipboardList,
  Bell,
  ArrowLeftRight,
} from 'lucide-react';
import { db } from '../services/firebase';
import {
  dispatchWebPushToScope,
  getWebPushStatus,
  notifyScheduleChanged,
  updateAppBadge,
  WebPushStatus,
} from '../services/webPush';
import {
  AiParsedTask,
  AiSmartFilter,
  AttachmentMeta,
  CiTask,
  DisplayTask,
  GroupTask,
  IndividualTask,
  StoreTask,
  StoreUnit,
  TaskAssignee,
  TaskOverride,
  TaskRecurrence,
  TaskTab,
  VisitProfileType,
} from '../types';
import {
  doesRecurrenceMatchDate,
  isRecurringTask,
  parseRecurrenceFromFirestore,
  projectTimeToDate,
  toCycleKey,
} from '../utils/recurrence';
import { useAuth } from '../contexts/AuthContext';
import {
  ActiveAlarmCall,
  IncomingCallAlarmOverlay,
} from '../components/IncomingCallAlarmOverlay';
import { unlockAlarmAudio } from '../utils/alarmSound';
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
import { RegionalStoreVisitPanel } from '../components/RegionalStoreVisitPanel';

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

function startOfCalendarDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function isTaskVisibleOnDate(task: DisplayTask, targetDate: Date): boolean {
  if (task.isPerennial) {
    return true;
  }
  if (isRecurringTask(task.recurrence)) {
    return doesRecurrenceMatchDate(task.baseDueDate, task.recurrence!, targetDate);
  }
  if (isSameCalendarDay(task.effectiveDueDate, targetDate)) {
    return true;
  }
  // Tarefas não concluídas de dias anteriores acumulam automaticamente para o dia seguinte
  if (task.status !== 'done') {
    return startOfCalendarDay(task.effectiveDueDate) < startOfCalendarDay(targetDate);
  }
  return false;
}

function serializeRecurrenceForFirestore(
  rec: TaskRecurrence | null | undefined,
  isPerennial: boolean
): Record<string, unknown> | null {
  if (isPerennial || !rec || rec.freq === 'none') {
    return null;
  }
  const out: Record<string, unknown> = {
    freq: rec.freq,
  };
  if (rec.daysOfWeek && rec.daysOfWeek.length > 0) {
    out.daysOfWeek = rec.daysOfWeek;
  }
  if (typeof rec.dayOfMonth === 'number' && rec.dayOfMonth >= 1 && rec.dayOfMonth <= 31) {
    out.dayOfMonth = rec.dayOfMonth;
  }
  if (rec.endDate && !Number.isNaN(rec.endDate.getTime())) {
    out.endDate = Timestamp.fromDate(rec.endDate);
  }
  return out;
}

export const Dashboard: React.FC<DashboardProps> = ({
  selectedDate,
  onGoToToday,
  aiModalRequest,
  onCloseAiModalRequest,
}) => {
  const { profile, enableNotifications } = useAuth();
  const [pushStatus, setPushStatus] = useState<WebPushStatus>(() => getWebPushStatus());
  const [pushBannerDismissed, setPushBannerDismissed] = useState<boolean>(false);
  const [pushBannerMsg, setPushBannerMsg] = useState<string | null>(null);
  const [activatingPush, setActivatingPush] = useState<boolean>(false);
  const {
    isAdminMode,
    canUseAdminMode,
    isMaster,
    canSwitchStore,
    hasCiAccess,
    hasGroupAccess,
    hasStoreAccess,
    canCreateCiTask,
    canCreateGroupTask,
    canCreateStoreTask,
    canEditCiGlobal,
    canEditGroupGlobal,
    canEditStoreGlobal,
  } = useAdminMode();

  const [availableStores, setAvailableStores] = useState<StoreUnit[]>([]);
  const [selectedStoreCode, setSelectedStoreCode] = useState<string>(() =>
    canSwitchStore ? '' : profile?.storeCode || ''
  );
  // Exclusivo do Gestor Master: alterna em 1 toque na aba entre:
  // 1) "LOJA" (própria unidade) -> 2) "DIRETOR REGIONAL" -> 3) "VM REGIONAL" (rosa) -> volta p/ "LOJA"
  const [masterStoreView, setMasterStoreView] = useState<'store' | 'visit_director' | 'visit_vm'>(
    'store'
  );
  const isVisitViewActive = isMaster ? masterStoreView !== 'store' : canSwitchStore;
  const activeVisitProfile: VisitProfileType = isMaster
    ? masterStoreView === 'visit_vm'
      ? 'vm'
      : 'director'
    : profile?.jobTitle === 'VM - Regional'
    ? 'vm'
    : 'director';

  // Carrega lojas disponíveis para Diretor Regional (da sua GGL) ou Gestor Master (todas)
  useEffect(() => {
    if (!canSwitchStore) {
      setAvailableStores([]);
      setSelectedStoreCode(profile?.storeCode || '');
      return;
    }
    const q = isMaster
      ? collection(db, 'stores')
      : query(collection(db, 'stores'), where('groupId', '==', profile?.groupId || ''));

    const unsub = onSnapshot(q, (snap) => {
      const list: StoreUnit[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.active !== false) {
          list.push({
            code: String(d.code || docSnap.id),
            name: String(d.name || ''),
            groupId: String(d.groupId || ''),
            active: true,
          });
        }
      });
      list.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
      setAvailableStores(list);
      // Regional/Master inicia sempre em "— Selecione a loja —" (não pré-seleciona a 1ª loja)
      setSelectedStoreCode((prev) =>
        prev && list.some((s) => s.code === prev) ? prev : ''
      );
    });

    return () => unsub();
  }, [canSwitchStore, isMaster, profile?.groupId, profile?.storeCode]);

  const activeStoreObj = useMemo(
    () => availableStores.find((s) => s.code === selectedStoreCode),
    [availableStores, selectedStoreCode]
  );

  // Loja selecionada no painel Visita (Regional ou Master em modo Visita)
  const visitStoreCode = canSwitchStore
    ? activeStoreObj?.code || selectedStoreCode || ''
    : profile?.storeCode || '';
  const visitStoreName = canSwitchStore
    ? activeStoreObj?.name || ''
    : profile?.storeName || '';
  const visitStoreGroupId = canSwitchStore
    ? activeStoreObj?.groupId || profile?.groupId || ''
    : profile?.groupId || '';

  // Loja vinculada ao usuário para a aba LOJA (agenda da própria unidade, ex: 730 São José dos Pinhais)
  const activeStoreCode = isVisitViewActive
    ? visitStoreCode || profile?.storeCode || ''
    : profile?.storeCode || visitStoreCode || '';
  const activeStoreName = isVisitViewActive
    ? visitStoreName || profile?.storeName || ''
    : profile?.storeName || visitStoreName || '';
  const activeStoreGroupId = isVisitViewActive
    ? visitStoreGroupId || profile?.groupId || ''
    : profile?.groupId || visitStoreGroupId || '';

  // Escopo fixo da própria loja do colaborador/Master (garante que tarefas LOJA sempre salvem na unidade correta)
  const ownStoreCode = profile?.storeCode || activeStoreCode || '';
  const ownStoreName = profile?.storeName || activeStoreName || '';
  const ownStoreGroupId = profile?.groupId || activeStoreGroupId || '';

  const startsOnStoreTab =
    profile?.jobTitle === 'Assessor de Clientes' ||
    profile?.jobTitle === 'Líder' ||
    profile?.jobTitle === 'Supervisor';

  const [activeTab, setActiveTab] = useState<TaskTab>(() => {
    if (startsOnStoreTab && hasStoreAccess) return 'store';
    if (hasGroupAccess) return 'group';
    if (hasCiAccess) return 'ci';
    if (hasStoreAccess) return 'store';
    return 'individual';
  });

  // Garante que a aba ativa respeite o acesso liberado pelo Gestor Master
  useEffect(() => {
    if (activeTab === 'ci' && !hasCiAccess) {
      setActiveTab(hasGroupAccess ? 'group' : hasStoreAccess ? 'store' : 'individual');
    } else if (activeTab === 'group' && !hasGroupAccess) {
      setActiveTab(hasCiAccess ? 'ci' : hasStoreAccess ? 'store' : 'individual');
    } else if (activeTab === 'store' && !hasStoreAccess) {
      setActiveTab(hasGroupAccess ? 'group' : hasCiAccess ? 'ci' : 'individual');
    }
  }, [activeTab, hasCiAccess, hasGroupAccess, hasStoreAccess]);

  const [ciTasks, setCiTasks] = useState<CiTask[]>([]);
  const [groupTasks, setGroupTasks] = useState<GroupTask[]>([]);
  const [storeTasks, setStoreTasks] = useState<StoreTask[]>([]);
  const [overridesMap, setOverridesMap] = useState<Record<string, TaskOverride>>({});
  const [overridesLoaded, setOverridesLoaded] = useState<boolean>(false);
  const [individualTasks, setIndividualTasks] = useState<IndividualTask[]>([]);

  const [selectedTaskId, setSelectedTaskId] = useState<{
    id: string;
    source: TaskTab;
  } | null>(null);
  const [activeAlarmCall, setActiveAlarmCall] = useState<ActiveAlarmCall | null>(null);
  const firedAlarmsRef = useRef<Set<string>>(new Set());
  const [activeAttachment, setActiveAttachment] = useState<AttachmentMeta | null>(null);

  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [formDraft, setFormDraft] = useState<TaskFormDraft | null>(null);

  const [activeSmartFilter, setActiveSmartFilter] = useState<AiSmartFilter | null>(null);
  const [aiDirectOpenState, setAiDirectOpen] = useState<boolean>(false);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [storeOnlyMine, setStoreOnlyMine] = useState<boolean>(false);

  // 0. Escuta Comunicados Internos (CI's) da GGL (mesma estrutura de GGL)
  useEffect(() => {
    if (!hasCiAccess || !profile?.groupId) {
      setCiTasks([]);
      return;
    }
    const q = query(
      collection(db, 'ci_tasks'),
      where('groupId', '==', profile.groupId),
      orderBy('dueDate', 'asc')
    );

    const unsub = onSnapshot(q, (snap) => {
      const items: CiTask[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          groupId: d.groupId,
          title: d.title || '',
          description: d.description || '',
          icon: d.icon || 'Megaphone',
          dueDate: d.dueDate?.toDate ? d.dueDate.toDate() : new Date(),
          priority: d.priority || 'media',
          forceRead: Boolean(d.forceRead),
          isPerennial: Boolean(d.isPerennial),
          recurrence: parseRecurrenceFromFirestore(d.recurrence),
          assignees: Array.isArray(d.assignees)
            ? d.assignees
                .filter((a: any) => a && typeof a.email === 'string' && typeof a.nickname === 'string')
                .map((a: any): TaskAssignee => ({
                  email: a.email.toLowerCase().trim(),
                  nickname: a.nickname.trim(),
                  ...(typeof a.name === 'string' && a.name ? { name: a.name.trim() } : {}),
                  ...(typeof a.chapa === 'string' && a.chapa ? { chapa: a.chapa.trim() } : {}),
                }))
            : [],
          assigneeEmails: Array.isArray(d.assigneeEmails)
            ? d.assigneeEmails.filter((e: unknown): e is string => typeof e === 'string')
            : [],
          sharedStatus: d.sharedStatus === 'done' || d.sharedStatus === 'pending' ? d.sharedStatus : undefined,
          sharedCompletedCycles: Array.isArray(d.sharedCompletedCycles)
            ? d.sharedCompletedCycles.filter((c: unknown): c is string => typeof c === 'string')
            : [],
          sharedCompletedAt: d.sharedCompletedAt?.toDate ? d.sharedCompletedAt.toDate() : null,
          sharedCompletedBy: typeof d.sharedCompletedBy === 'string' ? d.sharedCompletedBy : null,
          notifyEnabled: Boolean(d.notifyEnabled),
          sortOrder: typeof d.sortOrder === 'number' ? d.sortOrder : null,
          reminders: Array.isArray(d.reminders)
            ? d.reminders.map((r: any) => (r?.toDate ? r.toDate() : new Date(r)))
            : [],
          attachments: Array.isArray(d.attachments) ? d.attachments : [],
          createdBy: d.createdBy || '',
          createdByName: d.createdByName || '',
          createdByEmail: typeof d.createdByEmail === 'string' ? d.createdByEmail.toLowerCase().trim() : '',
          createdAt: d.createdAt?.toDate
            ? d.createdAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : new Date(0),
          updatedAt: d.updatedAt?.toDate
            ? d.updatedAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : null,
        });
      });
      setCiTasks(items);
    });

    return () => unsub();
  }, [hasCiAccess, profile?.groupId]);

  // 1. Escuta tarefas do GRUPO (ex: GGL 04) — somente para colaboradores selecionados pelo Gestor Master
  useEffect(() => {
    if (!hasGroupAccess || !profile?.groupId) {
      setGroupTasks([]);
      return;
    }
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
          isPerennial: Boolean(d.isPerennial),
          recurrence: parseRecurrenceFromFirestore(d.recurrence),
          assignees: Array.isArray(d.assignees)
            ? d.assignees
                .filter((a: any) => a && typeof a.email === 'string' && typeof a.nickname === 'string')
                .map((a: any): TaskAssignee => ({
                  email: a.email.toLowerCase().trim(),
                  nickname: a.nickname.trim(),
                  ...(typeof a.name === 'string' && a.name ? { name: a.name.trim() } : {}),
                  ...(typeof a.chapa === 'string' && a.chapa ? { chapa: a.chapa.trim() } : {}),
                }))
            : [],
          assigneeEmails: Array.isArray(d.assigneeEmails)
            ? d.assigneeEmails.filter((e: unknown): e is string => typeof e === 'string')
            : [],
          sharedStatus: d.sharedStatus === 'done' || d.sharedStatus === 'pending' ? d.sharedStatus : undefined,
          sharedCompletedCycles: Array.isArray(d.sharedCompletedCycles)
            ? d.sharedCompletedCycles.filter((c: unknown): c is string => typeof c === 'string')
            : [],
          sharedCompletedAt: d.sharedCompletedAt?.toDate ? d.sharedCompletedAt.toDate() : null,
          sharedCompletedBy: typeof d.sharedCompletedBy === 'string' ? d.sharedCompletedBy : null,
          notifyEnabled: Boolean(d.notifyEnabled),
          sortOrder: typeof d.sortOrder === 'number' ? d.sortOrder : null,
          reminders: Array.isArray(d.reminders)
            ? d.reminders.map((r: any) => (r?.toDate ? r.toDate() : new Date(r)))
            : [],
          attachments: Array.isArray(d.attachments) ? d.attachments : [],
          createdBy: d.createdBy || '',
          createdByName: d.createdByName || '',
          createdByEmail: typeof d.createdByEmail === 'string' ? d.createdByEmail.toLowerCase().trim() : '',
          createdAt: d.createdAt?.toDate
            ? d.createdAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : new Date(0),
          updatedAt: d.updatedAt?.toDate
            ? d.updatedAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : null,
        });
      });
      setGroupTasks(items);
    });

    return () => unsub();
  }, [hasGroupAccess, profile?.groupId]);

  // 2. Escuta tarefas da LOJA (ex: 730 São José dos Pinhais) — sempre vinculadas à loja do usuário/Master
  useEffect(() => {
    if (!hasStoreAccess || !ownStoreCode) {
      setStoreTasks([]);
      return;
    }
    const q = query(
      collection(db, 'store_tasks'),
      where('storeCode', '==', ownStoreCode),
      orderBy('dueDate', 'asc')
    );

    const unsub = onSnapshot(q, (snap) => {
      const items: StoreTask[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          storeCode: d.storeCode,
          storeName: d.storeName || ownStoreName,
          groupId: d.groupId || '',
          title: d.title || '',
          description: d.description || '',
          icon: d.icon || 'ClipboardCheck',
          dueDate: d.dueDate?.toDate ? d.dueDate.toDate() : new Date(),
          priority: d.priority || 'media',
          forceRead: Boolean(d.forceRead),
          isPerennial: Boolean(d.isPerennial),
          recurrence: parseRecurrenceFromFirestore(d.recurrence),
          assignees: Array.isArray(d.assignees)
            ? d.assignees
                .filter((a: any) => a && typeof a.email === 'string' && typeof a.nickname === 'string')
                .map((a: any): TaskAssignee => ({
                  email: a.email.toLowerCase().trim(),
                  nickname: a.nickname.trim(),
                  ...(typeof a.name === 'string' && a.name ? { name: a.name.trim() } : {}),
                  ...(typeof a.chapa === 'string' && a.chapa ? { chapa: a.chapa.trim() } : {}),
                }))
            : [],
          assigneeEmails: Array.isArray(d.assigneeEmails)
            ? d.assigneeEmails.filter((e: unknown): e is string => typeof e === 'string')
            : [],
          sharedStatus: d.sharedStatus === 'done' || d.sharedStatus === 'pending' ? d.sharedStatus : undefined,
          sharedCompletedCycles: Array.isArray(d.sharedCompletedCycles)
            ? d.sharedCompletedCycles.filter((c: unknown): c is string => typeof c === 'string')
            : [],
          sharedCompletedAt: d.sharedCompletedAt?.toDate ? d.sharedCompletedAt.toDate() : null,
          sharedCompletedBy: typeof d.sharedCompletedBy === 'string' ? d.sharedCompletedBy : null,
          notifyEnabled: Boolean(d.notifyEnabled),
          sortOrder: typeof d.sortOrder === 'number' ? d.sortOrder : null,
          reminders: Array.isArray(d.reminders)
            ? d.reminders.map((r: any) => (r?.toDate ? r.toDate() : new Date(r)))
            : [],
          attachments: Array.isArray(d.attachments) ? d.attachments : [],
          createdBy: d.createdBy || '',
          createdByName: d.createdByName || '',
          createdByEmail: typeof d.createdByEmail === 'string' ? d.createdByEmail.toLowerCase().trim() : '',
          createdAt: d.createdAt?.toDate
            ? d.createdAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : new Date(0),
          updatedAt: d.updatedAt?.toDate
            ? d.updatedAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : null,
        });
      });
      setStoreTasks(items);
    });

    return () => unsub();
  }, [hasStoreAccess, ownStoreCode, ownStoreName]);

  // 3. Escuta overrides individuais (/users/{uid}/task_overrides) p/ Grupo e Loja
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
            scope: d.scope,
            status: d.status || 'pending',
            customDueDate: d.customDueDate?.toDate ? d.customDueDate.toDate() : null,
            readAt: d.readAt?.toDate ? d.readAt.toDate() : null,
            completedAt: d.completedAt?.toDate ? d.completedAt.toDate() : null,
            completedCycles: Array.isArray(d.completedCycles)
              ? d.completedCycles.filter((c: unknown): c is string => typeof c === 'string')
              : [],
          };
        });
        setOverridesMap(map);
        setOverridesLoaded(true);
      }
    );
    return () => unsub();
  }, [profile?.uid]);

  // 4. Escuta da agenda individual privada (/users/{uid}/individual_tasks)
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
          isPerennial: Boolean(d.isPerennial),
          recurrence: parseRecurrenceFromFirestore(d.recurrence),
          completedCycles: Array.isArray(d.completedCycles)
            ? d.completedCycles.filter((c: unknown): c is string => typeof c === 'string')
            : [],
          notifyEnabled: Boolean(d.notifyEnabled),
          alertMode: d.alertMode === 'alarm' || d.alertMode === 'call' ? d.alertMode : 'push',
          sortOrder: typeof d.sortOrder === 'number' ? d.sortOrder : null,
          reminders: Array.isArray(d.reminders)
            ? d.reminders.map((r: any) => (r?.toDate ? r.toDate() : new Date(r)))
            : [],
          attachments: Array.isArray(d.attachments) ? d.attachments : [],
          completedAt: d.completedAt?.toDate ? d.completedAt.toDate() : null,
          createdAt: d.createdAt?.toDate
            ? d.createdAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : new Date(0),
          updatedAt: d.updatedAt?.toDate
            ? d.updatedAt.toDate()
            : docSnap.metadata.hasPendingWrites
            ? new Date()
            : null,
        });
      });
      setIndividualTasks(items);
    });
    return () => unsub();
  }, [profile?.uid]);

  const selectedCycleKey = useMemo(() => toCycleKey(selectedDate), [selectedDate]);

  const mergedGroupTasks: DisplayTask[] = useMemo(() => {
    return groupTasks.map((gt) => {
      const ov = overridesMap[gt.id];
      const recurring = !gt.isPerennial && isRecurringTask(gt.recurrence);
      const completedCycles = ov?.completedCycles || [];
      const isCreator = Boolean(profile?.uid && gt.createdBy === profile.uid);
      const effectiveDue = recurring
        ? projectTimeToDate(gt.dueDate, selectedDate)
        : !isAdminMode && ov?.customDueDate
        ? ov.customDueDate
        : gt.dueDate;
      const status = recurring
        ? completedCycles.includes(selectedCycleKey)
          ? 'done'
          : 'pending'
        : ov?.status || 'pending';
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
        status,
        forceRead: gt.forceRead,
        isPerennial: Boolean(gt.isPerennial),
        recurrence: gt.recurrence || null,
        completedCycles,
        notifyEnabled: Boolean(gt.notifyEnabled),
        sortOrder: gt.sortOrder ?? null,
        readAt: ov?.readAt || (isCreator ? gt.createdAt || new Date() : null),
        completedAt: ov?.completedAt || null,
        reminders: gt.reminders,
        attachments: gt.attachments,
        createdBy: gt.createdBy,
        createdByName: gt.createdByName,
        createdByEmail: gt.createdByEmail || '',
        createdAt: gt.createdAt || null,
        updatedAt: gt.updatedAt || null,
        isOverridden: !recurring && Boolean(ov?.customDueDate),
      };
    });
  }, [groupTasks, overridesMap, isAdminMode, selectedDate, selectedCycleKey, profile?.uid]);

  const mergedStoreTasks: DisplayTask[] = useMemo(() => {
    const myEmail = (profile?.email || '').toLowerCase().trim();
    return storeTasks.map((st) => {
      const ov = overridesMap[st.id];
      const recurring = !st.isPerennial && isRecurringTask(st.recurrence);
      const hasAssignees = Boolean(st.assignees && st.assignees.length > 0);
      const isCreator = Boolean(profile?.uid && st.createdBy === profile.uid);
      const isAssignee =
        hasAssignees &&
        Boolean(myEmail && st.assignees!.some((a) => a.email.toLowerCase().trim() === myEmail));
      const autoAware = isCreator || (hasAssignees && !isAssignee);
      const sharedCycles = st.sharedCompletedCycles || [];
      const completedCycles = hasAssignees ? sharedCycles : ov?.completedCycles || [];
      const effectiveDue = recurring
        ? projectTimeToDate(st.dueDate, selectedDate)
        : !isAdminMode && ov?.customDueDate
        ? ov.customDueDate
        : st.dueDate;
      const status = hasAssignees
        ? recurring
          ? sharedCycles.includes(selectedCycleKey)
            ? 'done'
            : 'pending'
          : st.sharedStatus === 'done'
          ? 'done'
          : st.sharedStatus === 'pending'
          ? 'pending'
          : ov?.status || 'pending'
        : recurring
        ? (ov?.completedCycles || []).includes(selectedCycleKey)
          ? 'done'
          : 'pending'
        : ov?.status || 'pending';
      return {
        id: st.id,
        source: 'store',
        storeCode: st.storeCode,
        storeName: st.storeName,
        groupId: st.groupId,
        title: st.title,
        description: st.description,
        icon: st.icon,
        baseDueDate: st.dueDate,
        effectiveDueDate: effectiveDue,
        priority: st.priority,
        status,
        forceRead: st.forceRead,
        isPerennial: Boolean(st.isPerennial),
        recurrence: st.recurrence || null,
        completedCycles,
        assignees: st.assignees || [],
        sharedCompletedBy: hasAssignees ? st.sharedCompletedBy || null : null,
        notifyEnabled: Boolean(st.notifyEnabled),
        readAt: ov?.readAt || (autoAware ? st.createdAt || new Date() : null),
        completedAt: hasAssignees ? st.sharedCompletedAt || ov?.completedAt || null : ov?.completedAt || null,
        reminders: st.reminders,
        attachments: st.attachments,
        createdBy: st.createdBy,
        createdByName: st.createdByName,
        createdByEmail: st.createdByEmail || '',
        createdAt: st.createdAt || null,
        updatedAt: st.updatedAt || null,
        isOverridden: !recurring && Boolean(ov?.customDueDate),
      };
    });
  }, [storeTasks, overridesMap, isAdminMode, selectedDate, selectedCycleKey, profile?.uid, profile?.email]);

  const mergedIndividualTasks: DisplayTask[] = useMemo(() => {
    return individualTasks.map((it) => {
      const recurring = !it.isPerennial && isRecurringTask(it.recurrence);
      const completedCycles = it.completedCycles || [];
      const effectiveDue = recurring
        ? projectTimeToDate(it.dueDate, selectedDate)
        : it.customDueDate || it.dueDate;
      const status = recurring
        ? completedCycles.includes(selectedCycleKey)
          ? 'done'
          : 'pending'
        : it.status;
      return {
        id: it.id,
        source: 'individual',
        title: it.title,
        description: it.description,
        icon: it.icon,
        baseDueDate: it.dueDate,
        effectiveDueDate: effectiveDue,
        priority: it.priority,
        status,
        forceRead: false,
        isPerennial: Boolean(it.isPerennial),
        recurrence: it.recurrence || null,
        completedCycles,
        notifyEnabled: Boolean(it.notifyEnabled),
        alertMode: it.alertMode || 'push',
        sortOrder: it.sortOrder ?? null,
        readAt: null,
        completedAt: it.completedAt || null,
        reminders: it.reminders || [],
        attachments: it.attachments,
        createdAt: it.createdAt || null,
        updatedAt: it.updatedAt || null,
        isOverridden: !recurring && Boolean(it.customDueDate),
      };
    });
  }, [individualTasks, selectedDate, selectedCycleKey]);

  const mergedCiTasks: DisplayTask[] = useMemo(() => {
    return ciTasks.map((ct) => {
      const ov = overridesMap[ct.id];
      const recurring = !ct.isPerennial && isRecurringTask(ct.recurrence);
      const completedCycles = ov?.completedCycles || [];
      const isCreator = Boolean(profile?.uid && ct.createdBy === profile.uid);
      const effectiveDue = recurring
        ? projectTimeToDate(ct.dueDate, selectedDate)
        : !isAdminMode && ov?.customDueDate
        ? ov.customDueDate
        : ct.dueDate;
      const status = recurring
        ? completedCycles.includes(selectedCycleKey)
          ? 'done'
          : 'pending'
        : ov?.status || 'pending';
      return {
        id: ct.id,
        source: 'ci',
        groupId: ct.groupId,
        title: ct.title,
        description: ct.description,
        icon: ct.icon,
        baseDueDate: ct.dueDate,
        effectiveDueDate: effectiveDue,
        priority: ct.priority,
        status,
        forceRead: ct.forceRead,
        isPerennial: Boolean(ct.isPerennial),
        recurrence: ct.recurrence || null,
        completedCycles,
        notifyEnabled: Boolean(ct.notifyEnabled),
        sortOrder: ct.sortOrder ?? null,
        readAt: ov?.readAt || (isCreator ? ct.createdAt || new Date() : null),
        completedAt: ov?.completedAt || null,
        reminders: ct.reminders,
        attachments: ct.attachments,
        createdBy: ct.createdBy,
        createdByName: ct.createdByName,
        createdByEmail: ct.createdByEmail || '',
        createdAt: ct.createdAt || null,
        updatedAt: ct.updatedAt || null,
        isOverridden: !recurring && Boolean(ov?.customDueDate),
      };
    });
  }, [ciTasks, overridesMap, isAdminMode, selectedDate, selectedCycleKey, profile?.uid]);

  // Banner Amarelo Fixo p/ tarefas forceRead pendentes (CI's + GGL + Loja) — aguarda overridesLoaded para nunca piscar tarefas já confirmadas
  const pendingForceReadTasks = useMemo(
    () =>
      overridesLoaded
        ? [...mergedCiTasks, ...mergedGroupTasks, ...mergedStoreTasks].filter(
            (t) => t.forceRead && !t.readAt
          )
        : [],
    [overridesLoaded, mergedCiTasks, mergedGroupTasks, mergedStoreTasks]
  );

  const visibleTasks = useMemo(() => {
    const basePool =
      activeSmartFilter && activeSmartFilter.targetTab === 'all'
        ? [...mergedCiTasks, ...mergedGroupTasks, ...mergedStoreTasks, ...mergedIndividualTasks]
        : activeTab === 'ci'
        ? mergedCiTasks
        : activeTab === 'group'
        ? mergedGroupTasks
        : activeTab === 'store'
        ? mergedStoreTasks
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

      if (
        !activeSmartFilter &&
        activeTab === 'store' &&
        storeOnlyMine &&
        profile?.email
      ) {
        const myEmail = profile.email.toLowerCase().trim();
        const assignedToMe = (t.assignees || []).some(
          (a) => a.email.toLowerCase().trim() === myEmail
        );
        if (!assignedToMe) return false;
      }

      return isTaskVisibleOnDate(t, selectedDate);
    });

    const priorityRank = { alta: 0, media: 1, baixa: 2 };
    return filtered.sort((a, b) => {
      if (a.status === 'done' && b.status !== 'done') return 1;
      if (a.status !== 'done' && b.status === 'done') return -1;
      if (activeSmartFilter && priorityRank[a.priority] !== priorityRank[b.priority]) {
        return priorityRank[a.priority] - priorityRank[b.priority];
      }
      if (!activeSmartFilter) {
        const aHas = typeof a.sortOrder === 'number';
        const bHas = typeof b.sortOrder === 'number';
        if (aHas && bHas && a.sortOrder !== b.sortOrder) {
          return (a.sortOrder as number) - (b.sortOrder as number);
        }
        // Tarefas recém-criadas ou recém-editadas (sem sortOrder manual) aparecem sempre no TOPO
        if (!aHas && bHas) return -1;
        if (aHas && !bHas) return 1;
      }
      const aActivity = Math.max(a.updatedAt?.getTime() || 0, a.createdAt?.getTime() || 0);
      const bActivity = Math.max(b.updatedAt?.getTime() || 0, b.createdAt?.getTime() || 0);
      if (aActivity !== bActivity) {
        return bActivity - aActivity;
      }
      return a.effectiveDueDate.getTime() - b.effectiveDueDate.getTime();
    });
  }, [
    mergedCiTasks,
    mergedGroupTasks,
    mergedStoreTasks,
    mergedIndividualTasks,
    activeTab,
    selectedDate,
    activeSmartFilter,
    storeOnlyMine,
    profile?.email,
  ]);

  const myStoreAssignedCount = useMemo(() => {
    if (!profile?.email) return 0;
    const myEmail = profile.email.toLowerCase().trim();
    return mergedStoreTasks.filter(
      (t) =>
        isTaskVisibleOnDate(t, selectedDate) &&
        (t.assignees || []).some((a) => a.email.toLowerCase().trim() === myEmail)
    ).length;
  }, [mergedStoreTasks, selectedDate, profile?.email]);

  const ciDayPendingCount = useMemo(
    () =>
      mergedCiTasks.filter(
        (t) => isTaskVisibleOnDate(t, selectedDate) && t.status !== 'done'
      ).length,
    [mergedCiTasks, selectedDate]
  );

  const groupDayPendingCount = useMemo(
    () =>
      mergedGroupTasks.filter(
        (t) => isTaskVisibleOnDate(t, selectedDate) && t.status !== 'done'
      ).length,
    [mergedGroupTasks, selectedDate]
  );

  const storeDayPendingCount = useMemo(
    () =>
      mergedStoreTasks.filter(
        (t) => isTaskVisibleOnDate(t, selectedDate) && t.status !== 'done'
      ).length,
    [mergedStoreTasks, selectedDate]
  );

  const individualDayPendingCount = useMemo(
    () =>
      mergedIndividualTasks.filter(
        (t) => isTaskVisibleOnDate(t, selectedDate) && t.status !== 'done'
      ).length,
    [mergedIndividualTasks, selectedDate]
  );

  // Atualiza o contador numérico (App Badge) no ícone do PWA instalado
  useEffect(() => {
    const total =
      ciDayPendingCount +
      groupDayPendingCount +
      storeDayPendingCount +
      individualDayPendingCount;
    updateAppBadge(total);
  }, [ciDayPendingCount, groupDayPendingCount, storeDayPendingCount, individualDayPendingCount]);

  // Desbloqueia AudioContext no primeiro toque do usuário para permitir toque sonoro do Alarme
  useEffect(() => {
    const unlock = () => unlockAlarmAudio();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Registra ciência do alarme no Firestore para interromper imediatamente a rajada (toques 2/3 e 3/3)
  const handleAcknowledgeAlarm = (task: DisplayTask) => {
    if (!profile?.uid || task.source !== 'individual') return;
    updateDoc(doc(db, 'users', profile.uid, 'individual_tasks', task.id), {
      alarmAckAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
      .then(() => notifyScheduleChanged())
      .catch(() => {});
  };

  // Adiar alarme individual (+10 min): atualiza prazo e lembrete no Firestore para novo disparo
  const handleSnoozeAlarmTask = async (task: DisplayTask, minutes = 10) => {
    if (!profile?.uid || task.source !== 'individual') return;
    const nextDue = new Date(Date.now() + minutes * 60 * 1000);
    const nextTs = Timestamp.fromDate(nextDue);
    try {
      await updateDoc(doc(db, 'users', profile.uid, 'individual_tasks', task.id), {
        dueDate: nextTs,
        customDueDate: null,
        reminders: [nextTs],
        notifyEnabled: true,
        alertMode: 'alarm',
        alarmAckAt: serverTimestamp(),
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
      void notifyScheduleChanged();
    } catch (err) {
      console.error('[Snooze Alarm Error]:', err);
    }
  };

  // Monitor de Alarme / Chamada em primeiro plano (aba Eu): dispara no segundo exato sem duplicar
  useEffect(() => {
    const checkDueAlarms = () => {
      const nowMs = Date.now();
      const todayDate = new Date(nowMs);
      const todayKey = toCycleKey(todayDate);

      for (const task of mergedIndividualTasks) {
        if (task.isPerennial) continue;
        if (!task.notifyEnabled) continue;
        if (task.alertMode !== 'alarm' && task.alertMode !== 'call') continue;

        const recurring = isRecurringTask(task.recurrence);
        if (recurring && task.recurrence) {
          if (!doesRecurrenceMatchDate(task.baseDueDate, task.recurrence, todayDate)) continue;
          if ((task.completedCycles || []).includes(todayKey)) continue;
        } else if (task.status === 'done') {
          continue;
        }

        const baseMs = task.baseDueDate.getTime();
        const todayDueMs = recurring
          ? projectTimeToDate(task.baseDueDate, todayDate).getTime()
          : task.effectiveDueDate.getTime();

        const triggerTimes: number[] =
          task.reminders && task.reminders.length > 0
            ? task.reminders.map((r) =>
                recurring ? todayDueMs + (r.getTime() - baseMs) : r.getTime()
              )
            : [todayDueMs];

        for (const trgMs of triggerTimes) {
          if (nowMs >= trgMs && nowMs - trgMs <= 90_000) {
            const bucket = Math.floor(trgMs / 60_000);
            const dedupeKey = `alarm_${task.id}_${bucket}`;
            if (
              firedAlarmsRef.current.has(dedupeKey) ||
              sessionStorage.getItem(dedupeKey) === '1'
            ) {
              continue;
            }
            firedAlarmsRef.current.add(dedupeKey);
            try {
              sessionStorage.setItem(dedupeKey, '1');
            } catch {
              // ignora quota
            }
            setActiveAlarmCall({ task });
            return;
          }
        }
      }
    };

    checkDueAlarms();
    const id = window.setInterval(checkDueAlarms, 15_000);
    return () => window.clearInterval(id);
  }, [mergedIndividualTasks]);

  // Escuta mensagens do Service Worker quando um Push de Alarme chega com o app aberto
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || msg.type !== 'INCOMING_ALARM_CALL') return;
      const taskId = String(msg.taskId || '');
      const found = mergedIndividualTasks.find((t) => t.id === taskId);
      if (found) {
        if (typeof msg.snoozeMinutes === 'number' && msg.snoozeMinutes > 0) {
          void handleSnoozeAlarmTask(found, msg.snoozeMinutes);
          return;
        }
        setActiveTab('individual');
        setActiveAlarmCall({ task: found, autoAnswer: Boolean(msg.autoAnswer) });
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
  }, [mergedIndividualTasks, profile?.uid]);

  // Deep-link: ao tocar em uma notificação Push (?task=ID&tab=ci|group|store|individual&alarm=1)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const taskId = params.get('task');
    const tabParam = params.get('tab') as TaskTab | null;
    const isAlarmParam = params.get('alarm') === '1';
    const autoAnswerParam = params.get('autoAnswer') === '1';
    const snoozeParam = Number(params.get('snooze') || 0);
    if (!taskId) return;

    const allPools: Array<{ tab: TaskTab; items: DisplayTask[] }> = [
      { tab: 'ci', items: mergedCiTasks },
      { tab: 'group', items: mergedGroupTasks },
      { tab: 'store', items: mergedStoreTasks },
      { tab: 'individual', items: mergedIndividualTasks },
    ];
    for (const pool of allPools) {
      const matched = pool.items.find((t) => t.id === taskId);
      if (matched) {
        setActiveTab(tabParam || pool.tab);
        if (snoozeParam > 0 && pool.tab === 'individual') {
          void handleSnoozeAlarmTask(matched, snoozeParam);
        } else if (isAlarmParam && pool.tab === 'individual') {
          setActiveAlarmCall({ task: matched, autoAnswer: autoAnswerParam });
        } else {
          setSelectedTaskId({ id: taskId, source: pool.tab });
        }
        window.history.replaceState({}, '', window.location.pathname);
        break;
      }
    }
  }, [mergedCiTasks, mergedGroupTasks, mergedStoreTasks, mergedIndividualTasks]);

  const activeSelectedTask: DisplayTask | null = useMemo(() => {
    if (!selectedTaskId) return null;
    const pool =
      selectedTaskId.source === 'ci'
        ? mergedCiTasks
        : selectedTaskId.source === 'group'
        ? mergedGroupTasks
        : selectedTaskId.source === 'store'
        ? mergedStoreTasks
        : mergedIndividualTasks;
    return pool.find((t) => t.id === selectedTaskId.id) || null;
  }, [selectedTaskId, mergedCiTasks, mergedGroupTasks, mergedStoreTasks, mergedIndividualTasks]);

  const buildOverrideIdentity = (task: DisplayTask) => ({
    taskId: task.id,
    groupTaskId: task.id,
    scope: task.source === 'store' ? 'store' : task.source === 'ci' ? 'ci' : 'group',
    ...((task.source === 'group' || task.source === 'ci') && profile?.groupId
      ? { groupId: profile.groupId }
      : {}),
    ...(task.source === 'store' && profile?.storeCode ? { storeCode: profile.storeCode } : {}),
    uid: profile!.uid,
    userChapa: profile!.chapa || '',
    userEmail: profile!.email,
    userName: profile!.nickname || profile!.name,
  });

  const handleConfirmRead = async (task: DisplayTask) => {
    if (!profile || (task.source !== 'ci' && task.source !== 'group' && task.source !== 'store')) {
      return;
    }
    const existing = overridesMap[task.id];
    if (existing?.readAt) return;
    const ref = doc(db, 'users', profile.uid, 'task_overrides', task.id);
    await setDoc(
      ref,
      {
        ...buildOverrideIdentity(task),
        status: existing?.status || 'pending',
        readAt: serverTimestamp(),
        ...(existing ? {} : { createdAt: serverTimestamp() }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  };

  const canCompleteTask = (task: DisplayTask): boolean => {
    if (!task.assignees || task.assignees.length === 0) return true;
    if (!profile) return false;
    if (isMaster || profile.jobTitle === 'Gerente') return true;
    if (task.createdBy && task.createdBy === profile.uid) return true;
    const myEmail = (profile.email || '').toLowerCase().trim();
    return task.assignees.some((a) => a.email.toLowerCase().trim() === myEmail);
  };

  const handleToggleDone = async (task: DisplayTask) => {
    if (!profile || !canCompleteTask(task)) return;
    const nextDone = task.status !== 'done';
    const recurring = !task.isPerennial && isRecurringTask(task.recurrence);

    // Tarefas da aba LOJA com @apelido citado: conclusão compartilhada em tempo real para toda a equipe visualizar
    if (task.source === 'store' && task.assignees && task.assignees.length > 0) {
      const storeRef = doc(db, 'store_tasks', task.id);
      const actorName = profile.nickname || profile.name;
      if (recurring) {
        const cycleKey = toCycleKey(selectedDate);
        const currentCycles = task.completedCycles || [];
        const nextCycles = nextDone
          ? Array.from(new Set([...currentCycles, cycleKey])).slice(-120)
          : currentCycles.filter((c) => c !== cycleKey);
        await updateDoc(storeRef, {
          sharedCompletedCycles: nextCycles,
          sharedCompletedAt: nextDone ? serverTimestamp() : null,
          sharedCompletedBy: nextDone ? actorName : null,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(storeRef, {
          sharedStatus: nextDone ? 'done' : 'pending',
          sharedCompletedAt: nextDone ? serverTimestamp() : null,
          sharedCompletedBy: nextDone ? actorName : null,
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }

    if (recurring) {
      const cycleKey = toCycleKey(selectedDate);
      const currentCycles =
        task.source === 'individual'
          ? task.completedCycles || []
          : overridesMap[task.id]?.completedCycles || [];
      const nextCycles = nextDone
        ? Array.from(new Set([...currentCycles, cycleKey])).slice(-120)
        : currentCycles.filter((c) => c !== cycleKey);

      if (task.source === 'ci' || task.source === 'group' || task.source === 'store') {
        const ref = doc(db, 'users', profile.uid, 'task_overrides', task.id);
        const existing = overridesMap[task.id];
        await setDoc(
          ref,
          {
            ...buildOverrideIdentity(task),
            status: existing?.status || 'pending',
            completedCycles: nextCycles,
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
        completedCycles: nextCycles,
        completedAt: nextDone ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    if (task.source === 'ci' || task.source === 'group' || task.source === 'store') {
      const ref = doc(db, 'users', profile.uid, 'task_overrides', task.id);
      const existing = overridesMap[task.id];
      await setDoc(
        ref,
        {
          ...buildOverrideIdentity(task),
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

  const handleReschedule = async (task: DisplayTask, newDate: Date) => {
    if (!profile) return;

    const oldBaseMs = task.baseDueDate.getTime();
    const newBaseMs = newDate.getTime();
    const newDueTs = Timestamp.fromDate(newDate);
    const shiftedReminders =
      task.reminders && task.reminders.length > 0
        ? task.reminders.map((r) => Timestamp.fromMillis(newBaseMs + (r.getTime() - oldBaseMs)))
        : [newDueTs];

    if (task.source === 'ci' || task.source === 'group' || task.source === 'store') {
      const hasAssignees = Boolean(task.assignees && task.assignees.length > 0);
      const canGlobalRescheduleAssignedStoreTask = Boolean(
        task.source === 'store' && hasAssignees && canUseAdminMode
      );
      const isGlobal =
        (task.source === 'ci' && canEditCiGlobal) ||
        (task.source === 'group' && canEditGroupGlobal) ||
        (task.source === 'store' && (canEditStoreGlobal || canGlobalRescheduleAssignedStoreTask));

      if (isGlobal) {
        const colName =
          task.source === 'store'
            ? 'store_tasks'
            : task.source === 'ci'
            ? 'ci_tasks'
            : 'group_tasks';
        const shouldNotify = Boolean(task.notifyEnabled || hasAssignees);

        await updateDoc(doc(db, colName, task.id), {
          dueDate: newDueTs,
          reminders: shouldNotify ? shiftedReminders : [],
          notifyEnabled: shouldNotify,
          updatedAt: serverTimestamp(),
        });

        // Se havia override local antigo de reagendamento no próprio usuário, limpa customDueDate para refletir a nova data global
        const existingOverride = overridesMap[task.id];
        if (existingOverride?.customDueDate) {
          updateDoc(doc(db, 'users', profile.uid, 'task_overrides', task.id), {
            customDueDate: null,
            status: existingOverride.status === 'done' ? 'done' : 'pending',
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }

        if (shouldNotify) {
          void notifyScheduleChanged();
        }

        // Quando há colaboradores citados (@apelido) em tarefa não concluída da Loja, notifica os citados sobre o novo prazo
        if (task.source === 'store' && hasAssignees && task.status !== 'done') {
          const storeCodeTarget = task.storeCode || ownStoreCode;
          const mentionsText = (task.assignees || []).map((a) => `@${a.nickname}`).join(' ');
          const formattedNewDate = new Intl.DateTimeFormat('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          }).format(newDate);
          if (storeCodeTarget) {
            dispatchWebPushToScope({
              scope: 'store',
              groupId: task.groupId || profile.groupId || '',
              storeCode: storeCodeTarget,
              assigneeEmails: (task.assignees || []).map((a) => a.email),
              title: `📅 Tarefa Reagendada • Loja ${storeCodeTarget}`,
              body: `${task.title} ${mentionsText} — Novo prazo: ${formattedNewDate}`,
              taskId: task.id,
              forceRead: task.forceRead,
              triggerLabel: 'rescheduled_assigned_store',
            }).catch(() => {});
          }
        }
        return;
      }

      const ref = doc(db, 'users', profile.uid, 'task_overrides', task.id);
      const existing = overridesMap[task.id];
      await setDoc(
        ref,
        {
          ...buildOverrideIdentity(task),
          status: 'rescheduled',
          customDueDate: newDueTs,
          ...(existing ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      return;
    }

    await updateDoc(doc(db, 'users', profile.uid, 'individual_tasks', task.id), {
      status: 'rescheduled',
      customDueDate: newDueTs,
      dueDate: newDueTs,
      reminders: task.notifyEnabled ? shiftedReminders : [],
      alarmAckAt: null,
      updatedAt: serverTimestamp(),
    });
    if (task.notifyEnabled) {
      void notifyScheduleChanged();
    }
  };

  const handleSaveTaskDraft = async (draft: TaskFormDraft) => {
    if (!profile) return;
    const dueDateObj = new Date(draft.dueDateIso);
    const dueTs = Timestamp.fromDate(dueDateObj);

    const reminderTimestamps = (draft.reminderOffsetsMin || []).map((offsetMin) =>
      Timestamp.fromDate(new Date(dueDateObj.getTime() + offsetMin * 60 * 1000))
    );
    const serializedRecurrence = serializeRecurrenceForFirestore(
      draft.recurrence,
      Boolean(draft.isPerennial)
    );

    const authorDisplay = profile.chapa
      ? `${profile.chapa} ${profile.nickname || profile.name}`
      : profile.nickname || profile.name;

    if (draft.targetTab === 'ci') {
      if (draft.id) {
        await updateDoc(doc(db, 'ci_tasks', draft.id), {
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          isPerennial: Boolean(draft.isPerennial),
          recurrence: serializedRecurrence,
          notifyEnabled: Boolean(draft.notifyEnabled),
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          sortOrder: null,
          updatedAt: serverTimestamp(),
        });
      } else {
        const createdRef = await addDoc(collection(db, 'ci_tasks'), {
          groupId: profile.groupId,
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          isPerennial: Boolean(draft.isPerennial),
          recurrence: serializedRecurrence,
          notifyEnabled: Boolean(draft.notifyEnabled),
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          createdBy: profile.uid,
          createdByName: authorDisplay,
          createdByEmail: profile.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveTab('ci');
        // Tarefas com data futura notificam SOMENTE no horário agendado (via Cloud Scheduler).
        // Apenas tarefas Perenes (sem data/horário) disparam aviso único ao publicar quando notifyEnabled = true.
        if (draft.isPerennial && draft.notifyEnabled && profile.groupId) {
          dispatchWebPushToScope({
            scope: 'ci',
            groupId: profile.groupId,
            title: `📢 Novo CI Fixo • ${profile.groupId}`,
            body: draft.title,
            taskId: createdRef.id,
            forceRead: draft.forceRead,
            triggerLabel: 'new_perennial_ci',
          }).catch(() => {});
        }
      }
      if (draft.notifyEnabled) void notifyScheduleChanged();
      return;
    }

    if (draft.targetTab === 'group') {
      if (draft.id) {
        await updateDoc(doc(db, 'group_tasks', draft.id), {
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          isPerennial: Boolean(draft.isPerennial),
          recurrence: serializedRecurrence,
          notifyEnabled: Boolean(draft.notifyEnabled),
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          sortOrder: null,
          updatedAt: serverTimestamp(),
        });
      } else {
        const createdRef = await addDoc(collection(db, 'group_tasks'), {
          groupId: profile.groupId,
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          isPerennial: Boolean(draft.isPerennial),
          recurrence: serializedRecurrence,
          notifyEnabled: Boolean(draft.notifyEnabled),
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          createdBy: profile.uid,
          createdByName: authorDisplay,
          createdByEmail: profile.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveTab('group');
        if (draft.isPerennial && draft.notifyEnabled && profile.groupId) {
          dispatchWebPushToScope({
            scope: 'group',
            groupId: profile.groupId,
            title: `📌 Aviso Fixo • ${profile.groupId}`,
            body: draft.title,
            taskId: createdRef.id,
            forceRead: draft.forceRead,
            triggerLabel: 'new_perennial_group',
          }).catch(() => {});
        }
      }
      if (draft.notifyEnabled) void notifyScheduleChanged();
      return;
    }

    if (draft.targetTab === 'store') {
      const sanitizedAssignees = (draft.assignees || []).slice(0, 3).map((a) => ({
        email: a.email.toLowerCase().trim(),
        nickname: a.nickname.trim(),
        ...(a.name ? { name: a.name.trim() } : {}),
        ...(a.chapa ? { chapa: a.chapa.trim() } : {}),
      }));
      const sanitizedAssigneeEmails = sanitizedAssignees.map((a) => a.email);
      if (draft.id) {
        await updateDoc(doc(db, 'store_tasks', draft.id), {
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          isPerennial: Boolean(draft.isPerennial),
          recurrence: serializedRecurrence,
          assignees: sanitizedAssignees,
          assigneeEmails: sanitizedAssigneeEmails,
          notifyEnabled: Boolean(draft.notifyEnabled),
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          updatedAt: serverTimestamp(),
        });
      } else {
        const targetStoreCode = ownStoreCode || activeStoreCode;
        const targetStoreName = ownStoreName || activeStoreName;
        const targetStoreGroupId = ownStoreGroupId || activeStoreGroupId || profile.groupId || '';
        const createdRef = await addDoc(collection(db, 'store_tasks'), {
          storeCode: targetStoreCode,
          storeName: targetStoreName,
          groupId: targetStoreGroupId,
          title: draft.title,
          description: draft.description,
          icon: draft.icon,
          dueDate: dueTs,
          priority: draft.priority,
          forceRead: draft.forceRead,
          isPerennial: Boolean(draft.isPerennial),
          recurrence: serializedRecurrence,
          assignees: sanitizedAssignees,
          assigneeEmails: sanitizedAssigneeEmails,
          notifyEnabled: Boolean(draft.notifyEnabled),
          reminders: reminderTimestamps,
          attachments: draft.attachments,
          createdBy: profile.uid,
          createdByName: authorDisplay,
          createdByEmail: profile.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (isMaster) {
          setMasterStoreView('store');
        }
        setActiveTab('store');
        if (draft.isPerennial && draft.notifyEnabled && targetStoreCode) {
          dispatchWebPushToScope({
            scope: 'store',
            groupId: targetStoreGroupId,
            storeCode: targetStoreCode,
            title: `🏪 Loja ${targetStoreCode} • Aviso Fixo`,
            body: draft.title,
            taskId: createdRef.id,
            forceRead: draft.forceRead,
            triggerLabel: 'new_perennial_store',
          }).catch(() => {});
        }
      }
      if (draft.notifyEnabled) void notifyScheduleChanged();
      return;
    }

    if (draft.id) {
      await updateDoc(doc(db, 'users', profile.uid, 'individual_tasks', draft.id), {
        title: draft.title,
        description: draft.description,
        icon: draft.icon,
        dueDate: dueTs,
        priority: draft.priority,
        isPerennial: Boolean(draft.isPerennial),
        recurrence: serializedRecurrence,
        notifyEnabled: Boolean(draft.notifyEnabled),
        alertMode: draft.notifyEnabled ? draft.alertMode || 'push' : 'push',
        alarmAckAt: null,
        reminders: reminderTimestamps,
        attachments: draft.attachments,
        sortOrder: null,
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
        isPerennial: Boolean(draft.isPerennial),
        recurrence: serializedRecurrence,
        notifyEnabled: Boolean(draft.notifyEnabled),
        alertMode: draft.notifyEnabled ? draft.alertMode || 'push' : 'push',
        alarmAckAt: null,
        reminders: reminderTimestamps,
        attachments: draft.attachments,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveTab('individual');
    }
    if (draft.notifyEnabled) {
      void notifyScheduleChanged();
    }
  };

  const handleDeleteTask = async (task: DisplayTask) => {
    if (!profile) return;
    if (task.source === 'ci') {
      if (!canEditCiGlobal) return;
      await deleteDoc(doc(db, 'ci_tasks', task.id));
    } else if (task.source === 'group') {
      if (!canEditGroupGlobal) return;
      await deleteDoc(doc(db, 'group_tasks', task.id));
    } else if (task.source === 'store') {
      if (!canEditStoreGlobal) return;
      await deleteDoc(doc(db, 'store_tasks', task.id));
    } else {
      await deleteDoc(doc(db, 'users', profile.uid, 'individual_tasks', task.id));
    }
    setSelectedTaskId(null);
  };

  const openBlankTaskModal = () => {
    const base = new Date(selectedDate);
    const now = new Date();
    base.setHours(Math.min(22, now.getHours() + 1), 0, 0, 0);

    let defaultTab: TaskTab = 'individual';
    if (activeTab === 'ci' && canCreateCiTask) defaultTab = 'ci';
    else if (activeTab === 'group' && canCreateGroupTask) defaultTab = 'group';
    else if (activeTab === 'store' && canCreateStoreTask) defaultTab = 'store';

    setFormDraft({
      targetTab: defaultTab,
      title: '',
      description: '',
      icon: activeTab === 'ci' ? 'Megaphone' : 'ClipboardCheck',
      dueDateIso: base.toISOString(),
      priority: 'media',
      forceRead: false,
      reminderOffsetsMin: [],
      attachments: [],
    });
    setFormOpen(true);
  };

  const handleAiParsedTask = (parsed: AiParsedTask) => {
    // 1. Destino (respeita aba extraída ou mantém a aba atual com permissão)
    let rawTarget: TaskTab = parsed.targetTab || activeTab || 'individual';
    if (parsed.destino === "CI's") rawTarget = 'ci';
    else if (parsed.destino === 'GGL') rawTarget = 'group';
    else if (parsed.destino === 'LOJA') rawTarget = 'store';
    else if (parsed.destino === 'Eu') rawTarget = 'individual';

    let tab: TaskTab = 'individual';
    if (rawTarget === 'ci' && canCreateCiTask) tab = 'ci';
    else if (rawTarget === 'group' && canCreateGroupTask) tab = 'group';
    else if (rawTarget === 'store' && canCreateStoreTask) tab = 'store';

    // 2. Prazo (se prazo === null, mantém o padrão atual do formulário: data selecionada na próxima hora cheia)
    const fallbackBase = new Date(selectedDate);
    const now = new Date();
    fallbackBase.setHours(Math.min(22, now.getHours() + 1), 0, 0, 0);

    const resolvedDueIso =
      parsed.prazo !== undefined
        ? parsed.prazo || fallbackBase.toISOString()
        : parsed.dueDate || fallbackBase.toISOString();

    // 3. Gerar notificação Push + Quando notificar
    const wantsNotify = Boolean(parsed.gerarPush ?? parsed.notifyEnabled);
    let offsets: number[] = [];
    if (wantsNotify) {
      if (parsed.quandoNotificar === '1h_antes') offsets = [-60];
      else if (parsed.quandoNotificar === 'atraso_30m') offsets = [30];
      else if (parsed.quandoNotificar === 'no_horario') offsets = [0];
      else if (parsed.reminderOffsetsMin && parsed.reminderOffsetsMin.length > 0) {
        offsets = parsed.reminderOffsetsMin;
      } else {
        offsets = [0];
      }
    }

    // 4. Recorrência extraída por IA (opcional)
    let parsedRecurrence: TaskRecurrence | null = null;
    if (
      parsed.recorrencia &&
      parsed.recorrencia.freq &&
      parsed.recorrencia.freq !== 'none'
    ) {
      parsedRecurrence = {
        freq: parsed.recorrencia.freq,
        daysOfWeek: Array.isArray(parsed.recorrencia.daysOfWeek)
          ? parsed.recorrencia.daysOfWeek.filter(
              (d) => typeof d === 'number' && d >= 0 && d <= 6
            )
          : undefined,
        dayOfMonth:
          typeof parsed.recorrencia.dayOfMonth === 'number' &&
          parsed.recorrencia.dayOfMonth >= 1 &&
          parsed.recorrencia.dayOfMonth <= 31
            ? parsed.recorrencia.dayOfMonth
            : undefined,
        endDate: null,
      };
    }

    const resolvedIsPerennial = parsedRecurrence
      ? false
      : Boolean(parsed.perene ?? parsed.isPerennial);

    setFormDraft({
      targetTab: tab,
      title: parsed.titulo || parsed.title,
      description: parsed.descricao ?? parsed.description ?? '',
      icon: parsed.icone || parsed.suggestedIcon || 'ClipboardCheck',
      dueDateIso: resolvedDueIso,
      priority: parsed.prioridade || parsed.priority || 'media',
      forceRead: Boolean(parsed.forceRead),
      isPerennial: resolvedIsPerennial,
      recurrence: parsedRecurrence,
      notifyEnabled: wantsNotify,
      alertMode: tab === 'individual' && parsed.alertMode === 'alarm' ? 'alarm' : 'push',
      reminderOffsetsMin: offsets,
      attachments: [],
    });
    setFormOpen(true);
  };

  const canReorderCurrentTab = Boolean(
    isAdminMode &&
      !activeSmartFilter &&
      visibleTasks.length > 1 &&
      ((activeTab === 'ci' && canEditCiGlobal) ||
        (activeTab === 'group' && canEditGroupGlobal) ||
        activeTab === 'individual')
  );

  const handleReorderVisibleTasks = async (fromIdx: number, toIdx: number) => {
    if (
      !profile ||
      !canReorderCurrentTab ||
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= visibleTasks.length ||
      toIdx >= visibleTasks.length
    ) {
      return;
    }

    const reordered = [...visibleTasks];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);

    try {
      const batch = writeBatch(db);
      reordered.forEach((item, idx) => {
        const orderVal = idx * 10;
        if (item.source === 'ci') {
          batch.update(doc(db, 'ci_tasks', item.id), {
            sortOrder: orderVal,
            updatedAt: serverTimestamp(),
          });
        } else if (item.source === 'group') {
          batch.update(doc(db, 'group_tasks', item.id), {
            sortOrder: orderVal,
            updatedAt: serverTimestamp(),
          });
        } else if (item.source === 'individual') {
          batch.update(doc(db, 'users', profile.uid, 'individual_tasks', item.id), {
            sortOrder: orderVal,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
    } catch (err) {
      console.error('[Reorder Tasks Error]:', err);
    }
  };

  const visibleTabsCount =
    (hasCiAccess ? 1 : 0) + (hasGroupAccess ? 1 : 0) + (hasStoreAccess ? 1 : 0) + 1;

  return (
    <div
      className={`flex-1 transition-colors duration-200 ${
        isAdminMode ? 'bg-[#FEF2F2]' : 'bg-[#F4F6F9]'
      }`}
    >
      {/* Banner discreto para ativar Notificações em 2º Plano (Android, PC e guia rápido iOS) */}
      {!pushBannerDismissed &&
        (pushStatus === 'default' || pushStatus === 'ios-needs-install') && (
          <div className="bg-blue-50 border-b border-blue-200 text-[#003399] px-3 py-1.5">
            <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-bold">
                <Bell className="w-3.5 h-3.5 shrink-0 text-[#003399]" aria-hidden="true" />
                <span className="truncate">
                  {pushBannerMsg ||
                    (pushStatus === 'ios-needs-install'
                      ? 'iPhone: toque em Compartilhar (↑) → Adicionar à Tela de Início para receber notificações.'
                      : 'Ative os alertas para receber CI\'s e tarefas mesmo com o app fechado.')}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {pushStatus === 'default' && (
                  <button
                    type="button"
                    disabled={activatingPush}
                    onClick={async () => {
                      setActivatingPush(true);
                      setPushBannerMsg('Ativando notificações...');
                      try {
                        const res = await enableNotifications();
                        if (res.ok) {
                          setPushStatus('granted');
                          setPushBannerMsg('Notificações ativadas com sucesso!');
                          setTimeout(() => setPushBannerDismissed(true), 2000);
                        } else {
                          setPushBannerMsg(
                            res.message || 'Não foi possível ativar. Verifique as permissões do navegador.'
                          );
                        }
                      } catch (err: any) {
                        setPushBannerMsg(err?.message || 'Erro ao ativar notificações.');
                      } finally {
                        setActivatingPush(false);
                      }
                    }}
                    className="px-2.5 py-0.5 rounded-md bg-[#003399] text-white text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {activatingPush ? 'Ativando...' : 'Ativar'}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Fechar aviso de notificações"
                  onClick={() => setPushBannerDismissed(true)}
                  className="p-0.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
      {/* Banner Amarelo Fixo p/ Tarefas com Confirmação de Leitura Obrigatória */}
      {pendingForceReadTasks.length > 0 && (
        <div className="bg-[#FFCC00] border-b border-amber-400 text-[#003399] px-3 py-1.5 shadow-2xs">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="text-xs font-extrabold truncate">
                Leitura Obrigatória ({pendingForceReadTasks.length}): “
                {pendingForceReadTasks[0].title}”
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                setSelectedTaskId({
                  id: pendingForceReadTasks[0].id,
                  source: pendingForceReadTasks[0].source,
                })
              }
              className="px-2.5 py-1 rounded-lg bg-[#003399] text-white text-[11px] font-extrabold shrink-0 cursor-pointer"
            >
              Dar Ciência
            </button>
          </div>
        </div>
      )}

      <main className="max-w-5xl mx-auto px-2.5 pt-2 pb-16 space-y-2">
        {/* Estrutura de 4 Abas: CI's | GGL | LOJA | Eu */}
        <div
          className={`grid ${
            visibleTabsCount === 4
              ? 'grid-cols-4'
              : visibleTabsCount === 3
              ? 'grid-cols-3'
              : visibleTabsCount === 2
              ? 'grid-cols-2'
              : 'grid-cols-1'
          } gap-0.5 sm:gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs`}
        >
          {hasCiAccess && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('ci');
                if (activeSmartFilter && activeSmartFilter.targetTab !== 'ci') {
                  setActiveSmartFilter(null);
                }
              }}
              className={`flex items-center justify-center gap-1 py-1.5 px-1 sm:px-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer min-w-0 ${
                activeTab === 'ci'
                  ? isAdminMode
                    ? 'bg-[#B91C1C] text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Megaphone className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">CI's</span>
              {ciDayPendingCount > 0 && (
                <span
                  className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[9px] sm:text-[10px] font-black shrink-0 ${
                    activeTab === 'ci'
                      ? 'bg-[#FFCC00] text-[#003399]'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {ciDayPendingCount}
                </span>
              )}
            </button>
          )}

          {hasGroupAccess && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('group');
                if (activeSmartFilter && activeSmartFilter.targetTab !== 'group') {
                  setActiveSmartFilter(null);
                }
              }}
              className={`flex items-center justify-center gap-1 py-1.5 px-1 sm:px-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer min-w-0 ${
                activeTab === 'group'
                  ? isAdminMode
                    ? 'bg-[#B91C1C] text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">GGL</span>
              {groupDayPendingCount > 0 && (
                <span
                  className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[9px] sm:text-[10px] font-black shrink-0 ${
                    activeTab === 'group'
                      ? 'bg-[#FFCC00] text-[#003399]'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {groupDayPendingCount}
                </span>
              )}
            </button>
          )}

          {hasStoreAccess && (
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'store' && isMaster) {
                  setMasterStoreView((prev) =>
                    prev === 'store'
                      ? 'visit_director'
                      : prev === 'visit_director'
                      ? 'visit_vm'
                      : 'store'
                  );
                } else {
                  setActiveTab('store');
                }
                if (activeSmartFilter && activeSmartFilter.targetTab !== 'store') {
                  setActiveSmartFilter(null);
                }
              }}
              title={
                isMaster
                  ? activeTab === 'store'
                    ? masterStoreView === 'store'
                      ? 'Toque novamente para abrir Visita • Diretor Regional'
                      : masterStoreView === 'visit_director'
                      ? 'Toque novamente para abrir Visita • VM Regional'
                      : 'Toque novamente para voltar à aba LOJA'
                    : 'Abrir aba LOJA / Diretor Regional / VM Regional'
                  : undefined
              }
              className={`flex items-center justify-center gap-1 py-1.5 px-1 sm:px-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer min-w-0 ${
                activeTab === 'store'
                  ? isVisitViewActive && activeVisitProfile === 'vm'
                    ? 'bg-pink-600 text-white shadow-2xs'
                    : isAdminMode
                    ? 'bg-[#B91C1C] text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : isVisitViewActive && activeVisitProfile === 'vm'
                  ? 'text-pink-700 hover:bg-pink-50'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Store className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">
                {!isVisitViewActive
                  ? 'LOJA'
                  : activeVisitProfile === 'vm'
                  ? 'VM Reg.'
                  : isMaster
                  ? 'Dir. Reg.'
                  : 'Visita'}
              </span>
              {isMaster && activeTab === 'store' && (
                <ArrowLeftRight className="w-3 h-3 shrink-0 opacity-80" aria-hidden="true" />
              )}
              {!isVisitViewActive && storeDayPendingCount > 0 && (
                <span
                  className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[9px] sm:text-[10px] font-black shrink-0 ${
                    activeTab === 'store'
                      ? 'bg-[#FFCC00] text-[#003399]'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {storeDayPendingCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setActiveTab('individual');
              if (activeSmartFilter && activeSmartFilter.targetTab !== 'individual') {
                setActiveSmartFilter(null);
              }
            }}
            className={`flex items-center justify-center gap-1 py-1.5 px-1 sm:px-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer min-w-0 ${
              activeTab === 'individual'
                ? 'bg-[#003399] text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <User className="hidden sm:block w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">Eu</span>
            {individualDayPendingCount > 0 && (
              <span
                className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[9px] sm:text-[10px] font-black shrink-0 ${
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

        {/* Sub-identificador do escopo ativo + Seletor de Loja para Diretor Regional / Master (modo Visita) */}
        <div className="px-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-500">
          {activeTab === 'store' && isVisitViewActive && availableStores.length > 0 ? (
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <Store className="w-3.5 h-3.5 text-[#003399] shrink-0" aria-hidden="true" />
              <label htmlFor="director-store-switcher" className="sr-only">
                Escolher loja para acompanhar
              </label>
              <select
                id="director-store-switcher"
                value={visitStoreCode}
                onChange={(e) => setSelectedStoreCode(e.target.value)}
                className="w-full max-w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-extrabold text-[#003399] focus:outline-none focus:border-[#0044CC]"
              >
                <option value="">— Selecione a loja —</option>
                {availableStores.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code} {st.name}
                    {isMaster && st.groupId ? ` (${st.groupId})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="truncate">
              {activeTab === 'ci'
                ? `Comunicados Internos (CI's) • ${profile?.groupId || ''}`
                : activeTab === 'group'
                ? `GGL: ${profile?.groupId || ''}`
                : activeTab === 'store'
                ? `Loja: ${ownStoreCode} ${ownStoreName || ''}`.trim()
                : `Eu • ${profile?.chapa ? `${profile.chapa} ` : ''}${
                    profile?.nickname || profile?.name || ''
                  }`}
            </span>
          )}
          {!(activeTab === 'store' && isVisitViewActive && !activeSmartFilter) && (
            <div className="flex items-center gap-2 shrink-0">
              {activeTab === 'store' && !activeSmartFilter && myStoreAssignedCount > 0 && (
                <div className="inline-flex items-center rounded-lg bg-white border border-slate-200 p-0.5 text-[10px] font-extrabold">
                  <button
                    type="button"
                    onClick={() => setStoreOnlyMine(false)}
                    className={`px-2 py-0.5 rounded-md cursor-pointer transition ${
                      !storeOnlyMine ? 'bg-[#003399] text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoreOnlyMine(true)}
                    className={`px-2 py-0.5 rounded-md cursor-pointer transition ${
                      storeOnlyMine ? 'bg-[#DC2626] text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Para mim ({myStoreAssignedCount})
                  </button>
                </div>
              )}
              <span>{visibleTasks.length} item(ns)</span>
            </div>
          )}
        </div>

        {/* Barra de Filtro Inteligente IA ativo */}
        {activeSmartFilter && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-blue-950 text-white text-xs">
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

        {/* Painel Exclusivo de Visita Regional (Diretor Regional / VM Regional; Master alterna entre LOJA, Dir. Regional e VM Regional) */}
        {activeTab === 'store' && isVisitViewActive && !activeSmartFilter && profile ? (
          visitStoreCode ? (
            <RegionalStoreVisitPanel
              storeCode={visitStoreCode}
              storeName={visitStoreName}
              groupId={
                availableStores.find((s) => s.code === visitStoreCode)?.groupId ||
                profile.groupId ||
                ''
              }
              profile={profile}
              visitProfileType={activeVisitProfile}
            />
          ) : (
            <div
              className={`rounded-2xl border p-6 text-center space-y-2 ${
                activeVisitProfile === 'vm'
                  ? 'bg-pink-50/70 border-pink-200'
                  : 'bg-white border-slate-200'
              }`}
            >
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                  activeVisitProfile === 'vm'
                    ? 'bg-pink-600 text-white'
                    : 'bg-[#003399] text-white'
                }`}
              >
                {activeVisitProfile === 'vm' ? 'VM REGIONAL' : 'DIRETOR REGIONAL'}
              </span>
              <p className="text-xs text-slate-600 font-medium">
                Selecione uma loja acima para registrar ou consultar visitas{' '}
                <strong>
                  {activeVisitProfile === 'vm' ? 'da VM Regional' : 'do Diretor Regional'}
                </strong>
                .
              </p>
            </div>
          )
        ) : /* Lista Compacta de Alta Densidade (~52px por linha) */
        visibleTasks.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-[#003399] flex items-center justify-center mx-auto">
              {activeSmartFilter ? (
                <CheckCircle2 className="w-5 h-5 text-[#16A34A]" aria-hidden="true" />
              ) : (
                <ClipboardList className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800">
                {activeSmartFilter
                  ? 'Nenhuma tarefa encontrada para este filtro inteligente'
                  : activeTab === 'ci'
                  ? `Nenhum Comunicado Interno (CI) na ${profile?.groupId || 'GGL'} para esta data`
                  : activeTab === 'group'
                  ? `Nenhuma atividade na ${profile?.groupId || 'GGL'} para esta data`
                  : activeTab === 'store'
                  ? `Nenhuma atividade na Loja ${activeStoreCode || ''} para esta data`
                  : 'Sua agenda pessoal (Eu) está livre nesta data'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Toque no botão + ou em IA / Voz para criar uma nova tarefa.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            {visibleTasks.map((task, idx) => (
              <TaskRow
                key={`${task.source}-${task.id}`}
                task={task}
                canComplete={canCompleteTask(task)}
                onToggleDone={handleToggleDone}
                onSelectTask={(t) => setSelectedTaskId({ id: t.id, source: t.source })}
                canReorder={canReorderCurrentTab}
                isFirst={idx === 0}
                isLast={idx === visibleTasks.length - 1}
                isDragging={draggingIdx === idx}
                onMoveUp={() => void handleReorderVisibleTasks(idx, idx - 1)}
                onMoveDown={() => void handleReorderVisibleTasks(idx, idx + 1)}
                onDragStartTask={() => setDraggingIdx(idx)}
                onDragOverTask={(e) => {
                  e.preventDefault();
                }}
                onDropTask={() => {
                  if (draggingIdx !== null && draggingIdx !== idx) {
                    void handleReorderVisibleTasks(draggingIdx, idx);
                  }
                  setDraggingIdx(null);
                }}
                onDragEndTask={() => setDraggingIdx(null)}
              />
            ))}
          </div>
        )}
      </main>

      {/* Botões Flutuantes Compactos (ocultos no Painel de Visita Regional para não sobrepor WhatsApp/E-mail) */}
      {!(activeTab === 'store' && isVisitViewActive && !activeSmartFilter) && (
      <div
        style={{ bottom: 'max(0.75rem, calc(env(safe-area-inset-bottom, 0px) + 0.5rem))' }}
        className="fixed right-3 z-20 flex items-center gap-1.5"
      >
        <button
          type="button"
          onClick={openBlankTaskModal}
          aria-label="Criar nova tarefa manualmente"
          title="Nova Tarefa Manual"
          className={`w-10 h-10 rounded-full text-white shadow-lg flex items-center justify-center transition cursor-pointer ${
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
            setAiDirectOpen(true);
          }}
          aria-label="Abrir Assistente de Inteligência Artificial para criar ou filtrar tarefas"
          className="h-10 px-3.5 rounded-full bg-[#FFCC00] hover:brightness-95 text-[#003399] font-extrabold text-xs shadow-xl flex items-center gap-1.5 border border-amber-300 transition cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>IA / Voz</span>
        </button>
      </div>
      )}

      {/* Modal Assistente IA */}
      <AiModalController
        currentTab={activeTab}
        externalRequest={aiModalRequest}
        onCloseExternal={onCloseAiModalRequest}
        directOpen={aiDirectOpenState}
        onCloseDirect={() => setAiDirectOpen(false)}
        onParsedTaskReady={handleAiParsedTask}
        onApplySmartFilter={(filter) => {
          if (filter.targetTab === 'group' && hasGroupAccess) setActiveTab('group');
          if (filter.targetTab === 'store' && hasStoreAccess) setActiveTab('store');
          if (filter.targetTab === 'individual') setActiveTab('individual');
          setActiveSmartFilter(filter);
        }}
        onOpenManualCreate={openBlankTaskModal}
      />

      {/* Gaveta de Detalhamento */}
      <TaskDetailDrawer
        task={activeSelectedTask}
        canComplete={activeSelectedTask ? canCompleteTask(activeSelectedTask) : true}
        onClose={() => setSelectedTaskId(null)}
        onConfirmRead={handleConfirmRead}
        onToggleDone={handleToggleDone}
        onReschedule={handleReschedule}
        onGoToToday={onGoToToday}
        onEditGlobalTask={
          activeSelectedTask &&
          (activeSelectedTask.source === 'individual' ||
            (activeSelectedTask.source === 'ci' && canEditCiGlobal) ||
            (activeSelectedTask.source === 'group' && canEditGroupGlobal) ||
            (activeSelectedTask.source === 'store' && canEditStoreGlobal))
            ? (t) => {
                setSelectedTaskId(null);
                setFormDraft(displayTaskToDraft(t));
                setFormOpen(true);
              }
            : undefined
        }
        onDeleteTask={
          activeSelectedTask &&
          (activeSelectedTask.source === 'individual' ||
            (activeSelectedTask.source === 'ci' && canEditCiGlobal) ||
            (activeSelectedTask.source === 'group' && canEditGroupGlobal) ||
            (activeSelectedTask.source === 'store' && canEditStoreGlobal))
            ? handleDeleteTask
            : undefined
        }
        onOpenAttachment={(att) => setActiveAttachment(att)}
      />

      {/* Modal de Confirmação / Edição de Tarefa */}
      <TaskFormModal
        open={formOpen}
        initialDraft={formDraft}
        activeStoreCode={ownStoreCode}
        onClose={() => setFormOpen(false)}
        onSave={handleSaveTaskDraft}
      />

      {/* Visualizador Instantâneo de Anexos */}
      <AttachmentViewer
        attachment={activeAttachment}
        onClose={() => setActiveAttachment(null)}
      />

      {/* Tela Cheia de Alarme / Chamada Recebida (estilo Toki — aba Eu) */}
      <IncomingCallAlarmOverlay
        alarm={activeAlarmCall}
        onAcknowledge={handleAcknowledgeAlarm}
        onDismiss={() => setActiveAlarmCall(null)}
        onSnooze={handleSnoozeAlarmTask}
        onComplete={handleToggleDone}
        onOpenTask={(t) => {
          setActiveTab(t.source);
          setSelectedTaskId({ id: t.id, source: t.source });
        }}
      />
    </div>
  );
};

interface AiModalControllerProps {
  currentTab: TaskTab;
  externalRequest: { open: boolean; mode: 'create' | 'filter' };
  onCloseExternal: () => void;
  directOpen: boolean;
  onCloseDirect: () => void;
  onParsedTaskReady: (parsed: AiParsedTask) => void;
  onApplySmartFilter: (filter: AiSmartFilter, rawQuery: string) => void;
  onOpenManualCreate: () => void;
}

const AiModalController: React.FC<AiModalControllerProps> = ({
  currentTab,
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
      currentTab={currentTab}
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
