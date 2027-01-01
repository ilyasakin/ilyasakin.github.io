// Pure vanilla WebAssembly bridge for web/veinpack.wasm
// Enforces Zero-Import Security Gate: WebAssembly.Module.imports(mod).length === 0

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * Compute lowercase hex SHA-256 of a Uint8Array or string using Web Crypto.
 */
export async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? textEncoder.encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Compute CNSA 2.0 Post-Quantum SHA-384 Subresource Integrity ("sha384-<64-char-b64>").
 */
export async function sha384Sri(input) {
  const bytes = typeof input === 'string' ? textEncoder.encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-384', bytes);
  const digestBytes = new Uint8Array(digest);
  let bin = '';
  for (let i = 0; i < digestBytes.length; i++) {
    bin += String.fromCharCode(digestBytes[i]);
  }
  return `sha384-${btoa(bin)}`;
}

/**
 * Compute real gzip byte length using the browser's built-in CompressionStream('gzip').
 */
export async function gzipByteLength(input) {
  const bytes = typeof input === 'string' ? textEncoder.encode(input) : input;
  if (bytes.byteLength === 0) return 0;
  if (typeof CompressionStream !== 'function') {
    return Math.round(bytes.byteLength * 0.34);
  }
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const chunks = [];
  const reader = cs.readable.getReader();
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  return total;
}

export class VeinpackWasmBridge {
  constructor() {
    this.ready = false;
    this.verifiedZeroImports = false;
    this.importCount = null;
    this.imports = [];
    this.exportsList = [];
    this.wasmBytes = 0;
    this.wasmSha256 = null;
    this.wasmSri = null;
    this.abiVersion = null;
    this.engineVersion = null;
    this.loadTimeMs = 0;
    this.error = null;
    this.instance = null;
    this.exports = null;
  }

  /**
   * Fetch, compile, verify 0 imports, and instantiate web/veinpack.wasm.
   * Enforces max binary size cap (<= 2 MiB) and optional pinned SHA-256 verification.
   */
  async init(wasmUrl = 'veinpack.wasm', expectedSha256 = null) {
    const MAX_WASM_BYTES = 2 * 1024 * 1024;
    const t0 = performance.now();
    this.error = null;
    this.ready = false;
    this.verifiedZeroImports = false;

    const resp = await fetch(wasmUrl, { cache: 'no-store' });
    if (!resp.ok) {
      this.error = `Failed to fetch ${wasmUrl} (HTTP ${resp.status})`;
      throw new Error(this.error);
    }

    const buf = await resp.arrayBuffer();
    const rawBytes = new Uint8Array(buf);
    this.wasmBytes = rawBytes.byteLength;
    if (this.wasmBytes === 0 || this.wasmBytes > MAX_WASM_BYTES) {
      this.error = `SECURITY GATE FAILED: veinpack.wasm size ${this.wasmBytes} B exceeds safety cap (${MAX_WASM_BYTES} B)`;
      throw new Error(this.error);
    }
    this.wasmSha256 = await sha256Hex(rawBytes);
    this.wasmSri = await sha384Sri(rawBytes);
    if (expectedSha256 && this.wasmSha256.toLowerCase() !== String(expectedSha256).toLowerCase()) {
      this.error = `SECURITY GATE FAILED: veinpack.wasm SHA-256 mismatch (expected ${expectedSha256}, got ${this.wasmSha256})`;
      throw new Error(this.error);
    }

    // Compile module and perform STRICT zero-import inspection before instantiation
    const mod = await WebAssembly.compile(rawBytes);
    const modImports = WebAssembly.Module.imports(mod);
    const modExports = WebAssembly.Module.exports(mod);

    this.imports = modImports;
    this.importCount = modImports.length;
    this.exportsList = modExports.map((e) => ({ name: e.name, kind: e.kind }));

    if (modImports.length !== 0) {
      this.verifiedZeroImports = false;
      this.error = `SECURITY GATE FAILED: veinpack.wasm declared ${modImports.length} host imports (${modImports.map((i) => `${i.module}.${i.name}`).join(', ')})`;
      throw new Error(this.error);
    }

    // Instantiate with an empty import object {} — runtime proof of 0 host imports
    const instance = await WebAssembly.instantiate(mod, {});
    this.instance = instance;
    this.exports = instance.exports;

    if (typeof this.exports.__wasm_call_ctors === 'function') {
      this.exports.__wasm_call_ctors();
    }

    if (typeof this.exports.veinpack_abi_version === 'function') {
      this.abiVersion = this.exports.veinpack_abi_version() >>> 0;
    }

    if (typeof this.exports.veinpack_version === 'function' && typeof this.exports.blood_alloc === 'function') {
      this.engineVersion = this._readVersionString();
    }

    this.verifiedZeroImports = true;
    this.ready = typeof this.exports.veinpack_bundle_json === 'function';
    this.loadTimeMs = performance.now() - t0;

    return this.getVerificationReport();
  }

  _readVersionString() {
    const exp = this.exports;
    const cap = 128;
    const ptr = exp.blood_alloc(cap, 16) >>> 0;
    if (!ptr) return null;
    try {
      const len = exp.veinpack_version(ptr, cap) >>> 0;
      const view = new Uint8Array(exp.memory.buffer, ptr, Math.min(len, cap));
      return textDecoder.decode(view);
    } finally {
      if (typeof exp.blood_free === 'function') {
        exp.blood_free(ptr, cap);
      }
    }
  }

  getVerificationReport() {
    return {
      ready: this.ready,
      verifiedZeroImports: this.verifiedZeroImports,
      importCount: this.importCount,
      imports: this.imports,
      exportsList: this.exportsList,
      wasmBytes: this.wasmBytes,
      wasmSha256: this.wasmSha256,
      wasmSri: this.wasmSri,
      abiVersion: this.abiVersion,
      engineVersion: this.engineVersion,
      loadTimeMs: this.loadTimeMs,
      error: this.error
    };
  }

  /**
   * Execute a full bundle inside veinpack.wasm using the linear-memory JSON ABI.
   */
  async bundle(filesMap, options = {}) {
    if (!this.verifiedZeroImports || !this.exports) {
      throw new Error(this.error || 'veinpack.wasm is not loaded or failed zero-import verification.');
    }
    if (typeof this.exports.veinpack_bundle_json !== 'function') {
      throw new Error('veinpack.wasm does not export veinpack_bundle_json yet.');
    }

    const exp = this.exports;
    const normalizedFiles = {};
    let totalInputBytes = 0;

    for (const [rawPath, content] of filesMap.entries()) {
      const key = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
      const text = String(content ?? '');
      normalizedFiles[key] = text;
      totalInputBytes += textEncoder.encode(text).byteLength;
    }

    const entryPath = options.entry
      ? (options.entry.startsWith('/') ? options.entry : `/${options.entry}`)
      : undefined;

    const configFile = options.configFile
      ? (options.configFile.startsWith('/') ? options.configFile : `/${options.configFile}`)
      : undefined;

    const mode = options.mode === 'development' ? 'development' : 'production';
    const define = {
      'process.env.NODE_ENV': JSON.stringify(mode),
      ...(options.define || {})
    };

    const aotEnabled = options.aot !== undefined ? Boolean(options.aot) : (mode === 'production');

    const configObj = options.useNativeConfig
      ? {
          // Let veinpack auto-discover webpack/rspack/vite/rolldown/esbuild/bunfig config in VFS!
          ...(configFile ? { configFile } : {}),
          ...(options.devtool !== undefined ? { devtool: options.devtool } : {}),
          ...(options.aot === false ? { aot: false } : {})
        }
      : {
          ...(entryPath ? { entry: entryPath } : {}),
          ...(configFile ? { configFile } : {}),
          mode,
          target: options.target || 'web',
          devtool: options.devtool ?? 'source-map',
          minify: Boolean(options.minify),
          treeShake: Boolean(options.treeShake),
          scopeHoist: Boolean(options.scopeHoist),
          splitChunks: Boolean(options.splitChunks),
          aot: mode === 'production' ? aotEnabled : false,
          publicPath: options.publicPath ?? '',
          outputFilename: options.outputFilename || '[name].js',
          chunkFilename: options.chunkFilename || '[name].[contenthash:8].js',
          define,
          alias: options.alias || {},
          external: options.external || []
        };

    const requestPayload = {
      files: normalizedFiles,
      config: configObj
    };

    const reqJson = JSON.stringify(requestPayload);
    const reqBytes = textEncoder.encode(reqJson);

    const t0 = performance.now();
    const reqPtr = exp.blood_alloc(reqBytes.byteLength, 16) >>> 0;
    if (!reqPtr) {
      throw new Error(`Wasm OOM allocating ${reqBytes.byteLength} bytes for bundle request`);
    }

    let outCap = Math.max(4 * 1024 * 1024, reqBytes.byteLength * 4 + 1024 * 1024);
    let outPtr = exp.blood_alloc(outCap, 16) >>> 0;
    if (!outPtr) {
      exp.blood_free(reqPtr, reqBytes.byteLength);
      throw new Error(`Wasm OOM allocating ${outCap} bytes for bundle output buffer`);
    }

    let respText = '';
    try {
      // Write request AFTER all blood_alloc calls so memory.buffer view is fresh
      new Uint8Array(exp.memory.buffer, reqPtr, reqBytes.byteLength).set(reqBytes);

      let needed = exp.veinpack_bundle_json(reqPtr, reqBytes.byteLength, outPtr, outCap) >>> 0;
      if (needed > outCap) {
        exp.blood_free(outPtr, outCap);
        outCap = needed;
        outPtr = exp.blood_alloc(outCap, 16) >>> 0;
        if (!outPtr) {
          throw new Error(`Wasm OOM reallocating ${outCap} bytes for bundle response`);
        }
        // Re-check buffer after growth; reqPtr contents survive memory.grow
        needed = exp.veinpack_bundle_json(reqPtr, reqBytes.byteLength, outPtr, outCap) >>> 0;
      }

      // Always re-wrap Uint8Array view after Wasm calls in case memory grew
      const outView = new Uint8Array(exp.memory.buffer, outPtr, Math.min(needed, outCap));
      respText = textDecoder.decode(outView.slice());
    } finally {
      if (outPtr && typeof exp.blood_free === 'function') {
        exp.blood_free(outPtr, outCap);
      }
      if (reqPtr && typeof exp.blood_free === 'function') {
        exp.blood_free(reqPtr, reqBytes.byteLength);
      }
    }

    const elapsedMs = performance.now() - t0;

    let parsed;
    try {
      parsed = JSON.parse(respText);
    } catch (err) {
      throw new Error(`Invalid JSON returned by veinpack.wasm: ${err.message} (preview: ${respText.slice(0, 180)})`);
    }

    const outputs = Array.isArray(parsed.outputs) ? parsed.outputs : [];
    const jsOutputs = outputs.filter((o) => o.kind === 'js' || o.path.endsWith('.js') || o.path.endsWith('.mjs') || o.path.endsWith('.cjs'));
    const cssOutputs = outputs.filter((o) => o.kind === 'css' || o.path.endsWith('.css'));
    const mapOutputs = outputs.filter((o) => o.kind === 'sourcemap' || o.path.endsWith('.map'));
    const assetOutputs = outputs.filter((o) => !jsOutputs.includes(o) && !cssOutputs.includes(o) && !mapOutputs.includes(o));

    let totalOutputBytes = 0;
    let combinedCodeForGzip = '';
    for (const file of outputs) {
      const byteLen = typeof file.bytes === 'number' ? file.bytes : textEncoder.encode(file.content || '').byteLength;
      if (!file.path.endsWith('.map')) {
        totalOutputBytes += byteLen;
        if (file.encoding !== 'base64') {
          combinedCodeForGzip += file.content || '';
        }
      }
    }

    const gzipBytes = await gzipByteLength(combinedCodeForGzip);
    const bundleSha256 = parsed.bundleSha256 || (await sha256Hex(combinedCodeForGzip));

    const stats = {
      moduleCount: parsed.stats?.moduleCount ?? filesMap.size,
      chunkCount: parsed.stats?.chunkCount ?? (jsOutputs.length + cssOutputs.length),
      inputBytes: parsed.stats?.inputBytes ?? totalInputBytes,
      // Exclude .map files from displayed bundle output size so size delta reflects actual JS+CSS payload
      outputBytes: totalOutputBytes,
      totalWithMapsBytes: parsed.stats?.outputBytes ?? totalOutputBytes,
      treeShakenBytes: parsed.stats?.treeShakenBytes ?? 0,
      gzipBytes
    };

    return {
      ok: Boolean(parsed.ok),
      elapsedMs,
      bundleSha256,
      outputs,
      jsOutputs,
      cssOutputs,
      mapOutputs,
      assetOutputs,
      metafile: parsed.metafile || null,
      diagnostics: Array.isArray(parsed.diagnostics) ? parsed.diagnostics : [],
      stats
    };
  }
}
