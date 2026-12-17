export type UserRole = 'master' | 'admin' | 'user';
export type TaskPriority = 'alta' | 'media' | 'baixa';
export type TaskStatus = 'pending' | 'done' | 'rescheduled';
export type TaskTab = 'ci' | 'group' | 'store' | 'individual';
export type AlertMode = 'push' | 'alarm' | 'call';
export type RecurrenceFreq = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface TaskRecurrence {
  freq: RecurrenceFreq;
  daysOfWeek?: number[]; // 0=Dom..6=Sáb (para 'weekly')
  dayOfMonth?: number;   // 1..31 (para 'monthly')
  endDate?: Date | null; // opcional
}

export type JobTitle =
  | 'Assessor de Clientes'
  | 'Líder'
  | 'Supervisor'
  | 'Gerente'
  | 'VM - Regional'
  | 'Diretor Regional';

export const JOB_TITLE_OPTIONS: JobTitle[] = [
  'Assessor de Clientes',
  'Líder',
  'Supervisor',
  'Gerente',
  'VM - Regional',
  'Diretor Regional',
];

export function isRegionalJobTitle(title?: string | null): boolean {
  return title === 'Diretor Regional' || title === 'VM - Regional';
}

export interface CorporateGroup {
  id: string;
  name: string;        // ex: "GGL 04"
  description?: string;
  active: boolean;
  createdAt?: Date | null;
}

export interface StoreUnit {
  code: string;        // ex: "730"
  name: string;        // ex: "São José dos Pinhais"
  groupId: string;     // ex: "GGL 04"
  active: boolean;
  createdAt?: Date | null;
}

export interface AccessRequest {
  email: string;
  uid?: string;
  name: string;
  chapa: string;
  nickname: string;
  jobTitle?: JobTitle | string;
  requestedGroupId: string;
  requestedStoreCode: string;
  requestedStoreName: string;
  requestedStore: string;
  isRegionalOnly: boolean;
  submitted?: boolean;
  photoURL: string | null;
  status: 'pending';
  requestedAt?: Date | null;
  updatedAt?: Date | null;
}

export interface AuthorizedUser {
  email: string;
  chapa?: string;          // código de 6 dígitos ex: "132702"
  name?: string;           // Nome completo ex: "Marcos Rogério Tofani"
  nickname?: string;       // Apelido opcional ex: "Tofani"
  jobTitle?: JobTitle | string; // Cargo corporativo
  role: UserRole;
  groupId: string;         // ex: "GGL 04"
  hasGroupAccess: boolean; // Somente selecionados pelo Gestor Master acessam o GGL
  canPostToGroup: boolean;
  storeCode: string;       // ex: "730"
  storeName: string;       // ex: "São José dos Pinhais"
  canPostToStore: boolean;
  active: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface UserProfile {
  uid: string;
  chapa: string;
  name: string;
  nickname: string;
  jobTitle: string;
  email: string;
  photoURL: string | null;
  role: UserRole;
  groupId: string;
  hasGroupAccess: boolean;
  canPostToGroup: boolean;
  storeCode: string;
  storeName: string;
  canPostToStore: boolean;
  fcmTokens: string[];
  updatedAt?: Date | null;
}

export interface AttachmentMeta {
  name: string;
  type: string;
  url: string;
  thumbUrl: string | null;
  size: number;
}

export interface TaskAssignee {
  email: string;
  nickname: string;
  name?: string;
  chapa?: string;
}

export interface SharedTask {
  id: string;
  groupId?: string;
  storeCode?: string;
  storeName?: string;
  title: string;
  description: string;
  icon: string;
  dueDate: Date;
  priority: TaskPriority;
  forceRead: boolean;
  isPerennial?: boolean;
  notifyEnabled?: boolean;
  alertMode?: AlertMode;
  sortOrder?: number | null;
  recurrence?: TaskRecurrence | null;
  assignees?: TaskAssignee[];
  assigneeEmails?: string[];
  sharedStatus?: 'pending' | 'done';
  sharedCompletedCycles?: string[];
  sharedCompletedAt?: Date | null;
  sharedCompletedBy?: string | null;
  reminders: Date[];
  attachments: AttachmentMeta[];
  createdBy: string;
  createdByName?: string;
  createdByEmail?: string;
  createdAt: Date;
  updatedAt?: Date | null;
}

export type CiTask = SharedTask;
export type GroupTask = SharedTask;
export type StoreTask = SharedTask;

export interface TaskOverride {
  taskId: string;
  scope?: 'ci' | 'group' | 'store';
  uid?: string;
  userChapa?: string;
  userEmail?: string;
  userName?: string;
  groupId?: string;
  storeCode?: string;
  status: TaskStatus;
  customDueDate: Date | null;
  readAt: Date | null;
  completedAt: Date | null;
  completedCycles?: string[];
  updatedAt?: Date | null;
}

export interface IndividualTask {
  id: string;
  title: string;
  description: string;
  icon: string;
  dueDate: Date;
  customDueDate?: Date | null;
  priority: TaskPriority;
  status: TaskStatus;
  isPerennial?: boolean;
  notifyEnabled?: boolean;
  alertMode?: AlertMode;
  sortOrder?: number | null;
  recurrence?: TaskRecurrence | null;
  completedCycles?: string[];
  reminders?: Date[];
  attachments: AttachmentMeta[];
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt?: Date | null;
}

export interface DisplayTask {
  id: string;
  source: TaskTab;
  groupId?: string;
  storeCode?: string;
  storeName?: string;
  title: string;
  description: string;
  icon: string;
  baseDueDate: Date;
  effectiveDueDate: Date;
  priority: TaskPriority;
  status: TaskStatus;
  forceRead: boolean;
  isPerennial?: boolean;
  notifyEnabled?: boolean;
  alertMode?: AlertMode;
  sortOrder?: number | null;
  recurrence?: TaskRecurrence | null;
  completedCycles?: string[];
  assignees?: TaskAssignee[];
  sharedCompletedBy?: string | null;
  readAt: Date | null;
  completedAt: Date | null;
  reminders: Date[];
  attachments: AttachmentMeta[];
  createdBy?: string;
  createdByName?: string;
  createdByEmail?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  isOverridden?: boolean;
}

export type QuandoNotificar = 'no_horario' | '1h_antes' | 'atraso_30m';

export interface AiParsedTask {
  // Campos canônicos do contrato JSON estruturado
  titulo?: string;
  descricao?: string;
  prazo?: string | null;
  gerarPush?: boolean;
  quandoNotificar?: QuandoNotificar;
  prioridade?: TaskPriority;
  perene?: boolean;
  recorrencia?: TaskRecurrence | null;
  destino?: "CI's" | 'GGL' | 'LOJA' | 'Eu';
  icone?: string;
  // Campos internos normalizados
  title: string;
  description: string;
  dueDate: string;
  hasExplicitDueDate?: boolean;
  priority: TaskPriority;
  isPerennial?: boolean;
  targetTab: TaskTab;
  suggestedIcon: string;
  forceRead?: boolean;
  notifyEnabled?: boolean;
  alertMode?: AlertMode;
  reminderOffsetsMin?: number[];
}

export interface AiSmartFilter {
  targetTab: TaskTab | 'all';
  priority: TaskPriority | 'all';
  status: TaskStatus | 'all';
  dateScope: 'today' | 'tomorrow' | 'overdue' | 'all';
  forceReadOnly: boolean;
  searchKeywords: string[];
  explanation: string;
}

export type StructuralChecklistStatus = '' | 'ok' | 'atencao' | 'critico';

export interface StructuralChecklistItem {
  id: string;
  question: string;
  answer: string;
  status: StructuralChecklistStatus;
}

export interface VisitCommitmentItem {
  id: string;
  text: string;
  done: boolean;
  createdAt: string; // ISO string
  doneAt: string | null;
}

export type VisitProfileType = 'director' | 'vm';

export interface StoreVisit {
  id: string;
  storeCode: string;
  storeName: string;
  groupId: string;
  visitProfileType?: VisitProfileType;
  visitDate: Date;
  freeNotes: string;
  structuralChecklist: StructuralChecklistItem[];
  commitments: VisitCommitmentItem[];
  createdBy: string;
  createdByName: string;
  createdByEmail: string;
  createdAt: Date;
  updatedAt?: Date | null;
}
