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
  requestPushNotificationToken,
} from '../services/firebase';
import { UserProfile } from '../types';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  loading: boolean;
  unauthorizedMessage: string | null;
  clearUnauthorizedMessage: () => void;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerFirstAccess: (name: string, email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithApple: () => Promise<void>;
  logout: () => Promise<void>;
  enableNotifications: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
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
        setLoading(false);
        return;
      }

      const emailLower = user.email.toLowerCase().trim();
      const whitelistRef = doc(db, 'authorized_users', emailLower);

      unsubWhitelist = onSnapshot(
        whitelistRef,
        async (whitelistSnap) => {
          if (!whitelistSnap.exists() || whitelistSnap.data()?.active !== true) {
            setProfile(null);
            setFirebaseUser(null);
            setUnauthorizedMessage(
              `Acesso não autorizado: o e-mail "${emailLower}" não consta como ativo na Whitelist da unidade. Solicite liberação ao Gestor Master.`
            );
            setLoading(false);
            await signOut(auth);
            return;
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
            user.displayName ||
            existingName ||
            authData.name ||
            emailLower.split('@')[0];

          const syncedProfile: UserProfile = {
            uid: user.uid,
            name: resolvedName,
            email: emailLower,
            photoURL: user.photoURL || null,
            role: authData.role,
            canPostToGroup: Boolean(authData.canPostToGroup),
            groupId: String(authData.groupId || 'pernambucanas_loja_01'),
            fcmTokens: existingTokens,
            updatedAt: new Date(),
          };

          try {
            await setDoc(
              userDocRef,
              {
                uid: user.uid,
                name: syncedProfile.name,
                email: syncedProfile.email,
                photoURL: syncedProfile.photoURL,
                role: syncedProfile.role,
                canPostToGroup: syncedProfile.canPostToGroup,
                groupId: syncedProfile.groupId,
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
          setFirebaseUser(user);
          setProfile(syncedProfile);
          setLoading(false);
        },
        async (err) => {
          console.error('[Whitelist Validation Error]:', err);
          setProfile(null);
          setFirebaseUser(null);
          setUnauthorizedMessage(
            `Acesso não autorizado para "${emailLower}". Solicite o pré-cadastro na Whitelist ao Gestor Master.`
          );
          setLoading(false);
          await signOut(auth);
        }
      );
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
    // Verifica imediatamente se o e-mail consta na whitelist; caso contrário, remove a conta recém-criada e desconecta
    const whitelistSnap = await getDoc(doc(db, 'authorized_users', normalizedEmail));
    if (!whitelistSnap.exists() || whitelistSnap.data()?.active !== true) {
      try {
        await cred.user.delete();
      } catch {
        await signOut(auth);
      }
      setUnauthorizedMessage(
        `Acesso bloqueado: "${normalizedEmail}" não está autorizado pelo Gestor Master.`
      );
      throw new Error('UNAUTHORIZED_WHITELIST');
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

  const logout = async () => {
    await signOut(auth);
  };

  const enableNotifications = async (): Promise<boolean> => {
    if (!firebaseUser || !profile) return false;
    const token = await requestPushNotificationToken();
    if (!token) return false;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        fcmTokens: arrayUnion(token),
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              fcmTokens: Array.from(new Set([...prev.fcmTokens, token])),
            }
          : prev
      );
      return true;
    } catch {
      return false;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        loading,
        unauthorizedMessage,
        clearUnauthorizedMessage: () => setUnauthorizedMessage(null),
        loginWithEmail,
        registerFirstAccess,
        sendPasswordReset,
        loginWithGoogle,
        loginWithApple,
        logout,
        enableNotifications,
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
