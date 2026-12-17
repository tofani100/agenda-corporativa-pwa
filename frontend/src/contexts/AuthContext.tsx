import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  arrayUnion,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  appleProvider,
} from '../services/firebase';
import {
  subscribeUserToWebPush,
  syncExistingWebPushSubscription,
  sendSelfTestWebPush,
  unsubscribeDeviceWebPush,
} from '../services/webPush';
import { AccessRequest, UserProfile } from '../types';

export interface PendingApprovalUser {
  uid: string;
  email: string;
  name: string;
  photoURL: string | null;
  existingRequest?: AccessRequest | null;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  pendingApprovalUser: PendingApprovalUser | null;
  loading: boolean;
  unauthorizedMessage: string | null;
  clearUnauthorizedMessage: () => void;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerFirstAccess: (name: string, email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithApple: () => Promise<void>;
  submitAccessRequestDetails: (details: {
    chapa: string;
    name: string;
    nickname: string;
    jobTitle: string;
    requestedGroupId: string;
    requestedStoreCode: string;
    requestedStoreName: string;
    isRegionalOnly: boolean;
  }) => Promise<void>;
  logout: () => Promise<void>;
  enableNotifications: () => Promise<{ ok: boolean; message?: string }>;
  testNotifications: () => Promise<{ ok: boolean; message: string }>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [pendingApprovalUser, setPendingApprovalUser] =
    useState<PendingApprovalUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [unauthorizedMessage, setUnauthorizedMessage] = useState<string | null>(null);

  useEffect(() => {
    let unsubWhitelist: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubWhitelist) {
        unsubWhitelist();
        unsubWhitelist = null;
      }

      if (!user || !user.email) {
        setFirebaseUser(null);
        setProfile(null);
        setPendingApprovalUser(null);
        setLoading(false);
        return;
      }

      const emailLower = user.email.toLowerCase().trim();
      const whitelistRef = doc(db, 'authorized_users', emailLower);

      // Garante que o ID Token do Firebase Auth já esteja propagado antes de abrir o listener do Firestore no mobile
      try {
        await user.getIdToken();
      } catch {
        // Segue normalmente se offline (cache persistente)
      }

      let retriedAuth = false;

      const attachWhitelistListener = () => {
        if (unsubWhitelist) {
          unsubWhitelist();
          unsubWhitelist = null;
        }
        unsubWhitelist = onSnapshot(
          whitelistRef,
          async (whitelistSnap) => {
          // Caso 1: Usuário explicitamente bloqueado na Whitelist (active: false)
          if (whitelistSnap.exists() && whitelistSnap.data()?.active !== true) {
            unsubscribeDeviceWebPush().catch(() => {});
            setProfile(null);
            setFirebaseUser(null);
            setPendingApprovalUser(null);
            setUnauthorizedMessage(
              `Acesso bloqueado: o e-mail "${emailLower}" foi desativado pelo Gestor Master.`
            );
            setLoading(false);
            await signOut(auth);
            return;
          }

          // Caso 2: Novo colaborador ou usuário excluído da Whitelist -> revoga Push do aparelho e bloqueia acesso à agenda
          if (!whitelistSnap.exists()) {
            unsubscribeDeviceWebPush().catch(() => {});
            let existingRequest: AccessRequest | null = null;
            try {
              const reqSnap = await getDoc(doc(db, 'access_requests', emailLower));
              if (reqSnap.exists()) {
                const d = reqSnap.data();
                existingRequest = {
                  email: emailLower,
                  uid: String(d.uid || user.uid),
                  name: String(d.name || user.displayName || ''),
                  chapa: String(d.chapa || ''),
                  nickname: String(d.nickname || ''),
                  jobTitle: String(d.jobTitle || (d.isRegionalOnly ? 'Diretor Regional' : 'Assessor de Clientes')),
                  requestedGroupId: String(d.requestedGroupId || ''),
                  requestedStoreCode: String(d.requestedStoreCode || ''),
                  requestedStoreName: String(d.requestedStoreName || ''),
                  requestedStore: String(d.requestedStore || ''),
                  isRegionalOnly: Boolean(d.isRegionalOnly),
                  submitted: Boolean(d.submitted ?? Boolean(d.requestedGroupId)),
                  photoURL: d.photoURL || user.photoURL || null,
                  status: 'pending',
                };
              }
            } catch {
              // Ignora erro transitório
            }

            setProfile(null);
            setFirebaseUser(user);
            setPendingApprovalUser({
              uid: user.uid,
              email: emailLower,
              name: existingRequest?.name || user.displayName || '',
              photoURL: user.photoURL || null,
              existingRequest,
            });
            setUnauthorizedMessage(null);
            setLoading(false);
            return;
          }

          // Caso 3: Usuário autorizado e ativo na Whitelist!
          // Se veio apenas do cache offline do PWA, confirma em 2º plano com o servidor para derrubar imediatamente excluídos/bloqueados
          if (whitelistSnap.metadata.fromCache) {
            getDocFromServer(whitelistRef)
              .then(async (liveSnap) => {
                if (!liveSnap.exists() || liveSnap.data()?.active !== true) {
                  await unsubscribeDeviceWebPush().catch(() => {});
                  setProfile(null);
                  setFirebaseUser(null);
                  setPendingApprovalUser(null);
                  setUnauthorizedMessage(
                    `Acesso revogado: o e-mail "${emailLower}" não está mais autorizado na plataforma.`
                  );
                  await signOut(auth);
                }
              })
              .catch(() => {
                // Realmente offline: segue com cache local
              });
          }

          const authData = whitelistSnap.data();
          const userDocRef = doc(db, 'users', user.uid);

          let existingTokens: string[] = [];
          let existingName = '';
          let hasExistingDoc = false;

          try {
            const existingUserSnap = await getDoc(userDocRef);
            if (existingUserSnap.exists()) {
              hasExistingDoc = true;
              const uData = existingUserSnap.data();
              existingTokens = Array.isArray(uData.fcmTokens) ? uData.fcmTokens : [];
              existingName = typeof uData.name === 'string' ? uData.name : '';
            }
          } catch {
            // Ignora falha transitória de leitura inicial
          }

          const resolvedName =
            authData.name ||
            user.displayName ||
            existingName ||
            emailLower.split('@')[0];

          const resolvedGroupId = String(authData.groupId || '');
          const resolvedHasGroupAccess =
            typeof authData.hasGroupAccess === 'boolean'
              ? authData.hasGroupAccess && Boolean(resolvedGroupId)
              : Boolean(resolvedGroupId);

          const syncedProfile: UserProfile = {
            uid: user.uid,
            chapa: String(authData.chapa || ''),
            name: resolvedName,
            nickname: String(authData.nickname || ''),
            jobTitle: String(authData.jobTitle || ''),
            email: emailLower,
            photoURL: user.photoURL || null,
            role: authData.role,
            groupId: resolvedGroupId,
            hasGroupAccess: resolvedHasGroupAccess,
            canPostToGroup: Boolean(authData.canPostToGroup),
            storeCode: String(authData.storeCode || ''),
            storeName: String(authData.storeName || ''),
            canPostToStore: Boolean(authData.canPostToStore),
            fcmTokens: existingTokens,
            updatedAt: new Date(),
          };

          try {
            await setDoc(
              userDocRef,
              {
                uid: user.uid,
                chapa: syncedProfile.chapa,
                name: syncedProfile.name,
                nickname: syncedProfile.nickname,
                jobTitle: syncedProfile.jobTitle,
                email: syncedProfile.email,
                photoURL: syncedProfile.photoURL,
                role: syncedProfile.role,
                groupId: syncedProfile.groupId,
                hasGroupAccess: syncedProfile.hasGroupAccess,
                canPostToGroup: syncedProfile.canPostToGroup,
                storeCode: syncedProfile.storeCode,
                storeName: syncedProfile.storeName,
                canPostToStore: syncedProfile.canPostToStore,
                fcmTokens: syncedProfile.fcmTokens,
                ...(hasExistingDoc ? {} : { createdAt: serverTimestamp() }),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          } catch (syncErr) {
            console.warn('[UserProfile Sync Info]:', syncErr);
          }

          setUnauthorizedMessage(null);
          setPendingApprovalUser(null);
          setFirebaseUser(user);
          setProfile(syncedProfile);
          setLoading(false);
          // Sincroniza silenciosamente a assinatura Web Push se a permissão já estiver ativa neste dispositivo
          syncExistingWebPushSubscription(user.uid).catch(() => {});
        },
        async (err) => {
          console.error('[Whitelist Validation Error]:', err);
          if (!retriedAuth) {
            retriedAuth = true;
            try {
              await user.getIdToken(true);
              await new Promise((r) => setTimeout(r, 600));
              attachWhitelistListener();
              return;
            } catch {
              // Cai no tratamento abaixo se falhar novamente
            }
          }
          setProfile(null);
          setFirebaseUser(null);
          setPendingApprovalUser(null);
          setUnauthorizedMessage(
            `Não foi possível validar o acesso de "${emailLower}" (${err?.code || 'rede'}). Tente novamente ou contate o Gestor Master.`
          );
          setLoading(false);
          await signOut(auth);
        }
      );
      };

      attachWhitelistListener();
    });

    return () => {
      if (unsubWhitelist) unsubWhitelist();
      unsubAuth();
    };
  }, []);

  const loginWithEmail = async (email: string, password: string) => {
    setUnauthorizedMessage(null);
    await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  };

  const registerFirstAccess = async (name: string, email: string, password: string) => {
    setUnauthorizedMessage(null);
    const normalizedEmail = email.trim().toLowerCase();
    const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
  };

  const sendPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  };

  const loginWithGoogle = async () => {
    setUnauthorizedMessage(null);
    await signInWithPopup(auth, googleProvider);
  };

  const loginWithApple = async () => {
    setUnauthorizedMessage(null);
    await signInWithPopup(auth, appleProvider);
  };

  const submitAccessRequestDetails = async (details: {
    chapa: string;
    name: string;
    nickname: string;
    jobTitle: string;
    requestedGroupId: string;
    requestedStoreCode: string;
    requestedStoreName: string;
    isRegionalOnly: boolean;
  }) => {
    if (!pendingApprovalUser) return;
    const reqRef = doc(db, 'access_requests', pendingApprovalUser.email);
    const storeLabel = details.isRegionalOnly
      ? `${details.jobTitle.trim() || 'Diretor Regional'} (Somente GGL)`
      : `${details.requestedStoreCode} ${details.requestedStoreName}`.trim();

    const payload = {
      email: pendingApprovalUser.email,
      uid: pendingApprovalUser.uid,
      chapa: details.chapa.replace(/\D/g, '').slice(0, 6),
      name: details.name.trim(),
      nickname: details.nickname.trim(),
      jobTitle: details.jobTitle.trim(),
      requestedGroupId: details.requestedGroupId.trim(),
      requestedStoreCode: details.isRegionalOnly ? '' : details.requestedStoreCode.trim(),
      requestedStoreName: details.isRegionalOnly ? '' : details.requestedStoreName.trim(),
      requestedStore: storeLabel,
      isRegionalOnly: details.isRegionalOnly,
      submitted: true,
      photoURL: pendingApprovalUser.photoURL,
      status: 'pending' as const,
      requestedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(reqRef, payload, { merge: true });

    setPendingApprovalUser((prev) =>
      prev
        ? {
            ...prev,
            name: payload.name,
            existingRequest: {
              ...payload,
              requestedAt: new Date(),
              updatedAt: new Date(),
            },
          }
        : prev
    );
  };

  const logout = async () => {
    setPendingApprovalUser(null);
    await signOut(auth);
  };

  const enableNotifications = async (): Promise<{ ok: boolean; message?: string }> => {
    if (!firebaseUser || !profile) {
      return { ok: false, message: 'Faça login primeiro para ativar notificações.' };
    }
    const res = await subscribeUserToWebPush(firebaseUser.uid);
    return { ok: res.ok, message: res.message };
  };

  const testNotifications = async (): Promise<{ ok: boolean; message: string }> => {
    if (!firebaseUser || !profile) {
      return { ok: false, message: 'Sessão não autenticada.' };
    }
    return sendSelfTestWebPush(firebaseUser.uid);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        pendingApprovalUser,
        loading,
        unauthorizedMessage,
        clearUnauthorizedMessage: () => setUnauthorizedMessage(null),
        loginWithEmail,
        registerFirstAccess,
        sendPasswordReset,
        loginWithGoogle,
        loginWithApple,
        submitAccessRequestDetails,
        logout,
        enableNotifications,
        testNotifications,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser utilizado dentro de AuthProvider');
  return ctx;
}
