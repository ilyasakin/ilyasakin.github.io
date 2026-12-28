/**
 * Isolated classic Web Worker for native browser WebAssembly parity comparison.
 *
 * Intentionally uses classic worker syntax (zero import/export statements) for
 * universal compatibility across Safari, Chrome, and Firefox under subpaths.
 *
 * Because native browser WebAssembly (JSC / V8 / SpiderMonkey) has no fuel
 * metering, runaway inputs like recursive fib(203) or infinite loops execute
 * inside this worker so the main UI thread can terminate it safely on timeout.
 */

'use strict';

var textEncoder = new TextEncoder();
var textDecoder = new TextDecoder();
var floatBuf = new ArrayBuffer(8);
var floatView = new DataView(floatBuf);

function f32ToBits(n) {
  floatView.setFloat32(0, n, true);
  return floatView.getUint32(0, true);
}

function bitsToF32(bits) {
  floatView.setUint32(0, Number(bits) >>> 0, true);
  return floatView.getFloat32(0, true);
}

function f64ToBits(n) {
  floatView.setFloat64(0, n, true);
  return floatView.getBigUint64(0, true);
}

function bitsToF64(bits) {
  floatView.setBigUint64(0, BigInt.asUintN(64, BigInt(bits)), true);
  return floatView.getFloat64(0, true);
}

function WasiExitSignal(code) {
  this.name = 'WasiExitSignal';
  this.message = 'proc_exit(' + (code >>> 0) + ')';
  this.code = code >>> 0;
}
WasiExitSignal.prototype = Object.create(Error.prototype);
WasiExitSignal.prototype.constructor = WasiExitSignal;

function createNativeWasiImports(wasiOpts, getMemory) {
  var args = ((wasiOpts && wasiOpts.args) || []).map(function (s) {
    return textEncoder.encode(s + '\0');
  });
  var env = ((wasiOpts && wasiOpts.env) || []).map(function (s) {
    return textEncoder.encode(s + '\0');
  });
  var stdoutChunks = [];
  var stderrChunks = [];

  function getView() {
    var mem = getMemory();
    return {
      u8: new Uint8Array(mem.buffer),
      dv: new DataView(mem.buffer),
    };
  }

  var wasi = {
    fd_write: function (fd, iovsPtr, iovsLen, nwrittenPtr) {
      var view = getView();
      var written = 0;
      for (var i = 0; i < iovsLen; i++) {
        var ptr = view.dv.getUint32(iovsPtr + i * 8, true);
        var len = view.dv.getUint32(iovsPtr + i * 8 + 4, true);
        var slice = view.u8.slice(ptr, ptr + len);
        if (fd === 1) stdoutChunks.push(slice);
        else if (fd === 2) stderrChunks.push(slice);
        written += len;
      }
      view.dv.setUint32(nwrittenPtr, written, true);
      return 0;
    },
    args_sizes_get: function (argcPtr, argvBufSizePtr) {
      var view = getView();
      var total = 0;
      for (var i = 0; i < args.length; i++) total += args[i].length;
      view.dv.setUint32(argcPtr, args.length, true);
      view.dv.setUint32(argvBufSizePtr, total, true);
      return 0;
    },
    args_get: function (argvPtr, argvBufPtr) {
      var view = getView();
      var bufOff = argvBufPtr;
      for (var i = 0; i < args.length; i++) {
        view.dv.setUint32(argvPtr + i * 4, bufOff, true);
        view.u8.set(args[i], bufOff);
        bufOff += args[i].length;
      }
      return 0;
    },
    environ_sizes_get: function (countPtr, bufSizePtr) {
      var view = getView();
      var total = 0;
      for (var i = 0; i < env.length; i++) total += env[i].length;
      view.dv.setUint32(countPtr, env.length, true);
      view.dv.setUint32(bufSizePtr, total, true);
      return 0;
    },
    environ_get: function (environPtr, environBufPtr) {
      var view = getView();
      var bufOff = environBufPtr;
      for (var i = 0; i < env.length; i++) {
        view.dv.setUint32(environPtr + i * 4, bufOff, true);
        view.u8.set(env[i], bufOff);
        bufOff += env[i].length;
      }
      return 0;
    },
    proc_exit: function (code) {
      throw new WasiExitSignal(code);
    },
  };

  function concat(chunks) {
    var total = 0;
    for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
    var merged = new Uint8Array(total);
    var off = 0;
    for (var j = 0; j < chunks.length; j++) {
      merged.set(chunks[j], off);
      off += chunks[j].length;
    }
    return textDecoder.decode(merged);
  }

  return {
    imports: { wasi_snapshot_preview1: wasi },
    getStdout: function () {
      return concat(stdoutChunks);
    },
    getStderr: function () {
      return concat(stderrChunks);
    },
  };
}

function serializeResultValue(kind, val) {
  if (kind === 'i32') {
    return { kind: 'i32', value: String(Number(val) | 0) };
  }
  if (kind === 'i64') {
    return { kind: 'i64', value: BigInt.asIntN(64, BigInt(val)).toString() };
  }
  if (kind === 'f32') {
    return { kind: 'f32', value: String(f32ToBits(val)) };
  }
  if (kind === 'f64') {
    return { kind: 'f64', value: f64ToBits(val).toString() };
  }
  return { kind: kind, value: String(val) };
}

async function runNativeWasm(payload) {
  var wasmBytes =
    payload.wasmBytes instanceof Uint8Array
      ? payload.wasmBytes
      : new Uint8Array(payload.wasmBytes);
  var exportName = payload.exportName;
  var encodedArgs = payload.encodedArgs || [];
  var sig = payload.sig || { params: [], results: [] };
  var wasiOpts = payload.wasi || { enabled: false };

  var t0 = performance.now();
  var mod;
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

  var importsNeeded = WebAssembly.Module.imports(mod);
  var nonWasi = importsNeeded.filter(function (imp) {
    return imp.module !== 'wasi_snapshot_preview1';
  });
  if (nonWasi.length > 0) {
    return {
      skipped: true,
      reason:
        'Guest requires custom host import (' +
        nonWasi[0].module +
        '.' +
        nonWasi[0].name +
        ')',
    };
  }

  var instanceMemory = null;
  var wasiHarness = null;
  var importObj = {};
  if (importsNeeded.length > 0) {
    if (!wasiOpts || !wasiOpts.enabled) {
      return {
        skipped: true,
        reason: 'Enable Virtual WASI to run WASI imports in native browser Wasm',
      };
    }
    wasiHarness = createNativeWasiImports(wasiOpts, function () {
      return instanceMemory;
    });
    var missing = importsNeeded.filter(function (imp) {
      return typeof wasiHarness.imports.wasi_snapshot_preview1[imp.name] !== 'function';
    });
    if (missing.length > 0) {
      return {
        skipped: true,
        reason:
          'Native mini-shim omits WASI syscall ' +
          missing[0].name +
          ' (bloodywasm.wasm supports full WASI Preview 1)',
      };
    }
    importObj = wasiHarness.imports;
  }

  var jsArgs = encodedArgs.map(function (a) {
    if (a.kind === 'i32') return Number(a.value) | 0;
    if (a.kind === 'i64') return BigInt(a.value);
    if (a.kind === 'f32') return bitsToF32(Number(a.value) >>> 0);
    if (a.kind === 'f64') return bitsToF64(BigInt(a.value));
    return 0;
  });

  try {
    var inst = await WebAssembly.instantiate(mod, importObj);
    if (inst.exports.memory instanceof WebAssembly.Memory) {
      instanceMemory = inst.exports.memory;
    }
    var fn = inst.exports[exportName];
    if (typeof fn !== 'function') {
      return {
        ok: false,
        trap: true,
        error: 'Export "' + exportName + '" is not a function',
        elapsedMs: performance.now() - t0,
      };
    }

    var ret = fn.apply(null, jsArgs);
    var elapsedMs = performance.now() - t0;
    var resultKinds = (sig && sig.results) || [];
    var rawResults = [];
    if (resultKinds.length === 1) {
      rawResults.push(serializeResultValue(resultKinds[0], ret));
    } else if (resultKinds.length > 1 && Array.isArray(ret)) {
      for (var i = 0; i < resultKinds.length; i++) {
        rawResults.push(serializeResultValue(resultKinds[i], ret[i]));
      }
    }

    return {
      ok: true,
      trap: false,
      rawResults: rawResults,
      exitCode: 0,
      stdoutText: wasiHarness ? wasiHarness.getStdout() : '',
      stderrText: wasiHarness ? wasiHarness.getStderr() : '',
      elapsedMs: elapsedMs,
    };
  } catch (err) {
    var errElapsed = performance.now() - t0;
    if (err instanceof WasiExitSignal) {
      return {
        ok: true,
        trap: false,
        rawResults: [],
        wasiExited: true,
        exitCode: err.code,
        stdoutText: wasiHarness ? wasiHarness.getStdout() : '',
        stderrText: wasiHarness ? wasiHarness.getStderr() : '',
        elapsedMs: errElapsed,
      };
    }
    return {
      ok: false,
      trap: true,
      error: err instanceof Error ? err.message : String(err),
      stdoutText: wasiHarness ? wasiHarness.getStdout() : '',
      stderrText: wasiHarness ? wasiHarness.getStderr() : '',
      elapsedMs: errElapsed,
    };
  }
}

self.onmessage = async function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  try {
    var result = await runNativeWasm(msg);
    self.postMessage({ id: id, ok: true, result: result });
  } catch (err) {
    self.postMessage({
      id: id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
