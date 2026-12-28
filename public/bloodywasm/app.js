/**
 * bloodywasm Interactive Browser Wasm-in-Wasm Playground
 *
 * Self-contained zero-dependency ES module:
 *  - Loads ./bloodywasm.wasm (0 imports!) using the blood_alloc /
 *    bloodywasm_run_json / blood_free + dynamic output buffer resize protocol.
 *  - Embeds 5 built-in WebAssembly modules (Fibonacci, Factorial i64,
 *    Memory & Data, Traps & Safety, Virtual WASI Hello World).
 *  - Supports drag-and-drop / file picker for any .wasm binary with full
 *    binary section signature inspection + side-by-side V8 parity comparison.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const floatBuf = new ArrayBuffer(8);
const floatView = new DataView(floatBuf);

// ============================================================================
// Hex & IEEE-754 Value Codecs
// ============================================================================

export function bytesToHex(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    out[i] = arr[i].toString(16).padStart(2, '0');
  }
  return out.join('');
}

export function hexToBytes(hex) {
  if (!hex || (hex.length & 1) !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length >>> 1);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function f32ToBits(n) {
  floatView.setFloat32(0, n, true);
  return floatView.getUint32(0, true);
}

export function bitsToF32(bits) {
  floatView.setUint32(0, Number(bits) >>> 0, true);
  return floatView.getFloat32(0, true);
}

export function f64ToBits(n) {
  floatView.setFloat64(0, n, true);
  return floatView.getBigUint64(0, true);
}

export function bitsToF64(bits) {
  floatView.setBigUint64(0, BigInt.asUintN(64, BigInt(bits)), true);
  return floatView.getFloat64(0, true);
}

export function encodeVal(kind, input) {
  const s = String(input ?? '').trim();
  if (kind === 'i32') {
    const n = s === '' ? 0 : Number(BigInt.asIntN(32, BigInt(s)));
    return { kind: 'i32', value: String(n | 0) };
  }
  if (kind === 'i64') {
    const n = s === '' ? 0n : BigInt.asIntN(64, BigInt(s));
    return { kind: 'i64', value: n.toString() };
  }
  if (kind === 'f32') {
    const n = s === '' ? 0 : Number(s);
    return { kind: 'f32', value: String(f32ToBits(n)) };
  }
  if (kind === 'f64') {
    const n = s === '' ? 0 : Number(s);
    return { kind: 'f64', value: f64ToBits(n).toString() };
  }
  throw new Error(`Unsupported argument type: ${kind}`);
}

export function decodeVal(raw) {
  if (raw.kind === 'i32') {
    return { kind: 'i32', value: Number(raw.value) | 0, raw: raw.value };
  }
  if (raw.kind === 'i64') {
    return { kind: 'i64', value: BigInt(raw.value), raw: raw.value };
  }
  if (raw.kind === 'f32') {
    const bits = Number(raw.value) >>> 0;
    return { kind: 'f32', value: bitsToF32(bits), bits, raw: raw.value };
  }
  if (raw.kind === 'f64') {
    const bits = BigInt.asUintN(64, BigInt(raw.value));
    return { kind: 'f64', value: bitsToF64(bits), bits, raw: raw.value };
  }
  return { kind: raw.kind, value: raw.value, raw: raw.value };
}

export function formatVal(v) {
  if (v.kind === 'i32') return `${v.value} (i32)`;
  if (v.kind === 'i64') return `${v.value}n (i64)`;
  if (v.kind === 'f32') {
    const hex = '0x' + (v.bits >>> 0).toString(16).padStart(8, '0');
    return `${Object.is(v.value, -0) ? '-0' : v.value} (f32 · ${hex})`;
  }
  if (v.kind === 'f64') {
    const hex = '0x' + v.bits.toString(16).padStart(16, '0');
    return `${Object.is(v.value, -0) ? '-0' : v.value} (f64 · ${hex})`;
  }
  return `${v.value} (${v.kind})`;
}

// ============================================================================
// Self-Contained Zero-Import bloodywasm.wasm Host Loader
// ============================================================================

export class BloodyWasmHost {
  constructor(instance, module, byteLength, loadMs) {
    this._instance = instance;
    this._module = module;
    this._exports = instance.exports;
    this._defaultOutCap = 64 * 1024;
    this.byteLength = byteLength;
    this.loadMs = loadMs;
  }

  static async load(source = './bloodywasm.wasm') {
    const t0 = performance.now();
    let bytes;
    if (source instanceof Uint8Array) {
      bytes = source;
    } else if (source instanceof ArrayBuffer) {
      bytes = new Uint8Array(source);
    } else {
      const resp = await fetch(source);
      if (!resp.ok) {
        throw new Error(`Failed to fetch ${source}: HTTP ${resp.status}`);
      }
      bytes = new Uint8Array(await resp.arrayBuffer());
    }

    const wasmMod = await WebAssembly.compile(bytes);
    const imports = WebAssembly.Module.imports(wasmMod);
    if (imports.length !== 0) {
      throw new Error(`Expected 0 imports in bloodywasm.wasm, found ${imports.length}`);
    }

    const instance = await WebAssembly.instantiate(wasmMod, {});
    const e = instance.exports;
    if (
      !(e.memory instanceof WebAssembly.Memory) ||
      typeof e.blood_alloc !== 'function' ||
      typeof e.blood_free !== 'function' ||
      typeof e.bloodywasm_run_json !== 'function'
    ) {
      throw new Error('bloodywasm.wasm missing required ABI exports');
    }
    if (typeof e.__wasm_call_ctors === 'function') {
      e.__wasm_call_ctors();
    }
    return new BloodyWasmHost(instance, wasmMod, bytes.byteLength, performance.now() - t0);
  }

  get abiVersion() {
    if (typeof this._exports.bloodywasm_abi_version === 'function') {
      return Number(this._exports.bloodywasm_abi_version()) >>> 0;
    }
    return 1;
  }

  get importCount() {
    return WebAssembly.Module.imports(this._module).length;
  }

  rawRunJson(request) {
    const e = this._exports;
    const reqBytes = textEncoder.encode(JSON.stringify(request));
    const inLen = reqBytes.length;
    const inPtr = inLen > 0 ? e.blood_alloc(inLen, 16) >>> 0 : 0;
    if (inLen > 0 && inPtr === 0) {
      throw new Error(`blood_alloc(${inLen}) failed`);
    }

    let outCap = this._defaultOutCap;
    let outPtr = e.blood_alloc(outCap, 16) >>> 0;
    if (outPtr === 0) {
      if (inPtr !== 0) e.blood_free(inPtr, inLen);
      throw new Error(`blood_alloc(${outCap}) failed`);
    }

    try {
      if (inLen > 0) {
        new Uint8Array(e.memory.buffer, inPtr, inLen).set(reqBytes);
      }

      let n = Number(e.bloodywasm_run_json(inPtr, inLen, outPtr, outCap));
      if (n < 0) {
        const needed = -n;
        e.blood_free(outPtr, outCap);
        outPtr = 0;
        outCap = needed;
        outPtr = e.blood_alloc(outCap, 16) >>> 0;
        if (outPtr === 0) {
          throw new Error(`blood_alloc(${outCap}) failed on retry`);
        }
        n = Number(e.bloodywasm_run_json(inPtr, inLen, outPtr, outCap));
        if (n < 0) {
          throw new Error(`bloodywasm_run_json retry returned ${n}`);
        }
      }

      const respBytes = new Uint8Array(e.memory.buffer, outPtr, n);
      return JSON.parse(textDecoder.decode(respBytes));
    } finally {
      if (inPtr !== 0) e.blood_free(inPtr, inLen);
      if (outPtr !== 0) e.blood_free(outPtr, outCap);
    }
  }

  validate(wasmBytes, strictWasm1 = true) {
    const raw = this.rawRunJson({
      wasm_hex: bytesToHex(wasmBytes),
      mode: 'validate',
      strict_wasm1: Boolean(strictWasm1),
    });
    return {
      ok: Boolean(raw.ok),
      trapKind: raw.trap_kind ?? '',
      error: raw.error ?? '',
    };
  }

  run(wasmBytes, exportName, args = [], options = {}) {
    const req = {
      wasm_hex: bytesToHex(wasmBytes),
      mode: 'run',
      strict_wasm1: Boolean(options.strictWasm1),
      export: exportName,
      args,
      max_steps: Number(options.maxSteps ?? 2_000_000),
    };
    if (options.wasi && options.wasi.enabled) {
      req.wasi = {
        enabled: true,
        args: options.wasi.args ?? [],
        env: options.wasi.env ?? [],
        stdin_hex: options.wasi.stdin ? bytesToHex(textEncoder.encode(options.wasi.stdin)) : '',
      };
    }

    const t0 = performance.now();
    const raw = this.rawRunJson(req);
    const elapsedMs = performance.now() - t0;

    const results = (Array.isArray(raw.results) ? raw.results : []).map(decodeVal);
    const stdoutBytes = raw.stdout_hex ? hexToBytes(raw.stdout_hex) : new Uint8Array(0);
    const stderrBytes = raw.stderr_hex ? hexToBytes(raw.stderr_hex) : new Uint8Array(0);

    return {
      ok: Boolean(raw.ok),
      results,
      trapKind: raw.trap_kind ?? '',
      error: raw.error ?? '',
      steps: Number(raw.steps ?? 0),
      wasiExited: Boolean(raw.wasi_exited),
      exitCode: Number(raw.exit_code ?? 0),
      stdoutText: textDecoder.decode(stdoutBytes),
      stderrText: textDecoder.decode(stderrBytes),
      elapsedMs,
    };
  }
}

/**
 * Isolated Web Worker wrapper around ./bloody-worker.js.
 *
 * Keeps bloodywasm.wasm compilation, validation, and execution off the main UI
 * thread with a watchdog timeout and clean cancel/restart semantics.
 */
export class BloodyWasmWorkerHost {
  constructor(wasmUrl = './bloodywasm.wasm') {
    this._wasmUrl = wasmUrl;
    this._workerUrl = new URL('./bloody-worker.js', import.meta.url).href;
    this._worker = null;
    this._initPromise = null;
    this._nextId = 1;
    this._pending = new Map();
    this.byteLength = 0;
    this.loadMs = 0;
    this.abiVersion = 1;
    this.importCount = 0;
    this.isWorker = true;
  }

  static async load(source = './bloodywasm.wasm') {
    if (typeof source !== 'string') {
      return BloodyWasmHost.load(source);
    }
    const host = new BloodyWasmWorkerHost(source);
    await host.ensureInit();
    return host;
  }

  _spawnWorker() {
    const worker = new Worker(this._workerUrl);
    worker.onmessage = (ev) => {
      if (worker !== this._worker) return;
      const msg = ev.data || {};
      const entry = this._pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this._pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error || 'bloody-worker error'));
      }
    };
    worker.onerror = (ev) => {
      if (worker !== this._worker) return;
      const message = ev?.message || 'bloody-worker crashed unexpectedly';
      this._resetWorker(new Error(message), false);
    };
    this._worker = worker;
    return worker;
  }

  _resetWorker(reason, resolveAsCancelled) {
    const prev = this._worker;
    this._worker = null;
    this._initPromise = null;
    if (prev) {
      try {
        prev.terminate();
      } catch {
        // Ignore termination errors
      }
    }
    for (const entry of this._pending.values()) {
      clearTimeout(entry.timer);
      if (resolveAsCancelled && entry.onCancel) {
        entry.resolve(entry.onCancel());
      } else {
        entry.reject(reason instanceof Error ? reason : new Error(String(reason)));
      }
    }
    this._pending.clear();
  }

  _post(payload, timeoutMs, { onTimeout, onCancel } = {}) {
    const worker = this._worker || this._spawnWorker();
    const id = this._nextId++;
    const t0 = performance.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this._pending.has(id)) return;
        this._pending.delete(id);
        const elapsedMs = performance.now() - t0;
        const result = onTimeout
          ? onTimeout(elapsedMs)
          : null;
        this._resetWorker(new Error(`bloody-worker timed out after ${timeoutMs}ms`), true);
        this.warmUp();
        if (result !== null) {
          resolve(result);
        } else {
          reject(new Error(`bloody-worker timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);

      this._pending.set(id, {
        resolve,
        reject,
        timer,
        type: payload.type,
        onCancel,
      });
      worker.postMessage({ ...payload, id });
    });
  }

  async ensureInit(timeoutMs = 20_000) {
    if (this._worker && this._initPromise) {
      return this._initPromise;
    }
    this._spawnWorker();
    const initPromise = this._post(
      { type: 'init', wasmUrl: this._wasmUrl },
      timeoutMs
    ).then((meta) => {
      this.byteLength = meta.byteLength;
      this.loadMs = meta.loadMs;
      this.abiVersion = meta.abiVersion;
      this.importCount = meta.importCount;
      return meta;
    });
    this._initPromise = initPromise;
    try {
      return await initPromise;
    } catch (err) {
      if (this._initPromise === initPromise) {
        this._initPromise = null;
      }
      throw err;
    }
  }

  warmUp() {
    this.ensureInit().catch(() => {});
  }

  hasActiveRun() {
    for (const entry of this._pending.values()) {
      if (entry.type === 'run') return true;
    }
    return false;
  }

  abortActive() {
    if (this._pending.size === 0) return;
    this._resetWorker('Execution cancelled by user', true);
    this.warmUp();
  }

  async validate(wasmBytes, strictWasm1 = true, timeoutMs = 10_000) {
    await this.ensureInit();
    return this._post(
      {
        type: 'validate',
        wasmUrl: this._wasmUrl,
        wasmBytes,
        strictWasm1: Boolean(strictWasm1),
      },
      timeoutMs,
      {
        onCancel: () => ({ cancelled: true }),
        onTimeout: () => ({
          ok: false,
          trapKind: 'timeout',
          timedOut: true,
          error: `Validation timed out after ${(timeoutMs / 1000).toFixed(1)}s (worker restarted cleanly)`,
        }),
      }
    );
  }

  async run(wasmBytes, exportName, args = [], options = {}) {
    const timeoutMs = Number(options.timeoutMs ?? 10_000);
    await this.ensureInit();
    const raw = await this._post(
      {
        type: 'run',
        wasmUrl: this._wasmUrl,
        wasmBytes,
        exportName,
        args,
        options: {
          strictWasm1: Boolean(options.strictWasm1),
          maxSteps: Number(options.maxSteps ?? 2_000_000),
          wasi: options.wasi?.enabled
            ? {
                enabled: true,
                args: options.wasi.args ?? [],
                env: options.wasi.env ?? [],
                stdin: options.wasi.stdin ?? '',
              }
            : { enabled: false },
        },
      },
      timeoutMs,
      {
        onCancel: () => ({ cancelled: true }),
        onTimeout: (elapsedMs) => ({
          ok: false,
          results: [],
          trapKind: 'timeout',
          timedOut: true,
          timeoutMs,
          error: `Timed out after ${(timeoutMs / 1000).toFixed(1)}s — bloodywasm worker terminated safely (try lowering max_steps)`,
          steps: 0,
          wasiExited: false,
          exitCode: 0,
          stdoutText: '',
          stderrText: '',
          elapsedMs,
        }),
      }
    );

    if (raw?.cancelled || raw?.timedOut) {
      return raw;
    }

    const results = (Array.isArray(raw.rawResults) ? raw.rawResults : []).map(decodeVal);
    return {
      ok: Boolean(raw.ok),
      results,
      trapKind: raw.trapKind ?? '',
      error: raw.error ?? '',
      steps: Number(raw.steps ?? 0),
      wasiExited: Boolean(raw.wasiExited),
      exitCode: Number(raw.exitCode ?? 0),
      stdoutText: raw.stdoutText ?? '',
      stderrText: raw.stderrText ?? '',
      elapsedMs: Number(raw.elapsedMs ?? 0),
    };
  }
}

// ============================================================================
// Compact Wasm Binary Assembler (for the 5 Built-in Presets)
// ============================================================================

const I32 = 0x7f;
const I64 = 0x7e;
const F32 = 0x7d;
const F64 = 0x7c;
const VOID = 0x40;

function uleb(n) {
  const out = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function sleb32(n) {
  const out = [];
  let v = n | 0;
  while (true) {
    const b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) {
      out.push(b);
      break;
    }
    out.push(b | 0x80);
  }
  return out;
}

function strBytes(s) {
  const b = [...textEncoder.encode(s)];
  return [...uleb(b.length), ...b];
}

function section(id, payload) {
  return [id, ...uleb(payload.length), ...payload];
}

function buildModule({ types = [], imports = [], funcs = [], memories = [], exports = [], data = [] }) {
  const bytes = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  if (types.length) {
    const p = [...uleb(types.length)];
    for (const t of types) {
      p.push(0x60, ...uleb(t.params.length), ...t.params, ...uleb(t.results.length), ...t.results);
    }
    bytes.push(...section(1, p));
  }
  if (imports.length) {
    const p = [...uleb(imports.length)];
    for (const imp of imports) {
      p.push(...strBytes(imp.module), ...strBytes(imp.name), imp.kind ?? 0, ...uleb(imp.type));
    }
    bytes.push(...section(2, p));
  }
  if (funcs.length) {
    bytes.push(...section(3, [...uleb(funcs.length), ...funcs.flatMap((f) => uleb(f.type))]));
  }
  if (memories.length) {
    const p = [...uleb(memories.length)];
    for (const m of memories) {
      if (m.max != null) p.push(0x01, ...uleb(m.min), ...uleb(m.max));
      else p.push(0x00, ...uleb(m.min));
    }
    bytes.push(...section(5, p));
  }
  if (exports.length) {
    const p = [...uleb(exports.length)];
    for (const e of exports) {
      p.push(...strBytes(e.name), e.kind ?? 0, ...uleb(e.index));
    }
    bytes.push(...section(7, p));
  }
  if (funcs.length) {
    const p = [...uleb(funcs.length)];
    for (const f of funcs) {
      const locals = f.locals || [];
      const body = [...uleb(locals.length)];
      for (const [count, vt] of locals) {
        body.push(...uleb(count), vt);
      }
      body.push(...f.code, 0x0b);
      p.push(...uleb(body.length), ...body);
    }
    bytes.push(...section(10, p));
  }
  if (data.length) {
    const p = [...uleb(data.length)];
    for (const d of data) {
      p.push(0x00, 0x41, ...sleb32(d.offset), 0x0b, ...uleb(d.bytes.length), ...d.bytes);
    }
    bytes.push(...section(11, p));
  }
  return Uint8Array.from(bytes);
}

// ============================================================================
// 5 Built-in WebAssembly Modules
// ============================================================================

function buildFibonacciWasm() {
  return buildModule({
    types: [
      { params: [I32], results: [I32] }, // 0: fib(i32) -> i32
      { params: [I32], results: [I64] }, // 1: fib_iter(i32) -> i64
    ],
    funcs: [
      {
        // Recursive fib(n)
        type: 0,
        code: [
          0x20, 0, 0x41, 2, 0x48, // n < 2
          0x04, I32,
            0x20, 0,
          0x05,
            0x20, 0, 0x41, 1, 0x6b, 0x10, 0, // fib(n - 1)
            0x20, 0, 0x41, 2, 0x6b, 0x10, 0, // fib(n - 2)
            0x6a,                             // +
          0x0b,
        ],
      },
      {
        // Iterative i64 fib_iter(n)
        type: 1,
        locals: [[3, I64], [1, I32]], // 1=a, 2=b, 3=tmp, 4=i
        code: [
          0x42, 0, 0x21, 1, // a = 0
          0x42, 1, 0x21, 2, // b = 1
          0x02, VOID,
            0x03, VOID,
              0x20, 4, 0x20, 0, 0x4e, // i >= n
              0x0d, 1,
              0x20, 1, 0x20, 2, 0x7c, 0x21, 3, // tmp = a + b
              0x20, 2, 0x21, 1,                // a = b
              0x20, 3, 0x21, 2,                // b = tmp
              0x20, 4, 0x41, 1, 0x6a, 0x21, 4, // i += 1
              0x0c, 0,
            0x0b,
          0x0b,
          0x20, 1,
        ],
      },
    ],
    exports: [
      { name: 'fib', index: 0 },
      { name: 'fib_iter', index: 1 },
    ],
  });
}

function buildFactorialWasm() {
  return buildModule({
    types: [
      { params: [I64], results: [I64] }, // 0: fac(i64) -> i64
    ],
    funcs: [
      {
        // Iterative i64 fac(n)
        type: 0,
        locals: [[1, I64]], // local 1 = acc
        code: [
          0x42, 1, 0x21, 1, // acc = 1
          0x02, VOID,
            0x03, VOID,
              0x20, 0, 0x42, 1, 0x57, // n <= 1
              0x0d, 1,
              0x20, 1, 0x20, 0, 0x7e, 0x21, 1, // acc *= n
              0x20, 0, 0x42, 1, 0x7d, 0x21, 0, // n -= 1
              0x0c, 0,
            0x0b,
          0x0b,
          0x20, 1,
        ],
      },
      {
        // Recursive i64 fac_rec(n)
        type: 0,
        code: [
          0x20, 0, 0x42, 1, 0x57, // n <= 1
          0x04, I64,
            0x42, 1,
          0x05,
            0x20, 0,
            0x20, 0, 0x42, 1, 0x7d, 0x10, 1, // fac_rec(n - 1)
            0x7e,                             // *
          0x0b,
        ],
      },
    ],
    exports: [
      { name: 'fac', index: 0 },
      { name: 'fac_rec', index: 1 },
    ],
  });
}

const MEMORY_PAYLOAD = 'bloodywasm: zero-unsafe pure-Blood Wasm-in-Wasm!';

function buildMemoryDataWasm() {
  const payloadBytes = [...textEncoder.encode(MEMORY_PAYLOAD)];
  return buildModule({
    types: [
      { params: [I32, I32], results: [I32] },      // 0: (offset, len) -> i32
      { params: [I32, I32, I32], results: [I32] }, // 1: (offset, len, key) -> i32
    ],
    memories: [{ min: 1, max: 2 }],
    funcs: [
      {
        // checksum(ptr, len) -> FNV-1a 32-bit hash, also stored at memory[128]
        type: 0,
        locals: [[2, I32]], // 2=idx, 3=hash
        code: [
          0x41, ...sleb32(-2128831035), 0x21, 3, // hash = 0x811c9dc5
          0x02, VOID,
            0x03, VOID,
              0x20, 2, 0x20, 1, 0x4f, // idx >= len
              0x0d, 1,
              0x20, 3,
              0x20, 0, 0x20, 2, 0x6a, // ptr + idx
              0x2d, 0, 0,             // i32.load8_u
              0x73,                   // i32.xor
              0x41, ...sleb32(16777619),
              0x6c,                   // i32.mul
              0x21, 3,
              0x20, 2, 0x41, 1, 0x6a, 0x21, 2,
              0x0c, 0,
            0x0b,
          0x0b,
          0x41, ...sleb32(128), 0x20, 3, 0x36, 2, 0, // i32.store [128] = hash
          0x20, 3,
        ],
      },
      {
        // byte_sum(ptr, len) -> sum of bytes in memory[ptr..ptr+len]
        type: 0,
        locals: [[2, I32]], // 2=idx, 3=acc
        code: [
          0x02, VOID,
            0x03, VOID,
              0x20, 2, 0x20, 1, 0x4f,
              0x0d, 1,
              0x20, 3,
              0x20, 0, 0x20, 2, 0x6a,
              0x2d, 0, 0,
              0x6a, 0x21, 3,
              0x20, 2, 0x41, 1, 0x6a, 0x21, 2,
              0x0c, 0,
            0x0b,
          0x0b,
          0x20, 3,
        ],
      },
      {
        // xor_checksum(ptr, len, key) -> XOR bytes in-place and return FNV-1a checksum
        type: 1,
        locals: [[1, I32]], // 3=idx
        code: [
          0x02, VOID,
            0x03, VOID,
              0x20, 3, 0x20, 1, 0x4f,
              0x0d, 1,
              0x20, 0, 0x20, 3, 0x6a, // addr
              0x20, 0, 0x20, 3, 0x6a, // addr
              0x2d, 0, 0,             // i32.load8_u
              0x20, 2, 0x73,          // ^ key
              0x3a, 0, 0,             // i32.store8
              0x20, 3, 0x41, 1, 0x6a, 0x21, 3,
              0x0c, 0,
            0x0b,
          0x0b,
          0x20, 0, 0x20, 1, 0x10, 0, // call checksum(ptr, len)
        ],
      },
    ],
    exports: [
      { name: 'checksum', index: 0 },
      { name: 'byte_sum', index: 1 },
      { name: 'xor_checksum', index: 2 },
      { name: 'memory', kind: 2, index: 0 },
    ],
    data: [{ offset: 0, bytes: payloadBytes }],
  });
}

function buildTrapsSafetyWasm() {
  return buildModule({
    types: [
      { params: [I32, I32], results: [I32] }, // 0: div_by_zero
      { params: [], results: [] },            // 1: trigger_unreachable / infinite_loop
      { params: [I32], results: [I32] },      // 2: oob_read
    ],
    memories: [{ min: 1, max: 1 }],
    funcs: [
      { type: 0, code: [0x20, 0, 0x20, 1, 0x6d] },              // i32.div_s
      { type: 1, code: [0x00] },                                // unreachable
      { type: 2, code: [0x20, 0, 0x28, 2, 0] },                 // i32.load
      { type: 1, code: [0x03, VOID, 0x0c, 0, 0x0b] },           // loop { br 0 }
    ],
    exports: [
      { name: 'div_by_zero', index: 0 },
      { name: 'trigger_unreachable', index: 1 },
      { name: 'oob_read', index: 2 },
      { name: 'infinite_loop', index: 3 },
      { name: 'memory', kind: 2, index: 0 },
    ],
  });
}

function buildWasiHelloWasm() {
  const banner = [...textEncoder.encode('Hello from WASI-in-Wasm inside bloodywasm.wasm!\n')];
  const argPrefix = [...textEncoder.encode('  argv: ')];
  const envPrefix = [...textEncoder.encode('  env:  ')];
  const nl = [...textEncoder.encode('\n')];
  const stderrMsg = [...textEncoder.encode('[wasi stderr] pure-Blood caps:[] virtual WASI Preview 1 active\n')];

  let off = 64;
  const bannerPtr = off; off += banner.length;
  const argPrefixPtr = off; off += argPrefix.length;
  const envPrefixPtr = off; off += envPrefix.length;
  const nlPtr = off; off += nl.length;
  const stderrPtr = off;

  return buildModule({
    types: [
      { params: [I32, I32, I32, I32], results: [I32] }, // 0: fd_write
      { params: [I32, I32], results: [I32] },           // 1: sizes_get / get
      { params: [I32], results: [] },                   // 2: proc_exit
      { params: [I32, I32, I32], results: [] },         // 3: write_buf(fd, ptr, len)
      { params: [I32, I32], results: [] },              // 4: write_cstr(fd, ptr)
      { params: [], results: [] },                      // 5: _start()
    ],
    imports: [
      { module: 'wasi_snapshot_preview1', name: 'fd_write', kind: 0, type: 0 },          // fn 0
      { module: 'wasi_snapshot_preview1', name: 'args_sizes_get', kind: 0, type: 1 },    // fn 1
      { module: 'wasi_snapshot_preview1', name: 'args_get', kind: 0, type: 1 },          // fn 2
      { module: 'wasi_snapshot_preview1', name: 'environ_sizes_get', kind: 0, type: 1 }, // fn 3
      { module: 'wasi_snapshot_preview1', name: 'environ_get', kind: 0, type: 1 },       // fn 4
      { module: 'wasi_snapshot_preview1', name: 'proc_exit', kind: 0, type: 2 },         // fn 5
    ],
    memories: [{ min: 1 }],
    funcs: [
      {
        // fn 6: write_buf(fd, ptr, len)
        type: 3,
        code: [
          0x41, 0, 0x20, 1, 0x36, 2, 0, // mem[0] = ptr
          0x41, 4, 0x20, 2, 0x36, 2, 0, // mem[4] = len
          0x20, 0,                      // fd
          0x41, 0,                      // iovs = 0
          0x41, 1,                      // iovs_len = 1
          0x41, 8,                      // nwritten = 8
          0x10, 0,                      // call fd_write
          0x1a,                         // drop
        ],
      },
      {
        // fn 7: write_cstr(fd, ptr)
        type: 4,
        locals: [[1, I32]], // 2 = len
        code: [
          0x02, VOID,
            0x03, VOID,
              0x20, 1, 0x20, 2, 0x6a, // ptr + len
              0x2d, 0, 0,             // load8_u
              0x45,                   // i32.eqz
              0x0d, 1,                // br_if 1
              0x20, 2, 0x41, 1, 0x6a, 0x21, 2,
              0x0c, 0,
            0x0b,
          0x0b,
          0x20, 0, 0x20, 1, 0x20, 2, 0x10, 6, // call write_buf(fd, ptr, len)
        ],
      },
      {
        // fn 8: _start()
        type: 5,
        locals: [[2, I32]], // 0 = i, 1 = count
        code: [
          // Print banner to stdout (fd=1)
          0x41, 1, 0x41, ...sleb32(bannerPtr), 0x41, ...sleb32(banner.length), 0x10, 6,

          // args_sizes_get(16, 20) & args_get(1024, 2048)
          0x41, 16, 0x41, 20, 0x10, 1, 0x1a,
          0x41, ...sleb32(1024), 0x41, ...sleb32(2048), 0x10, 2, 0x1a,
          0x41, 16, 0x28, 2, 0, 0x21, 1, // count = mem[16]
          0x41, 0, 0x21, 0,              // i = 0
          0x02, VOID,
            0x03, VOID,
              0x20, 0, 0x20, 1, 0x4f, // i >= count
              0x0d, 1,
              0x41, 1, 0x41, ...sleb32(argPrefixPtr), 0x41, ...sleb32(argPrefix.length), 0x10, 6,
              0x41, 1,
              0x41, ...sleb32(1024), 0x20, 0, 0x41, 4, 0x6c, 0x6a, 0x28, 2, 0, // mem[1024 + i*4]
              0x10, 7, // write_cstr
              0x41, 1, 0x41, ...sleb32(nlPtr), 0x41, 1, 0x10, 6,
              0x20, 0, 0x41, 1, 0x6a, 0x21, 0,
              0x0c, 0,
            0x0b,
          0x0b,

          // environ_sizes_get(24, 28) & environ_get(8192, 9216)
          0x41, 24, 0x41, 28, 0x10, 3, 0x1a,
          0x41, ...sleb32(8192), 0x41, ...sleb32(9216), 0x10, 4, 0x1a,
          0x41, 24, 0x28, 2, 0, 0x21, 1, // count = mem[24]
          0x41, 0, 0x21, 0,              // i = 0
          0x02, VOID,
            0x03, VOID,
              0x20, 0, 0x20, 1, 0x4f,
              0x0d, 1,
              0x41, 1, 0x41, ...sleb32(envPrefixPtr), 0x41, ...sleb32(envPrefix.length), 0x10, 6,
              0x41, 1,
              0x41, ...sleb32(8192), 0x20, 0, 0x41, 4, 0x6c, 0x6a, 0x28, 2, 0, // mem[8192 + i*4]
              0x10, 7, // write_cstr
              0x41, 1, 0x41, ...sleb32(nlPtr), 0x41, 1, 0x10, 6,
              0x20, 0, 0x41, 1, 0x6a, 0x21, 0,
              0x0c, 0,
            0x0b,
          0x0b,

          // Diagnostic line on stderr (fd=2)
          0x41, 2, 0x41, ...sleb32(stderrPtr), 0x41, ...sleb32(stderrMsg.length), 0x10, 6,

          // Clean WASI exit(0)
          0x41, 0, 0x10, 5,
        ],
      },
    ],
    exports: [
      { name: '_start', kind: 0, index: 8 },
      { name: 'memory', kind: 2, index: 0 },
    ],
    data: [
      { offset: bannerPtr, bytes: banner },
      { offset: argPrefixPtr, bytes: argPrefix },
      { offset: envPrefixPtr, bytes: envPrefix },
      { offset: nlPtr, bytes: nl },
      { offset: stderrPtr, bytes: stderrMsg },
    ],
  });
}

export const BUILTIN_PRESETS = [
  {
    id: 'fibonacci',
    title: 'Fibonacci',
    tag: 'i32 · Recursion',
    summary: 'Recursive fib(n) & iterative i64 fib_iter(n)',
    description:
      'Computes recursive fib(n) inside bloodywasm.wasm and compares both output and timing against native V8 WebAssembly. Try lowering fuel to watch deterministic out_of_fuel metering.',
    fileName: 'fibonacci.wasm',
    bytes: buildFibonacciWasm(),
    defaultExport: 'fib',
    defaultArgsByExport: {
      fib: ['20'],
      fib_iter: ['50'],
    },
    defaultFuel: 2_000_000,
    wasi: null,
  },
  {
    id: 'factorial',
    title: 'Factorial (i64)',
    tag: 'i64 · 64-bit',
    summary: '64-bit iterative & recursive factorial',
    description:
      'Exercises lossless 64-bit signed integer (i64 / BigInt) arithmetic through the JSON ABI and VM stack. Supports up to fac(20) = 2,432,902,008,176,640,000n.',
    fileName: 'factorial_i64.wasm',
    bytes: buildFactorialWasm(),
    defaultExport: 'fac',
    defaultArgsByExport: {
      fac: ['12'],
      fac_rec: ['12'],
    },
    defaultFuel: 1_000_000,
    wasi: null,
  },
  {
    id: 'memory_data',
    title: 'Memory & Data',
    tag: 'Linear Mem · FNV-1a',
    summary: 'Active data segment + load/store checksum',
    description:
      `Initializes 1 page of linear memory with an active data segment ("${MEMORY_PAYLOAD}", ${MEMORY_PAYLOAD.length} bytes), runs FNV-1a 32-bit hashing via i32.load8_u, and stores the checksum at memory[128].`,
    fileName: 'memory_data.wasm',
    bytes: buildMemoryDataWasm(),
    defaultExport: 'checksum',
    defaultArgsByExport: {
      checksum: ['0', String(MEMORY_PAYLOAD.length)],
      byte_sum: ['0', String(MEMORY_PAYLOAD.length)],
      xor_checksum: ['0', String(MEMORY_PAYLOAD.length), '42'],
    },
    defaultFuel: 1_000_000,
    wasi: null,
  },
  {
    id: 'traps_safety',
    title: 'Traps & Safety',
    tag: 'Traps · Fuel Guard',
    summary: 'Div-by-zero, unreachable, OOB & infinite loop',
    description:
      'Demonstrates deterministic pure-Blood trap handling across integer divide-by-zero, unreachable, out-of-bounds linear memory read (65536), and fuel-bounded infinite_loop execution.',
    fileName: 'traps_safety.wasm',
    bytes: buildTrapsSafetyWasm(),
    defaultExport: 'div_by_zero',
    defaultArgsByExport: {
      div_by_zero: ['42', '0'],
      trigger_unreachable: [],
      oob_read: ['65536'],
      infinite_loop: [],
    },
    defaultFuel: 10_000,
    wasi: null,
    skipV8Exports: new Set(['infinite_loop']),
  },
  {
    id: 'wasi_hello',
    title: 'WASI Hello World',
    tag: 'WASI-in-Wasm',
    summary: 'fd_write + args + env + proc_exit in browser',
    description:
      'Runs a real wasi_snapshot_preview1 guest inside bloodywasm.wasm using pure-Blood virtual WASI (fd_write, args_get, environ_get, proc_exit) with zero host syscalls. Edit argv/env below and re-run!',
    fileName: 'wasi_hello.wasm',
    bytes: buildWasiHelloWasm(),
    defaultExport: '_start',
    defaultArgsByExport: {
      _start: [],
    },
    defaultFuel: 1_000_000,
    wasi: {
      enabled: true,
      args: ['wasi_hello.wasm', '--mode=inception', 'hello-bloodywasm'],
      env: ['RUNTIME=bloodywasm', 'CAPABILITIES=caps:[]'],
      stdin: '',
    },
  },
];

// ============================================================================
// Lightweight Wasm Binary Inspector (Extracts Exact Function Signatures)
// ============================================================================

const VALTYPE_NAMES = {
  0x7f: 'i32',
  0x7e: 'i64',
  0x7d: 'f32',
  0x7c: 'f64',
  0x7b: 'v128',
  0x70: 'funcref',
  0x6f: 'externref',
};

const EXPORT_KIND_NAMES = ['function', 'table', 'memory', 'global'];

export function inspectWasmBinary(bytes) {
  const result = {
    validHeader: false,
    types: [],
    imports: [],
    funcTypeIndices: [],
    exports: [],
    exportSignatures: new Map(),
    isWasi: false,
  };

  if (!(bytes instanceof Uint8Array) || bytes.length < 8) return result;
  if (
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d ||
    bytes[4] !== 0x01 ||
    bytes[5] !== 0x00 ||
    bytes[6] !== 0x00 ||
    bytes[7] !== 0x00
  ) {
    return result;
  }
  result.validHeader = true;

  let pos = 8;
  const readUleb = () => {
    let val = 0;
    let shift = 0;
    while (pos < bytes.length) {
      const b = bytes[pos++];
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return val >>> 0;
      shift += 7;
      if (shift > 35) throw new Error('LEB128 overflow');
    }
    throw new Error('Unexpected EOF in LEB128');
  };
  const readStr = () => {
    const len = readUleb();
    const s = textDecoder.decode(bytes.subarray(pos, pos + len));
    pos += len;
    return s;
  };
  const skipLimits = () => {
    const flags = bytes[pos++];
    readUleb();
    if (flags & 0x01) readUleb();
  };

  const importedFuncTypes = [];

  try {
    while (pos < bytes.length) {
      const secId = bytes[pos++];
      const secLen = readUleb();
      const secEnd = pos + secLen;
      if (secEnd > bytes.length) break;

      if (secId === 1) {
        const count = readUleb();
        for (let i = 0; i < count; i++) {
          const form = bytes[pos++];
          if (form !== 0x60) break;
          const pCount = readUleb();
          const params = [];
          for (let j = 0; j < pCount; j++) {
            params.push(VALTYPE_NAMES[bytes[pos++]] ?? 'unknown');
          }
          const rCount = readUleb();
          const results = [];
          for (let j = 0; j < rCount; j++) {
            results.push(VALTYPE_NAMES[bytes[pos++]] ?? 'unknown');
          }
          result.types.push({ params, results });
        }
      } else if (secId === 2) {
        const count = readUleb();
        for (let i = 0; i < count; i++) {
          const mod = readStr();
          const name = readStr();
          const kindId = bytes[pos++];
          const kind = EXPORT_KIND_NAMES[kindId] ?? 'unknown';
          if (mod === 'wasi_snapshot_preview1' || mod === 'wasi_unstable') {
            result.isWasi = true;
          }
          let sig = null;
          if (kindId === 0) {
            const typeIdx = readUleb();
            importedFuncTypes.push(typeIdx);
            sig = result.types[typeIdx] ?? null;
          } else if (kindId === 1) {
            pos++; // elemtype
            skipLimits();
          } else if (kindId === 2) {
            skipLimits();
          } else if (kindId === 3) {
            pos += 2; // valtype + mut
          }
          result.imports.push({ module: mod, name, kind, sig });
        }
      } else if (secId === 3) {
        const count = readUleb();
        for (let i = 0; i < count; i++) {
          result.funcTypeIndices.push(readUleb());
        }
      } else if (secId === 7) {
        const count = readUleb();
        const allFuncTypes = [...importedFuncTypes, ...result.funcTypeIndices];
        for (let i = 0; i < count; i++) {
          const name = readStr();
          const kindId = bytes[pos++];
          const index = readUleb();
          const kind = EXPORT_KIND_NAMES[kindId] ?? 'unknown';
          let sig = null;
          if (kindId === 0) {
            const typeIdx = allFuncTypes[index];
            sig = result.types[typeIdx] ?? { params: [], results: [] };
            result.exportSignatures.set(name, sig);
          }
          result.exports.push({ name, kind, index, sig });
        }
      }

      pos = secEnd;
    }
  } catch {
    // Partial parse is fine; bloodywasm.wasm handles authoritative validation.
  }

  return result;
}

export function formatSignature(sig) {
  if (!sig) return '(?) → (?)';
  const p = sig.params.length ? sig.params.join(', ') : '';
  const r = sig.results.length ? sig.results.join(', ') : 'void';
  return `(${p}) → ${r}`;
}

// ============================================================================
// Browser V8 Oracle (including Minimal WASI Preview 1 Shim for Live Parity)
// ============================================================================

class WasiExitSignal extends Error {
  constructor(code) {
    super(`proc_exit(${code})`);
    this.code = code >>> 0;
  }
}

function createV8WasiImports(wasiOpts, getMemory) {
  const args = (wasiOpts?.args ?? []).map((s) => textEncoder.encode(s + '\0'));
  const env = (wasiOpts?.env ?? []).map((s) => textEncoder.encode(s + '\0'));
  const stdoutChunks = [];
  const stderrChunks = [];

  const getView = () => {
    const mem = getMemory();
    return {
      u8: new Uint8Array(mem.buffer),
      dv: new DataView(mem.buffer),
    };
  };

  const wasi = {
    fd_write(fd, iovsPtr, iovsLen, nwrittenPtr) {
      const { u8, dv } = getView();
      let written = 0;
      for (let i = 0; i < iovsLen; i++) {
        const ptr = dv.getUint32(iovsPtr + i * 8, true);
        const len = dv.getUint32(iovsPtr + i * 8 + 4, true);
        const slice = u8.slice(ptr, ptr + len);
        if (fd === 1) stdoutChunks.push(slice);
        else if (fd === 2) stderrChunks.push(slice);
        written += len;
      }
      dv.setUint32(nwrittenPtr, written, true);
      return 0;
    },
    args_sizes_get(argcPtr, argvBufSizePtr) {
      const { dv } = getView();
      const total = args.reduce((acc, b) => acc + b.length, 0);
      dv.setUint32(argcPtr, args.length, true);
      dv.setUint32(argvBufSizePtr, total, true);
      return 0;
    },
    args_get(argvPtr, argvBufPtr) {
      const { u8, dv } = getView();
      let bufOff = argvBufPtr;
      for (let i = 0; i < args.length; i++) {
        dv.setUint32(argvPtr + i * 4, bufOff, true);
        u8.set(args[i], bufOff);
        bufOff += args[i].length;
      }
      return 0;
    },
    environ_sizes_get(countPtr, bufSizePtr) {
      const { dv } = getView();
      const total = env.reduce((acc, b) => acc + b.length, 0);
      dv.setUint32(countPtr, env.length, true);
      dv.setUint32(bufSizePtr, total, true);
      return 0;
    },
    environ_get(environPtr, environBufPtr) {
      const { u8, dv } = getView();
      let bufOff = environBufPtr;
      for (let i = 0; i < env.length; i++) {
        dv.setUint32(environPtr + i * 4, bufOff, true);
        u8.set(env[i], bufOff);
        bufOff += env[i].length;
      }
      return 0;
    },
    proc_exit(code) {
      throw new WasiExitSignal(code);
    },
  };

  const concat = (chunks) => {
    const total = chunks.reduce((a, b) => a + b.length, 0);
    const merged = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      merged.set(c, off);
      off += c.length;
    }
    return textDecoder.decode(merged);
  };

  return {
    imports: { wasi_snapshot_preview1: wasi },
    getStdout: () => concat(stdoutChunks),
    getStderr: () => concat(stderrChunks),
  };
}

function formatTimeoutSec(ms) {
  const raw = (ms / 1000).toFixed(2);
  return raw.endsWith('0') ? raw.slice(0, -1) : raw;
}

/**
 * Isolated classic Web Worker runner for native browser WebAssembly comparison.
 * Enforces a hard watchdog timeout (and supports dynamic deadline tightening)
 * so runaway native Wasm (which has no fuel metering) is terminated cleanly
 * without ever freezing the browser tab.
 */
export class NativeWasmWorkerRunner {
  constructor() {
    this._workerUrl = new URL('./native-worker.js', import.meta.url).href;
    this._worker = null;
    this._nextId = 1;
    this._active = null;
  }

  isActive() {
    return this._active !== null;
  }

  _spawnWorker() {
    const worker = new Worker(this._workerUrl);
    worker.onmessage = (ev) => {
      if (worker !== this._worker) return;
      const msg = ev.data || {};
      const active = this._active;
      if (!active || active.id !== msg.id) return;
      clearTimeout(active.timer);
      this._active = null;
      if (!msg.ok) {
        active.resolve({
          ok: false,
          trap: true,
          error: msg.error || 'Native browser Wasm worker error',
          elapsedMs: performance.now() - active.t0,
        });
        return;
      }
      const res = msg.result || {};
      if (Array.isArray(res.rawResults)) {
        res.results = res.rawResults.map(decodeVal);
        delete res.rawResults;
      }
      active.resolve(res);
    };
    worker.onerror = (ev) => {
      if (worker !== this._worker) return;
      const active = this._active;
      this._terminateWorker();
      if (active) {
        clearTimeout(active.timer);
        this._active = null;
        active.resolve({
          ok: false,
          trap: true,
          error: ev?.message || 'Native browser Wasm worker failed',
          elapsedMs: performance.now() - active.t0,
        });
      }
    };
    this._worker = worker;
    return worker;
  }

  _terminateWorker() {
    const prev = this._worker;
    this._worker = null;
    if (prev) {
      try {
        prev.terminate();
      } catch {
        // Ignore termination errors
      }
    }
  }

  /**
   * Dynamically tightens the active native worker's watchdog deadline (measured
   * from the run's start timestamp `t0`). Never extends an existing deadline.
   * If `elapsed >= targetMs`, terminates the worker immediately.
   */
  tightenDeadline(newDeadlineMsFromStart) {
    const active = this._active;
    if (!active) return null;
    const targetMs = Math.max(50, Math.round(Number(newDeadlineMsFromStart)));
    if (targetMs >= active.timeoutMs) {
      return active.timeoutMs;
    }
    active.timeoutMs = targetMs;
    clearTimeout(active.timer);
    const elapsed = performance.now() - active.t0;
    const remaining = targetMs - elapsed;
    if (remaining <= 0) {
      active.fireTimeout(Math.max(targetMs, Math.round(elapsed)));
    } else {
      active.timer = setTimeout(() => active.fireTimeout(targetMs), remaining);
    }
    return targetMs;
  }

  abort(reason = 'Cancelled by user') {
    const active = this._active;
    if (!active) return;
    clearTimeout(active.timer);
    this._active = null;
    this._terminateWorker();
    active.resolve({
      cancelled: true,
      skipped: true,
      reason,
    });
  }

  run(wasmBytes, exportName, encodedArgs, sig, options = {}) {
    if (this._active) {
      this.abort('Cancelled by newer run');
    }

    const timeoutMs = Math.max(100, Number(options.timeoutMs ?? 1500));
    const worker = this._worker || this._spawnWorker();
    const id = this._nextId++;
    const t0 = performance.now();

    return new Promise((resolve) => {
      const fireTimeout = (effectiveTimeoutMs) => {
        if (!this._active || this._active.id !== id) return;
        this._active = null;
        this._terminateWorker();
        const elapsedMs = performance.now() - t0;
        const sec = formatTimeoutSec(effectiveTimeoutMs);
        resolve({
          ok: false,
          trap: false,
          timedOut: true,
          timeoutMs: effectiveTimeoutMs,
          elapsedMs,
          error: `Timed out after ${sec}s — browser Wasm has no fuel metering (worker terminated safely)`,
        });
      };

      const timer = setTimeout(() => fireTimeout(timeoutMs), timeoutMs);

      this._active = { id, timer, resolve, t0, timeoutMs, fireTimeout };
      worker.postMessage({
        id,
        wasmBytes,
        exportName,
        encodedArgs,
        sig: sig ? { params: sig.params ?? [], results: sig.results ?? [] } : { params: [], results: [] },
        wasi: options.wasi?.enabled
          ? {
              enabled: true,
              args: options.wasi.args ?? [],
              env: options.wasi.env ?? [],
              stdin: options.wasi.stdin ?? '',
            }
          : { enabled: false },
      });
    });
  }
}

let defaultNativeRunner = null;

async function runInBrowserV8Direct(wasmBytes, exportName, encodedArgs, sig, options = {}) {
  const t0 = performance.now();
  let mod;
  try {
    mod = await WebAssembly.compile(wasmBytes);
  } catch (err) {
    return {
      ok: false,
      trap: true,
      error: err instanceof Error ? err.message : String(err),
      elapsedMs: performance.now() - t0,
    };
  }

  const importsNeeded = WebAssembly.Module.imports(mod);
  const nonWasi = importsNeeded.filter((i) => i.module !== 'wasi_snapshot_preview1');
  if (nonWasi.length > 0) {
    return {
      skipped: true,
      reason: `Guest requires custom host import (${nonWasi[0].module}.${nonWasi[0].name})`,
    };
  }

  let instanceMemory = null;
  let wasiHarness = null;
  let importObj = {};
  if (importsNeeded.length > 0) {
    if (!options.wasi?.enabled) {
      return {
        skipped: true,
        reason: 'Enable Virtual WASI to run WASI imports in native browser Wasm',
      };
    }
    wasiHarness = createV8WasiImports(options.wasi, () => instanceMemory);
    const missing = importsNeeded.filter(
      (i) => typeof wasiHarness.imports.wasi_snapshot_preview1[i.name] !== 'function'
    );
    if (missing.length > 0) {
      return {
        skipped: true,
        reason: `Native mini-shim omits WASI syscall ${missing[0].name} (bloodywasm.wasm supports full WASI Preview 1)`,
      };
    }
    importObj = wasiHarness.imports;
  }

  const jsArgs = encodedArgs.map((a) => {
    if (a.kind === 'i32') return Number(a.value) | 0;
    if (a.kind === 'i64') return BigInt(a.value);
    if (a.kind === 'f32') return bitsToF32(Number(a.value) >>> 0);
    if (a.kind === 'f64') return bitsToF64(BigInt(a.value));
    return 0;
  });

  try {
    const inst = await WebAssembly.instantiate(mod, importObj);
    if (inst.exports.memory instanceof WebAssembly.Memory) {
      instanceMemory = inst.exports.memory;
    }
    const fn = inst.exports[exportName];
    if (typeof fn !== 'function') {
      return {
        ok: false,
        trap: true,
        error: `Export "${exportName}" is not a function`,
        elapsedMs: performance.now() - t0,
      };
    }

    const ret = fn(...jsArgs);
    const elapsedMs = performance.now() - t0;
    const resultKinds = sig?.results ?? [];
    const results = [];
    if (resultKinds.length === 1) {
      const k = resultKinds[0];
      if (k === 'i32') results.push({ kind: 'i32', value: Number(ret) | 0 });
      else if (k === 'i64') results.push({ kind: 'i64', value: BigInt.asIntN(64, BigInt(ret)) });
      else if (k === 'f32') results.push({ kind: 'f32', value: Math.fround(ret), bits: f32ToBits(ret) });
      else if (k === 'f64') results.push({ kind: 'f64', value: Number(ret), bits: f64ToBits(ret) });
    } else if (resultKinds.length > 1 && Array.isArray(ret)) {
      resultKinds.forEach((k, idx) => {
        const val = ret[idx];
        if (k === 'i32') results.push({ kind: 'i32', value: Number(val) | 0 });
        else if (k === 'i64') results.push({ kind: 'i64', value: BigInt.asIntN(64, BigInt(val)) });
        else if (k === 'f32') results.push({ kind: 'f32', value: Math.fround(val), bits: f32ToBits(val) });
        else if (k === 'f64') results.push({ kind: 'f64', value: Number(val), bits: f64ToBits(val) });
      });
    }

    return {
      ok: true,
      trap: false,
      results,
      exitCode: 0,
      stdoutText: wasiHarness ? wasiHarness.getStdout() : '',
      stderrText: wasiHarness ? wasiHarness.getStderr() : '',
      elapsedMs,
    };
  } catch (err) {
    const elapsedMs = performance.now() - t0;
    if (err instanceof WasiExitSignal) {
      return {
        ok: true,
        trap: false,
        results: [],
        wasiExited: true,
        exitCode: err.code,
        stdoutText: wasiHarness ? wasiHarness.getStdout() : '',
        stderrText: wasiHarness ? wasiHarness.getStderr() : '',
        elapsedMs,
      };
    }
    return {
      ok: false,
      trap: true,
      error: err instanceof Error ? err.message : String(err),
      stdoutText: wasiHarness ? wasiHarness.getStdout() : '',
      stderrText: wasiHarness ? wasiHarness.getStderr() : '',
      elapsedMs,
    };
  }
}

export async function runInBrowserV8(wasmBytes, exportName, encodedArgs, sig, options = {}) {
  if (options.skipReason) {
    return { skipped: true, reason: options.skipReason };
  }
  if (typeof Worker !== 'undefined' && !options.forceMainThread) {
    const runner = options.runner || (defaultNativeRunner ??= new NativeWasmWorkerRunner());
    return runner.run(wasmBytes, exportName, encodedArgs, sig, options);
  }
  return runInBrowserV8Direct(wasmBytes, exportName, encodedArgs, sig, options);
}

export function compareParity(v8Res, bloodyRes, wasiEnabled) {
  if (bloodyRes?.timedOut) {
    return { status: 'timeout', label: 'bloodywasm Timed Out' };
  }
  if (v8Res?.timedOut) {
    if (!bloodyRes.ok && bloodyRes.trapKind === 'out_of_fuel') {
      return { status: 'fuel-guard', label: 'Fuel Guarded · Native Wasm Killed' };
    }
    return { status: 'timeout', label: 'Native Wasm Timed Out' };
  }
  if (!v8Res || v8Res.skipped) {
    return { status: 'skipped', label: 'Native Wasm Skipped' };
  }
  if (v8Res.ok && !bloodyRes.ok && bloodyRes.trapKind === 'out_of_fuel') {
    return { status: 'fuel-stop', label: 'Fuel Limit Hit · Native Unbounded' };
  }
  if (!v8Res.ok && !bloodyRes.ok) {
    return { status: 'match', label: '100% Trap Parity' };
  }
  if (v8Res.ok !== bloodyRes.ok) {
    return { status: 'mismatch', label: 'Parity Mismatch' };
  }
  if (v8Res.results.length !== bloodyRes.results.length) {
    return { status: 'mismatch', label: 'Parity Mismatch' };
  }
  for (let i = 0; i < v8Res.results.length; i++) {
    const a = v8Res.results[i];
    const b = bloodyRes.results[i];
    if (a.kind !== b.kind) return { status: 'mismatch', label: 'Parity Mismatch' };
    if (a.kind === 'f32' || a.kind === 'f64') {
      const bothNaN = Number.isNaN(a.value) && Number.isNaN(b.value);
      if (!bothNaN && a.bits !== b.bits) return { status: 'mismatch', label: 'Parity Mismatch' };
    } else if (a.value !== b.value) {
      return { status: 'mismatch', label: 'Parity Mismatch' };
    }
  }
  if (wasiEnabled) {
    if (
      v8Res.exitCode !== bloodyRes.exitCode ||
      v8Res.stdoutText !== bloodyRes.stdoutText ||
      v8Res.stderrText !== bloodyRes.stderrText
    ) {
      return { status: 'mismatch', label: 'WASI Output Mismatch' };
    }
  }
  return { status: 'match', label: '100% Exact Parity' };
}

// ============================================================================
// Browser UI Controller (only runs in a DOM environment)
// ============================================================================

async function bootBrowserApp() {
  const $ = (id) => document.getElementById(id);

  // Mount subtle WebGL2 crimson fluid backdrop (respecting reduced motion)
  let unmountFluid = null;
  let fluidActive = false;
  const toggleFluidBtn = $('toggle-fluid-btn');
  const canvas = $('bg');
  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function setFluidEnabled(enable) {
    if (enable && !fluidActive) {
      try {
        const mod = await import('./crimson-fluid.js');
        unmountFluid = mod.mountCrimsonFluid(canvas);
        fluidActive = true;
        document.body.classList.remove('fluid-off');
        toggleFluidBtn.textContent = 'Fluid FX: On';
      } catch {
        document.body.classList.add('fluid-off');
        toggleFluidBtn.textContent = 'Fluid FX: Off';
      }
    } else if (!enable) {
      if (unmountFluid) {
        unmountFluid();
        unmountFluid = null;
      }
      fluidActive = false;
      document.body.classList.add('fluid-off');
      toggleFluidBtn.textContent = 'Fluid FX: Off';
    }
  }

  toggleFluidBtn.addEventListener('click', () => {
    setFluidEnabled(!fluidActive);
  });
  setFluidEnabled(!prefersReduced);

  // Application state
  const state = {
    host: null,
    nativeRunner: typeof Worker !== 'undefined' ? new NativeWasmWorkerRunner() : null,
    activePresetId: null,
    fileName: '',
    description: '',
    wasmBytes: null,
    inspection: null,
    selectedExport: '',
    skipV8Exports: new Set(),
    activeRunId: 0,
    validationSeq: 0,
    isRunning: false,
    stage: 'idle',
  };

  // DOM references
  const runtimePill = $('runtime-pill');
  const runtimeStatusText = $('runtime-status-text');
  const hostStats = $('host-stats');
  const presetGrid = $('preset-grid');
  const dropzone = $('dropzone');
  const fileInput = $('wasm-file-input');
  const validationBadge = $('validation-badge');
  const validationErrorBox = $('validation-error-box');
  const moduleDesc = $('module-description');
  const metaName = $('meta-name');
  const metaSize = $('meta-size');
  const metaImports = $('meta-imports');
  const metaExports = $('meta-exports');
  const exportsList = $('exports-list');
  const importsSection = $('imports-section');
  const importsList = $('imports-list');
  const exportSelect = $('export-select');
  const fuelInput = $('fuel-input');
  const fuelRange = $('fuel-range');
  const fnSignature = $('fn-signature');
  const argsFields = $('args-fields');
  const strictCheck = $('strict-wasm1-check');
  const wasiCheck = $('wasi-enabled-check');
  const wasiConfigBox = $('wasi-config-box');
  const wasiArgsInput = $('wasi-args-input');
  const wasiEnvInput = $('wasi-env-input');
  const wasiStdinInput = $('wasi-stdin-input');
  const runBtn = $('run-btn');
  const cancelBtn = $('cancel-btn');
  const resetPresetBtn = $('reset-preset-btn');
  const parityBadge = $('parity-badge');
  const outcomeCard = $('outcome-card');
  const outcomeStatus = $('outcome-status');
  const outcomeTime = $('outcome-time');
  const outcomeBody = $('outcome-body');
  const stepsUsedEl = $('steps-used');
  const fuelRemainingEl = $('fuel-remaining');
  const fuelPctEl = $('fuel-pct');
  const fuelBar = $('fuel-bar');
  const v8Card = $('v8-card');
  const v8TimeEl = $('v8-time');
  const v8ResultEl = $('v8-result');
  const v8NoteEl = $('v8-note');
  const bloodyTimeEl = $('bloody-time');
  const bloodyResultEl = $('bloody-result');
  const bloodyNoteEl = $('bloody-note');
  const wasiOutputBox = $('wasi-output-box');
  const wasiExitBadge = $('wasi-exit-badge');
  const wasiStdoutEl = $('wasi-stdout');
  const wasiStderrEl = $('wasi-stderr');

  function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
  }

  function formatMs(ms) {
    if (ms < 1) return `${ms.toFixed(3)} ms`;
    if (ms < 100) return `${ms.toFixed(2)} ms`;
    return `${ms.toFixed(1)} ms`;
  }

  function syncSliderFromFuel() {
    const val = Math.max(100, Math.min(50_000_000, Number(fuelInput.value) || 1_000_000));
    fuelRange.value = Math.log10(val).toFixed(2);
  }

  function syncFuelFromSlider() {
    const raw = Math.round(10 ** Number(fuelRange.value));
    const rounded = raw < 1000 ? Math.round(raw / 50) * 50 : Math.round(raw / 1000) * 1000;
    fuelInput.value = String(Math.max(100, rounded));
  }

  fuelInput.addEventListener('input', syncSliderFromFuel);
  fuelRange.addEventListener('input', syncFuelFromSlider);

  wasiCheck.addEventListener('change', () => {
    wasiConfigBox.hidden = !wasiCheck.checked;
  });

  strictCheck.addEventListener('change', () => {
    if (state.wasmBytes && state.host) {
      runValidationCheck();
    }
  });

  // Render preset buttons
  for (const preset of BUILTIN_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-card';
    btn.dataset.presetId = preset.id;
    btn.setAttribute('role', 'tab');
    btn.innerHTML = `
      <span class="preset-title">${preset.title}</span>
      <span class="preset-tag">${preset.tag}</span>
      <span class="preset-summary">${preset.summary}</span>
    `;
    btn.addEventListener('click', () => loadPreset(preset.id, true));
    presetGrid.appendChild(btn);
  }

  function updatePresetActiveUI() {
    for (const card of presetGrid.querySelectorAll('.preset-card')) {
      const active = card.dataset.presetId === state.activePresetId;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-selected', String(active));
    }
  }

  async function runValidationCheck() {
    if (!state.host || !state.wasmBytes) return;
    const seq = ++state.validationSeq;
    const bytes = state.wasmBytes;
    const strict = strictCheck.checked;
    try {
      const v = await state.host.validate(bytes, strict);
      if (seq !== state.validationSeq || v?.cancelled) return;
      if (v.ok) {
        validationBadge.className = 'badge badge-ok';
        validationBadge.textContent = strict ? 'Valid Wasm 1.0' : 'Valid Wasm';
        validationErrorBox.hidden = true;
        validationErrorBox.textContent = '';
      } else {
        validationBadge.className = 'badge badge-error';
        validationBadge.textContent = v.trapKind || 'Invalid';
        validationErrorBox.hidden = false;
        validationErrorBox.textContent = `${v.trapKind || 'error'}: ${v.error}`;
      }
    } catch (err) {
      if (seq !== state.validationSeq) return;
      validationBadge.className = 'badge badge-error';
      validationBadge.textContent = 'Error';
      validationErrorBox.hidden = false;
      validationErrorBox.textContent = err instanceof Error ? err.message : String(err);
    }
  }

  function renderInspector() {
    const info = state.inspection;
    moduleDesc.textContent = state.description;
    metaName.textContent = state.fileName;
    metaName.title = state.fileName;
    metaSize.textContent = formatBytes(state.wasmBytes.byteLength);
    metaImports.textContent = String(info.imports.length);
    metaExports.textContent = String(info.exports.length);

    exportsList.innerHTML = '';
    if (info.exports.length === 0) {
      const li = document.createElement('li');
      li.className = 'symbol-item';
      li.innerHTML = `<span class="muted">No exports found</span>`;
      exportsList.appendChild(li);
    } else {
      for (const exp of info.exports) {
        const li = document.createElement('li');
        const isFn = exp.kind === 'function';
        li.className = 'symbol-item' + (isFn ? ' is-clickable' : '');
        if (isFn && exp.name === state.selectedExport) {
          li.classList.add('is-selected');
        }
        const sigText = isFn ? formatSignature(exp.sig) : `#${exp.index}`;
        li.innerHTML = `
          <span class="symbol-name">${escapeHtml(exp.name)}</span>
          <span class="symbol-meta">
            <span>${escapeHtml(sigText)}</span>
            <span class="kind-chip kind-${exp.kind}">${exp.kind}</span>
          </span>
        `;
        if (isFn) {
          li.addEventListener('click', () => {
            exportSelect.value = exp.name;
            onExportChanged();
          });
        }
        exportsList.appendChild(li);
      }
    }

    if (info.imports.length > 0) {
      importsSection.hidden = false;
      importsList.innerHTML = '';
      for (const imp of info.imports) {
        const li = document.createElement('li');
        li.className = 'symbol-item';
        const sigText = imp.kind === 'function' ? formatSignature(imp.sig) : '';
        li.innerHTML = `
          <span class="symbol-name">${escapeHtml(imp.module)}.${escapeHtml(imp.name)}</span>
          <span class="symbol-meta">
            <span>${escapeHtml(sigText)}</span>
            <span class="kind-chip kind-${imp.kind}">${imp.kind}</span>
          </span>
        `;
        importsList.appendChild(li);
      }
    } else {
      importsSection.hidden = true;
      importsList.innerHTML = '';
    }
  }

  function renderExportSelector(preferredExport) {
    const fnExports = state.inspection.exports.filter((e) => e.kind === 'function');
    exportSelect.innerHTML = '';
    if (fnExports.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '(no exported functions)';
      exportSelect.appendChild(opt);
      state.selectedExport = '';
      renderArgInputs();
      return;
    }

    for (const exp of fnExports) {
      const opt = document.createElement('option');
      opt.value = exp.name;
      opt.textContent = `${exp.name}  ${formatSignature(exp.sig)}`;
      exportSelect.appendChild(opt);
    }

    const match =
      fnExports.find((e) => e.name === preferredExport) ||
      fnExports.find((e) => e.name === '_start') ||
      fnExports[0];
    exportSelect.value = match.name;
    state.selectedExport = match.name;
    renderArgInputs();
  }

  function renderArgInputs() {
    const expName = state.selectedExport;
    const sig = state.inspection?.exportSignatures.get(expName) ?? { params: [], results: [] };
    fnSignature.textContent = formatSignature(sig);
    argsFields.innerHTML = '';

    // Highlight selected export in inspector list
    for (const item of exportsList.querySelectorAll('.symbol-item.is-clickable')) {
      const nameEl = item.querySelector('.symbol-name');
      item.classList.toggle('is-selected', nameEl?.textContent === expName);
    }

    if (sig.params.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'args-empty';
      empty.textContent = 'No arguments required for this export.';
      argsFields.appendChild(empty);
      return;
    }

    const preset = BUILTIN_PRESETS.find((p) => p.id === state.activePresetId);
    const defaults = preset?.defaultArgsByExport?.[expName] ?? [];

    sig.params.forEach((paramType, idx) => {
      const wrap = document.createElement('label');
      wrap.className = 'arg-box';
      const defaultVal = defaults[idx] ?? '0';
      wrap.innerHTML = `
        <span class="arg-label">
          <span>arg[${idx}]</span>
          <span class="arg-type">${paramType}</span>
        </span>
        <input
          class="input mono arg-input"
          type="text"
          data-param-type="${paramType}"
          value="${escapeHtml(String(defaultVal))}"
          spellcheck="false"
        />
      `;
      argsFields.appendChild(wrap);
    });
  }

  function onExportChanged() {
    state.selectedExport = exportSelect.value;
    renderArgInputs();
  }

  exportSelect.addEventListener('change', onExportChanged);

  function loadModuleBytes({ presetId = null, fileName, description, bytes, defaultExport, defaultFuel, wasi, skipV8Exports }) {
    if (state.isRunning) {
      cancelActiveRun(false);
    }
    state.activePresetId = presetId;
    state.fileName = fileName;
    state.description = description;
    state.wasmBytes = bytes;
    state.inspection = inspectWasmBinary(bytes);
    state.skipV8Exports = skipV8Exports ?? new Set();

    // Enrich with browser WebAssembly.Module.exports / imports if binary inspection missed anything
    updatePresetActiveUI();

    const fuel = defaultFuel ?? 2_000_000;
    fuelInput.value = String(fuel);
    syncSliderFromFuel();

    const enableWasi = wasi ? Boolean(wasi.enabled) : state.inspection.isWasi;
    wasiCheck.checked = enableWasi;
    wasiConfigBox.hidden = !enableWasi;
    wasiArgsInput.value = (wasi?.args ?? [fileName]).join('\n');
    wasiEnvInput.value = (wasi?.env ?? ['RUNTIME=bloodywasm']).join('\n');
    wasiStdinInput.value = wasi?.stdin ?? '';

    renderExportSelector(defaultExport);
    renderInspector();
    if (state.host) {
      runValidationCheck();
    }
  }

  function loadPreset(presetId, autoRun = false) {
    const preset = BUILTIN_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    loadModuleBytes({
      presetId: preset.id,
      fileName: preset.fileName,
      description: preset.description,
      bytes: preset.bytes,
      defaultExport: preset.defaultExport,
      defaultFuel: preset.defaultFuel,
      wasi: preset.wasi,
      skipV8Exports: preset.skipV8Exports,
    });
    if (autoRun && state.host) {
      executeCurrent();
    }
  }

  resetPresetBtn.addEventListener('click', () => {
    if (state.activePresetId) {
      loadPreset(state.activePresetId, true);
    } else if (state.wasmBytes) {
      loadModuleBytes({
        presetId: null,
        fileName: state.fileName,
        description: state.description,
        bytes: state.wasmBytes,
        defaultExport: state.selectedExport,
        defaultFuel: 2_000_000,
      });
    }
  });

  // Drag-and-drop & file picker
  async function handleWasmFile(file) {
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const info = inspectWasmBinary(bytes);

    // Also probe WebAssembly.compile in browser to augment exports/imports if needed
    let extraNote = '';
    try {
      const mod = await WebAssembly.compile(bytes);
      const ex = WebAssembly.Module.exports(mod);
      const im = WebAssembly.Module.imports(mod);
      extraNote = `Browser WebAssembly.compile succeeded (${im.length} imports, ${ex.length} exports).`;
    } catch (err) {
      extraNote = `Browser WebAssembly.compile note: ${err instanceof Error ? err.message : String(err)}`;
    }

    loadModuleBytes({
      presetId: null,
      fileName: file.name,
      description: `User-uploaded WebAssembly binary (${formatBytes(bytes.byteLength)}). ${extraNote}`,
      bytes,
      defaultExport: info.isWasi ? '_start' : '',
      defaultFuel: 5_000_000,
      wasi: info.isWasi
        ? {
            enabled: true,
            args: [file.name],
            env: ['RUNTIME=bloodywasm'],
            stdin: '',
          }
        : null,
    });
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) handleWasmFile(f);
    fileInput.value = '';
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragover');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const f = e.dataTransfer?.files?.[0];
    if (f) handleWasmFile(f);
  });

  function setRunningUI(running, stage = 'idle') {
    state.isRunning = running;
    state.stage = stage;
    if (cancelBtn) {
      cancelBtn.hidden = !running;
    }
  }

  function cancelActiveRun(updateUI = true) {
    if (!state.isRunning) return;
    const prevStage = state.stage;
    state.activeRunId++;
    setRunningUI(false, 'idle');

    if (state.nativeRunner) {
      state.nativeRunner.abort('Cancelled by user');
    }
    if (
      (prevStage === 'parallel' || prevStage === 'bloody') &&
      state.host &&
      typeof state.host.abortActive === 'function'
    ) {
      state.host.abortActive();
    }

    if (!updateUI) return;

    if (prevStage === 'parallel' || prevStage === 'bloody') {
      outcomeCard.className = 'outcome-card is-trap';
      outcomeStatus.textContent = 'Cancelled';
      outcomeTime.textContent = 'cancelled';
      outcomeBody.textContent = 'Execution cancelled by user (workers terminated cleanly).';
      bloodyTimeEl.textContent = 'cancelled';
      bloodyResultEl.textContent = 'Cancelled';
      bloodyNoteEl.textContent = 'bloodywasm worker terminated safely';
      v8Card?.classList.remove('is-timeout');
      v8TimeEl.textContent = 'cancelled';
      v8ResultEl.textContent = 'Cancelled';
      v8NoteEl.textContent =
        prevStage === 'parallel'
          ? 'Native browser Wasm worker terminated safely'
          : 'Not started';
      parityBadge.className = 'badge badge-warn';
      parityBadge.textContent = 'Run Cancelled';
    } else if (prevStage === 'native') {
      v8Card?.classList.remove('is-timeout');
      v8TimeEl.textContent = 'cancelled';
      v8ResultEl.textContent = 'Cancelled by user';
      v8NoteEl.textContent = 'Native browser Wasm worker terminated safely';
      parityBadge.className = 'badge badge-warn';
      parityBadge.textContent = 'Native Wasm Cancelled';
    }
  }

  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => cancelActiveRun(true));
  }

  function renderBloodyResult(bloodyRes, maxSteps, wasiOpts) {
    // Update Primary Outcome
    outcomeTime.textContent = bloodyRes.timedOut
      ? `${formatMs(bloodyRes.elapsedMs)} · watchdog`
      : `${formatMs(bloodyRes.elapsedMs)} · ${bloodyRes.steps.toLocaleString()} steps`;
    if (bloodyRes.ok) {
      outcomeCard.className = 'outcome-card is-ok';
      outcomeStatus.textContent = bloodyRes.wasiExited
        ? `WASI Exited (code ${bloodyRes.exitCode})`
        : 'Execution Succeeded';
      if (bloodyRes.results.length > 0) {
        outcomeBody.textContent = bloodyRes.results.map(formatVal).join(', ');
      } else if (wasiOpts.enabled) {
        outcomeBody.textContent = `() — WASI completed with exit code ${bloodyRes.exitCode}`;
      } else {
        outcomeBody.textContent = '() (void)';
      }
    } else {
      outcomeCard.className = 'outcome-card is-trap';
      outcomeStatus.textContent = bloodyRes.timedOut
        ? 'Worker Watchdog Timeout'
        : `Trapped · ${bloodyRes.trapKind || 'error'}`;
      outcomeBody.textContent = bloodyRes.error || bloodyRes.trapKind || 'Execution trapped';
    }

    // Update Fuel Meter
    const used = bloodyRes.steps;
    const remaining = Math.max(0, maxSteps - used);
    const pct = Math.min(100, (used / maxSteps) * 100);
    stepsUsedEl.textContent = used.toLocaleString();
    fuelRemainingEl.textContent = remaining.toLocaleString();
    fuelPctEl.textContent = pct < 0.1 && used > 0 ? '<0.1%' : `${pct.toFixed(1)}%`;
    fuelBar.style.width = `${Math.max(used > 0 ? 1.5 : 0, pct)}%`;
    fuelBar.classList.toggle('is-exhausted', bloodyRes.trapKind === 'out_of_fuel' || Boolean(bloodyRes.timedOut));
    fuelBar.parentElement?.setAttribute('aria-valuenow', String(Math.round(pct)));

    // Update bloodywasm.wasm side
    bloodyTimeEl.textContent = formatMs(bloodyRes.elapsedMs);
    if (bloodyRes.ok) {
      bloodyResultEl.textContent =
        bloodyRes.results.length > 0
          ? bloodyRes.results.map(formatVal).join(', ')
          : wasiOpts.enabled
            ? `exit(${bloodyRes.exitCode})`
            : '() (void)';
      bloodyNoteEl.textContent = `${bloodyRes.steps.toLocaleString()} VM steps · 0 host syscalls`;
    } else if (bloodyRes.timedOut) {
      bloodyResultEl.textContent = 'TIMED OUT (worker killed)';
      bloodyNoteEl.textContent = bloodyRes.error;
    } else {
      bloodyResultEl.textContent = `TRAP: ${bloodyRes.trapKind}`;
      bloodyNoteEl.textContent =
        bloodyRes.trapKind === 'out_of_fuel'
          ? `${bloodyRes.steps.toLocaleString()} VM steps · deterministic fuel guard`
          : bloodyRes.error || 'Deterministic pure-Blood trap';
    }

    // WASI output viewer
    const showWasi =
      wasiOpts.enabled ||
      bloodyRes.wasiExited ||
      bloodyRes.stdoutText.length > 0 ||
      bloodyRes.stderrText.length > 0;
    wasiOutputBox.hidden = !showWasi;
    if (showWasi) {
      wasiExitBadge.textContent = `exit ${bloodyRes.exitCode}`;
      wasiExitBadge.className =
        bloodyRes.exitCode === 0 ? 'badge badge-ok' : 'badge badge-warn';
      wasiStdoutEl.textContent = bloodyRes.stdoutText || '(empty)';
      wasiStderrEl.textContent = bloodyRes.stderrText || '(empty)';
    }
  }

  function renderNativeCard(v8Res, wasiOpts) {
    v8Card?.classList.toggle('is-timeout', Boolean(v8Res?.timedOut));

    if (v8Res.timedOut) {
      const sec = formatTimeoutSec(v8Res.timeoutMs || 1500);
      v8TimeEl.textContent = `>${sec}s (killed)`;
      v8ResultEl.textContent = `TIMED OUT (${sec}s watchdog)`;
      v8NoteEl.textContent = v8Res.error;
    } else if (v8Res.skipped) {
      v8TimeEl.textContent = 'skipped';
      v8ResultEl.textContent = 'Not executed in native Wasm';
      v8NoteEl.textContent = v8Res.reason;
    } else if (v8Res.ok) {
      v8TimeEl.textContent = formatMs(v8Res.elapsedMs);
      v8ResultEl.textContent =
        v8Res.results.length > 0
          ? v8Res.results.map(formatVal).join(', ')
          : wasiOpts.enabled
            ? `exit(${v8Res.exitCode})`
            : '() (void)';
      v8NoteEl.textContent = wasiOpts.enabled
        ? 'Native browser Wasm + JS WASI shim (worker)'
        : 'Native browser JIT oracle (isolated worker)';
    } else {
      v8TimeEl.textContent = formatMs(v8Res.elapsedMs);
      v8ResultEl.textContent = 'TRAP (WebAssembly.RuntimeError)';
      v8NoteEl.textContent = v8Res.error || 'Trapped in native browser Wasm';
    }
  }

  function renderNativeAndParity(v8Res, bloodyRes, wasiOpts) {
    renderNativeCard(v8Res, wasiOpts);

    // Parity badge
    const parity = compareParity(v8Res, bloodyRes, wasiOpts.enabled);
    if (parity.status === 'match') {
      parityBadge.className = 'badge badge-ok';
      parityBadge.textContent = `✓ ${parity.label}`;
    } else if (parity.status === 'fuel-guard') {
      parityBadge.className = 'badge badge-fuel';
      parityBadge.textContent = `⚡ ${parity.label}`;
    } else if (parity.status === 'fuel-stop' || parity.status === 'skipped' || parity.status === 'timeout') {
      parityBadge.className = 'badge badge-warn';
      parityBadge.textContent = parity.label;
    } else {
      parityBadge.className = 'badge badge-error';
      parityBadge.textContent = `✕ ${parity.label}`;
    }
  }

  // Execution handler (runs bloodywasm.wasm + native browser Wasm workers in parallel)
  async function executeCurrent() {
    if (!state.host || !state.wasmBytes) return;

    // Abort any previous in-flight run cleanly before starting the new one
    if (state.isRunning) {
      cancelActiveRun(false);
    }

    const expName = state.selectedExport;
    if (!expName) {
      outcomeCard.className = 'outcome-card is-trap';
      outcomeStatus.textContent = 'No Export';
      outcomeBody.textContent = 'This module has no exported functions to invoke.';
      return;
    }

    let encodedArgs;
    try {
      const inputs = [...argsFields.querySelectorAll('.arg-input')];
      encodedArgs = inputs.map((el) => encodeVal(el.dataset.paramType, el.value));
    } catch (err) {
      outcomeCard.className = 'outcome-card is-trap';
      outcomeStatus.textContent = 'Invalid Argument';
      outcomeBody.textContent = err instanceof Error ? err.message : String(err);
      return;
    }

    const runId = ++state.activeRunId;
    const wasmBytes = state.wasmBytes;
    const maxSteps = Math.max(1, Math.floor(Number(fuelInput.value) || 2_000_000));
    const wasiOpts = wasiCheck.checked
      ? {
          enabled: true,
          args: wasiArgsInput.value
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l.length > 0),
          env: wasiEnvInput.value
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l.length > 0),
          stdin: wasiStdinInput.value,
        }
      : { enabled: false };

    const sig = state.inspection?.exportSignatures.get(expName) ?? { params: [], results: [] };
    const skipReason = state.skipV8Exports.has(expName)
      ? 'Skipped in native browser Wasm (infinite loop has no fuel metering)'
      : null;
    const nativeCeilingMs = 1500;

    setRunningUI(true, skipReason ? 'bloody' : 'parallel');
    v8Card?.classList.remove('is-timeout');
    outcomeCard.className = 'outcome-card is-running';
    outcomeStatus.textContent = skipReason
      ? 'Running in bloodywasm.wasm worker…'
      : 'Running bloodywasm.wasm & native Wasm in parallel…';
    outcomeTime.textContent = 'running…';
    parityBadge.className = 'badge badge-running';
    parityBadge.textContent = 'Running…';
    bloodyTimeEl.textContent = 'running…';
    bloodyResultEl.textContent = 'Executing…';
    bloodyNoteEl.textContent = 'Isolated worker · 10.0s watchdog';

    if (skipReason) {
      v8TimeEl.textContent = 'skipped';
      v8ResultEl.textContent = 'Not executed in native Wasm';
      v8NoteEl.textContent = skipReason;
    } else {
      v8TimeEl.textContent = 'running…';
      v8ResultEl.textContent = 'Running in isolated worker…';
      v8NoteEl.textContent = `Parallel worker · ${formatTimeoutSec(nativeCeilingMs)}s watchdog ceiling`;
    }

    // Launch BOTH bloodywasm.wasm worker and native-worker.js in parallel at t=0
    let bloodyDone = false;
    let v8Settled = false;
    let v8ResImmediate = null;

    const bloodyPromise = state.host.isWorker
      ? state.host.run(wasmBytes, expName, encodedArgs, {
          strictWasm1: strictCheck.checked,
          maxSteps,
          wasi: wasiOpts,
          timeoutMs: 10_000,
        })
      : Promise.resolve().then(() =>
          state.host.run(wasmBytes, expName, encodedArgs, {
            strictWasm1: strictCheck.checked,
            maxSteps,
            wasi: wasiOpts,
            timeoutMs: 10_000,
          })
        );

    const v8Promise = runInBrowserV8(wasmBytes, expName, encodedArgs, sig, {
      wasi: wasiOpts,
      skipReason,
      timeoutMs: nativeCeilingMs,
      runner: state.nativeRunner,
    }).then((res) => {
      v8Settled = true;
      v8ResImmediate = res;
      if (runId === state.activeRunId && !res?.cancelled && !bloodyDone) {
        renderNativeCard(res, wasiOpts);
      }
      return res;
    });

    // 1. Await bloodywasm.wasm and render immediately when ready
    let bloodyRes;
    try {
      bloodyRes = await bloodyPromise;
    } catch (err) {
      bloodyDone = true;
      if (runId !== state.activeRunId) return;
      if (state.nativeRunner) {
        state.nativeRunner.abort('bloodywasm worker error');
      }
      setRunningUI(false, 'idle');
      outcomeCard.className = 'outcome-card is-trap';
      outcomeStatus.textContent = 'Worker Error';
      outcomeTime.textContent = 'error';
      outcomeBody.textContent = err instanceof Error ? err.message : String(err);
      parityBadge.className = 'badge badge-error';
      parityBadge.textContent = 'Execution Error';
      return;
    }

    bloodyDone = true;
    if (runId !== state.activeRunId || bloodyRes?.cancelled) return;

    renderBloodyResult(bloodyRes, maxSteps, wasiOpts);

    // 2. If native browser Wasm already finished in parallel, render parity immediately!
    if (v8Settled) {
      if (v8ResImmediate?.cancelled) return;
      renderNativeAndParity(v8ResImmediate, bloodyRes, wasiOpts);
      setRunningUI(false, 'idle');
      return;
    }

    // 3. Native worker is still running: handle bloodywasm timeout or tighten watchdog on out_of_fuel
    if (bloodyRes.timedOut) {
      if (state.nativeRunner) {
        state.nativeRunner.abort('bloodywasm worker timed out');
      }
      renderNativeAndParity(
        {
          skipped: true,
          reason: 'Skipped in native browser Wasm (bloodywasm worker timed out)',
        },
        bloodyRes,
        wasiOpts
      );
      setRunningUI(false, 'idle');
      return;
    }

    setRunningUI(true, 'native');
    if (bloodyRes.trapKind === 'out_of_fuel' && state.nativeRunner) {
      const bloodyElapsedMs = Math.max(0, Number(bloodyRes.elapsedMs || 0));
      const tightDeadlineMs = Math.min(500, Math.max(250, Math.ceil(bloodyElapsedMs * 2)));
      state.nativeRunner.tightenDeadline(tightDeadlineMs);
      if (state.nativeRunner.isActive()) {
        const sec = formatTimeoutSec(tightDeadlineMs);
        v8NoteEl.textContent = `Adaptive watchdog tightened (${sec}s limit — tab stays responsive)`;
        parityBadge.className = 'badge badge-running';
        parityBadge.textContent = 'Checking native Wasm…';
      }
    } else {
      parityBadge.className = 'badge badge-running';
      parityBadge.textContent = 'Checking native Wasm…';
    }

    const v8Res = await v8Promise;
    if (runId !== state.activeRunId || v8Res?.cancelled) return;

    renderNativeAndParity(v8Res, bloodyRes, wasiOpts);
    setRunningUI(false, 'idle');
  }

  runBtn.addEventListener('click', executeCurrent);
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !runBtn.disabled) {
      e.preventDefault();
      executeCurrent();
    }
  });

  // Load first preset immediately so UI is populated while bloodywasm.wasm compiles
  loadPreset('fibonacci', false);

  // Boot ./bloodywasm.wasm in an isolated Web Worker (fallback to main thread only if Worker is unavailable)
  try {
    if (typeof Worker !== 'undefined') {
      try {
        state.host = await BloodyWasmWorkerHost.load('./bloodywasm.wasm');
      } catch (workerErr) {
        console.warn('[bloodywasm] Worker boot failed, falling back to main thread:', workerErr);
        state.host = await BloodyWasmHost.load('./bloodywasm.wasm');
      }
    } else {
      state.host = await BloodyWasmHost.load('./bloodywasm.wasm');
    }
    const modeLabel = state.host.isWorker ? 'worker' : 'main thread';
    runtimePill.className = 'runtime-pill is-ready';
    runtimeStatusText.textContent = `bloodywasm.wasm ready · ${formatBytes(state.host.byteLength)} · 0 imports`;
    hostStats.textContent = `Host: bloodywasm.wasm (${formatBytes(state.host.byteLength)}, ABI v${state.host.abiVersion}, ${state.host.importCount} imports, ${modeLabel}, booted in ${formatMs(state.host.loadMs)})`;
    runBtn.disabled = false;
    await runValidationCheck();
    await executeCurrent();
  } catch (err) {
    runtimePill.className = 'runtime-pill is-error';
    runtimeStatusText.textContent = 'Failed to load bloodywasm.wasm';
    hostStats.textContent = `Load error: ${err instanceof Error ? err.message : String(err)}`;
    outcomeCard.className = 'outcome-card is-trap';
    outcomeStatus.textContent = 'Runtime Load Error';
    outcomeBody.textContent = err instanceof Error ? err.message : String(err);
  }
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

if (typeof document !== 'undefined') {
  bootBrowserApp();
}
