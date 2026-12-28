/**
 * BloodQuake Zero-Import WebAssembly Host Bridge (`web/bloodquake.js`)
 * Pure ES module, zero dependencies — works in Browser and Node.js.
 */

export {
  QuakeAudio,
  SFX_ID,
  SFX_PATHS,
  AMBIENT_PATHS,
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
  SCOREBOARD: 4096,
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

  /** Renders current frame and copies RGBA bytes into `dst` (length >= FB_BYTES) with zero allocation. */
  renderInto(dst) {
    const view = this.render();
    dst.set(view);
    return dst;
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

  /**
   * Lightweight HUD snapshot (omits 256 KB framebuffer FNV-1a hash scan, includes leaf/static
   * ambient sound levels and scoreboard/secret stats). Falls back to `status()` on older Wasm.
   */
  hud() {
    if (this.handle === 0n) throw new Error('No active bloodquake engine handle');
    if (typeof this.e.bq_hud_json !== 'function') {
      return this.status();
    }
    const raw = this._readDynamicString(
      (h, ptr, cap) => this.e.bq_hud_json(h, ptr, cap),
      this.statusPtr,
      STATUS_CAP,
      '_statusView',
    );
    return JSON.parse(raw);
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

/**
 * Zero-dependency Web Worker host client with 1-in-flight backpressure and 2-buffer
 * ping-pong ArrayBuffer transfer (zero per-frame GC allocation, zero main-thread Wasm stalls).
 */
export class BloodQuakeWorkerClient {
  constructor(worker, options = {}) {
    this.worker = worker;
    this._onFrame = options.onFrame || null;
    this._onFrameComplete = options.onFrameComplete || null;
    this._onError = options.onError || null;

    this._fbPool = [new ArrayBuffer(FB_BYTES), new ArrayBuffer(FB_BYTES)];
    this._active = false;
    this._disposed = false;
    this._frameInFlight = false;
    this._frameSeq = 0;
    this._controlEpoch = 0;
    this._controlOps = 0;
    this._nextOpId = 1;
    this._pendingOps = new Map();

    this._handleMessage = (event) => this._onMessage(event.data);
    this._handleError = (event) => this._onWorkerError(event);
    this.worker.addEventListener('message', this._handleMessage);
    this.worker.addEventListener('error', this._handleError);
  }

  static async load(options = {}) {
    if (typeof Worker !== 'function') {
      throw new Error('Web Workers are not supported in this environment');
    }
    const workerUrl = options.workerUrl || './bloodquake-worker.js';
    const wasmUrl = options.wasmUrl || './bloodquake.wasm';
    const worker = new Worker(workerUrl, { type: 'module' });
    const client = new BloodQuakeWorkerClient(worker, options);
    try {
      const bootRes = await client._boot(wasmUrl);
      return { client, bootRes };
    } catch (err) {
      client.dispose();
      throw err;
    }
  }

  _takeBuffer() {
    if (this._fbPool.length > 0) {
      return this._fbPool.pop();
    }
    return new ArrayBuffer(FB_BYTES);
  }

  releaseBuffer(buf) {
    if (buf instanceof ArrayBuffer && buf.byteLength === FB_BYTES && this._fbPool.length < 2) {
      this._fbPool.unshift(buf);
    }
  }

  isActive() {
    return this._active && !this._disposed;
  }

  isInFlight() {
    return this._frameInFlight;
  }

  isBusy() {
    return this._controlOps > 0;
  }

  _boot(wasmUrl) {
    const id = this._nextOpId++;
    const fbBuf = this._takeBuffer();
    this._controlOps++;
    return new Promise((resolve, reject) => {
      this._pendingOps.set(id, { op: 'boot', resolve, reject });
      this.worker.postMessage({ type: 'boot', id, wasmUrl, fbBuf }, [fbBuf]);
    });
  }

  /**
   * Loads a `.pak` (or reloads built-in demo when null/empty) in the worker.
   * Clones `pakBytes` for zero-copy transfer so the caller retains intact bytes for QuakeAudio.
   */
  loadPak(pakBytes = null) {
    if (this._disposed) return Promise.reject(new Error('Worker client disposed'));
    const bytes = normalizeBytes(pakBytes);
    const id = this._nextOpId++;
    const fbBuf = this._takeBuffer();
    this._controlEpoch++;
    this._controlOps++;

    let pakBuf = null;
    const transfers = [fbBuf];
    if (bytes && bytes.length > 0) {
      const copy = bytes.slice();
      pakBuf = copy.buffer;
      transfers.push(pakBuf);
    }

    return new Promise((resolve, reject) => {
      this._pendingOps.set(id, { op: 'loadPak', resolve, reject });
      this.worker.postMessage({ type: 'loadPak', id, pakBuf, fbBuf }, transfers);
    });
  }

  /** Switches active map by name in the worker. */
  loadMap(mapName) {
    if (this._disposed) return Promise.reject(new Error('Worker client disposed'));
    const id = this._nextOpId++;
    const fbBuf = this._takeBuffer();
    this._controlEpoch++;
    this._controlOps++;

    return new Promise((resolve, reject) => {
      this._pendingOps.set(id, { op: 'loadMap', resolve, reject });
      this.worker.postMessage({ type: 'loadMap', id, mapName: String(mapName), fbBuf }, [fbBuf]);
    });
  }

  /**
   * Strict 1-in-flight frame dispatch. Returns false (never queues) if a frame or control op
   * is currently executing in the worker.
   */
  dispatchFrame({ dtMs, buttons, moveFwd, moveSide, yawMrad, pitchMrad, weaponSlot, wantStatus }) {
    if (!this._active || this._disposed || this._frameInFlight || this._controlOps > 0) {
      return false;
    }
    const fbBuf = this._takeBuffer();
    this._frameInFlight = true;
    const seq = ++this._frameSeq;
    this.worker.postMessage(
      {
        type: 'frame',
        seq,
        epoch: this._controlEpoch,
        dtMs: dtMs >>> 0,
        buttons: buttons >>> 0,
        moveFwd: moveFwd | 0,
        moveSide: moveSide | 0,
        yawMrad: yawMrad | 0,
        pitchMrad: pitchMrad | 0,
        weaponSlot: weaponSlot >>> 0,
        wantStatus: Boolean(wantStatus),
        fbBuf,
      },
      [fbBuf],
    );
    return true;
  }

  pause() {
    if (!this._disposed) {
      this.worker.postMessage({ type: 'pause' });
    }
  }

  resume() {
    if (!this._disposed) {
      this.worker.postMessage({ type: 'resume' });
    }
  }

  _onMessage(msg) {
    if (this._disposed || !msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'booted': {
        this._controlOps = Math.max(0, this._controlOps - 1);
        this._active = true;
        const pending = this._pendingOps.get(msg.id);
        this._pendingOps.delete(msg.id);
        if (pending) {
          pending.resolve({
            fbBuf: msg.fbBuf,
            status: msg.status,
            maps: msg.maps,
          });
        } else {
          this.releaseBuffer(msg.fbBuf);
        }
        break;
      }

      case 'pakLoaded': {
        this._controlOps = Math.max(0, this._controlOps - 1);
        this._active = true;
        const pending = this._pendingOps.get(msg.id);
        this._pendingOps.delete(msg.id);
        if (pending) {
          pending.resolve({
            fbBuf: msg.fbBuf,
            status: msg.status,
            maps: msg.maps,
            loadMs: msg.loadMs,
          });
        } else {
          this.releaseBuffer(msg.fbBuf);
        }
        break;
      }

      case 'mapLoaded': {
        this._controlOps = Math.max(0, this._controlOps - 1);
        const pending = this._pendingOps.get(msg.id);
        this._pendingOps.delete(msg.id);
        if (pending) {
          pending.resolve({
            fbBuf: msg.fbBuf,
            status: msg.status,
            loadMs: msg.loadMs,
          });
        } else {
          this.releaseBuffer(msg.fbBuf);
        }
        break;
      }

      case 'frameDone': {
        this._frameInFlight = false;
        const isCurrent = msg.epoch === this._controlEpoch && !msg.skipped && this._controlOps === 0;
        try {
          if (isCurrent && this._onFrame) {
            this._onFrame(msg);
          }
        } finally {
          this.releaseBuffer(msg.fbBuf);
        }
        if (this._onFrameComplete) {
          this._onFrameComplete();
        }
        break;
      }

      case 'error': {
        if (msg.fbBuf) {
          this.releaseBuffer(msg.fbBuf);
        }
        if (msg.op === 'frame') {
          this._frameInFlight = false;
          if (this._onError) {
            this._onError(new Error(msg.message || 'Worker frame error'));
          }
          if (this._onFrameComplete) {
            this._onFrameComplete();
          }
        } else {
          this._controlOps = Math.max(0, this._controlOps - 1);
          const pending = this._pendingOps.get(msg.id);
          this._pendingOps.delete(msg.id);
          const err = new Error(msg.message || `Worker ${msg.op || 'op'} failed`);
          if (pending) {
            pending.reject(err);
          } else if (this._onError) {
            this._onError(err);
          }
        }
        break;
      }

      default:
        break;
    }
  }

  _onWorkerError(event) {
    const err = new Error(event?.message || 'BloodQuake worker error');
    this._frameInFlight = false;
    this._controlOps = 0;
    for (const pending of this._pendingOps.values()) {
      pending.reject(err);
    }
    this._pendingOps.clear();
    if (this._onError) {
      this._onError(err);
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._active = false;
    this._frameInFlight = false;
    this._controlOps = 0;
    this.worker.removeEventListener('message', this._handleMessage);
    this.worker.removeEventListener('error', this._handleError);
    try {
      this.worker.postMessage({ type: 'dispose' });
    } catch (_) { /* ignore */ }
    try {
      this.worker.terminate();
    } catch (_) { /* ignore */ }
    for (const pending of this._pendingOps.values()) {
      pending.reject(new Error('Worker client disposed'));
    }
    this._pendingOps.clear();
    this._fbPool.length = 0;
  }
}
