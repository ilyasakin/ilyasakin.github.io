/**
 * BloodQuake Zero-Import WebAssembly Host Bridge (`web/bloodquake.js`)
 * Pure ES module, zero dependencies — works in Browser and Node.js.
 */

export {
  QuakeAudio,
  SFX_ID,
  SFX_PATHS,
  parsePakAudioLumps,
  decodeWavPcm,
} from './quake-audio.js';

export const FB_W = 320;
export const FB_H = 200;
export const FB_BYTES = FB_W * FB_H * 4;

/** Input button bitmask matching core/src/game.blood and cli/src/main.blood. */
export const BTN = Object.freeze({
  JUMP: 1,
  FIRE: 2,
  USE: 4,
  RUN: 8,
  FWD: 16,
  BACK: 32,
  LEFT: 64,
  RIGHT: 128,
  TURN_LEFT: 256,
  TURN_RIGHT: 512,
  LOOK_UP: 1024,
  LOOK_DOWN: 2048,
});

const STATUS_CAP = 16384;
const MAPLIST_CAP = 8192;
const MAX_DYNAMIC_BUF = 2 * 1024 * 1024;

function normalizeBytes(input) {
  if (!input) return null;
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('Expected Uint8Array, ArrayBuffer, or null for PAK data');
}

export class BloodQuakeWasm {
  constructor(instance) {
    this.e = instance.exports;
    if (typeof this.e.__wasm_call_ctors === 'function') {
      this.e.__wasm_call_ctors();
    }
    this.enc = new TextEncoder();
    this.dec = new TextDecoder();

    this.rgbaPtr = this.e.blood_alloc(FB_BYTES, 16) >>> 0;
    this.statusPtr = this.e.blood_alloc(STATUS_CAP, 16) >>> 0;
    this.mapListPtr = this.e.blood_alloc(MAPLIST_CAP, 16) >>> 0;
    if (this.rgbaPtr === 0 || this.statusPtr === 0 || this.mapListPtr === 0) {
      this.dispose();
      throw new Error('Wasm allocation failed for framebuffer/status/maplist scratch buffers');
    }

    this.handle = 0n;
    this._memBuf = null;
    this._rgbaView = null;
    this._statusView = null;
    this._mapListView = null;
  }

  static async load(url = './bloodquake.wasm') {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url} (HTTP ${res.status})`);
    }
    const bytes = await res.arrayBuffer();
    const mod = await WebAssembly.compile(bytes);
    const imports = WebAssembly.Module.imports(mod);
    if (imports.length !== 0) {
      throw new Error(`Expected 0 Wasm host imports, found ${imports.length}`);
    }
    const instance = await WebAssembly.instantiate(mod, {});
    return new BloodQuakeWasm(instance);
  }

  _syncViews() {
    const mem = this.e.memory.buffer;
    if (
      this._memBuf !== mem ||
      !this._rgbaView ||
      this._rgbaView.buffer !== mem ||
      !this._statusView ||
      this._statusView.buffer !== mem ||
      !this._mapListView ||
      this._mapListView.buffer !== mem
    ) {
      this._memBuf = mem;
      this._rgbaView = new Uint8ClampedArray(mem, this.rgbaPtr, FB_BYTES);
      this._statusView = new Uint8Array(mem, this.statusPtr, STATUS_CAP);
      this._mapListView = new Uint8Array(mem, this.mapListPtr, MAPLIST_CAP);
    }
  }

  _readDynamicString(fn, scratchPtr, scratchCap, scratchViewName) {
    const n = fn(this.handle, scratchPtr, scratchCap) | 0;
    if (n >= 0) {
      this._syncViews();
      return this.dec.decode(this[scratchViewName].subarray(0, n));
    }
    const needed = -n;
    if (needed <= scratchCap || needed > MAX_DYNAMIC_BUF) {
      throw new Error(`Wasm string export failed (${n})`);
    }
    let tmpPtr = 0;
    try {
      tmpPtr = this.e.blood_alloc(needed, 8) >>> 0;
      if (tmpPtr === 0) throw new Error(`Wasm allocation failed (${needed} bytes)`);
      const m = fn(this.handle, tmpPtr, needed) | 0;
      if (m < 0) throw new Error(`Wasm string export retry failed (${m})`);
      return this.dec.decode(new Uint8Array(this.e.memory.buffer, tmpPtr, m));
    } finally {
      if (tmpPtr !== 0) {
        this.e.blood_free(tmpPtr, needed);
      }
    }
  }

  isActive() {
    return this.handle !== 0n;
  }

  /**
   * Initializes (or replaces) the persistent Wasm Engine from `pakBytes`
   * (or built-in deterministic demo map when null/empty). Atomic on error.
   */
  init(pakBytes = null) {
    const bytes = normalizeBytes(pakBytes);
    const prevHandle = this.handle;
    let pakPtr = 0;
    let pakLen = 0;
    try {
      if (bytes && bytes.length > 0) {
        pakLen = bytes.length;
        pakPtr = this.e.blood_alloc(pakLen, 16) >>> 0;
        if (pakPtr === 0) throw new Error('Wasm allocation failed for PAK buffer');
        new Uint8Array(this.e.memory.buffer, pakPtr, pakLen).set(bytes);
      }
      const h = this.e.bq_init(pakPtr, pakLen);
      if (h === 0n) {
        throw new Error('bq_init failed (invalid or unsupported .pak)');
      }
      this.handle = h;
      if (prevHandle !== 0n) {
        this.e.bq_destroy(prevHandle);
      }
    } finally {
      if (pakPtr !== 0) {
        this.e.blood_free(pakPtr, pakLen);
      }
    }
    const pixels = this.render();
    const status = this.status();
    const maps = this.getMapList();
    return { pixels, status, maps };
  }

  /**
   * Loads a new `.pak` (or reloads demo when null/empty) into the existing Engine handle.
   */
  loadPak(pakBytes = null) {
    if (this.handle === 0n) {
      return this.init(pakBytes);
    }
    const bytes = normalizeBytes(pakBytes);
    let pakPtr = 0;
    let pakLen = 0;
    try {
      if (bytes && bytes.length > 0) {
        pakLen = bytes.length;
        pakPtr = this.e.blood_alloc(pakLen, 16) >>> 0;
        if (pakPtr === 0) throw new Error('Wasm allocation failed for PAK buffer');
        new Uint8Array(this.e.memory.buffer, pakPtr, pakLen).set(bytes);
      }
      const rc = this.e.bq_load_pak(this.handle, pakPtr, pakLen) | 0;
      if (rc < 0) {
        throw new Error(`bq_load_pak failed (${rc})`);
      }
    } finally {
      if (pakPtr !== 0) {
        this.e.blood_free(pakPtr, pakLen);
      }
    }
    const pixels = this.render();
    const status = this.status();
    const maps = this.getMapList();
    return { pixels, status, maps };
  }

  /**
   * Switches to a named map (e.g. `demo`, `start`, `e1m1`).
   */
  loadMap(mapName) {
    if (this.handle === 0n) throw new Error('No active bloodquake engine handle');
    const nameBytes = this.enc.encode(String(mapName));
    let ptr = 0;
    try {
      if (nameBytes.length > 0) {
        ptr = this.e.blood_alloc(nameBytes.length, 4) >>> 0;
        if (ptr === 0) throw new Error('Wasm allocation failed for map name');
        new Uint8Array(this.e.memory.buffer, ptr, nameBytes.length).set(nameBytes);
      }
      const rc = this.e.bq_load_map(this.handle, ptr, nameBytes.length) | 0;
      if (rc < 0) {
        throw new Error(`bq_load_map('${mapName}') failed (${rc})`);
      }
    } finally {
      if (ptr !== 0) {
        this.e.blood_free(ptr, nameBytes.length);
      }
    }
    const pixels = this.render();
    const status = this.status();
    return { pixels, status };
  }

  getMapList() {
    if (this.handle === 0n) return [];
    try {
      const raw = this._readDynamicString(
        (h, ptr, cap) => this.e.bq_map_list(h, ptr, cap),
        this.mapListPtr,
        MAPLIST_CAP,
        '_mapListView',
      );
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  setInput(buttons = 0, moveFwd = 0, moveSide = 0, yawDeltaMrad = 0, pitchDeltaMrad = 0, weaponSlot = 0) {
    if (this.handle === 0n) return;
    this.e.bq_set_input(
      this.handle,
      buttons >>> 0,
      moveFwd | 0,
      moveSide | 0,
      yawDeltaMrad | 0,
      pitchDeltaMrad | 0,
      weaponSlot >>> 0,
    );
  }

  /**
   * Advances simulation by `dtMs` milliseconds (fixed deterministic step) without rendering.
   * Returns drained SFX events `[{ id, vol, pan }, ...]`.
   */
  step(dtMs = 16) {
    if (this.handle === 0n) throw new Error('No active bloodquake engine handle');
    const rc = this.e.bq_step(this.handle, dtMs >>> 0) | 0;
    if (rc < 0) {
      throw new Error(`bq_step failed (${rc})`);
    }
    return rc === 0 ? [] : this.drainSfx();
  }

  drainSfx() {
    if (this.handle === 0n) return [];
    const count = this.e.bq_sfx_count(this.handle) >>> 0;
    if (count === 0) return [];
    const out = [];
    for (let i = 0; i < count; i++) {
      const packed = this.e.bq_sfx_pop(this.handle) >>> 0;
      if (packed === 0) break;
      const id = packed & 0xffff;
      const vol = (packed >>> 16) & 0xff;
      let pan = (packed >>> 24) & 0xff;
      if (pan >= 128) pan -= 256;
      out.push({ id, vol, pan });
    }
    return out;
  }

  /** Renders current 3D frame + HUD into scratch RGBA buffer and returns a live Uint8ClampedArray view. */
  render() {
    if (this.handle === 0n) throw new Error('No active bloodquake engine handle');
    const rc = this.e.bq_render(this.handle, this.rgbaPtr, FB_BYTES) | 0;
    if (rc < 0) {
      throw new Error(`bq_render failed (${rc})`);
    }
    this._syncViews();
    return this._rgbaView;
  }

  /** Copies the most recently rendered framebuffer without re-rendering. */
  copyFb() {
    if (this.handle === 0n) throw new Error('No active bloodquake engine handle');
    const rc = this.e.bq_copy_fb(this.handle, this.rgbaPtr, FB_BYTES) | 0;
    if (rc < 0) {
      throw new Error(`bq_copy_fb failed (${rc})`);
    }
    this._syncViews();
    return this._rgbaView;
  }

  status() {
    if (this.handle === 0n) throw new Error('No active bloodquake engine handle');
    const raw = this._readDynamicString(
      (h, ptr, cap) => this.e.bq_status_json(h, ptr, cap),
      this.statusPtr,
      STATUS_CAP,
      '_statusView',
    );
    const parsed = JSON.parse(raw);
    const hashMatch = raw.match(/"frame_hash":(\d+)/);
    parsed.frame_hash_exact = hashMatch ? BigInt(hashMatch[1]) : 0n;
    return parsed;
  }

  destroy() {
    if (this.handle !== 0n) {
      this.e.bq_destroy(this.handle);
      this.handle = 0n;
    }
  }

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
    if (this.mapListPtr !== 0) {
      this.e.blood_free(this.mapListPtr, MAPLIST_CAP);
      this.mapListPtr = 0;
    }
    this._memBuf = null;
    this._rgbaView = null;
    this._statusView = null;
    this._mapListView = null;
  }
}
