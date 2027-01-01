/**
 * bloodpdf — Live Web Studio Controller.
 *
 * Boots `bloodpdf.wasm` (verified 0 host imports), loads bundled SIL OFL 1.1
 * IBM Plex Sans & Mono UTF-8 fonts once onto the engine handle, lazy-loads
 * compact SIL OFL 1.1 Noto Sans script fonts on demand whenever RTL or
 * non-Latin world scripts are detected, and renders any of the 14 presets or
 * user-edited HTML/CSS to deterministic PDF 1.7 live.
 */
import { setupPdfSettings } from './settings.js?v=1.8.2';
import { setupEditor } from './editor.js?v=1.8.2';
import { mountCrimsonFluid } from './crimson-fluid.js';
import { PRESETS, getPresetById } from './presets.js?v=1.8.2';
import { inspectPdfBytes, loadBrowserEngine, sha256Hex } from './wasm-client.js?v=1.8.2';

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

  renderStatus: document.getElementById('render-status'),
  teleSize: document.getElementById('tele-size'),
  telePages: document.getElementById('tele-pages'),
  teleWasm: document.getElementById('tele-wasm'),
  teleImports: document.getElementById('tele-imports'),
  viewerTools: document.getElementById('viewer-tools'),

  presetList: document.getElementById('preset-list'),
  presetDesc: document.getElementById('preset-desc'),
  fontsBadge: document.getElementById('fonts-badge'),

  tabHtml: document.getElementById('tab-html'),
  tabCss: document.getElementById('tab-css'),
  htmlEditor: document.getElementById('html-editor'),
  cssEditor: document.getElementById('css-editor'),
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
  activePresetId: null,
  drafts: new Map(),
  revision: 0,
  lastPdfUrl: null,
  lastResult: null,
  lastSha256: null,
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

// Applying a dialog is an explicit render, even when live editing is paused.
const settings = setupPdfSettings(() => els.renderBtn.click());
const refreshEditor = setupEditor(els.htmlEditor, els.cssEditor);
const draftFields = [els.htmlEditor, els.cssEditor, els.optPageSize, els.optOrientation,
  els.optMargin, els.optCustomW, els.optCustomH];

function selectPreset(id, shouldRender = true, reset = false) {
  const preset = getPresetById(id);
  if (state.activePresetId && !reset) {
    state.drafts.set(state.activePresetId, { fields: draftFields.map(field => field.value), options: settings.options });
  }
  if (reset) state.drafts.delete(preset.id);
  state.activePresetId = preset.id;
  els.presetList.value = preset.id;
  document.getElementById('preset-name').textContent = preset.shortName;
  els.presetList.title = els.presetDesc.textContent = preset.description;
  const draft = state.drafts.get(preset.id);
  const values = draft?.fields || [preset.html, '', 'preset', 'preset', 'auto', '210', '297'];
  draftFields.forEach((field, index) => { field.value = values[index]; });
  settings.load(draft?.options);
  els.optCustomWrap.hidden = els.optPageSize.value !== 'Custom';
  for (const editor of [els.htmlEditor, els.cssEditor]) {
    editor.setSelectionRange(0, 0);
    editor.scrollTop = editor.scrollLeft = 0;
  }
  els.tabHtml.click();
  if (shouldRender) renderNow();
}

function getRenderOptions() {
  const pageSizeVal = els.optPageSize.value;
  const orientVal = els.optOrientation.value;
  return {
    ...settings.options,
    css: els.cssEditor.value,
    pageSize: pageSizeVal === 'preset' ? undefined : pageSizeVal,
    customWidthMm: pageSizeVal === 'Custom' ? Number(els.optCustomW?.value || 210) : undefined,
    customHeightMm: pageSizeVal === 'Custom' ? Number(els.optCustomH?.value || 297) : undefined,
    orientation: orientVal === 'preset' ? undefined : orientVal,
    landscape: orientVal === 'landscape',
    margin: settings.margin,
  };
}

function updateInspector(pdf, warnings, shaHex, info) {
  els.inspVersion.textContent = `%PDF-${info.version}`;
  els.inspObjects.textContent = info.objects.toLocaleString();
  els.inspFlate.textContent = info.flateStreams.toLocaleString();
  els.inspFonts.textContent = info.embeddedFonts.toLocaleString();
  els.inspCmap.textContent = info.toUnicodeCmaps.toLocaleString();
  els.inspNav.textContent = `${info.hasOutlines ? 'Outlines ✓' : 'No Outlines'} · ${info.linkCount} links`;
  els.inspXref.textContent = info.hasXref && info.hasEof ? 'xref + %%EOF valid' : 'structure check failed';
  els.inspXref.classList.toggle('badge-ok', info.hasXref && info.hasEof);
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

async function loadFont(font) {
  const response = await fetch(font.url);
  if (!response.ok) throw new Error(`Failed to fetch font ${font.url} (HTTP ${response.status})`);
  return { ...font, data: new Uint8Array(await response.arrayBuffer()) };
}

async function ensureScriptFontsForText(engine, sourceText, revision) {
  const needed = LAZY_SCRIPT_FONTS.filter(
    group => !state.loadedScriptGroups.has(group.id) && group.pattern.test(sourceText)
  );
  if (!needed.length) {
    updateFontsBadge();
    return;
  }

  updateFontsBadge(needed.map(group => group.label));
  // Fetch concurrently, but register in a fixed order so network timing
  // cannot change font indices or the digest shown in the inspector.
  const groups = await Promise.all(needed.map(group => {
    if (!state.loadingScriptPromises.has(group.id)) {
      const promise = Promise.all(group.faces.map(loadFont))
        .finally(() => state.loadingScriptPromises.delete(group.id));
      state.loadingScriptPromises.set(group.id, promise);
    }
    return state.loadingScriptPromises.get(group.id);
  }));
  if (revision !== state.revision) return;
  groups.forEach((fonts, index) => {
    for (const font of fonts) {
      engine.registerFont(font);
      state.registeredFonts++;
    }
    state.loadedScriptGroups.add(needed[index].id);
  });
  updateFontsBadge();
}

function setRenderStatus(kind, message) {
  els.renderStatus.className = 'status is-' + kind;
  els.renderBtn.classList.toggle('pending', kind === 'loading' && !els.autoRenderCheck.checked);
  els.renderStatus.textContent = message;
  if (kind === 'ready') {
    const label = document.createElement('span');
    label.textContent = 'Rendered in ';
    els.renderStatus.prepend(label);
  }
  // Never export the preceding render as if it represented pending edits.
  for (const button of [els.openTabBtn, els.downloadBtn, els.fallbackDlBtn, els.fallbackOpenBtn]) {
    button.disabled = kind !== 'ready';
  }
}

function showPreview() {
  const res = state.lastResult;
  if (!res) return;
  const inline = navigator.pdfViewerEnabled !== false;
  els.pdfFallback.hidden = inline;
  els.pdfFrame.hidden = !inline;
  els.viewerTools.hidden = !inline || els.pdfStage.hidden || !window.chrome;
  // A new URL forces native viewers to apply changes to their toolbar.
  if (state.lastPdfUrl) URL.revokeObjectURL(state.lastPdfUrl);
  state.lastPdfUrl = URL.createObjectURL(new Blob([res.pdf], { type: 'application/pdf' }));
  if (inline) {
    const tools = els.viewerTools.getAttribute('aria-pressed') === 'true';
    els.pdfStage.classList.toggle('tools', tools);
    els.pdfFrame.src = state.lastPdfUrl + '#toolbar=' + Number(tools) + '&navpanes=0&view=FitH';
  } else {
    els.fallbackMeta.textContent = els.telePages.textContent + ' · ' + fmtKb(res.bytes);
  }
}

function validateDimensions() {
  const valid = els.optCustomWrap.hidden || (els.optCustomW.validity.valid && els.optCustomH.validity.valid);
  showError(valid ? '' : 'Enter a width and height between 40 and 2,000 mm in Page settings.');
  if (!valid) setRenderStatus('error', 'Invalid page size');
  return valid;
}

async function renderNow() {
  if (!state.ready) return;
  clearTimeout(state.debounceTimer);
  const revision = ++state.revision;
  if (!validateDimensions()) return;
  setRenderStatus('loading', 'Rendering…');
  const html = els.htmlEditor.value;
  const options = getRenderOptions();
  try {
    const text = [html, options.css, options.headerTemplate, options.footerTemplate].join('\n');
    await ensureScriptFontsForText(state.engine, text, revision);
    if (revision !== state.revision) return;
    const res = state.engine.renderDetailed(html, options);
    const shaHex = await sha256Hex(res.pdf);
    if (revision !== state.revision) return;
    const info = inspectPdfBytes(res.pdf);
    res.pageGeometry = info.pageGeometry;
    state.lastResult = res;
    state.lastSha256 = shaHex;
    els.teleSize.textContent = fmtKb(res.bytes);
    const pages = res.pageCount + (res.pageCount === 1 ? ' page' : ' pages');
    const geometry = info.pageGeometry;
    const paper = geometry && (geometry.paperName === 'Square' ? 'Square' :
      geometry.paperName === 'Custom' ? geometry.dimsLabel : geometry.paperName + ' ' + geometry.orientation);
    els.telePages.textContent = paper ? pages + ' · ' + paper : pages;
    els.telePages.title = geometry?.summary || '';
    const scaleLabel = Number(((options.scale ?? 1) * 100).toFixed(6)) + '%';
    document.getElementById('tele-scale').textContent = scaleLabel;
    updateInspector(res.pdf, res.warnings, shaHex, info);
    const countLabel = (count, label) => count && count + ' ' + label + (count === 1 ? '' : 's');
    const profile = options.pdfStandard && options.pdfStandard !== 'none'
      ? options.pdfStandard.replace('pdfa-', 'PDF/A-').replace('pdfua-', 'PDF/UA-') : 'PDF 1.7';
    document.getElementById('output-summary').textContent = [
      profile, scaleLabel + ' scale',
      options.compress === false ? 'Uncompressed' : 'Compressed',
      info.tagged ? 'Tagged' : 'Untagged', options.lang, options.creationDate,
      countLabel(options.attachments?.length, 'attached file'),
      countLabel(options.fonts?.length, 'custom font'),
      countLabel(options.images?.length, 'image'),
    ].filter(Boolean).join(' · ');
    els.viewInspectBtn.classList.toggle('has-warnings', res.warnings.length > 0);
    els.viewInspectBtn.title = res.warnings.length ? res.warnings.join('\n') : 'Inspect PDF';
    showPreview();
    setRenderStatus('ready', fmtMs(res.renderMs));
    return res;
  } catch (err) {
    if (revision !== state.revision) return;
    updateFontsBadge();
    setRenderStatus('error', 'Render failed');
    showError('Render error: ' + (err instanceof Error ? err.message : String(err)));
    return null;
  }
}

function scheduleAutoRender() {
  if (!state.ready) return;
  clearTimeout(state.debounceTimer);
  ++state.revision;
  if (!validateDimensions()) return;
  setRenderStatus('loading', 'Changes pending');
  if (els.autoRenderCheck.checked) {
    state.debounceTimer = setTimeout(renderNow, els.htmlEditor.value.length > 50000 ? 360 : 180);
  }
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

function wireTabs(buttons, onChange) {
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const tab of buttons) {
        const active = tab === button;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
      }
      onChange();
    });
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === 'Home' ? buttons[0] : event.key === 'End' ? buttons.at(-1)
        : buttons.find(tab => tab !== button);
      target.focus();
      target.click();
    });
  }
}

function wireUiEvents() {
  document.body.classList.add('fluid-off');
  els.toggleFluidBtn.addEventListener('click', () => {
    if (state.stopFluid) {
      state.stopFluid();
      state.stopFluid = null;
    } else {
      document.body.classList.remove('fluid-off');
      state.stopFluid = mountCrimsonFluid(els.bgCanvas);
    }
    document.body.classList.toggle('fluid-off', !state.stopFluid);
    els.toggleFluidBtn.setAttribute('aria-pressed', String(Boolean(state.stopFluid)));
  });

  for (const preset of PRESETS) {
    els.presetList.add(new Option(preset.shortName + ' — ' + preset.tag, preset.id));
  }
  els.presetList.addEventListener('change', () => selectPreset(els.presetList.value));

  const switches = document.querySelectorAll('.mobile-switch button');
  for (const button of switches) {
    button.addEventListener('click', () => {
      for (const item of switches) item.setAttribute('aria-pressed', String(item === button));
      document.querySelector('.studio-grid').dataset.pane = button.getAttribute('aria-controls');
    });
  }
  wireTabs([els.tabHtml, els.tabCss], refreshEditor);
  wireTabs([els.viewPdfBtn, els.viewInspectBtn], () => {
    els.viewerTools.hidden = els.pdfStage.hidden || navigator.pdfViewerEnabled === false || !window.chrome;
  });
  els.viewerTools.addEventListener('click', () => {
    els.viewerTools.setAttribute('aria-pressed', String(els.viewerTools.getAttribute('aria-pressed') !== 'true'));
    showPreview();
  });

  for (const field of draftFields) {
    field.addEventListener(field.tagName === 'SELECT' ? 'change' : 'input', () => {
      els.optCustomWrap.hidden = els.optPageSize.value !== 'Custom';
      scheduleAutoRender();
    });
  }
  els.autoRenderCheck.addEventListener('change', () => {
    clearTimeout(state.debounceTimer);
    if (els.autoRenderCheck.checked && els.downloadBtn.disabled) renderNow();
    else if (!els.autoRenderCheck.checked && els.downloadBtn.disabled) els.renderBtn.classList.add('pending');
  });
  const apple = /Mac|iPhone|iPad/.test(navigator.platform);
  els.renderBtn.querySelector('kbd').textContent = apple ? '⌘↵' : 'Ctrl ↵';
  els.renderBtn.title = 'Render PDF (' + (apple ? '⌘' : 'Ctrl') + ' + Enter)';
  document.addEventListener('keydown', event => {
    if (!document.querySelector('dialog[open]') && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      els.renderBtn.click();
    }
  });
  els.renderBtn.addEventListener('click', async () => {
    const result = await renderNow();
    if (result && matchMedia('(max-width: 820px)').matches) {
      els.viewPdfBtn.click();
      switches[1].click();
    }
  });
  els.resetBtn.addEventListener('click', () => {
    const edited = els.htmlEditor.value !== getPresetById(state.activePresetId).html || els.cssEditor.value;
    if ((edited || document.getElementById('setup-btn').classList.contains('modified')) &&
        !confirm('Discard changes, files and settings for this preset?')) return;
    selectPreset(state.activePresetId, true, true);
  });
  els.downloadBtn.addEventListener('click', downloadCurrentPdf);
  els.openTabBtn.addEventListener('click', openCurrentPdfTab);
  els.fallbackDlBtn.addEventListener('click', downloadCurrentPdf);
  els.fallbackOpenBtn.addEventListener('click', openCurrentPdfTab);
}

async function loadBundledFonts(engine) {
  const loaded = await Promise.all(BUNDLED_FONTS.map(loadFont));
  for (const font of loaded) engine.registerFont(font);
  state.registeredFonts = loaded.length;
  updateFontsBadge();
}

async function boot() {
  wireUiEvents();
  selectPreset('invoice', false);

  try {
    setRuntimeStatus('loading', 'Loading engine…');
    const engine = await loadBrowserEngine('./bloodpdf.wasm?v=1.8.2');
    state.engine = engine;

    els.teleWasm.textContent = fmtKb(engine.wasmBytesLength);
    els.teleImports.textContent = `${engine.imports.length} (Verified)`;

    setRuntimeStatus('loading', 'Loading fonts…');
    await loadBundledFonts(engine);

    state.ready = true;
    els.renderBtn.disabled = false;
    setRuntimeStatus('ready', 'Wasm ready');
    await renderNow();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setRuntimeStatus('error', 'Wasm load failed');
    setRenderStatus('error', 'Engine unavailable');
    showError('Engine startup failed: ' + message + '. Reload the page to retry.');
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
    if (opts.margin !== undefined) els.optMargin.value = opts.margin;
    const options = { ...settings.options };
    for (const key of ['scale', 'compress', 'tagged', 'pdfStandard', 'lang', 'creationDate',
      'headerTemplate', 'footerTemplate', 'attachments', 'images', 'fonts']) {
      if (opts[key] !== undefined) options[key] = opts[key];
    }
    settings.load(options);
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
