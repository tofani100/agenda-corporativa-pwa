import { RecurrenceFreq, TaskRecurrence } from '../types';

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function toCycleKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function startOfDayMs(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function isRecurringTask(recurrence?: TaskRecurrence | null): boolean {
  return Boolean(recurrence && recurrence.freq && recurrence.freq !== 'none');
}

/**
 * Converte objeto bruto vindo do Firestore em TaskRecurrence tipado.
 */
export function parseRecurrenceFromFirestore(raw: any): TaskRecurrence | null {
  if (!raw || typeof raw !== 'object') return null;
  const freq = String(raw.freq || 'none') as RecurrenceFreq;
  if (!['daily', 'weekdays', 'weekly', 'monthly'].includes(freq)) return null;
  const daysOfWeek: number[] | undefined = Array.isArray(raw.daysOfWeek)
    ? raw.daysOfWeek
        .map((n: unknown) => Number(n))
        .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6)
    : undefined;
  const dayOfMonth =
    typeof raw.dayOfMonth === 'number' && raw.dayOfMonth >= 1 && raw.dayOfMonth <= 31
      ? Math.floor(raw.dayOfMonth)
      : undefined;
  let endDate: Date | null = null;
  if (raw.endDate?.toDate) {
    endDate = raw.endDate.toDate();
  } else if (typeof raw.endDate === 'string' && raw.endDate) {
    const parsed = new Date(raw.endDate);
    if (!Number.isNaN(parsed.getTime())) endDate = parsed;
  } else if (raw.endDate instanceof Date) {
    endDate = raw.endDate;
  }
  return {
    freq,
    ...(daysOfWeek && daysOfWeek.length > 0 ? { daysOfWeek: Array.from(new Set(daysOfWeek)).sort() } : {}),
    ...(dayOfMonth ? { dayOfMonth } : {}),
    endDate,
  };
}

/**
 * Verifica se uma tarefa recorrente (iniciada em baseDueDate) ocorre no dia targetDate.
 */
export function doesRecurrenceMatchDate(
  baseDueDate: Date,
  recurrence: TaskRecurrence,
  targetDate: Date
): boolean {
  if (!isRecurringTask(recurrence)) return false;

  const targetStart = startOfDayMs(targetDate);
  const baseStart = startOfDayMs(baseDueDate);
  if (targetStart < baseStart) return false;

  if (recurrence.endDate) {
    const endStart = startOfDayMs(recurrence.endDate);
    if (targetStart > endStart) return false;
  }

  const dow = targetDate.getDay(); // 0=Dom..6=Sáb

  switch (recurrence.freq) {
    case 'daily':
      return true;
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'weekly': {
      const allowed =
        recurrence.daysOfWeek && recurrence.daysOfWeek.length > 0
          ? recurrence.daysOfWeek
          : [baseDueDate.getDay()];
      return allowed.includes(dow);
    }
    case 'monthly': {
      const desiredDay = recurrence.dayOfMonth || baseDueDate.getDate();
      // Se desiredDay=31 e o mês tem 30 dias (ou 28 em fev), dispara no último dia do mês
      const lastDayOfMonth = new Date(
        targetDate.getFullYear(),
        targetDate.getMonth() + 1,
        0
      ).getDate();
      const effectiveDay = Math.min(desiredDay, lastDayOfMonth);
      return targetDate.getDate() === effectiveDay;
    }
    default:
      return false;
  }
}

/**
 * Projeta o horário (HH:mm) original da tarefa para o dia targetDate.
 */
export function projectTimeToDate(baseDueDate: Date, targetDate: Date): Date {
  return new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
    baseDueDate.getHours(),
    baseDueDate.getMinutes(),
    0,
    0
  );
}

/**
 * Rótulo curto para exibir nos cards e no cabeçalho de detalhes.
 */
export function formatRecurrenceBadge(
  recurrence?: TaskRecurrence | null,
  baseDueDate?: Date
): string {
  if (!recurrence || recurrence.freq === 'none') return '';
  switch (recurrence.freq) {
    case 'daily':
      return 'Diária';
    case 'weekdays':
      return 'Seg–Sex';
    case 'weekly': {
      const days =
        recurrence.daysOfWeek && recurrence.daysOfWeek.length > 0
          ? recurrence.daysOfWeek
          : baseDueDate
          ? [baseDueDate.getDay()]
          : [];
      if (days.length === 7) return 'Diária';
      if (days.length === 0) return 'Semanal';
      return days.map((d) => WEEKDAY_SHORT[d]).join('/');
    }
    case 'monthly': {
      const dom = recurrence.dayOfMonth || baseDueDate?.getDate() || 1;
      return `Dia ${dom}/mês`;
    }
    default:
      return '';
  }
}
