/**
 * Pure JavaScript line-by-line unified diff engine for bloodkit ChangeSet inspection.
 * Zero external dependencies.
 */

export function splitLines(text) {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/**
 * Computes raw line edit operations between two arrays of lines.
 * Uses exact LCS DP for moderate inputs and falls back to prefix/suffix trimming
 * for very large files so the browser stays responsive.
 */
function computeLineOps(oldLines, newLines) {
  const m = oldLines.length;
  const n = newLines.length;

  // Trim common prefix & suffix first for speed
  let start = 0;
  while (start < m && start < n && oldLines[start] === newLines[start]) {
    start++;
  }
  let endOld = m - 1;
  let endNew = n - 1;
  while (endOld >= start && endNew >= start && oldLines[endOld] === newLines[endNew]) {
    endOld--;
    endNew--;
  }

  const ops = [];
  for (let i = 0; i < start; i++) {
    ops.push({ type: 'context', oldLine: i + 1, newLine: i + 1, text: oldLines[i] });
  }

  const midOld = oldLines.slice(start, endOld + 1);
  const midNew = newLines.slice(start, endNew + 1);
  const aLen = midOld.length;
  const bLen = midNew.length;

  if (aLen === 0) {
    for (let j = 0; j < bLen; j++) {
      ops.push({ type: 'add', oldLine: null, newLine: start + j + 1, text: midNew[j] });
    }
  } else if (bLen === 0) {
    for (let i = 0; i < aLen; i++) {
      ops.push({ type: 'del', oldLine: start + i + 1, newLine: null, text: midOld[i] });
    }
  } else if (aLen * bLen <= 250000) {
    // Exact LCS table
    const stride = bLen + 1;
    const dp = new Uint32Array((aLen + 1) * stride);
    for (let i = aLen - 1; i >= 0; i--) {
      const row = i * stride;
      const nextRow = (i + 1) * stride;
      for (let j = bLen - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[row + j] = dp[nextRow + j + 1] + 1;
        } else {
          const down = dp[nextRow + j];
          const right = dp[row + j + 1];
          dp[row + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < aLen && j < bLen) {
      if (midOld[i] === midNew[j]) {
        ops.push({
          type: 'context',
          oldLine: start + i + 1,
          newLine: start + j + 1,
          text: midOld[i],
        });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        ops.push({ type: 'del', oldLine: start + i + 1, newLine: null, text: midOld[i] });
        i++;
      } else {
        ops.push({ type: 'add', oldLine: null, newLine: start + j + 1, text: midNew[j] });
        j++;
      }
    }
    while (i < aLen) {
      ops.push({ type: 'del', oldLine: start + i + 1, newLine: null, text: midOld[i] });
      i++;
    }
    while (j < bLen) {
      ops.push({ type: 'add', oldLine: null, newLine: start + j + 1, text: midNew[j] });
      j++;
    }
  } else {
    // Large-file linear fallback
    for (let i = 0; i < aLen; i++) {
      ops.push({ type: 'del', oldLine: start + i + 1, newLine: null, text: midOld[i] });
    }
    for (let j = 0; j < bLen; j++) {
      ops.push({ type: 'add', oldLine: null, newLine: start + j + 1, text: midNew[j] });
    }
  }

  for (let i = endOld + 1, j = endNew + 1; i < m; i++, j++) {
    ops.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: oldLines[i] });
  }

  return ops;
}

/**
 * Computes unified diff hunks and summary counts for two file strings.
 */
export function computeUnifiedDiff(oldText, newText, contextLines = 3) {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const ops = computeLineOps(oldLines, newLines);

  let additions = 0;
  let deletions = 0;
  const changeIndices = [];
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type === 'add') {
      additions++;
      changeIndices.push(idx);
    } else if (ops[idx].type === 'del') {
      deletions++;
      changeIndices.push(idx);
    }
  }

  if (changeIndices.length === 0) {
    return { hunks: [], additions: 0, deletions: 0, unchanged: true };
  }

  // Group changed indices into hunks with surrounding context
  const ranges = [];
  for (const idx of changeIndices) {
    const lo = Math.max(0, idx - contextLines);
    const hi = Math.min(ops.length - 1, idx + contextLines);
    if (ranges.length === 0 || lo > ranges[ranges.length - 1][1] + 1) {
      ranges.push([lo, hi]);
    } else {
      ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], hi);
    }
  }

  const hunks = ranges.map(([lo, hi]) => {
    const slice = ops.slice(lo, hi + 1);
    let oldStart = 0;
    let oldCount = 0;
    let newStart = 0;
    let newCount = 0;

    for (const op of slice) {
      if (op.oldLine !== null) {
        if (oldStart === 0) oldStart = op.oldLine;
        oldCount++;
      }
      if (op.newLine !== null) {
        if (newStart === 0) newStart = op.newLine;
        newCount++;
      }
    }

    const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
    return { header, oldStart, oldCount, newStart, newCount, lines: slice };
  });

  return { hunks, additions, deletions, unchanged: false };
}

/**
 * Classifies and builds rich diff descriptors for every ChangeEntry in response.changes.
 */
export function buildChangeSetDiffs(beforeFilesMap, changes) {
  const list = Array.isArray(changes) ? changes : [];
  return list.map((ch) => {
    const hadBefore = beforeFilesMap.has(ch.path);
    const beforeContent = hadBefore ? beforeFilesMap.get(ch.path) : '';
    const afterContent = ch.deleted ? '' : ch.content ?? '';
    let kind = 'modified';
    if (ch.deleted) {
      kind = 'deleted';
    } else if (!hadBefore) {
      kind = 'created';
    }
    const diff = computeUnifiedDiff(beforeContent, afterContent, 3);
    return {
      path: ch.path,
      kind,
      deleted: Boolean(ch.deleted),
      beforeContent,
      afterContent,
      ...diff,
    };
  });
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
