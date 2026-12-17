import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { isRegionalJobTitle } from '../types';

interface AdminModeContextValue {
  isAdminMode: boolean;
  canUseAdminMode: boolean;
  isMaster: boolean;
  isRegionalDirector: boolean;
  isStoreManager: boolean;
  canManageApprovals: boolean;
  canSwitchStore: boolean;
  hasCiAccess: boolean;
  hasGroupAccess: boolean;
  hasStoreAccess: boolean;
  canCreateCiTask: boolean;
  canCreateGroupTask: boolean;
  canCreateStoreTask: boolean;
  canEditCiGlobal: boolean;
  canEditGroupGlobal: boolean;
  canEditStoreGlobal: boolean;
  canDemandForceReadAndInsistentReminders: boolean;
  toggleAdminMode: () => void;
  setAdminMode: (active: boolean) => void;
}

const AdminModeContext = createContext<AdminModeContextValue | undefined>(undefined);

export const AdminModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile } = useAuth();
  const [isAdminMode, setIsAdminMode] = useState<boolean>(false);

  const isMaster = profile?.role === 'master';
  // Cargos regionais ("Diretor Regional" e "VM - Regional"), além do Gestor Master, acessam a aba Visita e o seletor multi-loja
  const isRegionalDirector = Boolean(
    !isMaster && isRegionalJobTitle(profile?.jobTitle) && profile?.groupId
  );
  const isStoreManager = Boolean(
    !isMaster &&
      !isRegionalDirector &&
      profile?.jobTitle === 'Gerente' &&
      profile?.storeCode
  );
  const canUseAdminMode =
    profile?.role === 'admin' ||
    profile?.role === 'master' ||
    isRegionalJobTitle(profile?.jobTitle);
  const canManageApprovals = isMaster || isRegionalDirector || isStoreManager;
  const canSwitchStore = isMaster || isRegionalDirector;

  const isLeader = profile?.jobTitle === 'Líder';
  const hasDefaultGglView =
    isRegionalJobTitle(profile?.jobTitle) ||
    profile?.jobTitle === 'Gerente' ||
    profile?.jobTitle === 'Supervisor';
  // Cargo Líder nunca acessa a aba GGL, independente do perfil (user/admin)
  const hasGroupAccess = Boolean(
    !isLeader &&
      profile?.groupId &&
      (profile?.hasGroupAccess || hasDefaultGglView || isMaster || profile?.role === 'admin')
  );
  // Aba CI's é comum a todos os colaboradores ativos vinculados a um grupo (inclusive Líder não-admin)
  const hasCiAccess = Boolean(profile?.groupId);
  const hasStoreAccess = Boolean(profile?.storeCode) || canSwitchStore;

  useEffect(() => {
    if (!canUseAdminMode && isAdminMode) {
      setIsAdminMode(false);
    }
  }, [canUseAdminMode, isAdminMode]);

  useEffect(() => {
    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', isAdminMode ? '#B91C1C' : '#003399');
    }
  }, [isAdminMode]);

  const canCreateCiTask = Boolean(
    hasCiAccess &&
      (isMaster ||
        (canUseAdminMode && isAdminMode) ||
        profile?.canPostToGroup === true)
  );

  const canCreateGroupTask = Boolean(
    hasGroupAccess &&
      (isMaster ||
        (canUseAdminMode && isAdminMode) ||
        profile?.canPostToGroup === true)
  );

  const canCreateStoreTask = Boolean(
    hasStoreAccess &&
      (isMaster ||
        (canUseAdminMode && isAdminMode) ||
        isStoreManager ||
        profile?.canPostToStore === true)
  );

  const canEditCiGlobal = Boolean(hasCiAccess && canUseAdminMode && isAdminMode);
  const canEditGroupGlobal = Boolean(hasGroupAccess && canUseAdminMode && isAdminMode);
  const canEditStoreGlobal = Boolean(hasStoreAccess && canUseAdminMode && isAdminMode);

  const canDemandForceReadAndInsistentReminders = Boolean(
    isMaster || (canUseAdminMode && isAdminMode)
  );

  return (
    <AdminModeContext.Provider
      value={{
        isAdminMode: canUseAdminMode ? isAdminMode : false,
        canUseAdminMode,
        isMaster,
        isRegionalDirector,
        isStoreManager,
        canManageApprovals,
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
