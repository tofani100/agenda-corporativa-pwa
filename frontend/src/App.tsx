import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';
import { db } from './services/firebase';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AdminModeProvider, useAdminMode } from './contexts/AdminModeContext';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { MasterPanel } from './pages/MasterPanel';
import { Header } from './components/Header';
import { AdminBanner } from './components/AdminBanner';
import { VersionFooter } from './components/VersionFooter';

const AuthenticatedShell: React.FC = () => {
  const { profile, loading, enableNotifications, testNotifications } = useAuth();
  const {
    isMaster,
    isRegionalDirector,
    isStoreManager,
    canManageApprovals,
    isAdminMode,
  } = useAdminMode();

  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [activeView, setActiveView] = useState<'dashboard' | 'master'>('dashboard');
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);

  useEffect(() => {
    if (!canManageApprovals || !profile) {
      setPendingRequestsCount(0);
      return;
    }
    const q = isMaster
      ? collection(db, 'access_requests')
      : isRegionalDirector
      ? query(
          collection(db, 'access_requests'),
          where('requestedGroupId', '==', profile.groupId)
        )
      : query(
          collection(db, 'access_requests'),
          where('requestedStoreCode', '==', profile.storeCode),
          where('isRegionalOnly', '==', false)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        setPendingRequestsCount(snap.size);
      },
      () => {
        setPendingRequestsCount(0);
      }
    );
    return () => unsub();
  }, [canManageApprovals, isMaster, isRegionalDirector, isStoreManager, profile]);
  const [aiModalRequest, setAiModalRequest] = useState<{
    open: boolean;
    mode: 'create' | 'filter';
  }>({ open: false, mode: 'filter' });
  const [notificationsActive, setNotificationsActive] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission === 'granted';
    }
    return false;
  });

  if (loading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#003399] text-white gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#FFCC00]" aria-hidden="true" />
        <p className="text-xs font-bold tracking-wider uppercase">
          Validando Whitelist Pernambucanas...
        </p>
      </div>
    );
  }

  if (!profile) {
    return <Login />;
  }

  const shiftDate = (days: number) => {
    setSelectedDate((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + days);
      return next;
    });
  };

  return (
    <div
      className={`min-h-dvh flex flex-col transition-colors duration-200 ${
        isAdminMode ? 'bg-[#FEF2F2]' : 'bg-[#F4F6F9]'
      }`}
    >
      <AdminBanner />

      <Header
        selectedDate={selectedDate}
        onPrevDay={() => shiftDate(-1)}
        onNextDay={() => shiftDate(1)}
        onToday={() => setSelectedDate(new Date())}
        onSelectDate={(d) => setSelectedDate(d)}
        onOpenAiSearch={() => setAiModalRequest({ open: true, mode: 'filter' })}
        activeView={activeView}
        pendingRequestsCount={pendingRequestsCount}
        onToggleMasterPanel={() =>
          canManageApprovals &&
          setActiveView((v) => (v === 'master' ? 'dashboard' : 'master'))
        }
        notificationsEnabled={notificationsActive}
        onEnableNotifications={async () => {
          const res = await enableNotifications();
          if (res.ok) setNotificationsActive(true);
          return res;
        }}
        onTestNotifications={testNotifications}
      />

      {activeView === 'master' && canManageApprovals ? (
        <div className="flex-1">
          <MasterPanel onBack={() => setActiveView('dashboard')} />
        </div>
      ) : (
        <Dashboard
          selectedDate={selectedDate}
          onGoToToday={() => setSelectedDate(new Date())}
          aiModalRequest={aiModalRequest}
          onCloseAiModalRequest={() =>
            setAiModalRequest((prev) => ({ ...prev, open: false }))
          }
        />
      )}

      <VersionFooter />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <AdminModeProvider>
        <AuthenticatedShell />
      </AdminModeProvider>
    </AuthProvider>
  );
};

export default App;
