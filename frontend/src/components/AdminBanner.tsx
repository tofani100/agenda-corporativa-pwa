import React from 'react';
import { AlertOctagon } from 'lucide-react';
import { useAdminMode } from '../contexts/AdminModeContext';

export const AdminBanner: React.FC = () => {
  const { isAdminMode } = useAdminMode();

  if (!isAdminMode) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-40 w-full h-7 bg-[#991B1B] border-b border-red-400/50 text-white px-2.5 flex items-center justify-center gap-1.5 text-[11px] font-extrabold tracking-wide shadow-2xs safe-top"
    >
      <AlertOctagon className="w-3.5 h-3.5 text-[#FFCC00] shrink-0" aria-hidden="true" />
      <span className="truncate whitespace-nowrap">
        MODO ADMIN ATIVO — Alterações impactam todo o grupo
      </span>
    </div>
  );
};
