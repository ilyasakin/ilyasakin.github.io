// veinpack Studio — Main Application Controller (pure vanilla ES module)

import { DROPIN_ECOSYSTEMS, PRESETS } from './presets.js';
import { VeinpackWasmBridge } from './wasm-bridge.js';
import { detectLang, escapeHtml, highlightCode } from './highlight.js';
import { extractInlineSourceMap, renderSourceMapPanel } from './sourcemap-view.js';
import { buildAnalyzerModel, formatBytes, renderModuleGraph, renderShakenSummaryBar, renderTreemap } from './treemap.js';
import { SandboxRunner } from './sandbox.js';

const bridge = new VeinpackWasmBridge();

const state = {
  preset: PRESETS[0],
  dropInEcosystem: 'webpack',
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
  lastBundleError: null,
  bundleSeq: 0,
  isBundling: false,
  autoBundleTimer: null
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

  // Options
  modeProdBtn: document.getElementById('mode-prod'),
  modeDevBtn: document.getElementById('mode-dev'),
  optMinify: document.getElementById('opt-minify'),
  optTreeshake: document.getElementById('opt-treeshake'),
  optHoist: document.getElementById('opt-hoist'),
  optSplit: document.getElementById('opt-split'),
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
    preview: document.getElementById('panel-preview')
  },
  tabBadgeJs: document.getElementById('tab-badge-js'),
  tabBadgeCss: document.getElementById('tab-badge-css'),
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
  const isDropIn = Boolean(state.preset.useNativeConfig);
  dom.dropinBar.hidden = !isDropIn;
  if (!isDropIn) return;

  dom.dropinPills.innerHTML = DROPIN_ECOSYSTEMS.map(
    (eco) =>
      `<button type="button" class="dropin-pill ${eco.id === state.dropInEcosystem ? 'active' : ''}" role="tab" aria-selected="${eco.id === state.dropInEcosystem}" data-eco-id="${eco.id}" title="${escapeHtml(eco.summary)}">` +
      `<span>${escapeHtml(eco.label)}</span>` +
      `<span class="dropin-file-tag">${escapeHtml(eco.configFile)}</span>` +
      `</button>`
  ).join('');

  const activeEco = DROPIN_ECOSYSTEMS.find((e) => e.id === state.dropInEcosystem) || DROPIN_ECOSYSTEMS[0];
  dom.dropinDetected.textContent = `Auto-discovered: ${activeEco.configFile} (${activeEco.formatLabel})`;

  dom.dropinPills.querySelectorAll('.dropin-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectDropInEcosystem(btn.getAttribute('data-eco-id'));
    });
  });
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

async function loadPreset(presetId, ecosystemId = null) {
  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  state.preset = preset;
  if (preset.useNativeConfig && ecosystemId) {
    state.dropInEcosystem = ecosystemId;
  }
  const activeEco = DROPIN_ECOSYSTEMS.find((e) => e.id === state.dropInEcosystem) || DROPIN_ECOSYSTEMS[0];
  state.files = preset.useNativeConfig ? preset.createFiles(activeEco.id) : preset.createFiles();
  state.entryFile = preset.entry;
  state.configFile = preset.useNativeConfig ? null : (preset.configFile || null);
  const preferredFile = preset.useNativeConfig ? activeEco.configFile : preset.defaultFile;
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
  if (!raw || raw.includes('..') || raw.endsWith('/')) {
    dom.fileDialogError.textContent = 'Enter a valid relative POSIX file path (e.g. src/helper.ts).';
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
dom.optSourcemap.addEventListener('change', () => {
  state.options.devtool = dom.optSourcemap.value;
  scheduleAutoBundle();
});
dom.optAutobundle.addEventListener('change', () => {
  state.options.autoBundle = dom.optAutobundle.checked;
});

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
    const result = await bridge.bundle(state.files, {
      useNativeConfig: Boolean(state.preset.useNativeConfig),
      entry: state.entryFile,
      configFile: state.configFile,
      mode: state.options.mode,
      minify: state.options.minify,
      treeShake: state.options.treeShake,
      scopeHoist: state.options.scopeHoist,
      splitChunks: state.options.splitChunks,
      devtool: state.options.devtool
    });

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

dom.btnRerunPreview.addEventListener('click', () => {
  if (state.lastResult) executeInSandbox(state.lastResult);
});
dom.btnClearConsole.addEventListener('click', clearConsoleUI);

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
  get sandboxLogs() {
    return sandbox.logs.slice();
  },
  get sandboxDone() {
    return sandbox.lastDone;
  },
  loadPreset,
  selectDropInEcosystem,
  runBundle,
  switchOutputTab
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
