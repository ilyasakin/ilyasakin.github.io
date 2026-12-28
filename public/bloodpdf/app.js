/**
 * bloodpdf v1.0.0 — Live Web Studio Controller.
 *
 * Boots `bloodpdf.wasm` (verified 0 host imports), loads bundled SIL OFL 1.1
 * IBM Plex Sans & Mono UTF-8 fonts once onto the engine handle, lazy-loads
 * compact SIL OFL 1.1 Noto Sans script fonts on demand whenever RTL or
 * non-Latin world scripts are detected, and renders any of the 13 presets or
 * user-edited HTML/CSS to deterministic PDF 1.7 live.
 */
import { mountCrimsonFluid } from './crimson-fluid.js';
import { PRESETS, getPresetById } from './presets.js';
import { inspectPdfBytes, loadBrowserEngine, sha256Hex } from './wasm-client.js';

const BUNDLED_FONTS = [
  { family: 'IBM Plex Sans', weight: 400, style: 'normal', url: './fonts/IBMPlexSans-Regular.ttf' },
  { family: 'IBM Plex Sans', weight: 700, style: 'normal', url: './fonts/IBMPlexSans-Bold.ttf' },
  { family: 'IBM Plex Sans', weight: 400, style: 'italic', url: './fonts/IBMPlexSans-Italic.ttf' },
  { family: 'IBM Plex Mono', weight: 400, style: 'normal', url: './fonts/IBMPlexMono-Regular.ttf' },
  { family: 'IBM Plex Mono', weight: 700, style: 'normal', url: './fonts/IBMPlexMono-Bold.ttf' },
];

// Compact SIL OFL 1.1 script fonts lazy-loaded & cached on demand when matching
// Unicode ranges appear in the active preset or user-edited HTML/CSS.
// (IBM Plex Sans already covers Latin, Turkish, Vietnamese, Greek & Cyrillic.)
const LAZY_SCRIPT_FONTS = [
  {
    id: 'arabic',
    label: 'Arabic',
    pattern: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/,
    faces: [
      { family: 'Noto Sans Arabic', weight: 400, style: 'normal', url: './fonts/NotoSansArabic-Regular.ttf' },
      { family: 'Noto Sans Arabic', weight: 700, style: 'normal', url: './fonts/NotoSansArabic-Bold.ttf' },
    ],
  },
  {
    id: 'hebrew',
    label: 'Hebrew',
    pattern: /[\u0590-\u05FF\uFB1D-\uFB4F]/,
    faces: [
      { family: 'Noto Sans Hebrew', weight: 400, style: 'normal', url: './fonts/NotoSansHebrew-Regular.ttf' },
      { family: 'Noto Sans Hebrew', weight: 700, style: 'normal', url: './fonts/NotoSansHebrew-Bold.ttf' },
    ],
  },
  {
    id: 'devanagari',
    label: 'Devanagari',
    pattern: /[\u0900-\u097F\uA8E0-\uA8FF]/,
    faces: [
      { family: 'Noto Sans Devanagari', weight: 400, style: 'normal', url: './fonts/NotoSansDevanagari-Regular.ttf' },
    ],
  },
  {
    id: 'thai',
    label: 'Thai',
    pattern: /[\u0E00-\u0E7F]/,
    faces: [
      { family: 'Noto Sans Thai', weight: 400, style: 'normal', url: './fonts/NotoSansThai-Regular.ttf' },
    ],
  },
  {
    id: 'georgian',
    label: 'Georgian',
    pattern: /[\u10A0-\u10FF\u1C90-\u1CBF\u2D00-\u2D2F]/,
    faces: [
      { family: 'Noto Sans Georgian', weight: 400, style: 'normal', url: './fonts/NotoSansGeorgian-Regular.ttf' },
    ],
  },
  {
    id: 'armenian',
    label: 'Armenian',
    pattern: /[\u0530-\u058F\uFB13-\uFB17]/,
    faces: [
      { family: 'Noto Sans Armenian', weight: 400, style: 'normal', url: './fonts/NotoSansArmenian-Regular.ttf' },
    ],
  },
  {
    id: 'cjk',
    label: 'CJK',
    pattern: /[\u3000-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF01-\uFF60]/,
    faces: [
      { family: 'Noto Sans CJK Subset', weight: 400, style: 'normal', url: './fonts/NotoSansCJK-Subset.ttf' },
    ],
  },
];

// DOM elements
const els = {
  bgCanvas: document.getElementById('bg'),
  toggleFluidBtn: document.getElementById('toggle-fluid-btn'),
  runtimePill: document.getElementById('runtime-pill'),
  runtimeStatusText: document.getElementById('runtime-status-text'),

  teleTime: document.getElementById('tele-time'),
  teleSize: document.getElementById('tele-size'),
  telePages: document.getElementById('tele-pages'),
  teleWasm: document.getElementById('tele-wasm'),
  teleImports: document.getElementById('tele-imports'),
  teleSha: document.getElementById('tele-sha'),

  presetList: document.getElementById('preset-list'),
  presetDesc: document.getElementById('preset-desc'),
  fontsBadge: document.getElementById('fonts-badge'),

  tabHtml: document.getElementById('tab-html'),
  tabCss: document.getElementById('tab-css'),
  htmlEditor: document.getElementById('html-editor'),
  cssEditor: document.getElementById('css-editor'),
  editorStats: document.getElementById('editor-stats'),
  autoRenderCheck: document.getElementById('auto-render-check'),
  errorBanner: document.getElementById('error-banner'),

  optPageSize: document.getElementById('opt-page-size'),
  optCustomWrap: document.getElementById('opt-custom-wrap'),
  optCustomW: document.getElementById('opt-custom-w'),
  optCustomH: document.getElementById('opt-custom-h'),
  optOrientation: document.getElementById('opt-orientation'),
  optMargin: document.getElementById('opt-margin'),
  resetBtn: document.getElementById('reset-btn'),
  renderBtn: document.getElementById('render-btn'),

  viewPdfBtn: document.getElementById('view-pdf-btn'),
  viewInspectBtn: document.getElementById('view-inspect-btn'),
  openTabBtn: document.getElementById('open-tab-btn'),
  downloadBtn: document.getElementById('download-btn'),

  pdfStage: document.getElementById('pdf-stage'),
  pdfFrame: document.getElementById('pdf-frame'),
  pdfFallback: document.getElementById('pdf-fallback'),
  fallbackMeta: document.getElementById('fallback-meta'),
  fallbackOpenBtn: document.getElementById('fallback-open-btn'),
  fallbackDlBtn: document.getElementById('fallback-dl-btn'),

  inspectStage: document.getElementById('inspect-stage'),
  inspVersion: document.getElementById('insp-version'),
  inspObjects: document.getElementById('insp-objects'),
  inspFlate: document.getElementById('insp-flate'),
  inspFonts: document.getElementById('insp-fonts'),
  inspCmap: document.getElementById('insp-cmap'),
  inspNav: document.getElementById('insp-nav'),
  inspXref: document.getElementById('insp-xref'),
  inspShaFull: document.getElementById('insp-sha-full'),
  inspWarnCount: document.getElementById('insp-warn-count'),
  inspWarnings: document.getElementById('insp-warnings'),
  inspRaw: document.getElementById('insp-raw'),
};

const state = {
  engine: null,
  ready: false,
  activePresetId: 'invoice',
  lastPdfUrl: null,
  lastResult: null,
  lastSha256: null,
  fluidOn: true,
  stopFluid: null,
  debounceTimer: null,
  registeredFonts: 0,
  loadedScriptGroups: new Set(),
  loadingScriptPromises: new Map(),
};

function fmtKb(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtMs(ms) {
  if (ms < 10) return `${ms.toFixed(2)} ms`;
  return `${ms.toFixed(1)} ms`;
}

function setRuntimeStatus(kind, text) {
  els.runtimePill.classList.remove('is-loading', 'is-ready', 'is-error');
  els.runtimePill.classList.add(`is-${kind}`);
  els.runtimeStatusText.textContent = text;
}

function showError(msg) {
  if (!msg) {
    els.errorBanner.hidden = true;
    els.errorBanner.textContent = '';
    return;
  }
  els.errorBanner.hidden = false;
  els.errorBanner.textContent = msg;
}

function updateEditorStats() {
  const len = els.htmlEditor.value.length;
  const lines = els.htmlEditor.value.split('\n').length;
  els.editorStats.textContent = `${lines.toLocaleString()} lines · ${fmtKb(len)}`;
}

function buildPresetButtons() {
  els.presetList.innerHTML = '';
  for (const preset of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dataset.presetId = preset.id;
    btn.setAttribute('role', 'tab');
    btn.innerHTML = `
      <span class="preset-btn-title">${preset.index}. ${preset.shortName}</span>
      <span class="preset-btn-tag">${preset.tag}</span>
    `;
    btn.addEventListener('click', () => selectPreset(preset.id));
    els.presetList.appendChild(btn);
  }
}

function selectPreset(id, shouldRender = true) {
  const preset = getPresetById(id);
  state.activePresetId = preset.id;

  for (const btn of els.presetList.querySelectorAll('.preset-btn')) {
    const active = btn.dataset.presetId === preset.id;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }

  els.presetDesc.textContent = preset.description;
  els.htmlEditor.value = preset.html;
  els.cssEditor.value = '';
  els.optPageSize.value = 'preset';
  if (els.optCustomWrap) els.optCustomWrap.hidden = true;
  els.optOrientation.value = 'preset';
  els.optMargin.value = 'auto';
  updateEditorStats();

  if (shouldRender && state.ready) {
    renderNow();
  }
}

function getRenderOptions() {
  const pageSizeVal = els.optPageSize.value;
  const orientVal = els.optOrientation.value;
  return {
    css: els.cssEditor.value,
    pageSize: pageSizeVal === 'preset' ? undefined : pageSizeVal,
    customWidthMm: pageSizeVal === 'Custom' ? Number(els.optCustomW?.value || 210) : undefined,
    customHeightMm: pageSizeVal === 'Custom' ? Number(els.optCustomH?.value || 297) : undefined,
    orientation: orientVal === 'preset' ? undefined : orientVal,
    landscape: orientVal === 'landscape',
    margin: els.optMargin.value === 'auto' ? undefined : els.optMargin.value,
  };
}

function updateInspector(pdf, warnings, shaHex) {
  const info = inspectPdfBytes(pdf);
  els.inspVersion.textContent = `%PDF-${info.version}`;
  els.inspObjects.textContent = info.objects.toLocaleString();
  els.inspFlate.textContent = info.flateStreams.toLocaleString();
  els.inspFonts.textContent = info.embeddedFonts.toLocaleString();
  els.inspCmap.textContent = info.toUnicodeCmaps.toLocaleString();
  els.inspNav.textContent = `${info.hasOutlines ? 'Outlines ✓' : 'No Outlines'} · ${info.linkCount} links`;
  els.inspXref.textContent = info.hasXref && info.hasEof ? 'xref + %%EOF valid' : 'structure check failed';
  els.inspShaFull.textContent = shaHex;

  els.inspWarnCount.textContent = String(warnings.length);
  els.inspWarnings.textContent = warnings.length ? warnings.join('\n') : 'No warnings.';

  const headSlice = new TextDecoder('latin1').decode(pdf.subarray(0, Math.min(260, pdf.byteLength)));
  const tailSlice = new TextDecoder('latin1').decode(pdf.subarray(Math.max(0, pdf.byteLength - 320)));
  els.inspRaw.textContent = `${headSlice.replace(/[^\x20-\x7e\r\n]/g, '.')}\n\n[ ... ${pdf.byteLength.toLocaleString()} bytes total ... ]\n\n${tailSlice.replace(/[^\x20-\x7e\r\n]/g, '.')}`;
}

function updateFontsBadge(loadingLabels = null) {
  if (loadingLabels && loadingLabels.length > 0) {
    els.fontsBadge.textContent = `Loading fonts: ${loadingLabels.join(', ')}…`;
    els.fontsBadge.classList.remove('badge-ok');
    els.fontsBadge.classList.add('badge-neutral');
    return;
  }
  const extraCount = state.loadedScriptGroups.size;
  if (extraCount === 0) {
    els.fontsBadge.textContent = `UTF-8 TTF: IBM Plex (${state.registeredFonts} faces)`;
  } else if (extraCount <= 2) {
    const labels = LAZY_SCRIPT_FONTS
      .filter((g) => state.loadedScriptGroups.has(g.id))
      .map((g) => g.label)
      .join(' + ');
    els.fontsBadge.textContent = `UTF-8 TTF: IBM Plex + ${labels} (${state.registeredFonts} faces)`;
  } else {
    els.fontsBadge.textContent = `UTF-8 TTF: IBM Plex + ${extraCount} scripts (${state.registeredFonts} faces)`;
  }
  els.fontsBadge.classList.remove('badge-neutral');
  els.fontsBadge.classList.add('badge-ok');
}

async function ensureScriptFontsForText(engine, sourceText) {
  const needed = LAZY_SCRIPT_FONTS.filter(
    (g) => !state.loadedScriptGroups.has(g.id) && g.pattern.test(sourceText)
  );
  if (needed.length === 0) return;

  updateFontsBadge(needed.map((g) => g.label));
  await Promise.all(
    needed.map((group) => {
      if (state.loadingScriptPromises.has(group.id)) {
        return state.loadingScriptPromises.get(group.id);
      }
      const promise = (async () => {
        const fetched = await Promise.all(
          group.faces.map(async (f) => {
            const resp = await fetch(f.url);
            if (!resp.ok) throw new Error(`Failed to fetch font ${f.url} (HTTP ${resp.status})`);
            const bytes = new Uint8Array(await resp.arrayBuffer());
            return { ...f, data: bytes };
          })
        );
        for (const font of fetched) {
          engine.registerFont({
            family: font.family,
            weight: font.weight,
            style: font.style,
            data: font.data,
          });
          state.registeredFonts += 1;
        }
        state.loadedScriptGroups.add(group.id);
      })().finally(() => {
        state.loadingScriptPromises.delete(group.id);
      });
      state.loadingScriptPromises.set(group.id, promise);
      return promise;
    })
  );
  updateFontsBadge();
}

async function renderNow() {
  if (!state.engine) return;
  showError('');

  const html = els.htmlEditor.value;
  const options = getRenderOptions();

  try {
    await ensureScriptFontsForText(state.engine, `${html}\n${options.css || ''}`);
    const res = state.engine.renderDetailed(html, options);
    state.lastResult = res;

    // Telemetry updates
    const info = inspectPdfBytes(res.pdf);
    res.pageGeometry = info.pageGeometry;
    els.teleTime.textContent = fmtMs(res.renderMs);
    els.teleTime.classList.toggle('tele-fast', res.renderMs < 50);
    els.teleSize.textContent = fmtKb(res.bytes);
    const pgWord = res.pageCount === 1 ? 'pg' : 'pgs';
    els.telePages.textContent = info.pageGeometry
      ? `${res.pageCount} ${pgWord} · ${info.pageGeometry.paperName} ${info.pageGeometry.orientation}`
      : `${res.pageCount} ${res.pageCount === 1 ? 'page' : 'pages'}`;
    els.telePages.title = info.pageGeometry ? info.pageGeometry.summary : '';

    // Replace Blob URL cleanly (avoid memory leaks)
    if (state.lastPdfUrl) {
      URL.revokeObjectURL(state.lastPdfUrl);
    }
    const blob = new Blob([res.pdf], { type: 'application/pdf' });
    state.lastPdfUrl = URL.createObjectURL(blob);

    const inlineSupported = navigator.pdfViewerEnabled !== false;
    if (inlineSupported) {
      els.pdfFallback.hidden = true;
      els.pdfFrame.src = `${state.lastPdfUrl}#toolbar=1&navpanes=0&view=FitH`;
    } else {
      els.pdfFallback.hidden = false;
      els.fallbackMeta.textContent = `${res.pageCount} pages · ${fmtKb(res.bytes)} · ${fmtMs(res.renderMs)}`;
    }

    els.openTabBtn.disabled = false;
    els.downloadBtn.disabled = false;

    // Deterministic SHA-256 + Inspector
    const shaHex = await sha256Hex(res.pdf);
    state.lastSha256 = shaHex;
    els.teleSha.textContent = `${shaHex.slice(0, 12)}…`;
    updateInspector(res.pdf, res.warnings, shaHex);
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    showError(`Render error: ${message}`);
    return null;
  }
}

function scheduleAutoRender() {
  updateEditorStats();
  if (!state.ready || !els.autoRenderCheck.checked) return;
  if (state.debounceTimer) clearTimeout(state.debounceTimer);
  const delay = els.htmlEditor.value.length > 50000 ? 360 : 180;
  state.debounceTimer = setTimeout(() => {
    renderNow();
  }, delay);
}

function downloadCurrentPdf() {
  if (!state.lastPdfUrl) return;
  const a = document.createElement('a');
  a.href = state.lastPdfUrl;
  a.download = `bloodpdf-${state.activePresetId}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function openCurrentPdfTab() {
  if (!state.lastPdfUrl) return;
  window.open(state.lastPdfUrl, '_blank', 'noopener,noreferrer');
}

function wireUiEvents() {
  // Fluid FX toggle
  els.toggleFluidBtn.addEventListener('click', () => {
    state.fluidOn = !state.fluidOn;
    document.body.classList.toggle('fluid-off', !state.fluidOn);
    els.toggleFluidBtn.textContent = `Fluid FX: ${state.fluidOn ? 'On' : 'Off'}`;
    if (state.fluidOn && !state.stopFluid) {
      state.stopFluid = mountCrimsonFluid(els.bgCanvas);
    } else if (!state.fluidOn && state.stopFluid) {
      state.stopFluid();
      state.stopFluid = null;
    }
  });

  // Editor tabs
  const setEditorTab = (tab) => {
    const isHtml = tab === 'html';
    els.tabHtml.classList.toggle('is-active', isHtml);
    els.tabHtml.setAttribute('aria-selected', String(isHtml));
    els.tabCss.classList.toggle('is-active', !isHtml);
    els.tabCss.setAttribute('aria-selected', String(!isHtml));
    els.htmlEditor.hidden = !isHtml;
    els.cssEditor.hidden = isHtml;
  };
  els.tabHtml.addEventListener('click', () => setEditorTab('html'));
  els.tabCss.addEventListener('click', () => setEditorTab('css'));

  // Preview tabs
  const setPreviewTab = (mode) => {
    const isPdf = mode === 'pdf';
    els.viewPdfBtn.classList.toggle('is-active', isPdf);
    els.viewPdfBtn.setAttribute('aria-selected', String(isPdf));
    els.viewInspectBtn.classList.toggle('is-active', !isPdf);
    els.viewInspectBtn.setAttribute('aria-selected', String(!isPdf));
    els.pdfStage.hidden = !isPdf;
    els.inspectStage.hidden = isPdf;
  };
  els.viewPdfBtn.addEventListener('click', () => setPreviewTab('pdf'));
  els.viewInspectBtn.addEventListener('click', () => setPreviewTab('inspect'));

  // Editor typing & Tab key indentation + Cmd/Ctrl+Enter shortcut
  const onEditorKeydown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      renderNow();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      ta.value = ta.value.slice(0, start) + '  ' + ta.value.slice(end);
      ta.selectionStart = ta.selectionEnd = start + 2;
      scheduleAutoRender();
    }
  };
  els.htmlEditor.addEventListener('input', scheduleAutoRender);
  els.cssEditor.addEventListener('input', scheduleAutoRender);
  els.htmlEditor.addEventListener('keydown', onEditorKeydown);
  els.cssEditor.addEventListener('keydown', onEditorKeydown);

  // Page options instant re-render
  els.optPageSize.addEventListener('change', () => {
    if (els.optCustomWrap) {
      els.optCustomWrap.hidden = els.optPageSize.value !== 'Custom';
    }
    if (state.ready) renderNow();
  });
  if (els.optCustomW) {
    els.optCustomW.addEventListener('input', () => state.ready && scheduleAutoRender());
    els.optCustomW.addEventListener('change', () => state.ready && renderNow());
  }
  if (els.optCustomH) {
    els.optCustomH.addEventListener('input', () => state.ready && scheduleAutoRender());
    els.optCustomH.addEventListener('change', () => state.ready && renderNow());
  }
  els.optOrientation.addEventListener('change', () => state.ready && renderNow());
  els.optMargin.addEventListener('change', () => state.ready && renderNow());

  els.renderBtn.addEventListener('click', () => renderNow());
  els.resetBtn.addEventListener('click', () => selectPreset(state.activePresetId, true));
  els.downloadBtn.addEventListener('click', downloadCurrentPdf);
  els.openTabBtn.addEventListener('click', openCurrentPdfTab);
  els.fallbackDlBtn.addEventListener('click', downloadCurrentPdf);
  els.fallbackOpenBtn.addEventListener('click', openCurrentPdfTab);
}

async function loadBundledFonts(engine) {
  const loaded = await Promise.all(
    BUNDLED_FONTS.map(async (f) => {
      const resp = await fetch(f.url);
      if (!resp.ok) throw new Error(`Failed to fetch font ${f.url} (HTTP ${resp.status})`);
      const bytes = new Uint8Array(await resp.arrayBuffer());
      return { ...f, data: bytes };
    })
  );

  for (const font of loaded) {
    engine.registerFont({
      family: font.family,
      weight: font.weight,
      style: font.style,
      data: font.data,
    });
  }
  state.registeredFonts = loaded.length;
  updateFontsBadge();
}

async function boot() {
  buildPresetButtons();
  wireUiEvents();
  selectPreset('invoice', false);

  // Start optional WebGL2 fluid background
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!prefersReduced) {
    state.stopFluid = mountCrimsonFluid(els.bgCanvas);
  } else {
    state.fluidOn = false;
    document.body.classList.add('fluid-off');
    els.toggleFluidBtn.textContent = 'Fluid FX: Off';
  }

  try {
    setRuntimeStatus('loading', 'Loading bloodpdf.wasm…');
    const engine = await loadBrowserEngine('./bloodpdf.wasm');
    state.engine = engine;

    els.teleWasm.textContent = fmtKb(engine.wasmBytesLength);
    els.teleImports.textContent = `${engine.imports.length} (Verified)`;

    setRuntimeStatus('loading', 'Registering UTF-8 TTF fonts…');
    await loadBundledFonts(engine);

    state.ready = true;
    setRuntimeStatus('ready', `Ready · ${fmtKb(engine.wasmBytesLength)} · 0 imports`);
    await renderNow();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setRuntimeStatus('error', 'Wasm load failed');
    showError(`Engine startup failed: ${message}. Run ./scripts/build.sh --release to build web/bloodpdf.wasm.`);
  }
}

// Clean programmatic hook for testing & verification
window.__bloodpdfStudio = {
  getPresets: () => PRESETS.map((p) => p.id),
  selectPreset: async (id) => {
    selectPreset(id, false);
    return renderNow();
  },
  setPageOptions: async (opts = {}) => {
    if (opts.pageSize !== undefined) {
      els.optPageSize.value = opts.pageSize;
      if (els.optCustomWrap) els.optCustomWrap.hidden = opts.pageSize !== 'Custom';
    }
    if (opts.customWidthMm !== undefined && els.optCustomW) {
      els.optCustomW.value = String(opts.customWidthMm);
    }
    if (opts.customHeightMm !== undefined && els.optCustomH) {
      els.optCustomH.value = String(opts.customHeightMm);
    }
    if (opts.orientation !== undefined) {
      els.optOrientation.value = opts.orientation;
    }
    if (opts.margin !== undefined) {
      els.optMargin.value = opts.margin;
    }
    return renderNow();
  },
  renderNow: () => renderNow(),
  getState: () => ({
    ready: state.ready,
    activePresetId: state.activePresetId,
    registeredFonts: state.registeredFonts,
    loadedScriptGroups: Array.from(state.loadedScriptGroups),
    wasmBytes: state.engine ? state.engine.wasmBytesLength : 0,
    importsCount: state.engine ? state.engine.imports.length : -1,
    lastSha256: state.lastSha256,
    lastResult: state.lastResult
      ? {
          bytes: state.lastResult.bytes,
          pageCount: state.lastResult.pageCount,
          renderMs: state.lastResult.renderMs,
          warnings: state.lastResult.warnings,
          pageGeometry: state.lastResult.pageGeometry || null,
        }
      : null,
  }),
};

boot();
