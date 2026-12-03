import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

interface AdminModeContextValue {
  isAdminMode: boolean;
  canUseAdminMode: boolean;
  isMaster: boolean;
  canCreateGroupTask: boolean;
  canEditGroupGlobal: boolean;
  canDemandForceReadAndInsistentReminders: boolean;
  toggleAdminMode: () => void;
  setAdminMode: (active: boolean) => void;
}

const AdminModeContext = createContext<AdminModeContextValue | undefined>(undefined);

export const AdminModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile } = useAuth();
  const [isAdminMode, setIsAdminMode] = useState<boolean>(false);

  const isMaster = profile?.role === 'master';
  const canUseAdminMode = profile?.role === 'admin' || profile?.role === 'master';

  useEffect(() => {
    if (!canUseAdminMode && isAdminMode) {
      setIsAdminMode(false);
    }
  }, [canUseAdminMode, isAdminMode]);

  // Atualiza barra superior do navegador / PWA iOS & Android em tempo real (#B91C1C vs #003399)
  useEffect(() => {
    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', isAdminMode ? '#B91C1C' : '#003399');
    }
  }, [isAdminMode]);

  // Matriz de Permissões (PRD 3.2):
  // - Criar tarefa do Grupo: Master (Sim), Admin em Modo Admin (Sim), Usuário c/ canPostToGroup (Apenas criar)
  const canCreateGroupTask = Boolean(
    isMaster ||
      (profile?.role === 'admin' && isAdminMode) ||
      profile?.canPostToGroup === true
  );

  // - Editar/excluir globalmente tarefa do Grupo (em vez de gravar apenas em task_overrides):
  //   Somente quando Modo Admin está ATIVO (por Admin ou Master)
  const canEditGroupGlobal = Boolean(canUseAdminMode && isAdminMode);

  // - Enviar lembretes insistentes / exigir "Ciente": Master ou Admin em Modo Admin
  const canDemandForceReadAndInsistentReminders = Boolean(
    isMaster || (profile?.role === 'admin' && isAdminMode)
  );

  return (
    <AdminModeContext.Provider
      value={{
        isAdminMode: canUseAdminMode ? isAdminMode : false,
        canUseAdminMode,
        isMaster,
        canCreateGroupTask,
        canEditGroupGlobal,
        canDemandForceReadAndInsistentReminders,
        toggleAdminMode: () => {
          if (canUseAdminMode) setIsAdminMode((prev) => !prev);
        },
        setAdminMode: (active: boolean) => {
          if (canUseAdminMode) setIsAdminMode(active);
        },
      }}
    >
      {children}
    </AdminModeContext.Provider>
  );
};

export function useAdminMode(): AdminModeContextValue {
  const ctx = useContext(AdminModeContext);
  if (!ctx) throw new Error('useAdminMode deve ser utilizado dentro de AdminModeProvider');
  return ctx;
}
