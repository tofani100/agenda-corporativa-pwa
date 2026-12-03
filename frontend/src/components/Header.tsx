import React, { useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Sparkles,
  ShieldAlert,
  Users,
  Bell,
  LogOut,
  Search,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAdminMode } from '../contexts/AdminModeContext';

interface HeaderProps {
  selectedDate: Date;
  onPrevDay: () => void;
  onNextDay: () => void;
  onToday: () => void;
  onSelectDate: (date: Date) => void;
  onOpenAiSearch: () => void;
  activeView: 'dashboard' | 'master';
  onToggleMasterPanel: () => void;
  notificationsEnabled: boolean;
  onEnableNotifications: () => void;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const Header: React.FC<HeaderProps> = ({
  selectedDate,
  onPrevDay,
  onNextDay,
  onToday,
  onSelectDate,
  onOpenAiSearch,
  activeView,
  onToggleMasterPanel,
  notificationsEnabled,
  onEnableNotifications,
}) => {
  const { profile, logout } = useAuth();
  const { isAdminMode, canUseAdminMode, isMaster, toggleAdminMode } = useAdminMode();

  // Carrega polyfill leve de switch apenas se necessário e disponível
  useEffect(() => {
    // O controle <input type="checkbox" switch> degrada graciosamente com estilização nativa
  }, []);

  const isToday = isSameDay(selectedDate, new Date());

  const formattedDate = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  })
    .format(selectedDate)
    .replace('.', '');

  const dateInputValue = `${selectedDate.getFullYear()}-${String(
    selectedDate.getMonth() + 1
  ).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`;

  return (
    <header
      className={`sticky ${
        isAdminMode ? 'top-[33px]' : 'top-0'
      } z-30 w-full text-white shadow-md transition-colors duration-200 ${
        isAdminMode ? 'bg-[#B91C1C]' : 'bg-[#003399] safe-top'
      }`}
    >
      <div className="max-w-5xl mx-auto px-3 pt-2 pb-1.5 flex flex-col gap-2">
        {/* Linha 1: Marca Pernambucanas + Ações Rápidas + Switch Modo Admin */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#FFCC00] text-[#003399] font-black text-sm flex items-center justify-center shrink-0 shadow-xs">
              P
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm sm:text-base tracking-tight truncate">
                  Agenda Pernambucanas
                </span>
              </div>
              <p className="text-[11px] text-white/80 truncate">
                {profile?.groupId || 'pernambucanas_loja_01'} • {profile?.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Botão Busca / IA */}
            <button
              type="button"
              onClick={onOpenAiSearch}
              aria-label="Buscar ou filtrar tarefas com Inteligência Artificial"
              title="Busca / IA"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                isAdminMode
                  ? 'bg-red-900/70 hover:bg-red-900 text-white border border-red-400/40'
                  : 'bg-[#0044CC] hover:bg-blue-600 text-white border border-white/15'
              }`}
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <Sparkles className="w-3.5 h-3.5 text-[#FFCC00]" aria-hidden="true" />
              <span className="hidden sm:inline">Busca / IA</span>
            </button>

            {/* Botão Alertas Push FCM */}
            {!notificationsEnabled && (
              <button
                type="button"
                onClick={onEnableNotifications}
                aria-label="Ativar notificações push de lembretes"
                title="Ativar Lembretes Push"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFCC00] transition cursor-pointer"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            {/* Painel Gestor Master (Whitelist) */}
            {isMaster && (
              <button
                type="button"
                onClick={onToggleMasterPanel}
                aria-label="Gerenciar Whitelist de Usuários (Painel Master)"
                title="Painel Master (Whitelist)"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeView === 'master'
                    ? 'bg-[#FFCC00] text-[#003399]'
                    : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Whitelist</span>
              </button>
            )}

            {/* Switch Modo Admin (exclusivo para admin e master) */}
            {canUseAdminMode && (
              <label
                htmlFor="admin-mode-switch"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer select-none border transition ${
                  isAdminMode
                    ? 'bg-[#FFCC00] text-[#991B1B] border-yellow-300 shadow-xs'
                    : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Modo Admin</span>
                <span className="sm:hidden">Admin</span>
                <input
                  id="admin-mode-switch"
                  type="checkbox"
                  {...({ switch: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  checked={isAdminMode}
                  onChange={toggleAdminMode}
                  className="w-3.5 h-3.5 rounded-xs accent-red-700"
                />
              </label>
            )}

            {/* Sair */}
            <button
              type="button"
              onClick={logout}
              aria-label="Sair da conta"
              title="Sair"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Linha 2: Seletor de Data Compacto + Botão Fixo "Hoje" */}
        {activeView === 'dashboard' && (
          <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-white/15">
            <div className="flex items-center gap-1 flex-1 min-w-0">
              <button
                type="button"
                onClick={onPrevDay}
                aria-label="Dia anterior"
                className="p-1.5 rounded-lg hover:bg-white/15 active:bg-white/25 transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>

              <label
                htmlFor="header-date-picker"
                className="relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-semibold capitalize cursor-pointer truncate"
              >
                <Calendar className="w-3.5 h-3.5 text-[#FFCC00] shrink-0" aria-hidden="true" />
                <span className="truncate">{formattedDate}</span>
                {isToday && (
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded-sm bg-[#FFCC00] text-[#003399]">
                    Hoje
                  </span>
                )}
                <input
                  id="header-date-picker"
                  type="date"
                  value={dateInputValue}
                  onChange={(e) => {
                    if (e.target.value) {
                      const [y, m, d] = e.target.value.split('-').map(Number);
                      onSelectDate(new Date(y, m - 1, d, 12, 0, 0));
                    }
                  }}
                  aria-label="Selecionar data específica"
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                onClick={onNextDay}
                aria-label="Próximo dia"
                className="p-1.5 rounded-lg hover:bg-white/15 active:bg-white/25 transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Botão Fixo "Hoje" — retorna instantaneamente ao dia atual */}
            <button
              type="button"
              onClick={onToday}
              className={`px-3 py-1 rounded-lg text-xs font-extrabold tracking-wide transition shrink-0 cursor-pointer ${
                isToday
                  ? 'bg-white/15 text-white/90 hover:bg-white/25'
                  : 'bg-[#FFCC00] text-[#003399] shadow-xs hover:brightness-105'
              }`}
            >
              Hoje
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
