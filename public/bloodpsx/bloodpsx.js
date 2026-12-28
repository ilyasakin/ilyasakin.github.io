/**
 * bloodpsx — Zero-Dependency WebAssembly Host & Browser Controller (`web/bloodpsx.js`)
 * Exports `BloodPsxWasm` & `BTN` for reuse in Node.js or browser tools,
 * and initializes the interactive PS1 web console when running in a browser document.
 */

import { PsxAudio, TARGET_LEAD_FRAMES } from './psx-audio.js';
import { openChd, isChdMagic } from './chd.js';

export const MAX_FB_W = 640;
export const MAX_FB_H = 480;
export const MAX_FB_BYTES = MAX_FB_W * MAX_FB_H * 4;
export const VRAM_W = 1024;
export const VRAM_H = 512;
export const VRAM_BYTES = VRAM_W * VRAM_H * 4;
export const AUDIO_CAP_SAMPLES = 4096 * 2; // 4096 stereo frames (8192 i16 samples)
export const TTY_CAP_BYTES = 65536;
export const JSON_CAP_BYTES = 16384;
export const MEMCARD_SIZE = 131072; // 128 KiB (1024 sectors x 128 bytes)
export const DISC_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MiB chunked disc streaming

export const STICK_DEADZONE = 0.12;
export const DIGITAL_STICK_THRESHOLD = 0.35;
export const TRIGGER_THRESHOLD = 0.25;
export const RUMBLE_DURATION_MS = 150;
export const RUMBLE_RETRIGGER_MS = 100;

// Active-high PS1 Digital Pad bitmask (matches core/src/sio.blood BTN_*)
export const BTN = Object.freeze({
  SELECT: 0x0001,
  L3: 0x0002,
  R3: 0x0004,
  START: 0x0008,
  UP: 0x0010,
  RIGHT: 0x0020,
  DOWN: 0x0040,
  LEFT: 0x0080,
  L2: 0x0100,
  R2: 0x0200,
  L1: 0x0400,
  R1: 0x0800,
  TRIANGLE: 0x1000,
  CIRCLE: 0x2000,
  CROSS: 0x4000,
  SQUARE: 0x8000,
});

const GPR_NAMES = [
  'zr', 'at', 'v0', 'v1', 'a0', 'a1', 'a2', 'a3',
  't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7',
  's0', 's1', 's2', 's3', 's4', 's5', 's6', 's7',
  't8', 't9', 'k0', 'k1', 'gp', 'sp', 'fp', 'ra',
];

const KEY_TO_BTN = Object.freeze({
  ArrowUp: BTN.UP,
  KeyW: BTN.UP,
  ArrowDown: BTN.DOWN,
  KeyS: BTN.DOWN,
  ArrowLeft: BTN.LEFT,
  KeyA: BTN.LEFT,
  ArrowRight: BTN.RIGHT,
  KeyD: BTN.RIGHT,
  KeyZ: BTN.CROSS,
  KeyJ: BTN.CROSS,
  KeyX: BTN.CIRCLE,
  KeyK: BTN.CIRCLE,
  KeyC: BTN.SQUARE,
  KeyU: BTN.SQUARE,
  KeyV: BTN.TRIANGLE,
  KeyI: BTN.TRIANGLE,
  KeyQ: BTN.L1,
  KeyE: BTN.R1,
  Digit1: BTN.L2,
  Digit3: BTN.R2,
  Enter: BTN.START,
  NumpadEnter: BTN.START,
  ShiftRight: BTN.SELECT,
  ShiftLeft: BTN.SELECT,
  Backspace: BTN.SELECT,
});

const KEY_FALLBACK_TO_BTN = Object.freeze({
  arrowup: BTN.UP,
  arrowdown: BTN.DOWN,
  arrowleft: BTN.LEFT,
  arrowright: BTN.RIGHT,
  w: BTN.UP,
  s: BTN.DOWN,
  a: BTN.LEFT,
  d: BTN.RIGHT,
  z: BTN.CROSS,
  j: BTN.CROSS,
  x: BTN.CIRCLE,
  k: BTN.CIRCLE,
  c: BTN.SQUARE,
  u: BTN.SQUARE,
  v: BTN.TRIANGLE,
  i: BTN.TRIANGLE,
  'ı': BTN.TRIANGLE,
  q: BTN.L1,
  e: BTN.R1,
  '1': BTN.L2,
  '3': BTN.R2,
  enter: BTN.START,
  shift: BTN.SELECT,
  backspace: BTN.SELECT,
});

function resolveKeyButton(ev) {
  if (ev.code && KEY_TO_BTN[ev.code]) {
    return { id: ev.code, bit: KEY_TO_BTN[ev.code] };
  }
  if (ev.key) {
    const k = ev.key.toLowerCase();
    if (KEY_FALLBACK_TO_BTN[k]) {
      return { id: 'key:' + k, bit: KEY_FALLBACK_TO_BTN[k] };
    }
  }
  return null;
}

function hex32(v) {
  return '0x' + ((v >>> 0).toString(16).padStart(8, '0').toUpperCase());
}

function hex16(v) {
  return '0x' + ((v & 0xffff).toString(16).padStart(4, '0').toUpperCase());
}

function clampStickByte(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 128;
  return n < 0 ? 0 : (n > 255 ? 255 : n);
}

function axisToPsxByte(v) {
  if (!Number.isFinite(v) || v === 0) return 128;
  const c = v < -1 ? -1 : (v > 1 ? 1 : v);
  if (c < 0) return Math.max(0, Math.round(128 + c * 128));
  return Math.min(255, Math.round(128 + c * 127));
}

/**
 * Applies a smooth circular/radial deadzone to a 2D analog stick axis pair
 * and rescales the active range cleanly into `0..255` with exact `128` center.
 */
export function applyRadialDeadzone(rawX, rawY, deadzone = STICK_DEADZONE) {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const mag = Math.hypot(x, y);
  if (mag <= deadzone || mag === 0) {
    return { x: 0, y: 0, byteX: 128, byteY: 128 };
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const nx = Math.max(-1, Math.min(1, (x / mag) * scaled));
  const ny = Math.max(-1, Math.min(1, (y / mag) * scaled));
  return {
    x: nx,
    y: ny,
    byteX: axisToPsxByte(nx),
    byteY: axisToPsxByte(ny),
  };
}

/**
 * Strips trailing browser vendor/product metadata from a `Gamepad.id` string
 * for clean connection toasts.
 */
export function cleanGamepadName(id) {
  if (!id || typeof id !== 'string') return 'Gamepad';
  const cleaned = id
    .replace(/\s*\((?:STANDARD GAMEPAD[^)]*|Vendor:[^)]*|Product:[^)]*|0x[0-9a-f]+[^)]*)\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || id.trim() || 'Gamepad';
}

/**
 * Returns a concise controller family badge name for `#pill-pad`.
 */
export function shortGamepadTag(id) {
  const s = String(id || '');
  if (/xbox|xinput|045e/i.test(s)) return 'Xbox';
  if (/dualsense|0ce6|0df2/i.test(s)) return 'DualSense';
  if (/dualshock|05c4|09cc|054c/i.test(s)) return 'DualShock';
  if (/switch|pro controller|joy-con|057e/i.test(s)) return 'Switch';
  if (/8bitdo|2dc8/i.test(s)) return '8BitDo';
  return 'Pad';
}

function isGamepadButtonPressed(buttons, idx, threshold = 0.5) {
  const btn = buttons[idx];
  if (!btn) return false;
  return Boolean(btn.pressed) || (typeof btn.value === 'number' && btn.value > threshold);
}

/**
 * Maps a Web Gamepad snapshot into PS1 Digital/DualShock state:
 * - Standard buttons `b[0..11]` with analog trigger support (`b[6]` L2, `b[7]` R2 at `> 0.25`)
 * - Standard D-Pad `b[12..15]` plus POV hat fallback on `axes[9]` for non-standard gamepads
 * - Smart Digital (`0x41`: left stick -> D-Pad, sticks centered 128) vs
 *   DualShock Analog (`0x73`: full 360° L+R sticks with radial deadzone, no D-Pad duplication)
 */
export function readGamepadInput(gp, analogMode = false) {
  if (!gp || !gp.connected) {
    return { mask: 0, lx: 128, ly: 128, rx: 128, ry: 128, guidePressed: false };
  }
  const b = gp.buttons || [];
  const axes = gp.axes || [];
  let mask = 0;

  if (b[0]?.pressed) mask |= BTN.CROSS;
  if (b[1]?.pressed) mask |= BTN.CIRCLE;
  if (b[2]?.pressed) mask |= BTN.SQUARE;
  if (b[3]?.pressed) mask |= BTN.TRIANGLE;
  if (b[4]?.pressed) mask |= BTN.L1;
  if (b[5]?.pressed) mask |= BTN.R1;
  if (isGamepadButtonPressed(b, 6, TRIGGER_THRESHOLD)) mask |= BTN.L2;
  if (isGamepadButtonPressed(b, 7, TRIGGER_THRESHOLD)) mask |= BTN.R2;
  if (b[8]?.pressed) mask |= BTN.SELECT;
  if (b[9]?.pressed) mask |= BTN.START;
  if (b[10]?.pressed) mask |= BTN.L3;
  if (b[11]?.pressed) mask |= BTN.R3;

  if (gp.mapping === 'standard' || b.length >= 16) {
    if (b[12]?.pressed) mask |= BTN.UP;
    if (b[13]?.pressed) mask |= BTN.DOWN;
    if (b[14]?.pressed) mask |= BTN.LEFT;
    if (b[15]?.pressed) mask |= BTN.RIGHT;
  } else if (axes.length > 9 && Number.isFinite(axes[9]) && axes[9] >= -1.05 && axes[9] <= 1.05) {
    // Fallback HID POV hat axis (8 directions from -1.0 North to +1.0 NW; resting > 1.05)
    const hatIdx = Math.round(((axes[9] + 1) * 7) / 2);
    if (hatIdx === 0 || hatIdx === 1 || hatIdx === 7) mask |= BTN.UP;
    if (hatIdx === 1 || hatIdx === 2 || hatIdx === 3) mask |= BTN.RIGHT;
    if (hatIdx === 3 || hatIdx === 4 || hatIdx === 5) mask |= BTN.DOWN;
    if (hatIdx === 5 || hatIdx === 6 || hatIdx === 7) mask |= BTN.LEFT;
  }

  const ax0 = Number.isFinite(axes[0]) ? axes[0] : 0;
  const ax1 = Number.isFinite(axes[1]) ? axes[1] : 0;
  const ax2 = Number.isFinite(axes[2]) ? axes[2] : 0;
  const ax3 = Number.isFinite(axes[3]) ? axes[3] : 0;

  let lx = 128;
  let ly = 128;
  let rx = 128;
  let ry = 128;

  if (analogMode) {
    const left = applyRadialDeadzone(ax0, ax1, STICK_DEADZONE);
    const right = applyRadialDeadzone(ax2, ax3, STICK_DEADZONE);
    lx = left.byteX;
    ly = left.byteY;
    rx = right.byteX;
    ry = right.byteY;
  } else {
    if (ax0 < -DIGITAL_STICK_THRESHOLD) mask |= BTN.LEFT;
    if (ax0 > DIGITAL_STICK_THRESHOLD) mask |= BTN.RIGHT;
    if (ax1 < -DIGITAL_STICK_THRESHOLD) mask |= BTN.UP;
    if (ax1 > DIGITAL_STICK_THRESHOLD) mask |= BTN.DOWN;
  }

  return {
    mask: mask & 0xffff,
    lx,
    ly,
    rx,
    ry,
    guidePressed: Boolean(b[16]?.pressed),
  };
}

function isPsxExeBytes(bytes) {
  if (!bytes || bytes.length < 2048) return false;
  return (
    bytes[0] === 0x50 && // P
    bytes[1] === 0x53 && // S
    bytes[2] === 0x2d && // -
    bytes[3] === 0x58 && // X
    bytes[4] === 0x20 && // ' '
    bytes[5] === 0x45 && // E
    bytes[6] === 0x58 && // X
    bytes[7] === 0x45    // E
  );
}

function hasRawCdSyncHeader(bytes) {
  if (!bytes || bytes.length < 16) return false;
  if (bytes[0] !== 0x00 || bytes[11] !== 0x00) return false;
  for (let i = 1; i <= 10; i++) {
    if (bytes[i] !== 0xff) return false;
  }
  return true;
}

let _sjisDecoder = null;
let _sjisDecoderChecked = false;

/**
 * Decodes a PS1 Memory Card Shift-JIS / ASCII save title (up to 64 bytes,
 * null-terminated) and normalizes full-width ASCII glyphs for crisp display.
 */
export function decodeShiftJis(bytes) {
  if (!bytes || bytes.length === 0) return '';
  let end = bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x00) {
      end = i;
      break;
    }
  }
  if (end === 0) return '';
  const slice = bytes.subarray(0, end);

  if (!_sjisDecoderChecked) {
    _sjisDecoderChecked = true;
    try {
      _sjisDecoder = new TextDecoder('shift-jis', { fatal: false });
    } catch (_) {
      _sjisDecoder = null;
    }
  }

  let raw = '';
  if (_sjisDecoder) {
    raw = _sjisDecoder.decode(slice);
  } else {
    for (let i = 0; i < slice.length; i++) {
      const b = slice[i];
      if (b >= 0x20 && b <= 0x7e) raw += String.fromCharCode(b);
    }
  }

  // Normalize full-width ASCII (FF01..FF5E) and ideographic space (3000)
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const cp = raw.charCodeAt(i);
    if (cp === 0x3000) {
      out += ' ';
    } else if (cp >= 0xff01 && cp <= 0xff5e) {
      out += String.fromCharCode(cp - 0xfee0);
    } else if (cp >= 0x20 && cp !== 0x7f && cp !== 0xfffd) {
      out += raw[i];
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function decodeAsciiNullTerm(bytes, start, len) {
  let out = '';
  const limit = Math.min(bytes.length, start + len);
  for (let i = start; i < limit; i++) {
    const b = bytes[i];
    if (b === 0) break;
    if (b >= 0x20 && b <= 0x7e) out += String.fromCharCode(b);
  }
  return out.trim();
}

function decodeSaveIconRgba(bytes, dataOff) {
  if (dataOff + 0x100 > bytes.length) return null;
  const iconFlag = bytes[dataOff + 0x02];
  if (iconFlag < 0x11 || iconFlag > 0x13) return null;

  const pal = new Uint8Array(16 * 4);
  for (let i = 0; i < 16; i++) {
    const pOff = dataOff + 0x60 + i * 2;
    const c = bytes[pOff] | (bytes[pOff + 1] << 8);
    const r5 = c & 0x1f;
    const g5 = (c >> 5) & 0x1f;
    const b5 = (c >> 10) & 0x1f;
    pal[i * 4 + 0] = (r5 << 3) | (r5 >> 2);
    pal[i * 4 + 1] = (g5 << 3) | (g5 >> 2);
    pal[i * 4 + 2] = (b5 << 3) | (b5 >> 2);
    pal[i * 4 + 3] = 255;
  }

  const rgba = new Uint8ClampedArray(16 * 16 * 4);
  const pixOff = dataOff + 0x80;
  for (let i = 0; i < 128; i++) {
    const byte = bytes[pixOff + i];
    const lo = byte & 0x0f;
    const hi = (byte >> 4) & 0x0f;
    const px0 = (i * 2) * 4;
    const px1 = (i * 2 + 1) * 4;
    rgba[px0 + 0] = pal[lo * 4 + 0];
    rgba[px0 + 1] = pal[lo * 4 + 1];
    rgba[px0 + 2] = pal[lo * 4 + 2];
    rgba[px0 + 3] = pal[lo * 4 + 3];
    rgba[px1 + 0] = pal[hi * 4 + 0];
    rgba[px1 + 1] = pal[hi * 4 + 1];
    rgba[px1 + 2] = pal[hi * 4 + 2];
    rgba[px1 + 3] = pal[hi * 4 + 3];
  }
  return rgba;
}

/**
 * Parses a standard 128 KiB PS1 `.mcr` Memory Card image directory & save headers.
 * Returns `{ formatted, usedBlocks, freeBlocks, saves }`.
 */
export function parseMemcard(bytes) {
  if (!bytes || bytes.length !== MEMCARD_SIZE) {
    return { formatted: false, usedBlocks: 0, freeBlocks: 15, saves: [] };
  }
  const formatted = bytes[0] === 0x4d && bytes[1] === 0x43; // "MC"
  if (!formatted) {
    return { formatted: false, usedBlocks: 0, freeBlocks: 15, saves: [] };
  }

  let usedBlocks = 0;
  const saves = [];

  for (let blk = 1; blk <= 15; blk++) {
    const off = blk * 128;
    const state =
      (bytes[off] |
        (bytes[off + 1] << 8) |
        (bytes[off + 2] << 16) |
        (bytes[off + 3] << 24)) >>> 0;

    if (state === 0x51 || state === 0x52 || state === 0x53) {
      usedBlocks++;
    }
    if (state !== 0x51) continue;

    const fileSize =
      (bytes[off + 4] |
        (bytes[off + 5] << 8) |
        (bytes[off + 6] << 16) |
        (bytes[off + 7] << 24)) >>> 0;

    // Walk linked directory chain (next pointer is 0..14 => block 1..15, 0xFFFF => end)
    let blocks = 1;
    const visited = new Set([blk]);
    let curOff = off;
    while (blocks < 15) {
      const nextRaw = bytes[curOff + 8] | (bytes[curOff + 9] << 8);
      if (nextRaw === 0xffff || nextRaw > 14) break;
      const nextBlk = nextRaw + 1;
      if (visited.has(nextBlk)) break;
      visited.add(nextBlk);
      blocks++;
      curOff = nextBlk * 128;
    }

    const filename = decodeAsciiNullTerm(bytes, off + 0x0a, 20);
    const dataOff = blk * 8192;
    const hasScHeader = bytes[dataOff] === 0x53 && bytes[dataOff + 1] === 0x43; // "SC"
    const title = hasScHeader
      ? decodeShiftJis(bytes.subarray(dataOff + 0x04, dataOff + 0x44))
      : '';
    const iconRgba = hasScHeader ? decodeSaveIconRgba(bytes, dataOff) : null;

    saves.push({
      block: blk,
      filename: filename || `BLOCK-${blk}`,
      title: title || filename || `Save Block ${blk}`,
      blocks,
      fileSize,
      iconRgba,
    });
  }

  return {
    formatted: true,
    usedBlocks,
    freeBlocks: Math.max(0, 15 - usedBlocks),
    saves,
  };
}

class MemcardStorage {
  constructor(dbName = 'bloodpsx-memcards', storeName = 'slots') {
    this.dbName = dbName;
    this.storeName = storeName;
    this.db = null;
    this.available = typeof indexedDB !== 'undefined';
  }

  static slotKey(slot) {
    return slot === 1 ? 'mc2' : 'mc1';
  }

  async open() {
    if (!this.available) return null;
    if (this.db) return this.db;
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return this.db;
    } catch (err) {
      console.warn('[bloodpsx] IndexedDB unavailable, memory cards will stay in RAM:', err);
      this.available = false;
      this.db = null;
      return null;
    }
  }

  async get(slot) {
    const db = await this.open();
    if (!db) return null;
    const key = MemcardStorage.slotKey(slot);
    try {
      const val = await new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readonly');
        const req = tx.objectStore(this.storeName).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (!val) return null;
      if (val instanceof Uint8Array) {
        return val.length === MEMCARD_SIZE ? new Uint8Array(val) : null;
      }
      if (val instanceof ArrayBuffer) {
        return val.byteLength === MEMCARD_SIZE ? new Uint8Array(val) : null;
      }
      if (ArrayBuffer.isView(val) && val.byteLength === MEMCARD_SIZE) {
        return new Uint8Array(val.buffer, val.byteOffset, val.byteLength).slice();
      }
      return null;
    } catch (err) {
      console.warn(`[bloodpsx] IndexedDB read failed for ${key}:`, err);
      return null;
    }
  }

  async put(slot, bytes) {
    const db = await this.open();
    if (!db || !bytes || bytes.length !== MEMCARD_SIZE) return false;
    const key = MemcardStorage.slotKey(slot);
    const copy = new Uint8Array(bytes);
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readwrite');
        tx.objectStore(this.storeName).put(copy, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      });
      return true;
    } catch (err) {
      console.warn(`[bloodpsx] IndexedDB write failed for ${key}:`, err);
      return false;
    }
  }

  putSync(slot, bytes) {
    if (!this.db || !bytes || bytes.length !== MEMCARD_SIZE) return false;
    const key = MemcardStorage.slotKey(slot);
    try {
      const tx = this.db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).put(new Uint8Array(bytes), key);
      return true;
    } catch (_) {
      return false;
    }
  }
}

export class BloodPsxWasm {
  constructor(instance, importCount = 0) {
    this.e = instance.exports;
    this.importCount = importCount;
    if (typeof this.e.__wasm_call_ctors === 'function') {
      this.e.__wasm_call_ctors();
    }
    this.dec = new TextDecoder();

    this.fbPtr = this.e.blood_alloc(MAX_FB_BYTES, 16) >>> 0;
    this.audioPtr = this.e.blood_alloc(AUDIO_CAP_SAMPLES * 2, 16) >>> 0;
    this.ttyPtr = this.e.blood_alloc(TTY_CAP_BYTES, 16) >>> 0;
    this.jsonPtr = this.e.blood_alloc(JSON_CAP_BYTES, 16) >>> 0;
    this.vramPtr = this.e.blood_alloc(VRAM_BYTES, 16) >>> 0;
    this.mcPtr = this.e.blood_alloc(MEMCARD_SIZE, 16) >>> 0;

    if (!this.fbPtr || !this.audioPtr || !this.ttyPtr || !this.jsonPtr || !this.vramPtr || !this.mcPtr) {
      this.dispose();
      throw new Error('Wasm scratch allocation failed');
    }

    this.handle = this.e.bloodpsx_create();
    if (this.handle === 0n) {
      this.dispose();
      throw new Error('bloodpsx_create returned null handle');
    }

    this._memBuf = null;
    this._fbView = null;
    this._audioView = null;
    this._ttyView = null;
    this._jsonView = null;
    this._vramView = null;
    this._mcView = null;
  }

  static async load(url = './bloodpsx.wasm') {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url} (HTTP ${res.status})`);
    }
    const bytes = await res.arrayBuffer();
    const mod = await WebAssembly.compile(bytes);
    const imports = WebAssembly.Module.imports(mod);
    if (imports.length !== 0) {
      throw new Error(`Expected 0 Wasm imports, found ${imports.length}`);
    }
    const instance = await WebAssembly.instantiate(mod, {});
    return new BloodPsxWasm(instance, imports.length);
  }

  _syncViews() {
    const mem = this.e.memory.buffer;
    if (this._memBuf !== mem) {
      this._memBuf = mem;
      this._fbView = new Uint8ClampedArray(mem, this.fbPtr, MAX_FB_BYTES);
      this._audioView = new Int16Array(mem, this.audioPtr, AUDIO_CAP_SAMPLES);
      this._ttyView = new Uint8Array(mem, this.ttyPtr, TTY_CAP_BYTES);
      this._jsonView = new Uint8Array(mem, this.jsonPtr, JSON_CAP_BYTES);
      this._vramView = this.vramPtr
        ? new Uint8ClampedArray(mem, this.vramPtr, VRAM_BYTES)
        : null;
      this._mcView = this.mcPtr
        ? new Uint8Array(mem, this.mcPtr, MEMCARD_SIZE)
        : null;
    }
  }

  abiVersion() {
    return this.e.bloodpsx_abi_version() >>> 0;
  }

  reset() {
    const rc = this.e.bloodpsx_reset(this.handle);
    if (rc < 0) throw new Error(`bloodpsx_reset failed (${rc})`);
  }

  loadBios(bytes) {
    const ptr = this.e.blood_alloc(bytes.length, 16) >>> 0;
    if (!ptr) throw new Error('Wasm allocation failed for BIOS');
    try {
      new Uint8Array(this.e.memory.buffer, ptr, bytes.length).set(bytes);
      const rc = this.e.bloodpsx_load_bios(this.handle, ptr, bytes.length);
      if (rc < 0) throw new Error(`bloodpsx_load_bios failed (${rc})`);
    } finally {
      this.e.blood_free(ptr, bytes.length);
    }
  }

  clearBios() {
    const rc = this.e.bloodpsx_clear_bios(this.handle);
    if (rc < 0) throw new Error(`bloodpsx_clear_bios failed (${rc})`);
  }

  loadExe(bytes) {
    const ptr = this.e.blood_alloc(bytes.length, 16) >>> 0;
    if (!ptr) throw new Error('Wasm allocation failed for PS-X EXE');
    try {
      new Uint8Array(this.e.memory.buffer, ptr, bytes.length).set(bytes);
      const rc = this.e.bloodpsx_load_exe(this.handle, ptr, bytes.length);
      if (rc < 0) throw new Error(`bloodpsx_load_exe failed (${rc})`);
    } finally {
      this.e.blood_free(ptr, bytes.length);
    }
  }

  /**
   * Streams large disc images (.bin / .iso) in 2 MiB chunks so 700 MB CDs
   * never require double-allocating inside Wasm linear memory.
   */
  loadDiscChunked(bytes, onProgress = null) {
    const total = bytes.length >>> 0;
    // Free any previously mounted disc before allocating a new 600+ MiB staging buffer
    this.e.bloodpsx_disc_begin(this.handle, 0);
    this.e.bloodpsx_disc_finish(this.handle);

    let rcBegin;
    try {
      rcBegin = this.e.bloodpsx_disc_begin(this.handle, total);
    } catch (err) {
      throw new Error(
        `Wasm memory allocation failed for ${(total / (1024 * 1024)).toFixed(1)} MiB disc (${err.message || err})`,
      );
    }
    if (rcBegin < 0) throw new Error(`bloodpsx_disc_begin failed (${rcBegin})`);

    const chunkSize = Math.min(total, DISC_CHUNK_BYTES);
    if (chunkSize > 0) {
      const stagePtr = this.e.blood_alloc(chunkSize, 16) >>> 0;
      if (!stagePtr) throw new Error('Wasm allocation failed for disc staging chunk');
      try {
        for (let off = 0; off < total; off += chunkSize) {
          const len = Math.min(chunkSize, total - off);
          new Uint8Array(this.e.memory.buffer, stagePtr, len).set(
            bytes.subarray(off, off + len),
          );
          const rcChunk = this.e.bloodpsx_disc_chunk(this.handle, off >>> 0, stagePtr, len);
          if (rcChunk < 0) throw new Error(`bloodpsx_disc_chunk failed (${rcChunk})`);
          if (onProgress) onProgress(off + len, total);
        }
      } finally {
        this.e.blood_free(stagePtr, chunkSize);
      }
    }

    const rcFin = this.e.bloodpsx_disc_finish(this.handle);
    this._syncViews();
    if (rcFin < 0) throw new Error(`bloodpsx_disc_finish failed (${rcFin})`);
  }

  /**
   * Streams a disc image directly into Wasm linear memory via an async producer
   * (e.g. ChdFile.extractRawDiscToSink), avoiding allocating the full uncompressed
   * disc buffer in JS memory.
   */
  async loadDiscStream(totalBytes, produceChunks, stageBytes = DISC_CHUNK_BYTES) {
    const total = totalBytes >>> 0;
    // Free any previously mounted disc before allocating a new 600+ MiB staging buffer
    this.e.bloodpsx_disc_begin(this.handle, 0);
    this.e.bloodpsx_disc_finish(this.handle);

    let rcBegin;
    try {
      rcBegin = this.e.bloodpsx_disc_begin(this.handle, total);
    } catch (err) {
      throw new Error(
        `Wasm memory allocation failed for ${(total / (1024 * 1024)).toFixed(1)} MiB disc (${err.message || err})`,
      );
    }
    if (rcBegin < 0) throw new Error(`bloodpsx_disc_begin failed (${rcBegin})`);

    let stageCap = Math.min(Math.max(stageBytes, 2352 * 64), Math.max(total, 2352));
    let stagePtr = stageCap > 0 ? (this.e.blood_alloc(stageCap, 16) >>> 0) : 0;
    if (stageCap > 0 && !stagePtr) {
      throw new Error('Wasm allocation failed for streaming disc staging chunk');
    }

    try {
      await produceChunks(async (chunk, byteOffset) => {
        let pos = 0;
        while (pos < chunk.length) {
          const take = Math.min(stageCap, chunk.length - pos);
          new Uint8Array(this.e.memory.buffer, stagePtr, take).set(
            chunk.subarray(pos, pos + take),
          );
          const rcChunk = this.e.bloodpsx_disc_chunk(
            this.handle,
            (byteOffset + pos) >>> 0,
            stagePtr,
            take,
          );
          if (rcChunk < 0) throw new Error(`bloodpsx_disc_chunk failed (${rcChunk})`);
          pos += take;
        }
      });
    } finally {
      if (stagePtr) this.e.blood_free(stagePtr, stageCap);
    }

    const rcFin = this.e.bloodpsx_disc_finish(this.handle);
    this._syncViews();
    if (rcFin < 0) throw new Error(`bloodpsx_disc_finish failed (${rcFin})`);
  }

  /**
   * Loads a UTF-8 `.cue` track sheet (or synthesized CHD track table) onto the mounted disc.
   */
  loadCue(cueText) {
    if (!cueText || typeof this.e.bloodpsx_load_cue !== 'function') return;
    const enc = new TextEncoder().encode(cueText);
    if (enc.length === 0) return;
    const ptr = this.e.blood_alloc(enc.length, 16) >>> 0;
    if (!ptr) throw new Error('Wasm allocation failed for CUE sheet');
    try {
      new Uint8Array(this.e.memory.buffer, ptr, enc.length).set(enc);
      const rc = this.e.bloodpsx_load_cue(this.handle, ptr, enc.length);
      if (rc < 0) throw new Error(`bloodpsx_load_cue failed (${rc})`);
    } finally {
      this.e.blood_free(ptr, enc.length);
    }
  }

  setButtons(port, mask) {
    this.e.bloodpsx_set_buttons(this.handle, port >>> 0, mask & 0xffff);
  }

  hasGamepadSupport() {
    return (
      typeof this.e.bloodpsx_set_pad_connected === 'function' &&
      typeof this.e.bloodpsx_set_pad_analog === 'function' &&
      typeof this.e.bloodpsx_set_sticks === 'function' &&
      typeof this.e.bloodpsx_get_pad_analog === 'function' &&
      typeof this.e.bloodpsx_get_pad_rumble === 'function'
    );
  }

  setPadConnected(port, connected) {
    if (typeof this.e.bloodpsx_set_pad_connected !== 'function') return;
    const rc = this.e.bloodpsx_set_pad_connected(this.handle, port >>> 0, connected ? 1 : 0);
    if (rc < 0) throw new Error(`bloodpsx_set_pad_connected failed (${rc})`);
  }

  setPadAnalog(port, enabled) {
    if (typeof this.e.bloodpsx_set_pad_analog !== 'function') return;
    const rc = this.e.bloodpsx_set_pad_analog(this.handle, port >>> 0, enabled ? 1 : 0);
    if (rc < 0) throw new Error(`bloodpsx_set_pad_analog failed (${rc})`);
  }

  setSticks(port, lx, ly, rx, ry) {
    if (typeof this.e.bloodpsx_set_sticks !== 'function') return;
    const rc = this.e.bloodpsx_set_sticks(
      this.handle,
      port >>> 0,
      clampStickByte(lx),
      clampStickByte(ly),
      clampStickByte(rx),
      clampStickByte(ry),
    );
    if (rc < 0) throw new Error(`bloodpsx_set_sticks failed (${rc})`);
  }

  getPadAnalog(port) {
    if (typeof this.e.bloodpsx_get_pad_analog !== 'function') return false;
    return (this.e.bloodpsx_get_pad_analog(this.handle, port >>> 0) >>> 0) !== 0;
  }

  getPadRumble(port) {
    if (typeof this.e.bloodpsx_get_pad_rumble !== 'function') return 0;
    return this.e.bloodpsx_get_pad_rumble(this.handle, port >>> 0) >>> 0;
  }

  stepFrame() {
    const rc = this.e.bloodpsx_step_frame(this.handle);
    if (rc < 0) throw new Error(`bloodpsx_step_frame failed (${rc})`);
  }

  copyFramebuffer() {
    const w = this.e.bloodpsx_fb_width(this.handle) >>> 0;
    const h = this.e.bloodpsx_fb_height(this.handle) >>> 0;
    const n = this.e.bloodpsx_copy_fb(this.handle, this.fbPtr, MAX_FB_BYTES);
    if (n < 0) throw new Error(`bloodpsx_copy_fb failed (${n})`);
    this._syncViews();
    return {
      width: w || 320,
      height: h || 240,
      pixels: this._fbView.subarray(0, n),
    };
  }

  copyAudio() {
    const samples = this.e.bloodpsx_copy_audio(this.handle, this.audioPtr, AUDIO_CAP_SAMPLES);
    if (samples < 0) throw new Error(`bloodpsx_copy_audio failed (${samples})`);
    this._syncViews();
    return this._audioView.subarray(0, samples);
  }

  copyVram() {
    const n = this.e.bloodpsx_copy_vram(this.handle, this.vramPtr, VRAM_BYTES);
    if (n < 0) throw new Error(`bloodpsx_copy_vram failed (${n})`);
    this._syncViews();
    return this._vramView.subarray(0, n);
  }

  copyTty() {
    const n = this.e.bloodpsx_copy_tty(this.handle, this.ttyPtr, TTY_CAP_BYTES);
    if (n < 0) return '';
    this._syncViews();
    return this.dec.decode(this._ttyView.subarray(0, n));
  }

  clearTty() {
    this.e.bloodpsx_clear_tty(this.handle);
  }

  inspect() {
    const n = this.e.bloodpsx_inspect_json(this.handle, this.jsonPtr, JSON_CAP_BYTES);
    let parsed = null;
    if (n > 0) {
      this._syncViews();
      try {
        parsed = JSON.parse(this.dec.decode(this._jsonView.subarray(0, n)));
      } catch (_) {}
    }
    const gprs = new Uint32Array(32);
    for (let i = 0; i < 32; i++) {
      gprs[i] = this.e.bloodpsx_cpu_reg(this.handle, i) >>> 0;
    }
    return {
      pc: this.e.bloodpsx_cpu_pc(this.handle) >>> 0,
      cycles: this.e.bloodpsx_cpu_cycles(this.handle),
      frameCount: this.e.bloodpsx_frame_count(this.handle),
      sr: this.e.bloodpsx_cop0_reg(this.handle, 12) >>> 0,
      cause: this.e.bloodpsx_cop0_reg(this.handle, 13) >>> 0,
      gpuStat: this.e.bloodpsx_gpu_stat(this.handle) >>> 0,
      irqStat: this.e.bloodpsx_irq_stat(this.handle) >>> 0,
      irqMask: this.e.bloodpsx_irq_mask(this.handle) >>> 0,
      fbWidth: this.e.bloodpsx_fb_width(this.handle) >>> 0,
      fbHeight: this.e.bloodpsx_fb_height(this.handle) >>> 0,
      gprs,
      json: parsed,
    };
  }

  fbHash() {
    return this.e.bloodpsx_fb_hash(this.handle);
  }

  audioHash() {
    return this.e.bloodpsx_audio_hash(this.handle);
  }

  hasMemcardSupport() {
    return typeof this.e.bloodpsx_memcard_size === 'function';
  }

  memcardSize() {
    return this.hasMemcardSupport() ? (this.e.bloodpsx_memcard_size() >>> 0) : MEMCARD_SIZE;
  }

  loadMemcard(slot, bytes) {
    if (!this.hasMemcardSupport()) return;
    if (slot !== 0 && slot !== 1) {
      throw new Error(`Invalid Memory Card slot ${slot} (expected 0 or 1)`);
    }
    if (!bytes || bytes.length !== MEMCARD_SIZE) {
      throw new Error(
        `Memory Card must be ${MEMCARD_SIZE} bytes (128 KiB), got ${bytes ? bytes.length : 0}`,
      );
    }
    this._syncViews();
    this._mcView.set(bytes);
    const rc = this.e.bloodpsx_load_memcard(this.handle, slot >>> 0, this.mcPtr, MEMCARD_SIZE);
    if (rc < 0) throw new Error(`bloodpsx_load_memcard failed (${rc})`);
  }

  copyMemcard(slot) {
    if (!this.hasMemcardSupport()) return new Uint8Array(MEMCARD_SIZE);
    if (slot !== 0 && slot !== 1) {
      throw new Error(`Invalid Memory Card slot ${slot} (expected 0 or 1)`);
    }
    const n = this.e.bloodpsx_copy_memcard(this.handle, slot >>> 0, this.mcPtr, MEMCARD_SIZE);
    if (n < 0) throw new Error(`bloodpsx_copy_memcard failed (${n})`);
    this._syncViews();
    return this._mcView.slice(0, n);
  }

  formatMemcard(slot) {
    if (!this.hasMemcardSupport()) return;
    if (slot !== 0 && slot !== 1) {
      throw new Error(`Invalid Memory Card slot ${slot} (expected 0 or 1)`);
    }
    const rc = this.e.bloodpsx_format_memcard(this.handle, slot >>> 0);
    if (rc < 0) throw new Error(`bloodpsx_format_memcard failed (${rc})`);
  }

  memcardGen(slot) {
    if (!this.hasMemcardSupport()) return 0n;
    if (slot !== 0 && slot !== 1) return 0n;
    return this.e.bloodpsx_memcard_gen(this.handle, slot >>> 0);
  }

  dispose() {
    if (this.handle) {
      this.e.bloodpsx_destroy(this.handle);
      this.handle = 0n;
    }
    if (this.fbPtr) { this.e.blood_free(this.fbPtr, MAX_FB_BYTES); this.fbPtr = 0; }
    if (this.audioPtr) { this.e.blood_free(this.audioPtr, AUDIO_CAP_SAMPLES * 2); this.audioPtr = 0; }
    if (this.ttyPtr) { this.e.blood_free(this.ttyPtr, TTY_CAP_BYTES); this.ttyPtr = 0; }
    if (this.jsonPtr) { this.e.blood_free(this.jsonPtr, JSON_CAP_BYTES); this.jsonPtr = 0; }
    if (this.vramPtr) { this.e.blood_free(this.vramPtr, VRAM_BYTES); this.vramPtr = 0; }
    if (this.mcPtr) { this.e.blood_free(this.mcPtr, MEMCARD_SIZE); this.mcPtr = 0; }
  }
}

/* ============================================================================
 * Browser Interactive Host Controller
 * ============================================================================ */
function initBrowserApp() {
  const $ = (id) => document.getElementById(id);

  const canvas = $('psx-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const vramCanvas = $('vram-canvas');
  const vramCtx = vramCanvas.getContext('2d', { alpha: false });
  const vramImg = vramCtx.createImageData(VRAM_W, VRAM_H);

  const workspace = $('workspace');
  const stageWrap = $('stage-wrap');
  const stageBanner = $('stage-banner');
  const bannerText = $('banner-text');
  const bannerSub = $('banner-sub');
  const toastEl = $('toast-text');
  const dropOverlay = $('drop-overlay');
  const powerLed = $('power-led');
  const mediaLabel = $('media-label');
  const pillMc = $('pill-mc');
  const pillBios = $('pill-bios');
  const pillRes = $('pill-res');
  const pillFps = $('pill-fps');
  const pillPad = $('pill-pad');
  const pillPadText = $('pill-pad-text');
  const btnAnalog = $('btn-analog');

  const btnLoadExe = $('btn-load-exe');
  const btnLoadBios = $('btn-load-bios');
  const btnDemo = $('btn-demo');
  const btnPause = $('btn-pause');
  const btnReset = $('btn-reset');
  const btnCrt = $('btn-crt');
  const btnAspect = $('btn-aspect');
  const btnFullscreen = $('btn-fullscreen');
  const btnAudio = $('btn-audio');
  const volumeSlider = $('volume-slider');
  const btnInspector = $('btn-inspector');
  const btnToggleGprs = $('btn-toggle-gprs');
  const btnClearTty = $('btn-clear-tty');
  const fileMedia = $('file-media');
  const fileBios = $('file-bios');
  const fileMemcard = $('file-memcard');

  const mcPersistBadge = $('mc-persist-badge');
  const mcTabBtns = [$('mc-tab-0'), $('mc-tab-1')];
  const mcTabCounts = [$('mc-tab-count-0'), $('mc-tab-count-1')];
  const mcBlockBar = $('mc-block-bar');
  const mcUsageText = $('mc-usage-text');
  const btnMcImport = $('btn-mc-import');
  const btnMcExport = $('btn-mc-export');
  const btnMcFormat = $('btn-mc-format');
  const mcSaveList = $('mc-save-list');

  // Build 15 Memory Card block meter segments once
  const mcBlockSegs = [];
  if (mcBlockBar) {
    for (let i = 0; i < 15; i++) {
      const seg = document.createElement('span');
      seg.className = 'mc-block-seg';
      mcBlockBar.appendChild(seg);
      mcBlockSegs.push(seg);
    }
  }

  const mFps = $('m-fps');
  const mMs = $('m-ms');
  const mFrames = $('m-frames');
  const mAudio = $('m-audio');
  const inspAudioMode = $('insp-audio-mode');
  const rPc = $('r-pc');
  const rSp = $('r-sp');
  const rGp = $('r-gp');
  const rSr = $('r-sr');
  const rCause = $('r-cause');
  const rCycles = $('r-cycles');
  const gprGrid = $('gpr-grid');
  const gpuStatBadge = $('gpu-stat-badge');
  const gRes = $('g-res');
  const gDisp = $('g-disp');
  const gArea = $('g-area');
  const gTexpage = $('g-texpage');
  const ttyConsole = $('tty-console');

  // Build 32 GPR register cells once
  const gprValEls = [];
  for (let i = 0; i < 32; i++) {
    const cell = document.createElement('div');
    cell.className = 'reg-cell';
    const rn = document.createElement('span');
    rn.className = 'rn';
    rn.textContent = GPR_NAMES[i];
    const rv = document.createElement('span');
    rv.className = 'rv';
    rv.textContent = '00000000';
    cell.append(rn, rv);
    gprGrid.appendChild(cell);
    gprValEls.push(rv);
  }

  // Pad button visual indicators + touch/pointer interaction
  const padEls = new Map();
  let pointerMask = 0;
  document.querySelectorAll('.pad-key[data-btn]').forEach((el) => {
    const name = el.dataset.btn;
    const bit = BTN[name];
    if (!bit) return;
    padEls.set(bit, el);
    const down = (ev) => {
      ev.preventDefault();
      audio.unlock();
      focusGameSurface();
      pointerMask |= bit;
      latchedKeyMask |= bit;
    };
    const up = () => {
      pointerMask &= ~bit;
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  });

  const audio = new PsxAudio();
  let psx = null;
  let paused = false;
  let loadingMedia = false;
  let loadGeneration = 0;
  let queuedLoad = null;
  let hiddenPaused = typeof document !== 'undefined' ? Boolean(document.hidden) : false;
  let inspectorOpen = false;
  let showAllGprs = false;
  const pressedKeys = new Map(); // id -> BTN bit
  let keyMask = 0;
  let latchedKeyMask = 0;
  let lastMask = -1;
  let fbImg = null;
  let fbImgW = 0;
  let fbImgH = 0;

  function recomputeKeyMask() {
    let m = 0;
    for (const bit of pressedKeys.values()) {
      m |= bit;
    }
    keyMask = m;
  }

  function focusGameSurface() {
    const active = document.activeElement;
    if (active && active !== canvas && active !== document.body && typeof active.blur === 'function') {
      active.blur();
    }
    if (canvas && typeof canvas.focus === 'function') {
      try {
        canvas.focus({ preventScroll: true });
      } catch (_) {
        canvas.focus();
      }
    }
  }

  let lastMediaType = null; // 'exe' | 'disc' | 'bios'
  let lastMediaBytes = null;
  let lastMediaName = '3D Homebrew Demo';
  let loadedBiosName = null;

  // Frame pacing & telemetry (auto-tracks NTSC 60 Hz / PAL 50 Hz + audio-crystal sync)
  const NTSC_FRAME_MS = 1000 / 60;
  const PAL_FRAME_MS = 1000 / 50;
  const MAX_DT_MS = 40; // clamp delta to avoid catch-up spiral after stalls/backgrounding
  const MAX_STEPS_PER_RAF = 2; // never spiral into 3-step bursts that stall video & burst audio
  const FRAME_SNAP_TOLERANCE_MS = 2.0; // prevents 60 Hz jitter from causing 0-2-0-2 stutter while preserving exact average
  const AUDIO_SYNC_PULL = 0.004; // ±0.4% gentle video-to-audio crystal lock
  let lastRafTs = 0;
  let accumMs = 0;
  let fpsFrames = 0;
  let fpsTimer = performance.now();
  let currentFps = 0;
  let smoothStepMs = 0;
  let vramTick = 0;
  let lastTtyText = '';
  let toastTimer = null;

  // Memory Card persistence & live HUD state
  const mcStore = new MemcardStorage();
  let activeMcSlot = 0;
  const lastMcGen = [0n, 0n];
  const mcCache = [null, null];
  const mcDirty = [false, false];
  let mcSaveTimer = null;
  let mcPillTimer = null;
  let mcFormatArmedSlot = -1;
  let mcFormatArmTimer = null;

  function showToast(msg, durationMs = 2600) {
    toastEl.textContent = msg;
    toastEl.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('visible'), durationMs);
  }

  function flashMcSavedPill(slot) {
    if (!pillMc) return;
    pillMc.textContent = `MC${slot + 1} Saved`;
    pillMc.classList.remove('hidden');
    clearTimeout(mcPillTimer);
    mcPillTimer = setTimeout(() => {
      pillMc.classList.add('hidden');
    }, 2400);
  }

  function disarmFormatConfirm() {
    mcFormatArmedSlot = -1;
    clearTimeout(mcFormatArmTimer);
    mcFormatArmTimer = null;
    if (btnMcFormat) {
      btnMcFormat.textContent = 'Format';
      btnMcFormat.classList.remove('confirm');
    }
  }

  function renderMemcardUi() {
    if (!mcSaveList) return;
    const parsedSlots = [
      mcCache[0] ? parseMemcard(mcCache[0]) : { formatted: true, usedBlocks: 0, freeBlocks: 15, saves: [] },
      mcCache[1] ? parseMemcard(mcCache[1]) : { formatted: true, usedBlocks: 0, freeBlocks: 15, saves: [] },
    ];

    for (let s = 0; s < 2; s++) {
      if (mcTabBtns[s]) {
        const isActive = s === activeMcSlot;
        mcTabBtns[s].classList.toggle('active', isActive);
        mcTabBtns[s].setAttribute('aria-selected', isActive ? 'true' : 'false');
      }
      if (mcTabCounts[s]) {
        mcTabCounts[s].textContent = parsedSlots[s].formatted
          ? `${parsedSlots[s].usedBlocks}/15`
          : 'UNFMT';
      }
    }

    const cur = parsedSlots[activeMcSlot];
    for (let i = 0; i < mcBlockSegs.length; i++) {
      mcBlockSegs[i].classList.toggle('used', cur.formatted && i < cur.usedBlocks);
    }
    if (mcUsageText) {
      mcUsageText.textContent = cur.formatted
        ? `${cur.usedBlocks} / 15 blocks`
        : 'Unformatted';
    }

    mcSaveList.textContent = '';
    if (!cur.formatted) {
      const el = document.createElement('div');
      el.className = 'mc-empty';
      el.textContent = 'Unformatted card — click Format to initialize';
      mcSaveList.appendChild(el);
      return;
    }

    if (cur.saves.length === 0) {
      const el = document.createElement('div');
      el.className = 'mc-empty';
      el.textContent = 'Empty Memory Card (15 blocks free)';
      mcSaveList.appendChild(el);
      return;
    }

    for (const save of cur.saves) {
      const item = document.createElement('div');
      item.className = 'mc-save-item';

      if (save.iconRgba) {
        const iconCanvas = document.createElement('canvas');
        iconCanvas.className = 'mc-icon';
        iconCanvas.width = 16;
        iconCanvas.height = 16;
        const ictx = iconCanvas.getContext('2d');
        if (ictx) {
          const img = ictx.createImageData(16, 16);
          img.data.set(save.iconRgba);
          ictx.putImageData(img, 0, 0);
        }
        item.appendChild(iconCanvas);
      }

      const meta = document.createElement('div');
      meta.className = 'mc-save-meta';

      const titleEl = document.createElement('div');
      titleEl.className = 'mc-save-title';
      titleEl.textContent = save.title;
      titleEl.title = save.title;

      const idEl = document.createElement('div');
      idEl.className = 'mc-save-id';
      idEl.textContent = save.filename;
      idEl.title = save.filename;

      meta.append(titleEl, idEl);

      const blkEl = document.createElement('span');
      blkEl.className = 'mc-save-blocks';
      blkEl.textContent = `${save.blocks} ${save.blocks === 1 ? 'blk' : 'blks'}`;

      item.append(meta, blkEl);
      mcSaveList.appendChild(item);
    }
  }

  async function flushMemcardsAsync() {
    clearTimeout(mcSaveTimer);
    mcSaveTimer = null;
    for (let slot = 0; slot < 2; slot++) {
      if (!mcDirty[slot] || !mcCache[slot]) continue;
      mcDirty[slot] = false;
      await mcStore.put(slot, mcCache[slot]);
    }
  }

  function pollMemcards(flushSync = false) {
    if (!psx || !psx.hasMemcardSupport()) return;
    let changed = false;
    for (let slot = 0; slot < 2; slot++) {
      const gen = psx.memcardGen(slot);
      if (gen !== lastMcGen[slot]) {
        lastMcGen[slot] = gen;
        mcCache[slot] = psx.copyMemcard(slot);
        mcDirty[slot] = true;
        changed = true;
        flashMcSavedPill(slot);
      }
    }
    if (changed) {
      renderMemcardUi();
    }
    if (flushSync) {
      clearTimeout(mcSaveTimer);
      mcSaveTimer = null;
      for (let slot = 0; slot < 2; slot++) {
        if (mcDirty[slot] && mcCache[slot]) {
          mcDirty[slot] = false;
          mcStore.putSync(slot, mcCache[slot]);
        }
      }
    } else if ((mcDirty[0] || mcDirty[1]) && !mcSaveTimer) {
      mcSaveTimer = setTimeout(() => {
        flushMemcardsAsync();
      }, 250);
    }
  }

  async function restoreMemcardsFromDb() {
    if (!psx || !psx.hasMemcardSupport()) return;
    const db = await mcStore.open();
    if (mcPersistBadge) {
      mcPersistBadge.textContent = db ? 'IndexedDB' : 'RAM Only';
    }
    for (let slot = 0; slot < 2; slot++) {
      const saved = await mcStore.get(slot);
      if (saved && saved.length === MEMCARD_SIZE) {
        psx.loadMemcard(slot, saved);
        mcCache[slot] = saved;
      } else {
        mcCache[slot] = psx.copyMemcard(slot);
      }
      lastMcGen[slot] = psx.memcardGen(slot);
      mcDirty[slot] = false;
    }
    renderMemcardUi();
  }

  async function importMemcardBytes(slot, bytes) {
    if (!psx || !psx.hasMemcardSupport()) {
      throw new Error('Memory Card API unavailable in loaded Wasm');
    }
    if (!bytes || bytes.length !== MEMCARD_SIZE) {
      throw new Error(
        `Memory Card must be 128 KiB (${MEMCARD_SIZE} bytes), got ${bytes ? bytes.length : 0} bytes`,
      );
    }
    psx.loadMemcard(slot, bytes);
    lastMcGen[slot] = psx.memcardGen(slot);
    mcCache[slot] = new Uint8Array(bytes);
    mcDirty[slot] = false;
    await mcStore.put(slot, mcCache[slot]);
    renderMemcardUi();
    return parseMemcard(mcCache[slot]);
  }

  function exportMemcardSlot(slot) {
    if (!psx || !psx.hasMemcardSupport()) return;
    const bytes = psx.copyMemcard(slot);
    mcCache[slot] = bytes;
    const filename = `bloodpsx-slot${slot + 1}.mcr`;
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    focusGameSurface();
    showToast(`Exported ${filename} (128 KiB)`);
  }

  async function formatMemcardSlot(slot) {
    if (!psx || !psx.hasMemcardSupport()) return;
    psx.formatMemcard(slot);
    lastMcGen[slot] = psx.memcardGen(slot);
    mcCache[slot] = psx.copyMemcard(slot);
    mcDirty[slot] = false;
    await mcStore.put(slot, mcCache[slot]);
    disarmFormatConfirm();
    renderMemcardUi();
    flashMcSavedPill(slot);
    focusGameSurface();
    showToast(`Formatted Memory Card ${slot + 1} (15 blocks free)`);
  }

  function setBanner(title, sub = '') {
    bannerText.textContent = title;
    bannerSub.textContent = sub;
    stageBanner.classList.remove('hidden');
  }

  function hideBanner() {
    stageBanner.classList.add('hidden');
  }

  function updatePowerLed(state) {
    powerLed.classList.remove('paused', 'error');
    if (state === 'paused') powerLed.classList.add('paused');
    if (state === 'error') powerLed.classList.add('error');
  }

  // Multi-gamepad (Port 1 & Port 2), DualShock Analog (0x73), and Dual-Motor Rumble state
  const slotPadIndex = [-1, -1];
  const slotPadId = [null, null];
  const slotPads = [null, null];
  const lastGuidePressed = [false, false];
  const lastPadInput = [
    { mask: 0, lx: 128, ly: 128, rx: 128, ry: 128, guidePressed: false },
    { mask: 0, lx: 128, ly: 128, rx: 128, ry: 128, guidePressed: false },
  ];
  const rumbleState = [
    { large: 0, small: 0, lastSentMs: 0, active: false },
    { large: 0, small: 0, lastSentMs: 0, active: false },
  ];
  let lastP2Connected = null;
  let lastP1AnalogUi = null;

  function safeGetGamepads() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    try {
      const pads = navigator.getGamepads();
      return pads ? Array.from(pads) : [];
    } catch (_) {
      return [];
    }
  }

  function sendGamepadRumble(gp, large, small) {
    if (!gp) return;
    const strong = Math.max(0, Math.min(1, large / 255));
    const weak = Math.max(0, Math.min(1, small / 255));
    const isZero = strong === 0 && weak === 0;
    try {
      const actuator = gp.vibrationActuator;
      if (actuator) {
        if (isZero) {
          if (typeof actuator.playEffect === 'function') {
            Promise.resolve(
              actuator.playEffect('dual-rumble', {
                startDelay: 0,
                duration: 0,
                strongMagnitude: 0,
                weakMagnitude: 0,
              }),
            ).catch(() => {});
          }
          if (typeof actuator.reset === 'function') {
            Promise.resolve(actuator.reset()).catch(() => {});
          }
        } else if (typeof actuator.playEffect === 'function') {
          Promise.resolve(
            actuator.playEffect('dual-rumble', {
              startDelay: 0,
              duration: RUMBLE_DURATION_MS,
              strongMagnitude: strong,
              weakMagnitude: weak,
            }),
          ).catch(() => {});
        }
        return;
      }
      // Legacy Safari / Firefox Gamepad Haptics fallback
      const legacy = gp.hapticActuators?.[0];
      if (legacy && typeof legacy.pulse === 'function') {
        const mag = Math.max(strong, weak);
        Promise.resolve(legacy.pulse(mag, isZero ? 0 : RUMBLE_DURATION_MS)).catch(() => {});
      }
    } catch (_) {
      // Ignore unsupported controller / browser haptic errors
    }
  }

  function refreshRumblePill() {
    if (!pillPad) return;
    pillPad.classList.toggle('rumbling', rumbleState[0].active || rumbleState[1].active);
  }

  function stopPortRumble(port, explicitPad = null) {
    const st = rumbleState[port];
    const gp = explicitPad || slotPads[port];
    const wasActive = st.active || st.large !== 0 || st.small !== 0;
    st.active = false;
    st.large = 0;
    st.small = 0;
    st.lastSentMs = 0;
    if (gp && (wasActive || explicitPad)) {
      sendGamepadRumble(gp, 0, 0);
    }
    refreshRumblePill();
  }

  function stopAllRumble() {
    stopPortRumble(0);
    stopPortRumble(1);
  }

  function updatePadPill() {
    if (!pillPad) return;
    const p1 = slotPads[0];
    const p2 = slotPads[1];
    let label = 'Keyboard';
    let tip = 'Keyboard controls active — connect a USB or Bluetooth gamepad for P1/P2';
    if (p1 && p2) {
      label = 'P1+P2 Pads';
      tip = `P1: ${p1.id}\nP2: ${p2.id}`;
    } else if (p1) {
      label = `P1 ${shortGamepadTag(p1.id)}`;
      tip = `P1: ${p1.id}`;
    } else if (p2) {
      label = `P2 ${shortGamepadTag(p2.id)}`;
      tip = `P2: ${p2.id}`;
    }
    if (pillPadText) {
      pillPadText.textContent = label;
    } else {
      pillPad.textContent = label;
    }
    pillPad.title = tip;
    pillPad.classList.toggle('good', Boolean(p1 || p2));
  }

  function updateAnalogUi() {
    if (!psx) return;
    const p1Analog = psx.getPadAnalog(0);
    if (p1Analog !== lastP1AnalogUi) {
      lastP1AnalogUi = p1Analog;
      if (btnAnalog) {
        btnAnalog.classList.toggle('analog-on', p1Analog);
        btnAnalog.setAttribute('aria-pressed', p1Analog ? 'true' : 'false');
      }
      if (pillPad) {
        pillPad.classList.toggle('analog-on', p1Analog);
      }
    }
  }

  function toggleAnalogMode(port = 0) {
    if (!psx || !psx.hasGamepadSupport()) return false;
    const cur = psx.getPadAnalog(port);
    const next = !cur;
    psx.setPadAnalog(port, next);
    const actual = psx.getPadAnalog(port);
    lastP1AnalogUi = null;
    updateAnalogUi();
    if (actual === cur) {
      showToast('Analog mode locked by game', 1800);
    } else if (port === 0) {
      showToast(actual ? 'DualShock Analog ON (0x73)' : 'Digital Pad Mode (0x41)', 1600);
    } else {
      showToast(actual ? 'P2 DualShock Analog ON (0x73)' : 'P2 Digital Pad Mode (0x41)', 1600);
    }
    return actual;
  }

  function syncGamepadSlots(eventPad = null, disconnectedPad = null) {
    if (disconnectedPad) {
      for (let s = 0; s < 2; s++) {
        if (slotPadIndex[s] === disconnectedPad.index) {
          stopPortRumble(s, disconnectedPad);
        }
      }
    }

    const liveByIndex = new Map();
    const rawPads = safeGetGamepads();
    for (let i = 0; i < rawPads.length; i++) {
      const gp = rawPads[i];
      if (!gp || !gp.connected) continue;
      const idx = typeof gp.index === 'number' ? gp.index : i;
      if (disconnectedPad && idx === disconnectedPad.index) continue;
      liveByIndex.set(idx, gp);
    }
    if (eventPad && eventPad.connected) {
      const idx = typeof eventPad.index === 'number' ? eventPad.index : 0;
      if (!liveByIndex.has(idx)) {
        liveByIndex.set(idx, eventPad);
      }
    }

    const disconnectedMsgs = [];
    const connectedMsgs = [];

    // Revalidate existing slot assignments
    for (let s = 0; s < 2; s++) {
      const curIdx = slotPadIndex[s];
      if (curIdx !== -1) {
        const live = liveByIndex.get(curIdx);
        if (live && live.connected) {
          slotPads[s] = live;
        } else {
          const oldId = slotPadId[s];
          stopPortRumble(s, slotPads[s]);
          slotPadIndex[s] = -1;
          slotPadId[s] = null;
          slotPads[s] = null;
          lastGuidePressed[s] = false;
          if (oldId) {
            disconnectedMsgs.push(`P${s + 1} Disconnected: ${cleanGamepadName(oldId)}`);
          }
        }
      }
    }

    // Assign any newly connected pads to free slots (Port 0 first, then Port 1)
    const liveSorted = Array.from(liveByIndex.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, gp]) => gp);

    for (const gp of liveSorted) {
      const idx = typeof gp.index === 'number' ? gp.index : 0;
      if (slotPadIndex[0] === idx || slotPadIndex[1] === idx) continue;
      let targetSlot = -1;
      if (slotPadIndex[0] === -1) targetSlot = 0;
      else if (slotPadIndex[1] === -1) targetSlot = 1;
      if (targetSlot === -1) break;

      slotPadIndex[targetSlot] = idx;
      slotPadId[targetSlot] = gp.id || `Gamepad ${idx + 1}`;
      slotPads[targetSlot] = gp;
      lastGuidePressed[targetSlot] = false;
      connectedMsgs.push(`P${targetSlot + 1} Connected: ${cleanGamepadName(slotPadId[targetSlot])}`);
    }

    const p2Connected = slotPads[1] !== null;
    if (psx && psx.hasGamepadSupport() && p2Connected !== lastP2Connected) {
      lastP2Connected = p2Connected;
      psx.setPadConnected(1, p2Connected);
      if (!p2Connected) {
        psx.setButtons(1, 0);
        psx.setSticks(1, 128, 128, 128, 128);
      }
    }

    updatePadPill();

    if (connectedMsgs.length > 0) {
      showToast(connectedMsgs.join(' · '), 2800);
    } else if (disconnectedMsgs.length > 0) {
      showToast(disconnectedMsgs.join(' · '), 2400);
    }
  }

  function pollGamepads() {
    syncGamepadSlots();
    const p1Analog = psx ? psx.getPadAnalog(0) : false;
    const p2Analog = psx ? psx.getPadAnalog(1) : false;

    const p1 = readGamepadInput(slotPads[0], p1Analog);
    const p2 = readGamepadInput(slotPads[1], p2Analog);

    // Rising-edge Guide / PS / Xbox button toggles DualShock Analog on that port
    if (psx && psx.hasGamepadSupport()) {
      if (p1.guidePressed && !lastGuidePressed[0]) {
        toggleAnalogMode(0);
      }
      if (slotPads[1] && p2.guidePressed && !lastGuidePressed[1]) {
        toggleAnalogMode(1);
      }
    }
    lastGuidePressed[0] = p1.guidePressed;
    lastGuidePressed[1] = p2.guidePressed;

    lastPadInput[0] = p1;
    lastPadInput[1] = p2;
    updateAnalogUi();
    return { p1, p2, p1Analog, p2Analog };
  }

  function updateGamepadRumble(nowMs) {
    if (!psx || !psx.hasGamepadSupport()) return;
    for (let port = 0; port < 2; port++) {
      const r = psx.getPadRumble(port);
      const large = (r >>> 8) & 0xff;
      const small = r & 0xff;
      const st = rumbleState[port];
      const gp = slotPads[port];
      const isActive = large > 0 || small > 0;

      if (!isActive) {
        if (st.active || st.large !== 0 || st.small !== 0) {
          st.active = false;
          st.large = 0;
          st.small = 0;
          st.lastSentMs = nowMs;
          if (gp) sendGamepadRumble(gp, 0, 0);
        }
      } else {
        const changed = large !== st.large || small !== st.small;
        const due = !st.active || (nowMs - st.lastSentMs >= RUMBLE_RETRIGGER_MS);
        if (changed || due) {
          st.active = true;
          st.large = large;
          st.small = small;
          st.lastSentMs = nowMs;
          if (gp) sendGamepadRumble(gp, large, small);
        }
      }
    }
    refreshRumblePill();
  }

  function updatePadIndicators(mask) {
    if (mask === lastMask) return;
    lastMask = mask;
    for (const [bit, el] of padEls) {
      el.classList.toggle('pressed', (mask & bit) !== 0);
    }
  }

  function drawFrame() {
    const { width, height, pixels } = psx.copyFramebuffer();
    if (width !== fbImgW || height !== fbImgH || !fbImg) {
      canvas.width = width;
      canvas.height = height;
      fbImg = ctx.createImageData(width, height);
      fbImgW = width;
      fbImgH = height;
      pillRes.textContent = `${width}\u00D7${height}`;
    }
    if (pixels.length === fbImg.data.length) {
      fbImg.data.set(pixels);
      ctx.putImageData(fbImg, 0, 0);
    }
  }

  function updateInspector() {
    if (!inspectorOpen || !psx) return;
    const info = psx.inspect();
    const aStats = audio.getStats();

    mFps.textContent = currentFps ? `${currentFps}` : '--';
    mMs.textContent = smoothStepMs ? `${smoothStepMs.toFixed(1)}` : '--';
    mFrames.textContent = info.frameCount.toString();
    mAudio.textContent = `${aStats.bufferPct}%`;
    inspAudioMode.textContent = `SPU ${Math.round(aStats.sampleRate / 1000 * 10) / 10} kHz (${aStats.mode})`;

    rPc.textContent = hex32(info.pc);
    rSp.textContent = hex32(info.gprs[29]);
    rGp.textContent = hex32(info.gprs[28]);
    rSr.textContent = hex32(info.sr);
    rCause.textContent = hex32(info.cause);
    rCycles.textContent = info.cycles.toString();

    if (showAllGprs) {
      for (let i = 0; i < 32; i++) {
        gprValEls[i].textContent = (info.gprs[i] >>> 0).toString(16).padStart(8, '0').toUpperCase();
      }
    }

    gpuStatBadge.textContent = `STAT ${hex32(info.gpuStat)}`;
    gRes.textContent = `${info.fbWidth}\u00D7${info.fbHeight}`;
    const j = info.json;
    if (j && j.draw_area) {
      gArea.textContent = `(${j.draw_area[0]},${j.draw_area[1]})-(${j.draw_area[2]},${j.draw_area[3]})`;
    } else if (j && typeof j.draw_x1 === 'number') {
      gArea.textContent = `(${j.draw_x1},${j.draw_y1})-(${j.draw_x2},${j.draw_y2})`;
    }
    if (j && typeof j.disp_x === 'number') {
      gDisp.textContent = `${j.disp_x}, ${j.disp_y}`;
    } else {
      gDisp.textContent = `${info.gpuStat & 0x3ff}, ${(info.gpuStat >>> 10) & 0x1ff}`;
    }
    gTexpage.textContent = hex16(info.gpuStat & 0x07ff);

    // Refresh 1024x512 VRAM preview at ~10 Hz when inspector is visible
    vramTick++;
    if (vramTick % 6 === 0) {
      const vram = psx.copyVram();
      if (vram.length === vramImg.data.length) {
        vramImg.data.set(vram);
        vramCtx.putImageData(vramImg, 0, 0);
      }
    }

    const tty = psx.copyTty();
    if (tty !== lastTtyText) {
      lastTtyText = tty;
      ttyConsole.textContent = tty;
      ttyConsole.scrollTop = ttyConsole.scrollHeight;
    }
  }

  function loop(ts) {
    requestAnimationFrame(loop);
    if (!psx) return;

    const gpState = pollGamepads();
    const mask = (keyMask | latchedKeyMask | gpState.p1.mask | pointerMask) & 0xffff;
    updatePadIndicators(mask);

    if (paused || loadingMedia || hiddenPaused || document.hidden) {
      stopAllRumble();
      lastRafTs = 0;
      accumMs = 0;
      return;
    }

    if (!lastRafTs) {
      lastRafTs = ts;
      return;
    }
    const rawDt = ts - lastRafTs;
    lastRafTs = ts;
    if (rawDt <= 0) return;

    const isPal = ((psx.e.bloodpsx_gpu_stat(psx.handle) >>> 0) & (1 << 20)) !== 0;
    const baseFrameMs = isPal ? PAL_FRAME_MS : NTSC_FRAME_MS;

    // Gentle audio-crystal master-clock feedback: nudges frame interval by up to ±0.4%
    // so video pacing locks to the host AudioContext crystal with zero long-term A/V drift.
    let targetFrameMs = baseFrameMs;
    if (audio.ready && !audio.backgroundPaused && !audio.priming && audio.ctx && audio.ctx.state === 'running') {
      const bufErr = (audio.bufferedFrames - TARGET_LEAD_FRAMES) / TARGET_LEAD_FRAMES;
      const clampedErr = bufErr < -1 ? -1 : (bufErr > 1 ? 1 : bufErr);
      targetFrameMs = baseFrameMs * (1 + clampedErr * AUDIO_SYNC_PULL);
    }

    const dt = Math.min(rawDt, MAX_DT_MS);
    accumMs = Math.min(accumMs + dt, targetFrameMs * MAX_STEPS_PER_RAF);

    const rafWorkStart = performance.now();
    let stepped = false;
    let steps = 0;
    while (accumMs >= targetFrameMs - FRAME_SNAP_TOLERANCE_MS && steps < MAX_STEPS_PER_RAF) {
      accumMs -= targetFrameMs;
      const frameMask = (keyMask | latchedKeyMask | gpState.p1.mask | pointerMask) & 0xffff;
      psx.setButtons(0, frameMask);
      psx.setSticks(0, gpState.p1.lx, gpState.p1.ly, gpState.p1.rx, gpState.p1.ry);
      if (slotPads[1]) {
        psx.setButtons(1, gpState.p2.mask);
        psx.setSticks(1, gpState.p2.lx, gpState.p2.ly, gpState.p2.rx, gpState.p2.ry);
      }
      const t0 = performance.now();
      psx.stepFrame();
      latchedKeyMask = 0;
      const stepMs = performance.now() - t0;
      smoothStepMs = smoothStepMs ? smoothStepMs * 0.85 + stepMs * 0.15 : stepMs;

      const pcm = psx.copyAudio();
      if (pcm.length > 0) {
        audio.pushSamples(pcm);
      }
      stepped = true;
      steps++;
      fpsFrames++;

      // Anti-death-spiral guard: if a heavy 3D frame already consumed a full frame budget,
      // present this video frame immediately instead of compounding into a multi-frame stall.
      if (performance.now() - rafWorkStart >= baseFrameMs * 1.1) {
        if (accumMs > targetFrameMs * 0.5) {
          accumMs = targetFrameMs * 0.5;
        }
        break;
      }
    }

    if (stepped) {
      updateAnalogUi();
      updateGamepadRumble(ts);
      drawFrame();
      pollMemcards(false);
      updateInspector();
    }

    if (ts - fpsTimer >= 500) {
      currentFps = Math.round((fpsFrames * 1000) / (ts - fpsTimer));
      fpsFrames = 0;
      fpsTimer = ts;
      pillFps.textContent = `${currentFps} FPS`;
    }
  }

  async function bootDemo() {
    if (!psx) return;
    setBanner('Booting 3D PSX Homebrew Demo...', 'Fetching ./demo.exe');
    try {
      const res = await fetch('./demo.exe');
      if (!res.ok) {
        throw new Error(`./demo.exe not found (HTTP ${res.status})`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      stopAllRumble();
      audio.reset();
      psx.reset();
      psx.loadExe(bytes);
      lastMediaType = 'exe';
      lastMediaBytes = bytes;
      lastMediaName = '3D Homebrew Demo (demo.exe)';
      mediaLabel.textContent = lastMediaName;
      paused = false;
      btnPause.textContent = 'Pause';
      btnPause.classList.remove('active');
      lastRafTs = performance.now();
      accumMs = 0;
      if (!hiddenPaused && !document.hidden) {
        audio.resumeSmooth();
      }
      updatePowerLed('on');
      lastP1AnalogUi = null;
      updateAnalogUi();
      hideBanner();
      drawFrame();
      focusGameSurface();
      showToast('Booted 3D PSX Homebrew Demo');
    } catch (err) {
      updatePowerLed('error');
      setBanner('Demo unavailable', String(err.message || err));
    }
  }

  async function handleFileList(fileList, forcedKind = null) {
    if (!psx || !fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    // Hot-swap PS1 Memory Cards (.mcr / .mcd / .srm) without interrupting or resetting gameplay
    const isForcedMc = forcedKind === 'mc1' || forcedKind === 'mc2';
    const mcFile = isForcedMc
      ? files[0]
      : (files.length === 1 && /\.(mcr|mcd|srm)$/i.test(files[0].name) ? files[0] : null);
    if (mcFile) {
      const targetSlot = forcedKind === 'mc2' ? 1 : 0;
      try {
        const bytes = new Uint8Array(await mcFile.arrayBuffer());
        const parsed = await importMemcardBytes(targetSlot, bytes);
        activeMcSlot = targetSlot;
        renderMemcardUi();
        const saveWord = parsed.saves.length === 1 ? 'save' : 'saves';
        showToast(`Loaded Memory Card ${targetSlot + 1} (${parsed.saves.length} ${saveWord})`, 3000);
      } catch (err) {
        showToast(`Memory Card error: ${err.message || err}`, 3800);
        console.error('[bloodpsx] memcard load error:', err);
      }
      focusGameSurface();
      return;
    }

    loadGeneration++;
    if (loadingMedia) {
      queuedLoad = { files, forcedKind };
      return;
    }
    const myGen = loadGeneration;
    audio.unlock();

    // Prioritize .chd, then .bin/.iso/.img/.exe (when .cue + .bin are dropped together)
    const primary =
      files.find((f) => /\.chd$/i.test(f.name)) ||
      files.find((f) => /\.(bin|iso|img|exe|ps-exe)$/i.test(f.name)) ||
      files[0];
    const cueFile = files.find((f) => /\.cue$/i.test(f.name)) || null;

    const name = primary.name;
    const lower = name.toLowerCase();
    loadingMedia = true;
    stopAllRumble();
    audio.suspendSmooth();
    lastRafTs = 0;
    accumMs = 0;
    setBanner(`Loading ${name}...`, `${(primary.size / (1024 * 1024)).toFixed(2)} MiB`);

    try {
      // Peek first 8 bytes via slice() so large .chd files never buffer fully in JS RAM
      const headBytes = new Uint8Array(
        await primary.slice(0, Math.min(8, primary.size)).arrayBuffer(),
      );
      const looksLikeChd =
        forcedKind !== 'bios' && (lower.endsWith('.chd') || isChdMagic(headBytes));

      if (looksLikeChd) {
        const chd = await openChd(primary);
        const info = chd.getInfo();
        const codecList = info.codecs.join(', ');
        const totalMiB = ((info.totalFrames * info.sectorSize) / (1024 * 1024)).toFixed(1);
        const trackWord = info.trackCount === 1 ? 'track' : 'tracks';
        const summary = `CHD v${info.version} · ${codecList} · ${info.trackCount} ${trackWord} (${totalMiB} MiB raw)`;

        setBanner(`Loading CHD (0%)...`, summary);
        audio.reset();
        psx.reset();

        const totalBytes = info.totalFrames * info.sectorSize;
        let cancelled = false;
        await psx.loadDiscStream(totalBytes, async (writeChunk) => {
          const res = await chd.extractRawDiscToSink(
            async (chunk, byteOffset) => {
              await writeChunk(chunk, byteOffset);
            },
            (done, total) => {
              const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;
              bannerText.textContent = `Loading CHD (${pct}%)...`;
              bannerSub.textContent = `${summary} · ${done}/${total} sectors`;
            },
            { shouldCancel: () => myGen !== loadGeneration },
          );
          if (res?.cancelled) cancelled = true;
        });
        if (cancelled || myGen !== loadGeneration) return;

        const cueText = chd.generateCue(name.replace(/\.chd$/i, '.bin'));
        psx.loadCue(cueText);

        lastMediaType = 'disc';
        lastMediaBytes = null;
        lastMediaName = `${name} (${info.trackCount} ${trackWord}, ${codecList})`;
        mediaLabel.textContent = `CHD: ${name}`;
        paused = false;
        btnPause.textContent = 'Pause';
        btnPause.classList.remove('active');
        lastRafTs = performance.now();
        accumMs = 0;
        if (!hiddenPaused && !document.hidden) {
          audio.resumeSmooth();
        }
        updatePowerLed('on');
        hideBanner();
        drawFrame();
        focusGameSurface();
        console.info(`[bloodpsx] Mounted ${name}: ${summary}`);
        showToast(`Mounted CHD: ${name} (${info.trackCount} ${trackWord}, ${codecList})`, 3600);
        return;
      }

      const bytes = new Uint8Array(await primary.arrayBuffer());

      // Detect BIOS vs PS-X EXE vs CD-ROM disc image
      const looksLikeBios =
        forcedKind === 'bios' ||
        (bytes.length === 524288 && !isPsxExeBytes(bytes) && !hasRawCdSyncHeader(bytes));

      if (looksLikeBios) {
        psx.loadBios(bytes);
        loadedBiosName = name;
        pillBios.textContent = name.toLowerCase().includes('openbios') ? 'OpenBIOS' : 'Custom BIOS';
        pillBios.classList.add('good');
        if (lastMediaType === 'exe' && lastMediaBytes) {
          psx.reset();
          psx.loadExe(lastMediaBytes);
          showToast(`Loaded BIOS ${name} + rebooted ${lastMediaName}`);
        } else if (lastMediaType === 'disc') {
          psx.reset();
          showToast(`Loaded BIOS ${name} + rebooted disc`);
        } else {
          psx.reset();
          lastMediaType = 'bios';
          mediaLabel.textContent = `BIOS: ${name}`;
          showToast(`Loaded BIOS ${name}`);
        }
        if (!paused && !hiddenPaused && !document.hidden) {
          lastRafTs = performance.now();
          accumMs = 0;
          audio.resumeSmooth();
        }
        hideBanner();
        drawFrame();
        focusGameSurface();
        return;
      }

      if (isPsxExeBytes(bytes) || lower.endsWith('.exe') || lower.endsWith('.ps-exe')) {
        audio.reset();
        psx.reset();
        psx.loadExe(bytes);
        lastMediaType = 'exe';
        lastMediaBytes = bytes;
        lastMediaName = name;
        mediaLabel.textContent = name;
        paused = false;
        btnPause.textContent = 'Pause';
        btnPause.classList.remove('active');
        lastRafTs = performance.now();
        accumMs = 0;
        if (!hiddenPaused && !document.hidden) {
          audio.resumeSmooth();
        }
        updatePowerLed('on');
        hideBanner();
        drawFrame();
        focusGameSurface();
        showToast(`Loaded PS-X EXE: ${name}`);
        return;
      }

      // Disc image (.bin / .iso / .img)
      audio.reset();
      psx.reset();
      psx.loadDiscChunked(bytes, (loaded, total) => {
        const pct = Math.round((loaded / total) * 100);
        bannerSub.textContent = `Streaming disc to Wasm... ${pct}%`;
      });
      if (cueFile) {
        try {
          const cueText = await cueFile.text();
          psx.loadCue(cueText);
        } catch (_) {}
      }
      lastMediaType = 'disc';
      lastMediaBytes = null; // keep GC clean for large CDs
      lastMediaName = name;
      mediaLabel.textContent = `Disc: ${name}`;
      paused = false;
      btnPause.textContent = 'Pause';
      btnPause.classList.remove('active');
      lastRafTs = performance.now();
      accumMs = 0;
      if (!hiddenPaused && !document.hidden) {
        audio.resumeSmooth();
      }
      updatePowerLed('on');
      lastP1AnalogUi = null;
      updateAnalogUi();
      hideBanner();
      drawFrame();
      focusGameSurface();
      showToast(`Mounted disc image: ${name}`);
    } catch (err) {
      updatePowerLed('error');
      hideBanner();
      showToast(`Load error: ${err.message || err}`, 4000);
      console.error('[bloodpsx] load error:', err);
    } finally {
      loadingMedia = false;
      if (queuedLoad) {
        const next = queuedLoad;
        queuedLoad = null;
        handleFileList(next.files, next.forcedKind);
      }
    }
  }

  // Toolbar actions (always return focus to the game surface so Safari/browser
  // toolbar buttons & hidden file inputs never swallow Enter/Space/Arrow/game keys)
  btnLoadExe.addEventListener('click', () => { audio.unlock(); btnLoadExe.blur(); fileMedia.click(); });
  btnLoadBios.addEventListener('click', () => { audio.unlock(); btnLoadBios.blur(); fileBios.click(); });
  fileMedia.addEventListener('change', (ev) => {
    ev.target.blur();
    focusGameSurface();
    handleFileList(ev.target.files);
    ev.target.value = '';
  });
  fileBios.addEventListener('change', (ev) => {
    ev.target.blur();
    focusGameSurface();
    handleFileList(ev.target.files, 'bios');
    ev.target.value = '';
  });
  if (fileMemcard) {
    fileMemcard.addEventListener('change', (ev) => {
      ev.target.blur();
      focusGameSurface();
      handleFileList(ev.target.files, activeMcSlot === 1 ? 'mc2' : 'mc1');
      ev.target.value = '';
    });
  }

  for (let s = 0; s < 2; s++) {
    if (!mcTabBtns[s]) continue;
    mcTabBtns[s].addEventListener('click', () => {
      activeMcSlot = s;
      disarmFormatConfirm();
      renderMemcardUi();
      focusGameSurface();
    });
  }

  if (btnMcImport) {
    btnMcImport.addEventListener('click', () => {
      audio.unlock();
      disarmFormatConfirm();
      btnMcImport.blur();
      fileMemcard?.click();
    });
  }

  if (btnMcExport) {
    btnMcExport.addEventListener('click', () => {
      audio.unlock();
      disarmFormatConfirm();
      exportMemcardSlot(activeMcSlot);
    });
  }

  if (btnMcFormat) {
    btnMcFormat.addEventListener('click', () => {
      audio.unlock();
      if (mcFormatArmedSlot === activeMcSlot) {
        formatMemcardSlot(activeMcSlot);
      } else {
        mcFormatArmedSlot = activeMcSlot;
        btnMcFormat.textContent = 'Confirm?';
        btnMcFormat.classList.add('confirm');
        clearTimeout(mcFormatArmTimer);
        mcFormatArmTimer = setTimeout(() => disarmFormatConfirm(), 4000);
        focusGameSurface();
        showToast(`Click Confirm? to format Memory Card ${activeMcSlot + 1}`, 3500);
      }
    });
  }
  btnDemo.addEventListener('click', () => { audio.unlock(); focusGameSurface(); bootDemo(); });

  if (btnAnalog) {
    btnAnalog.addEventListener('click', () => {
      audio.unlock();
      toggleAnalogMode(0);
      focusGameSurface();
    });
  }

  window.addEventListener('gamepadconnected', (ev) => {
    syncGamepadSlots(ev.gamepad || null, null);
  });

  window.addEventListener('gamepaddisconnected', (ev) => {
    syncGamepadSlots(null, ev.gamepad || null);
  });

  btnPause.addEventListener('click', () => {
    paused = !paused;
    btnPause.textContent = paused ? 'Resume' : 'Pause';
    btnPause.classList.toggle('active', paused);
    updatePowerLed(paused ? 'paused' : 'on');
    if (paused) {
      stopAllRumble();
      lastRafTs = 0;
      accumMs = 0;
      audio.suspendSmooth();
    } else if (!hiddenPaused && !document.hidden) {
      lastRafTs = performance.now();
      accumMs = 0;
      fpsFrames = 0;
      fpsTimer = performance.now();
      audio.resumeSmooth();
    }
    focusGameSurface();
    showToast(paused ? 'Paused' : 'Resumed', 1200);
  });

  btnReset.addEventListener('click', () => {
    if (!psx) return;
    stopAllRumble();
    audio.reset();
    psx.reset();
    if (lastMediaType === 'exe' && lastMediaBytes) {
      psx.loadExe(lastMediaBytes);
    }
    lastRafTs = performance.now();
    accumMs = 0;
    lastP1AnalogUi = null;
    updateAnalogUi();
    drawFrame();
    focusGameSurface();
    showToast('PS1 Reset', 1200);
  });

  btnCrt.addEventListener('click', () => {
    const on = stageWrap.classList.toggle('crt-on');
    btnCrt.classList.toggle('active', on);
    btnCrt.textContent = on ? 'CRT' : 'Pixel';
    focusGameSurface();
    showToast(on ? 'CRT scanlines enabled' : 'Sharp pixel-perfect mode', 1400);
  });

  btnAspect.addEventListener('click', () => {
    const locked = stageWrap.classList.toggle('aspect-4-3');
    btnAspect.classList.toggle('active', locked);
    btnAspect.textContent = locked ? '4:3' : 'Fill';
    focusGameSurface();
  });

  btnFullscreen.addEventListener('click', () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
    } else {
      (stageWrap.requestFullscreen || stageWrap.webkitRequestFullscreen)?.call(stageWrap)?.catch?.(() => {});
    }
    focusGameSurface();
  });

  btnAudio.addEventListener('click', () => {
    audio.unlock();
    const nextMuted = !audio.muted;
    audio.setMuted(nextMuted);
    btnAudio.classList.toggle('off', nextMuted);
    btnAudio.textContent = nextMuted ? 'Muted' : 'Audio';
    focusGameSurface();
  });

  volumeSlider.addEventListener('input', (ev) => {
    audio.unlock();
    const v = Number(ev.target.value) / 100;
    audio.setVolume(v);
    btnAudio.classList.toggle('off', audio.muted || v === 0);
    btnAudio.textContent = audio.muted || v === 0 ? 'Muted' : 'Audio';
  });
  volumeSlider.addEventListener('change', () => focusGameSurface());
  volumeSlider.addEventListener('pointerup', () => focusGameSurface());

  function toggleInspector(forceState) {
    inspectorOpen = typeof forceState === 'boolean' ? forceState : !inspectorOpen;
    workspace.classList.toggle('inspector-open', inspectorOpen);
    btnInspector.classList.toggle('active', inspectorOpen);
    if (inspectorOpen && psx) {
      vramTick = 5; // refresh VRAM on next tick immediately
      renderMemcardUi();
      updateInspector();
    }
  }

  btnInspector.addEventListener('click', () => { toggleInspector(); focusGameSurface(); });
  btnToggleGprs.addEventListener('click', () => {
    showAllGprs = !showAllGprs;
    gprGrid.classList.toggle('hidden', !showAllGprs);
    btnToggleGprs.textContent = showAllGprs ? 'Hide GPRs' : 'All 32 GPRs';
    if (showAllGprs) updateInspector();
    focusGameSurface();
  });
  btnClearTty.addEventListener('click', () => {
    if (!psx) return;
    psx.clearTty();
    lastTtyText = '';
    ttyConsole.textContent = '';
    focusGameSurface();
  });

  stageWrap.addEventListener('pointerdown', () => {
    audio.unlock();
    focusGameSurface();
  });

  // Keyboard bindings (capture phase so focused toolbar buttons / file inputs / range sliders
  // in Safari & Chromium can never swallow or hijack Enter/Space/Arrow/game keys)
  function isEditableTextTarget(target) {
    if (!target) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const t = (target.type || 'text').toLowerCase();
      return !['file', 'range', 'button', 'submit', 'reset', 'checkbox', 'radio'].includes(t);
    }
    return false;
  }

  window.addEventListener('keydown', (ev) => {
    if (isEditableTextTarget(ev.target)) return;
    audio.unlock();

    if (ev.code === 'Tab') {
      ev.preventDefault();
      toggleInspector();
      return;
    }
    if (ev.code === 'KeyP' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      btnPause.click();
      return;
    }
    if (ev.code === 'KeyM' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      btnAudio.click();
      return;
    }
    if (ev.code === 'KeyF' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      btnFullscreen.click();
      return;
    }
    if (ev.code === 'F2' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      toggleAnalogMode(0);
      focusGameSurface();
      return;
    }

    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

    const resolved = resolveKeyButton(ev);
    if (resolved) {
      ev.preventDefault();
      if (document.activeElement && document.activeElement !== canvas && document.activeElement !== document.body) {
        focusGameSurface();
      }
      pressedKeys.set(resolved.id, resolved.bit);
      recomputeKeyMask();
      latchedKeyMask |= resolved.bit;
      updatePadIndicators((keyMask | latchedKeyMask | pointerMask) & 0xffff);
    }
  }, true);

  window.addEventListener('keyup', (ev) => {
    const resolved = resolveKeyButton(ev);
    if (resolved) {
      ev.preventDefault();
      pressedKeys.delete(resolved.id);
      if (ev.code) pressedKeys.delete(ev.code);
      if (ev.key) pressedKeys.delete('key:' + ev.key.toLowerCase());
      recomputeKeyMask();
      updatePadIndicators((keyMask | latchedKeyMask | pointerMask) & 0xffff);
    }
  }, true);

  window.addEventListener('blur', () => {
    pressedKeys.clear();
    keyMask = 0;
    latchedKeyMask = 0;
    pointerMask = 0;
  });

  // Cleanly pause emulation & fade/suspend WebAudio when tab is backgrounded,
  // and reset timing + audio queue with smooth fade-in when foregrounded again.
  function handleVisibilityChange() {
    if (document.hidden) {
      hiddenPaused = true;
      stopAllRumble();
      pressedKeys.clear();
      keyMask = 0;
      latchedKeyMask = 0;
      pointerMask = 0;
      lastRafTs = 0;
      accumMs = 0;
      audio.suspendSmooth();
    } else {
      hiddenPaused = false;
      const now = performance.now();
      lastRafTs = now;
      accumMs = 0;
      fpsFrames = 0;
      fpsTimer = now;
      if (!paused) {
        audio.resumeSmooth();
      }
    }
  }
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', () => { stopAllRumble(); pollMemcards(true); });
  window.addEventListener('beforeunload', () => { stopAllRumble(); pollMemcards(true); });

  // Unlock WebAudio on pointer interaction until running
  const onPointerUnlock = () => {
    audio.unlock();
    if (audio.ctx && audio.ctx.state === 'running') {
      window.removeEventListener('pointerdown', onPointerUnlock);
    }
  };
  window.addEventListener('pointerdown', onPointerUnlock);

  // Global Drag & Drop
  let dragDepth = 0;
  window.addEventListener('dragenter', (ev) => {
    ev.preventDefault();
    dragDepth++;
    dropOverlay.classList.add('active');
  });
  window.addEventListener('dragover', (ev) => {
    ev.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.remove('active');
  });
  window.addEventListener('drop', (ev) => {
    ev.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove('active');
    if (ev.dataTransfer?.files?.length) {
      handleFileList(ev.dataTransfer.files);
    }
  });

  // Boot Wasm + optional OpenBIOS + bundled 3D homebrew demo
  (async () => {
    try {
      setBanner('Compiling bloodpsx.wasm...', 'Pure Blood · caps: [] · 0 Wasm imports');
      psx = await BloodPsxWasm.load('./bloodpsx.wasm');

      // Expose controller for diagnostics / automated testing
      window.__bloodpsx = {
        psx,
        audio,
        toggleInspector,
        setCrt: (on) => {
          stageWrap.classList.toggle('crt-on', Boolean(on));
          btnCrt.classList.toggle('active', Boolean(on));
          btnCrt.textContent = on ? 'CRT' : 'Pixel';
        },
        bootDemo,
        inspect: () => psx.inspect(),
        getInputMask: () => (keyMask | latchedKeyMask | lastPadInput[0].mask | pointerMask) & 0xffff,
        toggleAnalog: (port = 0) => toggleAnalogMode(port),
        setPadAnalog: (port, enabled) => {
          psx.setPadAnalog(port, Boolean(enabled));
          lastP1AnalogUi = null;
          updateAnalogUi();
        },
        getGamepadStatus: () => ({
          slots: [
            slotPads[0] ? { index: slotPadIndex[0], id: slotPadId[0] } : null,
            slotPads[1] ? { index: slotPadIndex[1], id: slotPadId[1] } : null,
          ],
          p1: {
            mask: (keyMask | latchedKeyMask | lastPadInput[0].mask | pointerMask) & 0xffff,
            gpMask: lastPadInput[0].mask,
            lx: lastPadInput[0].lx,
            ly: lastPadInput[0].ly,
            rx: lastPadInput[0].rx,
            ry: lastPadInput[0].ry,
            analog: psx.getPadAnalog(0),
            rumble: psx.getPadRumble(0),
          },
          p2: {
            connected: slotPads[1] !== null,
            mask: lastPadInput[1].mask,
            lx: lastPadInput[1].lx,
            ly: lastPadInput[1].ly,
            rx: lastPadInput[1].rx,
            ry: lastPadInput[1].ry,
            analog: psx.getPadAnalog(1),
            rumble: psx.getPadRumble(1),
          },
        }),
        parseMemcard,
        importMemcard: (slot, bytes) => importMemcardBytes(slot, bytes),
        formatMemcard: (slot) => formatMemcardSlot(slot),
        flushMemcards: () => flushMemcardsAsync(),
        getMemcardStatus: () => ({
          activeSlot: activeMcSlot,
          gen: [psx.memcardGen(0), psx.memcardGen(1)],
          slots: [
            parseMemcard(psx.copyMemcard(0)),
            parseMemcard(psx.copyMemcard(1)),
          ],
        }),
      };

      // Restore persisted Memory Cards from IndexedDB BEFORE booting BIOS/demo/games
      await restoreMemcardsFromDb();

      // Optional open-source OpenBIOS if deployed alongside web/
      try {
        const biosRes = await fetch('./openbios.bin');
        if (biosRes.ok) {
          const biosBytes = new Uint8Array(await biosRes.arrayBuffer());
          if (biosBytes.length === 524288) {
            psx.loadBios(biosBytes);
            loadedBiosName = 'openbios.bin';
            pillBios.textContent = 'OpenBIOS';
            pillBios.classList.add('good');
          }
        }
      } catch (_) {}

      await bootDemo();
      const params = new URLSearchParams(window.location.search);
      if (params.get('inspector') === '1') {
        toggleInspector(true);
      }
      if (params.get('crt') === '0') {
        stageWrap.classList.remove('crt-on');
        btnCrt.classList.remove('active');
        btnCrt.textContent = 'Pixel';
      }
      requestAnimationFrame(loop);
    } catch (err) {
      updatePowerLed('error');
      setBanner('Failed to initialize bloodpsx.wasm', String(err.message || err));
      console.error('[bloodpsx] startup error:', err);
    }
  })();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp);
  } else {
    initBrowserApp();
  }
}
