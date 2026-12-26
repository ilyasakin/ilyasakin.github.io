export {
  DoomAudio,
  SFX_BITS,
  SFX_ID,
  SFX_ID_TABLE,
  EPISODE4_SPMUS,
  parseWadAudioLumps,
  parseMus,
  parseMidi,
  parseMusicLump,
  decodeDmxSound,
  mapNameToMusicLump,
} from './doom-audio.js';

export const FB_W = 320;
export const FB_H = 200;
export const FB_BYTES = FB_W * FB_H * 4;

export const INPUT = Object.freeze({
  FORWARD: 1,
  BACK: 2,
  TURN_LEFT: 4,
  TURN_RIGHT: 8,
  STRAFE_LEFT: 16,
  STRAFE_RIGHT: 32,
  USE: 64,
  FIRE: 128,
  RUN: 256,
  WEAPON_1: 512,
  WEAPON_2: 1024,
  WEAPON_3: 2048,
  WEAPON_4: 4096,
  WEAPON_5: 8192,
  WEAPON_6: 16384,
  WEAPON_7: 32768,
});

export const CMD = Object.freeze({
  TOGGLE_AUTOMAP: 1,
  ZOOM_AUTOMAP: 2,
  WARP_MAP: 3,
});

export const SFX_HAS_SPATIAL_BIT = 0x40000000;

export const SFX = Object.freeze({
  PISTOL: 1,
  SHOTGUN: 2,
  PUNCH: 4,
  DOOR_OPEN: 8,
  DOOR_CLOSE: 16,
  LIFT: 32,
  SWITCH: 64,
  PICKUP: 128,
  MONSTER_SIGHT: 256,
  MONSTER_PAIN: 512,
  MONSTER_DEATH: 1024,
  FIREBALL: 2048,
  PLAYER_PAIN: 4096,
  BARREL_EXPLODE: 8192,
});

export const KEY = Object.freeze({
  BLUE: 1,
  YELLOW: 2,
  RED: 4,
  BLUE_SKULL: 8,
  YELLOW_SKULL: 16,
  RED_SKULL: 32,
});

const STATUS_CAP = 32768;

export class BloodDoomWasm {
  constructor(instance) {
    this.e = instance.exports;
    if (typeof this.e.__wasm_call_ctors === 'function') {
      this.e.__wasm_call_ctors();
    }
    this.dec = new TextDecoder();
    this.enc = new TextEncoder();
    this.rgbaPtr = this.e.blood_alloc(FB_BYTES, 16) >>> 0;
    this.statusPtr = this.e.blood_alloc(STATUS_CAP, 16) >>> 0;
    if (this.rgbaPtr === 0 || this.statusPtr === 0) {
      if (this.rgbaPtr !== 0) this.e.blood_free(this.rgbaPtr, FB_BYTES);
      if (this.statusPtr !== 0) this.e.blood_free(this.statusPtr, STATUS_CAP);
      this.rgbaPtr = 0;
      this.statusPtr = 0;
      throw new Error('Wasm allocation failed for framebuffer/status buffers');
    }
    this.handle = 0n;
    this._memBuf = null;
    this._rgbaView = null;
    this._statusView = null;
  }

  static async load(url = './blooddoom.wasm') {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url} (HTTP ${res.status})`);
    }
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new BloodDoomWasm(instance);
  }

  _syncViews() {
    const mem = this.e.memory.buffer;
    if (
      this._memBuf !== mem ||
      !this._rgbaView ||
      this._rgbaView.buffer !== mem ||
      !this._statusView ||
      this._statusView.buffer !== mem
    ) {
      this._memBuf = mem;
      this._rgbaView = new Uint8ClampedArray(mem, this.rgbaPtr, FB_BYTES);
      this._statusView = new Uint8Array(mem, this.statusPtr, STATUS_CAP);
    }
  }

  isActive() {
    return this.handle !== 0n;
  }

  _readFrame(statusLen, extractExactHash = true) {
    if (statusLen < 0) {
      throw new Error(`blooddoom wasm error (${statusLen})`);
    }
    this._syncViews();
    const statusJson = this.dec.decode(this._statusView.subarray(0, statusLen));
    const status = JSON.parse(statusJson);
    if (extractExactHash) {
      const hashMatch = statusJson.match(/"frame_hash":(\d+)/);
      status.frame_hash_exact = hashMatch ? BigInt(hashMatch[1]) : 0n;
    }
    return { status, statusJson, pixels: this._rgbaView };
  }

  /** True when zero-hash sub-tic fast exports are present in the loaded Wasm. */
  hasFastLoop() {
    return (
      typeof this.e.blooddoom_tick_only === 'function' &&
      typeof this.e.blooddoom_render_interp === 'function'
    );
  }

  /**
   * Parses `wadBytes` (or built-in demo IWAD when null/empty) ONCE and retains
   * a persistent Engine handle on the Wasm heap. Returns initial tick-0 frame.
   * Atomic on failure: if creating the new engine fails, any previous active
   * engine handle remains intact instead of crashing the render loop.
   */
  create(wadBytes = null) {
    const prevHandle = this.handle;
    let wadPtr = 0;
    let wadLen = 0;
    try {
      if (wadBytes && wadBytes.length > 0) {
        wadLen = wadBytes.length;
        wadPtr = this.e.blood_alloc(wadLen, 16) >>> 0;
        if (wadPtr === 0) throw new Error('Wasm allocation failed for WAD bytes');
        new Uint8Array(this.e.memory.buffer, wadPtr, wadLen).set(wadBytes);
      }
      const h = this.e.blooddoom_create(wadPtr, wadLen);
      if (h === 0n) {
        throw new Error('blooddoom_create failed (invalid or unsupported WAD)');
      }
      this.handle = h;
      if (prevHandle !== 0n) {
        this.e.blooddoom_destroy(prevHandle);
      }
    } finally {
      if (wadPtr !== 0) {
        this.e.blood_free(wadPtr, wadLen);
      }
    }
    return this.snapshot();
  }

  /** Returns the current framebuffer + status (with exact parity hash) without advancing a tick. */
  snapshot() {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    const n = Number(
      this.e.blooddoom_snapshot(
        this.handle,
        this.rgbaPtr, FB_BYTES,
        this.statusPtr, STATUS_CAP,
      ),
    );
    return this._readFrame(n, true);
  }

  /** Advances the persistent Engine by 1 deterministic tick and returns RGBA + status. */
  step(inputMask = 0, turnMrad = 0) {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    const n = Number(
      this.e.blooddoom_step(
        this.handle,
        inputMask >>> 0,
        turnMrad | 0,
        this.rgbaPtr, FB_BYTES,
        this.statusPtr, STATUS_CAP,
      ),
    );
    return this._readFrame(n, true);
  }

  /**
   * Advances physics/AI by 1 deterministic 35 Hz tic WITHOUT rendering, JSON encoding,
   * or framebuffer hashing. Returns the `sound_events` bitmask for this tic.
   */
  tickOnly(inputMask = 0, turnMrad = 0) {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    const res = Number(
      this.e.blooddoom_tick_only(
        this.handle,
        inputMask >>> 0,
        turnMrad | 0,
      ),
    );
    if (res < 0) {
      throw new Error(`blooddoom_tick_only failed (${res})`);
    }
    return res >>> 0;
  }

  /**
   * Renders an interpolated sub-tic frame (alpha in [0,1] + pending mouse yaw)
   * without mutating simulation state and without computing the 256KB parity hash.
   * Pass `readStatus = false` on sub-tic frames where no physics tic ran to skip JSON parsing.
   */
  renderInterp(alpha = 1.0, extraYawMrad = 0, readStatus = true) {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    const safeAlpha = Number.isFinite(alpha) ? alpha : 1.0;
    const n = Number(
      this.e.blooddoom_render_interp(
        this.handle,
        safeAlpha,
        extraYawMrad | 0,
        this.rgbaPtr, FB_BYTES,
        readStatus ? this.statusPtr : 0,
        readStatus ? STATUS_CAP : 0,
      ),
    );
    if (!readStatus) {
      if (n < 0) throw new Error(`blooddoom wasm error (${n})`);
      this._syncViews();
      return { status: null, statusJson: '', pixels: this._rgbaView };
    }
    return this._readFrame(n, false);
  }

  /**
   * Drains queued 3D spatial sound events (`[{id, vol, pan, origin}]`) since last drain.
   * Returns `[]` with zero JSON parsing when empty, or `null` if export is unavailable.
   */
  drainSfx() {
    if (this.handle === 0n || typeof this.e.blooddoom_drain_sfx !== 'function') {
      return null;
    }
    const n = Number(this.e.blooddoom_drain_sfx(this.handle, this.statusPtr, STATUS_CAP));
    if (n === 0) return [];
    if (n < 0) return null;
    this._syncViews();
    const json = this.dec.decode(this._statusView.subarray(0, n));
    try {
      return JSON.parse(json);
    } catch (_) {
      return [];
    }
  }

  /** Serializes full deterministic game state as JSON string. */
  save() {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    if (typeof this.e.blooddoom_save !== 'function') {
      throw new Error('Wasm module does not export blooddoom_save');
    }
    let cap = 262144;
    for (let attempt = 0; attempt < 2; attempt++) {
      const ptr = this.e.blood_alloc(cap, 16) >>> 0;
      if (ptr === 0) throw new Error('Wasm allocation failed for save buffer');
      try {
        const n = Number(this.e.blooddoom_save(this.handle, ptr, cap));
        if (n >= 0) {
          return this.dec.decode(new Uint8Array(this.e.memory.buffer, ptr, n));
        }
        const needed = -n;
        if (attempt === 0 && needed > cap && needed <= 16 * 1024 * 1024) {
          cap = needed;
          continue;
        }
        throw new Error(`blooddoom_save failed (${n})`);
      } finally {
        this.e.blood_free(ptr, cap);
      }
    }
    throw new Error('blooddoom_save failed');
  }

  /** Restores full deterministic game state from JSON and returns fresh snapshot. */
  load(saveJson) {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    if (typeof this.e.blooddoom_load !== 'function') {
      throw new Error('Wasm module does not export blooddoom_load');
    }
    const bytes = this.enc.encode(saveJson);
    const ptr = this.e.blood_alloc(bytes.length, 16) >>> 0;
    if (ptr === 0) throw new Error('Wasm allocation failed for load buffer');
    try {
      new Uint8Array(this.e.memory.buffer, ptr, bytes.length).set(bytes);
      const rc = Number(this.e.blooddoom_load(this.handle, ptr, bytes.length));
      if (rc < 0) {
        throw new Error(`blooddoom_load failed (${rc})`);
      }
    } finally {
      this.e.blood_free(ptr, bytes.length);
    }
    return this.snapshot();
  }

  /** Applies a classic DOOM cheat code (IDDQD, IDKFA, IDCLEV##, etc.). */
  cheat(code) {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    if (typeof this.e.blooddoom_cheat !== 'function') {
      return { ok: false, message: '' };
    }
    const bytes = this.enc.encode(String(code || ''));
    const ptr = bytes.length > 0 ? (this.e.blood_alloc(bytes.length, 16) >>> 0) : 0;
    if (bytes.length > 0 && ptr === 0) {
      throw new Error('Wasm allocation failed for cheat code');
    }
    try {
      if (bytes.length > 0) {
        new Uint8Array(this.e.memory.buffer, ptr, bytes.length).set(bytes);
      }
      const n = Number(
        this.e.blooddoom_cheat(this.handle, ptr, bytes.length, this.statusPtr, STATUS_CAP),
      );
      if (n < 0) return { ok: false, message: '' };
      if (n === 0) return { ok: true, message: '' };
      this._syncViews();
      const message = this.dec.decode(this._statusView.subarray(0, n));
      return { ok: true, message };
    } finally {
      if (ptr !== 0) this.e.blood_free(ptr, bytes.length);
    }
  }

  /** Executes an engine command (1=toggle automap, 2=zoom automap, 3=warp map). */
  command(cmd, arg = 0) {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    if (typeof this.e.blooddoom_command !== 'function') return -1;
    return Number(this.e.blooddoom_command(this.handle, cmd >>> 0, arg | 0));
  }

  toggleAutomap() {
    return this.command(CMD.TOGGLE_AUTOMAP, 0);
  }

  zoomAutomap(delta = 0) {
    return this.command(CMD.ZOOM_AUTOMAP, delta | 0);
  }

  warpMap(epMap) {
    return this.command(CMD.WARP_MAP, epMap | 0);
  }

  /** Overlays a PWAD onto the currently loaded IWAD and reloads the active map. */
  addPwad(pwadBytes) {
    if (this.handle === 0n) throw new Error('No active blooddoom engine handle');
    if (typeof this.e.blooddoom_add_pwad !== 'function') {
      throw new Error('Wasm module does not export blooddoom_add_pwad');
    }
    if (!pwadBytes || pwadBytes.length === 0) {
      throw new Error('Empty PWAD buffer');
    }
    const ptr = this.e.blood_alloc(pwadBytes.length, 16) >>> 0;
    if (ptr === 0) throw new Error('Wasm allocation failed for PWAD bytes');
    try {
      new Uint8Array(this.e.memory.buffer, ptr, pwadBytes.length).set(pwadBytes);
      const rc = Number(this.e.blooddoom_add_pwad(this.handle, ptr, pwadBytes.length));
      if (rc < 0) {
        throw new Error(`blooddoom_add_pwad failed (${rc})`);
      }
    } finally {
      this.e.blood_free(ptr, pwadBytes.length);
    }
    return this.snapshot();
  }

  /** Releases the persistent Engine handle on the Wasm heap. */
  destroy() {
    if (this.handle !== 0n) {
      this.e.blooddoom_destroy(this.handle);
      this.handle = 0n;
    }
  }

  /** Releases the Engine handle and shared framebuffer/status scratch buffers. */
  dispose() {
    this.destroy();
    if (this.rgbaPtr !== 0) {
      this.e.blood_free(this.rgbaPtr, FB_BYTES);
      this.rgbaPtr = 0;
    }
    if (this.statusPtr !== 0) {
      this.e.blood_free(this.statusPtr, STATUS_CAP);
      this.statusPtr = 0;
    }
    this._memBuf = null;
    this._rgbaView = null;
    this._statusView = null;
  }

  /** Deterministic batch sequence runner (useful for parity checks & replays). */
  runSequence(inputs = [], wadBytes = null) {
    let wadPtr = 0;
    let wadLen = 0;
    let inPtr = 0;
    let inBytes = 0;
    try {
      if (wadBytes && wadBytes.length > 0) {
        wadLen = wadBytes.length;
        wadPtr = this.e.blood_alloc(wadLen, 16) >>> 0;
        if (wadPtr === 0) throw new Error('Wasm allocation failed for WAD bytes');
        new Uint8Array(this.e.memory.buffer, wadPtr, wadLen).set(wadBytes);
      }
      const inU32 = Uint32Array.from(inputs);
      inBytes = inU32.byteLength;
      if (inBytes > 0) {
        inPtr = this.e.blood_alloc(inBytes, 16) >>> 0;
        if (inPtr === 0) throw new Error('Wasm allocation failed for input sequence');
        new Uint32Array(this.e.memory.buffer, inPtr, inU32.length).set(inU32);
      }
      const n = Number(
        this.e.blooddoom_run_seq_ex(
          wadPtr, wadLen,
          inPtr, inU32.length,
          this.rgbaPtr, FB_BYTES,
          this.statusPtr, STATUS_CAP,
        ),
      );
      return this._readFrame(n, true);
    } finally {
      if (inPtr !== 0) this.e.blood_free(inPtr, inBytes);
      if (wadPtr !== 0) this.e.blood_free(wadPtr, wadLen);
    }
  }
}
