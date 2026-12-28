// Source Map v3 Inspector + pure vanilla Base64-VLQ decoder (zero dependencies)

import { escapeHtml, highlightCode } from './highlight.js';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}

/**
 * Decode a Source Map v3 VLQ mappings string into structured rows.
 * Caps decoded rows at `maxRows` for instant UI rendering.
 */
export function decodeSourceMapVLQ(mapObj, maxRows = 400) {
  const mappingsStr = typeof mapObj?.mappings === 'string' ? mapObj.mappings : '';
  const sources = Array.isArray(mapObj?.sources) ? mapObj.sources : [];
  const names = Array.isArray(mapObj?.names) ? mapObj.names : [];

  const rows = [];
  let totalSegments = 0;
  let genLine = 1;
  let genCol = 0;
  let srcIdx = 0;
  let origLine = 0;
  let origCol = 0;
  let nameIdx = 0;

  let i = 0;
  const len = mappingsStr.length;

  while (i < len) {
    const ch = mappingsStr.charCodeAt(i);
    if (ch === 59) { // ';'
      genLine++;
      genCol = 0;
      i++;
      continue;
    }
    if (ch === 44) { // ','
      i++;
      continue;
    }

    const fields = [];
    while (i < len) {
      const c = mappingsStr.charCodeAt(i);
      if (c === 44 || c === 59) break;
      const decoded = decodeVLQField(mappingsStr, i);
      if (!decoded) {
        i++;
        break;
      }
      fields.push(decoded.value);
      i = decoded.next;
    }

    if (fields.length === 0) continue;
    totalSegments++;

    genCol += fields[0];
    let source = null;
    let mappedOrigLine = null;
    let mappedOrigCol = null;
    let name = null;

    if (fields.length >= 4) {
      srcIdx += fields[1];
      origLine += fields[2];
      origCol += fields[3];
      source = sources[srcIdx] ?? `#${srcIdx}`;
      mappedOrigLine = origLine + 1;
      mappedOrigCol = origCol;
      if (fields.length >= 5) {
        nameIdx += fields[4];
        name = names[nameIdx] ?? null;
      }
    }

    if (rows.length < maxRows) {
      rows.push({
        genLine,
        genCol,
        source,
        origLine: mappedOrigLine,
        origCol: mappedOrigCol,
        name
      });
    }
  }

  return { rows, totalSegments, totalLines: genLine };
}

function decodeVLQField(str, start) {
  let result = 0;
  let shift = 0;
  let i = start;
  const len = str.length;

  while (i < len) {
    const code = str.charCodeAt(i);
    if (code >= 128) return null;
    const digit = B64_LOOKUP[code];
    if (digit < 0) return null;
    i++;
    const continuation = (digit & 32) !== 0;
    result += (digit & 31) << shift;
    shift += 5;
    if (!continuation) {
      const isNeg = (result & 1) === 1;
      const value = isNeg ? -(result >> 1) : (result >> 1);
      return { value, next: i };
    }
  }
  return null;
}

/**
 * Extract inline base64 source map from JS content if present.
 */
export function extractInlineSourceMap(jsContent) {
  const marker = '//# sourceMappingURL=data:application/json;base64,';
  const idx = jsContent.lastIndexOf(marker);
  if (idx === -1) return null;
  const b64 = jsContent.slice(idx + marker.length).trim().split(/\s/)[0];
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Render the Source Map inspector panel (VLQ table or formatted JSON).
 */
export function renderSourceMapPanel(container, mapJsonText, viewMode = 'vlq') {
  if (!mapJsonText) {
    container.innerHTML = `<div class="empty-state">No Source Map emitted. Enable <code>source-map</code> or <code>inline-source-map</code> in the options bar.</div>`;
    return;
  }

  let mapObj = null;
  try {
    mapObj = JSON.parse(mapJsonText);
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Invalid Source Map JSON: ${escapeHtml(err.message)}</div>`;
    return;
  }

  if (viewMode === 'json') {
    const pretty = JSON.stringify(mapObj, null, 2);
    container.innerHTML = `<pre class="code-viewer mono"><code>${highlightCode(pretty, 'json')}</code></pre>`;
    return;
  }

  const decoded = decodeSourceMapVLQ(mapObj, 350);
  const sourcesCount = Array.isArray(mapObj.sources) ? mapObj.sources.length : 0;
  const namesCount = Array.isArray(mapObj.names) ? mapObj.names.length : 0;
  const hasContent = Array.isArray(mapObj.sourcesContent) && mapObj.sourcesContent.length > 0;

  const summaryHtml = `
    <div class="sm-summary-grid">
      <div class="sm-stat-card">
        <div class="sm-stat-label">VERSION</div>
        <div class="sm-stat-val">v${escapeHtml(mapObj.version ?? 3)}</div>
      </div>
      <div class="sm-stat-card">
        <div class="sm-stat-label">SOURCES</div>
        <div class="sm-stat-val">${sourcesCount}</div>
      </div>
      <div class="sm-stat-card">
        <div class="sm-stat-label">VLQ SEGMENTS</div>
        <div class="sm-stat-val">${decoded.totalSegments.toLocaleString()}</div>
      </div>
      <div class="sm-stat-card">
        <div class="sm-stat-label">NAMES</div>
        <div class="sm-stat-val">${namesCount}</div>
      </div>
      <div class="sm-stat-card">
        <div class="sm-stat-label">SOURCES CONTENT</div>
        <div class="sm-stat-val">${hasContent ? 'Embedded' : 'External'}</div>
      </div>
    </div>
  `;

  if (decoded.rows.length === 0) {
    container.innerHTML = `${summaryHtml}<div class="empty-state">Source map contains 0 VLQ segments.</div>`;
    return;
  }

  const rowsHtml = decoded.rows
    .map(
      (r) => `
      <tr>
        <td>${r.genLine}:${r.genCol}</td>
        <td class="vlq-arrow">&rarr;</td>
        <td>${r.source ? escapeHtml(r.source) : '<span class="muted">(unmapped)</span>'}</td>
        <td>${r.origLine != null ? `${r.origLine}:${r.origCol}` : '—'}</td>
        <td>${r.name ? `<code>${escapeHtml(r.name)}</code>` : '<span class="muted">—</span>'}</td>
      </tr>`
    )
    .join('');

  const noteHtml =
    decoded.totalSegments > decoded.rows.length
      ? `<div class="tree-truncation-note">Showing first ${decoded.rows.length} of ${decoded.totalSegments.toLocaleString()} decoded VLQ segments. Switch to <strong>Raw v3 JSON</strong> to inspect full map.</div>`
      : '';

  container.innerHTML = `
    ${summaryHtml}
    <table class="vlq-table" data-vlq-count="${decoded.totalSegments}">
      <thead>
        <tr>
          <th>Generated (L:C)</th>
          <th></th>
          <th>Original Source</th>
          <th>Original (L:C)</th>
          <th>Symbol Name</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${noteHtml}
  `;
}
