import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  ClipboardList,
  CheckSquare,
  Square,
  Plus,
  Trash2,
  Mail,
  MessageCircle,
  Copy,
  Check,
  Loader2,
  Calendar,
  MapPin,
  Save,
  Clock,
  Pencil,
  Sparkles,
} from 'lucide-react';
import {
  StoreVisit,
  StructuralChecklistItem,
  StructuralChecklistStatus,
  UserProfile,
  VisitCommitmentItem,
  VisitProfileType,
} from '../types';
import {
  buildStoreDisplayLabel,
  buildStoreManagerEmail,
  createStoreVisit,
  deleteStoreVisit,
  fetchStoreVisits,
  formatStoreVisitReportText,
  polishVisitText,
  updateStoreVisit,
} from '../services/storeVisitService';
import { mergeSpeechText } from '../hooks/useSpeechToText';
import {
  formatRecordingTimer,
  useContinuousVoiceRecorder,
} from '../hooks/useContinuousVoiceRecorder';

interface RegionalStoreVisitPanelProps {
  storeCode: string;
  storeName: string;
  groupId: string;
  profile: UserProfile;
  visitProfileType?: VisitProfileType;
}

type VisitTopic = 'voice' | 'structural' | 'commitments';

function formatShortDateTime(date: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const RegionalStoreVisitPanel: React.FC<RegionalStoreVisitPanelProps> = ({
  storeCode,
  storeName,
  groupId,
  profile,
  visitProfileType = 'director',
}) => {
  const isVmMode = visitProfileType === 'vm';
  const [visits, setVisits] = useState<StoreVisit[]>([]);
  const [selectedVisitId, setSelectedVisitId] = useState<string>('');
  const [activeTopic, setActiveTopic] = useState<VisitTopic>('voice');
  const [loading, setLoading] = useState<boolean>(true);
  const [creating, setCreating] = useState<boolean>(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [confirmingDelete, setConfirmingDelete] = useState<boolean>(false);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);
  const [polishingTarget, setPolishingTarget] = useState<'notes' | 'commitments' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Estado local editável da visita selecionada
  const [freeNotes, setFreeNotes] = useState<string>('');
  const [structural, setStructural] = useState<StructuralChecklistItem[]>([]);
  const [commitments, setCommitments] = useState<VisitCommitmentItem[]>([]);

  // Novo compromisso / edição de compromisso
  const [newCommitmentText, setNewCommitmentText] = useState<string>('');
  const [editingCommitmentId, setEditingCommitmentId] = useState<string | null>(null);
  const [editingCommitmentText, setEditingCommitmentText] = useState<string>('');

  // Novo item opcional no checklist estrutural
  const [newStructuralQuestion, setNewStructuralQuestion] = useState<string>('');
  const [showAddStructural, setShowAddStructural] = useState<boolean>(false);

  const {
    supported: speechSupported,
    recordingTarget: listeningTarget,
    transcribingTarget,
    elapsedSec,
    error: speechError,
    startRecording,
    stopRecording,
    cancelRecording: stopListening,
  } = useContinuousVoiceRecorder();

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestVisitIdRef = useRef<string>('');
  const storeLabel = buildStoreDisplayLabel(storeCode, storeName);
  const managerEmail = buildStoreManagerEmail(storeCode);

  const selectedVisit = visits.find((v) => v.id === selectedVisitId) || null;

  // Carrega histórico de visitas ao trocar de loja
  useEffect(() => {
    let cancelled = false;
    stopListening();
    setLoading(true);
    setLoadError(null);
    setConfirmingDelete(false);
    setSaveState('idle');

    (async () => {
      try {
        // Isolamento independente: Diretor Regional e VM - Regional veem apenas suas próprias visitas; Master filtra por modo ativo
        const ownerFilter = profile.role === 'master' ? undefined : profile.uid;
        const allList = await fetchStoreVisits(storeCode, ownerFilter);
        const list = allList.filter(
          (v) => (v.visitProfileType || 'director') === visitProfileType
        );
        if (cancelled) return;
        setVisits(list);
        if (list.length > 0) {
          setSelectedVisitId(list[0].id);
        } else {
          setSelectedVisitId('');
        }
      } catch (err: any) {
        if (!cancelled) {
          console.error('[StoreVisits Load]:', err);
          setLoadError('Não foi possível carregar o histórico de visitas desta loja.');
          setVisits([]);
          setSelectedVisitId('');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [storeCode, profile.role, profile.uid, visitProfileType, stopListening]);

  // Sincroniza campos editáveis quando muda a visita selecionada
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    stopListening();
    setConfirmingDelete(false);
    setEditingCommitmentId(null);

    if (selectedVisit) {
      latestVisitIdRef.current = selectedVisit.id;
      setFreeNotes(selectedVisit.freeNotes);
      setStructural(selectedVisit.structuralChecklist);
      setCommitments(selectedVisit.commitments);
      setSaveState('saved');
    } else {
      latestVisitIdRef.current = '';
      setFreeNotes('');
      setStructural([]);
      setCommitments([]);
      setSaveState('idle');
    }
  }, [selectedVisit?.id, stopListening]);

  const persistVisitPatch = useCallback(
    async (
      visitId: string,
      patch: {
        freeNotes?: string;
        structuralChecklist?: StructuralChecklistItem[];
        commitments?: VisitCommitmentItem[];
      }
    ) => {
      if (!visitId) return;
      setSaveState('saving');
      try {
        await updateStoreVisit(visitId, patch);
        setVisits((prev) =>
          prev.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  ...(patch.freeNotes !== undefined ? { freeNotes: patch.freeNotes } : {}),
                  ...(patch.structuralChecklist !== undefined
                    ? { structuralChecklist: patch.structuralChecklist }
                    : {}),
                  ...(patch.commitments !== undefined
                    ? { commitments: patch.commitments }
                    : {}),
                  updatedAt: new Date(),
                }
              : v
          )
        );
        if (latestVisitIdRef.current === visitId) {
          setSaveState('saved');
        }
      } catch (err) {
        console.error('[StoreVisits Save]:', err);
        if (latestVisitIdRef.current === visitId) {
          setSaveState('error');
        }
      }
    },
    []
  );

  const scheduleAutoSave = useCallback(
    (patch: {
      freeNotes?: string;
      structuralChecklist?: StructuralChecklistItem[];
      commitments?: VisitCommitmentItem[];
    }) => {
      const visitId = latestVisitIdRef.current;
      if (!visitId) return;
      setSaveState('saving');
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        void persistVisitPatch(visitId, patch);
      }, 900);
    },
    [persistVisitPatch]
  );

  const handleCreateNewVisit = async () => {
    if (!storeCode || creating) return;
    setCreating(true);
    setLoadError(null);
    try {
      const created = await createStoreVisit(
        storeCode,
        storeName,
        groupId || profile.groupId || 'GGL',
        profile,
        visitProfileType
      );
      setVisits((prev) => [created, ...prev]);
      setSelectedVisitId(created.id);
      setActiveTopic('voice');
    } catch (err) {
      console.error('[Create StoreVisit]:', err);
      setLoadError('Erro ao iniciar nova visita. Tente novamente.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteCurrentVisit = async () => {
    if (!selectedVisit) return;
    stopListening();
    const idToDelete = selectedVisit.id;
    try {
      await deleteStoreVisit(idToDelete);
      const remaining = visits.filter((v) => v.id !== idToDelete);
      setVisits(remaining);
      setSelectedVisitId(remaining[0]?.id || '');
      setConfirmingDelete(false);
    } catch (err) {
      console.error('[Delete StoreVisit]:', err);
      setSaveState('error');
    }
  };

  // --- Handlers Tópico 1: Voz para Texto ---
  const handleFreeNotesChange = (next: string) => {
    setFreeNotes(next);
    scheduleAutoSave({ freeNotes: next });
  };

  const handleToggleFreeVoice = () => {
    if (listeningTarget === 'free_notes') {
      stopRecording();
      return;
    }
    void startRecording(
      'free_notes',
      (transcript) => {
        setFreeNotes((prev) => {
          const updated = mergeSpeechText(prev, transcript);
          if (updated !== prev) {
            scheduleAutoSave({ freeNotes: updated });
          }
          return updated;
        });
      },
      storeLabel
    );
  };

  const handlePolishFreeNotes = async () => {
    if (!selectedVisit || !freeNotes.trim() || polishingTarget) return;
    stopListening();
    setPolishingTarget('notes');
    try {
      const polished = await polishVisitText(freeNotes, 'notes', storeLabel);
      setFreeNotes(polished);
      await persistVisitPatch(selectedVisit.id, { freeNotes: polished });
    } catch (err) {
      console.error('[Polish Notes]:', err);
    } finally {
      setPolishingTarget(null);
    }
  };

  // --- Handlers Tópico 2: Checklist Estrutural ---
  const handleStructuralAnswerChange = (id: string, answer: string) => {
    setStructural((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, answer } : item));
      scheduleAutoSave({ structuralChecklist: next });
      return next;
    });
  };

  const handleStructuralStatusChange = (
    id: string,
    status: StructuralChecklistStatus
  ) => {
    setStructural((prev) => {
      const next = prev.map((item) =>
        item.id === id ? { ...item, status: item.status === status ? '' : status } : item
      );
      void persistVisitPatch(latestVisitIdRef.current, { structuralChecklist: next });
      return next;
    });
  };

  const handleToggleStructuralVoice = (id: string) => {
    const targetKey = `struct_${id}`;
    if (listeningTarget === targetKey) {
      stopRecording();
      return;
    }
    void startRecording(
      targetKey,
      (transcript) => {
        setStructural((prev) => {
          const next = prev.map((item) => {
            if (item.id !== id) return item;
            return { ...item, answer: mergeSpeechText(item.answer, transcript) };
          });
          scheduleAutoSave({ structuralChecklist: next });
          return next;
        });
      },
      storeLabel
    );
  };

  const handleAddStructuralQuestion = () => {
    const q = newStructuralQuestion.trim();
    if (!q || !selectedVisit) return;
    const item: StructuralChecklistItem = {
      id: `custom_${Date.now()}`,
      question: q,
      answer: '',
      status: '',
    };
    const next = [...structural, item];
    setStructural(next);
    setNewStructuralQuestion('');
    setShowAddStructural(false);
    void persistVisitPatch(selectedVisit.id, { structuralChecklist: next });
  };

  // --- Handlers Tópico 3: Compromissos ---
  const handleToggleCommitmentVoice = () => {
    if (listeningTarget === 'new_commitment') {
      stopRecording();
      return;
    }
    void startRecording(
      'new_commitment',
      (transcript) => {
        setNewCommitmentText((prev) => mergeSpeechText(prev, transcript));
      },
      storeLabel
    );
  };

  const handlePolishCommitmentInput = async () => {
    if (!newCommitmentText.trim() || polishingTarget) return;
    stopListening();
    setPolishingTarget('commitments');
    try {
      const polished = await polishVisitText(newCommitmentText, 'commitments', storeLabel);
      setNewCommitmentText(polished);
    } catch (err) {
      console.error('[Polish Commitments]:', err);
    } finally {
      setPolishingTarget(null);
    }
  };

  const handleAddCommitments = () => {
    if (!selectedVisit) return;
    const rawLines = newCommitmentText
      .split(/\r?\n/)
      .map((l) => l.replace(/^[•\-*\d.)\s]+/, '').trim())
      .filter(Boolean);
    if (rawLines.length === 0) return;

    const nowIso = new Date().toISOString();
    const newItems: VisitCommitmentItem[] = rawLines.map((text, idx) => ({
      id: `comp_${Date.now()}_${idx}`,
      text,
      done: false,
      createdAt: nowIso,
      doneAt: null,
    }));

    const next = [...newItems, ...commitments];
    setCommitments(next);
    setNewCommitmentText('');
    stopListening();
    void persistVisitPatch(selectedVisit.id, { commitments: next });
  };

  const handleToggleCommitmentDone = (id: string) => {
    if (!selectedVisit) return;
    const nowIso = new Date().toISOString();
    const next = commitments.map((c) =>
      c.id === id ? { ...c, done: !c.done, doneAt: !c.done ? nowIso : null } : c
    );
    setCommitments(next);
    void persistVisitPatch(selectedVisit.id, { commitments: next });
  };

  const handleSaveEditedCommitment = (id: string) => {
    if (!selectedVisit) return;
    const clean = editingCommitmentText.trim();
    if (!clean) return;
    const next = commitments.map((c) => (c.id === id ? { ...c, text: clean } : c));
    setCommitments(next);
    setEditingCommitmentId(null);
    setEditingCommitmentText('');
    void persistVisitPatch(selectedVisit.id, { commitments: next });
  };

  const handleDeleteCommitment = (id: string) => {
    if (!selectedVisit) return;
    const next = commitments.filter((c) => c.id !== id);
    setCommitments(next);
    void persistVisitPatch(selectedVisit.id, { commitments: next });
  };

  // --- Compartilhamento (WhatsApp, E-mail ger{loja}@pernambucanas.com.br, Copiar) ---
  const buildLiveVisitSnapshot = (): StoreVisit | null => {
    if (!selectedVisit) return null;
    return {
      ...selectedVisit,
      freeNotes,
      structuralChecklist: structural,
      commitments,
    };
  };

  const handleSendWhatsApp = () => {
    const snap = buildLiveVisitSnapshot();
    if (!snap) return;
    const text = formatStoreVisitReportText(snap);
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const handleSendEmail = () => {
    const snap = buildLiveVisitSnapshot();
    if (!snap) return;
    const text = formatStoreVisitReportText(snap).replace(/\*/g, '');
    const dateShort = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(
      snap.visitDate
    );
    const subject = `Visita Regional — ${storeLabel} (${dateShort})`;
    const to = managerEmail;
    // Abre o app de e-mail / Gmail já autenticado na conta Google do Regional
    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(text)}`;
  };

  const handleCopyReport = async () => {
    const snap = buildLiveVisitSnapshot();
    if (!snap) return;
    const text = formatStoreVisitReportText(snap);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // noop
    }
  };

  const answeredStructuralCount = structural.filter(
    (s) => s.answer.trim().length > 0 || Boolean(s.status)
  ).length;
  const pendingCommitmentsCount = commitments.filter((c) => !c.done).length;

  return (
    <div className="space-y-2.5">
      {/* Cabeçalho do Histórico de Visitas + Botão Nova Visita */}
      <div
        className={`rounded-xl border p-2.5 shadow-2xs space-y-2 ${
          isVmMode
            ? 'bg-pink-50/60 border-pink-200'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 ${
                  isVmMode
                    ? 'bg-pink-600 text-white'
                    : 'bg-[#003399] text-white'
                }`}
              >
                {isVmMode ? 'VM REGIONAL' : 'DIRETOR REGIONAL'}
              </span>
              <p
                className={`text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1 min-w-0 ${
                  isVmMode ? 'text-pink-700' : 'text-[#003399]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{storeLabel}</span>
              </p>
            </div>
            {managerEmail && (
              <p className="text-[10px] text-slate-500 truncate">
                Gerente destino: <span className="font-bold text-slate-700">{managerEmail}</span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {visits.length > 0 && (
              <span
                className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap ${
                  saveState === 'saving'
                    ? 'bg-amber-100 text-amber-800'
                    : saveState === 'error'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-green-100 text-[#16A34A]'
                }`}
              >
                {saveState === 'saving'
                  ? 'Salvando...'
                  : saveState === 'error'
                  ? 'Erro ao salvar'
                  : 'Salvo ✓'}
              </span>
            )}

            <button
              type="button"
              onClick={handleCreateNewVisit}
              disabled={creating}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-xs font-extrabold shadow-2xs transition cursor-pointer disabled:opacity-50 shrink-0 ${
                isVmMode
                  ? 'bg-pink-600 hover:bg-pink-700'
                  : 'bg-[#003399] hover:bg-[#0044CC]'
              }`}
            >
              {creating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Nova Visita</span>
            </button>
          </div>
        </div>

        {/* Seletor de Histórico de Visitas da Loja (largura total p/ não cortar data/hora) */}
        {visits.length > 0 && (
          <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100 w-full">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <label htmlFor="visit-history-select" className="sr-only">
              Histórico de visitas da loja
            </label>
            <select
              id="visit-history-select"
              value={selectedVisitId}
              onChange={(e) => setSelectedVisitId(e.target.value)}
              className="w-full flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-[#F4F6F9] text-xs font-bold text-slate-800 focus:outline-none focus:border-[#0044CC]"
            >
              {visits.map((v, idx) => (
                <option key={v.id} value={v.id}>
                  {idx === 0 ? 'Mais recente — ' : ''}
                  {formatShortDateTime(v.visitDate)}
                  {profile.role === 'master' && v.createdByName ? ` • ${v.createdByName}` : ''}
                  {v.commitments.length > 0
                    ? ` (${v.commitments.filter((c) => !c.done).length} pend.)`
                    : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {loadError && (
        <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {loadError}
        </div>
      )}

      {speechError && (
        <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-900">
          {speechError}
        </div>
      )}

      {/* Estado de carregamento ou Loja ainda sem visitas */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#003399]" aria-hidden="true" />
          <span className="text-xs font-semibold">Carregando histórico de {storeLabel}...</span>
        </div>
      ) : !selectedVisit ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-[#003399] flex items-center justify-center mx-auto">
            <ClipboardList className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-extrabold text-slate-900">
              Nenhuma visita registrada em {storeLabel}
            </h2>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Inicie uma visita para registrar apontamentos por voz para texto, checklist
              estrutural e compromissos com o gerente — salvos com data, hora e envio rápido por
              WhatsApp ou e-mail.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCreateNewVisit}
            disabled={creating}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-extrabold shadow-xs transition cursor-pointer ${
              isVmMode
                ? 'bg-pink-600 hover:bg-pink-700'
                : 'bg-[#003399] hover:bg-[#0044CC]'
            }`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>
              {isVmMode ? 'Iniciar 1ª Visita VM Regional' : 'Iniciar 1ª Visita Diretor Regional'}
            </span>
          </button>
        </div>
      ) : (
        <>
          {/* 3 Tópicos Principais da Visita */}
          <div className="grid grid-cols-3 gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
            <button
              type="button"
              onClick={() => setActiveTopic('voice')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer ${
                activeTopic === 'voice'
                  ? isVmMode
                    ? 'bg-pink-600 text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">1. Voz / Texto</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTopic('structural')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer ${
                activeTopic === 'structural'
                  ? isVmMode
                    ? 'bg-pink-600 text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                2. Estrutural{answeredStructuralCount > 0 ? ` (${answeredStructuralCount})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTopic('commitments')}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer ${
                activeTopic === 'commitments'
                  ? isVmMode
                    ? 'bg-pink-600 text-white shadow-2xs'
                    : 'bg-[#003399] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                3. Compromissos{pendingCommitmentsCount > 0 ? ` (${pendingCommitmentsCount})` : ''}
              </span>
            </button>
          </div>

          {/* TÓPICO 1 — CHECKLIST VOZ PARA TEXTO */}
          {activeTopic === 'voice' && (
            <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs sm:text-sm font-extrabold text-slate-900">
                    Checklist — Voz para Texto
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Fale, digite ou cole informações de outra plataforma. Tudo fica salvo
                    automaticamente.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {speechSupported && (
                    <button
                      type="button"
                      disabled={transcribingTarget === 'free_notes'}
                      onClick={handleToggleFreeVoice}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold shadow-2xs transition cursor-pointer shrink-0 disabled:opacity-60 ${
                        listeningTarget === 'free_notes'
                          ? 'bg-[#B91C1C] text-white'
                          : 'bg-[#FFCC00] hover:brightness-95 text-[#003399]'
                      }`}
                    >
                      {transcribingTarget === 'free_notes' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>Transcrevendo...</span>
                        </>
                      ) : listeningTarget === 'free_notes' ? (
                        <>
                          <MicOff className="w-4 h-4" aria-hidden="true" />
                          <span>Parar e Transcrever ({formatRecordingTimer(elapsedSec)})</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4" aria-hidden="true" />
                          <span>Ditar por Voz</span>
                        </>
                      )}
                    </button>
                  )}

                  {freeNotes.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={handlePolishFreeNotes}
                      disabled={polishingTarget === 'notes'}
                      title="Corrigir ortografia, acentuação e pontuação em Português (BR) profissional"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#003399] text-xs font-extrabold transition cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {polishingTarget === 'notes' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{polishingTarget === 'notes' ? 'Revisando...' : 'Revisar PT-BR'}</span>
                    </button>
                  )}
                </div>
              </div>

              {listeningTarget === 'free_notes' && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-[#B91C1C] font-semibold flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#B91C1C] animate-pulse shrink-0" />
                  <span>
                    Gravando <strong>{formatRecordingTimer(elapsedSec)}</strong> — pode pausar para
                    refletir à vontade. Só finaliza quando você tocar em{' '}
                    <strong>Parar e Transcrever</strong>.
                  </span>
                </div>
              )}

              {transcribingTarget === 'free_notes' && (
                <div className="px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-[#003399] font-semibold flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>Transcrevendo toda a sua narração em Português (BR)...</span>
                </div>
              )}

              <textarea
                value={freeNotes}
                onChange={(e) => handleFreeNotesChange(e.target.value)}
                placeholder="Toque em 'Ditar por Voz' ou cole/digite aqui todo o relato da sua visita..."
                className="w-full min-h-[300px] sm:min-h-[360px] p-3 rounded-xl border border-slate-300 bg-[#FAFBFD] text-sm leading-relaxed text-slate-900 focus:outline-none focus:border-[#0044CC] focus:bg-white resize-y"
              />

              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>{freeNotes.length.toLocaleString('pt-BR')} caracteres</span>
                <div className="flex items-center gap-2">
                  {freeNotes.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleFreeNotesChange('')}
                      className="text-red-600 hover:underline font-semibold cursor-pointer"
                    >
                      Limpar texto
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void persistVisitPatch(selectedVisit.id, { freeNotes })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                  >
                    <Save className="w-3 h-3" aria-hidden="true" />
                    <span>Salvar agora</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TÓPICO 2 — CHECKLIST ESTRUTURAL */}
          {activeTopic === 'structural' && (
            <div className="space-y-2.5">
              {structural.map((item, idx) => {
                const isListeningThis = listeningTarget === `struct_${item.id}`;
                return (
                  <div
                    key={item.id}
                    className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug">
                        {idx + 1}. {item.question}
                      </p>
                      {speechSupported && (
                        <button
                          type="button"
                          onClick={() => handleToggleStructuralVoice(item.id)}
                          aria-label={`Ditar resposta para ${item.question}`}
                          className={`p-1.5 rounded-lg shrink-0 transition cursor-pointer ${
                            isListeningThis
                              ? 'bg-[#B91C1C] text-white animate-pulse'
                              : 'bg-blue-50 text-[#003399] hover:bg-blue-100'
                          }`}
                        >
                          {isListeningThis ? (
                            <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Classificação rápida opcional */}
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { key: 'ok', label: 'OK', activeCls: 'bg-[#16A34A] text-white border-[#16A34A]' },
                          {
                            key: 'atencao',
                            label: 'Atenção',
                            activeCls: 'bg-amber-500 text-white border-amber-500',
                          },
                          {
                            key: 'critico',
                            label: 'Crítico',
                            activeCls: 'bg-[#B91C1C] text-white border-[#B91C1C]',
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => handleStructuralStatusChange(item.id, opt.key)}
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border transition cursor-pointer ${
                            item.status === opt.key
                              ? opt.activeCls
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {isListeningThis && (
                      <p className="text-[11px] text-[#B91C1C] font-semibold flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#B91C1C] animate-pulse shrink-0" />
                        <span>
                          Gravando {formatRecordingTimer(elapsedSec)} — toque no microfone vermelho
                          para finalizar e transcrever.
                        </span>
                      </p>
                    )}

                    {transcribingTarget === `struct_${item.id}` && (
                      <p className="text-[11px] text-[#003399] font-semibold flex items-center gap-1.5">
                        <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                        <span>Transcrevendo narração...</span>
                      </p>
                    )}

                    <textarea
                      rows={3}
                      value={item.answer}
                      onChange={(e) => handleStructuralAnswerChange(item.id, e.target.value)}
                      placeholder="Fale no microfone, digite ou cole a avaliação deste item..."
                      className="w-full p-2.5 rounded-lg border border-slate-200 bg-[#FAFBFD] text-xs sm:text-sm leading-relaxed text-slate-800 focus:outline-none focus:border-[#0044CC] focus:bg-white resize-y"
                    />
                  </div>
                );
              })}

              {/* Adicionar tópico extra nesta visita */}
              {showAddStructural ? (
                <div className="bg-white rounded-xl border border-blue-200 p-3 flex items-center gap-2">
                  <input
                    type="text"
                    value={newStructuralQuestion}
                    onChange={(e) => setNewStructuralQuestion(e.target.value)}
                    placeholder="Ex.: Atendimento no crediário / Estoque..."
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#0044CC]"
                  />
                  <button
                    type="button"
                    onClick={handleAddStructuralQuestion}
                    className="px-3 py-1.5 rounded-lg bg-[#003399] text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    Incluir
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddStructural(false)}
                    className="px-2 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-bold cursor-pointer shrink-0"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAddStructural(true)}
                  className="w-full py-2 rounded-xl border border-dashed border-slate-300 bg-white hover:border-[#0044CC] text-xs font-bold text-[#003399] inline-flex items-center justify-center gap-1 cursor-pointer transition"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Adicionar outro item ao checklist estrutural</span>
                </button>
              )}
            </div>
          )}

          {/* TÓPICO 3 — COMPROMISSOS PARA PRÓXIMA VISITA */}
          {activeTopic === 'commitments' && (
            <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs sm:text-sm font-extrabold text-slate-900">
                    Compromissos com o Gerente
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Ações acordadas para validar na próxima visita em {storeLabel}.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {speechSupported && (
                    <button
                      type="button"
                      disabled={transcribingTarget === 'new_commitment'}
                      onClick={handleToggleCommitmentVoice}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer shrink-0 disabled:opacity-60 ${
                        listeningTarget === 'new_commitment'
                          ? 'bg-[#B91C1C] text-white'
                          : 'bg-[#FFCC00] hover:brightness-95 text-[#003399]'
                      }`}
                    >
                      {transcribingTarget === 'new_commitment' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span>Transcrevendo...</span>
                        </>
                      ) : listeningTarget === 'new_commitment' ? (
                        <>
                          <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Parar ({formatRecordingTimer(elapsedSec)})</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Ditar</span>
                        </>
                      )}
                    </button>
                  )}

                  {newCommitmentText.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={handlePolishCommitmentInput}
                      disabled={polishingTarget === 'commitments'}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#003399] text-xs font-extrabold transition cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {polishingTarget === 'commitments' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Revisar PT-BR</span>
                    </button>
                  )}
                </div>
              </div>

              {listeningTarget === 'new_commitment' && (
                <p className="text-[11px] text-[#B91C1C] font-semibold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#B91C1C] animate-pulse shrink-0" />
                  <span>
                    Gravando {formatRecordingTimer(elapsedSec)} — toque em Parar quando terminar de
                    falar para transcrever.
                  </span>
                </p>
              )}

              {transcribingTarget === 'new_commitment' && (
                <p className="text-[11px] text-[#003399] font-semibold flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                  <span>Transcrevendo narração...</span>
                </p>
              )}

              <div className="space-y-1.5">
                <textarea
                  rows={3}
                  value={newCommitmentText}
                  onChange={(e) => setNewCommitmentText(e.target.value)}
                  placeholder="Fale, digite ou cole compromissos (uma linha por ação)..."
                  className="w-full p-2.5 rounded-xl border border-slate-300 bg-[#FAFBFD] text-sm leading-relaxed text-slate-900 focus:outline-none focus:border-[#0044CC] focus:bg-white resize-y"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddCommitments}
                    disabled={!newCommitmentText.trim()}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#003399] hover:bg-[#0044CC] text-white text-xs font-extrabold shadow-2xs transition cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Registrar Compromisso</span>
                  </button>
                </div>
              </div>

              {/* Lista de compromissos com verificação para próxima visita */}
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                {commitments.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-4">
                    Nenhum compromisso registrado nesta visita ainda.
                  </p>
                ) : (
                  commitments.map((c) => (
                    <div
                      key={c.id}
                      className={`p-2.5 rounded-xl border transition ${
                        c.done
                          ? 'bg-green-50/70 border-green-200'
                          : 'bg-[#FAFBFD] border-slate-200'
                      }`}
                    >
                      {editingCommitmentId === c.id ? (
                        <div className="space-y-1.5">
                          <textarea
                            rows={2}
                            value={editingCommitmentText}
                            onChange={(e) => setEditingCommitmentText(e.target.value)}
                            className="w-full p-2 rounded-lg border border-blue-300 bg-white text-xs text-slate-900"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingCommitmentId(null)}
                              className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEditedCommitment(c.id)}
                              className="px-2.5 py-1 rounded-md bg-[#003399] text-white text-[11px] font-bold cursor-pointer"
                            >
                              Salvar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleCommitmentDone(c.id)}
                            aria-label={
                              c.done
                                ? 'Marcar compromisso como pendente'
                                : 'Marcar compromisso como atendido'
                            }
                            className="mt-0.5 text-[#003399] shrink-0 cursor-pointer"
                          >
                            {c.done ? (
                              <CheckSquare className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" aria-hidden="true" />
                            )}
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs sm:text-sm font-semibold leading-snug whitespace-pre-wrap ${
                                c.done ? 'line-through text-slate-500' : 'text-slate-900'
                              }`}
                            >
                              {c.text}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                              <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>
                                {c.done && c.doneAt
                                  ? `Atendido em ${formatShortDateTime(new Date(c.doneAt))}`
                                  : `Registrado em ${formatShortDateTime(
                                      new Date(c.createdAt)
                                    )} • ${storeLabel}`}
                              </span>
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCommitmentId(c.id);
                                setEditingCommitmentText(c.text);
                              }}
                              aria-label="Editar compromisso"
                              className="p-1 text-slate-500 hover:text-[#003399] rounded-md hover:bg-slate-100 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCommitment(c.id)}
                              aria-label="Excluir compromisso"
                              className="p-1 text-red-500 hover:text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Barra de Envio ao Gerente (WhatsApp, E-mail ger{loja}@pernambucanas.com.br, Copiar) + Excluir Visita */}
          <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-bold text-slate-700">
                Encaminhar Relatório ao Gerente
              </span>
              <span className="truncate font-mono text-[10px] text-[#003399]">
                {managerEmail || 'Sem código de loja'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={handleSendWhatsApp}
                className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-[#16A34A] hover:bg-green-700 text-white text-xs font-extrabold shadow-2xs transition cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleSendEmail}
                disabled={!managerEmail}
                className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-[#003399] hover:bg-[#0044CC] text-white text-xs font-extrabold shadow-2xs transition cursor-pointer disabled:opacity-40"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>E-mail</span>
              </button>

              <button
                type="button"
                onClick={handleCopyReport}
                className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition cursor-pointer"
              >
                {copiedReport ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />
                    <span className="text-[#16A34A]">Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400 truncate">
                Visita de {formatShortDateTime(selectedVisit.visitDate)}
              </span>

              {!confirmingDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex items-center gap-1 text-red-600 hover:text-red-800 font-bold cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Excluir visita</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(false)}
                    className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteCurrentVisit}
                    className="px-2.5 py-0.5 rounded-md bg-[#B91C1C] text-white font-bold cursor-pointer"
                  >
                    Confirmar exclusão
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
