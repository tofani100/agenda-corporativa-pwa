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
} from 'lucide-react';
import { db } from '../services/firebase';
import { AuthorizedUser, UserRole } from '../types';
import { useAuth } from '../contexts/AuthContext';

interface MasterPanelProps {
  onBack: () => void;
}

export const MasterPanel: React.FC<MasterPanelProps> = ({ onBack }) => {
  const { profile } = useAuth();
  const [users, setUsers] = useState<AuthorizedUser[]>([]);
  const [email, setEmail] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [role, setRole] = useState<UserRole>('user');
  const [groupId, setGroupId] = useState<string>(
    profile?.groupId || 'pernambucanas_loja_01'
  );
  const [canPostToGroup, setCanPostToGroup] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'authorized_users'), (snap) => {
      const list: AuthorizedUser[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          email: d.id,
          name: data.name || '',
          role: data.role || 'user',
          canPostToGroup: Boolean(data.canPostToGroup),
          groupId: data.groupId || 'pernambucanas_loja_01',
          active: Boolean(data.active),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
        });
      });
      list.sort((a, b) => a.email.localeCompare(b.email));
      setUsers(list);
    });

    return () => unsub();
  }, []);

  const handleAuthorizeUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return;

    setSaving(true);
    setFeedback(null);
    try {
      const existing = users.find((u) => u.email === cleanEmail);
      const ref = doc(db, 'authorized_users', cleanEmail);

      if (existing) {
        await updateDoc(ref, {
          name: name.trim() || existing.name || '',
          role,
          canPostToGroup: role === 'master' || role === 'admin' ? true : canPostToGroup,
          groupId: groupId.trim() || 'pernambucanas_loja_01',
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          email: cleanEmail,
          name: name.trim(),
          role,
          canPostToGroup: role === 'master' || role === 'admin' ? true : canPostToGroup,
          groupId: groupId.trim() || 'pernambucanas_loja_01',
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      setEmail('');
      setName('');
      setRole('user');
      setCanPostToGroup(false);
      setFeedback(`E-mail "${cleanEmail}" autorizado com sucesso na Whitelist.`);
    } catch (err: any) {
      setFeedback(`Erro ao salvar usuário: ${err?.message || 'verifique permissões'}`);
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

  const changeRole = async (u: AuthorizedUser, nextRole: UserRole) => {
    if (u.email === profile?.email && nextRole !== 'master') {
      setFeedback('Proteção ativa: mantenha sua própria conta como Master.');
      return;
    }
    await updateDoc(doc(db, 'authorized_users', u.email), {
      role: nextRole,
      canPostToGroup: nextRole === 'master' || nextRole === 'admin' ? true : u.canPostToGroup,
      updatedAt: serverTimestamp(),
    });
  };

  const toggleCanPost = async (u: AuthorizedUser) => {
    await updateDoc(doc(db, 'authorized_users', u.email), {
      canPostToGroup: !u.canPostToGroup,
      updatedAt: serverTimestamp(),
    });
  };

  const removeUser = async (u: AuthorizedUser) => {
    if (u.email === profile?.email) {
      setFeedback('Proteção ativa: você não pode excluir seu próprio registro Master.');
      return;
    }
    await deleteDoc(doc(db, 'authorized_users', u.email));
  };

  return (
    <main className="max-w-4xl mx-auto px-3 py-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#003399]" aria-hidden="true" />
            <span>Gestão de Whitelist & Perfis (Master)</span>
          </h1>
          <p className="text-xs text-slate-600">
            Somente e-mails ativos abaixo conseguem autenticar na Agenda Corporativa.
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#003399] hover:bg-blue-50 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Voltar à Agenda</span>
        </button>
      </div>

      {feedback && (
        <div className="px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-[#003399]">
          {feedback}
        </div>
      )}

      {/* Formulário de Autorização */}
      <form
        onSubmit={handleAuthorizeUser}
        className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#003399] flex items-center gap-1.5">
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          <span>Autorizar Novo Colaborador / Gestor</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="wl-email" className="block text-xs font-bold text-slate-700 mb-1">
              E-mail do Colaborador *
            </label>
            <input
              id="wl-email"
              type="email"
              required
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colaborador@pernambucanas.com.br"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="wl-name" className="block text-xs font-bold text-slate-700 mb-1">
              Nome / Identificação
            </label>
            <input
              id="wl-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: João Loja 01"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="wl-role" className="block text-xs font-bold text-slate-700 mb-1">
              Perfil (RBAC)
            </label>
            <select
              id="wl-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="user">Usuário Comum</option>
              <option value="admin">Administrador</option>
              <option value="master">Gestor Master</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <label htmlFor="wl-group" className="text-xs font-bold text-slate-700">
                Unidade/Grupo:
              </label>
              <input
                id="wl-group"
                type="text"
                required
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-mono"
              />
            </div>

            {role === 'user' && (
              <label
                htmlFor="wl-canpost"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <input
                  id="wl-canpost"
                  type="checkbox"
                  checked={canPostToGroup}
                  onChange={(e) => setCanPostToGroup(e.target.checked)}
                  className="w-4 h-4 accent-[#003399]"
                />
                <span>Permitir criar tarefas no Grupo (canPostToGroup)</span>
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-[#003399] hover:bg-[#0044CC] text-white text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Autorizando...' : 'Autorizar E-mail'}
          </button>
        </div>
      </form>

      {/* Lista de Usuários Autorizados */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Usuários Cadastrados ({users.length})
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {users.map((u) => (
            <div
              key={u.email}
              className="p-3 sm:px-4 flex flex-wrap items-center justify-between gap-2.5 hover:bg-slate-50/70"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 truncate">{u.email}</span>
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                      u.active
                        ? 'bg-green-100 text-[#16A34A]'
                        : 'bg-red-100 text-[#B91C1C]'
                    }`}
                  >
                    {u.active ? 'Ativo' : 'Bloqueado'}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {u.name ? `${u.name} • ` : ''}Grupo: <code className="font-mono">{u.groupId}</code>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Perfil de ${u.email}`}
                  value={u.role}
                  onChange={(e) => changeRole(u, e.target.value as UserRole)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                >
                  <option value="user">user</option>
                  <option value="admin">admin</option>
                  <option value="master">master</option>
                </select>

                {u.role === 'user' && (
                  <button
                    type="button"
                    onClick={() => toggleCanPost(u)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      u.canPostToGroup
                        ? 'bg-blue-50 border-[#0044CC] text-[#003399]'
                        : 'bg-white border-slate-300 text-slate-500'
                    }`}
                  >
                    {u.canPostToGroup ? 'Posta no Grupo' : 'Só Individual'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => toggleActive(u)}
                  title={u.active ? 'Bloquear acesso' : 'Reativar acesso'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                    u.active
                      ? 'bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100'
                      : 'bg-green-50 text-[#16A34A] border border-green-300 hover:bg-green-100'
                  }`}
                >
                  {u.active ? (
                    <>
                      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Bloquear</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ativar</span>
                    </>
                  )}
                </button>

                {u.email !== profile?.email && (
                  <button
                    type="button"
                    onClick={() => removeUser(u)}
                    aria-label={`Remover ${u.email} da whitelist`}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
};
