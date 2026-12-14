import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  UserPlus,
  Shield,
  CheckCircle2,
  Ban,
  Trash2,
  ArrowLeft,
  Building2,
  Store,
  Layers,
  Upload,
  BadgeCheck,
  Clock,
  XCircle,
  ChevronDown,
} from 'lucide-react';
import { db } from '../services/firebase';
import {
  AccessRequest,
  AuthorizedUser,
  CorporateGroup,
  JOB_TITLE_OPTIONS,
  JobTitle,
  StoreUnit,
  UserRole,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useAdminMode } from '../contexts/AdminModeContext';

interface MasterPanelProps {
  onBack: () => void;
}

type MasterSection = 'users' | 'groups' | 'stores';

export const MasterPanel: React.FC<MasterPanelProps> = ({ onBack }) => {
  const { profile } = useAuth();
  const { isMaster, isRegionalDirector, isStoreManager } = useAdminMode();
  const [section, setSection] = useState<MasterSection>('users');

  const [users, setUsers] = useState<AuthorizedUser[]>([]);
  const [pendingRequests, setPendingRequests] = useState<AccessRequest[]>([]);
  const [quickApproveOpts, setQuickApproveOpts] = useState<
    Record<
      string,
      {
        groupId: string;
        storeCode: string;
        hasGroupAccess: boolean;
        role: UserRole;
        jobTitle: JobTitle;
      }
    >
  >({});
  const [groups, setGroups] = useState<CorporateGroup[]>([]);
  const [stores, setStores] = useState<StoreUnit[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(null);

  const isDefaultGglViewerJob = (title?: string) =>
    title === 'Diretor Regional' || title === 'Gerente' || title === 'Supervisor';

  // Form Colaborador (Whitelist + Chapa + Apelido + Cargo + Loja + GGL) — inicia sempre recolhido
  const [whitelistFormOpen, setWhitelistFormOpen] = useState<boolean>(false);
  const [openStoreGroups, setOpenStoreGroups] = useState<Record<string, boolean>>({});
  const [email, setEmail] = useState<string>('');
  const [chapa, setChapa] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [nickname, setNickname] = useState<string>('');
  const [jobTitle, setJobTitle] = useState<JobTitle>('Assessor de Clientes');
  const [role, setRole] = useState<UserRole>('user');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(profile?.groupId || 'GGL 04');
  const [hasGroupAccess, setHasGroupAccess] = useState<boolean>(false);
  const [canPostToGroup, setCanPostToGroup] = useState<boolean>(false);
  const [selectedStoreCode, setSelectedStoreCode] = useState<string>(profile?.storeCode || '');
  const [canPostToStore, setCanPostToStore] = useState<boolean>(false);

  const allowedJobTitles = isStoreManager
    ? JOB_TITLE_OPTIONS.filter((t) => t !== 'Diretor Regional')
    : JOB_TITLE_OPTIONS;

  // Form Grupo (ex: GGL 04)
  const [newGroupName, setNewGroupName] = useState<string>('');
  const [newGroupDesc, setNewGroupDesc] = useState<string>('');

  // Form Loja (Código + Nome) + Importação em lote
  const [newStoreCode, setNewStoreCode] = useState<string>('');
  const [newStoreName, setNewStoreName] = useState<string>('');
  const [newStoreGroupId, setNewStoreGroupId] = useState<string>(profile?.groupId || 'GGL 04');
  const [bulkStoresText, setBulkStoresText] = useState<string>('');

  useEffect(() => {
    if (!profile) return;

    const usersQuery = isMaster
      ? collection(db, 'authorized_users')
      : isRegionalDirector
      ? query(collection(db, 'authorized_users'), where('groupId', '==', profile.groupId))
      : query(collection(db, 'authorized_users'), where('storeCode', '==', profile.storeCode));

    const unsubUsers = onSnapshot(usersQuery, (snap) => {
      const list: AuthorizedUser[] = [];
      snap.forEach((d) => {
        const data = d.data();
        const grp = String(data.groupId || '');
        list.push({
          email: d.id,
          chapa: String(data.chapa || ''),
          name: String(data.name || ''),
          nickname: String(data.nickname || ''),
          jobTitle: String(data.jobTitle || ''),
          role: data.role || 'user',
          groupId: grp,
          hasGroupAccess:
            typeof data.hasGroupAccess === 'boolean' ? data.hasGroupAccess : Boolean(grp),
          canPostToGroup: Boolean(data.canPostToGroup),
          storeCode: String(data.storeCode || ''),
          storeName: String(data.storeName || ''),
          canPostToStore: Boolean(data.canPostToStore),
          active: Boolean(data.active),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
        });
      });
      list.sort((a, b) => (a.chapa || a.email).localeCompare(b.chapa || b.email));
      setUsers(list);
    });

    const unsubGroups = onSnapshot(collection(db, 'groups'), (snap) => {
      const list: CorporateGroup[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          name: String(data.name || d.id),
          description: String(data.description || ''),
          active: data.active !== false,
        });
      });
      list.sort((a, b) => a.name.localeCompare(b.name));
      setGroups(list);
    });

    const unsubStores = onSnapshot(collection(db, 'stores'), (snap) => {
      const list: StoreUnit[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          code: String(data.code || d.id),
          name: String(data.name || ''),
          groupId: String(data.groupId || ''),
          active: data.active !== false,
        });
      });
      list.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
      setStores(list);
    });

    const requestsQuery = isMaster
      ? collection(db, 'access_requests')
      : isRegionalDirector
      ? query(collection(db, 'access_requests'), where('requestedGroupId', '==', profile.groupId))
      : query(
          collection(db, 'access_requests'),
          where('requestedStoreCode', '==', profile.storeCode),
          where('isRegionalOnly', '==', false)
        );

    const unsubRequests = onSnapshot(requestsQuery, (snap) => {
      const list: AccessRequest[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          email: d.id,
          uid: String(data.uid || ''),
          name: String(data.name || ''),
          chapa: String(data.chapa || ''),
          nickname: String(data.nickname || ''),
          jobTitle: String(data.jobTitle || (data.isRegionalOnly ? 'Diretor Regional' : 'Assessor de Clientes')),
          requestedGroupId: String(data.requestedGroupId || ''),
          requestedStoreCode: String(data.requestedStoreCode || ''),
          requestedStoreName: String(data.requestedStoreName || ''),
          requestedStore: String(data.requestedStore || ''),
          isRegionalOnly: Boolean(data.isRegionalOnly),
          submitted: Boolean(data.submitted),
          photoURL: data.photoURL || null,
          status: 'pending',
          requestedAt: data.requestedAt?.toDate ? data.requestedAt.toDate() : null,
        });
      });
      list.sort(
        (a, b) => (b.requestedAt?.getTime() || 0) - (a.requestedAt?.getTime() || 0)
      );
      setPendingRequests(list);
    });

    return () => {
      unsubUsers();
      unsubGroups();
      unsubStores();
      unsubRequests();
    };
  }, [profile, isMaster, isRegionalDirector, isStoreManager]);

  const getQuickOpt = (req: AccessRequest) => {
    if (quickApproveOpts[req.email]) return quickApproveOpts[req.email];

    const matchedStore =
      stores.find((s) => req.requestedStoreCode && s.code === req.requestedStoreCode) ||
      stores.find(
        (s) =>
          req.requestedStore &&
          (req.requestedStore.includes(s.code) ||
            req.requestedStore.toLowerCase().includes(s.name.toLowerCase()))
      );

    const resolvedGroup = isStoreManager
      ? profile?.groupId || ''
      : isRegionalDirector
      ? profile?.groupId || ''
      : req.requestedGroupId || matchedStore?.groupId || '';

    const resolvedJobTitle: JobTitle = JOB_TITLE_OPTIONS.includes(req.jobTitle as JobTitle)
      ? (req.jobTitle as JobTitle)
      : req.isRegionalOnly
      ? 'Diretor Regional'
      : 'Assessor de Clientes';

    const safeJobTitle: JobTitle =
      isStoreManager && resolvedJobTitle === 'Diretor Regional'
        ? 'Assessor de Clientes'
        : resolvedJobTitle;

    const resolvedRole: UserRole =
      !isStoreManager && safeJobTitle === 'Diretor Regional' ? 'admin' : 'user';

    return {
      groupId: resolvedGroup,
      storeCode: isStoreManager
        ? profile?.storeCode || ''
        : safeJobTitle === 'Diretor Regional'
        ? ''
        : matchedStore?.code || req.requestedStoreCode || '',
      hasGroupAccess: isDefaultGglViewerJob(safeJobTitle),
      role: resolvedRole,
      jobTitle: safeJobTitle,
    };
  };

  const handleQuickApprove = async (req: AccessRequest) => {
    const opt = getQuickOpt(req);
    const effectiveGroup = isStoreManager
      ? profile?.groupId || ''
      : isRegionalDirector
      ? profile?.groupId || ''
      : opt.groupId;
    const effectiveStoreCode = isStoreManager ? profile?.storeCode || '' : opt.storeCode;

    if (!effectiveGroup && !effectiveStoreCode) {
      setFeedback('Selecione pelo menos uma GGL ou Loja antes de aprovar.');
      return;
    }

    const matchedStore = stores.find((s) => s.code === effectiveStoreCode);
    const grpName = effectiveGroup || matchedStore?.groupId || '';
    const effectiveRole: UserRole = isStoreManager
      ? 'user'
      : isRegionalDirector && opt.role === 'master'
      ? 'admin'
      : opt.role;

    setSaving(true);
    setFeedback(null);
    try {
      await setDoc(doc(db, 'authorized_users', req.email), {
        email: req.email,
        chapa: req.chapa || '',
        name: req.name || req.email.split('@')[0],
        nickname: req.nickname || '',
        jobTitle: opt.jobTitle,
        role: effectiveRole,
        groupId: grpName,
        hasGroupAccess: Boolean(opt.hasGroupAccess && grpName),
        canPostToGroup: Boolean(opt.hasGroupAccess && effectiveRole !== 'user'),
        storeCode: matchedStore ? matchedStore.code : effectiveStoreCode,
        storeName: matchedStore ? matchedStore.name : req.requestedStoreName || profile?.storeName || '',
        canPostToStore: Boolean(
          effectiveStoreCode && (effectiveRole !== 'user' || opt.jobTitle === 'Gerente')
        ),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await deleteDoc(doc(db, 'access_requests', req.email));
      setFeedback(
        `Acesso de "${req.chapa ? `${req.chapa} ` : ''}${req.name || req.email}" (${opt.jobTitle}) aprovado em ${
          grpName || 'Sem GGL'
        }${matchedStore ? ` • Loja ${matchedStore.code}` : ' (Diretor Regional)'}!`
      );
    } catch (err: any) {
      setFeedback(`Erro ao aprovar acesso: ${err?.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRejectRequest = async (req: AccessRequest) => {
    await deleteDoc(doc(db, 'access_requests', req.email));
    setFeedback(`Solicitação de "${req.email}" recusada e removida.`);
  };

  const handleAuthorizeUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanChapa = chapa.replace(/\D/g, '').slice(0, 6);
    if (!cleanEmail || !cleanEmail.includes('@')) return;

    const effectiveStoreCode = isStoreManager
      ? profile?.storeCode || ''
      : jobTitle === 'Diretor Regional'
      ? ''
      : selectedStoreCode.trim();
    const matchedStore = stores.find((s) => s.code === effectiveStoreCode);
    const effectiveGroup = isStoreManager
      ? profile?.groupId || ''
      : isRegionalDirector
      ? profile?.groupId || ''
      : selectedGroupId.trim() || matchedStore?.groupId || '';
    const effectiveRole: UserRole = isStoreManager
      ? 'user'
      : isRegionalDirector && role === 'master'
      ? 'admin'
      : role;

    setSaving(true);
    setFeedback(null);
    try {
      const existing = users.find((u) => u.email === cleanEmail);
      const ref = doc(db, 'authorized_users', cleanEmail);
      const payload = {
        email: cleanEmail,
        chapa: cleanChapa,
        name: name.trim() || existing?.name || '',
        nickname: nickname.trim(),
        jobTitle,
        role: effectiveRole,
        groupId: effectiveGroup,
        hasGroupAccess: Boolean(hasGroupAccess && effectiveGroup),
        canPostToGroup:
          hasGroupAccess &&
          (effectiveRole === 'master' || effectiveRole === 'admin' ? true : canPostToGroup),
        storeCode: matchedStore ? matchedStore.code : effectiveStoreCode,
        storeName: matchedStore ? matchedStore.name : isStoreManager ? profile?.storeName || '' : '',
        canPostToStore:
          Boolean(effectiveStoreCode) &&
          (effectiveRole === 'master' || effectiveRole === 'admin' || jobTitle === 'Gerente'
            ? true
            : canPostToStore),
        active: true,
        updatedAt: serverTimestamp(),
      };

      if (existing) {
        await updateDoc(ref, payload);
      } else {
        await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
      }

      setEmail('');
      setChapa('');
      setName('');
      setNickname('');
      setJobTitle('Assessor de Clientes');
      setRole('user');
      setHasGroupAccess(false);
      setCanPostToGroup(false);
      setCanPostToStore(false);
      setFeedback(
        `Colaborador ${cleanChapa ? `${cleanChapa} ` : ''}${name.trim() || cleanEmail} autorizado com sucesso.`
      );
    } catch (err: any) {
      setFeedback(`Erro ao salvar colaborador: ${err?.message || 'verifique permissões'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newGroupName.trim();
    if (!cleanName) return;
    setSaving(true);
    setFeedback(null);
    try {
      await setDoc(
        doc(db, 'groups', cleanName),
        {
          id: cleanName,
          name: cleanName,
          description: newGroupDesc.trim(),
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setNewGroupName('');
      setNewGroupDesc('');
      setFeedback(`Grupo "${cleanName}" salvo com sucesso.`);
    } catch (err: any) {
      setFeedback(`Erro ao salvar grupo: ${err?.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newStoreCode.trim();
    const sName = newStoreName.trim();
    if (!code || !sName) return;
    setSaving(true);
    setFeedback(null);
    try {
      await setDoc(
        doc(db, 'stores', code),
        {
          code,
          name: sName,
          groupId: newStoreGroupId.trim(),
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setNewStoreCode('');
      setNewStoreName('');
      setFeedback(`Unidade "${code} ${sName}" cadastrada no grupo ${newStoreGroupId || 'Geral'}.`);
    } catch (err: any) {
      setFeedback(`Erro ao salvar loja: ${err?.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleBulkImportStores = async () => {
    const lines = bulkStoresText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    setSaving(true);
    setFeedback(null);
    let count = 0;
    try {
      for (const line of lines) {
        const match = line.match(/^(\d{1,6})\s*[-–|;,\t]?\s*(.+)$/);
        if (!match) continue;
        const code = match[1].trim();
        const sName = match[2].trim();
        await setDoc(
          doc(db, 'stores', code),
          {
            code,
            name: sName,
            groupId: newStoreGroupId.trim(),
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        count++;
      }
      setBulkStoresText('');
      setFeedback(`${count} unidade(s) importada(s) para o grupo "${newStoreGroupId || 'Geral'}".`);
    } catch (err: any) {
      setFeedback(`Erro na importação em lote: ${err?.message}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (u: AuthorizedUser) => {
    if (u.email === profile?.email && u.active) {
      setFeedback('Proteção ativa: você não pode bloquear seu próprio acesso Master.');
      return;
    }
    await updateDoc(doc(db, 'authorized_users', u.email), {
      active: !u.active,
      updatedAt: serverTimestamp(),
    });
  };

  const handleDeleteUserPermanently = async (u: AuthorizedUser) => {
    if (
      u.role === 'master' ||
      u.email.toLowerCase() === 'tofani100@gmail.com' ||
      u.email.toLowerCase() === profile?.email?.toLowerCase()
    ) {
      setFeedback('Proteção ativa: o Gestor Master não pode ser excluído pela plataforma.');
      setConfirmDeleteEmail(null);
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const targetEmail = u.email.toLowerCase().trim();
      await deleteDoc(doc(db, 'authorized_users', u.email));

      // Remove também o perfil em /users/{uid} (eliminando imediatamente assinaturas Push órfãs) e eventual solicitação pendente
      try {
        const uSnap = await getDocs(
          query(collection(db, 'users'), where('email', '==', targetEmail))
        );
        await Promise.all(uSnap.docs.map((d) => deleteDoc(d.ref)));
      } catch (cleanupErr) {
        console.warn('[Delete User Profile Cleanup]:', cleanupErr);
      }

      deleteDoc(doc(db, 'access_requests', targetEmail)).catch(() => {});

      setConfirmDeleteEmail(null);
      setFeedback(`Usuário "${u.name || u.email}" excluído definitivamente da Whitelist e de notificações.`);
    } catch (err: any) {
      setFeedback(`Erro ao excluir usuário: ${err?.message || 'verifique permissões'}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleGroupAccess = async (u: AuthorizedUser) => {
    const nextAccess = !u.hasGroupAccess;
    const defaultGrp = u.groupId || groups[0]?.name || profile?.groupId || 'GGL 04';
    await updateDoc(doc(db, 'authorized_users', u.email), {
      hasGroupAccess: nextAccess,
      groupId: u.groupId || defaultGrp,
      updatedAt: serverTimestamp(),
    });
  };

  const loadUserIntoForm = (u: AuthorizedUser) => {
    setEmail(u.email);
    setChapa(u.chapa || '');
    setName(u.name || '');
    setNickname(u.nickname || '');
    const resolvedTitle = JOB_TITLE_OPTIONS.includes(u.jobTitle as JobTitle)
      ? (u.jobTitle as JobTitle)
      : 'Assessor de Clientes';
    setJobTitle(resolvedTitle);
    setRole(u.role);
    setHasGroupAccess(u.hasGroupAccess);
    setSelectedGroupId(u.groupId || groups[0]?.name || profile?.groupId || 'GGL 04');
    setCanPostToGroup(u.canPostToGroup);
    setSelectedStoreCode(u.storeCode || '');
    setCanPostToStore(u.canPostToStore);
    setWhitelistFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const visibleStoresForForm = isMaster
    ? stores
    : isRegionalDirector
    ? stores.filter((s) => s.groupId === profile?.groupId)
    : stores.filter((s) => s.code === profile?.storeCode);

  const toggleStoreGroup = (key: string) => {
    setOpenStoreGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Agrupa Colaboradores Autorizados por Unidade (Aba LOJA) + contagem de solicitações pendentes por unidade
  const groupedStoreUnits = (() => {
    type UnitGroup = {
      key: string;
      code: string;
      label: string;
      groupId: string;
      members: AuthorizedUser[];
      pendingCount: number;
    };
    const map = new Map<string, UnitGroup>();

    // 1. Inclui todas as unidades visíveis conforme são criadas
    for (const st of visibleStoresForForm) {
      const code = (st.code || '').trim();
      if (!code) continue;
      map.set(code, {
        key: code,
        code,
        label: st.name && st.name.startsWith(code) ? st.name : `${code} ${st.name || ''}`.trim(),
        groupId: st.groupId || '',
        members: [],
        pendingCount: 0,
      });
    }

    // 2. Agrupa usuários autorizados em suas respectivas unidades
    for (const u of users) {
      const code = (u.storeCode || '').trim();
      if (!code) {
        const regKey = '__REGIONAL__';
        if (!map.has(regKey)) {
          map.set(regKey, {
            key: regKey,
            code: '',
            label: 'Diretoria Regional (Todas as lojas da GGL)',
            groupId: u.groupId || '',
            members: [],
            pendingCount: 0,
          });
        }
        map.get(regKey)!.members.push(u);
      } else {
        if (!map.has(code)) {
          map.set(code, {
            key: code,
            code,
            label:
              u.storeName && u.storeName.startsWith(code)
                ? u.storeName
                : `${code} ${u.storeName || ''}`.trim(),
            groupId: u.groupId || '',
            members: [],
            pendingCount: 0,
          });
        }
        map.get(code)!.members.push(u);
      }
    }

    // 3. Soma solicitações pendentes na unidade correspondente (para exibir selo amarelo na frente da loja)
    for (const req of pendingRequests) {
      const reqCode = req.isRegionalOnly ? '' : (req.requestedStoreCode || '').trim();
      if (!reqCode) {
        const regKey = '__REGIONAL__';
        if (!map.has(regKey)) {
          map.set(regKey, {
            key: regKey,
            code: '',
            label: 'Diretoria Regional (Todas as lojas da GGL)',
            groupId: req.requestedGroupId || '',
            members: [],
            pendingCount: 0,
          });
        }
        map.get(regKey)!.pendingCount += 1;
      } else {
        if (!map.has(reqCode)) {
          map.set(reqCode, {
            key: reqCode,
            code: reqCode,
            label:
              req.requestedStoreName && req.requestedStoreName.startsWith(reqCode)
                ? req.requestedStoreName
                : `${reqCode} ${req.requestedStoreName || ''}`.trim(),
            groupId: req.requestedGroupId || '',
            members: [],
            pendingCount: 0,
          });
        }
        map.get(reqCode)!.pendingCount += 1;
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.key === '__REGIONAL__') return 1;
      if (b.key === '__REGIONAL__') return -1;
      return a.code.localeCompare(b.code, 'pt-BR', { numeric: true });
    });
  })();

  return (
    <main className="max-w-5xl mx-auto px-2.5 py-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-[#003399]" aria-hidden="true" />
            <span>
              {isMaster
                ? 'Painel Gestor Master'
                : isRegionalDirector
                ? `Painel Diretor Regional • ${profile?.groupId || 'GGL'}`
                : `Painel Gerente • Loja ${profile?.storeCode || ''} ${profile?.storeName || ''}`.trim()}
            </span>
          </h1>
          <p className="text-[11px] text-slate-500">
            {isMaster
              ? 'Controle de GGLs, Unidades (Lojas) e Equipe (Chapa e Cargos).'
              : isRegionalDirector
              ? `Aprovação e gestão de membros da ${profile?.groupId || 'sua GGL'}.`
              : `Aprovação e gestão de colaboradores da Loja ${profile?.storeCode || ''}.`}
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#003399] hover:bg-blue-50 cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Agenda</span>
        </button>
      </div>

      {/* 3 Sub-abas exclusivas do Gestor Master na ordem lógica: 1. GGLs → 2. Lojas → 3. Equipe */}
      {isMaster && (
        <div className="grid grid-cols-3 gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
          <button
            type="button"
            onClick={() => setSection('groups')}
            className={`py-1.5 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
              section === 'groups' ? 'bg-[#003399] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>1. GGLs ({groups.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('stores')}
            className={`py-1.5 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
              section === 'stores' ? 'bg-[#003399] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Store className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>2. Lojas ({stores.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('users')}
            className={`py-1.5 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
              section === 'users' ? 'bg-[#003399] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>3. Equipe ({users.length})</span>
            {pendingRequests.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#FFCC00] text-[#003399] text-[10px] font-black">
                {pendingRequests.length}
              </span>
            )}
          </button>
        </div>
      )}

      {feedback && (
        <div className="px-3 py-2 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-[#003399]">
          {feedback}
        </div>
      )}

      {/* SEÇÃO 1: COLABORADORES / WHITELIST (CHAPA + NOME + APELIDO + LOJA + GRUPO) */}
      {section === 'users' && (
        <>
          {/* FILA DE APROVAÇÃO EM 1 CLIQUE (Colaboradores que tentaram acessar) */}
          {pendingRequests.length > 0 && (
            <div className="bg-amber-50 rounded-2xl border-2 border-[#FFCC00] p-3.5 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003399] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Pendentes de Aprovação ({pendingRequests.length})</span>
                </h2>
                <span className="text-[10px] font-bold text-slate-600">
                  Aprovação rápida em 1 clique
                </span>
              </div>

              <div className="space-y-2">
                {pendingRequests.map((req) => {
                  const opt = getQuickOpt(req);
                  const filteredStores = opt.groupId
                    ? stores.filter((s) => s.groupId === opt.groupId)
                    : stores;
                  return (
                    <div
                      key={req.email}
                      className="bg-white rounded-xl border border-amber-200 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {req.chapa && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-[#003399] text-white font-mono text-[10px] font-bold">
                                {req.chapa}
                              </span>
                            )}
                            <span className="text-xs font-extrabold text-slate-900">
                              {req.name || req.email}
                              {req.nickname ? ` (${req.nickname})` : ''}
                            </span>
                            {req.jobTitle && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-blue-100 text-[#003399] text-[10px] font-extrabold">
                                {req.jobTitle}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-600 break-all">{req.email}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {req.requestedGroupId ? (
                              <span className="px-1.5 py-0.5 rounded-sm bg-blue-50 text-[#003399] text-[10px] font-bold">
                                GGL: {req.requestedGroupId}
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded-sm bg-slate-100 text-slate-500 text-[10px] font-semibold">
                                GGL não informada
                              </span>
                            )}
                            {req.requestedStore && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-slate-100 text-slate-700 text-[10px] font-bold">
                                Loja: {req.requestedStore}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRejectRequest(req)}
                          aria-label={`Recusar solicitação de ${req.email}`}
                          className="p-1 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
                        >
                          <XCircle className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 items-center">
                        {/* Cargo */}
                        <select
                          aria-label={`Cargo para ${req.email}`}
                          value={opt.jobTitle}
                          onChange={(e) => {
                            const nextTitle = e.target.value as JobTitle;
                            const nextRole: UserRole =
                              !isStoreManager && nextTitle === 'Diretor Regional'
                                ? 'admin'
                                : opt.role === 'master'
                                ? 'master'
                                : 'user';
                            setQuickApproveOpts((prev) => ({
                              ...prev,
                              [req.email]: {
                                ...opt,
                                jobTitle: nextTitle,
                                role: nextRole,
                                storeCode: nextTitle === 'Diretor Regional' ? '' : opt.storeCode,
                                hasGroupAccess: isDefaultGglViewerJob(nextTitle),
                              },
                            }));
                          }}
                          className="px-2 py-1.5 rounded-lg border border-slate-300 text-[11px] font-bold bg-white text-slate-800"
                        >
                          {allowedJobTitles.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>

                        {/* Seletor de GGL */}
                        <select
                          aria-label={`GGL para ${req.email}`}
                          disabled={!isMaster}
                          value={opt.groupId}
                          onChange={(e) => {
                            const nextGrp = e.target.value;
                            setQuickApproveOpts((prev) => ({
                              ...prev,
                              [req.email]: {
                                ...opt,
                                groupId: nextGrp,
                                storeCode: '',
                              },
                            }));
                          }}
                          className="px-2 py-1.5 rounded-lg border border-blue-300 text-[11px] font-bold bg-white text-[#003399] disabled:bg-slate-100"
                        >
                          <option value="">Selecione GGL...</option>
                          {groups.map((g) => (
                            <option key={g.id} value={g.name}>
                              {g.name}
                            </option>
                          ))}
                        </select>

                        {/* Seletor de Loja filtrado pela GGL */}
                        <select
                          aria-label={`Loja para ${req.email}`}
                          disabled={isStoreManager || opt.jobTitle === 'Diretor Regional'}
                          value={opt.storeCode}
                          onChange={(e) =>
                            setQuickApproveOpts((prev) => ({
                              ...prev,
                              [req.email]: { ...opt, storeCode: e.target.value },
                            }))
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-300 text-[11px] bg-white disabled:bg-slate-100"
                        >
                          <option value="">Sem Loja (Diretor Regional)</option>
                          {filteredStores.map((s) => (
                            <option key={s.code} value={s.code}>
                              {s.code} {s.name}
                            </option>
                          ))}
                        </select>

                        {/* Seletor de Perfil */}
                        <select
                          aria-label={`Perfil para ${req.email}`}
                          disabled={isStoreManager}
                          value={opt.role}
                          onChange={(e) =>
                            setQuickApproveOpts((prev) => ({
                              ...prev,
                              [req.email]: { ...opt, role: e.target.value as UserRole },
                            }))
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-300 text-[11px] bg-white disabled:bg-slate-100"
                        >
                          <option value="user">Colaborador</option>
                          {!isStoreManager && <option value="admin">Admin</option>}
                          {isMaster && <option value="master">Master</option>}
                        </select>

                        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#003399] cursor-pointer px-1">
                          <input
                            type="checkbox"
                            checked={opt.hasGroupAccess}
                            onChange={(e) =>
                              setQuickApproveOpts((prev) => ({
                                ...prev,
                                [req.email]: { ...opt, hasGroupAccess: e.target.checked },
                              }))
                            }
                            className="accent-[#003399]"
                          />
                          <span>Aba GGL</span>
                        </label>

                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleQuickApprove(req)}
                          className="col-span-2 sm:col-span-1 py-1.5 px-3 rounded-lg bg-[#16A34A] hover:brightness-105 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                        >
                          ✓ Aprovar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <form
            onSubmit={handleAuthorizeUser}
            className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-3"
          >
            <button
              type="button"
              onClick={() => setWhitelistFormOpen((prev) => !prev)}
              aria-expanded={whitelistFormOpen}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#003399]">
                <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Autorizar / Editar Colaborador na Whitelist</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#003399] shrink-0 transition-transform duration-200 ${
                  whitelistFormOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {whitelistFormOpen && (
              <>
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
              <div className="sm:col-span-2">
                <label htmlFor="wl-email" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  E-mail (pessoal ou corporativo) *
                </label>
                <input
                  id="wl-email"
                  type="email"
                  required
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nome.sobrenome@gmail.com"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div className="sm:col-span-1">
                <label htmlFor="wl-chapa" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  Chapa (6 díg.)
                </label>
                <input
                  id="wl-chapa"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={chapa}
                  onChange={(e) => setChapa(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000123"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="wl-name" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  Nome Completo *
                </label>
                <input
                  id="wl-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ana Paula Souza"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>

              <div className="sm:col-span-1">
                <label htmlFor="wl-nick" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  Apelido
                </label>
                <input
                  id="wl-nick"
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Ana"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
              {/* Cargo */}
              <div>
                <label htmlFor="wl-job" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  Cargo
                </label>
                <select
                  id="wl-job"
                  value={jobTitle}
                  onChange={(e) => {
                    const next = e.target.value as JobTitle;
                    setJobTitle(next);
                    if (next === 'Diretor Regional' && !isStoreManager) {
                      setRole('admin');
                      setSelectedStoreCode('');
                      setHasGroupAccess(true);
                      setCanPostToGroup(true);
                    } else if (next === 'Gerente') {
                      setHasGroupAccess(true);
                      setCanPostToStore(true);
                      if (role === 'user') setCanPostToGroup(false);
                    } else if (next === 'Supervisor') {
                      setHasGroupAccess(true);
                      if (role === 'user') setCanPostToGroup(false);
                    } else {
                      if (role === 'user') {
                        setHasGroupAccess(false);
                        setCanPostToGroup(false);
                      }
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                >
                  {allowedJobTitles.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {/* Perfil */}
              <div>
                <label htmlFor="wl-role" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  Perfil de Acesso
                </label>
                <select
                  id="wl-role"
                  disabled={isStoreManager}
                  value={role}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setRole(nextRole);
                    if (nextRole === 'user') {
                      // Ao retornar para Colaborador (user), revoga edição em GGL/CI's;
                      // Regional, Gerente e Supervisor mantêm visualização padrão da GGL/CI's
                      setCanPostToGroup(false);
                      setHasGroupAccess(isDefaultGglViewerJob(jobTitle));
                      setCanPostToStore(jobTitle === 'Gerente');
                    } else {
                      setHasGroupAccess(true);
                      setCanPostToGroup(true);
                      setCanPostToStore(true);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white disabled:bg-slate-100"
                >
                  <option value="user">Colaborador (user)</option>
                  {!isStoreManager && <option value="admin">Administrador (admin)</option>}
                  {isMaster && <option value="master">Gestor Master (master)</option>}
                </select>
              </div>

              {/* Unidade / Loja */}
              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <label htmlFor="wl-store" className="block text-[11px] font-bold text-slate-800">
                  Aba LOJA (Unidade)
                </label>
                <select
                  id="wl-store"
                  disabled={isStoreManager || jobTitle === 'Diretor Regional'}
                  value={isStoreManager ? profile?.storeCode || '' : selectedStoreCode}
                  onChange={(e) => setSelectedStoreCode(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white disabled:bg-slate-100"
                >
                  {!isStoreManager && <option value="">Sem loja fixa (Diretor Regional)</option>}
                  {visibleStoresForForm.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} {s.name} {s.groupId ? `(${s.groupId})` : ''}
                    </option>
                  ))}
                </select>
                {role === 'user' && (selectedStoreCode || isStoreManager) && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={canPostToStore}
                      onChange={(e) => setCanPostToStore(e.target.checked)}
                      className="accent-[#003399]"
                    />
                    <span>Pode criar tarefas na Loja</span>
                  </label>
                )}
              </div>

              {/* GGL */}
              <div className="p-2 rounded-xl bg-blue-50/60 border border-blue-200 space-y-1.5">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#003399] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasGroupAccess}
                    onChange={(e) => setHasGroupAccess(e.target.checked)}
                    className="accent-[#003399]"
                  />
                  <span>Liberar Aba GGL</span>
                </label>

                <select
                  aria-label="Selecionar GGL"
                  disabled={!isMaster}
                  value={isMaster ? selectedGroupId : profile?.groupId || ''}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg border border-blue-300 text-xs bg-white disabled:bg-slate-100"
                >
                  {groups.length === 0 && <option value="GGL 04">GGL 04</option>}
                  {groups.map((g) => (
                    <option key={g.id} value={g.name}>
                      {g.name}
                    </option>
                  ))}
                </select>
                {hasGroupAccess && role === 'user' && !isStoreManager && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={canPostToGroup}
                      onChange={(e) => setCanPostToGroup(e.target.checked)}
                      className="accent-[#003399]"
                    />
                    <span>Pode criar tarefas na GGL</span>
                  </label>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#003399] hover:bg-[#0044CC] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar Colaborador na Whitelist'}
              </button>
            </div>
              </>
            )}
          </form>

          {/* Lista de Colaboradores agrupados por Unidade (Aba LOJA) em menus colapsáveis */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
              Colaboradores Autorizados ({users.length})
            </div>
            <div className="divide-y divide-slate-200">
              {groupedStoreUnits.map((unit) => {
                const isUnitOpen = Boolean(openStoreGroups[unit.key]);
                return (
                  <div key={unit.key}>
                    <button
                      type="button"
                      onClick={() => toggleStoreGroup(unit.key)}
                      aria-expanded={isUnitOpen}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <Store className="w-4 h-4 text-[#003399] shrink-0" aria-hidden="true" />
                        <span className="text-xs sm:text-sm font-extrabold text-[#003399] truncate">
                          {unit.label}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-extrabold shrink-0">
                          {unit.members.length}
                        </span>
                        {unit.pendingCount > 0 && (
                          <span
                            title={`${unit.pendingCount} solicitação(ões) pendente(s) nesta unidade`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFCC00] text-[#003399] text-[10px] font-black shadow-2xs shrink-0"
                          >
                            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>
                              {unit.pendingCount}{' '}
                              {unit.pendingCount === 1 ? 'solicitação' : 'solicitações'}
                            </span>
                          </span>
                        )}
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-[#003399] shrink-0 transition-transform duration-200 ${
                          isUnitOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {isUnitOpen && (
                      <div className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/40">
                        {unit.members.length === 0 ? (
                          <p className="px-4 py-3 text-xs text-slate-500">
                            Nenhum colaborador autorizado nesta unidade ainda.
                          </p>
                        ) : (
                          unit.members.map((u) => (
                            <div
                              key={u.email}
                              className="p-3 bg-white flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/70"
                            >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {u.chapa && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-[#003399] text-white font-mono text-[10px] font-bold">
                          {u.chapa}
                        </span>
                      )}
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                        {u.name || u.email}
                        {u.nickname ? ` (${u.nickname})` : ''}
                      </span>
                      {u.jobTitle && (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-sm bg-amber-100 text-amber-900">
                          {u.jobTitle}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-extrabold uppercase px-1.5 py-0.2 rounded-full ${
                          u.active ? 'bg-green-100 text-[#16A34A]' : 'bg-red-100 text-[#B91C1C]'
                        }`}
                      >
                        {u.active ? 'Ativo' : 'Bloqueado'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {u.email} • Perfil: <strong className="uppercase">{u.role}</strong>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                        <Store className="w-3 h-3" aria-hidden="true" />
                        {u.storeCode ? `${u.storeCode} ${u.storeName}` : 'Diretor Regional (Todas as lojas da GGL)'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          u.hasGroupAccess && u.groupId
                            ? 'bg-blue-50 text-[#003399]'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        <Building2 className="w-3 h-3" aria-hidden="true" />
                        {u.hasGroupAccess && u.groupId ? `GGL: ${u.groupId}` : u.groupId ? `${u.groupId} (Aba GGL oculta)` : 'Sem GGL'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => loadUserIntoForm(u)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold text-[#003399] hover:bg-blue-50 cursor-pointer"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleGroupAccess(u)}
                      className="px-2 py-1 rounded-lg border border-blue-200 text-[11px] font-bold text-[#003399] hover:bg-blue-50 cursor-pointer"
                    >
                      {u.hasGroupAccess ? 'Revogar GGL' : 'Liberar GGL'}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleActive(u)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        u.active
                          ? 'bg-amber-50 text-amber-800 border border-amber-300'
                          : 'bg-green-50 text-[#16A34A] border border-green-300'
                      }`}
                    >
                      {u.active ? (
                        <Ban className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>{u.active ? 'Bloquear' : 'Ativar'}</span>
                    </button>

                    {isMaster &&
                      u.role !== 'master' &&
                      u.email.toLowerCase() !== 'tofani100@gmail.com' &&
                      u.email.toLowerCase() !== profile?.email?.toLowerCase() && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteEmail((prev) => (prev === u.email ? null : u.email))
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 text-[#B91C1C] border border-red-200 hover:bg-red-100 text-[11px] font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>Excluir</span>
                        </button>
                      )}
                  </div>

                  {confirmDeleteEmail === u.email && (
                    <div className="w-full mt-2 p-2.5 rounded-xl bg-red-50 border border-red-300 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-red-900">
                        Excluir definitivamente{' '}
                        <span className="underline">{u.name || u.email}</span>? Essa ação remove o
                        usuário da Whitelist.
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEmail(null)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleDeleteUserPermanently(u)}
                          className="px-2.5 py-1 rounded-lg bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                        >
                          Confirmar Exclusão
                        </button>
                      </div>
                    </div>
                  )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* SEÇÃO 2: GRUPOS REGIONAIS (ex: GGL 04) */}
      {section === 'groups' && (
        <div className="space-y-3">
          <form
            onSubmit={handleCreateGroup}
            className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5"
          >
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003399]">
              Criar Grupo de Unidades (ex: GGL 04)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="Nome do Grupo (ex: GGL 04)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
              />
              <input
                type="text"
                value={newGroupDesc}
                onChange={(e) => setNewGroupDesc(e.target.value)}
                placeholder="Descrição opcional (ex: Regional Paraná - 50 lojas)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#003399] text-white text-xs font-extrabold cursor-pointer"
              >
                Cadastrar Grupo
              </button>
            </div>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {groups.map((g) => {
              const linkedStores = stores.filter((s) => s.groupId === g.name);
              const linkedMembers = users.filter((u) => u.hasGroupAccess && u.groupId === g.name);
              return (
                <div key={g.id} className="p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <BadgeCheck className="w-4 h-4 text-[#003399]" aria-hidden="true" />
                      <span className="text-sm font-extrabold text-slate-900">{g.name}</span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#003399]">
                        {linkedStores.length} loja(s)
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {linkedMembers.length} selecionado(s)
                      </span>
                    </div>
                    {g.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{g.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteDoc(doc(db, 'groups', g.id))}
                    aria-label={`Excluir grupo ${g.name}`}
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SEÇÃO 3: UNIDADES DE NEGÓCIO / LOJAS (Código + Nome) */}
      {section === 'stores' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Cadastro unitário */}
            <form
              onSubmit={handleCreateStore}
              className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5"
            >
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003399]">
                Cadastrar Unidade / Loja
              </h2>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  maxLength={10}
                  value={newStoreCode}
                  onChange={(e) => setNewStoreCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="Cód (730)"
                  className="px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                />
                <input
                  type="text"
                  required
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  placeholder="São José dos Pinhais"
                  className="col-span-2 px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={newStoreGroupId}
                  onChange={(e) => setNewStoreGroupId(e.target.value)}
                  className="flex-1 px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  {groups.length === 0 && <option value="GGL 04">GGL 04</option>}
                  {groups.map((g) => (
                    <option key={g.id} value={g.name}>
                      Grupo: {g.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#003399] text-white text-xs font-extrabold cursor-pointer"
                >
                  Adicionar Loja
                </button>
              </div>
            </form>

            {/* Importação rápida em lote (até 50+ lojas de uma vez) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003399] flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Importação Rápida em Lote (1 loja por linha)</span>
              </h2>
              <textarea
                rows={3}
                value={bulkStoresText}
                onChange={(e) => setBulkStoresText(e.target.value)}
                placeholder={'730 São José dos Pinhais\n736 Praça Tiradentes\n741 Fazenda Rio Grande'}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-mono"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving || !bulkStoresText.trim()}
                  onClick={handleBulkImportStores}
                  className="px-3.5 py-1.5 rounded-xl bg-[#FFCC00] text-[#003399] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  Importar Lote para {newStoreGroupId || 'Grupo'}
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
              Unidades Cadastradas ({stores.length})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-slate-100">
              {stores.map((s) => (
                <div
                  key={s.code}
                  className="bg-white px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded-sm bg-[#003399] text-white font-mono text-[10px] font-bold">
                        {s.code}
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {s.name}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Grupo: <strong>{s.groupId || 'Sem grupo'}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteDoc(doc(db, 'stores', s.code))}
                    aria-label={`Excluir loja ${s.code}`}
                    className="p-1 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
