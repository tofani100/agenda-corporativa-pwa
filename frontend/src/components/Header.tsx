import React, { useEffect, useRef, useState } from 'react';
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
  Building2,
  Store,
  CheckCircle2,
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
  pendingRequestsCount?: number;
  notificationsEnabled: boolean;
  onEnableNotifications: () => Promise<{ ok: boolean; message?: string }>;
  onTestNotifications?: () => Promise<{ ok: boolean; message: string }>;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getInitials(nickname?: string, name?: string, email?: string): string {
  const src = (nickname || name || email || 'U').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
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
  pendingRequestsCount = 0,
  notificationsEnabled,
  onEnableNotifications,
  onTestNotifications,
}) => {
  const { profile, logout } = useAuth();
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const {
    isAdminMode,
    canUseAdminMode,
    isMaster,
    isRegionalDirector,
    canManageApprovals,
    toggleAdminMode,
  } = useAdminMode();
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const isToday = isSameDay(selectedDate, new Date());

  const formattedDate = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  })
    .format(selectedDate)
    .replace(/\./g, '');

  const dateInputValue = `${selectedDate.getFullYear()}-${String(
    selectedDate.getMonth() + 1
  ).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`;

  const displayShortName =
    profile?.nickname || profile?.name?.split(' ')[0] || 'Usuário';
  const initials = getInitials(profile?.nickname, profile?.name, profile?.email);
  const storeBadge = profile?.storeCode
    ? `${profile.storeCode} ${profile.storeName}`.trim()
    : '';

  return (
    <header
      className={`sticky ${
        isAdminMode ? 'top-[28px]' : 'top-0'
      } z-30 w-full text-white shadow-sm transition-colors duration-200 ${
        isAdminMode ? 'bg-[#B91C1C]' : 'bg-[#003399] safe-top'
      }`}
    >
      <div className="max-w-5xl mx-auto px-2.5 py-1.5 flex flex-col gap-1">
        {/* Linha 1 Ultra-Compacta (~34px) */}
        <div className="flex items-center justify-between gap-2 h-8">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="hidden sm:flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-[#FFCC00] text-[#003399] font-black text-xs flex items-center justify-center shrink-0">
                P
              </div>
              <span className="font-extrabold text-sm tracking-tight whitespace-nowrap truncate">
                Agenda Pernambucanas
              </span>
            </div>
            {(storeBadge || profile?.groupId) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/10 text-[11px] font-medium text-white/90 whitespace-nowrap truncate">
                {storeBadge || profile?.groupId}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAiSearch}
              aria-label="Buscar ou filtrar tarefas com IA"
              title="Busca / IA"
              className={`h-7 px-2 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                isAdminMode
                  ? 'bg-red-900/80 hover:bg-red-900 border border-red-400/40'
                  : 'bg-[#0044CC] hover:bg-blue-600 border border-white/15'
              }`}
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <Sparkles className="w-3 h-3 text-[#FFCC00]" aria-hidden="true" />
              <span className="hidden md:inline">Busca / IA</span>
            </button>

            {canUseAdminMode && (
              <label
                htmlFor="admin-mode-switch"
                className={`h-7 px-2 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer select-none border transition whitespace-nowrap ${
                  isAdminMode
                    ? 'bg-[#FFCC00] text-[#991B1B] border-yellow-300'
                    : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Admin</span>
                <input
                  id="admin-mode-switch"
                  type="checkbox"
                  {...({ switch: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  checked={isAdminMode}
                  onChange={toggleAdminMode}
                  className="w-3.5 h-3.5 accent-red-700"
                />
              </label>
            )}

            {/* Avatar Profissional com Chapa, Nome, Apelido, Loja e Grupo no menu */}
            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label={`Perfil de ${profile?.name || 'usuário'}`}
                aria-expanded={menuOpen}
                className="relative h-7 pl-1 pr-1.5 sm:pr-2 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 flex items-center gap-1.5 transition cursor-pointer"
              >
                {canManageApprovals && pendingRequestsCount > 0 && (
                  <span
                    title={`${pendingRequestsCount} solicitação(ões) pendente(s)`}
                    className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#FFCC00] text-[#003399] text-[10px] font-black flex items-center justify-center shadow-xs"
                  >
                    {pendingRequestsCount}
                  </span>
                )}
                {profile?.photoURL ? (
                  <img
                    src={profile.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-[#FFCC00] text-[#003399] text-[10px] font-black flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                )}
                <span className="hidden sm:inline text-xs font-bold max-w-[110px] truncate whitespace-nowrap">
                  {displayShortName}
                </span>
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1.5 w-72 rounded-xl bg-white text-slate-900 shadow-xl border border-slate-200 py-2 z-50">
                  <div className="px-3.5 py-2 border-b border-slate-100">
                    <div className="flex items-center gap-1.5">
                      {profile?.chapa && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-[#003399] text-white font-mono text-[10px] font-bold">
                          {profile.chapa}
                        </span>
                      )}
                      <p className="text-xs font-extrabold text-slate-900 truncate">
                        {profile?.nickname || profile?.name}
                      </p>
                    </div>
                    {profile?.nickname && (
                      <p className="text-[11px] font-medium text-slate-600 truncate mt-0.5">
                        {profile.name}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 truncate">{profile?.email}</p>

                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {storeBadge && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[10px] font-bold">
                          <Store className="w-3 h-3 text-[#003399]" aria-hidden="true" />
                          {storeBadge}
                        </span>
                      )}
                      {profile?.hasGroupAccess && profile?.groupId && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-[#003399] text-[10px] font-bold">
                          <Building2 className="w-3 h-3" aria-hidden="true" />
                          {profile.groupId}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 text-[10px] font-bold">
                        {profile?.jobTitle || profile?.role?.toUpperCase()}
                      </span>
                    </div>
                  </div>

                  <div className="py-1">
                    {canManageApprovals && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onToggleMasterPanel();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                      >
                        <Users className="w-4 h-4 text-[#003399]" aria-hidden="true" />
                        <span className="flex-1">
                          {activeView === 'master'
                            ? 'Voltar para Agenda'
                            : isMaster
                            ? 'Painel Master (GGLs, Lojas e Equipe)'
                            : isRegionalDirector
                            ? `Aprovações e Equipe (${profile?.groupId || 'GGL'})`
                            : `Aprovações e Equipe (Loja ${profile?.storeCode || ''})`}
                        </span>
                        {pendingRequestsCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#FFCC00] text-[#003399] text-[10px] font-black">
                            {pendingRequestsCount}
                          </span>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={async () => {
                        setPushFeedback(null);
                        if (notificationsEnabled && onTestNotifications) {
                          setPushFeedback('Enviando teste...');
                          const res = await onTestNotifications();
                          setPushFeedback(res.message);
                        } else {
                          const res = await onEnableNotifications();
                          if (res.ok) {
                            setPushFeedback('Alertas Push ativados neste dispositivo!');
                          } else if (res.message) {
                            setPushFeedback(res.message);
                          }
                        }
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                    >
                      {notificationsEnabled ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
                          <span>Alertas Push Ativos (Testar)</span>
                        </>
                      ) : (
                        <>
                          <Bell className="w-4 h-4 text-[#EA580C] shrink-0" aria-hidden="true" />
                          <span>Ativar Alertas em 2º Plano</span>
                        </>
                      )}
                    </button>
                    {pushFeedback && (
                      <p className="px-3.5 pb-1.5 text-[11px] font-semibold text-[#003399] leading-snug">
                        {pushFeedback}
                      </p>
                    )}
                  </div>

                  <div className="border-t border-slate-100 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        logout();
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-bold text-[#B91C1C] hover:bg-red-50 flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                      <span>Sair da Conta</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Linha 2 Ultra-Compacta (~30px) */}
        {activeView === 'dashboard' && (
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/15 h-7">
            <div className="flex items-center gap-0.5 min-w-0">
              <button
                type="button"
                onClick={onPrevDay}
                aria-label="Dia anterior"
                className="p-1 rounded-md hover:bg-white/15 active:bg-white/25 transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>

              <label
                htmlFor="header-date-picker"
                className="relative inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-white/15 text-xs font-bold capitalize cursor-pointer whitespace-nowrap"
              >
                <Calendar className="w-3.5 h-3.5 text-[#FFCC00] shrink-0" aria-hidden="true" />
                <span>{formattedDate}</span>
                {isToday && (
                  <span className="text-[9px] uppercase font-black px-1.5 py-0.2 rounded-sm bg-[#FFCC00] text-[#003399]">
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
                className="p-1 rounded-md hover:bg-white/15 active:bg-white/25 transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={onToday}
              className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold tracking-wide transition shrink-0 cursor-pointer whitespace-nowrap ${
                isToday
                  ? 'bg-white/15 text-white/90 hover:bg-white/25'
                  : 'bg-[#FFCC00] text-[#003399] shadow-2xs hover:brightness-105'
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
