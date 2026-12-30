// Keep the textarea as the editable surface. Only escaped text goes into
// the decorative layer, which never executes or loads document content.
function highlight(source, css) {
  const escaped = source.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const wrap = (kind, text) => '<span class="' + kind + '">' + text + '</span>';
  const cssTokens = /\/\*[\s\S]*?\*\/|"[^"\n]*"|'[^'\n]*'|@[\w-]+|(?<![\w-])[\w-]+(?=\s*:)|#[\da-f]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|pt|mm|%)?/gi;
  const colorCss = text => text.replace(cssTokens, token => {
    if (token.startsWith('/')) return wrap('comment', token);
    if (/^["']/.test(token)) return wrap('value', token);
    if (/^[#\d]/.test(token)) return wrap('number', token);
    return wrap(token.startsWith('@') ? 'rule' : 'prop', token);
  });
  if (css) return colorCss(escaped);
  return escaped.replace(/&lt;!--[\s\S]*?--&gt;|&lt;[!/]?[a-z][^\n]*?&gt;|[^&]+|&/gi, token => {
    if (token.startsWith('&lt;!--')) return wrap('comment', token);
    if (!token.startsWith('&lt;')) return css ? colorCss(token) : token;
    if (/^&lt;\/?style\b/i.test(token)) css = !token.startsWith('&lt;/');
    return token.replace(/^&lt;[!/]?[\w-]+|\/?&gt;$|"[^"]*"|'[^']*'|(?<![\w:-])[\w:-]+(?==)/g, part =>
      wrap(/^["']/.test(part) ? 'value' : /[&;]/.test(part) ? 'tag' : 'prop', part)
    );
  });
}

export function setupEditor(html, css) {
  const surface = document.querySelector('.editor-wrap');
  const code = document.querySelector('#highlight');
  const numbers = document.querySelector('#line-numbers');
  const cursor = document.querySelector('#cursor');
  const stats = document.querySelector('#editor-stats');
  const current = () => html.hidden ? css : html;
  const encoder = new TextEncoder();
  let offsets = [];

  function syncScroll() {
    const editor = current();
    // Non-overlay scrollbars reduce the textarea's visible area.
    code.style.width = editor.clientWidth + 'px';
    code.style.height = numbers.style.height = editor.clientHeight + 'px';
    code.scrollTop = numbers.scrollTop = editor.scrollTop;
    code.scrollLeft = editor.scrollLeft;
  }

  function updateCursor() {
    const editor = current();
    const pos = editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd;
    const line = offsets.findLastIndex(start => start <= pos);
    cursor.textContent = 'Ln ' + (line + 1) + ', Col ' + (pos - offsets[line] + 1);
  }

  function refresh() {
    const editor = current();
    const text = editor.value;
    offsets = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) offsets.push(i + 1);
    const bytes = encoder.encode(text).length;
    const size = bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB';
    stats.textContent = offsets.length.toLocaleString() + (offsets.length === 1 ? ' line' : ' lines') + ' · ' + size;
    numbers.textContent = offsets.map((_, i) => i + 1).join('\n');
    // Avoid building a large token tree for embedded images and stress tests.
    const enabled = text.length <= 100000;
    surface.classList.toggle('highlighted', enabled);
    code.innerHTML = enabled ? highlight(text, editor === css) + '\n' : '';
    updateCursor();
    syncScroll();
  }

  for (const editor of [html, css]) {
    editor.addEventListener('scroll', syncScroll);
    editor.addEventListener('selectionchange', updateCursor);
    editor.addEventListener('input', refresh);
    // Escape then Tab moves focus out of the editor.
    let escape = false;
    editor.addEventListener('keydown', event => {
      const indent = event.key === 'Tab' && !escape && !event.shiftKey;
      escape = event.key === 'Escape';
      if (!indent || editor.selectionStart !== editor.selectionEnd) return;
      event.preventDefault();
      editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end');
      editor.dispatchEvent(new Event('input'));
    });
  }
  let copyTimer;
  document.querySelector('#copy-btn').addEventListener('click', async () => {
    const status = document.querySelector('#copy-status');
    try {
      await navigator.clipboard.writeText(current().value);
      status.textContent = 'Copied';
    } catch {
      current().select();
      status.textContent = 'Copy manually';
    }
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { status.textContent = ''; }, 1800);
  });
  new ResizeObserver(syncScroll).observe(surface);
  return refresh;
}
