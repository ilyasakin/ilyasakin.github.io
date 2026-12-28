/**
 * bloodpsx — Low-Latency WebAudio Stereo 44.1 kHz SPU Host (`web/psx-audio.js`)
 * Zero dependencies. Uses an inline Blob AudioWorkletProcessor (works identically
 * from `/` or `/bloodpsx/` without extra static paths) with automatic
 * ScriptProcessorNode fallback when AudioWorklet is unavailable.
 *
 * Audio stability architecture (RetroArch / DuckStation style):
 *  - Catmull-Rom 4-point cubic resampling from 44.1 kHz SPU -> actual AudioContext.sampleRate
 *    (handles 44.1 kHz, 48 kHz macOS CoreAudio, 96 kHz DACs with zero pitch/rate drift).
 *  - Pre-buffering jitter cushion (~50 ms prime, ~58-68 ms steady-state target fill)
 *    so 60/120/144 Hz display jitter or brief GC pauses never underrun.
 *  - Dynamic Rate Control (DRC): smoothly adjusts playback ratio by up to ±0.5% to
 *    lock consumer consumption to producer rate without ever underrunning or overflowing.
 *  - Click-free 64-sample linear decay on rare underrun + re-prime + 64-sample fade-in.
 *  - Click-free 10 ms fade-out / suspend on background tab or pause, and 15 ms fade-in
 *    on foreground resume with clean queue reset.
 */

export const SPU_SAMPLE_RATE = 44100;
const RING_FRAMES = 16384;          // ~371.5 ms stereo ring buffer (power of 2)
const PRIME_FRAMES = 2205;          // ~50.0 ms initial pre-buffer before unmuting stream (3.0 NTSC frames)
export const TARGET_LEAD_FRAMES = 2646; // ~60.0 ms steady-state DRC target (3.6 NTSC frames)
const MAX_LEAD_FRAMES = 5292;       // ~120.0 ms hard latency ceiling before click-free trim
const MAX_DRC_SKEW = 0.005;         // ±0.5% imperceptible DRC inside normal 30..90 ms cushion band
const MAX_DRC_RECOVERY_SKEW = 0.020;// ±2.0% smooth recovery skew outside 30..90 ms band
const FADE_SAMPLES = 64;            // ~1.3-1.5 ms click-free ramp on fade-in / trim / underrun decay

const WORKLET_SOURCE = `
class PsxSpuProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = ${RING_FRAMES};
    this.mask = this.cap - 1;
    this.left = new Float32Array(this.cap);
    this.right = new Float32Array(this.cap);
    this.rpos = 0;
    this.wpos = 0;
    this.count = 0;
    this.frac = 0;

    this.baseRatio = ${SPU_SAMPLE_RATE} / sampleRate;
    this.ratio = this.baseRatio;
    this.drcInt = 0;

    this.priming = true;
    this.paused = false;
    this.fadeInRem = 0;
    this.decayRem = 0;
    this.decayTotal = ${FADE_SAMPLES};
    this.decayStartL = 0;
    this.decayStartR = 0;
    this.lastL = 0;
    this.lastR = 0;

    this.underruns = 0;
    this.overflows = 0;
    this.statTick = 0;
    this.pauseNotified = false;

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'reset') {
        this.rpos = 0;
        this.wpos = 0;
        this.count = 0;
        this.frac = 0;
        this.ratio = this.baseRatio;
        this.drcInt = 0;
        this.priming = true;
        this.paused = Boolean(msg.paused);
        this.pauseNotified = Boolean(msg.paused);
        this.fadeInRem = 0;
        this.decayRem = 0;
        this.lastL = 0;
        this.lastR = 0;
        this.left[this.mask] = 0;
        this.right[this.mask] = 0;
        if (msg.clearStats) {
          this.underruns = 0;
          this.overflows = 0;
        }
        return;
      }
      if (msg.type === 'pause') {
        if (!this.paused) {
          this.paused = true;
          this.pauseNotified = false;
          this.fadeInRem = 0;
          const rampLen = Math.max(${FADE_SAMPLES}, Math.round(sampleRate * 0.010));
          this.decayStartL = this.lastL;
          this.decayStartR = this.lastR;
          this.decayTotal = rampLen;
          this.decayRem = (Math.abs(this.lastL) > 1e-6 || Math.abs(this.lastR) > 1e-6) ? rampLen : 0;
        }
        return;
      }
      if (msg.type === 'pcm' && msg.samples) {
        if (this.paused) return;
        const s = msg.samples; // Int16Array interleaved stereo
        const frames = s.length >> 1;
        if (frames <= 0) return;
        const scale = 1 / 32768;

        // Hard latency ceiling (~120 ms): trim oldest cleanly to target with click-free fade-in
        if (this.count + frames > ${MAX_LEAD_FRAMES}) {
          const keep = Math.min(this.count, ${TARGET_LEAD_FRAMES});
          const drop = this.count - keep;
          this.rpos = (this.rpos + drop) & this.mask;
          this.count = keep;
          this.frac = 0;
          this.overflows++;
          this.fadeInRem = ${FADE_SAMPLES};
          const prevIdx = (this.rpos - 1) & this.mask;
          this.left[prevIdx] = this.count > 0 ? this.left[this.rpos] : 0;
          this.right[prevIdx] = this.count > 0 ? this.right[this.rpos] : 0;
        }

        // Leave 2 slots free so (rpos - 1) cubic history sample is never overwritten
        const avail = Math.max(0, (this.cap - 2) - this.count);
        const n = frames < avail ? frames : avail;
        let wp = this.wpos;
        for (let i = 0; i < n; i++) {
          this.left[wp] = s[i * 2] * scale;
          this.right[wp] = s[i * 2 + 1] * scale;
          wp = (wp + 1) & this.mask;
        }
        this.wpos = wp;
        this.count += n;
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : out[0];
    const len = outL.length;

    const mask = this.mask;
    const left = this.left;
    const right = this.right;

    // Paused (background tab or manual pause): smooth ramp to silence, zero underruns
    if (this.paused) {
      let dRem = this.decayRem;
      const dTot = this.decayTotal || ${FADE_SAMPLES};
      let l = this.lastL;
      let r = this.lastR;
      for (let i = 0; i < len; i++) {
        if (dRem > 0) {
          dRem--;
          const g = dRem / dTot;
          l = this.decayStartL * g;
          r = this.decayStartR * g;
        } else {
          l = 0;
          r = 0;
        }
        outL[i] = l;
        outR[i] = r;
      }
      this.decayRem = dRem;
      this.lastL = l;
      this.lastR = r;
      if (dRem === 0 && !this.pauseNotified) {
        this.pauseNotified = true;
        this.port.postMessage({ type: 'paused' });
      }
      return true;
    }

    let rp = this.rpos;
    let cnt = this.count;
    let frac = this.frac;
    let priming = this.priming;
    let fadeInRem = this.fadeInRem;
    let decayRem = this.decayRem;
    let decayTot = this.decayTotal || ${FADE_SAMPLES};
    let l = this.lastL;
    let r = this.lastR;

    // Exit priming once jitter cushion has accumulated
    if (priming && cnt >= ${PRIME_FRAMES}) {
      priming = false;
      frac = 0;
      fadeInRem = ${FADE_SAMPLES};
      decayRem = 0;
      this.ratio = this.baseRatio;
      this.drcInt = 0;
      const prevIdx = (rp - 1) & mask;
      left[prevIdx] = left[rp];
      right[prevIdx] = right[rp];
    }

    // Two-zone PI Dynamic Rate Control (DRC):
    //  - Proportional term: gentle ±0.5% in 30..90 ms band, smooth ramp to ±2.0% outside
    //  - Slow Integral term: absorbs sustained host audio-crystal mismatch with zero steady-state drift
    if (!priming) {
      const norm = (cnt - ${TARGET_LEAD_FRAMES}) / ${TARGET_LEAD_FRAMES};
      const absNorm = norm < 0 ? -norm : norm;
      let pSkew;
      if (absNorm <= 0.5) {
        pSkew = (norm * 2) * ${MAX_DRC_SKEW};
      } else {
        const extra = absNorm >= 1 ? 1 : (absNorm - 0.5) * 2;
        const mag = ${MAX_DRC_SKEW} + extra * (${MAX_DRC_RECOVERY_SKEW} - ${MAX_DRC_SKEW});
        pSkew = norm < 0 ? -mag : mag;
      }
      this.drcInt += norm * 0.000015;
      if (this.drcInt > ${MAX_DRC_RECOVERY_SKEW}) this.drcInt = ${MAX_DRC_RECOVERY_SKEW};
      else if (this.drcInt < -${MAX_DRC_RECOVERY_SKEW}) this.drcInt = -${MAX_DRC_RECOVERY_SKEW};
      let skew = pSkew + this.drcInt;
      if (skew > ${MAX_DRC_RECOVERY_SKEW}) skew = ${MAX_DRC_RECOVERY_SKEW};
      else if (skew < -${MAX_DRC_RECOVERY_SKEW}) skew = -${MAX_DRC_RECOVERY_SKEW};
      const targetRatio = this.baseRatio * (1 + skew);
      this.ratio += (targetRatio - this.ratio) * 0.05;
    }

    const ratio = this.ratio;
    const minNeed = Math.max(3, (Math.ceil(ratio) | 0) + 2);

    for (let i = 0; i < len; i++) {
      if (!priming) {
        if (cnt >= minNeed) {
          const i0 = (rp - 1) & mask;
          const i1 = rp;
          const i2 = (rp + 1) & mask;
          const i3 = (rp + 2) & mask;
          const t = frac;

          // 4-point Catmull-Rom cubic Hermite interpolation (L & R)
          const l0 = left[i0], l1 = left[i1], l2 = left[i2], l3 = left[i3];
          const la0 = -0.5 * l0 + 1.5 * l1 - 1.5 * l2 + 0.5 * l3;
          const la1 = l0 - 2.5 * l1 + 2.0 * l2 - 0.5 * l3;
          const la2 = -0.5 * l0 + 0.5 * l2;
          l = ((la0 * t + la1) * t + la2) * t + l1;

          const r0 = right[i0], r1 = right[i1], r2 = right[i2], r3 = right[i3];
          const ra0 = -0.5 * r0 + 1.5 * r1 - 1.5 * r2 + 0.5 * r3;
          const ra1 = r0 - 2.5 * r1 + 2.0 * r2 - 0.5 * r3;
          const ra2 = -0.5 * r0 + 0.5 * r2;
          r = ((ra0 * t + ra1) * t + ra2) * t + r1;

          if (l > 1) l = 1; else if (l < -1) l = -1;
          if (r > 1) r = 1; else if (r < -1) r = -1;

          if (fadeInRem > 0) {
            const g = (${FADE_SAMPLES} - fadeInRem + 1) / ${FADE_SAMPLES};
            l *= g;
            r *= g;
            fadeInRem--;
          }

          outL[i] = l;
          outR[i] = r;

          frac += ratio;
          const adv = frac | 0;
          if (adv > 0) {
            frac -= adv;
            rp = (rp + adv) & mask;
            cnt -= adv;
          }
          continue;
        }

        // Rare underrun: count once, smoothly ramp to 0 over 64 samples, re-prime cleanly
        this.underruns++;
        priming = true;
        fadeInRem = 0;
        this.decayStartL = l;
        this.decayStartR = r;
        decayTot = ${FADE_SAMPLES};
        this.decayTotal = decayTot;
        decayRem = ${FADE_SAMPLES};
      }

      if (decayRem > 0) {
        decayRem--;
        const g = decayRem / decayTot;
        l = this.decayStartL * g;
        r = this.decayStartR * g;
      } else {
        l = 0;
        r = 0;
      }
      outL[i] = l;
      outR[i] = r;
    }

    this.rpos = rp;
    this.count = cnt;
    this.frac = frac;
    this.priming = priming;
    this.fadeInRem = fadeInRem;
    this.decayRem = decayRem;
    this.lastL = l;
    this.lastR = r;

    this.statTick++;
    if ((this.statTick & 15) === 0) {
      this.port.postMessage({
        type: 'stats',
        bufferedFrames: cnt,
        underruns: this.underruns,
        overflows: this.overflows,
        ratio: this.ratio,
        priming: this.priming,
      });
    }
    return true;
  }
}
registerProcessor('psx-spu-processor', PsxSpuProcessor);
`;

export class PsxAudio {
  constructor() {
    this.ctx = null;
    this.gainNode = null;
    this.workletNode = null;
    this.scriptNode = null;
    this.workletUrl = null;
    this.muted = false;
    this.volume = 0.75;
    this.ready = false;
    this.starting = null;
    this.mode = 'idle';

    // Visibility / pause smooth-suspend coordination
    this.backgroundPaused = false;
    this._visToken = 0;
    this._suspendTimer = null;

    // Fallback ring buffer & resampler state (used only if AudioWorklet is unavailable)
    this._fbL = new Float32Array(RING_FRAMES);
    this._fbR = new Float32Array(RING_FRAMES);
    this._fbRpos = 0;
    this._fbWpos = 0;
    this._fbCount = 0;
    this._fbFrac = 0;
    this._fbBaseRatio = 1;
    this._fbRatio = 1;
    this._fbDrcInt = 0;
    this._fbPriming = true;
    this._fbPaused = false;
    this._fbFadeInRem = 0;
    this._fbDecayRem = 0;
    this._fbDecayTotal = FADE_SAMPLES;
    this._fbDecayStartL = 0;
    this._fbDecayStartR = 0;
    this._fbLastL = 0;
    this._fbLastR = 0;

    this.bufferedFrames = 0;
    this.underruns = 0;
    this.overflows = 0;
    this.ratio = 1;
    this.priming = true;
    this._wasInterrupted = false;
  }

  async init() {
    if (this.ready) {
      if (!this.backgroundPaused && this.ctx && this.ctx.state !== 'running') {
        try {
          await this.ctx.resume();
          this._rampGainToTarget(0.015);
        } catch (_) {}
      }
      return true;
    }
    if (this.starting) return this.starting;

    this.starting = (async () => {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        this.mode = 'unavailable';
        return false;
      }

      // Prefer native hardware sample rate (e.g. 48 kHz on macOS) to avoid OS double-resampling;
      // our AudioWorklet performs clean 4-point Catmull-Rom cubic resampling + DRC from 44.1 kHz.
      try {
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      } catch (_) {
        this.ctx = new AudioCtx();
      }

      this._fbBaseRatio = SPU_SAMPLE_RATE / (this.ctx.sampleRate || SPU_SAMPLE_RATE);
      this._fbRatio = this._fbBaseRatio;
      this.ratio = this._fbBaseRatio;

      // Handle Safari 'interrupted' -> 'running' transitions cleanly without stale queue bursts
      this.ctx.onstatechange = () => {
        if (!this.ctx) return;
        const st = this.ctx.state;
        if (st === 'interrupted') {
          this._wasInterrupted = true;
        } else if (st === 'running' && this._wasInterrupted) {
          this._wasInterrupted = false;
          if (!this.backgroundPaused) {
            this.reset(false);
            this._rampGainToTarget(0.015);
          }
        }
      };

      this.gainNode = this.ctx.createGain();
      const now = this.ctx.currentTime;
      this.gainNode.gain.setValueAtTime(0, now);
      this.gainNode.connect(this.ctx.destination);

      if (this.ctx.audioWorklet && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        try {
          const blob = new Blob([WORKLET_SOURCE], { type: 'application/javascript' });
          this.workletUrl = URL.createObjectURL(blob);
          await this.ctx.audioWorklet.addModule(this.workletUrl);
          this.workletNode = new AudioWorkletNode(this.ctx, 'psx-spu-processor', {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          this.workletNode.port.onmessage = (ev) => {
            const msg = ev.data;
            if (!msg) return;
            if (msg.type === 'stats') {
              this.bufferedFrames = msg.bufferedFrames;
              this.underruns = msg.underruns;
              if (typeof msg.overflows === 'number') {
                this.overflows = msg.overflows;
              }
              this.ratio = msg.ratio;
              this.priming = msg.priming;
            } else if (msg.type === 'paused') {
              if (this.backgroundPaused && this.ctx && this.ctx.state === 'running') {
                clearTimeout(this._suspendTimer);
                this._suspendTimer = null;
                this.ctx.suspend().catch(() => {});
              }
            }
          };
          this.workletNode.connect(this.gainNode);
          this.mode = 'worklet';
          this.ready = true;
        } catch (err) {
          console.warn('[bloodpsx] AudioWorklet unavailable, using fallback:', err);
          this._initFallback();
        }
      } else {
        this._initFallback();
      }

      if (this.backgroundPaused) {
        if (this.workletNode) {
          this.workletNode.port.postMessage({ type: 'pause' });
        }
        this._fbPaused = true;
        if (this.ctx.state === 'running') {
          try { await this.ctx.suspend(); } catch (_) {}
        }
      } else {
        if (this.ctx.state !== 'running') {
          try { await this.ctx.resume(); } catch (_) {}
        }
        this._rampGainToTarget(0.015);
      }
      return this.ready;
    })();

    try {
      return await this.starting;
    } finally {
      this.starting = null;
    }
  }

  _initFallback() {
    if (!this.ctx || typeof this.ctx.createScriptProcessor !== 'function') {
      this.mode = 'unavailable';
      return;
    }
    const mask = RING_FRAMES - 1;
    const sr = this.ctx.sampleRate || SPU_SAMPLE_RATE;
    this._fbBaseRatio = SPU_SAMPLE_RATE / sr;
    this._fbRatio = this._fbBaseRatio;
    this.scriptNode = this.ctx.createScriptProcessor(1024, 0, 2);
    this.scriptNode.onaudioprocess = (ev) => {
      const outL = ev.outputBuffer.getChannelData(0);
      const outR = ev.outputBuffer.getChannelData(1);
      const len = outL.length;

      if (this._fbPaused) {
        let dRem = this._fbDecayRem;
        const dTot = this._fbDecayTotal || FADE_SAMPLES;
        let l = this._fbLastL;
        let r = this._fbLastR;
        for (let i = 0; i < len; i++) {
          if (dRem > 0) {
            dRem--;
            const g = dRem / dTot;
            l = this._fbDecayStartL * g;
            r = this._fbDecayStartR * g;
          } else {
            l = 0;
            r = 0;
          }
          outL[i] = l;
          outR[i] = r;
        }
        this._fbDecayRem = dRem;
        this._fbLastL = l;
        this._fbLastR = r;
        return;
      }

      const left = this._fbL;
      const right = this._fbR;
      let rp = this._fbRpos;
      let cnt = this._fbCount;
      let frac = this._fbFrac;
      let priming = this._fbPriming;
      let fadeInRem = this._fbFadeInRem;
      let decayRem = this._fbDecayRem;
      let decayTot = this._fbDecayTotal || FADE_SAMPLES;
      let l = this._fbLastL;
      let r = this._fbLastR;

      if (priming && cnt >= PRIME_FRAMES) {
        priming = false;
        frac = 0;
        fadeInRem = FADE_SAMPLES;
        decayRem = 0;
        this._fbRatio = this._fbBaseRatio;
        this._fbDrcInt = 0;
        const prevIdx = (rp - 1) & mask;
        left[prevIdx] = left[rp];
        right[prevIdx] = right[rp];
      }

      if (!priming) {
        const norm = (cnt - TARGET_LEAD_FRAMES) / TARGET_LEAD_FRAMES;
        const absNorm = norm < 0 ? -norm : norm;
        let pSkew;
        if (absNorm <= 0.5) {
          pSkew = (norm * 2) * MAX_DRC_SKEW;
        } else {
          const extra = absNorm >= 1 ? 1 : (absNorm - 0.5) * 2;
          const mag = MAX_DRC_SKEW + extra * (MAX_DRC_RECOVERY_SKEW - MAX_DRC_SKEW);
          pSkew = norm < 0 ? -mag : mag;
        }
        this._fbDrcInt += norm * 0.00012;
        if (this._fbDrcInt > MAX_DRC_RECOVERY_SKEW) this._fbDrcInt = MAX_DRC_RECOVERY_SKEW;
        else if (this._fbDrcInt < -MAX_DRC_RECOVERY_SKEW) this._fbDrcInt = -MAX_DRC_RECOVERY_SKEW;
        let skew = pSkew + this._fbDrcInt;
        if (skew > MAX_DRC_RECOVERY_SKEW) skew = MAX_DRC_RECOVERY_SKEW;
        else if (skew < -MAX_DRC_RECOVERY_SKEW) skew = -MAX_DRC_RECOVERY_SKEW;
        const targetRatio = this._fbBaseRatio * (1 + skew);
        this._fbRatio += (targetRatio - this._fbRatio) * 0.2;
      }

      const ratio = this._fbRatio;
      const minNeed = Math.max(3, (Math.ceil(ratio) | 0) + 2);

      for (let i = 0; i < len; i++) {
        if (!priming) {
          if (cnt >= minNeed) {
            const i0 = (rp - 1) & mask;
            const i1 = rp;
            const i2 = (rp + 1) & mask;
            const i3 = (rp + 2) & mask;
            const t = frac;

            const l0 = left[i0], l1 = left[i1], l2 = left[i2], l3 = left[i3];
            const la0 = -0.5 * l0 + 1.5 * l1 - 1.5 * l2 + 0.5 * l3;
            const la1 = l0 - 2.5 * l1 + 2.0 * l2 - 0.5 * l3;
            const la2 = -0.5 * l0 + 0.5 * l2;
            l = ((la0 * t + la1) * t + la2) * t + l1;

            const r0 = right[i0], r1 = right[i1], r2 = right[i2], r3 = right[i3];
            const ra0 = -0.5 * r0 + 1.5 * r1 - 1.5 * r2 + 0.5 * r3;
            const ra1 = r0 - 2.5 * r1 + 2.0 * r2 - 0.5 * r3;
            const ra2 = -0.5 * r0 + 0.5 * r2;
            r = ((ra0 * t + ra1) * t + ra2) * t + r1;

            if (l > 1) l = 1; else if (l < -1) l = -1;
            if (r > 1) r = 1; else if (r < -1) r = -1;

            if (fadeInRem > 0) {
              const g = (FADE_SAMPLES - fadeInRem + 1) / FADE_SAMPLES;
              l *= g;
              r *= g;
              fadeInRem--;
            }

            outL[i] = l;
            outR[i] = r;

            frac += ratio;
            const adv = frac | 0;
            if (adv > 0) {
              frac -= adv;
              rp = (rp + adv) & mask;
              cnt -= adv;
            }
            continue;
          }

          this.underruns++;
          priming = true;
          fadeInRem = 0;
          this._fbDecayStartL = l;
          this._fbDecayStartR = r;
          decayTot = FADE_SAMPLES;
          this._fbDecayTotal = decayTot;
          decayRem = FADE_SAMPLES;
        }

        if (decayRem > 0) {
          decayRem--;
          const g = decayRem / decayTot;
          l = this._fbDecayStartL * g;
          r = this._fbDecayStartR * g;
        } else {
          l = 0;
          r = 0;
        }
        outL[i] = l;
        outR[i] = r;
      }

      this._fbRpos = rp;
      this._fbCount = cnt;
      this._fbFrac = frac;
      this._fbPriming = priming;
      this._fbFadeInRem = fadeInRem;
      this._fbDecayRem = decayRem;
      this._fbLastL = l;
      this._fbLastR = r;
      this.bufferedFrames = cnt;
      this.ratio = ratio;
      this.priming = priming;
    };
    this.scriptNode.connect(this.gainNode);
    this.mode = 'script-fallback';
    this.ready = true;
  }

  unlock() {
    if (this.backgroundPaused) return;
    if (!this.ready && !this.starting) {
      this.init();
    } else if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().then(() => {
        if (!this.backgroundPaused) {
          this._rampGainToTarget(0.015);
        }
      }).catch(() => {});
    }
  }

  _targetGain() {
    if (this.muted || this.backgroundPaused) return 0;
    return Math.max(0, Math.min(1, this.volume));
  }

  _rampGainToTarget(rampSeconds = 0.015) {
    if (!this.gainNode || !this.ctx) return;
    const now = this.ctx.currentTime;
    const target = this._targetGain();
    const g = this.gainNode.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(target, now + rampSeconds);
  }

  _applyGain() {
    if (!this.gainNode || !this.ctx) return;
    const target = this._targetGain();
    this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime, 0.012);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyGain();
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    this._applyGain();
  }

  /**
   * Click-free suspend for background tabs (`document.hidden === true`) or manual pause:
   * smoothly ramps gain to 0 over ~10 ms, pauses the worklet stream without counting
   * underruns, and suspends the AudioContext.
   */
  suspendSmooth() {
    if (this.backgroundPaused) return;
    this.backgroundPaused = true;
    const token = ++this._visToken;
    clearTimeout(this._suspendTimer);
    this._suspendTimer = null;

    if (!this.ctx) return;

    if (this.gainNode && this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      const g = this.gainNode.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.010);
    }

    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'pause' });
    }
    if (this.scriptNode) {
      const sr = this.ctx.sampleRate || SPU_SAMPLE_RATE;
      const rampLen = Math.max(FADE_SAMPLES, Math.round(sr * 0.010));
      this._fbPaused = true;
      this._fbFadeInRem = 0;
      this._fbDecayStartL = this._fbLastL;
      this._fbDecayStartR = this._fbLastR;
      this._fbDecayTotal = rampLen;
      this._fbDecayRem = (Math.abs(this._fbLastL) > 1e-6 || Math.abs(this._fbLastR) > 1e-6) ? rampLen : 0;
    }

    // Fallback suspend timer in case worklet message is delayed or in script-fallback mode
    this._suspendTimer = setTimeout(() => {
      this._suspendTimer = null;
      if (this._visToken === token && this.backgroundPaused && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, 20);
  }

  /**
   * Click-free resume when returning to foreground (`document.hidden === false`) or unpausing:
   * clears any stale audio queue, resumes AudioContext, and ramps gain smoothly over ~15 ms.
   */
  async resumeSmooth() {
    if (!this.backgroundPaused) return;
    this.backgroundPaused = false;
    const token = ++this._visToken;
    clearTimeout(this._suspendTimer);
    this._suspendTimer = null;

    // Clear stale ring buffer & re-enter priming state so resume never bursts or chops
    this.reset(false);

    if (!this.ctx) return;

    if (this.gainNode) {
      const now = this.ctx.currentTime;
      const g = this.gainNode.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(0, now);
    }

    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch (_) {}
    }

    if (this._visToken === token && !this.backgroundPaused && this.gainNode && this.ctx) {
      const now = this.ctx.currentTime;
      const target = this._targetGain();
      const g = this.gainNode.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(0, now);
      g.linearRampToValueAtTime(target, now + 0.015);
    }
  }

  /**
   * Push interleaved stereo 16-bit signed PCM frames from the SPU.
   * Accepts an Int16Array (length = frames * 2).
   */
  pushSamples(int16Interleaved) {
    if (!this.ready || this.backgroundPaused || !int16Interleaved || int16Interleaved.length < 2) return;
    if (this.ctx && this.ctx.state !== 'running') return;

    if (this.workletNode) {
      // Copy into a dedicated buffer and transfer ownership to the worklet thread
      const copy = new Int16Array(int16Interleaved.length);
      copy.set(int16Interleaved);
      this.workletNode.port.postMessage({ type: 'pcm', samples: copy }, [copy.buffer]);
      return;
    }

    if (this.scriptNode) {
      const mask = RING_FRAMES - 1;
      const frames = int16Interleaved.length >> 1;
      const scale = 1 / 32768;
      if (this._fbCount + frames > MAX_LEAD_FRAMES) {
        const keep = Math.min(this._fbCount, TARGET_LEAD_FRAMES);
        const drop = this._fbCount - keep;
        this._fbRpos = (this._fbRpos + drop) & mask;
        this._fbCount = keep;
        this._fbFrac = 0;
        this.overflows++;
        this._fbFadeInRem = FADE_SAMPLES;
        const prevIdx = (this._fbRpos - 1) & mask;
        this._fbL[prevIdx] = this._fbCount > 0 ? this._fbL[this._fbRpos] : 0;
        this._fbR[prevIdx] = this._fbCount > 0 ? this._fbR[this._fbRpos] : 0;
      }
      const avail = Math.max(0, (RING_FRAMES - 2) - this._fbCount);
      const n = frames < avail ? frames : avail;
      let wp = this._fbWpos;
      for (let i = 0; i < n; i++) {
        this._fbL[wp] = int16Interleaved[i * 2] * scale;
        this._fbR[wp] = int16Interleaved[i * 2 + 1] * scale;
        wp = (wp + 1) & mask;
      }
      this._fbWpos = wp;
      this._fbCount += n;
      this.bufferedFrames = this._fbCount;
    }
  }

  reset(clearStats = false) {
    this._fbRpos = 0;
    this._fbWpos = 0;
    this._fbCount = 0;
    this._fbFrac = 0;
    this._fbRatio = this._fbBaseRatio;
    this._fbDrcInt = 0;
    this._fbPriming = true;
    this._fbPaused = this.backgroundPaused;
    this._fbFadeInRem = 0;
    this._fbDecayRem = 0;
    this._fbLastL = 0;
    this._fbLastR = 0;
    this._fbL[RING_FRAMES - 1] = 0;
    this._fbR[RING_FRAMES - 1] = 0;
    this.bufferedFrames = 0;
    this.priming = true;
    if (clearStats) {
      this.underruns = 0;
      this.overflows = 0;
    }
    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'reset',
        clearStats: Boolean(clearStats),
        paused: this.backgroundPaused,
      });
    }
  }

  getStats() {
    const outRate = this.ctx ? this.ctx.sampleRate : SPU_SAMPLE_RATE;
    return {
      mode: this.mode,
      sampleRate: outRate,
      inputSampleRate: SPU_SAMPLE_RATE,
      state: this.ctx ? this.ctx.state : 'uninitialized',
      bufferedFrames: this.bufferedFrames,
      targetFrames: TARGET_LEAD_FRAMES,
      latencyMs: Math.round((this.bufferedFrames / SPU_SAMPLE_RATE) * 10000) / 10,
      bufferPct: Math.min(100, Math.round((this.bufferedFrames / (TARGET_LEAD_FRAMES * 2)) * 100)),
      underruns: this.underruns,
      overflows: this.overflows,
      ratio: this.ratio,
      priming: this.priming,
      backgroundPaused: this.backgroundPaused,
    };
  }

  dispose() {
    clearTimeout(this._suspendTimer);
    this._suspendTimer = null;
    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.scriptNode) {
      this.scriptNode.disconnect();
      this.scriptNode = null;
    }
    if (this.gainNode) {
      this.gainNode.disconnect();
      this.gainNode = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }
    this.ready = false;
    this.mode = 'idle';
  }
}
