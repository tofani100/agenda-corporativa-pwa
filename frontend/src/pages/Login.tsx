import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import {
  Lock,
  Eye,
  EyeOff,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  Clock,
  CheckCircle2,
  LogOut,
  Building2,
  ChevronDown,
  ChevronUp,
  Mail,
} from 'lucide-react';
import { db } from '../services/firebase';
import { CorporateGroup, isRegionalJobTitle, JOB_TITLE_OPTIONS, JobTitle, StoreUnit } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { VersionFooter } from '../components/VersionFooter';

export const Login: React.FC = () => {
  const {
    pendingApprovalUser,
    loginWithEmail,
    registerFirstAccess,
    sendPasswordReset,
    loginWithGoogle,
    loginWithApple,
    submitAccessRequestDetails,
    logout,
    unauthorizedMessage,
    clearUnauthorizedMessage,
  } = useAuth();

  const [showEmailOptions, setShowEmailOptions] = useState<boolean>(false);
  const [isFirstAccess, setIsFirstAccess] = useState<boolean>(false);
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formMessage, setFormMessage] = useState<{
    type: 'error' | 'info';
    text: string;
  } | null>(null);

  // Catálogo real de GGLs e Lojas carregado quando o usuário solicita acesso
  const [groups, setGroups] = useState<CorporateGroup[]>([]);
  const [stores, setStores] = useState<StoreUnit[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(false);

  // Formulário obrigatório de solicitação de acesso (Cargo + GGL + Loja + Chapa + Nome)
  const [reqJobTitle, setReqJobTitle] = useState<JobTitle>('Assessor de Clientes');
  const [reqGroupId, setReqGroupId] = useState<string>('');
  const [reqStoreCode, setReqStoreCode] = useState<string>('');
  const [reqChapa, setReqChapa] = useState<string>('');
  const [reqName, setReqName] = useState<string>('');
  const [reqNickname, setReqNickname] = useState<string>('');
  const [reqSent, setReqSent] = useState<boolean>(false);
  const [reqError, setReqError] = useState<string | null>(null);

  const isRegionalOnly = isRegionalJobTitle(reqJobTitle);

  useEffect(() => {
    if (!pendingApprovalUser) return;
    const ex = pendingApprovalUser.existingRequest;
    setReqName(ex?.name || pendingApprovalUser.name || '');
    setReqChapa(ex?.chapa || '');
    setReqNickname(ex?.nickname || '');
    setReqGroupId(ex?.requestedGroupId || '');
    setReqStoreCode(ex?.requestedStoreCode || '');
    const resolvedTitle = JOB_TITLE_OPTIONS.includes(ex?.jobTitle as JobTitle)
      ? (ex?.jobTitle as JobTitle)
      : ex?.isRegionalOnly
      ? 'Diretor Regional'
      : 'Assessor de Clientes';
    setReqJobTitle(resolvedTitle);
    setReqSent(Boolean(ex?.submitted && ex?.requestedGroupId));
    setReqError(null);

    let cancelled = false;
    (async () => {
      setLoadingCatalog(true);
      try {
        const [gSnap, sSnap] = await Promise.all([
          getDocs(collection(db, 'groups')),
          getDocs(collection(db, 'stores')),
        ]);
        if (cancelled) return;
        const gList: CorporateGroup[] = [];
        gSnap.forEach((d) => {
          const data = d.data();
          if (data.active !== false) {
            gList.push({
              id: d.id,
              name: String(data.name || d.id),
              description: String(data.description || ''),
              active: true,
            });
          }
        });
        gList.sort((a, b) => a.name.localeCompare(b.name));
        setGroups(gList);

        const sList: StoreUnit[] = [];
        sSnap.forEach((d) => {
          const data = d.data();
          if (data.active !== false) {
            sList.push({
              code: String(data.code || d.id),
              name: String(data.name || ''),
              groupId: String(data.groupId || ''),
              active: true,
            });
          }
        });
        sList.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
        setStores(sList);
      } catch (err) {
        console.warn('[Catalog Load Error]:', err);
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pendingApprovalUser]);

  const storesForSelectedGroup = useMemo(() => {
    if (!reqGroupId) return [];
    return stores.filter((s) => s.groupId === reqGroupId);
  }, [stores, reqGroupId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMessage(null);
    clearUnauthorizedMessage();
    setSubmitting(true);

    try {
      if (isFirstAccess) {
        await registerFirstAccess(fullName, email, password);
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err: any) {
      const code = err?.code || err?.message || '';
      if (
        code.includes('invalid-credential') ||
        code.includes('wrong-password') ||
        code.includes('user-not-found')
      ) {
        setFormMessage({
          type: 'error',
          text: 'Credenciais inválidas. Se este for seu 1º acesso, alterne para "Primeiro Acesso" ou entre com Google.',
        });
      } else if (code.includes('email-already-in-use')) {
        setFormMessage({
          type: 'info',
          text: 'Este e-mail já possui senha cadastrada. Utilize a aba "Entrar" ou recupere sua senha.',
        });
        setIsFirstAccess(false);
      } else if (code.includes('weak-password')) {
        setFormMessage({
          type: 'error',
          text: 'Escolha uma senha com pelo menos 6 caracteres.',
        });
      } else {
        setFormMessage({
          type: 'error',
          text: 'Não foi possível concluir a autenticação. Verifique sua conexão e tente novamente.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSocialLogin = async (provider: 'google' | 'apple') => {
    setFormMessage(null);
    clearUnauthorizedMessage();
    setSubmitting(true);
    try {
      if (provider === 'google') {
        await loginWithGoogle();
      } else {
        await loginWithApple();
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (!code.includes('popup-closed-by-user')) {
        setFormMessage({
          type: 'error',
          text:
            provider === 'apple'
              ? 'Login Apple requer certificado Apple Developer configurado ou utilize Google / E-mail.'
              : 'Falha ao autenticar com o provedor selecionado.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setFormMessage({
        type: 'info',
        text: 'Preencha seu e-mail acima para receber o link de redefinição.',
      });
      return;
    }
    try {
      await sendPasswordReset(email);
      setFormMessage({
        type: 'info',
        text: `Link de redefinição enviado para ${email.trim().toLowerCase()}.`,
      });
    } catch {
      setFormMessage({
        type: 'error',
        text: 'Não foi possível enviar o e-mail de redefinição. Verifique o endereço informado.',
      });
    }
  };

  const handleSendPendingDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqError(null);

    if (!reqGroupId) {
      setReqError('Selecione a qual GGL você pertence.');
      return;
    }
    if (!isRegionalOnly && !reqStoreCode) {
      setReqError('Selecione a sua Loja.');
      return;
    }
    if (!reqName.trim()) {
      setReqError('Informe seu nome completo.');
      return;
    }

    const matchedStore = stores.find((s) => s.code === reqStoreCode);

    setSubmitting(true);
    try {
      await submitAccessRequestDetails({
        chapa: reqChapa,
        name: reqName.trim(),
        nickname: reqNickname.trim(),
        jobTitle: reqJobTitle,
        requestedGroupId: reqGroupId,
        requestedStoreCode: isRegionalOnly ? '' : reqStoreCode,
        requestedStoreName: isRegionalOnly ? '' : matchedStore?.name || '',
        isRegionalOnly,
      });
      setReqSent(true);
    } catch (err: any) {
      setReqError(err?.message || 'Erro ao enviar solicitação. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedStoreObj = stores.find((s) => s.code === reqStoreCode);

  return (
    <div className="min-h-dvh flex flex-col justify-between bg-[#F4F6F9]">
      {/* Faixa institucional Pernambucanas */}
      <div className="w-full bg-[#003399] text-white py-5 px-4 shadow-md safe-top">
        <div className="max-w-md mx-auto flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FFCC00] text-[#003399] font-black text-lg flex items-center justify-center shadow-xs shrink-0">
            P
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
              Agenda Corporativa Pernambucanas
            </h1>
            <p className="text-xs text-blue-100 flex items-center gap-1 mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#FFCC00]" aria-hidden="true" />
              <span>Acesso Controlado por Aprovação do Gestor</span>
            </p>
          </div>
        </div>
      </div>

      {/* Tela de Solicitação Obrigatória de Vínculo (GGL + Loja ou Diretor Regional) */}
      {pendingApprovalUser ? (
        <main className="flex-1 flex items-start sm:items-center justify-center px-4 py-5">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-5 space-y-4">
            {reqSent ? (
              <div className="space-y-3.5">
                <div className="p-4 rounded-xl bg-green-50 border border-green-200 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#16A34A]">
                    <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span>Solicitação enviada para aprovação!</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Assim que o Gestor Master, Diretor Regional da sua GGL ou Gerente da sua Loja
                    aprovar seu perfil, esta tela abrirá sua agenda automaticamente.
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#F4F6F9] border border-slate-200 text-xs space-y-1.5">
                  <p>
                    <span className="text-slate-500">E-mail:</span>{' '}
                    <strong>{pendingApprovalUser.email}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Cargo:</span>{' '}
                    <strong className="text-[#003399]">{reqJobTitle}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Colaborador:</span>{' '}
                    <strong>
                      {reqChapa ? `${reqChapa} • ` : ''}
                      {reqName}
                      {reqNickname ? ` (${reqNickname})` : ''}
                    </strong>
                  </p>
                  <p>
                    <span className="text-slate-500">GGL:</span>{' '}
                    <strong className="text-[#003399]">{reqGroupId}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Unidade / Loja:</span>{' '}
                    <strong>
                      {isRegionalOnly
                        ? `${reqJobTitle} (Acompanha todas as lojas da GGL)`
                        : `${reqStoreCode} ${selectedStoreObj?.name || ''}`}
                    </strong>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReqSent(false)}
                    className="flex-1 py-2 rounded-xl border border-slate-300 text-xs font-bold text-[#003399] hover:bg-blue-50 cursor-pointer"
                  >
                    Corrigir dados
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    className="flex-1 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Outra conta</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSendPendingDetails} className="space-y-3.5">
                <div className="p-3 rounded-xl bg-amber-50 border border-[#FFCC00] flex items-start gap-2">
                  <Clock className="w-4 h-4 text-[#003399] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs text-slate-800">
                    <p className="font-extrabold text-[#003399]">Complete seu pedido de acesso</p>
                    <p className="text-[11px] text-slate-600 break-all">
                      Conta: <strong>{pendingApprovalUser.email}</strong>
                    </p>
                  </div>
                </div>

                {reqError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700"
                  >
                    {reqError}
                  </div>
                )}

                {/* 1. Cargo (em ordem de maior frequência na operação) */}
                <div>
                  <label htmlFor="req-job-title" className="block text-[11px] font-bold text-slate-700 mb-1">
                    1. Qual é o seu cargo? *
                  </label>
                  <select
                    id="req-job-title"
                    required
                    value={reqJobTitle}
                    onChange={(e) => {
                      const next = e.target.value as JobTitle;
                      setReqJobTitle(next);
                      if (isRegionalJobTitle(next)) {
                        setReqStoreCode('');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:border-[#0044CC]"
                  >
                    {JOB_TITLE_OPTIONS.map((title) => (
                      <option key={title} value={title}>
                        {title}
                      </option>
                    ))}
                  </select>
                  {isRegionalOnly && (
                    <p className="text-[11px] text-[#003399] font-semibold mt-1 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Vinculado à GGL (poderá escolher qualquer loja do grupo para acompanhar).</span>
                    </p>
                  )}
                </div>

                {/* 2. Escolha obrigatória da GGL */}
                <div>
                  <label htmlFor="req-group" className="block text-[11px] font-bold text-slate-700 mb-1">
                    2. Qual é a sua GGL? *
                  </label>
                  <select
                    id="req-group"
                    required
                    disabled={loadingCatalog}
                    value={reqGroupId}
                    onChange={(e) => {
                      setReqGroupId(e.target.value);
                      setReqStoreCode('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:border-[#0044CC]"
                  >
                    <option value="">
                      {loadingCatalog ? 'Carregando GGLs...' : 'Selecione a GGL...'}
                    </option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.name}>
                        {g.name} {g.description ? `— ${g.description}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. Escolha da Loja (filtrada pela GGL escolhida) */}
                {!isRegionalOnly && (
                  <div>
                    <label htmlFor="req-store" className="block text-[11px] font-bold text-slate-700 mb-1">
                      3. Qual é a sua Unidade / Loja? *
                    </label>
                    <select
                      id="req-store"
                      required
                      disabled={!reqGroupId}
                      value={reqStoreCode}
                      onChange={(e) => setReqStoreCode(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:border-[#0044CC] disabled:bg-slate-100"
                    >
                      <option value="">
                        {!reqGroupId
                          ? 'Primeiro selecione a GGL acima'
                          : storesForSelectedGroup.length === 0
                          ? `Nenhuma loja cadastrada em ${reqGroupId}`
                          : 'Selecione sua Loja...'}
                      </option>
                      {storesForSelectedGroup.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* 4. Chapa, Nome Completo e Apelido */}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="req-chapa" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      Chapa (6 díg.) *
                    </label>
                    <input
                      id="req-chapa"
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      value={reqChapa}
                      onChange={(e) => setReqChapa(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000123"
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="req-nick" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      Apelido (como é chamado)
                    </label>
                    <input
                      id="req-nick"
                      type="text"
                      value={reqNickname}
                      onChange={(e) => setReqNickname(e.target.value)}
                      placeholder="Ex: Ana"
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="req-name" className="block text-[11px] font-bold text-slate-700 mb-0.5">
                    Nome completo *
                  </label>
                  <input
                    id="req-name"
                    type="text"
                    required
                    value={reqName}
                    onChange={(e) => setReqName(e.target.value)}
                    placeholder="Ex: Ana Paula Souza"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-[#003399] hover:bg-[#0044CC] text-white font-extrabold text-xs shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Enviando solicitação...' : 'Enviar Solicitação para Aprovação'}
                </button>

                <button
                  type="button"
                  onClick={logout}
                  className="w-full py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Usar outra conta</span>
                </button>
              </form>
            )}
          </div>
        </main>
      ) : (
        /* Cartão Principal de Login */
        <main className="flex-1 flex items-start sm:items-center justify-center px-4 py-6">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-5 sm:p-6 space-y-4">
            {unauthorizedMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-[#FEF2F2] border border-red-300 text-[#991B1B] text-xs font-semibold flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{unauthorizedMessage}</span>
              </div>
            )}

            {formMessage && (
              <div
                role="alert"
                className={`p-3 rounded-xl text-xs font-semibold border ${
                  formMessage.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : 'bg-blue-50 border-blue-200 text-[#003399]'
                }`}
              >
                {formMessage.text}
              </div>
            )}

            {/* Destaque Principal: Acesso com Google */}
            <div className="space-y-3">
              <div className="text-center space-y-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-extrabold uppercase tracking-wide text-[#003399]">
                  Acesso Recomendado
                </span>
                <h2 className="text-base font-extrabold text-slate-900">
                  Entre com sua conta Google
                </h2>
                <p className="text-xs text-slate-500">
                  Mais rápido, seguro e sem precisar decorar senha.
                </p>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSocialLogin('google')}
                className="w-full py-3.5 px-4 rounded-xl bg-[#003399] hover:bg-[#0044CC] text-white font-extrabold text-sm flex items-center justify-center gap-3 shadow-md transition cursor-pointer disabled:opacity-60"
              >
                <span className="w-7 h-7 rounded-lg bg-white flex items-center justify-center shrink-0 shadow-2xs">
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#003399]" aria-hidden="true" />
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                  )}
                </span>
                <span>Entrar com Google</span>
              </button>
            </div>

            {/* Menu Colapsável: Demais opções (E-mail e Senha / Primeiro Acesso) */}
            <div className="pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowEmailOptions((v) => !v)}
                aria-expanded={showEmailOptions}
                className="w-full py-2.5 px-3 rounded-xl bg-[#F4F6F9] hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs flex items-center justify-between gap-2 transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#003399]" aria-hidden="true" />
                  <span>Outras opções de acesso (E-mail e Senha)</span>
                </span>
                {showEmailOptions ? (
                  <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                )}
              </button>

              {showEmailOptions && (
                <div className="mt-3.5 space-y-4">
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F4F6F9]">
                    <button
                      type="button"
                      onClick={() => setIsFirstAccess(false)}
                      className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                        !isFirstAccess
                          ? 'bg-[#003399] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Entrar
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsFirstAccess(true)}
                      className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                        isFirstAccess
                          ? 'bg-[#003399] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Primeiro Acesso
                    </button>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-3.5">
                    {isFirstAccess && (
                      <div>
                        <label
                          htmlFor="fullname"
                          className="block text-xs font-bold text-slate-700 mb-1"
                        >
                          Nome completo
                        </label>
                        <input
                          type="text"
                          id="fullname"
                          name="fullname"
                          autoComplete="name"
                          required
                          enterKeyHint="next"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Ex: Ana Paula Souza"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0044CC]"
                        />
                      </div>
                    )}

                    <div>
                      <label htmlFor="email" className="block text-xs font-bold text-slate-700 mb-1">
                        Seu e-mail (pessoal ou corporativo)
                      </label>
                      <input
                        type="email"
                        id="email"
                        name="email"
                        autoComplete="username"
                        spellCheck={false}
                        required
                        enterKeyHint="next"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nome.sobrenome@gmail.com"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0044CC]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="password" className="text-xs font-bold text-slate-700">
                          {isFirstAccess ? 'Criar senha de acesso' : 'Senha'}
                        </label>
                        {!isFirstAccess && (
                          <button
                            type="button"
                            onClick={handleForgotPassword}
                            className="text-[11px] font-semibold text-[#0044CC] hover:underline cursor-pointer"
                          >
                            Esqueci minha senha
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          id="password"
                          name="password"
                          autoComplete={isFirstAccess ? 'new-password' : 'current-password'}
                          required
                          minLength={6}
                          enterKeyHint="done"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0044CC]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3 px-4 rounded-xl bg-[#003399] hover:bg-[#0044CC] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer disabled:opacity-60"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Lock className="w-4 h-4 text-[#FFCC00]" aria-hidden="true" />
                      )}
                      <span>
                        {isFirstAccess ? 'Solicitar / Ativar Acesso' : 'Entrar na Agenda'}
                      </span>
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      <VersionFooter />
    </div>
  );
};
