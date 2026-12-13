/**
 * Lightweight zero-dependency Web Audio POS feedback tones (ok / error / cash).
 * Inspired by supermarket till ergonomics: cashier hears instant scan confirmation
 * or error buzz without looking away from the groceries.
 */
const SOUND_MUTE_KEY = 'dzpos_sound_muted';
let sharedCtx = null;

export function isSoundMuted() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SOUND_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SOUND_MUTE_KEY, muted ? '1' : '0');
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dzpos-sound-changed', { detail: { muted: !!muted } }));
    }
  } catch {
    // ignore storage errors
  }
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playBeep(kind = 'ok') {
  if (isSoundMuted()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (kind === 'error') {
      // Distinct low two-pulse warning buzz
      [0, 0.11].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now + offset);
        gain.gain.setValueAtTime(0.08, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.085);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.09);
      });
      return;
    }

    if (kind === 'cash') {
      // Crisp bright checkout chime (two ascending notes)
      [
        { freq: 880, start: 0, dur: 0.07 },
        { freq: 1320, start: 0.07, dur: 0.11 },
      ].forEach(({ freq, start, dur }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0.08, now + start);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.01);
      });
      return;
    }

    // Standard high scan confirmation beep
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046, now);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    // Never block checkout if audio hardware is unavailable
  }
}
