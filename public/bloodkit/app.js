import { BloodkitWasm } from './bloodkit.js';
import { mountCrimsonFluid } from './crimson-fluid.js';
import { buildChangeSetDiffs, formatBytes } from './diff.js';
import { EXAMPLES } from './examples.js';

const ROOT_CWD = '/work';

const state = {
  bk: null,
  mode: 'script', // 'script' | 'repl'
  inputTab: 'script', // 'script' | 'stdin' | 'env'
  outputTab: 'output', // 'output' | 'diff' | 'file' | 'json'
  activeExampleId: EXAMPLES[0].id,
  applyVfs: true,

  // Live virtual filesystem: Map<relPath, content>
  files: new Map(),
  // Preset baseline for current example (used by Reset VFS)
  presetFiles: new Map(),
  // Map<relPath, { kind: 'created'|'modified'|'deleted', beforeContent: string, afterContent: string }>
  lastChangeMap: new Map(),
  // Pending changes when dry-run mode was used
  pendingChanges: null,

  // Editor state
  env: [],
  collapsedDirs: new Set(),
  selectedFile: null,
  fileDirty: false,

  // Last run telemetry & payloads
  lastRun: null,

  // REPL state
  replCwd: ROOT_CWD,
  replHistory: [],
  replHistoryIdx: -1,
  replDraft: '',
  replEntries: [],
};

// DOM references
const dom = {
  modeScriptBtn: document.getElementById('mode-script-btn'),
  modeReplBtn: document.getElementById('mode-repl-btn'),
  scriptModeView: document.getElementById('script-mode-view'),
  replModeView: document.getElementById('repl-mode-view'),

  telCaps: document.getElementById('tel-caps'),
  telCapsText: document.getElementById('tel-caps-text'),
  telSize: document.getElementById('tel-size'),
  telTime: document.getElementById('tel-time'),
  telExit: document.getElementById('tel-exit'),
  telChanges: document.getElementById('tel-changes'),
  topbar: document.querySelector('.topbar'),
  heroFluidCanvas: document.getElementById('hero-fluid-canvas'),
  fluidToggleBtn: document.getElementById('fluid-toggle-btn'),
  fluidIconPause: document.getElementById('fluid-icon-pause'),
  fluidIconPlay: document.getElementById('fluid-icon-play'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeIconSun: document.getElementById('theme-icon-sun'),
  themeIconMoon: document.getElementById('theme-icon-moon'),

  examplesCount: document.getElementById('examples-count'),
  examplesList: document.getElementById('examples-list'),
  exampleBannerTitle: document.getElementById('example-banner-title'),
  exampleBannerDesc: document.getElementById('example-banner-desc'),

  vfsCount: document.getElementById('vfs-count'),
  vfsTree: document.getElementById('vfs-tree'),
  btnNewFile: document.getElementById('btn-new-file'),
  btnResetVfsSide: document.getElementById('btn-reset-vfs-side'),
  btnResetVfsMain: document.getElementById('btn-reset-vfs-main'),
  newFileForm: document.getElementById('new-file-form'),
  newFileInput: document.getElementById('new-file-input'),
  btnCancelNewFile: document.getElementById('btn-cancel-new-file'),

  btnRunScript: document.getElementById('btn-run-script'),
  toggleApplyVfs: document.getElementById('toggle-apply-vfs'),
  scriptEditor: document.getElementById('script-editor'),
  scriptGutter: document.getElementById('script-gutter'),
  stdinEditor: document.getElementById('stdin-editor'),
  stdinGutter: document.getElementById('stdin-gutter'),
  stdinIndicator: document.getElementById('stdin-indicator'),
  envCountPill: document.getElementById('env-count-pill'),
  envRows: document.getElementById('env-rows'),
  btnAddEnv: document.getElementById('btn-add-env'),

  replCwdPill: document.getElementById('repl-cwd-pill'),
  replPromptLabel: document.getElementById('repl-prompt-label'),
  replOutput: document.getElementById('repl-output'),
  replForm: document.getElementById('repl-form'),
  replInput: document.getElementById('repl-input'),
  btnReplClear: document.getElementById('btn-repl-clear'),
  btnReplReset: document.getElementById('btn-repl-reset'),

  outputBody: document.getElementById('output-body'),
  diffCountPill: document.getElementById('diff-count-pill'),
  diffSummaryBar: document.getElementById('diff-summary-bar'),
  diffBody: document.getElementById('diff-body'),
  jsonBody: document.getElementById('json-body'),

  fileTabPill: document.getElementById('file-tab-pill'),
  fileInspectorBar: document.getElementById('file-inspector-bar'),
  inspectorPathText: document.getElementById('inspector-path-text'),
  inspectorStatusBadge: document.getElementById('inspector-status-badge'),
  inspectorMeta: document.getElementById('inspector-meta'),
  btnFileSave: document.getElementById('btn-file-save'),
  btnFileRevert: document.getElementById('btn-file-revert'),
  btnFileRestore: document.getElementById('btn-file-restore'),
  btnFileDelete: document.getElementById('btn-file-delete'),
  fileEditorEmpty: document.getElementById('file-editor-empty'),
  fileEditorWrap: document.getElementById('file-editor-wrap'),
  fileEditor: document.getElementById('file-editor'),
  fileGutter: document.getElementById('file-gutter'),

  toast: document.getElementById('toast'),
};

/* ==========================================================================
   Utilities
   ========================================================================== */

let toastTimer = null;
function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('show'), 2200);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updateLineGutter(textarea, gutter) {
  const count = Math.max(1, textarea.value.split('\n').length);
  let text = '';
  for (let i = 1; i <= count; i++) {
    text += i === count ? `${i}` : `${i}\n`;
  }
  gutter.textContent = text;
  gutter.scrollTop = textarea.scrollTop;
}

function bindCodeEditor(textarea, gutter, onEnterMod) {
  const sync = () => updateLineGutter(textarea, gutter);
  textarea.addEventListener('input', sync);
  textarea.addEventListener('scroll', () => {
    gutter.scrollTop = textarea.scrollTop;
  });
  textarea.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onEnterMod) {
      e.preventDefault();
      onEnterMod();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const val = textarea.value;
      textarea.value = `${val.slice(0, start)}  ${val.slice(end)}`;
      textarea.selectionStart = textarea.selectionEnd = start + 2;
      textarea.dispatchEvent(new Event('input'));
    }
  });
  sync();
}

function normalizeRelPath(raw) {
  const parts = raw
    .trim()
    .replace(/^\/work\/?/, '')
    .replace(/^\/+/, '')
    .split('/')
    .filter((p) => p && p !== '.');
  const stack = [];
  for (const p of parts) {
    if (p === '..') {
      stack.pop();
    } else {
      stack.push(p);
    }
  }
  return stack.join('/');
}

function shellQuote(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

function highlightJson(obj) {
  const json = JSON.stringify(obj, null, 2);
  const escaped = escapeHtml(json);
  return escaped.replace(
    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
    (match) => {
      if (match.startsWith('"')) {
        if (match.endsWith(':')) {
          return `<span class="jk">${match.slice(0, -1)}</span>:`;
        }
        return `<span class="js">${match}</span>`;
      }
      if (match === 'true' || match === 'false') {
        return `<span class="jb">${match}</span>`;
      }
      if (match === 'null') {
        return `<span class="ju">${match}</span>`;
      }
      return `<span class="jn">${match}</span>`;
    }
  );
}

/* ==========================================================================
   Theme
   ========================================================================== */

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const isLight = theme === 'light';
  dom.themeIconSun.classList.toggle('hidden', !isLight);
  dom.themeIconMoon.classList.toggle('hidden', isLight);
  try {
    localStorage.setItem('bloodkit-theme', theme);
  } catch {
    // ignore storage errors
  }
}

function initTheme() {
  let saved = 'dark';
  try {
    const stored = localStorage.getItem('bloodkit-theme');
    if (stored === 'light' || stored === 'dark') saved = stored;
  } catch {
    // ignore
  }
  applyTheme(saved);
}

let fluidCtrl = null;

function syncFluidToggleUi() {
  const paused = !fluidCtrl || fluidCtrl.isPaused();
  if (dom.topbar) {
    dom.topbar.classList.toggle('fluid-paused', paused);
  }
  if (dom.fluidToggleBtn) {
    dom.fluidToggleBtn.setAttribute('aria-pressed', String(paused));
    dom.fluidToggleBtn.title = paused
      ? 'Resume ambient crimson backdrop'
      : 'Pause ambient crimson backdrop';
  }
  if (dom.fluidIconPause && dom.fluidIconPlay) {
    dom.fluidIconPause.classList.toggle('hidden', paused);
    dom.fluidIconPlay.classList.toggle('hidden', !paused);
  }
}

function initHeroFluid() {
  if (!dom.heroFluidCanvas) return;
  let savedPaused = null;
  try {
    const stored = localStorage.getItem('bloodkit-fluid-paused');
    if (stored === '1') savedPaused = true;
    else if (stored === '0') savedPaused = false;
  } catch {
    // ignore
  }
  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const startPaused = savedPaused !== null ? savedPaused : prefersReduced;

  fluidCtrl = mountCrimsonFluid(dom.heroFluidCanvas, {
    paused: startPaused,
    respectReducedMotion: true,
    speed: 0.42,
    maxDpr: 1.25,
  });

  if (!fluidCtrl.supported && dom.fluidToggleBtn) {
    dom.fluidToggleBtn.classList.add('hidden');
  }
  syncFluidToggleUi();
}

/* ==========================================================================
   Navigation & Tabs
   ========================================================================== */

function setMode(mode) {
  state.mode = mode;
  const isScript = mode === 'script';
  dom.modeScriptBtn.classList.toggle('active', isScript);
  dom.modeScriptBtn.setAttribute('aria-selected', String(isScript));
  dom.modeReplBtn.classList.toggle('active', !isScript);
  dom.modeReplBtn.setAttribute('aria-selected', String(!isScript));
  dom.scriptModeView.classList.toggle('hidden', !isScript);
  dom.replModeView.classList.toggle('hidden', isScript);
  if (!isScript) {
    dom.replInput.focus();
  }
}

function setInputTab(tab) {
  state.inputTab = tab;
  document.querySelectorAll('[data-input-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.inputTab === tab);
  });
  document.getElementById('input-tab-script').classList.toggle('hidden', tab !== 'script');
  document.getElementById('input-tab-stdin').classList.toggle('hidden', tab !== 'stdin');
  document.getElementById('input-tab-env').classList.toggle('hidden', tab !== 'env');
}

function setOutputTab(tab) {
  state.outputTab = tab;
  document.querySelectorAll('[data-output-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.outputTab === tab);
  });
  document.getElementById('output-tab-output').classList.toggle('hidden', tab !== 'output');
  document.getElementById('output-tab-diff').classList.toggle('hidden', tab !== 'diff');
  document.getElementById('output-tab-file').classList.toggle('hidden', tab !== 'file');
  document.getElementById('output-tab-json').classList.toggle('hidden', tab !== 'json');
}

/* ==========================================================================
   Examples & Workspace State
   ========================================================================== */

function renderExamplesList() {
  dom.examplesCount.textContent = String(EXAMPLES.length);
  dom.examplesList.innerHTML = '';
  EXAMPLES.forEach((ex, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `example-item${ex.id === state.activeExampleId ? ' active' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(ex.id === state.activeExampleId));
    btn.title = ex.description;
    btn.innerHTML = `
      <span class="example-item-left">
        <span class="example-num">${idx + 1}</span>
        <span class="example-name">${escapeHtml(ex.shortTitle)}</span>
      </span>
      <span class="example-badge${ex.badge === 'v0.1+' ? ' baseline' : ''}">${escapeHtml(ex.badge)}</span>
    `;
    btn.addEventListener('click', () => loadExample(ex.id, true));
    dom.examplesList.appendChild(btn);
  });
}

function loadExample(exampleId, notify = false) {
  const ex = EXAMPLES.find((e) => e.id === exampleId) || EXAMPLES[0];
  state.activeExampleId = ex.id;
  state.presetFiles = new Map(Object.entries(ex.files));
  state.files = new Map(Object.entries(ex.files));
  state.lastChangeMap = new Map();
  state.pendingChanges = null;
  state.collapsedDirs.clear();
  state.replCwd = ex.cwd || ROOT_CWD;

  dom.exampleBannerTitle.textContent = ex.title;
  dom.exampleBannerDesc.textContent = ex.description;

  dom.scriptEditor.value = ex.script;
  updateLineGutter(dom.scriptEditor, dom.scriptGutter);

  dom.stdinEditor.value = ex.stdin || '';
  updateLineGutter(dom.stdinEditor, dom.stdinGutter);
  updateStdinIndicator();

  state.env = (ex.env || []).map((e) => ({ key: e.key, value: e.value }));
  renderEnvRows();

  const firstFile = [...state.files.keys()].sort()[0] || null;
  selectFile(firstFile, false);

  renderExamplesList();
  renderVfsTree();
  updateReplPrompt();
  if (notify) {
    showToast(`Loaded "${ex.shortTitle}" (${state.files.size} files)`);
  }
}

function resetVfs() {
  state.files = new Map(state.presetFiles);
  state.lastChangeMap = new Map();
  state.pendingChanges = null;
  state.replCwd = ROOT_CWD;
  updateReplPrompt();
  renderVfsTree();
  if (state.selectedFile && state.files.has(state.selectedFile)) {
    selectFile(state.selectedFile, false);
  } else {
    selectFile([...state.files.keys()].sort()[0] || null, false);
  }
  updateChangesTelemetry(0);
  renderDiffView();
  showToast('VFS restored to preset snapshot');
}

/* ==========================================================================
   Env & Stdin
   ========================================================================== */

function updateStdinIndicator() {
  dom.stdinIndicator.classList.toggle('hidden', dom.stdinEditor.value.length === 0);
}

function renderEnvRows() {
  const validCount = state.env.filter((e) => e.key.trim().length > 0).length;
  dom.envCountPill.textContent = String(validCount);
  dom.envRows.innerHTML = '';

  if (state.env.length === 0) {
    dom.envRows.innerHTML = `
      <div class="empty-state" style="padding:24px 12px;">
        <strong>No environment variables</strong>
        <span>Click "+ Add Variable" to inject key-value pairs into the sandbox.</span>
      </div>
    `;
    return;
  }

  state.env.forEach((entry, idx) => {
    const row = document.createElement('div');
    row.className = 'env-row';

    const keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.placeholder = 'VAR_NAME';
    keyInput.value = entry.key;
    keyInput.spellcheck = false;
    keyInput.addEventListener('input', () => {
      state.env[idx].key = keyInput.value;
      dom.envCountPill.textContent = String(
        state.env.filter((e) => e.key.trim().length > 0).length
      );
    });

    const valInput = document.createElement('input');
    valInput.type = 'text';
    valInput.placeholder = 'value';
    valInput.value = entry.value;
    valInput.spellcheck = false;
    valInput.addEventListener('input', () => {
      state.env[idx].value = valInput.value;
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-xs danger';
    delBtn.textContent = '×';
    delBtn.title = 'Remove variable';
    delBtn.addEventListener('click', () => {
      state.env.splice(idx, 1);
      renderEnvRows();
    });

    row.append(keyInput, valInput, delBtn);
    dom.envRows.appendChild(row);
  });
}

/* ==========================================================================
   VFS Directory Tree & File Inspector
   ========================================================================== */

function buildTreeModel() {
  const root = { name: '', path: '', dirs: new Map(), files: [] };

  // Include live files + ghost deleted files from last run
  const allPaths = new Set(state.files.keys());
  for (const [path, info] of state.lastChangeMap.entries()) {
    if (info.kind === 'deleted') allPaths.add(path);
  }

  const sortedPaths = [...allPaths].sort();
  for (const fullPath of sortedPaths) {
    const parts = fullPath.split('/');
    let cur = root;
    let curPath = '';
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      curPath = curPath ? `${curPath}/${seg}` : seg;
      if (!cur.dirs.has(seg)) {
        cur.dirs.set(seg, { name: seg, path: curPath, dirs: new Map(), files: [] });
      }
      cur = cur.dirs.get(seg);
    }
    const change = state.lastChangeMap.get(fullPath);
    cur.files.push({
      name: parts[parts.length - 1],
      path: fullPath,
      deleted: !state.files.has(fullPath) && change?.kind === 'deleted',
      changeKind: change?.kind || null,
    });
  }
  return root;
}

function renderTreeNode(node, depth, container) {
  const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
  const files = [...node.files].sort((a, b) => a.name.localeCompare(b.name));

  for (const dir of dirs) {
    const isCollapsed = state.collapsedDirs.has(dir.path);
    const row = document.createElement('div');
    row.className = 'tree-row';
    row.setAttribute('role', 'treeitem');
    row.setAttribute('aria-expanded', String(!isCollapsed));
    row.style.paddingLeft = `${8 + depth * 14}px`;

    row.innerHTML = `
      <span class="tree-row-main">
        <span class="tree-chevron${isCollapsed ? '' : ' open'}">
          <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
            <path d="M6 3.5 11 8l-5 4.5V3.5Z"/>
          </svg>
        </span>
        <span class="tree-icon folder">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
            <path d="M1.5 3.2A1.2 1.2 0 0 1 2.7 2h3.4l1.4 1.5h5.8a1.2 1.2 0 0 1 1.2 1.2v7.6a1.2 1.2 0 0 1-1.2 1.2H2.7a1.2 1.2 0 0 1-1.2-1.2V3.2Z"/>
          </svg>
        </span>
        <span class="tree-label">${escapeHtml(dir.name)}</span>
      </span>
    `;
    row.addEventListener('click', () => {
      if (state.collapsedDirs.has(dir.path)) {
        state.collapsedDirs.delete(dir.path);
      } else {
        state.collapsedDirs.add(dir.path);
      }
      renderVfsTree();
    });
    container.appendChild(row);

    if (!isCollapsed) {
      renderTreeNode(dir, depth + 1, container);
    }
  }

  for (const file of files) {
    const row = document.createElement('div');
    row.className = `tree-row${state.selectedFile === file.path ? ' selected' : ''}${file.deleted ? ' deleted-file' : ''}`;
    row.setAttribute('role', 'treeitem');
    row.style.paddingLeft = `${22 + depth * 14}px`;
    row.title = `/work/${file.path}`;

    let badgeHtml = '';
    if (file.changeKind === 'created') {
      badgeHtml = `<span class="vfs-badge created" title="Created in last run">+</span>`;
    } else if (file.changeKind === 'modified') {
      badgeHtml = `<span class="vfs-badge modified" title="Modified in last run">M</span>`;
    } else if (file.changeKind === 'deleted') {
      badgeHtml = `<span class="vfs-badge deleted" title="Deleted in last run">-</span>`;
    }

    row.innerHTML = `
      <span class="tree-row-main">
        <span class="tree-icon">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M3.5 2h6l3 3v9h-9V2Z"/>
            <path d="M9.5 2v3h3"/>
          </svg>
        </span>
        <span class="tree-label">${escapeHtml(file.name)}</span>
      </span>
      <span class="tree-row-right">
        ${badgeHtml}
        ${
          file.deleted
            ? ''
            : `<button class="tree-action-btn" type="button" title="Delete ${escapeHtml(file.path)}" aria-label="Delete ${escapeHtml(file.path)}">×</button>`
        }
      </span>
    `;

    row.addEventListener('click', () => {
      selectFile(file.path, true);
    });

    const delBtn = row.querySelector('.tree-action-btn');
    if (delBtn) {
      delBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deleteVfsFile(file.path);
      });
    }

    container.appendChild(row);
  }
}

function renderVfsTree() {
  dom.vfsCount.textContent = String(state.files.size);
  dom.vfsTree.innerHTML = '';
  const model = buildTreeModel();
  if (model.dirs.size === 0 && model.files.length === 0) {
    dom.vfsTree.innerHTML = `
      <div class="empty-state" style="padding:24px 10px;">
        <strong>Empty workspace</strong>
        <span>Click "+ New" to create a virtual file.</span>
      </div>
    `;
    return;
  }
  renderTreeNode(model, 0, dom.vfsTree);
}

function selectFile(path, openTab = true) {
  state.selectedFile = path;
  state.fileDirty = false;
  renderVfsTree();
  renderFileInspector();
  if (openTab && path) {
    setOutputTab('file');
  }
}

function renderFileInspector() {
  const path = state.selectedFile;
  if (!path) {
    dom.fileInspectorBar.classList.add('hidden');
    dom.fileEditorWrap.classList.add('hidden');
    dom.fileEditorEmpty.classList.remove('hidden');
    dom.fileTabPill.classList.add('hidden');
    return;
  }

  const exists = state.files.has(path);
  const change = state.lastChangeMap.get(path);
  const content = exists ? state.files.get(path) : change?.beforeContent ?? '';

  dom.fileInspectorBar.classList.remove('hidden');
  dom.fileEditorWrap.classList.remove('hidden');
  dom.fileEditorEmpty.classList.add('hidden');

  const shortName = path.split('/').pop();
  dom.fileTabPill.textContent = state.fileDirty ? `${shortName} •` : shortName;
  dom.fileTabPill.classList.remove('hidden');
  dom.fileTabPill.classList.toggle('dirty', state.fileDirty);

  dom.inspectorPathText.textContent = `/work/${path}`;
  const lineCount = content ? content.split('\n').length : 0;
  const byteCount = new TextEncoder().encode(content).length;
  dom.inspectorMeta.textContent = `${lineCount}L · ${formatBytes(byteCount)}`;

  if (change) {
    dom.inspectorStatusBadge.className = `vfs-badge ${change.kind}`;
    dom.inspectorStatusBadge.textContent =
      change.kind === 'created' ? '+' : change.kind === 'modified' ? 'M' : '-';
    dom.inspectorStatusBadge.classList.remove('hidden');
  } else {
    dom.inspectorStatusBadge.classList.add('hidden');
  }

  dom.fileEditor.value = content;
  dom.fileEditor.readOnly = !exists;
  updateLineGutter(dom.fileEditor, dom.fileGutter);

  dom.btnFileSave.classList.toggle('hidden', !exists || !state.fileDirty);
  dom.btnFileRevert.classList.toggle('hidden', !exists || !state.fileDirty);
  dom.btnFileDelete.classList.toggle('hidden', !exists);
  dom.btnFileRestore.classList.toggle('hidden', exists);
}

function saveInspectedFile() {
  if (!state.selectedFile || !state.files.has(state.selectedFile)) return;
  const newContent = dom.fileEditor.value;
  state.files.set(state.selectedFile, newContent);
  state.fileDirty = false;
  renderVfsTree();
  renderFileInspector();
  showToast(`Saved /work/${state.selectedFile}`);
}

function deleteVfsFile(path) {
  if (!state.files.has(path)) return;
  const before = state.files.get(path);
  state.files.delete(path);
  state.lastChangeMap.set(path, { kind: 'deleted', beforeContent: before, afterContent: '' });
  if (state.selectedFile === path) {
    state.fileDirty = false;
  }
  renderVfsTree();
  renderFileInspector();
  showToast(`Deleted /work/${path}`);
}

function restoreInspectedFile() {
  const path = state.selectedFile;
  if (!path) return;
  const change = state.lastChangeMap.get(path);
  const content = change?.beforeContent ?? '';
  state.files.set(path, content);
  state.lastChangeMap.delete(path);
  renderVfsTree();
  renderFileInspector();
  showToast(`Restored /work/${path}`);
}

/* ==========================================================================
   Telemetry & Execution Engine
   ========================================================================== */

function updateChangesTelemetry(count) {
  dom.telChanges.textContent = `${count} changed`;
  dom.telChanges.className = `telemetry-pill clickable${count > 0 ? ' info' : ''}`;
  dom.diffCountPill.textContent = String(count);
  dom.diffCountPill.classList.toggle('highlight', count > 0);
}

function buildFilesArray(filesMap) {
  return [...filesMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, content]) => ({ path, content }));
}

function buildEnvArray() {
  return state.env
    .filter((e) => e.key.trim().length > 0)
    .map((e) => ({ key: e.key.trim(), value: e.value }));
}

function recordRunResult({ request, response, durationMs, beforeSnapshot, applied, diffs }) {
  state.lastRun = {
    request,
    response,
    durationMs,
    applied,
    diffs,
  };

  // Telemetry pills
  dom.telTime.textContent = `${durationMs < 10 ? durationMs.toFixed(2) : durationMs.toFixed(1)} ms`;
  dom.telExit.textContent = `exit ${response.exit_code}`;
  dom.telExit.className = `telemetry-pill ${response.exit_code === 0 ? 'ok' : 'err'}`;
  updateChangesTelemetry(diffs.length);

  // Update VFS change badge map
  const nextChangeMap = new Map();
  for (const d of diffs) {
    nextChangeMap.set(d.path, {
      kind: d.kind,
      beforeContent: d.beforeContent,
      afterContent: d.afterContent,
    });
  }
  state.lastChangeMap = nextChangeMap;

  if (applied) {
    state.pendingChanges = null;
    for (const ch of response.changes || []) {
      if (ch.deleted) state.files.delete(ch.path);
      else state.files.set(ch.path, ch.content);
    }
  } else {
    state.pendingChanges = { changes: response.changes || [], beforeSnapshot };
  }

  renderVfsTree();
  renderOutputView();
  renderDiffView();
  renderJsonView();
  if (state.selectedFile) {
    renderFileInspector();
  }
}

function runScriptMode() {
  if (!state.bk) return;
  const beforeSnapshot = new Map(state.files);
  const request = {
    script: dom.scriptEditor.value,
    stdin: dom.stdinEditor.value,
    cwd: ROOT_CWD,
    files: buildFilesArray(beforeSnapshot),
    env: buildEnvArray(),
  };

  const { response, durationMs } = state.bk.runWithStats(request);
  const diffs = buildChangeSetDiffs(beforeSnapshot, response.changes);
  recordRunResult({
    request,
    response,
    durationMs,
    beforeSnapshot,
    applied: state.applyVfs,
    diffs,
  });

  if (state.outputTab === 'file') {
    setOutputTab('output');
  }
}

/* ==========================================================================
   Interactive REPL / Terminal Mode
   ========================================================================== */

function updateReplPrompt() {
  const cwd = state.replCwd || ROOT_CWD;
  dom.replCwdPill.textContent = cwd;
  dom.replPromptLabel.innerHTML = `<span class="repl-prompt-prefix">sandbox</span>:<span class="repl-prompt-cwd">${escapeHtml(cwd)}</span><span class="repl-prompt-dollar">$</span>`;
}

function renderReplTranscript() {
  dom.replOutput.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'repl-banner';
  const meta = state.bk?.meta;
  const zeroText = meta?.zeroImports ? '0 host imports verified' : 'Wasm ready';
  banner.innerHTML = `
    <strong>bloodkit interactive sandbox</strong> — Pure Blood (<code>caps: []</code>) · ${escapeHtml(zeroText)}<br/>
    VFS state &amp; <code>cwd</code> persist across commands. Type <code>help</code>, <code>clear</code>, or <code>reset</code>.
  `;
  dom.replOutput.appendChild(banner);

  for (const entry of state.replEntries) {
    const el = document.createElement('div');
    el.className = 'repl-entry';

    const metaParts = [];
    if (typeof entry.durationMs === 'number') {
      metaParts.push(`${entry.durationMs.toFixed(2)} ms`);
    }
    if (typeof entry.exitCode === 'number' && entry.exitCode !== 0) {
      metaParts.push(`<span style="color:var(--red);font-weight:700;">exit ${entry.exitCode}</span>`);
    }
    if (entry.changeCount > 0) {
      metaParts.push(
        `<button class="btn-xs repl-diff-jump" type="button">${entry.changeCount} changed</button>`
      );
    }

    el.innerHTML = `
      <div class="repl-cmd-line">
        <span class="repl-cmd-text">
          <span class="repl-prompt-prefix">sandbox</span>:<span class="repl-prompt-cwd">${escapeHtml(entry.cwd)}</span><span class="repl-prompt-dollar">$</span>${escapeHtml(entry.command)}
        </span>
        <span class="repl-meta">${metaParts.join(' · ')}</span>
      </div>
      ${entry.stdout ? `<pre class="repl-stdout">${escapeHtml(entry.stdout)}</pre>` : ''}
      ${entry.stderr ? `<pre class="repl-stderr">${escapeHtml(entry.stderr)}</pre>` : ''}
    `;

    const jumpBtn = el.querySelector('.repl-diff-jump');
    if (jumpBtn) {
      jumpBtn.addEventListener('click', () => setOutputTab('diff'));
    }

    dom.replOutput.appendChild(el);
  }

  dom.replOutput.scrollTop = dom.replOutput.scrollHeight;
}

function executeReplCommand(rawCommand) {
  const command = rawCommand.trim();
  if (!command || !state.bk) return;

  // Save in command history
  if (state.replHistory[state.replHistory.length - 1] !== command) {
    state.replHistory.push(command);
  }
  state.replHistoryIdx = state.replHistory.length;
  state.replDraft = '';

  // Local terminal convenience commands
  if (command === 'clear') {
    state.replEntries = [];
    renderReplTranscript();
    return;
  }
  if (command === 'reset') {
    resetVfs();
    state.replEntries.push({
      cwd: ROOT_CWD,
      command,
      stdout: 'Workspace VFS and cwd reset to preset snapshot.\n',
      stderr: '',
      exitCode: 0,
      changeCount: 0,
    });
    renderReplTranscript();
    return;
  }
  if (command === 'help') {
    state.replEntries.push({
      cwd: state.replCwd,
      command,
      stdout: [
        'bloodkit Interactive REPL (zero-import Wasm):',
        '  - Any Bash command or pipeline runs against the live VFS in /work.',
        '  - Directory changes (cd) and file edits persist between commands.',
        '  - Use Up/Down arrows for history, Tab for path completion.',
        '  - Built-in terminal helpers: clear, reset, help.',
        '',
      ].join('\n'),
      stderr: '',
      exitCode: 0,
      changeCount: 0,
    });
    renderReplTranscript();
    return;
  }

  const startCwd = state.replCwd;
  const beforeSnapshot = new Map(state.files);
  const sentinel = '__BLOODKIT_REPL_META__';
  const cwdPrefix =
    startCwd !== ROOT_CWD
      ? `mkdir -p ${shellQuote(startCwd)} && cd ${shellQuote(startCwd)}\n`
      : '';
  const wrappedScript = [
    `${cwdPrefix}${command}`,
    '__bk_rc=$?',
    `printf '\\n${sentinel}:%s:' "$__bk_rc"`,
    'pwd',
    'exit $__bk_rc',
  ].join('\n');

  const request = {
    script: wrappedScript,
    stdin: '',
    cwd: ROOT_CWD,
    files: buildFilesArray(beforeSnapshot),
    env: buildEnvArray(),
  };

  const { response, durationMs } = state.bk.runWithStats(request);

  // Extract sentinel cwd and clean stdout
  let cleanStdout = response.stdout || '';
  const marker = `\n${sentinel}:`;
  const markerIdx = cleanStdout.lastIndexOf(marker);
  if (markerIdx !== -1) {
    const tail = cleanStdout.slice(markerIdx + marker.length).trim();
    cleanStdout = cleanStdout.slice(0, markerIdx);
    const colonIdx = tail.indexOf(':');
    if (colonIdx !== -1) {
      const nextCwd = tail.slice(colonIdx + 1).trim();
      if (nextCwd.startsWith('/')) {
        state.replCwd = nextCwd;
      }
    }
  }

  const cleanResponse = {
    ...response,
    stdout: cleanStdout,
  };
  const displayRequest = {
    ...request,
    script: command,
    cwd: startCwd,
  };

  const diffs = buildChangeSetDiffs(beforeSnapshot, cleanResponse.changes);
  recordRunResult({
    request: displayRequest,
    response: cleanResponse,
    durationMs,
    beforeSnapshot,
    applied: true,
    diffs,
  });

  state.replEntries.push({
    cwd: startCwd,
    command,
    stdout: cleanStdout,
    stderr: cleanResponse.stderr || '',
    exitCode: cleanResponse.exit_code,
    durationMs,
    changeCount: diffs.length,
  });

  updateReplPrompt();
  renderReplTranscript();
}

function handleReplTabComplete() {
  const val = dom.replInput.value;
  const match = val.match(/([^\s]+)$/);
  if (!match) return;
  const prefix = match[1];
  const candidates = new Set();
  for (const filePath of state.files.keys()) {
    candidates.add(filePath);
    const parts = filePath.split('/');
    let acc = '';
    for (let i = 0; i < parts.length - 1; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i];
      candidates.add(`${acc}/`);
    }
  }
  const matches = [...candidates].filter((c) => c.startsWith(prefix)).sort();
  if (matches.length === 1) {
    dom.replInput.value = val.slice(0, val.length - prefix.length) + matches[0];
  } else if (matches.length > 1) {
    // Complete longest common prefix
    let common = matches[0];
    for (const m of matches.slice(1)) {
      while (!m.startsWith(common) && common.length > 0) {
        common = common.slice(0, -1);
      }
    }
    if (common.length > prefix.length) {
      dom.replInput.value = val.slice(0, val.length - prefix.length) + common;
    }
  }
}

/* ==========================================================================
   Right Pane Renderers (Output, ChangeSet Diff, JSON ABI)
   ========================================================================== */

function copyText(text, label) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(`Copied ${label}`),
      () => showToast('Copy unavailable')
    );
  } else {
    showToast('Clipboard API unavailable');
  }
}

function renderOutputView() {
  if (!state.lastRun) {
    dom.outputBody.innerHTML = `
      <div class="empty-state">
        <strong>Ready to run</strong>
        <span>Press <code>Run</code> (or <code>Cmd/Ctrl+Enter</code>) to execute inside zero-import WebAssembly.</span>
      </div>
    `;
    return;
  }

  const { response } = state.lastRun;
  const stdout = response.stdout || '';
  const stderr = response.stderr || '';
  dom.outputBody.innerHTML = '';

  if (!stdout && !stderr) {
    dom.outputBody.innerHTML = `
      <div class="empty-state">
        <strong>Command completed (exit ${response.exit_code})</strong>
        <span>No stdout or stderr output was produced.</span>
      </div>
    `;
    return;
  }

  if (stdout) {
    const block = document.createElement('div');
    block.className = 'output-block';
    const lines = stdout.split('\n').length - (stdout.endsWith('\n') ? 1 : 0);
    block.innerHTML = `
      <div class="output-block-header">
        <span>stdout · ${lines} line${lines === 1 ? '' : 's'}</span>
        <button class="btn-xs copy-stdout-btn" type="button">Copy</button>
      </div>
      <pre class="output-pre">${escapeHtml(stdout)}</pre>
    `;
    block.querySelector('.copy-stdout-btn').addEventListener('click', () => copyText(stdout, 'stdout'));
    dom.outputBody.appendChild(block);
  }

  if (stderr) {
    const block = document.createElement('div');
    block.className = 'output-block stderr-block';
    block.innerHTML = `
      <div class="output-block-header">
        <span>stderr</span>
        <button class="btn-xs copy-stderr-btn" type="button">Copy</button>
      </div>
      <pre class="output-pre">${escapeHtml(stderr)}</pre>
    `;
    block.querySelector('.copy-stderr-btn').addEventListener('click', () => copyText(stderr, 'stderr'));
    dom.outputBody.appendChild(block);
  }
}

function renderDiffView() {
  const diffs = state.lastRun?.diffs || [];
  let totalAdd = 0;
  let totalDel = 0;
  for (const d of diffs) {
    totalAdd += d.additions;
    totalDel += d.deletions;
  }

  const isDryRun = state.lastRun && !state.lastRun.applied && state.pendingChanges;
  dom.diffSummaryBar.innerHTML = `
    <span class="diff-stats-text">
      <span>${diffs.length} file${diffs.length === 1 ? '' : 's'} changed</span>
      <span class="stat-add">+${totalAdd}</span>
      <span class="stat-del">-${totalDel}</span>
      ${isDryRun ? `<span class="telemetry-pill warn" style="height:20px;font-size:10px;">Dry-run preview</span>` : ''}
    </span>
    <span class="toolbar-group">
      ${isDryRun ? `<button id="btn-apply-pending" class="btn-primary" type="button" style="padding:3px 9px;font-size:11px;">Apply to VFS</button>` : ''}
    </span>
  `;

  const applyPendingBtn = document.getElementById('btn-apply-pending');
  if (applyPendingBtn) {
    applyPendingBtn.addEventListener('click', () => {
      if (!state.pendingChanges) return;
      for (const ch of state.pendingChanges.changes) {
        if (ch.deleted) state.files.delete(ch.path);
        else state.files.set(ch.path, ch.content);
      }
      state.pendingChanges = null;
      if (state.lastRun) state.lastRun.applied = true;
      renderVfsTree();
      renderDiffView();
      if (state.selectedFile) renderFileInspector();
      showToast('Applied ChangeSet to VFS');
    });
  }

  dom.diffBody.innerHTML = '';
  if (diffs.length === 0) {
    dom.diffBody.innerHTML = `
      <div class="empty-state">
        <strong>No filesystem changes</strong>
        <span>Write, modify, or remove files inside <code>/work</code> to inspect unified ChangeSet diffs here.</span>
      </div>
    `;
    return;
  }

  for (const d of diffs) {
    const card = document.createElement('div');
    card.className = 'diff-card';

    const badgeText = d.kind === 'created' ? '+ CREATED' : d.kind === 'deleted' ? '- DELETED' : 'M MODIFIED';
    const header = document.createElement('div');
    header.className = 'diff-card-header';
    header.innerHTML = `
      <span class="diff-card-title">
        <span class="vfs-badge ${d.kind}" style="padding:0 6px;">${badgeText}</span>
        <button class="diff-file-link" type="button" title="Open in File Editor">/work/${escapeHtml(d.path)}</button>
      </span>
      <span class="diff-stats-text">
        <span class="stat-add">+${d.additions}</span>
        <span class="stat-del">-${d.deletions}</span>
      </span>
    `;
    header.querySelector('.diff-file-link').addEventListener('click', () => {
      selectFile(d.path, true);
    });
    card.appendChild(header);

    const table = document.createElement('table');
    table.className = 'diff-table';
    const tbody = document.createElement('tbody');

    if (d.hunks.length === 0) {
      const tr = document.createElement('tr');
      tr.className = 'diff-row-hunk';
      tr.innerHTML = `<td colspan="4">(empty file)</td>`;
      tbody.appendChild(tr);
    } else {
      for (const hunk of d.hunks) {
        const htr = document.createElement('tr');
        htr.className = 'diff-row-hunk';
        htr.innerHTML = `<td colspan="4">${escapeHtml(hunk.header)}</td>`;
        tbody.appendChild(htr);

        for (const line of hunk.lines) {
          const tr = document.createElement('tr');
          if (line.type === 'add') tr.className = 'diff-row-add';
          else if (line.type === 'del') tr.className = 'diff-row-del';

          const sign = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
          tr.innerHTML = `
            <td class="diff-ln">${line.oldLine ?? ''}</td>
            <td class="diff-ln">${line.newLine ?? ''}</td>
            <td class="diff-sign">${sign}</td>
            <td class="diff-code">${escapeHtml(line.text)}</td>
          `;
          tbody.appendChild(tr);
        }
      }
    }

    table.appendChild(tbody);
    card.appendChild(table);
    dom.diffBody.appendChild(card);
  }
}

function renderJsonView() {
  if (!state.lastRun) {
    dom.jsonBody.innerHTML = `
      <div class="empty-state">
        <strong>No execution recorded yet</strong>
        <span>Run a script or REPL command to inspect the exact <code>RunRequest</code> and <code>RunResponse</code> JSON payloads.</span>
      </div>
    `;
    return;
  }

  const { request, response } = state.lastRun;
  const reqStr = JSON.stringify(request, null, 2);
  const resStr = JSON.stringify(response, null, 2);
  const enc = new TextEncoder();

  dom.jsonBody.innerHTML = '';

  const reqCard = document.createElement('div');
  reqCard.className = 'output-block';
  reqCard.innerHTML = `
    <div class="output-block-header">
      <span>RunRequest JSON · ${formatBytes(enc.encode(reqStr).length)}</span>
      <button class="btn-xs copy-req-btn" type="button">Copy JSON</button>
    </div>
    <pre class="json-pre">${highlightJson(request)}</pre>
  `;
  reqCard.querySelector('.copy-req-btn').addEventListener('click', () => copyText(reqStr, 'RunRequest JSON'));

  const resCard = document.createElement('div');
  resCard.className = 'output-block';
  resCard.innerHTML = `
    <div class="output-block-header">
      <span>RunResponse JSON · ${formatBytes(enc.encode(resStr).length)}</span>
      <button class="btn-xs copy-res-btn" type="button">Copy JSON</button>
    </div>
    <pre class="json-pre">${highlightJson(response)}</pre>
  `;
  resCard.querySelector('.copy-res-btn').addEventListener('click', () => copyText(resStr, 'RunResponse JSON'));

  dom.jsonBody.append(reqCard, resCard);
}

/* ==========================================================================
   Event Wiring & Initialization
   ========================================================================== */

function bindEvents() {
  dom.modeScriptBtn.addEventListener('click', () => setMode('script'));
  dom.modeReplBtn.addEventListener('click', () => setMode('repl'));

  dom.themeToggleBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'light' ? 'dark' : 'light');
  });

  if (dom.fluidToggleBtn) {
    dom.fluidToggleBtn.addEventListener('click', () => {
      if (!fluidCtrl || !fluidCtrl.supported) return;
      if (fluidCtrl.isPaused()) {
        fluidCtrl.resume();
      } else {
        fluidCtrl.pause();
      }
      try {
        localStorage.setItem('bloodkit-fluid-paused', fluidCtrl.isPaused() ? '1' : '0');
      } catch {
        // ignore
      }
      syncFluidToggleUi();
    });
  }

  dom.telChanges.addEventListener('click', () => setOutputTab('diff'));

  document.querySelectorAll('[data-input-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setInputTab(btn.dataset.inputTab));
  });

  document.querySelectorAll('[data-output-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setOutputTab(btn.dataset.outputTab));
  });

  dom.btnRunScript.addEventListener('click', runScriptMode);
  dom.toggleApplyVfs.addEventListener('change', () => {
    state.applyVfs = dom.toggleApplyVfs.checked;
  });

  dom.btnResetVfsSide.addEventListener('click', resetVfs);
  dom.btnResetVfsMain.addEventListener('click', resetVfs);

  // Inline New File creation
  dom.btnNewFile.addEventListener('click', () => {
    dom.newFileForm.classList.remove('hidden');
    dom.newFileInput.value = '';
    dom.newFileInput.focus();
  });
  dom.btnCancelNewFile.addEventListener('click', () => {
    dom.newFileForm.classList.add('hidden');
  });
  dom.newFileInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      dom.newFileForm.classList.add('hidden');
    }
  });
  dom.newFileForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const rel = normalizeRelPath(dom.newFileInput.value);
    if (!rel) {
      showToast('Enter a valid file path (e.g. src/note.txt)');
      return;
    }
    if (!state.files.has(rel)) {
      state.files.set(rel, '');
      state.lastChangeMap.set(rel, { kind: 'created', beforeContent: '', afterContent: '' });
    }
    dom.newFileForm.classList.add('hidden');
    renderVfsTree();
    selectFile(rel, true);
    dom.fileEditor.focus();
    showToast(`Created /work/${rel}`);
  });

  // Code Editors
  bindCodeEditor(dom.scriptEditor, dom.scriptGutter, runScriptMode);
  bindCodeEditor(dom.stdinEditor, dom.stdinGutter, runScriptMode);
  dom.stdinEditor.addEventListener('input', updateStdinIndicator);

  bindCodeEditor(dom.fileEditor, dom.fileGutter, saveInspectedFile);
  dom.fileEditor.addEventListener('input', () => {
    if (!state.selectedFile || !state.files.has(state.selectedFile)) return;
    state.fileDirty = dom.fileEditor.value !== state.files.get(state.selectedFile);
    dom.btnFileSave.classList.toggle('hidden', !state.fileDirty);
    dom.btnFileRevert.classList.toggle('hidden', !state.fileDirty);
    const shortName = state.selectedFile.split('/').pop();
    dom.fileTabPill.textContent = state.fileDirty ? `${shortName} •` : shortName;
    dom.fileTabPill.classList.toggle('dirty', state.fileDirty);
  });
  dom.fileEditor.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveInspectedFile();
    }
  });

  dom.btnFileSave.addEventListener('click', saveInspectedFile);
  dom.btnFileRevert.addEventListener('click', () => {
    state.fileDirty = false;
    renderFileInspector();
  });
  dom.btnFileDelete.addEventListener('click', () => {
    if (state.selectedFile) deleteVfsFile(state.selectedFile);
  });
  dom.btnFileRestore.addEventListener('click', restoreInspectedFile);

  // Env Editor
  dom.btnAddEnv.addEventListener('click', () => {
    state.env.push({ key: '', value: '' });
    renderEnvRows();
    const inputs = dom.envRows.querySelectorAll('input');
    if (inputs.length >= 2) inputs[inputs.length - 2].focus();
  });

  // REPL Mode
  dom.replForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const cmd = dom.replInput.value;
    dom.replInput.value = '';
    executeReplCommand(cmd);
  });

  dom.replInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (state.replHistory.length === 0) return;
      if (state.replHistoryIdx === state.replHistory.length) {
        state.replDraft = dom.replInput.value;
      }
      if (state.replHistoryIdx > 0) {
        state.replHistoryIdx--;
        dom.replInput.value = state.replHistory[state.replHistoryIdx];
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (state.replHistoryIdx < state.replHistory.length - 1) {
        state.replHistoryIdx++;
        dom.replInput.value = state.replHistory[state.replHistoryIdx];
      } else if (state.replHistoryIdx === state.replHistory.length - 1) {
        state.replHistoryIdx = state.replHistory.length;
        dom.replInput.value = state.replDraft;
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      handleReplTabComplete();
    }
  });

  dom.replOutput.addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON') {
      dom.replInput.focus();
    }
  });

  dom.btnReplClear.addEventListener('click', () => {
    state.replEntries = [];
    renderReplTranscript();
    dom.replInput.focus();
  });

  dom.btnReplReset.addEventListener('click', () => {
    resetVfs();
    dom.replInput.focus();
  });

  document.querySelectorAll('[data-repl-cmd]').forEach((chip) => {
    chip.addEventListener('click', () => {
      executeReplCommand(chip.dataset.replCmd);
      dom.replInput.focus();
    });
  });
}

async function init() {
  initTheme();
  initHeroFluid();
  bindEvents();
  loadExample(EXAMPLES[0].id, false);
  renderOutputView();
  renderDiffView();
  renderJsonView();
  renderReplTranscript();

  try {
    const bk = await BloodkitWasm.load('./bloodkit.wasm');
    state.bk = bk;
    dom.btnRunScript.disabled = false;

    const { zeroImports, importCount, exportCount, byteLength, loadMs } = bk.meta;
    if (zeroImports) {
      dom.telCaps.className = 'telemetry-pill ok';
      dom.telCapsText.textContent = 'caps: [] · 0 host imports verified';
      dom.telCaps.title = `Verified via WebAssembly.Module.imports(mod).length === 0 (${exportCount} exports, loaded in ${loadMs.toFixed(1)} ms)`;
    } else {
      dom.telCaps.className = 'telemetry-pill err';
      dom.telCapsText.textContent = `${importCount} host imports detected`;
      dom.telCaps.title = `Imports: ${bk.meta.imports.join(', ')}`;
    }
    dom.telSize.textContent = formatBytes(byteLength);
    renderReplTranscript();

    // Auto-run Example #1 (Quickstart) on load so output, telemetry, VFS badges & diff are live immediately
    runScriptMode();
  } catch (err) {
    dom.telCaps.className = 'telemetry-pill err';
    dom.telCapsText.textContent = 'wasm load failed';
    dom.outputBody.innerHTML = `
      <div class="output-block stderr-block">
        <div class="output-block-header"><span>Wasm Initialization Error</span></div>
        <pre class="output-pre">${escapeHtml(err?.message || String(err))}</pre>
      </div>
    `;
  }
}

init();
