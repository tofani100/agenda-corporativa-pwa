import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';

interface CalendarDateTimePickerProps {
  id?: string;
  value: string; // formato YYYY-MM-DDTHH:mm
  onChange: (nextValue: string) => void;
  className?: string;
}

const WEEKDAY_SHORT_HEADERS = ['DOM.', 'SEG.', 'TER.', 'QUA.', 'QUI.', 'SEX.', 'SÁB.'];
const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAY_FULL = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];
const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseLocalDateTime(val: string): Date {
  const m = String(val || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (m) {
    return new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      0,
      0
    );
  }
  const d = val ? new Date(val) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function formatLocalDateTimeValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const CalendarDateTimePicker: React.FC<CalendarDateTimePickerProps> = ({
  id,
  value,
  onChange,
  className = '',
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);

  const committedDate = useMemo(() => parseLocalDateTime(value), [value]);

  const [draftDate, setDraftDate] = useState<Date>(committedDate);
  const [viewYear, setViewYear] = useState<number>(committedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(committedDate.getMonth());

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      const base = parseLocalDateTime(value);
      setDraftDate(base);
      setViewYear(base.getFullYear());
      setViewMonth(base.getMonth());
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, value]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => setOpen(false);
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, []);

  const today = useMemo(() => new Date(), [open]);

  // Monta grade de 42 células (6 semanas x 7 dias, iniciando no Domingo)
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstOfMonth.getDay(); // 0=Dom..6=Sáb
    const cells: Array<{ date: Date; inCurrentMonth: boolean }> = [];
    const startDayOffset = 1 - startWeekday;
    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(viewYear, viewMonth, startDayOffset + i);
      cells.push({
        date: cellDate,
        inCurrentMonth: cellDate.getMonth() === viewMonth,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handlePickDay = (dayDate: Date) => {
    const next = new Date(
      dayDate.getFullYear(),
      dayDate.getMonth(),
      dayDate.getDate(),
      draftDate.getHours(),
      draftDate.getMinutes(),
      0,
      0
    );
    setDraftDate(next);
    setViewYear(dayDate.getFullYear());
    setViewMonth(dayDate.getMonth());
  };

  const handleHourChange = (hour: number) => {
    const safeH = ((hour % 24) + 24) % 24;
    const next = new Date(draftDate);
    next.setHours(safeH);
    setDraftDate(next);
  };

  const handleMinuteChange = (minute: number) => {
    const safeM = ((minute % 60) + 60) % 60;
    const next = new Date(draftDate);
    next.setMinutes(safeM);
    setDraftDate(next);
  };

  const handleGoToday = () => {
    const now = new Date();
    const next = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      draftDate.getHours(),
      draftDate.getMinutes(),
      0,
      0
    );
    setDraftDate(next);
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
  };

  const handleConfirm = () => {
    onChange(formatLocalDateTimeValue(draftDate));
    setOpen(false);
  };

  const displayWeekday = WEEKDAY_LABELS[committedDate.getDay()];
  const displayDayMonth = `${pad2(committedDate.getDate())}/${pad2(committedDate.getMonth() + 1)}`;
  const displayTime = `${pad2(committedDate.getHours())}:${pad2(committedDate.getMinutes())}`;

  const draftSummary = `${WEEKDAY_FULL[draftDate.getDay()]}, ${pad2(draftDate.getDate())} de ${
    MONTH_NAMES[draftDate.getMonth()]
  } de ${draftDate.getFullYear()}`;

  return (
    <>
      <button
        id={id}
        type="button"
        onClick={() => setOpen(true)}
        className={`w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:border-[#0044CC] text-left flex items-center justify-between gap-1.5 transition cursor-pointer ${className}`}
      >
        <span className="text-xs font-bold text-slate-900 truncate">
          <span className="text-[#003399] font-extrabold">{displayWeekday},</span>{' '}
          {displayDayMonth}/{committedDate.getFullYear().toString().slice(-2)} · {displayTime}
        </span>
        <Calendar className="w-3.5 h-3.5 text-[#003399] shrink-0" aria-hidden="true" />
      </button>

      <dialog
        ref={dialogRef}
        onClick={(e) => {
          if (e.target === dialogRef.current) setOpen(false);
        }}
        aria-label="Selecionar data e hora no calendário"
        className="m-auto w-[92vw] max-w-sm rounded-2xl bg-white text-slate-900 p-0 shadow-2xl border border-slate-200 overflow-hidden backdrop:bg-slate-900/50"
      >
        {/* Cabeçalho com dia da semana em destaque */}
        <div className="px-4 py-3 bg-[#003399] text-white space-y-0.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#FFCC00]">
            Definir data e hora
          </p>
          <p className="text-sm font-extrabold leading-tight">{draftSummary}</p>
        </div>

        <div className="p-3.5 space-y-3.5">
          {/* Seletor de Hora e Minuto (compacto, centralizado e sem cortes) */}
          <div className="p-2.5 rounded-xl bg-[#F4F6F9] border border-slate-200 flex flex-col items-center gap-2">
            <div className="flex items-center justify-center gap-1.5 text-xs font-extrabold text-[#003399]">
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Horário</span>
            </div>

            <div className="flex items-center justify-center gap-1.5">
              <div className="flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleHourChange(draftDate.getHours() - 1)}
                  aria-label="Diminuir hora"
                  className="px-2 py-1 text-xs font-black text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  −
                </button>
                <select
                  aria-label="Hora"
                  value={draftDate.getHours()}
                  onChange={(e) => handleHourChange(Number(e.target.value))}
                  className="px-1 py-1 text-sm font-extrabold text-slate-900 bg-white focus:outline-none tabular-nums cursor-pointer"
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {pad2(h)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleHourChange(draftDate.getHours() + 1)}
                  aria-label="Aumentar hora"
                  className="px-2 py-1 text-xs font-black text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  +
                </button>
              </div>

              <span className="text-base font-black text-slate-700">:</span>

              <div className="flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleMinuteChange(draftDate.getMinutes() - 5)}
                  aria-label="Diminuir 5 minutos"
                  className="px-2 py-1 text-xs font-black text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  −
                </button>
                <select
                  aria-label="Minuto"
                  value={draftDate.getMinutes()}
                  onChange={(e) => handleMinuteChange(Number(e.target.value))}
                  className="px-1 py-1 text-sm font-extrabold text-slate-900 bg-white focus:outline-none tabular-nums cursor-pointer"
                >
                  {Array.from({ length: 60 }, (_, m) => (
                    <option key={m} value={m}>
                      {pad2(m)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleMinuteChange(draftDate.getMinutes() + 5)}
                  aria-label="Aumentar 5 minutos"
                  className="px-2 py-1 text-xs font-black text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {/* Grade Mensal do Calendário com DOM. SEG. TER. QUA. QUI. SEX. SÁB. */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Mês anterior"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-2">
                <span className="text-sm font-extrabold text-slate-900 capitalize">
                  {MONTH_NAMES[viewMonth]} de {viewYear}
                </span>
                <button
                  type="button"
                  onClick={handleGoToday}
                  className="px-2 py-0.5 rounded-full bg-blue-50 hover:bg-blue-100 text-[10px] font-extrabold text-[#003399] cursor-pointer"
                >
                  Hoje
                </button>
              </div>

              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Próximo mês"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Cabeçalho dos dias da semana */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAY_SHORT_HEADERS.map((label, idx) => (
                <div
                  key={label}
                  className={`py-1 text-[10px] font-black tracking-tight ${
                    idx === 0 ? 'text-[#0044CC]' : 'text-slate-500'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Dias do mês */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {calendarCells.map(({ date, inCurrentMonth }) => {
                const selected = isSameDay(date, draftDate);
                const isTodayCell = isSameDay(date, today);
                const isSunday = date.getDay() === 0;
                return (
                  <button
                    key={date.toISOString()}
                    type="button"
                    onClick={() => handlePickDay(date)}
                    className={`h-9 w-9 mx-auto rounded-full text-xs font-bold flex items-center justify-center transition cursor-pointer ${
                      selected
                        ? 'bg-[#003399] text-white font-extrabold ring-2 ring-[#FFCC00] shadow-xs'
                        : isTodayCell
                        ? 'ring-2 ring-[#003399]/60 text-[#003399] font-extrabold bg-blue-50/70'
                        : inCurrentMonth
                        ? isSunday
                          ? 'text-[#0044CC] hover:bg-blue-50'
                          : 'text-slate-800 hover:bg-slate-100'
                        : 'text-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {date.getDate()}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Rodapé Cancelar / OK */}
        <div className="px-4 py-2.5 bg-[#F4F6F9] border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-5 py-2 rounded-xl bg-[#003399] hover:bg-[#0044CC] text-white text-xs font-extrabold shadow-xs cursor-pointer"
          >
            OK
          </button>
        </div>
      </dialog>
    </>
  );
};
