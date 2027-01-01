// Live Sandboxed Preview & Console Executor
// Executes veinpack-emitted JS & CSS inside <iframe sandbox="allow-scripts"> safely,
// supporting multi-chunk bundles and dynamic async chunk loading without external network access.

let nextRunId = 1;

/**
 * Safely escape script content so `</script>` inside bundled code never breaks srcdoc HTML.
 */
function escapeForInlineScript(code) {
  return String(code ?? '').replace(/<\/(script)/gi, '<\\/$1');
}

function escapeForStyleTag(css) {
  return String(css ?? '').replace(/<\/(style)/gi, '<\\/$1');
}

function escapeAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Build an isolated HTML srcdoc document containing:
 * - Emitted CSS chunks injected into <style> tags
 * - Console & error bridge posting structured events back to parent window
 * - Virtual chunk registry + dynamic script/chunk loader interceptor so splitChunks &
 *   dynamic import() async chunks resolve instantaneously in-memory inside the sandbox!
 */
export function buildSandboxSrcdoc(bundleResult, runId) {
  const jsOutputs = bundleResult?.jsOutputs || [];
  const cssOutputs = bundleResult?.cssOutputs || [];

  // Separate entry/initial chunks vs async/lazy chunks
  const entryChunks = jsOutputs.filter((f) => f.isEntry);
  const nonEntryChunks = jsOutputs.filter((f) => !f.isEntry);

  // If no chunk is explicitly flagged isEntry, treat main.js or first JS chunk as entry
  let bootChunks = entryChunks;
  if (bootChunks.length === 0 && jsOutputs.length > 0) {
    const main = jsOutputs.find((f) => /(^|\/)main(\.[^/]+)?\.js$/.test(f.path)) || jsOutputs[0];
    bootChunks = [main];
  }

  // Virtual chunk map keyed by multiple path aliases (`foo.js`, `./foo.js`, `/foo.js`, basename)
  const chunkRegistry = {};
  for (const file of jsOutputs) {
    const clean = file.path.replace(/^\.?\//, '');
    const base = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
    chunkRegistry[clean] = file.content || '';
    chunkRegistry[`./${clean}`] = file.content || '';
    chunkRegistry[`/${clean}`] = file.content || '';
    chunkRegistry[base] = file.content || '';
  }

  // Detect shared non-async vendor/common chunks that might be referenced synchronously before entry
  // Async chunks generally have contenthash or feature names; we still keep ALL chunks in chunkRegistry
  // and intercept script injection / fetch / dynamic import()!
  const styleTags = cssOutputs
    .map((f) => `<style data-veinpack-css="${escapeAttr(f.path)}">\n${escapeForStyleTag(f.content)}\n</style>`)
    .join('\n');

  // Rewrite ES static/dynamic relative imports to virtual blob URLs if output uses native ESM import('./chunk.js')
  const registryJson = escapeForInlineScript(JSON.stringify(chunkRegistry));
  const bootPathsJson = escapeForInlineScript(JSON.stringify(bootChunks.map((f) => f.path.replace(/^\.?\//, ''))));
  const nonEntryPathsJson = escapeForInlineScript(JSON.stringify(nonEntryChunks.map((f) => f.path.replace(/^\.?\//, ''))));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; connect-src 'none'; img-src data: blob:;" />
  <style>
    :root { color-scheme: dark; }
    html, body {
      margin: 0;
      padding: 14px;
      width: 100%;
      min-height: 100%;
      background: #0b0b11;
      color: #e2e8f0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
    }
    * { box-sizing: border-box; }
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: #0b0b11; }
    ::-webkit-scrollbar-thumb { background: #272736; border-radius: 4px; }
  </style>
  ${styleTags}
</head>
<body>
  <div id="root"></div>
  <script>
    (function () {
      const RUN_ID = ${Number(runId)};
      const CHUNKS = Object.assign(Object.create(null), ${registryJson});
      const hasOwn = Object.prototype.hasOwnProperty;
      const BOOT_PATHS = ${bootPathsJson};
      const NON_ENTRY_PATHS = ${nonEntryPathsJson};
      const startTime = performance.now();

      function send(kind, payload) {
        try {
          window.parent.postMessage({ type: 'vp-sandbox', runId: RUN_ID, kind, payload }, '*');
        } catch (_) {}
      }

      function serializeArg(arg) {
        if (typeof arg === 'string') return arg;
        if (arg instanceof Error) return arg.stack || arg.message || String(arg);
        try {
          return JSON.stringify(arg);
        } catch (_) {
          return String(arg);
        }
      }

      ['log', 'info', 'warn', 'error'].forEach((level) => {
        const orig = console[level];
        console[level] = function (...args) {
          send('console', {
            level,
            text: args.map(serializeArg).join(' '),
            ms: +(performance.now() - startTime).toFixed(2)
          });
          if (orig) orig.apply(console, args);
        };
      });

      window.addEventListener('error', (ev) => {
        send('console', {
          level: 'error',
          text: ev.message || String(ev.error || 'Uncaught error'),
          ms: +(performance.now() - startTime).toFixed(2)
        });
      });

      window.addEventListener('unhandledrejection', (ev) => {
        send('console', {
          level: 'error',
          text: 'UnhandledPromiseRejection: ' + serializeArg(ev.reason),
          ms: +(performance.now() - startTime).toFixed(2)
        });
      });

      function lookupVirtualChunk(url) {
        if (!url) return null;
        const clean = String(url).replace(/^https?:\\/\\/[^/]+/, '').replace(/^\\.\\//, '').replace(/^\\//, '');
        if (hasOwn.call(CHUNKS, clean)) return CHUNKS[clean];
        const base = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
        if (hasOwn.call(CHUNKS, base)) return CHUNKS[base];
        return null;
      }

      // Intercept dynamic <script src="..."> injection used by Webpack / veinpack async chunk loaders
      const origAppendChild = Node.prototype.appendChild;
      const origInsertBefore = Node.prototype.insertBefore;
      function interceptScriptNode(node, fallbackFn) {
        if (node && node.tagName === 'SCRIPT' && node.getAttribute && node.getAttribute('src')) {
          const src = node.getAttribute('src');
          const code = lookupVirtualChunk(src);
          if (code !== null) {
            setTimeout(() => {
              try {
                (0, eval)(code);
                if (typeof node.onload === 'function') node.onload(new Event('load'));
                node.dispatchEvent(new Event('load'));
              } catch (err) {
                console.error('Chunk eval error (' + src + '):', err);
                if (typeof node.onerror === 'function') node.onerror(err);
              }
            }, 0);
            return node;
          }
        }
        return fallbackFn();
      }

      Node.prototype.appendChild = function (node) {
        return interceptScriptNode(node, () => origAppendChild.call(this, node));
      };
      Node.prototype.insertBefore = function (node, ref) {
        return interceptScriptNode(node, () => origInsertBefore.call(this, node, ref));
      };

      // Intercept fetch() for virtual emitted assets/chunks — strictly block outbound network
      window.fetch = function (input) {
        const url = typeof input === 'string' ? input : (input && input.url);
        const code = lookupVirtualChunk(url);
        if (code !== null) {
          return Promise.resolve(new Response(code, { status: 200, headers: { 'Content-Type': 'application/javascript' } }));
        }
        return Promise.reject(new Error('Outbound network disabled in sandbox: ' + url));
      };

      // Expose virtual chunk table for __vp_load__ runtimes if checked
      window.__VEINPACK_VIRTUAL_CHUNKS__ = CHUNKS;

      // Rewrite relative ESM imports inside virtual chunks to Blob URLs if bundle emitted ESM chunks
      const blobUrls = new Map();
      function toBlobUrl(path) {
        const clean = path.replace(/^\\.\\//, '').replace(/^\\//, '');
        if (blobUrls.has(clean)) return blobUrls.get(clean);
        let code = CHUNKS[clean] || '';
        // Rewrite static & dynamic relative imports pointing to emitted virtual chunks
        code = code.replace(/(from\\s*|import\\s*\\(\\s*|import\\s+)(['"])(\\.\\/?[^'"]+\\.m?js)\\2/g, (full, prefix, q, rel) => {
          const target = rel.replace(/^\\.\\//, '').replace(/^\\//, '');
          if (hasOwn.call(CHUNKS, target)) {
            return prefix + q + toBlobUrl(target) + q;
          }
          return full;
        });
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        blobUrls.set(clean, url);
        return url;
      }

      async function executeBundle() {
        try {
          for (const entryPath of BOOT_PATHS) {
            const code = CHUNKS[entryPath] || '';
            const looksLikeEsm = /^\\s*(import|export)\\b/m.test(code) || /\\bimport\\s*\\(\\s*['"]\\.\\//.test(code);
            const looksLikeCjs = !looksLikeEsm && /\\b(?:module\\.exports|exports\\.)/.test(code);
            if (looksLikeEsm) {
              const url = toBlobUrl(entryPath);
              await import(url);
            } else if (looksLikeCjs) {
              const cjsMod = { exports: {} };
              const cjsFn = new Function('exports', 'module', 'require', code);
              cjsFn(cjsMod.exports, cjsMod, (id) => {
                const chunkCode = lookupVirtualChunk(id);
                if (chunkCode !== null) {
                  const sub = { exports: {} };
                  new Function('exports', 'module', 'require', chunkCode)(sub.exports, sub, () => ({}));
                  return sub.exports;
                }
                throw new Error('Dynamic require not supported in browser sandbox: ' + id);
              });
            } else {
              (0, eval)(code);
            }
          }
          // Give microtasks & async chunks a moment to settle, then report DOM summary
          setTimeout(() => {
            const rootEl = document.getElementById('root');
            send('done', {
              elapsedMs: +(performance.now() - startTime).toFixed(2),
              domText: rootEl ? rootEl.innerText.trim().slice(0, 600) : '',
              domHtmlLen: rootEl ? rootEl.innerHTML.length : 0
            });
          }, 80);
        } catch (err) {
          console.error(err);
          send('done', {
            elapsedMs: +(performance.now() - startTime).toFixed(2),
            error: err ? (err.message || String(err)) : 'Execution failed',
            domText: ''
          });
        }
      }

      executeBundle();
    })();
  </script>
</body>
</html>`;
}

export class SandboxRunner {
  constructor(iframeEl, onLog, onDone) {
    this.iframeEl = iframeEl;
    this.onLog = onLog;
    this.onDone = onDone;
    this.activeRunId = 0;
    this.pendingExec = null;
    this.logs = [];
    this.lastDone = null;

    window.addEventListener('message', (ev) => {
      if (ev.source !== this.iframeEl.contentWindow) return;
      const msg = ev.data;
      if (!msg) return;

      if (msg.type === 'vp-sandbox-ready' && msg.runId === this.activeRunId && this.pendingExec) {
        const payload = this.pendingExec;
        this.pendingExec = null;
        try {
          this.iframeEl.contentWindow.postMessage(payload, '*');
        } catch (_) {}
        return;
      }

      if (msg.type !== 'vp-sandbox' || msg.runId !== this.activeRunId) return;

      if (msg.kind === 'console') {
        this.logs.push(msg.payload);
        if (typeof this.onLog === 'function') this.onLog(msg.payload, this.logs);
      } else if (msg.kind === 'done') {
        this.lastDone = msg.payload;
        if (typeof this.onDone === 'function') this.onDone(msg.payload, this.logs);
      }
    });
  }

  run(bundleResult) {
    const runId = nextRunId++;
    this.activeRunId = runId;
    this.logs = [];
    this.lastDone = null;

    const jsOutputs = bundleResult?.jsOutputs || [];
    const cssOutputs = (bundleResult?.cssOutputs || []).map((f) => ({
      path: f.path,
      content: f.content || ''
    }));

    let bootChunks = jsOutputs.filter((f) => f.isEntry);
    if (bootChunks.length === 0 && jsOutputs.length > 0) {
      const main = jsOutputs.find((f) => /(^|\/)main(\.[^/]+)?\.js$/.test(f.path)) || jsOutputs[0];
      bootChunks = [main];
    }

    const chunkRegistry = {};
    for (const file of jsOutputs) {
      const clean = file.path.replace(/^\.?\//, '');
      const base = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
      chunkRegistry[clean] = file.content || '';
      chunkRegistry[`./${clean}`] = file.content || '';
      chunkRegistry[`/${clean}`] = file.content || '';
      chunkRegistry[base] = file.content || '';
    }

    this.pendingExec = {
      type: 'vp-sandbox-exec',
      runId,
      chunkRegistry,
      bootPaths: bootChunks.map((f) => f.path.replace(/^\.?\//, '')),
      cssOutputs
    };

    // Load dedicated isolated sandbox frame (opaque null origin under sandbox="allow-scripts",
    // independent strict CSP so host index.html never needs 'unsafe-inline' or 'unsafe-eval'!)
    this.iframeEl.removeAttribute('srcdoc');
    this.iframeEl.src = `sandbox-frame.html?run=${runId}`;
    return runId;
  }

  clear() {
    this.logs = [];
  }
}
