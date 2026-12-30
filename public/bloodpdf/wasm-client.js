/**
 * Self-contained browser client for `bloodpdf.wasm` (0 host imports, caps: []).
 * Mirrors the exact linear-memory ABI of `sdk/js/index.mjs` so `web/` deploys
 * standalone to static hosts (Vercel / Cloudflare Pages / GitHub Pages).
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const PAGE_SIZES = Object.freeze({
  A4: { width: 595.28, height: 841.89, css: 'A4', label: 'A4' },
  A3: { width: 841.89, height: 1190.55, css: 'A3', label: 'A3' },
  A5: { width: 419.53, height: 595.28, css: 'A5', label: 'A5' },
  B5: { width: 498.9, height: 708.66, css: '176mm 250mm', label: 'B5' },
  Letter: { width: 612.0, height: 792.0, css: 'Letter', label: 'Letter' },
  Legal: { width: 612.0, height: 1008.0, css: 'Legal', label: 'Legal' },
  Tabloid: { width: 792.0, height: 1224.0, css: '11in 17in', label: 'Tabloid' },
  Executive: { width: 522.0, height: 756.0, css: '7.25in 10.5in', label: 'Executive' },
  Square: { width: 595.28, height: 595.28, css: '210mm 210mm', label: 'Square' },
});

const KNOWN_PAPER_MM = [
  ['A3', 297, 420],
  ['A4', 210, 297],
  ['A5', 148, 210],
  ['B5', 176, 250],
  ['Letter', 215.9, 279.4],
  ['Legal', 215.9, 355.6],
  ['Tabloid', 279.4, 431.8],
  ['Executive', 184.15, 266.7],
  ['Square', 210, 210],
];

function formatPageGeometry(wPt, hPt) {
  if (!(wPt > 0 && hPt > 0)) return null;
  const wMm = (wPt * 25.4) / 72.0;
  const hMm = (hPt * 25.4) / 72.0;
  const shortMm = Math.min(wMm, hMm);
  const longMm = Math.max(wMm, hMm);
  const isSquare = Math.abs(wMm - hMm) < 1.5;
  const orientation = isSquare ? 'Square' : wMm > hMm ? 'Landscape' : 'Portrait';
  let paperName = 'Custom';
  for (const [name, sw, lh] of KNOWN_PAPER_MM) {
    if (Math.abs(shortMm - sw) < 1.8 && Math.abs(longMm - lh) < 1.8) {
      paperName = name;
      break;
    }
  }
  const dimsLabel = `${Math.round(wMm)}×${Math.round(hMm)}mm`;
  const summary =
    paperName === 'Square'
      ? `Square (${dimsLabel})`
      : `${paperName} ${orientation} (${dimsLabel})`;
  return {
    widthPt: wPt,
    heightPt: hPt,
    widthMm: wMm,
    heightMm: hMm,
    orientation,
    paperName,
    dimsLabel,
    summary,
  };
}

/**
 * Build a trailing `@page` CSS override block when the user explicitly selects
 * a Page Size, Orientation, or Margin in the UI so it overrides document-level
 * `@page { size: A4 portrait; margin: ... }` declarations cleanly.
 */
export function buildPageOverrideCss(options = {}) {
  const decls = [];
  const firstDecls = [];

  const pageSize = options.pageSize && options.pageSize !== 'preset' ? options.pageSize : null;
  const orient =
    options.orientation === 'landscape' || options.orientation === 'portrait'
      ? options.orientation
      : options.landscape === true
        ? 'landscape'
        : null;

  if (pageSize === 'Custom') {
    const rawW = Number(options.customWidthMm);
    const rawH = Number(options.customHeightMm);
    const wMm = Number.isFinite(rawW) ? Math.min(2000, Math.max(40, rawW)) : 210;
    const hMm = Number.isFinite(rawH) ? Math.min(2000, Math.max(40, rawH)) : 297;
    if (orient === 'landscape') {
      const s = Math.min(wMm, hMm);
      const l = Math.max(wMm, hMm);
      decls.push(`size: ${l}mm ${s}mm portrait;`);
      firstDecls.push(`size: ${l}mm ${s}mm portrait;`);
    } else if (orient === 'portrait') {
      const s = Math.min(wMm, hMm);
      const l = Math.max(wMm, hMm);
      decls.push(`size: ${s}mm ${l}mm portrait;`);
      firstDecls.push(`size: ${s}mm ${l}mm portrait;`);
    } else {
      // Exact W x H as entered (use `portrait` so engine does not swap W/H)
      decls.push(`size: ${wMm}mm ${hMm}mm portrait;`);
      firstDecls.push(`size: ${wMm}mm ${hMm}mm portrait;`);
    }
  } else if (pageSize && PAGE_SIZES[pageSize]) {
    const spec = PAGE_SIZES[pageSize];
    const orientTok = orient === 'landscape' ? 'landscape' : 'portrait';
    const sizeVal = pageSize === 'Square' ? `${spec.css} portrait` : `${spec.css} ${orientTok}`;
    decls.push(`size: ${sizeVal};`);
    firstDecls.push(`size: ${sizeVal};`);
  } else if (orient) {
    // Keep document's @page paper size, flip orientation only
    decls.push(`size: ${orient};`);
    firstDecls.push(`size: ${orient};`);
  }

  if (options.margin && options.margin !== 'auto') {
    decls.push(`margin: ${options.margin};`);
    firstDecls.push(`margin: ${options.margin};`);
  }

  if (decls.length === 0) return '';
  return `@page { ${decls.join(' ')} }\n@page :first { ${firstDecls.join(' ')} }`;
}

export function parseLengthPt(value) {
  if (typeof value === 'number') return value;
  const s = String(value).trim().toLowerCase();
  const m = /^(-?\d+(?:\.\d+)?)\s*(mm|cm|in|pt|px)?$/.exec(s);
  if (!m) return -1;
  const n = Number(m[1]);
  switch (m[2] || 'pt') {
    case 'mm': return (n * 72.0) / 25.4;
    case 'cm': return (n * 72.0) / 2.54;
    case 'in': return n * 72.0;
    case 'px': return n * 0.75;
    default: return n;
  }
}

export function parseMargin(margin) {
  if (!margin || margin === 'auto') {
    return { top: -1, right: -1, bottom: -1, left: -1 };
  }
  const parts = String(margin).trim().split(/[\s,]+/).filter(Boolean).map(parseLengthPt);
  if (parts.length === 1) return { top: parts[0], right: parts[0], bottom: parts[0], left: parts[0] };
  if (parts.length === 2) return { top: parts[0], right: parts[1], bottom: parts[0], left: parts[1] };
  if (parts.length === 4) return { top: parts[0], right: parts[1], bottom: parts[2], left: parts[3] };
  return { top: -1, right: -1, bottom: -1, left: -1 };
}

/**
 * Lightweight structural inspector for generated PDF 1.7 bytes.
 */
export function inspectPdfBytes(pdf) {
  const headLen = Math.min(pdf.byteLength, 32);
  const headerStr = new TextDecoder('latin1').decode(pdf.subarray(0, headLen));
  const versionMatch = /^%PDF-(\d+\.\d+)/.exec(headerStr);
  const version = versionMatch ? versionMatch[1] : 'unknown';

  const tailStart = Math.max(0, pdf.byteLength - 256);
  const tailStr = new TextDecoder('latin1').decode(pdf.subarray(tailStart));
  const hasEof = tailStr.includes('%%EOF');
  const hasXref = tailStr.includes('startxref');

  // Scan object structure in latin1 (fast for browser UI telemetry)
  const scanLimit = Math.min(pdf.byteLength, 2 * 1024 * 1024);
  const raw = new TextDecoder('latin1').decode(pdf.subarray(0, scanLimit));
  const objects = (raw.match(/\d+\s+0\s+obj\b/g) || []).length;
  const embeddedFonts = (raw.match(/\/FontFile2\b/g) || []).length;
  const toUnicodeCmaps = (raw.match(/\/ToUnicode\b/g) || []).length;
  const outlines = /\/Outlines\s+\d+\s+0\s+R/.test(raw);
  const annotations = (raw.match(/\/Subtype\s*\/Link\b/g) || []).length;
  const flateStreams = (raw.match(/\/FlateDecode\b/g) || []).length;
  const mbMatch = /\/MediaBox\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\]/.exec(raw);
  const pageGeometry = mbMatch
    ? formatPageGeometry(Number(mbMatch[3]) - Number(mbMatch[1]), Number(mbMatch[4]) - Number(mbMatch[2]))
    : null;

  return {
    version,
    hasEof,
    hasXref,
    objects,
    embeddedFonts,
    toUnicodeCmaps,
    tagged: /\/StructTreeRoot\b/.test(raw),
    hasOutlines: outlines,
    linkCount: annotations,
    flateStreams,
    pageGeometry,
  };
}

/**
 * Compute SHA-256 hex digest (uses SubtleCrypto when available, pure-JS SHA-256 fallback otherwise).
 */
export async function sha256Hex(bytes) {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    try {
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below
    }
  }
  return sha256PureJs(bytes);
}

function sha256PureJs(msg) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = msg.length * 8;
  const paddedLen = Math.ceil((msg.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H).map((x) => x.toString(16).padStart(8, '0')).join('');
}

// Numeric values are part of the render ABI in wasm/src/main.blood.
export const PDF_PROFILES = ['none', 'pdfa-2b', 'pdfa-2u', 'pdfa-2a', 'pdfa-3b', 'pdfa-3u', 'pdfa-3a', 'pdfua-1'];
const RELATIONSHIPS = ['data', 'source', 'alternative', 'supplement', 'unspecified'];

export class BrowserBloodPdfEngine {
  constructor(instance, module, wasmBytesLength) {
    this._instance = instance;
    this._fonts = [];
    this._e = instance.exports;
    this._module = module;
    this.wasmBytesLength = wasmBytesLength;
    this.imports = WebAssembly.Module.imports(module);
    this.abiVersion = Number(this._e.bloodpdf_abi_version()) >>> 0;
    this._handle = this._e.bloodpdf_create();
    if (this._handle === 0n) {
      throw new Error('bloodpdf_create() returned null handle');
    }
  }

  _writeBytes(bytes) {
    const len = bytes.byteLength >>> 0;
    if (len === 0) return { ptr: 0, len: 0 };
    const ptr = this._e.blood_alloc(len, 16) >>> 0;
    if (ptr === 0) throw new Error(`blood_alloc(${len}) failed`);
    new Uint8Array(this._e.memory.buffer, ptr, len).set(bytes);
    return { ptr, len };
  }

  _freeSlice(slice) {
    if (slice.ptr !== 0 && slice.len > 0) {
      this._e.blood_free(slice.ptr, slice.len);
    }
  }

  _readError() {
    const len = Number(this._e.bloodpdf_error_len(this._handle)) >>> 0;
    if (len === 0) return '';
    const ptr = this._e.blood_alloc(len, 16) >>> 0;
    if (ptr === 0) return '';
    try {
      const n = Number(this._e.bloodpdf_copy_error(this._handle, ptr, len));
      if (n <= 0) return '';
      return textDecoder.decode(new Uint8Array(this._e.memory.buffer, ptr, n));
    } finally {
      this._e.blood_free(ptr, len);
    }
  }

  _readWarnings() {
    const len = Number(this._e.bloodpdf_warnings_len(this._handle)) >>> 0;
    if (len === 0) return [];
    const ptr = this._e.blood_alloc(len, 16) >>> 0;
    if (ptr === 0) return [];
    try {
      const n = Number(this._e.bloodpdf_copy_warnings(this._handle, ptr, len));
      if (n <= 0) return [];
      return textDecoder
        .decode(new Uint8Array(this._e.memory.buffer, ptr, n))
        .split('\n')
        .filter(Boolean);
    } finally {
      this._e.blood_free(ptr, len);
    }
  }

  // Each string or byte array is passed as a pointer/length pair. Release
  // even partially allocated arguments if a later allocation or call fails.
  _call(name, ...args) {
    const slices = [];
    try {
      const params = [];
      for (const arg of args) {
        if (typeof arg === 'number') {
          params.push(arg);
        } else {
          const bytes = typeof arg === 'string' ? textEncoder.encode(arg) : arg;
          const slice = this._writeBytes(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
          slices.push(slice);
          params.push(slice.ptr, slice.len);
        }
      }
      const rc = Number(this._e[name](this._handle, ...params));
      if (rc < 0) throw new Error(this._readError() || name + ' failed (' + rc + ')');
      return rc;
    } finally {
      for (const slice of slices) this._freeSlice(slice);
    }
  }

  registerFont(font) {
    const { family, weight = 400, style = 'normal', data } = font;
    const italic = style === 'italic' || style === 'oblique';
    const rc = this._call('bloodpdf_register_font', family, Number(weight), Number(italic), data);
    this._fonts.push(font);
    return rc;
  }

  renderDetailed(html, options = {}) {
    // A scoped handle keeps user files out of later renders, even on failure.
    if (options.fonts?.length || options.attachments?.length || options.images?.length) {
      const scoped = new BrowserBloodPdfEngine(this._instance, this._module, this.wasmBytesLength);
      try {
        for (const font of [...this._fonts, ...(options.fonts || [])]) scoped.registerFont(font);
        for (const image of options.images || []) scoped._call('bloodpdf_register_image', image.name, image.data);
        for (const file of options.attachments || []) {
          const relation = RELATIONSHIPS.indexOf(file.relationship || 'data');
          if (relation < 0) throw new Error('Invalid attachment relationship');
          scoped._call('bloodpdf_register_attachment', file.name, file.mimeType || 'application/octet-stream',
            file.description || '', relation, file.data);
        }
        return scoped._render(html, options);
      } finally {
        this._e.bloodpdf_destroy(scoped._handle);
      }
    }
    return this._render(html, options);
  }

  _render(html, options) {
    const t0 = performance.now();
    let size = PAGE_SIZES[options.pageSize] || { width: 0, height: 0 };
    if (options.pageSize === 'Custom') {
      const wMm = Number(options.customWidthMm);
      const hMm = Number(options.customHeightMm);
      if (Number.isFinite(wMm) && Number.isFinite(hMm) && wMm >= 40 && hMm >= 40) {
        size = { width: (wMm * 72.0) / 25.4, height: (hMm * 72.0) / 25.4 };
      }
    }
    const margin = parseMargin(options.margin);
    const landscape =
      options.orientation === 'landscape' || (options.orientation == null && Boolean(options.landscape))
        ? 1
        : 0;
    const overrideCss = options.skipPageOverride ? '' : buildPageOverrideCss(options);
    const combinedCss = [options.css || '', overrideCss].filter(Boolean).join('\n\n');
    const profile = PDF_PROFILES.indexOf(options.pdfStandard || 'none');
    if (profile < 0) throw new Error('Unsupported PDF profile');
    const flags = landscape | (options.compress === false ? 2 : 0) | (options.tagged ? 4 : 0) | (profile << 3);

    // All three setters affect only the next render. Always send defaults too,
    // so a failed call cannot leave stale values on the shared handle.
    this._call('bloodpdf_set_scale', Number(options.scale ?? 1));
    this._call('bloodpdf_set_document_options', options.creationDate || '', options.lang || '');
    this._call('bloodpdf_set_page_templates', options.headerTemplate || '', options.footerTemplate || '');
    this._call('bloodpdf_render', html, combinedCss, size.width, size.height,
      margin.top, margin.right, margin.bottom, margin.left, flags);
    try {
      const outLen = Number(this._e.bloodpdf_output_len(this._handle)) >>> 0;
      const pageCount = Number(this._e.bloodpdf_page_count(this._handle)) >>> 0;
      const warnings = this._readWarnings();

      let pdf = new Uint8Array(0);
      if (outLen > 0) {
        const outPtr = this._e.blood_alloc(outLen, 16) >>> 0;
        if (outPtr === 0) throw new Error(`blood_alloc(${outLen}) failed`);
        try {
          const copied = Number(this._e.bloodpdf_copy_output(this._handle, outPtr, outLen));
          if (copied < 0) throw new Error(`bloodpdf_copy_output failed (${copied})`);
          pdf = new Uint8Array(this._e.memory.buffer, outPtr, copied).slice();
        } finally {
          this._e.blood_free(outPtr, outLen);
        }
      }
      return {
        pdf,
        pageCount,
        renderMs: Math.max(0, performance.now() - t0),
        bytes: pdf.byteLength,
        warnings,
      };
    } finally {
      this._e.bloodpdf_free_output(this._handle);
    }
  }
}

export async function loadBrowserEngine(wasmUrl = './bloodpdf.wasm') {
  const resp = await fetch(wasmUrl);
  if (!resp.ok) {
    throw new Error(`Failed to fetch ${wasmUrl} (HTTP ${resp.status})`);
  }
  const bytes = new Uint8Array(await resp.arrayBuffer());
  const module = await WebAssembly.compile(bytes);

  const imports = WebAssembly.Module.imports(module);
  if (imports.length !== 0) {
    throw new Error(`Security violation: expected 0 Wasm imports, found ${imports.length}`);
  }

  const instance = await WebAssembly.instantiate(module, {});
  if (typeof instance.exports.__wasm_call_ctors === 'function') {
    instance.exports.__wasm_call_ctors();
  }
  return new BrowserBloodPdfEngine(instance, module, bytes.byteLength);
}
