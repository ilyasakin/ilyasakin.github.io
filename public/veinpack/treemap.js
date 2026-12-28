// Interactive Squarified Treemap & Module Dependency Graph (pure vanilla SVG)

import { escapeHtml } from './highlight.js';

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(2)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Normalize metafile + source files + outputs into a unified list of module items
 * and dependency edges for both the Treemap and Module Graph.
 */
export function buildAnalyzerModel(filesMap, bundleResult) {
  const items = [];
  const edges = [];
  const meta = bundleResult?.metafile;

  const metaInputs = meta?.inputs && typeof meta.inputs === 'object' ? meta.inputs : null;
  const metaOutputs = meta?.outputs && typeof meta.outputs === 'object' ? meta.outputs : null;

  // Map module path -> emitted bytes + chunk info from metafile if available
  const emittedMap = new Map();
  if (metaOutputs) {
    for (const [outPath, outInfo] of Object.entries(metaOutputs)) {
      const inputsObj = outInfo?.inputs || {};
      const isAsync = !outInfo?.entryPoint && outPath.endsWith('.js');
      for (const [modPath, modData] of Object.entries(inputsObj)) {
        const norm = modPath.replace(/^\//, '');
        const bytesInOutput = typeof modData === 'number' ? modData : Number(modData?.bytesInOutput ?? modData?.bytes ?? 0);
        emittedMap.set(norm, {
          chunk: outPath,
          emittedBytes: (emittedMap.get(norm)?.emittedBytes || 0) + bytesInOutput,
          isAsync
        });
      }
    }
  }

  const encoder = new TextEncoder();
  const knownPaths = new Set();

  for (const [rawPath, source] of filesMap.entries()) {
    const norm = rawPath.replace(/^\//, '');
    knownPaths.add(norm);
    const rawBytes = encoder.encode(String(source ?? '')).byteLength;
    const slashPath = `/${norm}`;
    const metaIn = metaInputs?.[slashPath] || metaInputs?.[norm];
    const emitted = emittedMap.get(norm);

    const isCss = norm.endsWith('.css');
    const isJson = norm.endsWith('.json');
    const isConfig = norm === 'webpack.config.json' || norm === 'veinpack.config.json' || norm === 'package.json';

    let keptBytes;
    if (emitted) {
      keptBytes = emitted.emittedBytes;
    } else if (metaIn && typeof metaIn.keptBytes === 'number') {
      keptBytes = metaIn.keptBytes;
    } else if (isConfig) {
      keptBytes = 0;
    } else {
      // Proportional fallback if metafile lacks per-module breakdown
      const ratio =
        bundleResult?.stats?.inputBytes > 0
          ? Math.min(1, bundleResult.stats.outputBytes / bundleResult.stats.inputBytes)
          : 0.7;
      keptBytes = Math.max(1, Math.round(rawBytes * ratio));
    }

    const shakenBytes = isConfig ? 0 : Math.max(0, rawBytes - keptBytes);
    const status = isConfig
      ? 'config'
      : keptBytes === 0 && rawBytes > 0
      ? 'shaken'
      : emitted?.isAsync
      ? 'async'
      : isCss
      ? 'css'
      : isJson
      ? 'json'
      : 'kept';

    items.push({
      path: norm,
      rawBytes,
      keptBytes,
      shakenBytes,
      chunk: emitted?.chunk || (isCss ? 'main.css' : 'main.js'),
      status
    });

    // Extract edges from metafile or lightweight static scan
    if (metaIn && Array.isArray(metaIn.imports)) {
      for (const imp of metaIn.imports) {
        const target = String(imp.path || imp).replace(/^\//, '');
        edges.push({
          from: norm,
          to: target,
          kind: imp.kind === 'dynamic-import' || imp.dynamic ? 'dynamic' : 'static'
        });
      }
    } else if (!isJson && !isCss) {
      extractQuickEdges(norm, source, filesMap, edges);
    }
  }

  // Filter edges to known nodes and detect cycles
  const validEdges = edges.filter((e) => knownPaths.has(e.to) && e.from !== e.to);
  const pairSet = new Set(validEdges.map((e) => `${e.from}=>${e.to}`));
  for (const e of validEdges) {
    if (pairSet.has(`${e.to}=>${e.from}`)) {
      e.circular = true;
    }
  }

  const totalRaw = items.reduce((s, m) => s + (m.status === 'config' ? 0 : m.rawBytes), 0);
  const totalKept = bundleResult?.stats?.outputBytes ?? items.reduce((s, m) => s + m.keptBytes, 0);
  const totalShaken =
    bundleResult?.stats?.treeShakenBytes > 0
      ? bundleResult.stats.treeShakenBytes
      : Math.max(0, totalRaw - totalKept);

  return { items: items.filter((m) => m.status !== 'config'), edges: validEdges, totalRaw, totalKept, totalShaken };
}

function extractQuickEdges(fromPath, source, filesMap, edges) {
  const dir = fromPath.includes('/') ? fromPath.slice(0, fromPath.lastIndexOf('/')) : '';
  const staticRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;
  const dynRe = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

  let m;
  while ((m = staticRe.exec(source)) !== null) {
    const spec = m[1] || m[2];
    const resolved = resolveLocalSpec(dir, spec, filesMap);
    if (resolved) edges.push({ from: fromPath, to: resolved, kind: 'static' });
  }
  while ((m = dynRe.exec(source)) !== null) {
    const resolved = resolveLocalSpec(dir, m[1], filesMap);
    if (resolved) edges.push({ from: fromPath, to: resolved, kind: 'dynamic' });
  }
}

function resolveLocalSpec(dir, spec, filesMap) {
  if (!spec) return null;
  let base;
  if (spec.startsWith('.')) {
    const parts = (dir ? dir.split('/') : []).concat(spec.split('/'));
    const stack = [];
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') stack.pop();
      else stack.push(p);
    }
    base = stack.join('/');
  } else {
    base = `node_modules/${spec}`;
  }
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '/index.ts', '/index.tsx', '/index.js'];
  for (const ext of exts) {
    const candidate = base + ext;
    if (filesMap.has(candidate)) return candidate;
  }
  return null;
}

/**
 * Render the kept vs tree-shaken summary bar.
 */
export function renderShakenSummaryBar(container, model) {
  const total = Math.max(1, model.totalRaw);
  const keptPct = Math.min(100, Math.round((model.totalKept / total) * 1000) / 10);
  const savedPct = Math.max(0, Math.round((model.totalShaken / total) * 1000) / 10);

  container.innerHTML = `
    <div class="shaken-bar-meta">
      <span>
        <strong>${model.items.length}</strong> modules &bull;
        Kept: <strong class="metric-crimson">${formatBytes(model.totalKept)}</strong> (${keptPct}%)
      </span>
      <span>
        Tree-Shaken / Saved: <strong class="metric-emerald">${formatBytes(model.totalShaken)}</strong> (${savedPct}%)
      </span>
    </div>
    <div class="shaken-bar-track" aria-label="Kept vs Tree-Shaken ratio">
      <div class="shaken-bar-kept" style="width:${keptPct}%"></div>
      <div class="shaken-bar-pruned" style="width:${Math.min(100 - keptPct, savedPct)}%"></div>
    </div>
  `;
}

/**
 * Squarified treemap layout algorithm (Bruls et al.)
 */
function layoutSquarified(nodes, x, y, w, h) {
  const rects = [];
  const totalVal = nodes.reduce((s, n) => s + n.weight, 0);
  if (totalVal <= 0 || w <= 0 || h <= 0) return rects;

  const scale = (w * h) / totalVal;
  const scaled = nodes
    .filter((n) => n.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map((n) => ({ ...n, area: n.weight * scale }));

  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;
  let idx = 0;

  while (idx < scaled.length) {
    const shortSide = Math.min(rw, rh);
    if (shortSide <= 0) break;

    let row = [scaled[idx++]];
    let rowArea = row[0].area;

    while (idx < scaled.length) {
      const next = scaled[idx];
      const currWorst = worstRatio(row, rowArea, shortSide);
      const nextWorst = worstRatio([...row, next], rowArea + next.area, shortSide);
      if (nextWorst <= currWorst) {
        row.push(next);
        rowArea += next.area;
        idx++;
      } else {
        break;
      }
    }

    const verticalSplit = rw >= rh;
    if (verticalSplit) {
      const colW = rowArea / rh;
      let cy = ry;
      for (const item of row) {
        const ih = item.area / colW;
        rects.push({ ...item, x: rx, y: cy, w: colW, h: ih });
        cy += ih;
      }
      rx += colW;
      rw -= colW;
    } else {
      const rowH = rowArea / rw;
      let cx = rx;
      for (const item of row) {
        const iw = item.area / rowH;
        rects.push({ ...item, x: cx, y: ry, w: iw, h: rowH });
        cx += iw;
      }
      ry += rowH;
      rh -= rowH;
    }
  }

  return rects;
}

function worstRatio(row, areaSum, side) {
  if (row.length === 0 || areaSum <= 0 || side <= 0) return Infinity;
  let minA = Infinity;
  let maxA = 0;
  for (const r of row) {
    if (r.area < minA) minA = r.area;
    if (r.area > maxA) maxA = r.area;
  }
  const s2 = side * side;
  const a2 = areaSum * areaSum;
  return Math.max((s2 * maxA) / a2, a2 / (s2 * minA));
}

function colorForStatus(status, index) {
  if (status === 'shaken') return { fill: '#232331', stroke: '#64748b', dash: '4 3' };
  if (status === 'async') return { fill: '#78350f', stroke: '#f59e0b', dash: '' };
  if (status === 'css') return { fill: '#701a45', stroke: '#ec4899', dash: '' };
  if (status === 'json') return { fill: '#064e3b', stroke: '#10b981', dash: '' };
  const palette = ['#7f1d1d', '#991b1b', '#6b1620', '#581520', '#881337'];
  return { fill: palette[index % palette.length], stroke: '#ef4444', dash: '' };
}

/**
 * Render interactive SVG Treemap into `stageEl`.
 */
export function renderTreemap(stageEl, tooltipEl, model, onSelectFile) {
  const width = Math.max(520, stageEl.clientWidth || 640);
  const height = Math.max(360, stageEl.clientHeight || 400);

  // If > 80 modules (e.g. 500-module benchmark), group leaves by directory while keeping top items clickable
  let treemapNodes = model.items.map((m) => ({
    ...m,
    label: m.path.split('/').pop(),
    weight: Math.max(m.rawBytes, m.keptBytes, 24)
  }));

  if (treemapNodes.length > 80) {
    const groups = new Map();
    for (const n of treemapNodes) {
      const folder = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : '(root)';
      const bucket = n.path.startsWith('src/leaves/')
        ? `src/leaves/group_${Math.floor(parseInt(n.label.replace(/\D/g, '') || '0', 10) / 40)}`
        : folder;
      if (!groups.has(bucket)) {
        groups.set(bucket, {
          path: n.path,
          groupName: bucket,
          count: 0,
          rawBytes: 0,
          keptBytes: 0,
          shakenBytes: 0,
          status: n.status,
          chunk: n.chunk
        });
      }
      const g = groups.get(bucket);
      g.count++;
      g.rawBytes += n.rawBytes;
      g.keptBytes += n.keptBytes;
      g.shakenBytes += n.shakenBytes;
    }
    treemapNodes = Array.from(groups.values()).map((g) => ({
      ...g,
      label: `${g.groupName} (${g.count})`,
      weight: Math.max(g.rawBytes, 100)
    }));
  }

  const rects = layoutSquarified(treemapNodes, 4, 4, width - 8, height - 8);

  const svgParts = [
    `<svg class="analyzer-svg" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" data-view="treemap" data-rect-count="${rects.length}">`
  ];

  rects.forEach((r, idx) => {
    const col = colorForStatus(r.status, idx);
    const pad = 2;
    const rx = r.x + pad;
    const ry = r.y + pad;
    const rw = Math.max(2, r.w - pad * 2);
    const rh = Math.max(2, r.h - pad * 2);

    const showTitle = rw > 56 && rh > 26;
    const showSize = rw > 62 && rh > 42;
    const shortName = r.label.length > Math.floor(rw / 7) ? r.label.slice(0, Math.max(4, Math.floor(rw / 7) - 1)) + '…' : r.label;

    svgParts.push(
      `<g class="treemap-node" data-idx="${idx}">` +
        `<rect class="treemap-rect" x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="4" fill="${col.fill}" stroke="${col.stroke}" stroke-width="1" ${col.dash ? `stroke-dasharray="${col.dash}"` : ''} />` +
        (showTitle
          ? `<text x="${(rx + 6).toFixed(1)}" y="${(ry + 16).toFixed(1)}" fill="#f8fafc" font-size="11" font-family="ui-monospace, monospace" font-weight="600" pointer-events="none">${escapeHtml(shortName)}</text>`
          : '') +
        (showSize
          ? `<text x="${(rx + 6).toFixed(1)}" y="${(ry + 31).toFixed(1)}" fill="#cbd5e1" font-size="10" font-family="ui-monospace, monospace" pointer-events="none">${formatBytes(r.keptBytes)} / ${formatBytes(r.rawBytes)}</text>`
          : '') +
      `</g>`
    );
  });

  svgParts.push('</svg>');
  stageEl.innerHTML = svgParts.join('');

  bindAnalyzerInteractions(stageEl, tooltipEl, rects, onSelectFile);
}

/**
 * Render interactive SVG Module Dependency Graph (layered DAG).
 */
export function renderModuleGraph(stageEl, tooltipEl, model, entryPath, onSelectFile) {
  const width = Math.max(560, stageEl.clientWidth || 640);
  const height = Math.max(380, stageEl.clientHeight || 420);

  // Cap displayed nodes cleanly for 500-module view (show entry + hubs + sample leaves)
  let nodes = model.items;
  let truncatedNote = '';
  if (nodes.length > 55) {
    const entryNorm = (entryPath || '').replace(/^\//, '');
    const priority = nodes.filter(
      (n) => n.path === entryNorm || n.path.includes('/domains/') || n.path.includes('/features/') || n.path.includes('/styles/')
    );
    const leaves = nodes.filter((n) => !priority.includes(n)).slice(0, 14);
    nodes = [...priority, ...leaves];
    truncatedNote = `Showing ${nodes.length} structural modules (entry, hubs, features & sample leaves) of ${model.items.length} total`;
  }

  const nodeSet = new Set(nodes.map((n) => n.path));
  const edges = model.edges.filter((e) => nodeSet.has(e.from) && nodeSet.has(e.to));

  // BFS depth from entry
  const depthMap = new Map();
  const entryNorm = (entryPath || nodes[0]?.path || '').replace(/^\//, '');
  if (nodeSet.has(entryNorm)) {
    depthMap.set(entryNorm, 0);
    const queue = [entryNorm];
    while (queue.length > 0) {
      const cur = queue.shift();
      const d = depthMap.get(cur);
      for (const e of edges) {
        if (e.from === cur && !depthMap.has(e.to)) {
          depthMap.set(e.to, d + 1);
          queue.push(e.to);
        }
      }
    }
  }
  for (const n of nodes) {
    if (!depthMap.has(n.path)) depthMap.set(n.path, 2);
  }

  const layers = new Map();
  for (const n of nodes) {
    const d = depthMap.get(n.path);
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d).push(n);
  }

  const sortedDepths = Array.from(layers.keys()).sort((a, b) => a - b);
  const layerCount = Math.max(1, sortedDepths.length);
  const posMap = new Map();
  const positionedNodes = [];

  sortedDepths.forEach((d, li) => {
    const group = layers.get(d);
    const x = 70 + (li / Math.max(1, layerCount - 1)) * (width - 170);
    const stepY = (height - 70) / Math.max(1, group.length);
    group.forEach((n, ni) => {
      const y = 42 + stepY * ni + stepY / 2;
      const item = { ...n, x, y, label: n.path.split('/').pop() };
      posMap.set(n.path, item);
      positionedNodes.push(item);
    });
  });

  const svgParts = [
    `<svg class="analyzer-svg" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" data-view="graph" data-node-count="${positionedNodes.length}">`,
    `<defs>`,
    `  <marker id="arrow-static" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b"/></marker>`,
    `  <marker id="arrow-dyn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b"/></marker>`,
    `</defs>`
  ];

  // Edges
  for (const e of edges) {
    const a = posMap.get(e.from);
    const b = posMap.get(e.to);
    if (!a || !b) continue;
    const isDyn = e.kind === 'dynamic';
    const stroke = e.circular ? '#fbbf24' : isDyn ? '#f59e0b' : '#475569';
    const dash = isDyn ? '5 4' : e.circular ? '3 3' : '';
    const midX = (a.x + b.x) / 2;
    const curveY = e.circular ? (a.y + b.y) / 2 - 22 : (a.y + b.y) / 2;
    svgParts.push(
      `<path d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${midX.toFixed(1)} ${curveY.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${isDyn || e.circular ? 1.6 : 1.1}" opacity="0.72" ${dash ? `stroke-dasharray="${dash}"` : ''} marker-end="url(#${isDyn ? 'arrow-dyn' : 'arrow-static'})" />`
    );
  }

  // Nodes
  positionedNodes.forEach((n, idx) => {
    const col = colorForStatus(n.status, idx);
    const r = Math.min(18, Math.max(8, 7 + Math.log2(Math.max(16, n.rawBytes)) * 0.9));
    svgParts.push(
      `<g class="treemap-node" data-idx="${idx}" style="cursor:pointer">` +
        `<circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${col.fill}" stroke="${col.stroke}" stroke-width="1.6" ${col.dash ? `stroke-dasharray="${col.dash}"` : ''} />` +
        `<text x="${(n.x + r + 5).toFixed(1)}" y="${(n.y + 4).toFixed(1)}" fill="#e2e8f0" font-size="10.5" font-family="ui-monospace, monospace">${escapeHtml(n.label)}</text>` +
      `</g>`
    );
  });

  if (truncatedNote) {
    svgParts.push(
      `<text x="12" y="${height - 10}" fill="#94a3b8" font-size="10.5" font-family="ui-monospace, monospace">${escapeHtml(truncatedNote)}</text>`
    );
  }

  svgParts.push('</svg>');
  stageEl.innerHTML = svgParts.join('');

  bindAnalyzerInteractions(stageEl, tooltipEl, positionedNodes, onSelectFile);
}

function bindAnalyzerInteractions(stageEl, tooltipEl, items, onSelectFile) {
  const nodes = stageEl.querySelectorAll('.treemap-node');
  nodes.forEach((el) => {
    const idx = Number(el.getAttribute('data-idx'));
    const item = items[idx];
    if (!item) return;

    el.addEventListener('mouseenter', (ev) => {
      tooltipEl.hidden = false;
      tooltipEl.innerHTML = `
        <div class="mono" style="font-weight:700;color:#fff;margin-bottom:4px">${escapeHtml(item.groupName || item.path)}</div>
        <div>Chunk: <span class="mono" style="color:#f87171">${escapeHtml(item.chunk)}</span></div>
        <div>Raw: <span class="mono">${formatBytes(item.rawBytes)}</span> &bull; Kept: <span class="mono" style="color:#34d399">${formatBytes(item.keptBytes)}</span></div>
        <div>Tree-Shaken: <span class="mono" style="color:#fbbf24">${formatBytes(item.shakenBytes)}</span></div>
      `;
      positionTooltip(tooltipEl, ev);
    });
    el.addEventListener('mousemove', (ev) => positionTooltip(tooltipEl, ev));
    el.addEventListener('mouseleave', () => {
      tooltipEl.hidden = true;
    });
    el.addEventListener('click', () => {
      if (typeof onSelectFile === 'function' && item.path) {
        onSelectFile(item.path);
      }
    });
  });
}

function positionTooltip(tooltipEl, ev) {
  const x = Math.min(window.innerWidth - 290, ev.clientX + 14);
  const y = Math.min(window.innerHeight - 120, ev.clientY + 14);
  tooltipEl.style.left = `${x}px`;
  tooltipEl.style.top = `${y}px`;
}
