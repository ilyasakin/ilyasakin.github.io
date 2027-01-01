// Pure vanilla syntax highlighter for JS/TS/JSX/CSS/JSON (zero dependencies)

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const JS_KEYWORDS = new Set([
  'import', 'export', 'from', 'as', 'default', 'const', 'let', 'var', 'function',
  'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break',
  'continue', 'try', 'catch', 'finally', 'throw', 'new', 'typeof', 'instanceof',
  'in', 'of', 'async', 'await', 'class', 'extends', 'implements', 'interface',
  'type', 'enum', 'namespace', 'declare', 'public', 'private', 'protected',
  'readonly', 'static', 'void', 'true', 'false', 'null', 'undefined', 'this',
  'super', 'satisfies', 'keyof', 'infer', 'module', 'require'
]);

const JS_TOKEN_RE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?(?:n|e[+-]?\d+)?\b|\b[A-Za-z_$][\w$]*\b/g;
const CSS_TOKEN_RE = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[a-zA-Z-]+|#[0-9a-fA-F]{3,8}\b|[.#][a-zA-Z_-][\w-]*|\b[a-zA-Z-]+(?=\s*:)|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|s|ms|deg|fr)?\b/g;
const JSON_TOKEN_RE = /"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g;
const TOML_TOKEN_RE = /#[^\n]*|\[[^\]]+\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:true|false)\b|-?\b\d+(?:\.\d+)?\b|\b[A-Za-z0-9_.-]+(?=\s*=)/g;
const HTML_TOKEN_RE = /<!--[\s\S]*?-->|<\/?[A-Za-z][A-Za-z0-9-]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b[a-zA-Z-]+(?=\s*=)/g;

export function detectLang(path = '') {
  const lower = path.toLowerCase();
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.json') || lower.endsWith('.map')) return 'json';
  if (lower.endsWith('.toml')) return 'toml';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  return 'js';
}

export function highlightCode(source, lang = 'js') {
  const text = String(source ?? '');
  // Cap highlighting for massive outputs to keep UI instant at 60fps
  if (text.length > 220_000) {
    return escapeHtml(text);
  }

  if (lang === 'css') {
    return highlightWithRegex(text, CSS_TOKEN_RE, (tok) => {
      if (tok.startsWith('/*')) return `<span class="tok-com">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('"') || tok.startsWith("'")) return `<span class="tok-str">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('@')) return `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('#') && /^#[0-9a-fA-F]{3,8}$/.test(tok)) return `<span class="tok-num">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('.') || tok.startsWith('#')) return `<span class="tok-type">${escapeHtml(tok)}</span>`;
      if (/^\d/.test(tok)) return `<span class="tok-num">${escapeHtml(tok)}</span>`;
      return `<span class="tok-prop">${escapeHtml(tok)}</span>`;
    });
  }

  if (lang === 'json') {
    return highlightWithRegex(text, JSON_TOKEN_RE, (tok, idx, full) => {
      if (tok.startsWith('"')) {
        const after = full.slice(idx + tok.length).trimStart();
        const cls = after.startsWith(':') ? 'tok-prop' : 'tok-str';
        return `<span class="${cls}">${escapeHtml(tok)}</span>`;
      }
      if (tok === 'true' || tok === 'false' || tok === 'null') {
        return `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      }
      return `<span class="tok-num">${escapeHtml(tok)}</span>`;
    });
  }

  if (lang === 'toml') {
    return highlightWithRegex(text, TOML_TOKEN_RE, (tok) => {
      if (tok.startsWith('#')) return `<span class="tok-com">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('[')) return `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('"') || tok.startsWith("'")) return `<span class="tok-str">${escapeHtml(tok)}</span>`;
      if (tok === 'true' || tok === 'false') return `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      if (/^-?\d/.test(tok)) return `<span class="tok-num">${escapeHtml(tok)}</span>`;
      return `<span class="tok-prop">${escapeHtml(tok)}</span>`;
    });
  }

  if (lang === 'html') {
    return highlightWithRegex(text, HTML_TOKEN_RE, (tok) => {
      if (tok.startsWith('<!--')) return `<span class="tok-com">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('<')) return `<span class="tok-tag">${escapeHtml(tok)}</span>`;
      if (tok.startsWith('"') || tok.startsWith("'")) return `<span class="tok-str">${escapeHtml(tok)}</span>`;
      return `<span class="tok-prop">${escapeHtml(tok)}</span>`;
    });
  }

  return highlightWithRegex(text, JS_TOKEN_RE, (tok, idx, full) => {
    if (tok.startsWith('/*') || tok.startsWith('//')) {
      if (tok.includes('__PURE__')) {
        return `<span class="tok-pure">${escapeHtml(tok)}</span>`;
      }
      return `<span class="tok-com">${escapeHtml(tok)}</span>`;
    }
    if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      return `<span class="tok-str">${escapeHtml(tok)}</span>`;
    }
    if (/^\d/.test(tok)) {
      return `<span class="tok-num">${escapeHtml(tok)}</span>`;
    }
    if (JS_KEYWORDS.has(tok)) {
      return `<span class="tok-kw">${escapeHtml(tok)}</span>`;
    }
    if (/^[A-Z][A-Za-z0-9_]*$/.test(tok)) {
      return `<span class="tok-type">${escapeHtml(tok)}</span>`;
    }
    const nextChar = full[idx + tok.length];
    if (nextChar === '(') {
      return `<span class="tok-fn">${escapeHtml(tok)}</span>`;
    }
    return escapeHtml(tok);
  });
}

function highlightWithRegex(text, regex, classify) {
  regex.lastIndex = 0;
  let out = '';
  let last = 0;
  let m;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) {
      out += escapeHtml(text.slice(last, m.index));
    }
    out += classify(m[0], m.index, text);
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    out += escapeHtml(text.slice(last));
  }
  return out;
}
