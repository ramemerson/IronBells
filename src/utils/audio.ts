/**
 * Lightweight zero-asset Web Audio cue synthesizer.
 * Produces crisp retro-hardware tones without loading external audio files.
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {
      // Ignore autoplay blocks until next user gesture
    });
  }
  return sharedCtx;
}

export function unlockAudio(): void {
  getAudioContext();
}

function playTone(
  frequency: number,
  durationMs: number,
  type: OscillatorType = 'triangle',
  volume = 0.14,
  delayMs = 0
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const startAt = ctx.currentTime + delayMs / 1000;
    const stopAt = startAt + durationMs / 1000;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(frequency, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startAt);
    osc.stop(stopAt + 0.02);
  } catch {
    // Non-fatal if browser blocks audio
  }
}

export function playCountdownTick(muted: boolean): void {
  if (muted) return;
  playTone(620, 85, 'square', 0.09);
}

export function playWorkStart(muted: boolean): void {
  if (muted) return;
  playTone(880, 110, 'square', 0.12, 0);
  playTone(1174, 170, 'triangle', 0.14, 115);
}

export function playRestStart(muted: boolean): void {
  if (muted) return;
  playTone(540, 120, 'triangle', 0.12, 0);
  playTone(420, 180, 'triangle', 0.12, 125);
}

export function playSetCheck(muted: boolean): void {
  if (muted) return;
  playTone(760, 75, 'triangle', 0.1);
}

export function playWorkoutComplete(muted: boolean): void {
  if (muted) return;
  playTone(523.25, 110, 'triangle', 0.13, 0);
  playTone(659.25, 110, 'triangle', 0.13, 120);
  playTone(783.99, 130, 'triangle', 0.14, 240);
  playTone(1046.5, 280, 'triangle', 0.15, 380);
}
