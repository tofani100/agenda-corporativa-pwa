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
      className="sticky top-0 z-40 w-full bg-[#991B1B] border-b border-red-400/50 text-white px-3 py-1.5 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold tracking-wide shadow-sm safe-top"
    >
      <AlertOctagon className="w-4 h-4 text-[#FFCC00] shrink-0" aria-hidden="true" />
      <span className="text-center">
        MODO ADMINISTRADOR ATIVO — Alterações impactam todo o grupo
      </span>
    </div>
  );
};
