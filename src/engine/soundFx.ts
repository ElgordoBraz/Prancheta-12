// Lightweight procedural Web Audio synthesizer for subtle, muteable tactical SFX

class SoundFxManager {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.06, slideTo?: number) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playBid() {
    this.tone(520, 0.08, 'triangle', 0.055, 620);
  }

  playGavel() {
    this.tone(180, 0.14, 'square', 0.06, 95);
    setTimeout(() => this.tone(240, 0.16, 'triangle', 0.05, 130), 110);
  }

  playAccept() {
    this.tone(440, 0.12, 'triangle', 0.055);
    setTimeout(() => this.tone(660, 0.18, 'triangle', 0.06), 95);
  }

  playReject() {
    this.tone(240, 0.18, 'sawtooth', 0.045, 150);
  }

  playTacticalMove() {
    this.tone(360, 0.07, 'sine', 0.04, 440);
  }

  playShout() {
    this.tone(740, 0.12, 'triangle', 0.05, 920);
  }

  playSteal() {
    this.tone(310, 0.09, 'triangle', 0.05, 480);
  }

  playWhistle() {
    this.tone(2450, 0.22, 'sine', 0.04, 2320);
  }

  playGoal() {
    this.tone(440, 0.15, 'triangle', 0.07);
    setTimeout(() => this.tone(554.37, 0.15, 'triangle', 0.07), 120);
    setTimeout(() => this.tone(659.25, 0.35, 'triangle', 0.08), 240);
  }

  playSave() {
    this.tone(260, 0.16, 'triangle', 0.06, 180);
  }

  playKick() {
    this.tone(165, 0.065, 'triangle', 0.045, 72);
  }
}

export const soundFx = new SoundFxManager();
