/**
 * Motor de toque sonoro amplificado (Web Audio API + DynamicsCompressor),
 * vibração contínua e leitura em voz alta (PT-BR) para o Alarme / Chamada Recebida.
 */

let sharedAudioCtx: AudioContext | null = null;
let ringIntervalId: ReturnType<typeof setInterval> | null = null;
let vibrateIntervalId: ReturnType<typeof setInterval> | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Desbloqueia o AudioContext no primeiro toque do usuário no app (exigência do Chrome/Safari).
 */
export function unlockAlarmAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function playSingleRingBurst(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime;

  // Compressor suave para máxima projeção sonora no alto-falante do celular sem distorcer
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, now);
  compressor.knee.setValueAtTime(12, now);
  compressor.ratio.setValueAtTime(6, now);
  compressor.attack.setValueAtTime(0.005, now);
  compressor.release.setValueAtTime(0.15, now);
  compressor.connect(ctx.destination);

  // Cadência de chamada corporativa nítida e forte na faixa de máxima projeção (880Hz–1760Hz)
  const tones = [
    { start: 0.0, dur: 0.2, f1: 880.0, f2: 1318.5 },   // A5 + E6
    { start: 0.24, dur: 0.2, f1: 1046.5, f2: 1567.98 }, // C6 + G6
    { start: 0.48, dur: 0.34, f1: 1174.66, f2: 1760.0 }, // D6 + A6
    { start: 0.92, dur: 0.2, f1: 880.0, f2: 1318.5 },
    { start: 1.16, dur: 0.34, f1: 1174.66, f2: 1760.0 },
  ];

  for (const tone of tones) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now + tone.start);
    gain.gain.exponentialRampToValueAtTime(0.75, now + tone.start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.dur);
    gain.connect(compressor);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(tone.f1, now + tone.start);
    osc1.connect(gain);
    osc1.start(now + tone.start);
    osc1.stop(now + tone.start + tone.dur + 0.02);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(tone.f2, now + tone.start);
    osc2.connect(gain);
    osc2.start(now + tone.start);
    osc2.stop(now + tone.start + tone.dur + 0.02);
  }
}

/**
 * Reproduz 1 rajada curta de prévia para o usuário testar o volume do alarme no formulário.
 */
export function playAlarmPreview(): void {
  unlockAlarmAudio();
  try {
    playSingleRingBurst();
  } catch {
    // ignora
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([300, 120, 300]);
    } catch {
      // ignora
    }
  }
}

export function startAlarmRingtone(): void {
  stopAlarmRingtone();
  try {
    playSingleRingBurst();
    ringIntervalId = setInterval(() => {
      playSingleRingBurst();
    }, 2100);
  } catch {
    // navegador pode bloquear som sem interação prévia
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([600, 220, 600, 220, 600]);
      vibrateIntervalId = setInterval(() => {
        try {
          navigator.vibrate([600, 220, 600, 220, 600]);
        } catch {
          // ignora
        }
      }, 2100);
    } catch {
      // ignora
    }
  }
}

export function stopAlarmRingtone(): void {
  if (ringIntervalId) {
    clearInterval(ringIntervalId);
    ringIntervalId = null;
  }
  if (vibrateIntervalId) {
    clearInterval(vibrateIntervalId);
    vibrateIntervalId = null;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(0);
    } catch {
      // ignora
    }
  }
}

export function stopSpeakingReminder(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignora
    }
  }
}

export function speakTaskReminder(title: string, description?: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const cleanTitle = title.trim();
    const cleanDesc = (description || '').trim().slice(0, 180);
    const text = cleanDesc
      ? `Lembrete da sua agenda Pernambucanas: ${cleanTitle}. ${cleanDesc}`
      : `Lembrete da sua agenda Pernambucanas: ${cleanTitle}.`;

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'pt-BR';
    utter.rate = 1.02;
    utter.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const ptVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('pt-br')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
    if (ptVoice) utter.voice = ptVoice;

    window.speechSynthesis.speak(utter);
  } catch {
    // ignora se síntese não estiver disponível
  }
}
