import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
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
} from 'lucide-react';
import { db } from '../services/firebase';
import {
  AccessRequest,
  AuthorizedUser,
  CorporateGroup,
  StoreUnit,
  UserRole,
} from '../types';
import { useAuth } from '../contexts/AuthContext';

interface MasterPanelProps {
  onBack: () => void;
}

type MasterSection = 'users' | 'groups' | 'stores';

export const MasterPanel: React.FC<MasterPanelProps> = ({ onBack }) => {
  const { profile } = useAuth();
  const [section, setSection] = useState<MasterSection>('users');

  const [users, setUsers] = useState<AuthorizedUser[]>([]);
  const [pendingRequests, setPendingRequests] = useState<AccessRequest[]>([]);
  const [quickApproveOpts, setQuickApproveOpts] = useState<
    Record<
      string,
      { groupId: string; storeCode: string; hasGroupAccess: boolean; role: UserRole }
    >
  >({});
  const [groups, setGroups] = useState<CorporateGroup[]>([]);
  const [stores, setStores] = useState<StoreUnit[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  // Form Colaborador (Whitelist + Chapa + Apelido + Loja + Grupo)
  const [email, setEmail] = useState<string>('');
  const [chapa, setChapa] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [nickname, setNickname] = useState<string>('');
  const [role, setRole] = useState<UserRole>('user');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(profile?.groupId || 'GGL 04');
  const [hasGroupAccess, setHasGroupAccess] = useState<boolean>(false);
  const [canPostToGroup, setCanPostToGroup] = useState<boolean>(false);
  const [selectedStoreCode, setSelectedStoreCode] = useState<string>(profile?.storeCode || '');
  const [canPostToStore, setCanPostToStore] = useState<boolean>(false);

  // Form Grupo (ex: GGL 04)
  const [newGroupName, setNewGroupName] = useState<string>('');
  const [newGroupDesc, setNewGroupDesc] = useState<string>('');

  // Form Loja (Código + Nome) + Importação em lote
  const [newStoreCode, setNewStoreCode] = useState<string>('');
  const [newStoreName, setNewStoreName] = useState<string>('');
  const [newStoreGroupId, setNewStoreGroupId] = useState<string>(profile?.groupId || 'GGL 04');
  const [bulkStoresText, setBulkStoresText] = useState<string>('');

  useEffect(() => {
    const unsubUsers = onSnapshot(collection(db, 'authorized_users'), (snap) => {
      const list: AuthorizedUser[] = [];
      snap.forEach((d) => {
        const data = d.data();
        const grp = String(data.groupId || '');
        list.push({
          email: d.id,
          chapa: String(data.chapa || ''),
          name: String(data.name || ''),
          nickname: String(data.nickname || ''),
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

    const unsubRequests = onSnapshot(collection(db, 'access_requests'), (snap) => {
      const list: AccessRequest[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          email: d.id,
          uid: String(data.uid || ''),
          name: String(data.name || ''),
          chapa: String(data.chapa || ''),
          nickname: String(data.nickname || ''),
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
  }, []);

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

    const resolvedGroup =
      req.requestedGroupId || matchedStore?.groupId || '';

    return {
      groupId: resolvedGroup,
      storeCode: req.isRegionalOnly ? '' : matchedStore?.code || req.requestedStoreCode || '',
      hasGroupAccess: Boolean(req.isRegionalOnly || resolvedGroup),
      role: 'user' as UserRole,
    };
  };

  const handleQuickApprove = async (req: AccessRequest) => {
    const opt = getQuickOpt(req);
    if (!opt.groupId && !opt.storeCode) {
      setFeedback('Selecione pelo menos uma GGL (Grupo) ou Loja antes de aprovar.');
      return;
    }

    const matchedStore = stores.find((s) => s.code === opt.storeCode);
    const grpName = opt.groupId || matchedStore?.groupId || '';

    setSaving(true);
    setFeedback(null);
    try {
      await setDoc(doc(db, 'authorized_users', req.email), {
        email: req.email,
        chapa: req.chapa || '',
        name: req.name || req.email.split('@')[0],
        nickname: req.nickname || '',
        role: opt.role,
        groupId: opt.hasGroupAccess ? grpName : '',
        hasGroupAccess: Boolean(opt.hasGroupAccess && grpName),
        canPostToGroup: Boolean(opt.hasGroupAccess && opt.role !== 'user'),
        storeCode: matchedStore ? matchedStore.code : opt.storeCode,
        storeName: matchedStore ? matchedStore.name : req.requestedStoreName || '',
        canPostToStore: Boolean(opt.storeCode && opt.role !== 'user'),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await deleteDoc(doc(db, 'access_requests', req.email));
      setFeedback(
        `Acesso de "${req.chapa ? `${req.chapa} ` : ''}${req.name || req.email}" aprovado em ${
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

    const matchedStore = stores.find((s) => s.code === selectedStoreCode);
    const effectiveGroup = hasGroupAccess ? selectedGroupId.trim() : '';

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
        role,
        groupId: effectiveGroup,
        hasGroupAccess: Boolean(hasGroupAccess && effectiveGroup),
        canPostToGroup:
          hasGroupAccess && (role === 'master' || role === 'admin' ? true : canPostToGroup),
        storeCode: matchedStore ? matchedStore.code : selectedStoreCode.trim(),
        storeName: matchedStore ? matchedStore.name : '',
        canPostToStore:
          Boolean(selectedStoreCode) &&
          (role === 'master' || role === 'admin' ? true : canPostToStore),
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

  const toggleGroupAccess = async (u: AuthorizedUser) => {
    const nextAccess = !u.hasGroupAccess;
    const defaultGrp = u.groupId || groups[0]?.name || 'GGL 04';
    await updateDoc(doc(db, 'authorized_users', u.email), {
      hasGroupAccess: nextAccess,
      groupId: nextAccess ? defaultGrp : '',
      updatedAt: serverTimestamp(),
    });
  };

  const loadUserIntoForm = (u: AuthorizedUser) => {
    setEmail(u.email);
    setChapa(u.chapa || '');
    setName(u.name || '');
    setNickname(u.nickname || '');
    setRole(u.role);
    setHasGroupAccess(u.hasGroupAccess);
    setSelectedGroupId(u.groupId || groups[0]?.name || 'GGL 04');
    setCanPostToGroup(u.canPostToGroup);
    setSelectedStoreCode(u.storeCode || '');
    setCanPostToStore(u.canPostToStore);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <main className="max-w-5xl mx-auto px-2.5 py-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-[#003399]" aria-hidden="true" />
            <span>Painel Gestor Master</span>
          </h1>
          <p className="text-[11px] text-slate-500">
            Controle de Colaboradores (Chapa), Grupos (GGL) e Unidades (Lojas).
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

      {/* 3 Sub-abas do Painel Master na ordem lógica: 1. Grupos → 2. Lojas → 3. Equipe */}
      <div className="grid grid-cols-3 gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
        <button
          type="button"
          onClick={() => setSection('groups')}
          className={`py-1.5 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer ${
            section === 'groups' ? 'bg-[#003399] text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>1. Grupos ({groups.length})</span>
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
                            {req.isRegionalOnly && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-blue-100 text-[#003399] text-[10px] font-extrabold">
                                Diretor Regional
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-600 break-all">{req.email}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {req.requestedGroupId ? (
                              <span className="px-1.5 py-0.5 rounded-sm bg-blue-50 text-[#003399] text-[10px] font-bold">
                                GGL solicitada: {req.requestedGroupId}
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

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 items-center">
                        {/* Seletor de Grupo (GGL) */}
                        <select
                          aria-label={`GGL para ${req.email}`}
                          value={opt.groupId}
                          onChange={(e) => {
                            const nextGrp = e.target.value;
                            setQuickApproveOpts((prev) => ({
                              ...prev,
                              [req.email]: {
                                ...opt,
                                groupId: nextGrp,
                                storeCode: '',
                                hasGroupAccess: Boolean(nextGrp),
                              },
                            }));
                          }}
                          className="px-2 py-1.5 rounded-lg border border-blue-300 text-[11px] font-bold bg-white text-[#003399]"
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
                          value={opt.storeCode}
                          onChange={(e) =>
                            setQuickApproveOpts((prev) => ({
                              ...prev,
                              [req.email]: { ...opt, storeCode: e.target.value },
                            }))
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-300 text-[11px] bg-white"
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
                          value={opt.role}
                          onChange={(e) =>
                            setQuickApproveOpts((prev) => ({
                              ...prev,
                              [req.email]: { ...opt, role: e.target.value as UserRole },
                            }))
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-300 text-[11px] bg-white"
                        >
                          <option value="user">Colaborador</option>
                          <option value="admin">Admin</option>
                          <option value="master">Master</option>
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
                          <span>Aba Grupo</span>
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
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003399]">
              Autorizar / Editar Colaborador na Whitelist
            </h2>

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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              {/* Perfil */}
              <div>
                <label htmlFor="wl-role" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  Perfil de Acesso
                </label>
                <select
                  id="wl-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="user">Colaborador (user)</option>
                  <option value="admin">Administrador (admin)</option>
                  <option value="master">Gestor Master (master)</option>
                </select>
              </div>

              {/* Unidade / Loja */}
              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <label htmlFor="wl-store" className="block text-[11px] font-bold text-slate-800">
                  Aba LOJA (Unidade de Negócio)
                </label>
                <select
                  id="wl-store"
                  value={selectedStoreCode}
                  onChange={(e) => setSelectedStoreCode(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="">Sem vínculo de Loja</option>
                  {stores.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} {s.name} {s.groupId ? `(${s.groupId})` : ''}
                    </option>
                  ))}
                </select>
                {role === 'user' && selectedStoreCode && (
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

              {/* Grupo Regional (GGL) */}
              <div className="p-2 rounded-xl bg-blue-50/60 border border-blue-200 space-y-1.5">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#003399] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasGroupAccess}
                    onChange={(e) => setHasGroupAccess(e.target.checked)}
                    className="accent-[#003399]"
                  />
                  <span>Liberar Aba GRUPO (GGL)</span>
                </label>

                {hasGroupAccess && (
                  <>
                    <select
                      aria-label="Selecionar Grupo"
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg border border-blue-300 text-xs bg-white"
                    >
                      {groups.length === 0 && <option value="GGL 04">GGL 04</option>}
                      {groups.map((g) => (
                        <option key={g.id} value={g.name}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    {role === 'user' && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={canPostToGroup}
                          onChange={(e) => setCanPostToGroup(e.target.checked)}
                          className="accent-[#003399]"
                        />
                        <span>Pode criar tarefas no Grupo</span>
                      </label>
                    )}
                  </>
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
          </form>

          {/* Lista de Colaboradores */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
              Colaboradores Autorizados ({users.length})
            </div>
            <div className="divide-y divide-slate-100">
              {users.map((u) => (
                <div
                  key={u.email}
                  className="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/70"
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
                        {u.storeCode ? `${u.storeCode} ${u.storeName}` : 'Sem Loja'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          u.hasGroupAccess && u.groupId
                            ? 'bg-blue-50 text-[#003399]'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        <Building2 className="w-3 h-3" aria-hidden="true" />
                        {u.hasGroupAccess && u.groupId ? `Grupo: ${u.groupId}` : 'Sem acesso ao Grupo'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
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
                      {u.hasGroupAccess ? 'Revogar Grupo' : 'Liberar Grupo'}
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
                  </div>
                </div>
              ))}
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
