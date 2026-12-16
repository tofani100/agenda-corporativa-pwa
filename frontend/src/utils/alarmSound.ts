/**
 * Motor leve de toque sonoro (Web Audio API), vibração contínua e leitura em voz alta (PT-BR)
 * para a tela cheia de Alarme / Chamada Recebida (estilo Toki).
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
  // Acorde duplo estilo toque moderno de smartphone (limpo, corporativo e audível)
  const tones = [
    { start: 0, dur: 0.22, f1: 659.25, f2: 880.0 },     // E5 + A5
    { start: 0.28, dur: 0.22, f1: 783.99, f2: 1046.5 }, // G5 + C6
    { start: 0.62, dur: 0.35, f1: 880.0, f2: 1174.66 }, // A5 + D6
  ];

  for (const tone of tones) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now + tone.start);
    gain.gain.exponentialRampToValueAtTime(0.24, now + tone.start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.dur);
    gain.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(tone.f1, now + tone.start);
    osc1.connect(gain);
    osc1.start(now + tone.start);
    osc1.stop(now + tone.start + tone.dur + 0.02);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(tone.f2, now + tone.start);
    osc2.connect(gain);
    osc2.start(now + tone.start);
    osc2.stop(now + tone.start + tone.dur + 0.02);
  }
}

export function startAlarmRingtone(): void {
  stopAlarmRingtone();
  try {
    playSingleRingBurst();
    ringIntervalId = setInterval(() => {
      playSingleRingBurst();
    }, 2200);
  } catch {
    // navegador pode bloquear som sem interação prévia
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([500, 250, 500]);
      vibrateIntervalId = setInterval(() => {
        try {
          navigator.vibrate([500, 250, 500]);
        } catch {
          // ignora
        }
      }, 2200);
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
