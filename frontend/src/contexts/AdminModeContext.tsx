import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

interface AdminModeContextValue {
  isAdminMode: boolean;
  canUseAdminMode: boolean;
  isMaster: boolean;
  hasGroupAccess: boolean;
  hasStoreAccess: boolean;
  canCreateGroupTask: boolean;
  canCreateStoreTask: boolean;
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
  const canUseAdminMode = profile?.role === 'admin' || profile?.role === 'master';

  const hasGroupAccess = Boolean(profile?.hasGroupAccess && profile?.groupId);
  const hasStoreAccess = Boolean(profile?.storeCode);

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

  const canCreateGroupTask = Boolean(
    hasGroupAccess &&
      (isMaster ||
        (profile?.role === 'admin' && isAdminMode) ||
        profile?.canPostToGroup === true)
  );

  const canCreateStoreTask = Boolean(
    hasStoreAccess &&
      (isMaster ||
        (profile?.role === 'admin' && isAdminMode) ||
        profile?.canPostToStore === true)
  );

  const canEditGroupGlobal = Boolean(hasGroupAccess && canUseAdminMode && isAdminMode);
  const canEditStoreGlobal = Boolean(hasStoreAccess && canUseAdminMode && isAdminMode);

  const canDemandForceReadAndInsistentReminders = Boolean(
    isMaster || (profile?.role === 'admin' && isAdminMode)
  );

  return (
    <AdminModeContext.Provider
      value={{
        isAdminMode: canUseAdminMode ? isAdminMode : false,
        canUseAdminMode,
        isMaster,
        hasGroupAccess,
        hasStoreAccess,
        canCreateGroupTask,
        canCreateStoreTask,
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
