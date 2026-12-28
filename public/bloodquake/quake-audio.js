/**
 * BloodQuake WebAudio Engine (`web/quake-audio.js`)
 * Pure ES module, zero dependencies — works in both Browser (WebAudio) and Node.js (parsing/tests).
 *
 * Features:
 *  1. Direct Quake 1 `PACK` (.pak) archive reader extracting all `sound/*.wav` lumps
 *     completely independently of `AudioContext` (works before or after user gesture).
 *  2. Pure-JS RIFF/WAVE PCM decoder handling arbitrary chunk order (`fmt `, `LIST`,
 *     `cue `, `smpl`, `fact`, `data`, etc.), 8-bit unsigned & 16-bit signed PCM, mono/stereo,
 *     11025/22050/44100 Hz — decodes synchronously into WebAudio `AudioBuffer` with zero latency.
 *  3. Gesture-safe first-click unlock (`AudioContext` is NEVER created outside a user gesture),
 *     silent-buffer hardware kick, automatic `resume()` retry, and short-TTL pending SFX queue so
 *     sounds triggered on the very first click play the instant CoreAudio/WebAudio starts running.
 *  4. Master gain + `DynamicsCompressorNode` headroom limiter + `StereoPannerNode` spatial pan.
 *  5. Procedural Quake-style WebAudio synth SFX fallback for every sound ID + dark ambient drone.
 */

export const SFX_ID = Object.freeze({
  AXE_SWING: 1,
  SHOTGUN: 2,
  SUPER_SHOTGUN: 3,
  NAILGUN: 4,
  ROCKET_FIRE: 5,
  ROCKET_EXPLODE: 6,
  JUMP: 7,
  LAND: 8,
  PLAYER_PAIN: 9,
  PLAYER_DEATH: 10,
  HEALTH_PICKUP: 11,
  ARMOR_PICKUP: 12,
  WEAPON_PICKUP: 13,
  DOOR_CLOSE: 14,
  DOOR_MOVE: 15,
  PLAT_MOVE: 16,
  BUTTON: 17,
  TELEPORT: 18,
  SOLDIER_SIGHT: 19,
  SOLDIER_ATTACK: 20,
  SOLDIER_PAIN: 21,
  SOLDIER_DEATH: 22,
  DOG_SIGHT: 23,
  OGRE_SIGHT: 24,
  KNIGHT_SIGHT: 25,
  ZOMBIE_IDLE: 26,
  DEMON_SIGHT: 27,
  WATER_ENTER: 28,
  LAVA_BURN: 29,
  SECRET: 30,
  KEY_PICKUP: 31,
  DOOR_LOCKED: 32,
  POWERUP: 33,
  // Weapons & combat (34..40)
  SUPER_NAIL: 34,
  GRENADE_FIRE: 35,
  GRENADE_BOUNCE: 36,
  LIGHTNING_START: 37,
  LIGHTNING_HIT: 38,
  AXE_HIT_WALL: 39,
  RICOCHET: 40,
  // Player / water / gib (41..47)
  LAND_HARD: 41,
  WATER_OUT: 42,
  WATER_JUMP: 43,
  LAVA_IN: 44,
  DROWN: 45,
  GASP: 46,
  GIB: 47,
  // Per-monster sight / attack / pain / death (48..80)
  DOG_ATK: 48,
  DOG_PAIN: 49,
  DOG_DEATH: 50,
  OGRE_SAW: 51,
  OGRE_PAIN: 52,
  OGRE_DEATH: 53,
  KNIGHT_ATK: 54,
  KNIGHT_PAIN: 55,
  KNIGHT_DEATH: 56,
  ZOMBIE_ATK: 57,
  ZOMBIE_HIT: 58,
  ZOMBIE_PAIN: 59,
  ZOMBIE_FALL: 60,
  ZOMBIE_GIB: 61,
  DEMON_JUMP: 62,
  DEMON_ATK: 63,
  DEMON_PAIN: 64,
  DEMON_DEATH: 65,
  WIZ_SIGHT: 66,
  WIZ_ATK: 67,
  WIZ_PAIN: 68,
  WIZ_DEATH: 69,
  SHAM_SIGHT: 70,
  SHAM_MELEE: 71,
  SHAM_SMACK: 72,
  SHAM_CHARGE: 73,
  SHAM_BOOM: 74,
  SHAM_PAIN: 75,
  SHAM_DEATH: 76,
  BOSS_SIGHT: 77,
  BOSS_THROW: 78,
  BOSS_PAIN: 79,
  BOSS_DEATH: 80,
  // Boss emerge / e1m7 lightning / powerup / trains / ambience SFX (81..87)
  BOSS_OUT: 81,
  EVENT_LIGHTNING: 82,
  PROTECT_HIT: 83,
  TRAIN_MOVE: 84,
  TRAIN_STOP: 85,
  WINDFLY: 86,
  TALK: 87,
});

/** Canonical pak0.pak WAV lookup paths (with fallbacks) matching core/src/game.blood SFX IDs 1..87. */
export const SFX_PATHS = Object.freeze({
  1: ['weapons/ax1.wav', 'player/axhit2.wav'],
  2: ['weapons/guncock.wav'],
  3: ['weapons/shotgn2.wav', 'weapons/guncock.wav'],
  4: ['weapons/rocket1i.wav', 'weapons/spike2.wav'],
  5: ['weapons/sgun1.wav', 'weapons/guncock.wav'],
  6: ['weapons/r_exp3.wav'],
  7: ['player/plyrjmp8.wav'],
  8: ['player/land.wav', 'player/land2.wav'],
  9: ['player/pain1.wav', 'player/pain2.wav', 'player/pain3.wav'],
  10: ['player/death1.wav', 'player/death2.wav'],
  11: ['items/health1.wav', 'items/r_item1.wav', 'items/r_item2.wav'],
  12: ['items/armor1.wav'],
  13: ['weapons/pkup.wav', 'weapons/lock4.wav'],
  14: ['doors/drclos4.wav', 'doors/ddoor2.wav', 'doors/meduse.wav'],
  15: ['doors/doormv1.wav', 'doors/ddoor1.wav', 'doors/medtry.wav'],
  16: ['plats/plat1.wav', 'plats/medplat1.wav'],
  17: ['buttons/airbut1.wav', 'buttons/switch04.wav', 'buttons/switch21.wav'],
  18: ['misc/r_tele1.wav', 'misc/r_tele2.wav', 'misc/r_tele3.wav'],
  19: ['soldier/sight1.wav'],
  20: ['soldier/sattck1.wav', 'weapons/guncock.wav'],
  21: ['soldier/pain1.wav', 'soldier/pain2.wav'],
  22: ['soldier/death1.wav'],
  23: ['dog/dsight.wav', 'dog/dattack1.wav'],
  24: ['ogre/ogwake.wav', 'ogre/ogidle.wav'],
  25: ['knight/ksight.wav', 'knight/kdeath.wav'],
  26: ['zombie/z_idle.wav', 'zombie/z_pain.wav'],
  27: ['demon/sight2.wav', 'demon/dland2.wav'],
  28: ['player/inh2o.wav', 'misc/h2ohit1.wav', 'player/h2ojump.wav'],
  29: ['player/lburn1.wav', 'player/lburn2.wav', 'player/pain1.wav'],
  30: ['misc/secret.wav', 'misc/talk.wav'],
  31: ['misc/medkey.wav', 'misc/runekey.wav'],
  32: ['doors/medtry.wav', 'doors/basetry.wav', 'doors/runetry.wav'],
  33: ['items/damage.wav', 'items/protect.wav', 'items/inv1.wav'],
  34: ['weapons/spike2.wav', 'weapons/rocket1i.wav'],
  35: ['weapons/grenade.wav', 'weapons/sgun1.wav'],
  36: ['weapons/bounce.wav', 'weapons/tink1.wav'],
  37: ['weapons/lstart.wav', 'weapons/lhit.wav'],
  38: ['weapons/lhit.wav', 'weapons/lstart.wav'],
  39: ['player/axhit2.wav', 'player/axhit1.wav', 'weapons/tink1.wav'],
  40: ['weapons/ric1.wav', 'weapons/ric2.wav', 'weapons/tink1.wav'],
  41: ['player/land2.wav', 'player/land.wav'],
  42: ['misc/outwater.wav', 'player/inh2o.wav'],
  43: ['player/h2ojump.wav', 'player/plyrjmp8.wav'],
  44: ['player/inlava.wav', 'player/lburn1.wav'],
  45: ['player/drown1.wav', 'player/drown2.wav', 'player/pain1.wav'],
  46: ['player/gasp1.wav', 'player/gasp2.wav'],
  47: ['player/udeath.wav', 'player/gib.wav'],
  48: ['dog/dattack1.wav'],
  49: ['dog/dpain1.wav'],
  50: ['dog/ddeath.wav'],
  51: ['ogre/ogsawatk.wav'],
  52: ['ogre/ogpain1.wav'],
  53: ['ogre/ogdth.wav'],
  54: ['knight/sword1.wav', 'knight/sword2.wav'],
  55: ['knight/khurt.wav'],
  56: ['knight/kdeath.wav'],
  57: ['zombie/z_shot1.wav'],
  58: ['zombie/z_hit.wav', 'zombie/z_miss.wav'],
  59: ['zombie/z_pain.wav', 'zombie/z_pain1.wav'],
  60: ['zombie/z_fall.wav'],
  61: ['zombie/z_gib.wav', 'player/udeath.wav'],
  62: ['demon/djump.wav'],
  63: ['demon/dhit2.wav'],
  64: ['demon/dpain1.wav'],
  65: ['demon/ddeath.wav'],
  66: ['wizard/wsight.wav'],
  67: ['wizard/wattack.wav'],
  68: ['wizard/wpain.wav'],
  69: ['wizard/wdeath.wav'],
  70: ['shambler/ssight.wav'],
  71: ['shambler/melee1.wav', 'shambler/melee2.wav'],
  72: ['shambler/smack.wav'],
  73: ['shambler/sattck1.wav'],
  74: ['shambler/sboom.wav'],
  75: ['shambler/shurt2.wav'],
  76: ['shambler/sdeath.wav'],
  77: ['boss1/sight1.wav', 'boss1/out1.wav'],
  78: ['boss1/throw.wav'],
  79: ['boss1/pain.wav'],
  80: ['boss1/death.wav'],
  81: ['boss1/out1.wav', 'boss1/sight1.wav'],
  82: ['misc/power.wav', 'weapons/lstart.wav'],
  83: ['items/protect3.wav', 'items/protect.wav'],
  84: ['plats/train1.wav', 'plats/plat1.wav'],
  85: ['plats/train2.wav', 'plats/plat2.wav'],
  86: ['ambience/windfly.wav', 'ambience/wind2.wav'],
  87: ['misc/talk.wav'],
});

/** Canonical pak0.pak looping ambience/*.wav tracks for BSP leaf & static ambient_* channels. */
export const AMBIENT_PATHS = Object.freeze({
  // BSP leaf dleaf_t.ambient_level[0..3]: water, sky, slime, lava
  ambient0: ['ambience/water1.wav'],
  ambient1: ['ambience/wind2.wav'],
  ambient2: ['ambience/suck1.wav', 'ambience/water1.wav'],
  ambient3: ['ambience/fire1.wav', 'ambience/drone6.wav'],
  // Static map ambient_* entities (ATTN_STATIC)
  amb_comp: ['ambience/comp1.wav'],
  amb_drip: ['ambience/drip1.wav'],
  amb_drone: ['ambience/drone6.wav'],
  amb_swamp: ['ambience/swamp1.wav', 'ambience/swamp2.wav'],
  amb_hum: ['ambience/hum1.wav', 'ambience/buzz1.wav'],
  amb_fire: ['ambience/fire1.wav'],
  amb_fl_hum: ['ambience/fl_hum1.wav', 'ambience/buzz1.wav'],
});

const AMBIENT_KEYS = Object.freeze(Object.keys(AMBIENT_PATHS));
const LEAF_AMBIENT_KEYS = new Set(['ambient0', 'ambient1', 'ambient2', 'ambient3']);

function toUint8Array(input) {
  if (!input) return null;
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function readU16LE(bytes, off) {
  return bytes[off] | (bytes[off + 1] << 8);
}

function readU32LE(bytes, off) {
  return (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0;
}

function readAscii(bytes, off, len) {
  let out = '';
  for (let i = 0; i < len && off + i < bytes.length; i++) {
    const c = bytes[off + i];
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

/**
 * Parses a Quake 1 `PACK` archive and extracts all `sound/*.wav` entries.
 * Keys in the returned `Map` are lowercase paths relative to `sound/` (e.g. `weapons/guncock.wav`).
 */
export function parsePakAudioLumps(pakInput) {
  const pakBytes = toUint8Array(pakInput);
  const wavs = new Map();
  if (!pakBytes || pakBytes.length < 12) {
    return { wavs, entryCount: 0 };
  }
  const magic = readAscii(pakBytes, 0, 4);
  if (magic !== 'PACK') {
    return { wavs, entryCount: 0 };
  }
  const dirOff = readU32LE(pakBytes, 4);
  const dirLen = readU32LE(pakBytes, 8);
  if (dirOff + dirLen > pakBytes.length || dirLen % 64 !== 0) {
    return { wavs, entryCount: 0 };
  }
  const entryCount = dirLen / 64;
  for (let i = 0; i < entryCount; i++) {
    const entry = dirOff + i * 64;
    const rawName = readAscii(pakBytes, entry, 56).replace(/\\/g, '/').toLowerCase();
    const fpos = readU32LE(pakBytes, entry + 56);
    const size = readU32LE(pakBytes, entry + 60);
    if (size < 44 || fpos + size > pakBytes.length) continue;
    if (rawName.startsWith('sound/') && rawName.endsWith('.wav')) {
      const rel = rawName.slice(6);
      wavs.set(rel, pakBytes.subarray(fpos, fpos + size));
    }
  }
  return { wavs, entryCount };
}

/**
 * Pure-JS RIFF/WAVE PCM decoder supporting arbitrary RIFF chunk order (`fmt `, `LIST`,
 * `cue `, `smpl`, `fact`, `data`, etc.), 8-bit unsigned and 16-bit signed PCM (mono/stereo).
 * Returns `{ sampleRate, channels, bitsPerSample, frames, data: Float32Array[] }` or `null`.
 */
export function decodeWavPcm(wavInput) {
  const wavBytes = toUint8Array(wavInput);
  if (!wavBytes || wavBytes.length < 44) return null;
  if (readAscii(wavBytes, 0, 4) !== 'RIFF' || readAscii(wavBytes, 8, 4) !== 'WAVE') {
    return null;
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataOff = -1;
  let dataLen = 0;

  let off = 12;
  while (off + 8 <= wavBytes.length) {
    const id = readAscii(wavBytes, off, 4);
    const chunkSize = readU32LE(wavBytes, off + 4);
    const payload = off + 8;

    if (id === 'fmt ' && chunkSize >= 16 && payload + 16 <= wavBytes.length) {
      audioFormat = readU16LE(wavBytes, payload);
      channels = readU16LE(wavBytes, payload + 2);
      sampleRate = readU32LE(wavBytes, payload + 4);
      bitsPerSample = readU16LE(wavBytes, payload + 14);
      // Handle WAVE_FORMAT_EXTENSIBLE (0xFFFE) with PCM subformat GUID (0x0001)
      if (audioFormat === 0xfffe && chunkSize >= 40 && payload + 26 <= wavBytes.length) {
        const subFormat = readU16LE(wavBytes, payload + 24);
        if (subFormat === 1) audioFormat = 1;
      }
      hasFmt = true;
    } else if (id === 'data' && dataOff < 0) {
      dataOff = payload;
      dataLen = Math.min(chunkSize, Math.max(0, wavBytes.length - payload));
    }

    if (hasFmt && dataOff >= 0) break;

    const padded = chunkSize + (chunkSize & 1);
    const nextOff = payload + padded;
    if (nextOff <= off) break;
    off = nextOff;
  }

  if (!hasFmt || audioFormat !== 1 || channels < 1 || channels > 2) return null;
  if (sampleRate < 4000 || sampleRate > 192000) return null;
  if (bitsPerSample !== 8 && bitsPerSample !== 16) return null;
  if (dataOff < 0 || dataLen === 0) return null;

  const bytesPerSample = bitsPerSample >> 3;
  const frameSize = bytesPerSample * channels;
  const frames = Math.floor(dataLen / frameSize);
  if (frames <= 0) return null;

  const chData = [];
  for (let c = 0; c < channels; c++) {
    chData.push(new Float32Array(frames));
  }

  if (bitsPerSample === 8) {
    let p = dataOff;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < channels; c++) {
        chData[c][i] = (wavBytes[p++] - 128) / 128;
      }
    }
  } else {
    let p = dataOff;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < channels; c++) {
        let s = wavBytes[p] | (wavBytes[p + 1] << 8);
        if (s & 0x8000) s -= 0x10000;
        chData[c][i] = s / 32768;
        p += 2;
      }
    }
  }

  return { sampleRate, channels, bitsPerSample, frames, data: chData };
}

function createResampledBuffer(ctx, pcm) {
  try {
    const ab = ctx.createBuffer(pcm.channels, pcm.frames, pcm.sampleRate);
    for (let c = 0; c < pcm.channels; c++) {
      if (typeof ab.copyToChannel === 'function') {
        ab.copyToChannel(pcm.data[c], c);
      } else {
        ab.getChannelData(c).set(pcm.data[c]);
      }
    }
    return ab;
  } catch (_) {
    // Fallback linear resample to ctx.sampleRate if host rejects an unusual WAV sample rate
    const targetRate = ctx.sampleRate || 44100;
    const ratio = targetRate / pcm.sampleRate;
    const outFrames = Math.max(1, Math.round(pcm.frames * ratio));
    const ab = ctx.createBuffer(pcm.channels, outFrames, targetRate);
    for (let c = 0; c < pcm.channels; c++) {
      const src = pcm.data[c];
      const dst = ab.getChannelData(c);
      for (let i = 0; i < outFrames; i++) {
        const pos = i / ratio;
        const i0 = Math.min(pcm.frames - 1, Math.floor(pos));
        const i1 = Math.min(pcm.frames - 1, i0 + 1);
        const frac = pos - i0;
        dst[i] = src[i0] + (src[i1] - src[i0]) * frac;
      }
    }
    return ab;
  }
}

const PENDING_SFX_MAX = 8;
const PENDING_SFX_TTL_MS = 600;
const MAX_TOTAL_VOICES = 32;
const DEFAULT_MAX_VOICES_PER_ID = 4;
const SAME_TICK_DEDUPE_MS = 2;
const SINGLE_CHANNEL_SFX_IDS = new Set([
  SFX_ID.DOOR_MOVE,
  SFX_ID.DOOR_CLOSE,
  SFX_ID.PLAT_MOVE,
  SFX_ID.TRAIN_MOVE,
  SFX_ID.TRAIN_STOP,
  SFX_ID.LIGHTNING_START,
  SFX_ID.EVENT_LIGHTNING,
]);

export class QuakeAudio {
  constructor(options = {}) {
    this.onStateChange = options.onStateChange || null;
    this.ctx = null;
    this.compressor = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.ambientGain = null;
    this.noiseBuffer = null;

    this.masterVolume = typeof options.masterVolume === 'number'
      ? Math.max(0, Math.min(1, options.masterVolume))
      : 0.85;
    this.sfxMuted = false;
    this.ambientMuted = false;
    this.rawWavs = new Map();
    this.decodedBuffers = new Map();
    this.decodedAmbientBuffers = new Map();

    this._pendingSfx = [];
    this._activeVoices = [];
    this._lastTrigger = new Map();
    this._kicked = false;
    this._synthAmbientStarted = false;
    this._synthAmbientNodes = [];
    this._pakAmbientStarted = false;
    this._pakAmbientChannels = new Map();
    this._ambientLevels = {};
    for (const key of AMBIENT_KEYS) {
      this._ambientLevels[key] = 0;
    }
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    } catch (_) {
      this.ctx = new AudioCtx();
    }

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    // Master limiter / dynamics compressor prevents clipping on rapid shotgun/rocket/door bursts
    if (typeof this.ctx.createDynamicsCompressor === 'function') {
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 8;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.12;
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    } else {
      this.masterGain.connect(this.ctx.destination);
    }

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.sfxMuted ? 0 : 0.9;
    this.sfxGain.connect(this.masterGain);

    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.value = this.ambientMuted ? 0 : this._targetAmbientMasterGain();
    this.ambientGain.connect(this.masterGain);

    // Pre-build 2s deterministic white noise buffer for procedural explosions/shotguns/water
    const sr = this.ctx.sampleRate || 44100;
    const buf = this.ctx.createBuffer(1, sr * 2, sr);
    const ch = buf.getChannelData(0);
    let seed = 0x1337beef;
    for (let i = 0; i < ch.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      ch[i] = (seed / 0x80000000) - 1;
    }
    this.noiseBuffer = buf;

    this.ctx.addEventListener?.('statechange', () => {
      if (this.ctx?.state === 'running') {
        this._onContextRunning();
      }
      this.onStateChange?.();
    });
    return this.ctx;
  }

  _kickHardware(ctx) {
    if (this._kicked || !ctx || !this.masterGain) return;
    this._kicked = true;
    try {
      const silent = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.masterGain);
      src.start(0);
    } catch (_) {
      this._kicked = false;
    }
  }

  _targetAmbientMasterGain() {
    return this.rawWavs.size > 0 ? 0.65 : 0.22;
  }

  _prewarmPakBuffers() {
    if (!this.ctx || this.rawWavs.size === 0) return;
    for (const key of Object.keys(SFX_PATHS)) {
      const id = Number(key);
      if (!this.decodedBuffers.has(id)) {
        this._getPakBuffer(id);
      }
    }
    for (const key of AMBIENT_KEYS) {
      if (!this.decodedAmbientBuffers.has(key)) {
        this._getPakAmbientBuffer(key);
      }
    }
  }

  _flushPendingSfx() {
    if (this._pendingSfx.length === 0) return;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const queued = this._pendingSfx;
    this._pendingSfx = [];
    const tNow = nowMs();
    for (let i = 0; i < queued.length; i++) {
      const ev = queued[i];
      if (tNow - ev.ts <= PENDING_SFX_TTL_MS) {
        this._dispatchSfx(ev.id, ev.vol, ev.pan);
      }
    }
  }

  _onContextRunning() {
    this._prewarmPakBuffers();
    this._syncAmbientMode();
    this._flushPendingSfx();
  }

  isUnlocked() {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  /**
   * Must be called synchronously inside a real user gesture (`pointerdown`, `mousedown`,
   * `click`, `touchstart`, `keydown`) before any `await`.
   */
  unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return;

    this._kickHardware(ctx);

    if (ctx.state !== 'running') {
      try {
        const res = ctx.resume();
        if (res && typeof res.then === 'function') {
          res.then(() => {
            if (this.ctx?.state === 'running') {
              this._onContextRunning();
            }
            this.onStateChange?.();
          }).catch(() => {});
        }
      } catch (_) {
        // Will retry on next user gesture
      }
    } else {
      this._onContextRunning();
    }

    this.onStateChange?.();
  }

  /**
   * Parses and stores raw PAK WAV slices independent of `AudioContext`.
   * Works identically whether called BEFORE or AFTER `unlock()`.
   */
  loadPak(pakBytes) {
    this.decodedBuffers.clear();
    this.decodedAmbientBuffers.clear();
    this._stopPakAmbient();
    for (const key of AMBIENT_KEYS) {
      this._ambientLevels[key] = 0;
    }

    const bytes = toUint8Array(pakBytes);
    if (!bytes || bytes.length === 0) {
      this.rawWavs = new Map();
      this._syncAmbientMode();
      return { wavCount: 0, ambientCount: 0 };
    }
    const { wavs } = parsePakAudioLumps(bytes);
    this.rawWavs = wavs;

    let ambientCount = 0;
    for (const key of AMBIENT_KEYS) {
      const candidates = AMBIENT_PATHS[key];
      if (candidates && candidates.some((path) => wavs.has(path))) {
        ambientCount++;
      }
    }

    if (this.ctx) {
      this._prewarmPakBuffers();
      this._syncAmbientMode();
    }
    return { wavCount: wavs.size, ambientCount };
  }

  getStats() {
    return {
      wavLumps: this.rawWavs.size,
      decodedCount: this.decodedBuffers.size,
      ambientTracks: this._pakAmbientChannels.size,
      ambientDecodedCount: this.decodedAmbientBuffers.size,
      ambientMode: this.rawWavs.size > 0 ? 'pak' : 'synth',
      activeVoices: this._activeVoices.length,
      masterVolume: this.masterVolume,
      sfxMuted: this.sfxMuted,
      ambientMuted: this.ambientMuted,
      unlocked: this.isUnlocked(),
      state: this.ctx ? this.ctx.state : 'uninitialized',
    };
  }

  setMasterVolume(vol) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.85));
    this.masterVolume = clamped;
    if (this.masterGain && this.ctx) {
      if (typeof this.masterGain.gain.setTargetAtTime === 'function') {
        this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.015);
      } else {
        this.masterGain.gain.value = clamped;
      }
    }
    this.onStateChange?.();
    return this.masterVolume;
  }

  setSfxMuted(muted) {
    this.sfxMuted = Boolean(muted);
    if (this.sfxGain && this.ctx) {
      const target = this.sfxMuted ? 0 : 0.9;
      if (typeof this.sfxGain.gain.setTargetAtTime === 'function') {
        this.sfxGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
      } else {
        this.sfxGain.gain.value = target;
      }
    }
    this.onStateChange?.();
    return this.sfxMuted;
  }

  toggleSfxMute() {
    return this.setSfxMuted(!this.sfxMuted);
  }

  setAmbientMuted(muted) {
    this.ambientMuted = Boolean(muted);
    if (this.ambientGain && this.ctx) {
      const target = this.ambientMuted ? 0 : this._targetAmbientMasterGain();
      if (typeof this.ambientGain.gain.setTargetAtTime === 'function') {
        this.ambientGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
      } else {
        this.ambientGain.gain.value = target;
      }
    }
    this.onStateChange?.();
    return this.ambientMuted;
  }

  toggleAmbientMute() {
    return this.setAmbientMuted(!this.ambientMuted);
  }

  _getPakBuffer(id) {
    if (!this.ctx || this.rawWavs.size === 0) return null;
    if (this.decodedBuffers.has(id)) return this.decodedBuffers.get(id);

    const candidates = SFX_PATHS[id];
    if (!candidates) return null;
    for (const path of candidates) {
      const bytes = this.rawWavs.get(path);
      if (!bytes) continue;
      const pcm = decodeWavPcm(bytes);
      if (!pcm) continue;
      const ab = createResampledBuffer(this.ctx, pcm);
      this.decodedBuffers.set(id, ab);
      return ab;
    }
    this.decodedBuffers.set(id, null);
    return null;
  }

  _getPakAmbientBuffer(key) {
    if (!this.ctx || this.rawWavs.size === 0) return null;
    if (this.decodedAmbientBuffers.has(key)) return this.decodedAmbientBuffers.get(key);

    const candidates = AMBIENT_PATHS[key];
    if (!candidates) return null;
    for (const path of candidates) {
      const bytes = this.rawWavs.get(path);
      if (!bytes) continue;
      const pcm = decodeWavPcm(bytes);
      if (!pcm) continue;
      const ab = createResampledBuffer(this.ctx, pcm);
      this.decodedAmbientBuffers.set(key, ab);
      return ab;
    }
    this.decodedAmbientBuffers.set(key, null);
    return null;
  }

  _enqueuePending(id, vol, pan) {
    const tNow = nowMs();
    this._pendingSfx.push({ id, vol, pan, ts: tNow });
    if (this._pendingSfx.length > PENDING_SFX_MAX) {
      this._pendingSfx.shift();
    }
  }

  _stealVoice(voice) {
    const idx = this._activeVoices.indexOf(voice);
    if (idx >= 0) {
      this._activeVoices.splice(idx, 1);
    }
    try {
      voice.stop();
    } catch (_) {
      // Ignore already stopped voice
    }
  }

  _enforceVoiceLimits(id) {
    const tNow = nowMs();
    // Prune any expired synth voices
    for (let i = this._activeVoices.length - 1; i >= 0; i--) {
      if (this._activeVoices[i].expiresAt > 0 && tNow >= this._activeVoices[i].expiresAt) {
        this._activeVoices.splice(i, 1);
      }
    }

    const perIdLimit = SINGLE_CHANNEL_SFX_IDS.has(id) ? 2 : DEFAULT_MAX_VOICES_PER_ID;
    let sameCount = 0;
    let oldestSame = null;
    for (let i = 0; i < this._activeVoices.length; i++) {
      const v = this._activeVoices[i];
      if (v.id === id) {
        sameCount++;
        if (!oldestSame || v.startedAt < oldestSame.startedAt) {
          oldestSame = v;
        }
      }
    }
    if (sameCount >= perIdLimit && oldestSame) {
      this._stealVoice(oldestSame);
    }

    while (this._activeVoices.length >= MAX_TOTAL_VOICES) {
      this._stealVoice(this._activeVoices[0]);
    }
  }

  _dispatchSfx(id, vol, pan) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.sfxMuted || !id) return false;

    const tNow = nowMs();
    const prev = this._lastTrigger.get(id);
    // Avoid exact same-tick duplicate phase cancellation at the same pan while preserving
    // rapid nailgun/ricochet/monster polyphony (no 28ms global throttle).
    if (prev && tNow - prev.ts < SAME_TICK_DEDUPE_MS && Math.abs(pan - prev.pan) <= 8) {
      return false;
    }
    this._lastTrigger.set(id, { ts: tNow, pan });

    this._enforceVoiceLimits(id);

    const gainVal = Math.max(0.02, Math.min(1, (vol & 0xff) / 255));
    const panVal = Math.max(-1, Math.min(1, pan / 127));

    let panner = null;
    let dest = this.sfxGain;
    if (typeof ctx.createStereoPanner === 'function' && Math.abs(panVal) > 0.01) {
      panner = ctx.createStereoPanner();
      panner.pan.value = panVal;
      panner.connect(this.sfxGain);
      dest = panner;
    }

    const pakBuf = this._getPakBuffer(id);
    if (pakBuf) {
      const src = ctx.createBufferSource();
      src.buffer = pakBuf;
      const g = ctx.createGain();
      g.gain.value = gainVal;
      src.connect(g);
      g.connect(dest);

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        const idx = this._activeVoices.indexOf(voice);
        if (idx >= 0) this._activeVoices.splice(idx, 1);
        try { src.disconnect(); } catch (_) {}
        try { g.disconnect(); } catch (_) {}
        if (panner) {
          try { panner.disconnect(); } catch (_) {}
        }
      };

      const voice = {
        id,
        startedAt: tNow,
        expiresAt: tNow + Math.ceil((pakBuf.duration || 1.0) * 1000) + 120,
        stop: () => {
          const now = ctx.currentTime;
          try {
            g.gain.cancelScheduledValues(now);
            g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
            g.gain.linearRampToValueAtTime(0.0001, now + 0.008);
            src.stop(now + 0.01);
          } catch (_) {
            cleanup();
          }
        },
      };

      src.onended = cleanup;
      this._activeVoices.push(voice);
      src.start();
      return true;
    }

    const synthGain = ctx.createGain();
    synthGain.gain.value = 1.0;
    synthGain.connect(dest);
    const synthVoice = {
      id,
      startedAt: tNow,
      expiresAt: tNow + 650,
      stop: () => {
        const now = ctx.currentTime;
        try {
          synthGain.gain.cancelScheduledValues(now);
          synthGain.gain.setValueAtTime(Math.max(0.0001, synthGain.gain.value), now);
          synthGain.gain.linearRampToValueAtTime(0.0001, now + 0.008);
        } catch (_) {}
      },
    };
    this._activeVoices.push(synthVoice);
    this._playSynthSfx(id, gainVal, synthGain);
    return true;
  }

  /**
   * Plays a Quake SFX event (`id`: 1..80, `vol`: 0..255, `pan`: -127..127).
   * Never creates an autoplay-blocked `AudioContext` outside a user gesture; if the
   * context is currently resuming from the first gesture, queues the event briefly
   * so it fires the instant `ctx.state` reaches `'running'`.
   */
  playSfx(id, vol = 255, pan = 0) {
    if (this.sfxMuted || !id) return false;
    if (!this.ctx) {
      // Do not create AudioContext outside a gesture; keep a short-TTL pending event
      // in case a gesture triggers unlock() within the next few milliseconds.
      this._enqueuePending(id, vol, pan);
      return false;
    }
    if (this.ctx.state !== 'running') {
      this._enqueuePending(id, vol, pan);
      try {
        const res = this.ctx.resume();
        if (res && typeof res.then === 'function') {
          res.then(() => {
            if (this.ctx?.state === 'running') {
              this._onContextRunning();
            }
          }).catch(() => {});
        }
      } catch (_) {
        // Ignore until next user gesture
      }
      return false;
    }
    return this._dispatchSfx(id, vol, pan);
  }

  playEvents(events) {
    if (!events || events.length === 0) return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      this.playSfx(ev.id, ev.vol, ev.pan);
    }
  }

  /**
   * Updates real-time BSP leaf (`ambient0..3`) and static entity (`amb_*`) ambient channel
   * levels (0..255) from `EngineHudStatus`, smoothly crossfading PAK `ambience/*.wav` loops.
   */
  updateAmbient(hud) {
    if (!hud || typeof hud !== 'object') return;
    for (const key of AMBIENT_KEYS) {
      const raw = hud[key];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        this._ambientLevels[key] = Math.max(0, Math.min(255, raw));
      }
    }
    this._applyPakAmbientGains();
  }

  _applyPakAmbientGains() {
    if (!this.ctx || !this._pakAmbientStarted) return;
    const t = this.ctx.currentTime;
    for (const [key, ch] of this._pakAmbientChannels.entries()) {
      const level = this._ambientLevels[key] || 0;
      // Match Quake snd_dma.c: ambient_level (0.3) * leaf_level; mute below threshold 8
      const scaled = LEAF_AMBIENT_KEYS.has(key) ? 0.55 : 0.45;
      const target = level < 8 ? 0 : (level / 255) * scaled;
      if (typeof ch.gain.gain.setTargetAtTime === 'function') {
        ch.gain.gain.setTargetAtTime(target, t, 0.18);
      } else {
        ch.gain.gain.value = target;
      }
    }
  }

  _syncAmbientMode() {
    if (!this.ctx || !this.ambientGain) return;
    const targetMaster = this.ambientMuted ? 0 : this._targetAmbientMasterGain();
    if (typeof this.ambientGain.gain.setTargetAtTime === 'function') {
      this.ambientGain.gain.setTargetAtTime(targetMaster, this.ctx.currentTime, 0.08);
    } else {
      this.ambientGain.gain.value = targetMaster;
    }

    if (this.ctx.state !== 'running') return;

    if (this.rawWavs.size > 0) {
      this._stopSynthAmbient();
      this._startPakAmbient();
      this._applyPakAmbientGains();
    } else {
      this._stopPakAmbient();
      this._startSynthAmbient();
    }
  }

  _startPakAmbient() {
    if (this._pakAmbientStarted || !this.ctx || !this.ambientGain || this.rawWavs.size === 0) {
      return;
    }
    this._pakAmbientStarted = true;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    let chIdx = 0;
    for (const key of AMBIENT_KEYS) {
      const buf = this._getPakAmbientBuffer(key);
      if (!buf) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.ambientGain);
      const offset = buf.duration > 0.5 ? (chIdx * 0.37) % buf.duration : 0;
      src.start(t, offset);
      this._pakAmbientChannels.set(key, { src, gain });
      chIdx++;
    }
  }

  _stopPakAmbient() {
    if (!this._pakAmbientStarted && this._pakAmbientChannels.size === 0) return;
    this._pakAmbientStarted = false;
    for (const ch of this._pakAmbientChannels.values()) {
      try { ch.src.stop(); } catch (_) {}
      try { ch.src.disconnect(); } catch (_) {}
      try { ch.gain.disconnect(); } catch (_) {}
    }
    this._pakAmbientChannels.clear();
  }

  _stopSynthAmbient() {
    if (!this._synthAmbientStarted && this._synthAmbientNodes.length === 0) return;
    this._synthAmbientStarted = false;
    for (let i = 0; i < this._synthAmbientNodes.length; i++) {
      const node = this._synthAmbientNodes[i];
      if (typeof node.stop === 'function') {
        try { node.stop(); } catch (_) {}
      }
      if (typeof node.disconnect === 'function') {
        try { node.disconnect(); } catch (_) {}
      }
    }
    this._synthAmbientNodes.length = 0;
  }

  _startSynthAmbient() {
    if (this._synthAmbientStarted || !this.ctx || !this.ambientGain) return;
    this._synthAmbientStarted = true;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    // Demo-mode fallback: dark gothic industrial Quake-inspired drone (replaced by real
    // pak0.pak ambience/*.wav loops whenever a .pak is loaded)
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 175;
    lp.Q.value = 2.6;
    lp.connect(this.ambientGain);

    const freqs = [36.71, 36.92, 55.0, 73.42];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.value = freqs[i];
      const g = ctx.createGain();
      g.gain.value = i < 2 ? 0.24 : 0.12;
      osc.connect(g);
      g.connect(lp);
      osc.start(t);
      this._synthAmbientNodes.push(osc, g);
    }

    // Slow breathing filter modulation
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 65;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);
    lfo.start(t);
    this._synthAmbientNodes.push(lfo, lfoGain, lp);

    // Subtle cavernous wind / distant iron resonance
    if (this.noiseBuffer) {
      const wind = ctx.createBufferSource();
      wind.buffer = this.noiseBuffer;
      wind.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 240;
      bp.Q.value = 4.0;
      const wg = ctx.createGain();
      wg.gain.value = 0.14;
      wind.connect(bp);
      bp.connect(wg);
      wg.connect(this.ambientGain);
      wind.start(t);
      this._synthAmbientNodes.push(wind, bp, wg);
    }
  }

  _noiseBurst(t, dur, freq, q, filterType, vol, dest) {
    const ctx = this.ctx;
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(freq, t);
    filt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(dest);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  _toneSweep(t, dur, f0, f1, type, vol, dest) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _playSynthSfx(id, vol, dest) {
    const t = this.ctx.currentTime;
    switch (id) {
      case SFX_ID.AXE_SWING:
        this._noiseBurst(t, 0.14, 900, 1.8, 'bandpass', 0.45 * vol, dest);
        this._toneSweep(t, 0.12, 340, 110, 'triangle', 0.25 * vol, dest);
        break;
      case SFX_ID.SHOTGUN:
        this._noiseBurst(t, 0.24, 1400, 0.7, 'lowpass', 0.85 * vol, dest);
        this._toneSweep(t, 0.14, 190, 42, 'sawtooth', 0.6 * vol, dest);
        break;
      case SFX_ID.SUPER_SHOTGUN:
        this._noiseBurst(t, 0.34, 1700, 0.6, 'lowpass', 1.0 * vol, dest);
        this._toneSweep(t, 0.2, 160, 32, 'sawtooth', 0.78 * vol, dest);
        break;
      case SFX_ID.NAILGUN:
        this._noiseBurst(t, 0.06, 2600, 1.5, 'bandpass', 0.45 * vol, dest);
        this._toneSweep(t, 0.06, 520, 160, 'square', 0.32 * vol, dest);
        break;
      case SFX_ID.ROCKET_FIRE:
        this._noiseBurst(t, 0.28, 700, 1.0, 'bandpass', 0.72 * vol, dest);
        this._toneSweep(t, 0.26, 240, 58, 'sawtooth', 0.55 * vol, dest);
        break;
      case SFX_ID.ROCKET_EXPLODE:
        this._noiseBurst(t, 0.65, 520, 0.5, 'lowpass', 1.0 * vol, dest);
        this._toneSweep(t, 0.45, 110, 24, 'sawtooth', 0.8 * vol, dest);
        break;
      case SFX_ID.JUMP:
        this._toneSweep(t, 0.11, 130, 220, 'triangle', 0.36 * vol, dest);
        this._toneSweep(t + 0.02, 0.08, 190, 120, 'sawtooth', 0.18 * vol, dest);
        break;
      case SFX_ID.LAND:
        this._toneSweep(t, 0.09, 105, 38, 'sine', 0.45 * vol, dest);
        this._noiseBurst(t, 0.06, 400, 1.0, 'lowpass', 0.28 * vol, dest);
        break;
      case SFX_ID.PLAYER_PAIN:
        this._toneSweep(t, 0.19, 260, 105, 'sawtooth', 0.52 * vol, dest);
        break;
      case SFX_ID.PLAYER_DEATH:
        this._toneSweep(t, 0.55, 220, 48, 'sawtooth', 0.65 * vol, dest);
        break;
      case SFX_ID.HEALTH_PICKUP:
        this._toneSweep(t, 0.08, 440, 660, 'triangle', 0.38 * vol, dest);
        this._toneSweep(t + 0.07, 0.12, 660, 880, 'triangle', 0.38 * vol, dest);
        break;
      case SFX_ID.ARMOR_PICKUP:
        this._toneSweep(t, 0.1, 330, 550, 'square', 0.28 * vol, dest);
        this._toneSweep(t + 0.08, 0.15, 550, 740, 'triangle', 0.34 * vol, dest);
        break;
      case SFX_ID.WEAPON_PICKUP:
        this._toneSweep(t, 0.07, 520, 780, 'square', 0.28 * vol, dest);
        this._toneSweep(t + 0.06, 0.14, 780, 1040, 'sawtooth', 0.3 * vol, dest);
        break;
      case SFX_ID.DOOR_CLOSE:
      case SFX_ID.DOOR_MOVE:
      case SFX_ID.PLAT_MOVE:
        this._noiseBurst(t, 0.38, 280, 1.4, 'lowpass', 0.52 * vol, dest);
        this._toneSweep(t, 0.35, 92, 54, 'sawtooth', 0.36 * vol, dest);
        break;
      case SFX_ID.BUTTON:
        this._toneSweep(t, 0.08, 720, 420, 'square', 0.35 * vol, dest);
        break;
      case SFX_ID.TELEPORT:
        this._toneSweep(t, 0.32, 180, 980, 'sine', 0.45 * vol, dest);
        this._toneSweep(t + 0.05, 0.34, 620, 140, 'triangle', 0.38 * vol, dest);
        this._noiseBurst(t, 0.28, 1200, 2.2, 'bandpass', 0.35 * vol, dest);
        break;
      case SFX_ID.WATER_ENTER:
        this._noiseBurst(t, 0.28, 650, 1.5, 'bandpass', 0.55 * vol, dest);
        break;
      case SFX_ID.LAVA_BURN:
        this._noiseBurst(t, 0.22, 2200, 1.2, 'highpass', 0.42 * vol, dest);
        this._toneSweep(t, 0.18, 210, 95, 'sawtooth', 0.3 * vol, dest);
        break;
      case SFX_ID.SECRET:
        this._toneSweep(t, 0.14, 330, 495, 'triangle', 0.36 * vol, dest);
        this._toneSweep(t + 0.11, 0.22, 495, 660, 'sine', 0.42 * vol, dest);
        break;
      case SFX_ID.KEY_PICKUP:
        this._toneSweep(t, 0.09, 587, 880, 'triangle', 0.38 * vol, dest);
        this._toneSweep(t + 0.08, 0.16, 880, 1175, 'sine', 0.42 * vol, dest);
        break;
      case SFX_ID.DOOR_LOCKED:
        this._toneSweep(t, 0.11, 165, 110, 'sawtooth', 0.34 * vol, dest);
        this._toneSweep(t + 0.12, 0.14, 150, 95, 'square', 0.28 * vol, dest);
        break;
      case SFX_ID.POWERUP:
        this._toneSweep(t, 0.18, 220, 660, 'sawtooth', 0.4 * vol, dest);
        this._toneSweep(t + 0.12, 0.28, 440, 880, 'triangle', 0.44 * vol, dest);
        break;
      // Weapons & combat (34..40)
      case SFX_ID.SUPER_NAIL:
        this._noiseBurst(t, 0.08, 2900, 1.3, 'bandpass', 0.56 * vol, dest);
        this._toneSweep(t, 0.08, 620, 130, 'sawtooth', 0.44 * vol, dest);
        break;
      case SFX_ID.GRENADE_FIRE:
        this._toneSweep(t, 0.16, 210, 72, 'triangle', 0.62 * vol, dest);
        this._noiseBurst(t, 0.14, 520, 1.4, 'bandpass', 0.48 * vol, dest);
        break;
      case SFX_ID.GRENADE_BOUNCE:
        this._toneSweep(t, 0.07, 680, 340, 'triangle', 0.36 * vol, dest);
        this._noiseBurst(t, 0.04, 2200, 3.0, 'bandpass', 0.25 * vol, dest);
        break;
      case SFX_ID.LIGHTNING_START:
        this._noiseBurst(t, 0.18, 3200, 1.6, 'bandpass', 0.58 * vol, dest);
        this._toneSweep(t, 0.16, 140, 520, 'sawtooth', 0.42 * vol, dest);
        break;
      case SFX_ID.LIGHTNING_HIT:
        this._noiseBurst(t, 0.11, 2400, 1.2, 'highpass', 0.52 * vol, dest);
        this._toneSweep(t, 0.1, 460, 180, 'square', 0.34 * vol, dest);
        break;
      case SFX_ID.AXE_HIT_WALL:
        this._toneSweep(t, 0.11, 1450, 680, 'square', 0.34 * vol, dest);
        this._noiseBurst(t, 0.07, 2800, 2.2, 'bandpass', 0.42 * vol, dest);
        break;
      case SFX_ID.RICOCHET:
        this._toneSweep(t, 0.14, 2200, 760, 'sine', 0.32 * vol, dest);
        this._noiseBurst(t, 0.05, 3400, 2.5, 'bandpass', 0.24 * vol, dest);
        break;
      // Player / water / gib (41..47)
      case SFX_ID.LAND_HARD:
        this._toneSweep(t, 0.16, 120, 32, 'sawtooth', 0.68 * vol, dest);
        this._noiseBurst(t, 0.12, 340, 0.9, 'lowpass', 0.52 * vol, dest);
        break;
      case SFX_ID.WATER_OUT:
        this._noiseBurst(t, 0.22, 950, 1.8, 'bandpass', 0.46 * vol, dest);
        this._toneSweep(t, 0.16, 280, 520, 'sine', 0.2 * vol, dest);
        break;
      case SFX_ID.WATER_JUMP:
        this._noiseBurst(t, 0.2, 820, 1.5, 'bandpass', 0.48 * vol, dest);
        this._toneSweep(t, 0.13, 150, 270, 'triangle', 0.32 * vol, dest);
        break;
      case SFX_ID.LAVA_IN:
        this._noiseBurst(t, 0.32, 2600, 1.0, 'highpass', 0.54 * vol, dest);
        this._toneSweep(t, 0.25, 190, 70, 'sawtooth', 0.38 * vol, dest);
        break;
      case SFX_ID.DROWN:
        this._toneSweep(t, 0.26, 240, 110, 'triangle', 0.44 * vol, dest);
        this._noiseBurst(t, 0.22, 420, 2.5, 'bandpass', 0.36 * vol, dest);
        break;
      case SFX_ID.GASP:
        this._noiseBurst(t, 0.24, 1500, 1.8, 'bandpass', 0.45 * vol, dest);
        this._toneSweep(t, 0.18, 220, 380, 'sine', 0.24 * vol, dest);
        break;
      case SFX_ID.GIB:
        this._noiseBurst(t, 0.36, 620, 0.8, 'lowpass', 0.78 * vol, dest);
        this._toneSweep(t, 0.28, 160, 42, 'sawtooth', 0.52 * vol, dest);
        break;
      // Dog (48..50)
      case SFX_ID.DOG_ATK:
        this._toneSweep(t, 0.14, 340, 165, 'sawtooth', 0.52 * vol, dest);
        this._noiseBurst(t, 0.12, 950, 1.6, 'bandpass', 0.36 * vol, dest);
        break;
      case SFX_ID.DOG_PAIN:
        this._toneSweep(t, 0.18, 520, 260, 'triangle', 0.44 * vol, dest);
        break;
      case SFX_ID.DOG_DEATH:
        this._toneSweep(t, 0.34, 420, 110, 'sawtooth', 0.52 * vol, dest);
        break;
      // Ogre (51..53)
      case SFX_ID.OGRE_SAW:
        this._toneSweep(t, 0.32, 115, 165, 'sawtooth', 0.54 * vol, dest);
        this._noiseBurst(t, 0.3, 680, 2.2, 'bandpass', 0.42 * vol, dest);
        break;
      case SFX_ID.OGRE_PAIN:
        this._toneSweep(t, 0.22, 165, 85, 'sawtooth', 0.5 * vol, dest);
        break;
      case SFX_ID.OGRE_DEATH:
        this._toneSweep(t, 0.46, 150, 48, 'sawtooth', 0.58 * vol, dest);
        this._noiseBurst(t, 0.28, 360, 1.2, 'lowpass', 0.34 * vol, dest);
        break;
      // Knight (54..56)
      case SFX_ID.KNIGHT_ATK:
        this._noiseBurst(t, 0.15, 2200, 2.4, 'bandpass', 0.44 * vol, dest);
        this._toneSweep(t, 0.12, 920, 340, 'triangle', 0.34 * vol, dest);
        break;
      case SFX_ID.KNIGHT_PAIN:
        this._toneSweep(t, 0.18, 240, 130, 'sawtooth', 0.44 * vol, dest);
        break;
      case SFX_ID.KNIGHT_DEATH:
        this._toneSweep(t, 0.38, 220, 72, 'sawtooth', 0.5 * vol, dest);
        this._noiseBurst(t, 0.2, 1400, 2.0, 'bandpass', 0.32 * vol, dest);
        break;
      // Zombie (57..61)
      case SFX_ID.ZOMBIE_ATK:
        this._noiseBurst(t, 0.16, 720, 1.6, 'bandpass', 0.42 * vol, dest);
        this._toneSweep(t, 0.15, 190, 95, 'triangle', 0.32 * vol, dest);
        break;
      case SFX_ID.ZOMBIE_HIT:
        this._noiseBurst(t, 0.14, 520, 1.2, 'lowpass', 0.48 * vol, dest);
        this._toneSweep(t, 0.1, 140, 62, 'sine', 0.36 * vol, dest);
        break;
      case SFX_ID.ZOMBIE_PAIN:
        this._toneSweep(t, 0.24, 210, 125, 'sawtooth', 0.42 * vol, dest);
        break;
      case SFX_ID.ZOMBIE_FALL:
        this._toneSweep(t, 0.18, 115, 44, 'sine', 0.48 * vol, dest);
        this._noiseBurst(t, 0.14, 320, 1.0, 'lowpass', 0.38 * vol, dest);
        break;
      case SFX_ID.ZOMBIE_GIB:
        this._noiseBurst(t, 0.34, 580, 0.9, 'lowpass', 0.72 * vol, dest);
        this._toneSweep(t, 0.26, 175, 48, 'sawtooth', 0.5 * vol, dest);
        break;
      // Demon / Fiend (62..65)
      case SFX_ID.DEMON_JUMP:
        this._toneSweep(t, 0.26, 130, 310, 'sawtooth', 0.55 * vol, dest);
        this._noiseBurst(t, 0.2, 740, 1.5, 'bandpass', 0.36 * vol, dest);
        break;
      case SFX_ID.DEMON_ATK:
        this._noiseBurst(t, 0.18, 1250, 1.4, 'bandpass', 0.56 * vol, dest);
        this._toneSweep(t, 0.16, 260, 88, 'sawtooth', 0.48 * vol, dest);
        break;
      case SFX_ID.DEMON_PAIN:
        this._toneSweep(t, 0.22, 210, 92, 'sawtooth', 0.5 * vol, dest);
        break;
      case SFX_ID.DEMON_DEATH:
        this._toneSweep(t, 0.52, 185, 42, 'sawtooth', 0.62 * vol, dest);
        this._noiseBurst(t, 0.34, 420, 1.1, 'lowpass', 0.4 * vol, dest);
        break;
      // Wizard / Scrag (66..69)
      case SFX_ID.WIZ_SIGHT:
        this._toneSweep(t, 0.28, 420, 680, 'triangle', 0.42 * vol, dest);
        this._noiseBurst(t, 0.22, 1800, 2.5, 'bandpass', 0.3 * vol, dest);
        break;
      case SFX_ID.WIZ_ATK:
        this._toneSweep(t, 0.16, 660, 280, 'sine', 0.4 * vol, dest);
        this._noiseBurst(t, 0.14, 2100, 2.0, 'bandpass', 0.36 * vol, dest);
        break;
      case SFX_ID.WIZ_PAIN:
        this._toneSweep(t, 0.2, 540, 220, 'sawtooth', 0.42 * vol, dest);
        break;
      case SFX_ID.WIZ_DEATH:
        this._toneSweep(t, 0.44, 480, 95, 'sawtooth', 0.5 * vol, dest);
        this._noiseBurst(t, 0.26, 980, 1.8, 'bandpass', 0.32 * vol, dest);
        break;
      // Shambler (70..76)
      case SFX_ID.SHAM_SIGHT:
        this._toneSweep(t, 0.45, 95, 220, 'sawtooth', 0.64 * vol, dest);
        this._noiseBurst(t, 0.35, 480, 1.2, 'lowpass', 0.44 * vol, dest);
        break;
      case SFX_ID.SHAM_MELEE:
        this._noiseBurst(t, 0.22, 620, 1.3, 'bandpass', 0.52 * vol, dest);
        this._toneSweep(t, 0.2, 175, 65, 'sawtooth', 0.46 * vol, dest);
        break;
      case SFX_ID.SHAM_SMACK:
        this._noiseBurst(t, 0.2, 480, 0.8, 'lowpass', 0.72 * vol, dest);
        this._toneSweep(t, 0.16, 130, 38, 'sawtooth', 0.62 * vol, dest);
        break;
      case SFX_ID.SHAM_CHARGE:
        this._toneSweep(t, 0.36, 140, 640, 'sawtooth', 0.52 * vol, dest);
        this._noiseBurst(t, 0.34, 2400, 2.0, 'bandpass', 0.44 * vol, dest);
        break;
      case SFX_ID.SHAM_BOOM:
        this._noiseBurst(t, 0.48, 920, 0.6, 'lowpass', 0.88 * vol, dest);
        this._toneSweep(t, 0.36, 180, 32, 'sawtooth', 0.72 * vol, dest);
        break;
      case SFX_ID.SHAM_PAIN:
        this._toneSweep(t, 0.26, 155, 72, 'sawtooth', 0.56 * vol, dest);
        break;
      case SFX_ID.SHAM_DEATH:
        this._toneSweep(t, 0.65, 140, 34, 'sawtooth', 0.7 * vol, dest);
        this._noiseBurst(t, 0.45, 360, 0.9, 'lowpass', 0.48 * vol, dest);
        break;
      // Boss / Chthon (77..80)
      case SFX_ID.BOSS_SIGHT:
        this._toneSweep(t, 0.7, 72, 165, 'sawtooth', 0.74 * vol, dest);
        this._noiseBurst(t, 0.55, 320, 0.9, 'lowpass', 0.52 * vol, dest);
        break;
      case SFX_ID.BOSS_THROW:
        this._noiseBurst(t, 0.36, 560, 1.1, 'bandpass', 0.64 * vol, dest);
        this._toneSweep(t, 0.32, 160, 54, 'sawtooth', 0.56 * vol, dest);
        break;
      case SFX_ID.BOSS_PAIN:
        this._toneSweep(t, 0.45, 190, 58, 'sawtooth', 0.68 * vol, dest);
        this._noiseBurst(t, 0.3, 1800, 1.5, 'bandpass', 0.44 * vol, dest);
        break;
      case SFX_ID.BOSS_DEATH:
        this._toneSweep(t, 0.85, 120, 28, 'sawtooth', 0.78 * vol, dest);
        this._noiseBurst(t, 0.7, 340, 0.7, 'lowpass', 0.62 * vol, dest);
        break;
      // Boss emerge / e1m7 lightning / powerup / trains / ambience SFX (81..87)
      case SFX_ID.BOSS_OUT:
        this._toneSweep(t, 0.75, 58, 130, 'sawtooth', 0.74 * vol, dest);
        this._noiseBurst(t, 0.65, 290, 0.8, 'lowpass', 0.6 * vol, dest);
        break;
      case SFX_ID.EVENT_LIGHTNING:
        this._noiseBurst(t, 0.55, 2600, 1.3, 'bandpass', 0.85 * vol, dest);
        this._toneSweep(t, 0.5, 160, 620, 'sawtooth', 0.62 * vol, dest);
        break;
      case SFX_ID.PROTECT_HIT:
        this._toneSweep(t, 0.18, 880, 1320, 'triangle', 0.42 * vol, dest);
        this._toneSweep(t + 0.05, 0.2, 660, 440, 'sine', 0.36 * vol, dest);
        break;
      case SFX_ID.TRAIN_MOVE:
        this._noiseBurst(t, 0.42, 240, 1.5, 'lowpass', 0.48 * vol, dest);
        this._toneSweep(t, 0.4, 78, 64, 'sawtooth', 0.34 * vol, dest);
        break;
      case SFX_ID.TRAIN_STOP:
        this._noiseBurst(t, 0.24, 320, 1.1, 'lowpass', 0.54 * vol, dest);
        this._toneSweep(t, 0.22, 95, 42, 'triangle', 0.42 * vol, dest);
        break;
      case SFX_ID.WINDFLY:
        this._noiseBurst(t, 0.4, 1100, 2.2, 'bandpass', 0.46 * vol, dest);
        this._toneSweep(t, 0.38, 420, 180, 'sine', 0.24 * vol, dest);
        break;
      case SFX_ID.TALK:
        this._toneSweep(t, 0.07, 620, 880, 'triangle', 0.32 * vol, dest);
        break;
      default:
        // Monster vocalizations (sight / attack / pain / death)
        this._toneSweep(t, 0.26, 175 + (id % 5) * 28, 68, 'sawtooth', 0.46 * vol, dest);
        this._noiseBurst(t, 0.18, 520, 2.0, 'bandpass', 0.25 * vol, dest);
        break;
    }
  }
}
