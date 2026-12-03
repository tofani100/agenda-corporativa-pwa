export type UserRole = 'master' | 'admin' | 'user';
export type TaskPriority = 'alta' | 'media' | 'baixa';
export type TaskStatus = 'pending' | 'done' | 'rescheduled';
export type TaskTab = 'group' | 'individual';

export interface AuthorizedUser {
  email: string;
  name?: string;
  role: UserRole;
  canPostToGroup: boolean;
  groupId: string;
  active: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  photoURL: string | null;
  role: UserRole;
  canPostToGroup: boolean;
  groupId: string;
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

export interface GroupTask {
  id: string;
  groupId: string;
  title: string;
  description: string;
  icon: string;
  dueDate: Date;
  priority: TaskPriority;
  forceRead: boolean;
  reminders: Date[];
  attachments: AttachmentMeta[];
  createdBy: string;
  createdByName?: string;
  createdAt: Date;
  updatedAt?: Date | null;
}

export interface TaskOverride {
  taskId: string;
  uid?: string;
  userEmail?: string;
  userName?: string;
  groupId?: string;
  status: TaskStatus;
  customDueDate: Date | null;
  readAt: Date | null;
  completedAt: Date | null;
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
  attachments: AttachmentMeta[];
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt?: Date | null;
}

export interface DisplayTask {
  id: string;
  source: TaskTab;
  groupId?: string;
  title: string;
  description: string;
  icon: string;
  baseDueDate: Date;
  effectiveDueDate: Date;
  priority: TaskPriority;
  status: TaskStatus;
  forceRead: boolean;
  readAt: Date | null;
  completedAt: Date | null;
  reminders: Date[];
  attachments: AttachmentMeta[];
  createdBy?: string;
  createdByName?: string;
  isOverridden?: boolean;
}

export interface AiParsedTask {
  title: string;
  description: string;
  dueDate: string;
  priority: TaskPriority;
  targetTab: TaskTab;
  suggestedIcon: string;
  forceRead?: boolean;
}

export interface AiSmartFilter {
  targetTab: 'group' | 'individual' | 'all';
  priority: TaskPriority | 'all';
  status: TaskStatus | 'all';
  dateScope: 'today' | 'tomorrow' | 'overdue' | 'all';
  forceReadOnly: boolean;
  searchKeywords: string[];
  explanation: string;
}
