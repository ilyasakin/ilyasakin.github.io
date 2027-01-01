/**
 * bloodywasm-optimizer — Obsidian & Crimson Drop-a-Wasm Web Studio
 *
 * 100% client-side, zero-dependency, zero-upload browser studio powered by
 * `./bloodywasm-optimizer.wasm` (0 Wasm host imports).
 */

const textDecoder = new TextDecoder();

const LEVEL_TO_CODE = Object.freeze({
  O0: 0,
  O1: 1,
  O2: 2,
  O3: 3,
  Os: 4,
  Oz: 5,
});

const FLAG_CONVERGE = 1 << 3;
const FLAG_STRIP_DEBUG = 1 << 4;
const FLAG_STRIP_PRODUCERS = 1 << 5;
const FLAG_STRIP_TARGET_FEATURES = 1 << 6;
const FLAG_EMIT_WAT = 1 << 7;
const FLAG_KEEP_DEBUG = 1 << 8;
const FLAG_OPTIMIZE_FOR_WIRE = 1 << 9;
const FLAG_ENABLE_TAIL_CALL = 1 << 10;
const FLAG_TRAPS_NEVER_HAPPEN = 1 << 11;
const FLAG_ENABLE_RELAXED_SIMD = 1 << 13;

const WASM_SECTION_NAMES = Object.freeze({
  0: 'Custom',
  1: 'Type',
  2: 'Import',
  3: 'Function',
  4: 'Table',
  5: 'Memory',
  6: 'Global',
  7: 'Export',
  8: 'Start',
  9: 'Element',
  10: 'Code',
  11: 'Data',
  12: 'DataCount',
});

// ---- DOM Elements ----
const el = {
  runtimePill: document.getElementById('runtime-pill'),
  runtimeText: document.getElementById('runtime-text'),
  importsBadge: document.getElementById('imports-badge'),
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('file-input'),
  inputFilePill: document.getElementById('input-file-pill'),
  btnSelfOpt: document.getElementById('btn-self-opt'),
  btnDemoWasm: document.getElementById('btn-demo-wasm'),
  btnPickFile: document.getElementById('btn-pick-file'),
  levelPills: document.getElementById('level-pills'),
  flagConverge: document.getElementById('flag-converge'),
  flagStripDebug: document.getElementById('flag-strip-debug'),
  flagStripProducers: document.getElementById('flag-strip-producers'),
  flagStripTarget: document.getElementById('flag-strip-target'),
  flagEmitWat: document.getElementById('flag-emit-wat'),
  flagOptimizeForWire: document.getElementById('flag-optimize-for-wire'),
  flagEnableTailCall: document.getElementById('flag-enable-tail-call'),
  flagEnableRelaxedSimd: document.getElementById('flag-enable-relaxed-simd'),
  flagTrapsNeverHappen: document.getElementById('flag-traps-never-happen'),
  cliPreview: document.getElementById('cli-preview'),
  btnRun: document.getElementById('btn-run'),
  btnDownload: document.getElementById('btn-download'),
  btnDownloadBwasm: document.getElementById('btn-download-bwasm'),
  errorBox: document.getElementById('error-box'),

  kpiOrigBytes: document.getElementById('kpi-orig-bytes'),
  kpiOrigSub: document.getElementById('kpi-orig-sub'),
  kpiOptBytes: document.getElementById('kpi-opt-bytes'),
  kpiOptSub: document.getElementById('kpi-opt-sub'),
  kpiSavedPct: document.getElementById('kpi-saved-pct'),
  kpiSavedBytes: document.getElementById('kpi-saved-bytes'),
  kpiCompLabel: document.getElementById('kpi-comp-label'),
  kpiCompPct: document.getElementById('kpi-comp-pct'),
  kpiCompSub: document.getElementById('kpi-comp-sub'),
  kpiWireLabel: document.getElementById('kpi-wire-label'),
  kpiWirePct: document.getElementById('kpi-wire-pct'),
  kpiWireSub: document.getElementById('kpi-wire-sub'),
  kpiTime: document.getElementById('kpi-time'),
  kpiVerify: document.getElementById('kpi-verify'),
  metaShaOut: document.getElementById('meta-sha-out'),

  passCountPill: document.getElementById('pass-count-pill'),
  sectionsEmpty: document.getElementById('sections-empty'),
  sectionsContent: document.getElementById('sections-content'),
  sectionsBars: document.getElementById('sections-bars'),

  passesEmpty: document.getElementById('passes-empty'),
  passesContent: document.getElementById('passes-content'),
  waterfallMeta: document.getElementById('waterfall-meta'),
  passesBars: document.getElementById('passes-bars'),

  watEmpty: document.getElementById('wat-empty'),
  watContent: document.getElementById('wat-content'),
  watBefore: document.getElementById('wat-before'),
  watAfter: document.getElementById('wat-after'),
  btnCopyWatBefore: document.getElementById('btn-copy-wat-before'),
  btnCopyWatAfter: document.getElementById('btn-copy-wat-after'),

  inspectEmpty: document.getElementById('inspect-empty'),
  inspectContent: document.getElementById('inspect-content'),
  inspectGrid: document.getElementById('inspect-grid'),
  inspectExports: document.getElementById('inspect-exports'),
  inspectImports: document.getElementById('inspect-imports'),
  rawJson: document.getElementById('raw-json'),
  btnCopyJson: document.getElementById('btn-copy-json'),
};

// ---- State ----
const state = {
  module: null,
  instance: null,
  exports: null,
  handle: 0n,
  selfWasmBytes: null,
  inputName: '',
  inputBytes: null,
  outputBytes: null,
  outputBwasmBytes: null,
  level: 'Oz',
  lastReportJson: '',
};

// ---- Formatting Helpers ----
function fmtBytes(n) {
  const abs = Math.abs(n);
  if (abs < 1024) return `${n.toLocaleString()} B`;
  if (abs < 1024 * 1024) return `${(n / 1024).toFixed(2)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

function fmtSignedBytes(delta) {
  if (delta === 0) return '0 B';
  return `${delta > 0 ? '+' : ''}${delta.toLocaleString()} B`;
}

async function sha256Hex(bytes) {
  if (!globalThis.crypto?.subtle) return 'unavailable';
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function compressSize(bytes, format) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const cs = new CompressionStream(format);
    const writer = cs.writable.getWriter();
    const writePromise = writer.write(bytes).then(() => writer.close());
    const resp = new Response(cs.readable);
    const buf = await resp.arrayBuffer();
    await writePromise;
    return buf.byteLength;
  } catch {
    return null;
  }
}

// ---- Wasm Section Scanner ----
function scanWasmSections(bytes) {
  if (
    bytes.byteLength < 8 ||
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d
  ) {
    return [];
  }
  const sections = [];
  let pos = 8;
  while (pos < bytes.byteLength) {
    const startPos = pos;
    const id = bytes[pos++];
    let payloadLen = 0;
    let shift = 0;
    let valid = false;
    while (pos < bytes.byteLength && shift < 35) {
      const b = bytes[pos++];
      payloadLen |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) {
        valid = true;
        break;
      }
      shift += 7;
    }
    payloadLen >>>= 0;
    if (!valid || pos + payloadLen > bytes.byteLength) break;
    const payloadStart = pos;
    const totalBytes = pos + payloadLen - startPos;
    let customName;
    if (id === 0) {
      let cpos = payloadStart;
      let nameLen = 0;
      let cshift = 0;
      let cvalid = false;
      while (cpos < payloadStart + payloadLen && cshift < 35) {
        const b = bytes[cpos++];
        nameLen |= (b & 0x7f) << cshift;
        if ((b & 0x80) === 0) {
          cvalid = true;
          break;
        }
        cshift += 7;
      }
      nameLen >>>= 0;
      if (cvalid && cpos + nameLen <= payloadStart + payloadLen) {
        customName = textDecoder.decode(bytes.subarray(cpos, cpos + nameLen));
      }
    }
    sections.push({
      id,
      name: id === 0 && customName ? `Custom (${customName})` : WASM_SECTION_NAMES[id] ?? `Section(${id})`,
      bytes: totalBytes,
      customName,
    });
    pos = payloadStart + payloadLen;
  }
  return sections;
}

function buildSectionDiff(beforeBytes, afterBytes) {
  const beforeMap = new Map();
  const afterMap = new Map();
  const order = [];
  const keyFor = (s) => (s.id === 0 ? `0:${s.customName ?? ''}` : String(s.id));

  for (const s of scanWasmSections(beforeBytes)) {
    const k = keyFor(s);
    if (!beforeMap.has(k)) {
      beforeMap.set(k, { id: s.id, name: s.name, bytes: 0 });
      order.push(k);
    }
    beforeMap.get(k).bytes += s.bytes;
  }
  for (const s of scanWasmSections(afterBytes)) {
    const k = keyFor(s);
    if (!afterMap.has(k)) {
      afterMap.set(k, { id: s.id, name: s.name, bytes: 0 });
      if (!beforeMap.has(k)) order.push(k);
    }
    afterMap.get(k).bytes += s.bytes;
  }

  return order.map((k) => {
    const b = beforeMap.get(k);
    const a = afterMap.get(k);
    const before = b ? b.bytes : 0;
    const after = a ? a.bytes : 0;
    return {
      id: (b ?? a).id,
      name: (b ?? a).name,
      beforeBytes: before,
      afterBytes: after,
      deltaBytes: after - before,
    };
  });
}

// ---- Synthetic Sample Binary Generator ----
function encodeU32Leb(val) {
  const out = [];
  let v = val >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function makeSection(id, payload) {
  return [id, ...encodeU32Leb(payload.length), ...payload];
}

function buildSampleBinary() {
  const typeSection = makeSection(1, [
    3,
    0x60, 1, 0x7f, 1, 0x7f,
    0x60, 1, 0x7f, 1, 0x7f,
    0x60, 0, 1, 0x7f,
  ]);
  const funcSection = makeSection(3, [3, 0, 1, 2]);
  const memSection = makeSection(5, [1, 0x00, 1]);
  const enc = new TextEncoder();
  const n1 = Array.from(enc.encode('compute'));
  const n2 = Array.from(enc.encode('answer'));
  const exportSection = makeSection(7, [
    2,
    n1.length, ...n1, 0x00, 0,
    n2.length, ...n2, 0x00, 2,
  ]);
  const body0 = [
    1, 2, 0x7f,
    0x01,
    0x20, 0,
    0x41, 0,
    0x6a,
    0x21, 1,
    0x20, 1,
    0x41, 20,
    0x41, 22,
    0x6a,
    0x6a,
    0x01,
    0x0b,
  ];
  const body1 = [0, 0x20, 0, 0x41, 42, 0x6c, 0x0b];
  const body2 = [0, 0x41, 6, 0x41, 7, 0x6c, 0x0b];
  const codeSection = makeSection(10, [
    3,
    ...encodeU32Leb(body0.length), ...body0,
    ...encodeU32Leb(body1.length), ...body1,
    ...encodeU32Leb(body2.length), ...body2,
  ]);
  const dataSection = makeSection(11, [
    1, 0, 0x41, 16, 0x0b, 28,
    0, 0, 0, 0, 0, 0, 0, 0,
    66, 76, 79, 79, 68, 89, 87, 65, 83, 77,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  const nameCustom = makeSection(0, [4, 110, 97, 109, 101, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const prodCustom = makeSection(0, [
    9, 112, 114, 111, 100, 117, 99, 101, 114, 115,
    1, 8, 108, 97, 110, 103, 117, 97, 103, 101,
  ]);
  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSection,
    ...funcSection,
    ...memSection,
    ...exportSection,
    ...codeSection,
    ...dataSection,
    ...nameCustom,
    ...prodCustom,
  ]);
}

// ---- Wasm Runtime Adapter with Trap Recovery ----
function instantiateOptimizer() {
  const inst = new WebAssembly.Instance(state.module, {});
  if (typeof inst.exports.__wasm_call_ctors === 'function') {
    inst.exports.__wasm_call_ctors();
  }
  const handle = inst.exports.create();
  if (handle === 0n) {
    throw new Error('Wasm create() failed to allocate optimizer handle');
  }
  state.instance = inst;
  state.exports = inst.exports;
  state.handle = handle;
}

function wasmAlloc(len) {
  if (len === 0) return 0;
  const e = state.exports;
  const ptr = typeof e.alloc === 'function' ? e.alloc(len) >>> 0 : e.blood_alloc(len, 16) >>> 0;
  if (ptr === 0) throw new Error(`Wasm alloc(${len}) failed`);
  return ptr;
}

function wasmDealloc(ptr, len) {
  if (ptr === 0 || len === 0) return;
  const e = state.exports;
  if (typeof e.dealloc === 'function') e.dealloc(ptr >>> 0, len >>> 0);
  else if (typeof e.blood_free === 'function') e.blood_free(ptr >>> 0, len >>> 0);
}

function readStringBuf(lenFn, copyFn) {
  const e = state.exports;
  if (typeof e[lenFn] !== 'function' || typeof e[copyFn] !== 'function') return '';
  const len = Number(e[lenFn](state.handle)) >>> 0;
  if (len === 0) return '';
  const ptr = wasmAlloc(len);
  try {
    const n = Number(e[copyFn](state.handle, ptr, len));
    if (n <= 0) return '';
    return textDecoder.decode(new Uint8Array(e.memory.buffer, ptr, n));
  } finally {
    wasmDealloc(ptr, len);
  }
}

function readLastError() {
  return readStringBuf('last_error_len', 'last_error');
}

function readLastReportJson() {
  return readStringBuf('last_report_json_len', 'last_report_json');
}

function readLastWat() {
  return readStringBuf('last_wat_len', 'last_wat');
}

function freeOutputBuf() {
  if (typeof state.exports?.free_output === 'function') {
    state.exports.free_output(state.handle);
  }
}

function readOutputBytes(fallbackLen) {
  const e = state.exports;
  const len =
    typeof e.last_output_len === 'function'
      ? Number(e.last_output_len(state.handle)) >>> 0
      : (fallbackLen ?? 0) >>> 0;
  if (len === 0) return new Uint8Array(0);
  const ptr = wasmAlloc(len);
  try {
    const n = Number(e.copy_output(state.handle, ptr, len));
    return n > 0 ? new Uint8Array(e.memory.buffer, ptr, n).slice() : new Uint8Array(0);
  } finally {
    wasmDealloc(ptr, len);
  }
}

function invokeOptimize(bytes, flags, emitWat) {
  let ptr = 0;
  let trapped = false;
  try {
    ptr = wasmAlloc(bytes.byteLength);
    if (ptr) new Uint8Array(state.exports.memory.buffer, ptr, bytes.byteLength).set(bytes);
    const rc = Number(state.exports.optimize_wasm(state.handle, ptr, bytes.byteLength, flags));
    if (rc < 0) {
      const msg = readLastError() || `optimize_wasm failed (${rc})`;
      freeOutputBuf();
      throw new Error(msg);
    }
    const outBytes = readOutputBytes(rc > 0 ? rc : undefined);
    const reportText = readLastReportJson();
    const watText = emitWat ? readLastWat() : '';
    freeOutputBuf();
    return { outBytes, reportText, watText };
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) {
      trapped = true;
      instantiateOptimizer();
      throw new Error(`Wasm runtime trap (recovered cleanly): ${err.message}`);
    }
    throw err;
  } finally {
    if (!trapped && ptr) wasmDealloc(ptr, bytes.byteLength);
  }
}

function invokePackWire(bytes) {
  if (typeof state.exports?.pack_wire_wasm !== 'function') return null;
  let ptr = 0;
  let trapped = false;
  try {
    ptr = wasmAlloc(bytes.byteLength);
    if (ptr) new Uint8Array(state.exports.memory.buffer, ptr, bytes.byteLength).set(bytes);
    const rc = Number(state.exports.pack_wire_wasm(state.handle, ptr, bytes.byteLength));
    if (rc < 0) {
      freeOutputBuf();
      return null;
    }
    const outBytes = readOutputBytes(rc > 0 ? rc : undefined);
    freeOutputBuf();
    return outBytes;
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) {
      trapped = true;
      instantiateOptimizer();
    }
    return null;
  } finally {
    if (!trapped && ptr) wasmDealloc(ptr, bytes.byteLength);
  }
}

function invokeInspect(bytes, emitWat) {
  let ptr = 0;
  let trapped = false;
  try {
    ptr = wasmAlloc(bytes.byteLength);
    if (ptr) new Uint8Array(state.exports.memory.buffer, ptr, bytes.byteLength).set(bytes);
    const flags = emitWat ? FLAG_EMIT_WAT : 0;
    const rc = Number(state.exports.inspect_wasm(state.handle, ptr, bytes.byteLength, flags));
    if (rc < 0) {
      const msg = readLastError() || `inspect_wasm failed (${rc})`;
      freeOutputBuf();
      throw new Error(msg);
    }
    const jsonText = readLastReportJson();
    const watText = emitWat ? readLastWat() : '';
    freeOutputBuf();
    const parsed = jsonText ? JSON.parse(jsonText) : {};
    if (watText && !parsed.wat) parsed.wat = watText;
    return parsed;
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) {
      trapped = true;
      instantiateOptimizer();
      throw new Error(`Wasm runtime trap (recovered cleanly): ${err.message}`);
    }
    throw err;
  } finally {
    if (!trapped && ptr) wasmDealloc(ptr, bytes.byteLength);
  }
}

// ---- UI Rendering ----
function showError(msg) {
  if (!msg) {
    el.errorBox.hidden = true;
    el.errorBox.textContent = '';
    return;
  }
  el.errorBox.hidden = false;
  el.errorBox.textContent = msg;
}

function getCurrentFlags() {
  let flags = LEVEL_TO_CODE[state.level] ?? 5;
  if (el.flagConverge.checked) flags |= FLAG_CONVERGE;
  if (el.flagStripDebug.checked) {
    flags |= FLAG_STRIP_DEBUG;
  } else if (state.level === 'Os' || state.level === 'Oz') {
    flags |= FLAG_KEEP_DEBUG;
  }
  if (el.flagStripProducers.checked) flags |= FLAG_STRIP_PRODUCERS;
  if (el.flagStripTarget.checked) flags |= FLAG_STRIP_TARGET_FEATURES;
  if (el.flagEmitWat.checked) flags |= FLAG_EMIT_WAT;
  if (el.flagOptimizeForWire?.checked) flags |= FLAG_OPTIMIZE_FOR_WIRE;
  if (el.flagEnableTailCall?.checked) flags |= FLAG_ENABLE_TAIL_CALL;
  if (el.flagEnableRelaxedSimd?.checked) flags |= FLAG_ENABLE_RELAXED_SIMD;
  if (el.flagTrapsNeverHappen?.checked) flags |= FLAG_TRAPS_NEVER_HAPPEN;
  return flags;
}

function updateCliPreview() {
  const parts = ['bloodywasm-optimizer', `-${state.level}`];
  if (el.flagConverge.checked) parts.push('--converge');
  if (el.flagStripDebug.checked) parts.push('--strip-debug');
  if (el.flagStripProducers.checked) parts.push('--strip-producers');
  if (el.flagStripTarget.checked) parts.push('--strip-target-features');
  if (el.flagEmitWat.checked) parts.push('--emit-wat');
  if (el.flagOptimizeForWire?.checked) parts.push('--optimize-for-wire');
  if (el.flagEnableTailCall?.checked) parts.push('--enable-tail-call');
  if (el.flagEnableRelaxedSimd?.checked) parts.push('--enable-relaxed-simd');
  if (el.flagTrapsNeverHappen?.checked) parts.push('--traps-never-happen');
  if (state.inputName) parts.push(state.inputName);
  el.cliPreview.textContent = parts.join(' ');
}

function renderSectionBars(sections) {
  el.sectionsBars.innerHTML = '';
  if (!sections.length) {
    el.sectionsEmpty.hidden = false;
    el.sectionsContent.hidden = true;
    return;
  }
  el.sectionsEmpty.hidden = true;
  el.sectionsContent.hidden = false;

  const maxBytes = Math.max(1, ...sections.map((s) => Math.max(s.beforeBytes, s.afterBytes)));

  for (const sec of sections) {
    const row = document.createElement('div');
    row.className = 'bar-row';

    const nameEl = document.createElement('div');
    nameEl.className = 'bar-name';
    nameEl.textContent = sec.name;
    nameEl.title = sec.name;

    const tracks = document.createElement('div');
    tracks.className = 'bar-tracks';

    const t1 = document.createElement('div');
    t1.className = 'bar-track';
    const f1 = document.createElement('div');
    f1.className = 'bar-fill-before';
    f1.style.width = `${Math.max(sec.beforeBytes > 0 ? 1 : 0, (sec.beforeBytes / maxBytes) * 100)}%`;
    t1.appendChild(f1);

    const t2 = document.createElement('div');
    t2.className = 'bar-track';
    const f2 = document.createElement('div');
    f2.className = 'bar-fill-after';
    f2.style.width = `${Math.max(sec.afterBytes > 0 ? 1 : 0, (sec.afterBytes / maxBytes) * 100)}%`;
    t2.appendChild(f2);

    tracks.append(t1, t2);

    const metrics = document.createElement('div');
    metrics.className = 'bar-metrics';
    const pct =
      sec.beforeBytes > 0 ? ((sec.deltaBytes / sec.beforeBytes) * 100).toFixed(1) : '0.0';
    const deltaClass =
      sec.deltaBytes < 0 ? 'delta-good' : sec.deltaBytes > 0 ? 'delta-grow' : 'delta-zero';
    metrics.innerHTML = `
      <span>${sec.beforeBytes.toLocaleString()} → ${sec.afterBytes.toLocaleString()} B</span>
      <span class="${deltaClass}">${fmtSignedBytes(sec.deltaBytes)} (${sec.deltaBytes <= 0 ? '' : '+'}${pct}%)</span>
    `;

    row.append(nameEl, tracks, metrics);
    el.sectionsBars.appendChild(row);
  }
}

function renderPassWaterfall(report) {
  const passes = Array.isArray(report?.passes) ? report.passes : [];
  el.passCountPill.textContent = String(passes.length);
  el.passesBars.innerHTML = '';

  if (!passes.length) {
    el.passesEmpty.hidden = false;
    el.passesContent.hidden = true;
    return;
  }

  el.passesEmpty.hidden = true;
  el.passesContent.hidden = false;

  const iterations = report?.iterations ?? 1;
  const shrinking = passes.filter((p) => {
    const before = Number(p.bytes_before ?? p.before_bytes ?? p.beforeBytes ?? p.before ?? 0);
    const after = Number(p.bytes_after ?? p.after_bytes ?? p.afterBytes ?? p.after ?? 0);
    return after - before < 0;
  }).length;
  el.waterfallMeta.textContent = `${passes.length} pass executions across ${iterations} iteration(s) · ${shrinking} pass(es) reduced binary size`;

  const maxAbsDelta = Math.max(
    1,
    ...passes.map((p) => {
      const before = Number(p.bytes_before ?? p.before_bytes ?? p.beforeBytes ?? p.before ?? 0);
      const after = Number(p.bytes_after ?? p.after_bytes ?? p.afterBytes ?? p.after ?? 0);
      return Math.abs(after - before);
    })
  );

  for (const p of passes) {
    const name = String(p.name ?? p.pass ?? 'pass');
    const before = Number(p.bytes_before ?? p.before_bytes ?? p.beforeBytes ?? p.before ?? 0);
    const after = Number(p.bytes_after ?? p.after_bytes ?? p.afterBytes ?? p.after ?? 0);
    const delta = after - before;

    const row = document.createElement('div');
    row.className = 'bar-row';

    const nameEl = document.createElement('div');
    nameEl.className = 'bar-name';
    nameEl.textContent = name;
    nameEl.title = name;

    const tracks = document.createElement('div');
    tracks.className = 'bar-tracks';
    const track = document.createElement('div');
    track.className = 'bar-track';
    const fill = document.createElement('div');
    fill.className = delta <= 0 ? 'bar-fill-delta' : 'bar-fill-after';
    fill.style.width = `${delta === 0 ? 0 : Math.max(2, (Math.abs(delta) / maxAbsDelta) * 100)}%`;
    track.appendChild(fill);
    tracks.appendChild(track);

    const metrics = document.createElement('div');
    metrics.className = 'bar-metrics';
    const cls = delta < 0 ? 'delta-good' : delta > 0 ? 'delta-grow' : 'delta-zero';
    metrics.innerHTML = `
      <span>${before.toLocaleString()} → ${after.toLocaleString()} B</span>
      <span class="${cls}">${fmtSignedBytes(delta)}</span>
    `;

    row.append(nameEl, tracks, metrics);
    el.passesBars.appendChild(row);
  }
}

function renderInspector(beforeInfo, afterInfo, reportJsonText) {
  if (!afterInfo && !beforeInfo) {
    el.inspectEmpty.hidden = false;
    el.inspectContent.hidden = true;
    return;
  }
  el.inspectEmpty.hidden = true;
  el.inspectContent.hidden = false;

  const info = afterInfo || beforeInfo || {};
  const b = beforeInfo || {};
  const tiles = [
    ['Types', b.type_count ?? b.types, info.type_count ?? info.types],
    ['Imports', b.import_count ?? b.imports_count, info.import_count ?? info.imports_count],
    ['Functions', b.func_count ?? b.function_count ?? b.functions, info.func_count ?? info.function_count ?? info.functions],
    ['Instructions', b.total_instrs, info.total_instrs],
    ['Tables', b.table_count ?? b.tables, info.table_count ?? info.tables],
    ['Memories', b.memory_count ?? b.memories, info.memory_count ?? info.memories],
    ['Globals', b.global_count ?? b.globals, info.global_count ?? info.globals],
    ['Exports', b.export_count ?? b.exports_count, info.export_count ?? info.exports_count],
    ['Elements', b.elem_count ?? b.element_count, info.elem_count ?? info.element_count],
    ['Data Segs', b.data_count ?? b.data_segments, info.data_count ?? info.data_segments],
    ['Custom Secs', b.custom_count ?? b.custom_section_count, info.custom_count ?? info.custom_section_count],
  ];

  el.inspectGrid.innerHTML = tiles
    .map(([label, bv, av]) => {
      const bStr = bv !== undefined ? Number(bv).toLocaleString() : '—';
      const aStr = av !== undefined ? Number(av).toLocaleString() : '—';
      const text = bv !== undefined && av !== undefined && bv !== av ? `${bStr} → ${aStr}` : aStr;
      return `<div class="stat-tile"><span>${label}</span><strong>${text}</strong></div>`;
    })
    .join('');

  const fmtExport = (x) =>
    typeof x === 'object' && x !== null
      ? `${x.name} (${x.kind} #${x.index})`
      : String(x);
  const fmtImport = (x) =>
    typeof x === 'object' && x !== null
      ? `${x.module}.${x.name} (${x.kind})`
      : String(x);

  const exps = Array.isArray(info.exports) ? info.exports : [];
  el.inspectExports.innerHTML = exps.length
    ? exps.slice(0, 120).map((x) => `<li>${escapeHtml(fmtExport(x))}</li>`).join('')
    : '<li class="muted">(none)</li>';

  const imps = Array.isArray(info.imports) ? info.imports : [];
  el.inspectImports.innerHTML = imps.length
    ? imps.slice(0, 120).map((x) => `<li>${escapeHtml(fmtImport(x))}</li>`).join('')
    : '<li class="muted">0 host imports</li>';

  try {
    el.rawJson.textContent = reportJsonText
      ? JSON.stringify(JSON.parse(reportJsonText), null, 2)
      : '{}';
  } catch {
    el.rawJson.textContent = reportJsonText || '{}';
  }
}

function escapeHtml(s) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// ---- Core Optimize Flow ----
async function runOptimization() {
  if (!state.exports || !state.inputBytes) return;
  showError('');
  updateCliPreview();

  const inputBytes = state.inputBytes;
  const emitWat = el.flagEmitWat.checked;
  const flags = getCurrentFlags();

  try {
    let beforeInspect = null;
    try {
      beforeInspect = invokeInspect(inputBytes, emitWat);
    } catch {
      beforeInspect = null;
    }

    const t0 = performance.now();
    const { outBytes, reportText, watText } = invokeOptimize(inputBytes, flags, emitWat);
    const elapsedMs = performance.now() - t0;

    state.outputBytes = outBytes;
    state.outputBwasmBytes = invokePackWire(outBytes);
    state.lastReportJson = reportText;
    el.btnDownload.disabled = outBytes.byteLength === 0;
    if (el.btnDownloadBwasm) {
      el.btnDownloadBwasm.disabled = !(state.outputBwasmBytes && state.outputBwasmBytes.byteLength > 0);
    }

    let reportObj = null;
    if (reportText) {
      try {
        reportObj = JSON.parse(reportText);
      } catch {
        reportObj = null;
      }
    }

    let afterInspect = null;
    try {
      afterInspect = invokeInspect(outBytes, emitWat);
    } catch {
      afterInspect = null;
    }

    const origSize = inputBytes.byteLength;
    const optSize = outBytes.byteLength;
    const saved = origSize - optSize;
    const savedPct = origSize > 0 ? (saved / origSize) * 100 : 0;
    const validWasm = WebAssembly.validate(outBytes);

    el.kpiOrigBytes.textContent = fmtBytes(origSize);
    el.kpiOrigSub.textContent = `${origSize.toLocaleString()} bytes`;

    el.kpiOptBytes.textContent = fmtBytes(optSize);
    el.kpiOptSub.textContent = `${optSize.toLocaleString()} bytes`;

    el.kpiSavedPct.textContent = `${saved >= 0 ? '-' : '+'}${Math.abs(savedPct).toFixed(2)}%`;
    el.kpiSavedPct.classList.toggle('is-positive', saved > 0);
    el.kpiSavedBytes.textContent = `${saved >= 0 ? '-' : '+'}${Math.abs(saved).toLocaleString()} B (${fmtBytes(Math.abs(saved))})`;

    el.kpiTime.textContent = `${elapsedMs.toFixed(1)} ms`;
    el.kpiVerify.textContent = validWasm
      ? 'WebAssembly.validate() ✓'
      : 'Validation failed ✗';
    el.kpiVerify.style.color = validWasm ? 'var(--emerald-bright)' : 'var(--crimson-bright)';

    // Sections & Pass Waterfall
    renderSectionBars(buildSectionDiff(inputBytes, outBytes));
    renderPassWaterfall(reportObj);

    // WAT Diff (prefer wat_before/wat_after directly from OptReport)
    const watBeforeText = reportObj?.wat_before || beforeInspect?.wat || '';
    const watAfterText =
      reportObj?.wat_after || watText || reportObj?.wat || afterInspect?.wat || '';
    if (emitWat && (watBeforeText || watAfterText)) {
      el.watEmpty.hidden = true;
      el.watContent.hidden = false;
      el.watBefore.textContent = watBeforeText || '(WAT preview unavailable)';
      el.watAfter.textContent = watAfterText || '(WAT preview unavailable)';
    } else {
      el.watEmpty.hidden = false;
      el.watContent.hidden = true;
    }

    // Inspector & Raw JSON
    renderInspector(beforeInspect, afterInspect, reportText);

    // Async telemetry: SHA-256 + real Gzip / Brotli compression savings (.wasm & .bwasm)
    const bwasmBytes = state.outputBwasmBytes;
    const [shaOut, origBr, optBr, origGz, optGz, wireBr, wireGz] = await Promise.all([
      sha256Hex(outBytes),
      compressSize(inputBytes, 'brotli'),
      compressSize(outBytes, 'brotli'),
      compressSize(inputBytes, 'gzip'),
      compressSize(outBytes, 'gzip'),
      bwasmBytes ? compressSize(bwasmBytes, 'brotli') : Promise.resolve(null),
      bwasmBytes ? compressSize(bwasmBytes, 'gzip') : Promise.resolve(null),
    ]);

    el.metaShaOut.textContent = `SHA-256: ${shaOut.slice(0, 16)}…`;
    el.metaShaOut.title = `SHA-256: ${shaOut}`;

    if (origBr !== null && optBr !== null) {
      const compSaved = origBr - optBr;
      const compPct = origBr > 0 ? (compSaved / origBr) * 100 : 0;
      el.kpiCompLabel.textContent = 'Compressed (Brotli)';
      el.kpiCompPct.textContent = `${compSaved >= 0 ? '-' : '+'}${Math.abs(compPct).toFixed(2)}%`;
      el.kpiCompPct.classList.toggle('is-positive', compSaved > 0);
      el.kpiCompSub.textContent = `${fmtBytes(origBr)} → ${fmtBytes(optBr)}`;
    } else if (origGz !== null && optGz !== null) {
      const compSaved = origGz - optGz;
      const compPct = origGz > 0 ? (compSaved / origGz) * 100 : 0;
      el.kpiCompLabel.textContent = 'Compressed (Gzip)';
      el.kpiCompPct.textContent = `${compSaved >= 0 ? '-' : '+'}${Math.abs(compPct).toFixed(2)}%`;
      el.kpiCompPct.classList.toggle('is-positive', compSaved > 0);
      el.kpiCompSub.textContent = `${fmtBytes(origGz)} → ${fmtBytes(optGz)}`;
    } else {
      el.kpiCompPct.textContent = 'N/A';
      el.kpiCompSub.textContent = 'CompressionStream unavailable';
    }

    if (el.kpiWirePct && el.kpiWireSub) {
      if (bwasmBytes && wireBr !== null && optBr !== null && optBr > 0) {
        const wSaved = optBr - wireBr;
        const wPct = (wSaved / optBr) * 100;
        el.kpiWireLabel.textContent = '.bwasm Wire (Brotli)';
        el.kpiWirePct.textContent = `${wSaved >= 0 ? '-' : '+'}${Math.abs(wPct).toFixed(2)}%`;
        el.kpiWirePct.classList.toggle('is-positive', wSaved > 0);
        el.kpiWireSub.textContent = `${fmtBytes(optBr)} → ${fmtBytes(wireBr)}`;
      } else if (bwasmBytes && wireGz !== null && optGz !== null && optGz > 0) {
        const wSaved = optGz - wireGz;
        const wPct = (wSaved / optGz) * 100;
        el.kpiWireLabel.textContent = '.bwasm Wire (Gzip)';
        el.kpiWirePct.textContent = `${wSaved >= 0 ? '-' : '+'}${Math.abs(wPct).toFixed(2)}%`;
        el.kpiWirePct.classList.toggle('is-positive', wSaved > 0);
        el.kpiWireSub.textContent = `${fmtBytes(optGz)} → ${fmtBytes(wireGz)}`;
      } else if (bwasmBytes) {
        el.kpiWireLabel.textContent = 'Columnar .bwasm';
        el.kpiWirePct.textContent = fmtBytes(bwasmBytes.byteLength);
        el.kpiWireSub.textContent = 'BWASM v1 (16 streams)';
      } else {
        el.kpiWirePct.textContent = '—';
        el.kpiWireSub.textContent = 'Unavailable';
      }
    }
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
}

function loadInputBinary(name, bytes) {
  state.inputName = name;
  state.inputBytes = bytes;
  el.inputFilePill.textContent = `${name} (${fmtBytes(bytes.byteLength)})`;
  el.inputFilePill.classList.remove('muted');
  el.btnRun.disabled = !state.exports;
  updateCliPreview();
  if (state.exports) {
    runOptimization();
  }
}

// ---- Event Wiring ----
function wireEvents() {
  // Preset pills
  el.levelPills.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-level]');
    if (!btn) return;
    state.level = btn.dataset.level;
    for (const pill of el.levelPills.querySelectorAll('.pill')) {
      const active = pill === btn;
      pill.classList.toggle('is-active', active);
      pill.setAttribute('aria-checked', String(active));
    }
    const sizeMode = state.level === 'Os' || state.level === 'Oz';
    el.flagStripDebug.checked = sizeMode;
    el.flagStripProducers.checked = sizeMode;
    updateCliPreview();
    if (state.inputBytes) runOptimization();
  });

  // Flag checkboxes
  for (const cb of [
    el.flagConverge,
    el.flagStripDebug,
    el.flagStripProducers,
    el.flagStripTarget,
    el.flagEmitWat,
    el.flagOptimizeForWire,
    el.flagEnableTailCall,
    el.flagEnableRelaxedSimd,
    el.flagTrapsNeverHappen,
  ]) {
    cb?.addEventListener('change', () => {
      updateCliPreview();
      if (state.inputBytes) runOptimization();
    });
  }

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.panel;
      document.querySelectorAll('.tab-btn').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.hidden = p.id !== targetId;
      });
    });
  });

  // File drop & pick
  const pickFile = () => el.fileInput.click();
  el.dropzone.addEventListener('click', pickFile);
  el.btnPickFile.addEventListener('click', pickFile);
  el.dropzone.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      pickFile();
    }
  });

  el.fileInput.addEventListener('change', async () => {
    const file = el.fileInput.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    loadInputBinary(file.name, new Uint8Array(buf));
    el.fileInput.value = '';
  });

  for (const evtName of ['dragenter', 'dragover']) {
    el.dropzone.addEventListener(evtName, (ev) => {
      ev.preventDefault();
      el.dropzone.classList.add('is-dragover');
    });
  }
  for (const evtName of ['dragleave', 'drop']) {
    el.dropzone.addEventListener(evtName, (ev) => {
      ev.preventDefault();
      el.dropzone.classList.remove('is-dragover');
    });
  }
  el.dropzone.addEventListener('drop', async (ev) => {
    const file = ev.dataTransfer?.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    loadInputBinary(file.name, new Uint8Array(buf));
  });

  // Quick actions
  el.btnSelfOpt.addEventListener('click', () => {
    if (!state.selfWasmBytes) return;
    loadInputBinary('bloodywasm-optimizer.wasm', state.selfWasmBytes);
  });

  el.btnDemoWasm.addEventListener('click', () => {
    loadInputBinary('sample-unoptimized.wasm', buildSampleBinary());
  });

  el.btnRun.addEventListener('click', () => runOptimization());

  el.btnDownload.addEventListener('click', () => {
    if (!state.outputBytes) return;
    const base = (state.inputName || 'module.wasm').replace(/\.wasm$/i, '');
    const outName = `${base}.${state.level.toLowerCase()}.wasm`;
    const blob = new Blob([state.outputBytes], { type: 'application/wasm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  });

  el.btnDownloadBwasm?.addEventListener('click', () => {
    if (!state.outputBwasmBytes) return;
    const base = (state.inputName || 'module.wasm').replace(/\.wasm$/i, '');
    const outName = `${base}.${state.level.toLowerCase()}.bwasm`;
    const blob = new Blob([state.outputBwasmBytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  });

  // Copy helpers
  const wireCopy = (btn, getText) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(getText());
        const prev = btn.textContent;
        btn.textContent = 'Copied ✓';
        setTimeout(() => (btn.textContent = prev), 1400);
      } catch {
        // Ignore clipboard denial
      }
    });
  };
  wireCopy(el.btnCopyWatBefore, () => el.watBefore.textContent);
  wireCopy(el.btnCopyWatAfter, () => el.watAfter.textContent);
  wireCopy(el.btnCopyJson, () => el.rawJson.textContent);
}

// ---- Boot ----
async function boot() {
  wireEvents();
  updateCliPreview();

  try {
    const resp = await fetch('./bloodywasm-optimizer.wasm');
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} loading ./bloodywasm-optimizer.wasm`);
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    const module = await WebAssembly.compile(bytes);
    const imports = WebAssembly.Module.imports(module);
    if (imports.length !== 0) {
      throw new Error(`Security check failed: expected 0 host imports, got ${imports.length}`);
    }

    state.module = module;
    state.selfWasmBytes = bytes;
    instantiateOptimizer();

    el.runtimePill.classList.remove('is-loading');
    el.runtimePill.classList.add('is-ready');
    el.runtimeText.textContent = `Ready · ${fmtBytes(bytes.byteLength)} · 0 imports`;
    el.btnSelfOpt.disabled = false;
    el.btnDemoWasm.disabled = false;
    if (state.inputBytes) el.btnRun.disabled = false;
  } catch (err) {
    el.runtimePill.classList.remove('is-loading');
    el.runtimePill.classList.add('is-error');
    el.runtimeText.textContent = 'Failed to load optimizer.wasm';
    showError(err instanceof Error ? err.message : String(err));
  }
}

boot();
