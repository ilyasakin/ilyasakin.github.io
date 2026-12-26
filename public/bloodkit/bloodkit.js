/**
 * bloodkit zero-import WebAssembly runtime wrapper.
 * Compiles the Wasm module, verifies WebAssembly.Module.imports(mod).length === 0,
 * instantiates with an empty import object `{}`, and exposes the JSON RunRequest/RunResponse ABI.
 */
export class BloodkitWasm {
  constructor(instance, meta = {}) {
    this.e = instance.exports;
    if (typeof this.e.__wasm_call_ctors === 'function') {
      this.e.__wasm_call_ctors();
    }
    this.enc = new TextEncoder();
    this.dec = new TextDecoder();
    this.meta = {
      byteLength: meta.byteLength ?? 0,
      importCount: meta.importCount ?? 0,
      imports: meta.imports ?? [],
      exportCount: meta.exportCount ?? 0,
      exports: meta.exports ?? [],
      zeroImports: (meta.importCount ?? 0) === 0,
      loadMs: meta.loadMs ?? 0,
      wasmUrl: meta.wasmUrl ?? './bloodkit.wasm',
    };
  }

  static async load(wasmUrl = './bloodkit.wasm') {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const res = await fetch(wasmUrl);
    if (!res.ok) {
      throw new Error(
        `Failed to load ${wasmUrl} (HTTP ${res.status}). Build it with ./scripts/build.sh.`
      );
    }
    const bytes = await res.arrayBuffer();
    const mod = await WebAssembly.compile(bytes);
    const imports = WebAssembly.Module.imports(mod);
    const exportsList = WebAssembly.Module.exports(mod);
    const instance = await WebAssembly.instantiate(mod, {});
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    return new BloodkitWasm(instance, {
      byteLength: bytes.byteLength,
      importCount: imports.length,
      imports: imports.map((im) => `${im.module}.${im.name}`),
      exportCount: exportsList.length,
      exports: exportsList.map((ex) => ex.name),
      loadMs: Math.max(0, t1 - t0),
      wasmUrl,
    });
  }

  /**
   * Executes a RunRequest against the Wasm module and returns the parsed RunResponse.
   * Request schema:  { script, stdin?, cwd?, files?: [{path, content}], env?: [{key, value}] }
   * Response schema: { exit_code, stdout, stderr, changes: [{path, deleted, content}] }
   */
  run(request) {
    const reqJson = JSON.stringify(request);
    const reqBytes = this.enc.encode(reqJson);
    const inAllocLen = Math.max(1, reqBytes.length);
    const inPtr = this.e.blood_alloc(inAllocLen, 16) >>> 0;
    let outCap = 256 * 1024;
    let outPtr = this.e.blood_alloc(outCap, 16) >>> 0;
    try {
      new Uint8Array(this.e.memory.buffer, inPtr, reqBytes.length).set(reqBytes);
      let n = Number(this.e.bloodkit_run_json(inPtr, reqBytes.length, outPtr, outCap));
      if (n < 0) {
        this.e.blood_free(outPtr, outCap);
        outCap = -n + 1024;
        outPtr = this.e.blood_alloc(outCap, 16) >>> 0;
        new Uint8Array(this.e.memory.buffer, inPtr, reqBytes.length).set(reqBytes);
        n = Number(this.e.bloodkit_run_json(inPtr, reqBytes.length, outPtr, outCap));
      }
      if (n < 0) {
        throw new Error(`bloodkit Wasm output buffer allocation failed (code ${n})`);
      }
      const raw = this.dec.decode(new Uint8Array(this.e.memory.buffer, outPtr, n));
      return JSON.parse(raw);
    } finally {
      this.e.blood_free(inPtr, inAllocLen);
      this.e.blood_free(outPtr, outCap);
    }
  }

  /**
   * Executes a RunRequest and returns { response, durationMs, requestBytes, responseBytes }.
   */
  runWithStats(request) {
    const reqJson = JSON.stringify(request);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const response = this.run(request);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const resJson = JSON.stringify(response);
    return {
      response,
      durationMs: Math.max(0, t1 - t0),
      requestBytes: this.enc.encode(reqJson).length,
      responseBytes: this.enc.encode(resJson).length,
    };
  }
}
