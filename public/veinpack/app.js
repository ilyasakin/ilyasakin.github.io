// veinpack Studio — Main Application Controller (pure vanilla ES module)

import { DROPIN_ECOSYSTEMS, JS_PLUGIN_MODES, PRESETS } from './presets.js';
import { VeinpackWasmBridge, gzipByteLength, sha256Hex } from './wasm-bridge.js';
import { detectLang, escapeHtml, highlightCode } from './highlight.js';
import { extractInlineSourceMap, renderSourceMapPanel } from './sourcemap-view.js';
import { buildAnalyzerModel, formatBytes, renderModuleGraph, renderShakenSummaryBar, renderTreemap } from './treemap.js';
import { SandboxRunner } from './sandbox.js';
import { buildProvenanceManifestJson, renderZeroTrustPanel, runZeroTrustAudit } from './zerotrust.js';

const bridge = new VeinpackWasmBridge();

const state = {
  preset: PRESETS[0],
  dropInEcosystem: 'webpack',
  jsPluginMode: 'vite-rollup',
  files: new Map(),
  activeFile: '',
  entryFile: '',
  configFile: null,
  fileFilter: '',
  collapsedFolders: new Set(['node_modules', 'node_modules/react', 'node_modules/react-dom']),
  options: {
    mode: 'production',
    minify: true,
    treeShake: true,
    scopeHoist: true,
    splitChunks: false,
    aot: true,
    devtool: 'source-map',
    autoBundle: true
  },
  activeTab: 'js',
  selectedJsIdx: 0,
  selectedCssIdx: 0,
  selectedMapIdx: 0,
  smViewMode: 'vlq',
  analyzerViewMode: 'treemap',
  lastResult: null,
  lastZeroTrustReport: null,
  lastBundleError: null,
  bundleSeq: 0,
  isBundling: false,
  autoBundleTimer: null,
  forceBinaryStream: false
};

// DOM References
const dom = {
  presetBar: document.getElementById('preset-bar'),
  dropinBar: document.getElementById('dropin-bar'),
  dropinPills: document.getElementById('dropin-pills'),
  dropinDetected: document.getElementById('dropin-detected'),
  presetDescription: document.getElementById('preset-description'),
  heroBanner: document.getElementById('hero-banner'),
  toggleBannerBtn: document.getElementById('toggle-banner-btn'),
  wasmBadge: document.getElementById('wasm-security-badge'),
  wasmBadgeLabel: document.getElementById('wasm-badge-label'),
  bundleNowBtn: document.getElementById('bundle-now-btn'),

  // Telemetry
  metricTime: document.getElementById('metric-time'),
  metricSize: document.getElementById('metric-size'),
  metricGzip: document.getElementById('metric-gzip'),
  metricShaken: document.getElementById('metric-shaken'),
  metricHash: document.getElementById('metric-hash'),
  metricHashBtn: document.getElementById('metric-hash-btn'),
  metricWasmSize: document.getElementById('metric-wasm-size'),
  metricStreamChip: document.getElementById('metric-stream-chip'),
  metricStreamMode: document.getElementById('metric-stream-mode'),

  // Options
  modeProdBtn: document.getElementById('mode-prod'),
  modeDevBtn: document.getElementById('mode-dev'),
  optMinify: document.getElementById('opt-minify'),
  optTreeshake: document.getElementById('opt-treeshake'),
  optHoist: document.getElementById('opt-hoist'),
  optSplit: document.getElementById('opt-split'),
  optAot: document.getElementById('opt-aot'),
  optSourcemap: document.getElementById('opt-sourcemap'),
  optAutobundle: document.getElementById('opt-autobundle'),

  // File tree & Editor
  fileCountPill: document.getElementById('file-count-pill'),
  fileFilterInput: document.getElementById('file-filter-input'),
  fileTree: document.getElementById('file-tree'),
  btnAddFile: document.getElementById('btn-add-file'),
  btnResetPreset: document.getElementById('btn-reset-preset'),
  btnRenameFile: document.getElementById('btn-rename-file'),
  btnDeleteFile: document.getElementById('btn-delete-file'),
  activeFileDot: document.getElementById('active-file-dot'),
  activeFilePath: document.getElementById('active-file-path'),
  activeEntryBadge: document.getElementById('active-entry-badge'),
  editorStats: document.getElementById('editor-stats'),
  editorGutter: document.getElementById('editor-gutter'),
  editorHighlight: document.getElementById('editor-highlight'),
  editorHighlightCode: document.getElementById('editor-highlight-code'),
  codeEditor: document.getElementById('code-editor'),

  // Workspace splitter
  workspace: document.getElementById('workspace'),
  splitter: document.getElementById('workspace-splitter'),

  // Output tabs
  outTabBtns: Array.from(document.querySelectorAll('.out-tab')),
  tabPanels: {
    js: document.getElementById('panel-js'),
    css: document.getElementById('panel-css'),
    sourcemap: document.getElementById('panel-sourcemap'),
    analyzer: document.getElementById('panel-analyzer'),
    zerotrust: document.getElementById('panel-zerotrust'),
    preview: document.getElementById('panel-preview')
  },
  tabBadgeJs: document.getElementById('tab-badge-js'),
  tabBadgeCss: document.getElementById('tab-badge-css'),
  tabBadgeZerotrust: document.getElementById('tab-badge-zerotrust'),
  bundleStatusPill: document.getElementById('bundle-status-pill'),
  diagnosticsBanner: document.getElementById('diagnostics-banner'),

  // JS / CSS output
  jsChunkPills: document.getElementById('js-chunk-pills'),
  jsChunkMeta: document.getElementById('js-chunk-meta'),
  jsOutputViewer: document.getElementById('js-output-viewer'),
  btnCopyJs: document.getElementById('btn-copy-js'),
  btnDownloadJs: document.getElementById('btn-download-js'),

  cssChunkPills: document.getElementById('css-chunk-pills'),
  cssChunkMeta: document.getElementById('css-chunk-meta'),
  cssOutputViewer: document.getElementById('css-output-viewer'),
  btnCopyCss: document.getElementById('btn-copy-css'),

  // Source Map
  smChunkPills: document.getElementById('sm-chunk-pills'),
  smViewVlq: document.getElementById('sm-view-vlq'),
  smViewJson: document.getElementById('sm-view-json'),
  btnCopySm: document.getElementById('btn-copy-sm'),
  sourcemapStage: document.getElementById('sourcemap-stage'),

  // Analyzer
  analyzerViewTreemap: document.getElementById('analyzer-view-treemap'),
  analyzerViewGraph: document.getElementById('analyzer-view-graph'),
  shakenSummaryBar: document.getElementById('shaken-summary-bar'),
  analyzerStage: document.getElementById('analyzer-stage'),
  analyzerTooltip: document.getElementById('analyzer-tooltip'),

  // Zero-Trust Audit & SRI Provenance
  ztSummaryMeta: document.getElementById('zt-summary-meta'),
  zerotrustStage: document.getElementById('zerotrust-stage'),
  btnCopyProvenance: document.getElementById('btn-copy-provenance'),
  btnExportProvenance: document.getElementById('btn-export-provenance'),

  // Preview & Console
  sandboxIframe: document.getElementById('sandbox-iframe'),
  previewExecTime: document.getElementById('preview-exec-time'),
  btnRerunPreview: document.getElementById('btn-rerun-preview'),
  btnClearConsole: document.getElementById('btn-clear-console'),
  consoleCountPill: document.getElementById('console-count-pill'),
  consoleLogList: document.getElementById('console-log-list'),

  // Modals
  wasmModal: document.getElementById('wasm-modal'),
  wasmModalBody: document.getElementById('wasm-modal-body'),
  wasmModalClose: document.getElementById('wasm-modal-close'),

  fileDialogModal: document.getElementById('file-dialog-modal'),
  fileDialogTitle: document.getElementById('file-dialog-title'),
  fileDialogForm: document.getElementById('file-dialog-form'),
  fileDialogInput: document.getElementById('file-dialog-input'),
  fileDialogError: document.getElementById('file-dialog-error'),
  fileDialogClose: document.getElementById('file-dialog-close'),
  fileDialogCancel: document.getElementById('file-dialog-cancel')
};

// Sandboxed Preview Runner
const sandbox = new SandboxRunner(
  dom.sandboxIframe,
  (entry, allLogs) => {
    appendConsoleEntry(entry);
    dom.consoleCountPill.textContent = String(allLogs.length);
  },
  (donePayload) => {
    dom.previewExecTime.textContent = donePayload.error
      ? `Runtime error (${donePayload.elapsedMs} ms)`
      : `Executed in ${donePayload.elapsedMs} ms`;
  }
);

function appendConsoleEntry(entry) {
  const row = document.createElement('div');
  row.className = `console-line level-${entry.level || 'log'}`;
  row.innerHTML =
    `<span class="console-ts">${String(entry.ms ?? 0).padStart(6, ' ')}ms</span>` +
    `<span class="console-lvl">${escapeHtml(entry.level || 'log')}</span>` +
    `<span class="console-msg">${escapeHtml(entry.text || '')}</span>`;
  dom.consoleLogList.appendChild(row);
  dom.consoleLogList.scrollTop = dom.consoleLogList.scrollHeight;
}

function clearConsoleUI() {
  sandbox.clear();
  dom.consoleLogList.innerHTML = '';
  dom.consoleCountPill.textContent = '0';
}

/* ==========================================================================
   Preset Management
   ========================================================================== */

function renderPresetBar() {
  dom.presetBar.innerHTML = PRESETS.map(
    (p) =>
      `<button type="button" class="preset-pill ${p.id === state.preset.id ? 'active' : ''}" role="tab" aria-selected="${p.id === state.preset.id}" data-preset-id="${p.id}">` +
      `<span class="preset-num">${p.num}</span>` +
      `<span>${escapeHtml(p.label)}</span>` +
      `</button>`
  ).join('');

  dom.presetBar.querySelectorAll('.preset-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-preset-id');
      loadPreset(id);
    });
  });
}

function renderDropInBar() {
  const kind = state.preset.switcherKind || null;
  dom.dropinBar.hidden = !kind;
  if (!kind) return;

  const isPlugins = kind === 'plugins';
  const items = isPlugins ? JS_PLUGIN_MODES : DROPIN_ECOSYSTEMS;
  const activeId = isPlugins ? state.jsPluginMode : state.dropInEcosystem;
  const kickerEl = dom.dropinBar.querySelector('.dropin-kicker');
  const descEl = dom.dropinBar.querySelector('.dropin-label .muted');
  if (kickerEl) kickerEl.textContent = isPlugins ? 'PURE-BLOOD JS VM' : 'DROP-IN COMPAT';
  if (descEl) descEl.textContent = isPlugins ? 'Execute live JS plugins in 0-import Wasm:' : 'Switch native config live (zero rewrite):';

  dom.dropinPills.innerHTML = items
    .map(
      (item) =>
        `<button type="button" class="dropin-pill ${item.id === activeId ? 'active' : ''}" role="tab" aria-selected="${item.id === activeId}" data-eco-id="${item.id}" title="${escapeHtml(item.summary)}">` +
        `<span>${escapeHtml(item.label)}</span>` +
        `<span class="dropin-file-tag">${escapeHtml(item.configFile)}</span>` +
        `</button>`
    )
    .join('');

  const activeItem = items.find((e) => e.id === activeId) || items[0];
  dom.dropinDetected.textContent = isPlugins
    ? `Active VM Hooks: ${activeItem.formatLabel}`
    : `Auto-discovered: ${activeItem.configFile} (${activeItem.formatLabel})`;

  dom.dropinPills.querySelectorAll('.dropin-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-eco-id');
      if (isPlugins) selectJsPluginMode(id);
      else selectDropInEcosystem(id);
    });
  });
}

async function selectJsPluginMode(pluginApiId) {
  const mode = JS_PLUGIN_MODES.find((e) => e.id === pluginApiId) || JS_PLUGIN_MODES[0];
  state.jsPluginMode = mode.id;
  if (state.preset.id !== 'js-plugins') {
    await loadPreset('js-plugins', mode.id);
    return;
  }
  state.files = state.preset.createFiles(mode.id);
  state.entryFile = state.preset.entry;
  state.configFile = null;
  state.activeFile = state.files.has(mode.configFile) ? mode.configFile : state.preset.entry;
  state.selectedJsIdx = 0;
  state.selectedCssIdx = 0;
  state.selectedMapIdx = 0;

  renderDropInBar();
  renderFileTree();
  loadActiveFileIntoEditor();

  if (bridge.ready) {
    await runBundle();
  }
}

async function selectDropInEcosystem(ecosystemId) {
  const eco = DROPIN_ECOSYSTEMS.find((e) => e.id === ecosystemId) || DROPIN_ECOSYSTEMS[0];
  state.dropInEcosystem = eco.id;
  if (state.preset.id !== 'dropin-universal') {
    await loadPreset('dropin-universal', eco.id);
    return;
  }
  state.files = state.preset.createFiles(eco.id);
  state.entryFile = state.preset.entry;
  state.configFile = null; // Leave null so veinpack.wasm auto-discovers the native config!
  state.activeFile = state.files.has(eco.configFile) ? eco.configFile : state.preset.entry;
  state.selectedJsIdx = 0;
  state.selectedCssIdx = 0;
  state.selectedMapIdx = 0;

  renderDropInBar();
  renderFileTree();
  loadActiveFileIntoEditor();

  if (bridge.ready) {
    await runBundle();
  }
}

async function loadPreset(presetId, subModeId = null) {
  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  state.preset = preset;
  if (preset.switcherKind === 'dropin' && subModeId) {
    state.dropInEcosystem = subModeId;
  } else if (preset.switcherKind === 'plugins' && subModeId) {
    state.jsPluginMode = subModeId;
  }

  let preferredFile = preset.defaultFile;
  if (preset.switcherKind === 'dropin') {
    const activeEco = DROPIN_ECOSYSTEMS.find((e) => e.id === state.dropInEcosystem) || DROPIN_ECOSYSTEMS[0];
    state.files = preset.createFiles(activeEco.id);
    preferredFile = activeEco.configFile;
  } else if (preset.switcherKind === 'plugins') {
    const activeMode = JS_PLUGIN_MODES.find((e) => e.id === state.jsPluginMode) || JS_PLUGIN_MODES[0];
    state.files = preset.createFiles(activeMode.id);
    preferredFile = activeMode.configFile;
  } else {
    state.files = preset.createFiles();
  }

  state.entryFile = preset.entry;
  state.configFile = preset.useNativeConfig ? null : (preset.configFile || null);
  state.activeFile = state.files.has(preferredFile) ? preferredFile : preset.entry;
  state.fileFilter = '';
  dom.fileFilterInput.value = '';
  state.selectedJsIdx = 0;
  state.selectedCssIdx = 0;
  state.selectedMapIdx = 0;

  // Apply preset default options
  state.options = {
    ...state.options,
    ...preset.options
  };
  syncOptionsUI();

  dom.presetDescription.textContent = preset.description;
  renderPresetBar();
  renderDropInBar();
  renderFileTree();
  loadActiveFileIntoEditor();

  if (bridge.ready) {
    await runBundle();
  }
}

/* ==========================================================================
   File Tree & Code Editor
   ========================================================================== */

function extBadgeInfo(path) {
  const name = path.split('/').pop() || '';
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : 'txt';
  const cls = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'css', 'json', 'toml', 'html'].includes(ext) ? `ext-${ext}` : 'ext-other';
  return { ext: ext.slice(0, 4), cls };
}

function renderFileTree() {
  const allPaths = Array.from(state.files.keys()).sort((a, b) => {
    const aNode = a.startsWith('node_modules/') ? 1 : 0;
    const bNode = b.startsWith('node_modules/') ? 1 : 0;
    if (aNode !== bNode) return aNode - bNode;
    return a.localeCompare(b);
  });

  dom.fileCountPill.textContent = String(allPaths.length);

  const query = state.fileFilter.trim().toLowerCase();
  const filtered = query ? allPaths.filter((p) => p.toLowerCase().includes(query)) : allPaths;

  // Cap rendered DOM nodes for 500-module benchmark while keeping search instant
  const MAX_VISIBLE = 120;
  const visible = filtered.slice(0, MAX_VISIBLE);

  // Group by folder path
  const groups = new Map();
  for (const path of visible) {
    const slash = path.lastIndexOf('/');
    const folder = slash >= 0 ? path.slice(0, slash) : '.';
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(path);
  }

  const html = [];
  for (const [folder, paths] of groups.entries()) {
    const isCollapsed = !query && state.collapsedFolders.has(folder);
    if (folder !== '.') {
      html.push(
        `<div class="tree-folder-row" data-folder="${escapeHtml(folder)}">` +
          `<span>${isCollapsed ? '▸' : '▾'}</span>` +
          `<span class="mono">${escapeHtml(folder)}/</span>` +
          `<span class="muted" style="margin-left:auto;font-size:10px">${paths.length}</span>` +
        `</div>`
      );
    }
    if (isCollapsed) continue;

    for (const p of paths) {
      const name = p.includes('/') ? p.slice(p.lastIndexOf('/') + 1) : p;
      const { ext, cls } = extBadgeInfo(p);
      const isActive = p === state.activeFile;
      const isEntry = p === state.entryFile;
      const indent = folder === '.' ? 10 : 20;

      html.push(
        `<div class="tree-file-row ${isActive ? 'active' : ''}" role="treeitem" aria-selected="${isActive}" data-path="${escapeHtml(p)}" style="padding-left:${indent}px">` +
          `<div class="tree-file-main">` +
            `<span class="tree-ext-badge ${cls}">${escapeHtml(ext)}</span>` +
            `<span class="tree-file-name mono">${escapeHtml(name)}</span>` +
          `</div>` +
          (isEntry ? `<span class="tree-entry-dot" title="Entry Point"></span>` : '') +
        `</div>`
      );
    }
  }

  if (filtered.length > MAX_VISIBLE) {
    html.push(
      `<div class="tree-truncation-note">Showing ${MAX_VISIBLE} of ${filtered.length} files. Use the filter box above to jump to any module.</div>`
    );
  }

  dom.fileTree.innerHTML = html.join('');

  dom.fileTree.querySelectorAll('.tree-folder-row').forEach((row) => {
    row.addEventListener('click', () => {
      const folder = row.getAttribute('data-folder');
      if (state.collapsedFolders.has(folder)) state.collapsedFolders.delete(folder);
      else state.collapsedFolders.add(folder);
      renderFileTree();
    });
  });

  dom.fileTree.querySelectorAll('.tree-file-row').forEach((row) => {
    row.addEventListener('click', () => {
      selectFile(row.getAttribute('data-path'));
    });
  });
}

function selectFile(path) {
  if (!state.files.has(path)) return;
  state.activeFile = path;
  // Uncollapse parent folder if needed
  const slash = path.lastIndexOf('/');
  if (slash >= 0) {
    state.collapsedFolders.delete(path.slice(0, slash));
  }
  renderFileTree();
  loadActiveFileIntoEditor();
}

function loadActiveFileIntoEditor() {
  const path = state.activeFile;
  const content = state.files.get(path) ?? '';
  dom.activeFilePath.textContent = path || '(no file)';
  dom.activeEntryBadge.hidden = path !== state.entryFile;
  dom.codeEditor.value = content;
  updateEditorVisuals(content, path);
}

function updateEditorVisuals(content, path) {
  const lines = content.split('\n');
  const lineCount = lines.length;
  const byteLen = new TextEncoder().encode(content).byteLength;
  dom.editorStats.textContent = `${lineCount} lines • ${formatBytes(byteLen)}`;

  // Line numbers
  const nums = [];
  for (let i = 1; i <= lineCount; i++) nums.push(i);
  dom.editorGutter.textContent = nums.join('\n');

  // Syntax highlight overlay (append trailing newline so scroll heights match textarea)
  const lang = detectLang(path);
  dom.editorHighlightCode.innerHTML = highlightCode(content, lang) + '\n';
}

function syncEditorScroll() {
  const st = dom.codeEditor.scrollTop;
  const sl = dom.codeEditor.scrollLeft;
  dom.editorHighlight.scrollTop = st;
  dom.editorHighlight.scrollLeft = sl;
  dom.editorGutter.scrollTop = st;
}

/* ==========================================================================
   File Dialog (Add / Rename)
   ========================================================================== */

let fileDialogMode = 'add';

function openFileDialog(mode) {
  fileDialogMode = mode;
  dom.fileDialogError.hidden = true;
  if (mode === 'add') {
    dom.fileDialogTitle.textContent = 'New Virtual File';
    dom.fileDialogInput.value = 'src/newModule.ts';
  } else {
    dom.fileDialogTitle.textContent = 'Rename File';
    dom.fileDialogInput.value = state.activeFile;
  }
  dom.fileDialogModal.hidden = false;
  setTimeout(() => {
    dom.fileDialogInput.focus();
    dom.fileDialogInput.select();
  }, 20);
}

function closeFileDialog() {
  dom.fileDialogModal.hidden = true;
}

dom.fileDialogForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const raw = dom.fileDialogInput.value.trim().replace(/^\/+/, '');
  if (!raw || raw.includes('..') || raw.endsWith('/') || /["'<>\x00-\x1f\x7f\\]/.test(raw)) {
    dom.fileDialogError.textContent = 'Enter a valid relative POSIX file path without quotes, angle brackets, or control characters.';
    dom.fileDialogError.hidden = false;
    return;
  }

  if (fileDialogMode === 'add') {
    if (state.files.has(raw)) {
      dom.fileDialogError.textContent = `File "${raw}" already exists.`;
      dom.fileDialogError.hidden = false;
      return;
    }
    const starter = raw.endsWith('.css')
      ? `.custom-rule {\n  color: #f87171;\n}\n`
      : raw.endsWith('.json')
      ? `{\n  "ok": true\n}\n`
      : `export const greeting = 'Hello from ${raw}';\n`;
    state.files.set(raw, starter);
    state.activeFile = raw;
  } else {
    const oldPath = state.activeFile;
    if (raw !== oldPath && state.files.has(raw)) {
      dom.fileDialogError.textContent = `File "${raw}" already exists.`;
      dom.fileDialogError.hidden = false;
      return;
    }
    const prevContent = state.files.get(oldPath) ?? '';
    state.files.delete(oldPath);
    state.files.set(raw, prevContent);
    if (state.entryFile === oldPath) state.entryFile = raw;
    state.activeFile = raw;
  }

  closeFileDialog();
  renderFileTree();
  loadActiveFileIntoEditor();
  scheduleAutoBundle();
});

dom.btnAddFile.addEventListener('click', () => openFileDialog('add'));
dom.btnRenameFile.addEventListener('click', () => {
  if (state.activeFile) openFileDialog('rename');
});
dom.btnDeleteFile.addEventListener('click', () => {
  if (!state.activeFile || state.files.size <= 1) return;
  if (state.activeFile === state.entryFile) {
    // Do not delete entry point without fallback
    const alt = Array.from(state.files.keys()).find((k) => k !== state.activeFile);
    if (!alt) return;
    state.entryFile = alt;
  }
  state.files.delete(state.activeFile);
  state.activeFile = Array.from(state.files.keys())[0];
  renderFileTree();
  loadActiveFileIntoEditor();
  scheduleAutoBundle();
});
dom.btnResetPreset.addEventListener('click', () => loadPreset(state.preset.id));
dom.fileDialogClose.addEventListener('click', closeFileDialog);
dom.fileDialogCancel.addEventListener('click', closeFileDialog);

/* ==========================================================================
   Options & Auto-Bundle
   ========================================================================== */

function syncOptionsUI() {
  const o = state.options;
  dom.modeProdBtn.classList.toggle('active', o.mode === 'production');
  dom.modeDevBtn.classList.toggle('active', o.mode === 'development');
  dom.optMinify.checked = o.minify;
  dom.optTreeshake.checked = o.treeShake;
  dom.optHoist.checked = o.scopeHoist;
  dom.optSplit.checked = o.splitChunks;
  if (dom.optAot) dom.optAot.checked = Boolean(o.aot);
  dom.optSourcemap.value = o.devtool;
  dom.optAutobundle.checked = o.autoBundle;
}

function scheduleAutoBundle() {
  if (!state.options.autoBundle || !bridge.ready) return;
  if (state.autoBundleTimer) clearTimeout(state.autoBundleTimer);
  const delay = state.files.size > 100 ? 220 : 110;
  state.autoBundleTimer = setTimeout(() => {
    runBundle();
  }, delay);
}

dom.modeProdBtn.addEventListener('click', () => {
  state.options.mode = 'production';
  syncOptionsUI();
  scheduleAutoBundle();
});
dom.modeDevBtn.addEventListener('click', () => {
  state.options.mode = 'development';
  syncOptionsUI();
  scheduleAutoBundle();
});
dom.optMinify.addEventListener('change', () => {
  state.options.minify = dom.optMinify.checked;
  scheduleAutoBundle();
});
dom.optTreeshake.addEventListener('change', () => {
  state.options.treeShake = dom.optTreeshake.checked;
  scheduleAutoBundle();
});
dom.optHoist.addEventListener('change', () => {
  state.options.scopeHoist = dom.optHoist.checked;
  scheduleAutoBundle();
});
dom.optSplit.addEventListener('change', () => {
  state.options.splitChunks = dom.optSplit.checked;
  scheduleAutoBundle();
});
if (dom.optAot) {
  dom.optAot.addEventListener('change', () => {
    state.options.aot = dom.optAot.checked;
    scheduleAutoBundle();
  });
}
dom.optSourcemap.addEventListener('change', () => {
  state.options.devtool = dom.optSourcemap.value;
  scheduleAutoBundle();
});
dom.optAutobundle.addEventListener('change', () => {
  state.options.autoBundle = dom.optAutobundle.checked;
});

/* ==========================================================================
   Zero-JSON Binary Streaming Wasm ABI (VPS1 -> VPO1, 64 KiB Chunk Pull)
   ========================================================================== */

const streamTextEncoder = new TextEncoder();
const streamTextDecoder = new TextDecoder();
const STREAM_PULL_CHUNK_BYTES = 65536;
const STREAM_FAST_PATH_MIN_FILES = 32;

function hasWasmBinaryStreamApi() {
  const exp = bridge.exports;
  return Boolean(
    bridge.verifiedZeroImports &&
    exp &&
    typeof exp.vp_stream_begin === 'function' &&
    typeof exp.vp_stream_push_file === 'function' &&
    typeof exp.vp_stream_build === 'function' &&
    typeof exp.vp_stream_take_chunk === 'function'
  );
}

function buildWasmConfigObject(options = {}) {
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

  if (options.useNativeConfig) {
    return {
      ...(configFile ? { configFile } : {}),
      ...(options.devtool !== undefined ? { devtool: options.devtool } : {}),
      ...(options.aot === false ? { aot: false } : {})
    };
  }

  return {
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
}

function u8ToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function decodeVpo1Output(vpoBytes) {
  if (
    vpoBytes.byteLength < 38 ||
    vpoBytes[0] !== 0x56 || // 'V'
    vpoBytes[1] !== 0x50 || // 'P'
    vpoBytes[2] !== 0x4f || // 'O'
    vpoBytes[3] !== 0x31    // '1'
  ) {
    throw new Error('Invalid VPO1 binary stream header from veinpack.wasm');
  }

  const dv = new DataView(vpoBytes.buffer, vpoBytes.byteOffset, vpoBytes.byteLength);
  let cur = 4;

  const readU8 = () => dv.getUint8(cur++);
  const readU32 = () => {
    const v = dv.getUint32(cur, true);
    cur += 4;
    return v;
  };
  const readU64 = () => {
    const lo = dv.getUint32(cur, true);
    const hi = dv.getUint32(cur + 4, true);
    cur += 8;
    return hi * 4294967296 + lo;
  };
  const readBytes = () => {
    const len = readU32();
    const slice = vpoBytes.subarray(cur, cur + len);
    cur += len;
    return slice;
  };
  const readStr = () => streamTextDecoder.decode(readBytes());

  const ok = readU8() !== 0;
  const bundleSha256 = readStr();
  const moduleCount = readU32();
  const chunkCount = readU32();
  const totalRawBytes = readU64();
  const totalEmittedBytes = readU64();
  const totalShakenBytes = readU64();
  const metafileStr = readStr();

  let metafile = null;
  try {
    metafile = metafileStr ? JSON.parse(metafileStr) : null;
  } catch {
    metafile = null;
  }

  const diagCount = readU32();
  const diagnostics = [];
  const levels = ['error', 'warning', 'info'];
  for (let i = 0; i < diagCount; i++) {
    const lvl = levels[readU8()] || 'error';
    const line = readU32();
    const column = readU32();
    const code = readStr();
    const message = readStr();
    const file = readStr();
    diagnostics.push({ level: lvl, code, message, file, line, column });
  }

  const filesCount = readU32();
  const outputs = [];
  const kindNames = ['js', 'js', 'js', 'css', 'sourcemap', 'asset', 'metafile'];
  for (let i = 0; i < filesCount; i++) {
    const kindCode = readU8();
    const flags = readU8();
    const isBinary = (flags & 1) !== 0;
    const isEntry = (flags & 2) !== 0;
    const path = readStr();
    const sha256 = readStr();
    const contentBytes = readBytes();
    const kind = kindNames[kindCode] || 'asset';
    const content = isBinary ? u8ToBase64(contentBytes) : streamTextDecoder.decode(contentBytes);
    outputs.push({
      path,
      kind,
      isEntry,
      encoding: isBinary ? 'base64' : 'utf8',
      bytes: contentBytes.byteLength,
      sha256,
      content
    });
  }

  return {
    ok,
    bundleSha256,
    outputs,
    metafile,
    diagnostics,
    rawStats: {
      moduleCount,
      chunkCount,
      inputBytes: totalRawBytes,
      totalWithMapsBytes: totalEmittedBytes,
      treeShakenBytes: totalShakenBytes
    }
  };
}

/**
 * Bundles files through veinpack.wasm's Zero-JSON Binary Streaming ABI:
 *   vp_stream_begin -> vp_stream_push_file -> vp_stream_build -> vp_stream_take_chunk (64 KiB pulls).
 * Bit-exact SHA-256 parity with veinpack_bundle_json without JSON stringification overhead.
 */
async function bundleViaWasmStream(filesMap, options = {}) {
  if (!hasWasmBinaryStreamApi()) {
    throw new Error('veinpack.wasm does not export Zero-JSON Binary Streaming ABI (vp_stream_*).');
  }

  const exp = bridge.exports;
  const cfgBytes = streamTextEncoder.encode(JSON.stringify(buildWasmConfigObject(options)));

  const encodedEntries = [];
  let totalInputBytes = 0;
  let totalStreamBytes = 8 + cfgBytes.byteLength;
  let maxScratchBytes = cfgBytes.byteLength;

  for (const [rawPath, rawContent] of filesMap.entries()) {
    const normPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const pathBytes = streamTextEncoder.encode(normPath);
    const isBinary = rawContent instanceof Uint8Array;
    const dataBytes = isBinary ? rawContent : streamTextEncoder.encode(String(rawContent ?? ''));
    totalInputBytes += dataBytes.byteLength;
    totalStreamBytes += 9 + pathBytes.byteLength + dataBytes.byteLength;
    if (pathBytes.byteLength + dataBytes.byteLength > maxScratchBytes) {
      maxScratchBytes = pathBytes.byteLength + dataBytes.byteLength;
    }
    encodedEntries.push({ pathBytes, dataBytes, isBinary: isBinary ? 1 : 0 });
  }

  const t0 = performance.now();
  const scratchCap = Math.max(256, maxScratchBytes);
  const streamPtr = exp.blood_alloc(totalStreamBytes, 16) >>> 0;
  if (!streamPtr) throw new Error(`Wasm OOM allocating ${totalStreamBytes} bytes for VPS1 stream`);

  const scratchPtr = exp.blood_alloc(scratchCap, 16) >>> 0;
  if (!scratchPtr) {
    exp.blood_free(streamPtr, totalStreamBytes);
    throw new Error(`Wasm OOM allocating ${scratchCap} bytes for VPS1 scratch`);
  }

  let outCap = Math.max(512 * 1024, totalStreamBytes * 2 + 256 * 1024);
  let outPtr = exp.blood_alloc(outCap, 16) >>> 0;
  if (!outPtr) {
    exp.blood_free(scratchPtr, scratchCap);
    exp.blood_free(streamPtr, totalStreamBytes);
    throw new Error(`Wasm OOM allocating ${outCap} bytes for VPO1 output`);
  }

  const pullBufPtr = exp.blood_alloc(STREAM_PULL_CHUNK_BYTES, 16) >>> 0;
  if (!pullBufPtr) {
    exp.blood_free(outPtr, outCap);
    exp.blood_free(scratchPtr, scratchCap);
    exp.blood_free(streamPtr, totalStreamBytes);
    throw new Error('Wasm OOM allocating 64 KiB stream pull buffer');
  }

  let vpoBytes = null;
  let streamChunksPulled = 0;

  try {
    // 1. Write VPS1 header + config JSON via vp_stream_begin
    new Uint8Array(exp.memory.buffer, scratchPtr, cfgBytes.byteLength).set(cfgBytes);
    let streamOffset = exp.vp_stream_begin(
      scratchPtr,
      cfgBytes.byteLength,
      streamPtr,
      8 + cfgBytes.byteLength
    ) >>> 0;

    // 2. Push each file directly into VPS1 stream via vp_stream_push_file (zero JSON escaping)
    for (const entry of encodedEntries) {
      const pLen = entry.pathBytes.byteLength;
      const dLen = entry.dataBytes.byteLength;
      const recLen = 9 + pLen + dLen;
      const mem = new Uint8Array(exp.memory.buffer);
      mem.set(entry.pathBytes, scratchPtr);
      mem.set(entry.dataBytes, scratchPtr + pLen);
      const written = exp.vp_stream_push_file(
        scratchPtr,
        pLen,
        scratchPtr + pLen,
        dLen,
        entry.isBinary,
        streamPtr + streamOffset,
        recLen
      ) >>> 0;
      streamOffset += written;
    }

    // 3. Build VPS1 -> VPO1 inside Wasm
    let needed = exp.vp_stream_build(streamPtr, streamOffset, outPtr, outCap) >>> 0;
    if (needed > outCap) {
      exp.blood_free(outPtr, outCap);
      outCap = needed;
      outPtr = exp.blood_alloc(outCap, 16) >>> 0;
      if (!outPtr) throw new Error(`Wasm OOM reallocating ${outCap} bytes for VPO1 output`);
      needed = exp.vp_stream_build(streamPtr, streamOffset, outPtr, outCap) >>> 0;
    }

    // 4. Pull VPO1 output in O(1) 64 KiB chunks via vp_stream_take_chunk
    vpoBytes = new Uint8Array(needed);
    let pulledOff = 0;
    while (pulledOff < needed) {
      const got = exp.vp_stream_take_chunk(
        outPtr,
        needed,
        pulledOff,
        STREAM_PULL_CHUNK_BYTES,
        pullBufPtr,
        STREAM_PULL_CHUNK_BYTES
      ) >>> 0;
      if (got === 0) break;
      vpoBytes.set(new Uint8Array(exp.memory.buffer, pullBufPtr, got), pulledOff);
      pulledOff += got;
      streamChunksPulled++;
    }
  } finally {
    if (pullBufPtr && typeof exp.blood_free === 'function') exp.blood_free(pullBufPtr, STREAM_PULL_CHUNK_BYTES);
    if (outPtr && typeof exp.blood_free === 'function') exp.blood_free(outPtr, outCap);
    if (scratchPtr && typeof exp.blood_free === 'function') exp.blood_free(scratchPtr, scratchCap);
    if (streamPtr && typeof exp.blood_free === 'function') exp.blood_free(streamPtr, totalStreamBytes);
  }

  const elapsedMs = performance.now() - t0;
  const decoded = decodeVpo1Output(vpoBytes);
  const outputs = decoded.outputs;
  const jsOutputs = outputs.filter((o) => o.kind === 'js' || o.path.endsWith('.js') || o.path.endsWith('.mjs') || o.path.endsWith('.cjs'));
  const cssOutputs = outputs.filter((o) => o.kind === 'css' || o.path.endsWith('.css'));
  const mapOutputs = outputs.filter((o) => o.kind === 'sourcemap' || o.path.endsWith('.map'));
  const assetOutputs = outputs.filter((o) => !jsOutputs.includes(o) && !cssOutputs.includes(o) && !mapOutputs.includes(o));

  let totalOutputBytes = 0;
  let combinedCodeForGzip = '';
  for (const file of outputs) {
    if (!file.path.endsWith('.map')) {
      totalOutputBytes += file.bytes;
      if (file.encoding !== 'base64') {
        combinedCodeForGzip += file.content || '';
      }
    }
  }

  const gzipBytes = await gzipByteLength(combinedCodeForGzip);
  const bundleSha256 = decoded.bundleSha256 || (await sha256Hex(combinedCodeForGzip));

  return {
    ok: decoded.ok,
    elapsedMs,
    bundleSha256,
    outputs,
    jsOutputs,
    cssOutputs,
    mapOutputs,
    assetOutputs,
    metafile: decoded.metafile,
    diagnostics: decoded.diagnostics,
    transport: 'binary-stream',
    streamChunksPulled,
    streamInputBytes: totalStreamBytes,
    streamOutputBytes: vpoBytes.byteLength,
    stats: {
      moduleCount: decoded.rawStats.moduleCount ?? filesMap.size,
      chunkCount: decoded.rawStats.chunkCount ?? (jsOutputs.length + cssOutputs.length),
      inputBytes: decoded.rawStats.inputBytes || totalInputBytes,
      outputBytes: totalOutputBytes,
      totalWithMapsBytes: decoded.rawStats.totalWithMapsBytes || totalOutputBytes,
      treeShakenBytes: decoded.rawStats.treeShakenBytes ?? 0,
      gzipBytes
    }
  };
}

function currentBundleOptions() {
  return {
    useNativeConfig: Boolean(state.preset.useNativeConfig),
    entry: state.entryFile,
    configFile: state.configFile,
    mode: state.options.mode,
    minify: state.options.minify,
    treeShake: state.options.treeShake,
    scopeHoist: state.options.scopeHoist,
    splitChunks: state.options.splitChunks,
    aot: Boolean(state.options.aot),
    devtool: state.options.devtool
  };
}

/* ==========================================================================
   Wasm Bundling & Rendering Pipeline
   ========================================================================== */

async function runBundle() {
  if (!bridge.ready) {
    setBundleStatus('Wasm not ready', 'err');
    return null;
  }

  const seq = ++state.bundleSeq;
  state.isBundling = true;
  state.lastBundleError = null;
  dom.bundleNowBtn.disabled = true;
  setBundleStatus('Bundling…', '');

  try {
    const bundleOpts = currentBundleOptions();
    const useBinaryStream =
      hasWasmBinaryStreamApi() &&
      (state.forceBinaryStream ||
        state.files.size >= STREAM_FAST_PATH_MIN_FILES ||
        state.preset.id === 'bench-500');

    const result = useBinaryStream
      ? await bundleViaWasmStream(state.files, bundleOpts)
      : { ...(await bridge.bundle(state.files, bundleOpts)), transport: 'json' };

    if (seq !== state.bundleSeq) return result;

    state.lastResult = result;
    state.selectedJsIdx = Math.min(state.selectedJsIdx, Math.max(0, result.jsOutputs.length - 1));
    state.selectedCssIdx = Math.min(state.selectedCssIdx, Math.max(0, result.cssOutputs.length - 1));
    state.selectedMapIdx = 0;

    renderTelemetry(result);
    renderDiagnostics(result.diagnostics);
    renderJsTab(result);
    renderCssTab(result);
    renderSourceMapTab(result);
    renderAnalyzerTab(result);
    await renderZeroTrustTab(result, seq);

    if (seq !== state.bundleSeq) return result;

    if (result.ok) {
      setBundleStatus(`OK • ${result.elapsedMs.toFixed(1)} ms`, 'ok');
      executeInSandbox(result);
    } else {
      setBundleStatus('Build Error', 'err');
    }

    return result;
  } catch (err) {
    state.lastBundleError = err.message || String(err);
    setBundleStatus('Error', 'err');
    renderDiagnostics([{ level: 'error', message: state.lastBundleError }]);
    return null;
  } finally {
    if (seq === state.bundleSeq) {
      state.isBundling = false;
      dom.bundleNowBtn.disabled = false;
    }
  }
}

function setBundleStatus(text, kind) {
  dom.bundleStatusPill.textContent = text;
  dom.bundleStatusPill.className = `bundle-status-pill ${kind || ''}`.trim();
}

function renderTelemetry(result) {
  const s = result.stats;
  const modPerSec = result.elapsedMs > 0 ? Math.round((s.moduleCount / result.elapsedMs) * 1000) : 0;
  dom.metricTime.textContent =
    s.moduleCount >= 50
      ? `${result.elapsedMs.toFixed(1)} ms (${modPerSec.toLocaleString()}/s)`
      : `${result.elapsedMs.toFixed(2)} ms`;

  dom.metricSize.textContent = `${formatBytes(s.inputBytes)} → ${formatBytes(s.outputBytes)}`;

  const gzPct = s.inputBytes > 0 ? Math.max(0, Math.round((1 - s.gzipBytes / s.inputBytes) * 100)) : 0;
  dom.metricGzip.textContent = `${formatBytes(s.gzipBytes)} (-${gzPct}%)`;

  const shaken = s.treeShakenBytes > 0 ? s.treeShakenBytes : Math.max(0, s.inputBytes - s.outputBytes);
  const shakenPct = s.inputBytes > 0 ? Math.round((shaken / s.inputBytes) * 100) : 0;
  dom.metricShaken.textContent = `${formatBytes(shaken)} (${shakenPct}%)`;

  dom.metricHash.textContent = result.bundleSha256 ? result.bundleSha256.slice(0, 12) : '—';
  dom.metricHashBtn.dataset.fullHash = result.bundleSha256 || '';

  if (dom.metricStreamChip && dom.metricStreamMode) {
    const isStream = result.transport === 'binary-stream';
    const available = hasWasmBinaryStreamApi();
    dom.metricStreamChip.classList.toggle('stream-active', isStream);
    dom.metricStreamChip.dataset.transport = result.transport || 'json';
    if (isStream) {
      const pulls = result.streamChunksPulled || 1;
      dom.metricStreamMode.textContent = `O(1) Binary Stream (${pulls}×64K)`;
    } else if (available) {
      dom.metricStreamMode.textContent = 'O(1) Binary Stream · Auto';
    } else {
      dom.metricStreamMode.textContent = 'JSON ABI';
    }
  }
}

function renderDiagnostics(diagnostics) {
  if (!diagnostics || diagnostics.length === 0) {
    dom.diagnosticsBanner.hidden = true;
    dom.diagnosticsBanner.innerHTML = '';
    return;
  }
  dom.diagnosticsBanner.hidden = false;
  dom.diagnosticsBanner.innerHTML = diagnostics
    .map((d) => {
      const loc = d.file ? `${d.file}${d.line ? `:${d.line}` : ''} — ` : '';
      return `<div><strong>[${escapeHtml((d.level || 'info').toUpperCase())}]</strong> ${escapeHtml(loc + (d.message || ''))}</div>`;
    })
    .join('');
}

function renderJsTab(result) {
  const list = [...(result?.jsOutputs || []), ...(result?.assetOutputs || []).filter((a) => a.encoding !== 'base64')];
  dom.tabBadgeJs.textContent = String((result?.jsOutputs || []).length);

  if (list.length === 0) {
    dom.jsChunkPills.innerHTML = '<span class="muted">No JS chunks emitted</span>';
    dom.jsChunkMeta.textContent = '';
    dom.jsOutputViewer.innerHTML = '<code>// No JS chunks emitted</code>';
    return;
  }

  dom.jsChunkPills.innerHTML = list
    .map(
      (f, idx) =>
        `<button type="button" class="chunk-pill ${idx === state.selectedJsIdx ? 'active' : ''}" data-idx="${idx}">` +
        `<span>${escapeHtml(f.path)}</span>` +
        `<span class="chunk-size-tag">${formatBytes(f.bytes)}</span>` +
        `</button>`
    )
    .join('');

  dom.jsChunkPills.querySelectorAll('.chunk-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedJsIdx = Number(btn.getAttribute('data-idx'));
      renderJsTab(state.lastResult);
    });
  });

  const active = list[state.selectedJsIdx] || list[0];
  dom.jsChunkMeta.textContent = `${formatBytes(active.bytes)} • sha256:${(active.sha256 || '').slice(0, 8)}`;
  dom.jsOutputViewer.innerHTML = `<code>${highlightCode(active.content || '', detectLang(active.path))}</code>`;
}

function renderCssTab(result) {
  const list = result?.cssOutputs || [];
  dom.tabBadgeCss.textContent = String(list.length);

  if (list.length === 0) {
    dom.cssChunkPills.innerHTML = '<span class="muted">No CSS emitted</span>';
    dom.cssChunkMeta.textContent = '';
    dom.cssOutputViewer.innerHTML = '<code>/* No CSS emitted for this project */</code>';
    return;
  }

  dom.cssChunkPills.innerHTML = list
    .map(
      (f, idx) =>
        `<button type="button" class="chunk-pill ${idx === state.selectedCssIdx ? 'active' : ''}" data-idx="${idx}">` +
        `<span>${escapeHtml(f.path)}</span>` +
        `<span class="chunk-size-tag">${formatBytes(f.bytes)}</span>` +
        `</button>`
    )
    .join('');

  dom.cssChunkPills.querySelectorAll('.chunk-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCssIdx = Number(btn.getAttribute('data-idx'));
      renderCssTab(state.lastResult);
    });
  });

  const active = list[state.selectedCssIdx] || list[0];
  dom.cssChunkMeta.textContent = `${formatBytes(active.bytes)} • sha256:${(active.sha256 || '').slice(0, 8)}`;
  dom.cssOutputViewer.innerHTML = `<code>${highlightCode(active.content || '', 'css')}</code>`;
}

function collectSourceMaps(result) {
  const maps = [];
  for (const m of result?.mapOutputs || []) {
    maps.push({ path: m.path, content: m.content });
  }
  if (maps.length === 0) {
    for (const js of result?.jsOutputs || []) {
      const inline = extractInlineSourceMap(js.content || '');
      if (inline) {
        maps.push({ path: `${js.path} (inline)`, content: inline });
      }
    }
  }
  return maps;
}

function renderSourceMapTab(result) {
  const maps = collectSourceMaps(result);
  if (maps.length === 0) {
    dom.smChunkPills.innerHTML = '<span class="muted">No source maps</span>';
    renderSourceMapPanel(dom.sourcemapStage, null, state.smViewMode);
    return;
  }

  state.selectedMapIdx = Math.min(state.selectedMapIdx, maps.length - 1);
  dom.smChunkPills.innerHTML = maps
    .map(
      (m, idx) =>
        `<button type="button" class="chunk-pill ${idx === state.selectedMapIdx ? 'active' : ''}" data-idx="${idx}">` +
        `<span>${escapeHtml(m.path)}</span>` +
        `</button>`
    )
    .join('');

  dom.smChunkPills.querySelectorAll('.chunk-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedMapIdx = Number(btn.getAttribute('data-idx'));
      renderSourceMapTab(state.lastResult);
    });
  });

  renderSourceMapPanel(dom.sourcemapStage, maps[state.selectedMapIdx].content, state.smViewMode);
}

function renderAnalyzerTab(result) {
  const model = buildAnalyzerModel(state.files, result);
  renderShakenSummaryBar(dom.shakenSummaryBar, model);

  if (state.analyzerViewMode === 'treemap') {
    renderTreemap(dom.analyzerStage, dom.analyzerTooltip, model, (filePath) => selectFile(filePath));
  } else {
    renderModuleGraph(dom.analyzerStage, dom.analyzerTooltip, model, state.entryFile, (filePath) => selectFile(filePath));
  }
}

async function renderZeroTrustTab(result, seq) {
  const report = await runZeroTrustAudit(state.files, result, bridge.getVerificationReport());
  if (seq !== undefined && seq !== state.bundleSeq) return report;
  state.lastZeroTrustReport = report;

  if (dom.tabBadgeZerotrust) {
    const st = report.overallStatus;
    dom.tabBadgeZerotrust.textContent = st;
    dom.tabBadgeZerotrust.className = `tab-badge tab-badge-zt zt-tab-${st.toLowerCase()}`;
  }
  if (dom.ztSummaryMeta) {
    const passCount = report.checks.filter((c) => c.status === 'PASS').length;
    dom.ztSummaryMeta.textContent =
      `${passCount}/${report.checks.length} checks PASS • ${report.outputs.length} outputs & ${report.inputs.length} inputs hashed`;
  }
  if (dom.zerotrustStage) {
    renderZeroTrustPanel(dom.zerotrustStage, report, (filePath) => selectFile(filePath));
  }
  return report;
}

function executeInSandbox(result) {
  clearConsoleUI();
  dom.previewExecTime.textContent = 'Running in sandbox…';
  sandbox.run(result);
}

/* ==========================================================================
   Output Tab Switching & Actions
   ========================================================================== */

function switchOutputTab(tabName) {
  state.activeTab = tabName;
  dom.outTabBtns.forEach((btn) => {
    const active = btn.getAttribute('data-tab') === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  Object.entries(dom.tabPanels).forEach(([key, panel]) => {
    panel.classList.toggle('active', key === tabName);
  });

  if (tabName === 'analyzer' && state.lastResult) {
    // Re-render once visible so SVG fits container dimensions cleanly
    requestAnimationFrame(() => renderAnalyzerTab(state.lastResult));
  }
}

dom.outTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => switchOutputTab(btn.getAttribute('data-tab')));
});

dom.smViewVlq.addEventListener('click', () => {
  state.smViewMode = 'vlq';
  dom.smViewVlq.classList.add('active');
  dom.smViewJson.classList.remove('active');
  renderSourceMapTab(state.lastResult);
});

dom.smViewJson.addEventListener('click', () => {
  state.smViewMode = 'json';
  dom.smViewJson.classList.add('active');
  dom.smViewVlq.classList.remove('active');
  renderSourceMapTab(state.lastResult);
});

dom.analyzerViewTreemap.addEventListener('click', () => {
  state.analyzerViewMode = 'treemap';
  dom.analyzerViewTreemap.classList.add('active');
  dom.analyzerViewGraph.classList.remove('active');
  if (state.lastResult) renderAnalyzerTab(state.lastResult);
});

dom.analyzerViewGraph.addEventListener('click', () => {
  state.analyzerViewMode = 'graph';
  dom.analyzerViewGraph.classList.add('active');
  dom.analyzerViewTreemap.classList.remove('active');
  if (state.lastResult) renderAnalyzerTab(state.lastResult);
});

async function copyText(text, btnEl) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const prev = btnEl.textContent;
    btnEl.textContent = 'Copied!';
    setTimeout(() => {
      btnEl.textContent = prev;
    }, 1000);
  } catch {
    // Clipboard may be unavailable in headless contexts
  }
}

dom.btnCopyJs.addEventListener('click', () => {
  const active = state.lastResult?.jsOutputs?.[state.selectedJsIdx];
  if (active) copyText(active.content, dom.btnCopyJs);
});

dom.btnDownloadJs.addEventListener('click', () => {
  const active = state.lastResult?.jsOutputs?.[state.selectedJsIdx];
  if (!active) return;
  const blob = new Blob([active.content || ''], { type: 'text/javascript' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = active.path.split('/').pop() || 'bundle.js';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

dom.btnCopyCss.addEventListener('click', () => {
  const active = state.lastResult?.cssOutputs?.[state.selectedCssIdx];
  if (active) copyText(active.content, dom.btnCopyCss);
});

dom.btnCopySm.addEventListener('click', () => {
  const maps = collectSourceMaps(state.lastResult);
  const active = maps[state.selectedMapIdx];
  if (active) copyText(active.content, dom.btnCopySm);
});

dom.metricHashBtn.addEventListener('click', () => {
  const hash = dom.metricHashBtn.dataset.fullHash;
  if (hash) copyText(hash, dom.metricHash);
});

if (dom.metricStreamChip) {
  dom.metricStreamChip.addEventListener('click', () => {
    state.forceBinaryStream = !state.forceBinaryStream;
    runBundle();
  });
}

dom.btnRerunPreview.addEventListener('click', () => {
  if (state.lastResult) executeInSandbox(state.lastResult);
});
dom.btnClearConsole.addEventListener('click', clearConsoleUI);

if (dom.btnCopyProvenance) {
  dom.btnCopyProvenance.addEventListener('click', () => {
    if (!state.lastZeroTrustReport) return;
    const json = buildProvenanceManifestJson(state.lastZeroTrustReport);
    copyText(json, dom.btnCopyProvenance);
  });
}

if (dom.btnExportProvenance) {
  dom.btnExportProvenance.addEventListener('click', () => {
    if (!state.lastZeroTrustReport) return;
    const json = buildProvenanceManifestJson(state.lastZeroTrustReport);
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'veinpack.integrity.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

/* ==========================================================================
   Wasm Security Badge & Verification Modal
   ========================================================================== */

function updateWasmBadgeUI() {
  const rep = bridge.getVerificationReport();
  dom.metricWasmSize.textContent = rep.wasmBytes > 0 ? formatBytes(rep.wasmBytes) : '—';

  if (rep.verifiedZeroImports && rep.ready) {
    dom.wasmBadge.className = 'security-badge status-verified';
    dom.wasmBadgeLabel.textContent = '0 Wasm Imports Verified';
  } else if (rep.verifiedZeroImports && !rep.ready) {
    dom.wasmBadge.className = 'security-badge status-pending';
    dom.wasmBadgeLabel.textContent = '0 Wasm Imports Verified (Stub)';
  } else {
    dom.wasmBadge.className = 'security-badge status-error';
    dom.wasmBadgeLabel.textContent = rep.error ? 'Wasm Verification Error' : 'Wasm Not Loaded';
  }
}

function openWasmModal() {
  const rep = bridge.getVerificationReport();
  const exportChips = (rep.exportsList || [])
    .map((e) => `<span class="export-chip">${escapeHtml(e.name)} <span class="muted">(${escapeHtml(e.kind)})</span></span>`)
    .join('');

  dom.wasmModalBody.innerHTML = `
    <div class="verify-grid">
      <div class="verify-key">Import Gate</div>
      <div class="verify-val">
        <strong style="color:${rep.verifiedZeroImports ? '#34d399' : '#f87171'}">
          ${rep.verifiedZeroImports ? 'PASS — WebAssembly.Module.imports(mod).length === 0' : 'FAIL — ' + escapeHtml(rep.error || 'Unverified')}
        </strong>
      </div>
      <div class="verify-key">Instantiation</div>
      <div class="verify-val mono">new WebAssembly.Instance(mod, {})</div>
      <div class="verify-key">Binary Size</div>
      <div class="verify-val mono">${formatBytes(rep.wasmBytes)} (${rep.wasmBytes.toLocaleString()} bytes)</div>
      <div class="verify-key">Wasm SHA-256</div>
      <div class="verify-val mono">${escapeHtml(rep.wasmSha256 || '—')}</div>
      <div class="verify-key">ABI / Engine</div>
      <div class="verify-val mono">ABI v${rep.abiVersion ?? '—'} &bull; ${escapeHtml(rep.engineVersion || 'veinpack 1.0.0')} &bull; loaded in ${rep.loadTimeMs.toFixed(1)} ms</div>
      <div class="verify-key">Declared Imports</div>
      <div class="verify-val mono">${rep.importCount ?? '—'} (zero WASI, zero JS glue, zero host calls)</div>
      <div class="verify-key">Exports (${rep.exportsList.length})</div>
      <div class="verify-val"><div class="export-chip-list">${exportChips || '<span class="muted">None</span>'}</div></div>
    </div>
  `;
  dom.wasmModal.hidden = false;
}

dom.wasmBadge.addEventListener('click', openWasmModal);
dom.wasmModalClose.addEventListener('click', () => {
  dom.wasmModal.hidden = true;
});
dom.wasmModal.addEventListener('click', (ev) => {
  if (ev.target === dom.wasmModal) dom.wasmModal.hidden = true;
});

/* ==========================================================================
   Editor Events, Banner Toggle & Resizable Splitter
   ========================================================================== */

dom.codeEditor.addEventListener('input', () => {
  const val = dom.codeEditor.value;
  state.files.set(state.activeFile, val);
  updateEditorVisuals(val, state.activeFile);
  scheduleAutoBundle();
});

dom.codeEditor.addEventListener('scroll', syncEditorScroll);

dom.codeEditor.addEventListener('keydown', (ev) => {
  if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
    ev.preventDefault();
    runBundle();
    return;
  }
  if (ev.key === 'Tab') {
    ev.preventDefault();
    const el = dom.codeEditor;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    el.value = el.value.slice(0, start) + '  ' + el.value.slice(end);
    el.selectionStart = el.selectionEnd = start + 2;
    state.files.set(state.activeFile, el.value);
    updateEditorVisuals(el.value, state.activeFile);
    scheduleAutoBundle();
  }
});

dom.fileFilterInput.addEventListener('input', () => {
  state.fileFilter = dom.fileFilterInput.value;
  renderFileTree();
});

dom.bundleNowBtn.addEventListener('click', () => runBundle());

dom.toggleBannerBtn.addEventListener('click', () => {
  const collapsed = dom.heroBanner.classList.toggle('collapsed');
  dom.toggleBannerBtn.setAttribute('aria-expanded', String(!collapsed));
});

// Resizable workspace splitter
let draggingSplit = false;
dom.splitter.addEventListener('mousedown', () => {
  draggingSplit = true;
  dom.splitter.classList.add('dragging');
  document.body.style.userSelect = 'none';
});
window.addEventListener('mousemove', (ev) => {
  if (!draggingSplit) return;
  const rect = dom.workspace.getBoundingClientRect();
  const pct = Math.min(72, Math.max(28, ((ev.clientX - rect.left) / rect.width) * 100));
  dom.workspace.style.gridTemplateColumns = `${pct.toFixed(1)}% 5px 1fr`;
});
window.addEventListener('mouseup', () => {
  if (!draggingSplit) return;
  draggingSplit = false;
  dom.splitter.classList.remove('dragging');
  document.body.style.userSelect = '';
});

window.addEventListener('resize', () => {
  if (state.activeTab === 'analyzer' && state.lastResult) {
    renderAnalyzerTab(state.lastResult);
  }
});

/* ==========================================================================
   Expose Deterministic Studio Handle for E2E & Inspection
   ========================================================================== */

window.__VEINPACK_STUDIO__ = {
  get ready() {
    return bridge.ready;
  },
  get wasmStatus() {
    return bridge.getVerificationReport();
  },
  get state() {
    return {
      presetId: state.preset.id,
      dropInEcosystem: state.dropInEcosystem,
      jsPluginMode: state.jsPluginMode,
      fileCount: state.files.size,
      activeFile: state.activeFile,
      activeTab: state.activeTab,
      options: { ...state.options },
      isBundling: state.isBundling,
      lastBundleError: state.lastBundleError
    };
  },
  get lastResult() {
    return state.lastResult;
  },
  get lastZeroTrustReport() {
    return state.lastZeroTrustReport;
  },
  getProvenanceManifestJson() {
    return buildProvenanceManifestJson(state.lastZeroTrustReport);
  },
  setVirtualFile(path, content) {
    state.files.set(path, content);
    if (path === state.activeFile) loadActiveFileIntoEditor();
    renderFileTree();
  },
  get sandboxLogs() {
    return sandbox.logs.slice();
  },
  get sandboxDone() {
    return sandbox.lastDone;
  },
  loadPreset,
  selectDropInEcosystem,
  selectJsPluginMode,
  runBundle,
  switchOutputTab,
  async bundleViaWasmStream(files = state.files, opts = currentBundleOptions()) {
    return bundleViaWasmStream(files, opts);
  },
  async bundleViaWasmJson(files = state.files, opts = currentBundleOptions()) {
    return bridge.bundle(files, opts);
  }
};

/* ==========================================================================
   Bootstrap
   ========================================================================== */

async function bootstrap() {
  renderPresetBar();
  await loadPreset(PRESETS[0].id);

  try {
    await bridge.init('veinpack.wasm');
    updateWasmBadgeUI();
    if (bridge.ready) {
      await runBundle();
    } else {
      setBundleStatus('Wasm ABI pending', '');
    }
  } catch (err) {
    updateWasmBadgeUI();
    setBundleStatus('Wasm Load Failed', 'err');
    renderDiagnostics([{ level: 'error', message: err.message || String(err) }]);
  }
}

bootstrap();
