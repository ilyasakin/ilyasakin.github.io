/**
 * Isolated classic Web Worker for bloodywasm.wasm execution.
 *
 * Loads ./bloodywasm.wasm (0 imports!) once inside the worker and handles
 * validate and run messages off the main UI thread so large max_steps budgets
 * never stall browser rendering or animations.
 *
 * Intentionally uses classic worker syntax (zero import/export statements) for
 * universal compatibility across Safari, Chrome, and Firefox under subpaths.
 */

'use strict';

var textEncoder = new TextEncoder();
var textDecoder = new TextDecoder();

var state = {
  instance: null,
  module: null,
  exports: null,
  defaultOutCap: 64 * 1024,
  byteLength: 0,
  loadMs: 0,
  abiVersion: 1,
  importCount: 0,
  initPromise: null,
};

function bytesToHex(bytes) {
  var arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  var out = new Array(arr.length);
  for (var i = 0; i < arr.length; i++) {
    var h = arr[i].toString(16);
    out[i] = h.length < 2 ? '0' + h : h;
  }
  return out.join('');
}

function hexToBytes(hex) {
  if (!hex || (hex.length & 1) !== 0) return new Uint8Array(0);
  var out = new Uint8Array(hex.length >>> 1);
  for (var i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function ensureLoaded(wasmUrl) {
  if (state.exports) {
    return {
      byteLength: state.byteLength,
      loadMs: state.loadMs,
      abiVersion: state.abiVersion,
      importCount: state.importCount,
    };
  }
  if (state.initPromise) {
    return state.initPromise;
  }

  var resolvedUrl = wasmUrl
    ? new URL(wasmUrl, self.location.href).href
    : new URL('./bloodywasm.wasm', self.location.href).href;

  state.initPromise = (async function () {
    var t0 = performance.now();
    var resp = await fetch(resolvedUrl);
    if (!resp.ok) {
      throw new Error('Failed to fetch ' + resolvedUrl + ': HTTP ' + resp.status);
    }
    var bytes = new Uint8Array(await resp.arrayBuffer());
    var wasmMod = await WebAssembly.compile(bytes);
    var imports = WebAssembly.Module.imports(wasmMod);
    if (imports.length !== 0) {
      throw new Error(
        'Expected 0 imports in bloodywasm.wasm, found ' + imports.length
      );
    }

    var instance = await WebAssembly.instantiate(wasmMod, {});
    var e = instance.exports;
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

    state.instance = instance;
    state.module = wasmMod;
    state.exports = e;
    state.byteLength = bytes.byteLength;
    state.loadMs = performance.now() - t0;
    state.abiVersion =
      typeof e.bloodywasm_abi_version === 'function'
        ? Number(e.bloodywasm_abi_version()) >>> 0
        : 1;
    state.importCount = imports.length;

    return {
      byteLength: state.byteLength,
      loadMs: state.loadMs,
      abiVersion: state.abiVersion,
      importCount: state.importCount,
    };
  })();

  try {
    return await state.initPromise;
  } catch (err) {
    state.initPromise = null;
    throw err;
  }
}

function rawRunJson(request) {
  var e = state.exports;
  var reqBytes = textEncoder.encode(JSON.stringify(request));
  var inLen = reqBytes.length;
  var inPtr = inLen > 0 ? e.blood_alloc(inLen, 16) >>> 0 : 0;
  if (inLen > 0 && inPtr === 0) {
    throw new Error('blood_alloc(' + inLen + ') failed');
  }

  var outCap = state.defaultOutCap;
  var outPtr = e.blood_alloc(outCap, 16) >>> 0;
  if (outPtr === 0) {
    if (inPtr !== 0) e.blood_free(inPtr, inLen);
    throw new Error('blood_alloc(' + outCap + ') failed');
  }

  try {
    if (inLen > 0) {
      new Uint8Array(e.memory.buffer, inPtr, inLen).set(reqBytes);
    }

    var n = Number(e.bloodywasm_run_json(inPtr, inLen, outPtr, outCap));
    if (n < 0) {
      var needed = -n;
      e.blood_free(outPtr, outCap);
      outPtr = 0;
      outCap = needed;
      outPtr = e.blood_alloc(outCap, 16) >>> 0;
      if (outPtr === 0) {
        throw new Error('blood_alloc(' + outCap + ') failed on retry');
      }
      n = Number(e.bloodywasm_run_json(inPtr, inLen, outPtr, outCap));
      if (n < 0) {
        throw new Error('bloodywasm_run_json retry returned ' + n);
      }
    }

    var respBytes = new Uint8Array(e.memory.buffer, outPtr, n);
    return JSON.parse(textDecoder.decode(respBytes));
  } finally {
    if (inPtr !== 0) e.blood_free(inPtr, inLen);
    if (outPtr !== 0) e.blood_free(outPtr, outCap);
  }
}

async function handleValidate(msg) {
  await ensureLoaded(msg.wasmUrl);
  var raw = rawRunJson({
    wasm_hex: bytesToHex(msg.wasmBytes),
    mode: 'validate',
    strict_wasm1: Boolean(msg.strictWasm1),
  });
  return {
    ok: Boolean(raw.ok),
    trapKind: raw.trap_kind || '',
    error: raw.error || '',
  };
}

async function handleRun(msg) {
  await ensureLoaded(msg.wasmUrl);
  var options = msg.options || {};
  var req = {
    wasm_hex: bytesToHex(msg.wasmBytes),
    mode: 'run',
    strict_wasm1: Boolean(options.strictWasm1),
    export: msg.exportName,
    args: msg.args || [],
    max_steps: Number(options.maxSteps != null ? options.maxSteps : 2000000),
  };
  if (options.wasi && options.wasi.enabled) {
    req.wasi = {
      enabled: true,
      args: options.wasi.args || [],
      env: options.wasi.env || [],
      stdin_hex: options.wasi.stdin
        ? bytesToHex(textEncoder.encode(options.wasi.stdin))
        : '',
    };
  }

  var t0 = performance.now();
  var raw = rawRunJson(req);
  var elapsedMs = performance.now() - t0;

  var rawResults = Array.isArray(raw.results) ? raw.results : [];
  var stdoutBytes = raw.stdout_hex ? hexToBytes(raw.stdout_hex) : new Uint8Array(0);
  var stderrBytes = raw.stderr_hex ? hexToBytes(raw.stderr_hex) : new Uint8Array(0);

  return {
    ok: Boolean(raw.ok),
    rawResults: rawResults,
    trapKind: raw.trap_kind || '',
    error: raw.error || '',
    steps: Number(raw.steps || 0),
    wasiExited: Boolean(raw.wasi_exited),
    exitCode: Number(raw.exit_code || 0),
    stdoutText: textDecoder.decode(stdoutBytes),
    stderrText: textDecoder.decode(stderrBytes),
    elapsedMs: elapsedMs,
  };
}

self.onmessage = async function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  try {
    var result;
    if (msg.type === 'init') {
      result = await ensureLoaded(msg.wasmUrl);
    } else if (msg.type === 'validate') {
      result = await handleValidate(msg);
    } else if (msg.type === 'run') {
      result = await handleRun(msg);
    } else {
      throw new Error('Unknown bloody-worker message type: ' + msg.type);
    }
    self.postMessage({ id: id, ok: true, result: result });
  } catch (err) {
    self.postMessage({
      id: id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
