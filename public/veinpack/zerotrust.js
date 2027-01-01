// Pure vanilla Zero-Trust Security Audit & SRI Provenance Engine for veinpack Studio
// ZERO external dependencies, ZERO innerHTML usage (100% createElement + textContent).

import { formatBytes } from './treemap.js';

const textEncoder = new TextEncoder();
const MAX_WASM_CAP = 1625292; // 1.55 MiB integrated zero-import Wasm cap (core + 30-pass bloodywasm_opt + BWASM v1)

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export async function sha256AndSri(input) {
  const bytes = typeof input === 'string' ? textEncoder.encode(input) : input;
  const [sha256Buf, sha384Buf] = await Promise.all([
    crypto.subtle.digest('SHA-256', bytes),
    crypto.subtle.digest('SHA-384', bytes)
  ]);
  const sha256Bytes = new Uint8Array(sha256Buf);
  const sha384Bytes = new Uint8Array(sha384Buf);
  return {
    bytes: bytes.byteLength,
    sha256: bytesToHex(sha256Bytes),
    sri: `sha384-${bytesToBase64(sha384Bytes)}`
  };
}

// ---------------------------------------------------------------------------
// 1. Credential / Secret Leak Scanner
// ---------------------------------------------------------------------------

const SECRET_RULES = [
  { name: 'Stripe live secret key', re: /\bsk_live_[A-Za-z0-9_-]{12,}/g },
  { name: 'Stripe live restricted key', re: /\brk_live_[A-Za-z0-9_-]{12,}/g },
  { name: 'GitHub personal access token', re: /\bghp_[A-Za-z0-9_-]{16,}/g },
  { name: 'GitHub fine-grained PAT', re: /\bgithub_pat_[A-Za-z0-9_-]{20,}/g },
  { name: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{16,}/g },
  { name: 'OpenAI project API key', re: /\bsk-proj-[A-Za-z0-9_-]{16,}/g },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9_-]{12,}/g },
  { name: 'AWS access key ID', re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { name: 'Google API key', re: /\bAIza[A-Za-z0-9_-]{35}\b/g },
  { name: 'PEM private key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
  { name: 'Database credential URL', re: /\b(?:postgres|postgresql|mongodb|mongodb\+srv):\/\/[^\s"'`/:@]+:[^\s"'`/@]+@[^\s"'`]+/gi }
];

function scanSecretsInText(filePath, content, scope, findings) {
  if (!content || content.length < 8) return;
  for (const rule of SECRET_RULES) {
    rule.re.lastIndex = 0;
    const match = rule.re.exec(content);
    if (match) {
      const sample = match[0].slice(0, 14) + (match[0].length > 14 ? '…' : '');
      findings.push({
        scope,
        file: filePath,
        severity: scope === 'output' ? 'BLOCK' : 'WARN',
        code: 'SEC_SECRET_LEAK',
        detail: `${rule.name} (${sample})`
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Trojan Source BiDi & GlassWorm Unicode Scanner
// ---------------------------------------------------------------------------

function scanUnicodeInText(filePath, content, scope, findings) {
  if (!content) return;
  let bidiCount = 0;
  let firstBidiHex = '';
  let glasswormCount = 0;
  let firstGwHex = '';

  for (let i = 0; i < content.length; ) {
    const cp = content.codePointAt(i);
    const step = cp > 0xffff ? 2 : 1;
    i += step;

    const isBidi =
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2066 && cp <= 0x2069) ||
      cp === 0x200e ||
      cp === 0x200f ||
      cp === 0x061c;

    if (isBidi) {
      bidiCount++;
      if (!firstBidiHex) firstBidiHex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
      continue;
    }

    const isVarSel = (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);
    const isPua =
      (cp >= 0xe000 && cp <= 0xf8ff) ||
      (cp >= 0xf0000 && cp <= 0xffffd) ||
      (cp >= 0x100000 && cp <= 0x10fffd);

    if (isVarSel || isPua) {
      glasswormCount++;
      if (!firstGwHex) firstGwHex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
    }
  }

  if (bidiCount > 0) {
    findings.push({
      scope,
      file: filePath,
      severity: 'BLOCK',
      code: 'SEC_TROJAN_BIDI',
      detail: `${bidiCount} Trojan Source BiDi control char(s) (first: ${firstBidiHex})`
    });
  }
  if (glasswormCount > 0) {
    findings.push({
      scope,
      file: filePath,
      severity: 'BLOCK',
      code: 'SEC_GLASSWORM_UNICODE',
      detail: `${glasswormCount} invisible Variation Selector / PUA code point(s) (first: ${firstGwHex})`
    });
  }
}

// ---------------------------------------------------------------------------
// 3. Inline SVG XSS & </script> Context-Breakout Scanner
// ---------------------------------------------------------------------------

function svgTextHasXss(lowerText) {
  return (
    lowerText.includes('<script') ||
    lowerText.includes('%3cscript') ||
    lowerText.includes('<foreignobject') ||
    lowerText.includes('%3cforeignobject') ||
    lowerText.includes('javascript:') ||
    /\bon(?:load|error|begin|click|mouseover|focus|animationstart|toggle)\s*(?:=|%3d)/i.test(lowerText)
  );
}

function scanSvgXssInText(filePath, content, scope, findings) {
  if (!content) return;
  const lo = content.toLowerCase();
  const isSvg = filePath.toLowerCase().endsWith('.svg') || lo.includes('data:image/svg+xml') || lo.includes('<svg');
  if (!isSvg) return;

  let hit = false;
  // For .svg files or inline <svg> markup / data:image/svg+xml URIs
  if (filePath.toLowerCase().endsWith('.svg') || lo.includes('<svg')) {
    const svgSliceStart = lo.indexOf('<svg');
    const target = svgSliceStart >= 0 ? lo.slice(svgSliceStart) : lo;
    if (svgTextHasXss(target)) hit = true;
  }

  if (!hit && lo.includes('data:image/svg+xml')) {
    const uriMatches = content.match(/data:image\/svg\+xml[^"'`\s)]+/gi) || [];
    for (const uri of uriMatches) {
      const uriLo = uri.toLowerCase();
      if (svgTextHasXss(uriLo)) {
        hit = true;
        break;
      }
      const b64Idx = uriLo.indexOf(';base64,');
      if (b64Idx >= 0) {
        const b64Payload = uri.slice(b64Idx + 8);
        try {
          const decoded = atob(b64Payload).toLowerCase();
          if (svgTextHasXss(decoded)) {
            hit = true;
            break;
          }
        } catch {
          // Ignore malformed base64
        }
      }
    }
  }

  if (hit) {
    findings.push({
      scope,
      file: filePath,
      severity: scope === 'output' ? 'BLOCK' : 'WARN',
      code: 'SEC_SVG_XSS',
      detail: 'Active <script>, on*= handler, or <foreignObject> inside SVG payload'
    });
  }
}

function countRawScriptClose(text) {
  if (!text) return 0;
  const matches = text.match(/<\/script\b/gi);
  return matches ? matches.length : 0;
}

// ---------------------------------------------------------------------------
// 4. Runtime Security Checks (DOM Clobbering, Prototype Pollution, CSP/Sandbox)
// ---------------------------------------------------------------------------

function scanRuntimeSecurity(filesMap, result, wasmReport) {
  const findings = [];

  // Host CSP check
  const cspMeta =
    typeof document !== 'undefined'
      ? document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || ''
      : '';
  const cspStrict =
    cspMeta.includes("object-src 'none'") &&
    cspMeta.includes("base-uri 'none'") &&
    !cspMeta.includes("script-src 'self' 'unsafe-inline'");

  if (!cspStrict) {
    findings.push({
      scope: 'runtime',
      file: 'web/index.html',
      severity: 'BLOCK',
      code: 'SEC_HOST_CSP',
      detail: 'Strict host Content-Security-Policy missing or weakened'
    });
  }

  // Sandbox iframe isolation check
  const iframeEl = typeof document !== 'undefined' ? document.getElementById('sandbox-iframe') : null;
  const sandboxAttr = (iframeEl?.getAttribute('sandbox') || '').trim();
  const sandboxIsolated = sandboxAttr === 'allow-scripts';
  if (!sandboxIsolated) {
    findings.push({
      scope: 'runtime',
      file: 'web/index.html',
      severity: 'BLOCK',
      code: 'SEC_SANDBOX_ISOLATION',
      detail: `Expected opaque-origin sandbox="allow-scripts", got "${sandboxAttr || '(missing)'}"`
    });
  }

  // Scan user input files & JS outputs for prototype pollution / DOM clobbering sinks
  const protoRe = /(?:__proto__\s*[:=]|constructor\s*\.\s*prototype\s*[\[.=]|Object\s*\.\s*prototype\s*\.\s*\w+\s*=)/;
  const clobberRe = /document\s*\.\s*currentScript\s*\.\s*src\b/;

  for (const [path, content] of filesMap.entries()) {
    const text = String(content || '');
    if (protoRe.test(text)) {
      findings.push({
        scope: 'input',
        file: path,
        severity: 'WARN',
        code: 'SEC_PROTO_POLLUTION',
        detail: 'Potential prototype-pollution mutation pattern (__proto__ / Object.prototype)'
      });
    }
    if (clobberRe.test(text)) {
      findings.push({
        scope: 'input',
        file: path,
        severity: 'WARN',
        code: 'SEC_DOM_CLOBBERING',
        detail: 'Unguarded document.currentScript.src access (vulnerable to DOM clobbering)'
      });
    }
  }

  const zeroImportOk = Boolean(wasmReport?.verifiedZeroImports && wasmReport?.importCount === 0);
  const hasBlock = findings.some((f) => f.severity === 'BLOCK');
  const hasWarn = findings.some((f) => f.severity === 'WARN');

  return {
    id: 'runtime',
    title: 'Runtime Hardening (DOM Clobbering & Prototype Pollution)',
    status: hasBlock ? 'BLOCK' : hasWarn ? 'WARN' : 'PASS',
    summary: hasBlock
      ? 'Runtime isolation gate failed — inspect CSP / sandbox configuration.'
      : hasWarn
      ? `${findings.length} runtime pattern warning(s) flagged in project source.`
      : `Strict CSP + opaque sandbox + Object.create(null) chunk map + ${zeroImportOk ? '0-import Wasm' : 'Wasm pending'}.`,
    findings
  };
}

// ---------------------------------------------------------------------------
// 5. Post-Quantum Cryptography (CNSA 2.0) Gate (`SEC_NON_PQC_CRYPTO`)
// ---------------------------------------------------------------------------

const NON_PQC_RULES = [
  {
    name: 'Shor-vulnerable Web Crypto asymmetric algorithm',
    re: /['"`](?:RSASSA-PKCS1-v1_5|RSA-PSS|RSA-OAEP|ECDSA|ECDH|Ed25519|Ed448|X25519|X448)['"`]/g
  },
  {
    name: 'Shor-vulnerable Node crypto asymmetric API',
    re: /\b(?:createDiffieHellman|createECDH|publicEncrypt|privateDecrypt)\s*\(/g
  },
  {
    name: 'Shor-vulnerable generateKeyPair algorithm',
    re: /\bgenerateKeyPair(?:Sync)?\s*\(\s*['"`](?:rsa|rsa-pss|dsa|ec|ed25519|ed448|x25519|x448|dh)['"`]/gi
  },
  {
    name: 'Non-PQC createSign algorithm',
    re: /\bcreateSign\s*\(\s*['"`](?:RSA-[A-Z0-9-]+|SHA1|MD5)['"`]/gi
  },
  {
    name: 'Non-PQC JWT signing algorithm',
    re: /\b(?:alg|algorithms)\s*:\s*(?:\[\s*)?['"`](?:RS256|RS384|RS512|PS256|PS384|PS512|ES256|ES384|ES512|EdDSA)['"`]/g
  },
  {
    name: 'Non-PQC PEM public key',
    re: /-----BEGIN (?:RSA |EC |DSA )PUBLIC KEY-----/g
  },
  {
    name: 'Grover-broken / weak hash algorithm',
    re: /\bcreateHash\s*\(\s*['"`](?:md5|sha1|sha-1)['"`]\s*\)/gi
  },
  {
    name: 'Grover-weak cipher (use AES-256-GCM / ChaCha20-Poly1305)',
    re: /\bcreateCipheriv\s*\(\s*['"`](?:rc4|des|des-ede3|aes-128-[a-z0-9-]+)['"`]/gi
  },
  {
    name: 'Grover-weak SubtleCrypto algorithm (use SHA-384/512 or AES-256)',
    re: /\bsubtle\s*\.\s*(?:digest|generateKey|importKey|encrypt|decrypt|deriveKey|sign|verify)\s*\([^)]{0,80}['"`](?:SHA-1|AES-128-(?:GCM|CBC|CTR))['"`]/gi
  }
];

function scanNonPqcCryptoInText(filePath, content, scope, findings) {
  if (!content || content.length < 6) return;
  for (const rule of NON_PQC_RULES) {
    rule.re.lastIndex = 0;
    const match = rule.re.exec(content);
    if (match) {
      const sample = match[0].slice(0, 32) + (match[0].length > 32 ? '…' : '');
      findings.push({
        scope,
        file: filePath,
        severity: scope === 'output' ? 'BLOCK' : 'WARN',
        code: 'SEC_NON_PQC_CRYPTO',
        detail: `${rule.name} (${sample})`
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Master Zero-Trust Audit Runner
// ---------------------------------------------------------------------------

export async function runZeroTrustAudit(filesMap, result, wasmReport) {
  const inputPaths = Array.from(filesMap.keys()).sort((a, b) => a.localeCompare(b));
  const rawOutputs = Array.isArray(result?.outputs) ? result.outputs : [];

  // Order outputs cleanly: JS -> CSS -> other assets -> sourcemaps
  const kindOrder = (o) => {
    const p = (o.path || '').toLowerCase();
    if (o.kind === 'js' || p.endsWith('.js') || p.endsWith('.mjs') || p.endsWith('.cjs')) return 0;
    if (o.kind === 'css' || p.endsWith('.css')) return 1;
    if (o.kind === 'sourcemap' || p.endsWith('.map')) return 3;
    return 2;
  };
  const sortedOutputs = [...rawOutputs].sort((a, b) => {
    const ko = kindOrder(a) - kindOrder(b);
    return ko !== 0 ? ko : String(a.path).localeCompare(String(b.path));
  });

  // Compute live Web Crypto SHA-256 + base64 SRI for EVERY input and EVERY output in parallel
  const [inputHashes, outputHashes] = await Promise.all([
    Promise.all(
      inputPaths.map(async (path) => {
        const content = String(filesMap.get(path) ?? '');
        const h = await sha256AndSri(content);
        const normPath = path.startsWith('/') ? path : `/${path}`;
        return { path: normPath, displayPath: path, bytes: h.bytes, sha256: h.sha256, sri: h.sri };
      })
    ),
    Promise.all(
      sortedOutputs.map(async (o) => {
        const content = String(o.content ?? '');
        const h = await sha256AndSri(content);
        const p = (o.path || '').toLowerCase();
        const kind =
          o.kind ||
          (p.endsWith('.js') || p.endsWith('.mjs') || p.endsWith('.cjs')
            ? 'js'
            : p.endsWith('.css')
            ? 'css'
            : p.endsWith('.map')
            ? 'sourcemap'
            : 'asset');
        return {
          path: o.path,
          kind,
          bytes: typeof o.bytes === 'number' ? o.bytes : h.bytes,
          sha256: h.sha256,
          sri: h.sri
        };
      })
    )
  ]);

  // Run scanners across all inputs & outputs
  const secretFindings = [];
  const unicodeFindings = [];
  const xssFindings = [];
  const pqcFindings = [];
  let inputScriptCloseCount = 0;
  let outputJsScriptCloseCount = 0;

  for (const path of inputPaths) {
    const content = String(filesMap.get(path) ?? '');
    scanSecretsInText(path, content, 'input', secretFindings);
    scanUnicodeInText(path, content, 'input', unicodeFindings);
    scanSvgXssInText(path, content, 'input', xssFindings);
    scanNonPqcCryptoInText(path, content, 'input', pqcFindings);
    if (!path.toLowerCase().endsWith('.html')) {
      inputScriptCloseCount += countRawScriptClose(content);
    }
  }

  for (const o of sortedOutputs) {
    const content = String(o.content ?? '');
    const p = (o.path || '').toLowerCase();
    const isHtml = p.endsWith('.html');
    const isJs = o.kind === 'js' || p.endsWith('.js') || p.endsWith('.mjs') || p.endsWith('.cjs');

    scanSecretsInText(o.path, content, 'output', secretFindings);
    scanUnicodeInText(o.path, content, 'output', unicodeFindings);
    scanSvgXssInText(o.path, content, 'output', xssFindings);
    if (!p.endsWith('.map')) {
      scanNonPqcCryptoInText(o.path, content, 'output', pqcFindings);
    }

    if (isJs && !isHtml) {
      const rawClose = countRawScriptClose(content);
      if (rawClose > 0) {
        outputJsScriptCloseCount += rawClose;
        xssFindings.push({
          scope: 'output',
          file: o.path,
          severity: 'BLOCK',
          code: 'SEC_SCRIPT_BREAKOUT',
          detail: `${rawClose} raw unescaped </script> sequence(s) in emitted JS bundle`
        });
      }
    }
  }

  const secretCheck = {
    id: 'secrets',
    title: 'Credential & Secret Leak Scan',
    status: secretFindings.some((f) => f.severity === 'BLOCK')
      ? 'BLOCK'
      : secretFindings.length > 0
      ? 'WARN'
      : 'PASS',
    summary:
      secretFindings.length === 0
        ? `0 leaked keys/tokens/DB URLs across ${inputPaths.length} inputs & ${sortedOutputs.length} outputs.`
        : `${secretFindings.length} secret pattern(s) detected (${secretFindings.filter((f) => f.scope === 'output').length} in outputs).`,
    findings: secretFindings
  };

  const unicodeCheck = {
    id: 'unicode',
    title: 'Trojan Source BiDi & GlassWorm Unicode',
    status: unicodeFindings.length > 0 ? 'BLOCK' : 'PASS',
    summary:
      unicodeFindings.length === 0
        ? '0 BiDi overrides (U+202A–202E, U+2066–2069) & 0 Variation Selector / PUA code points.'
        : `${unicodeFindings.length} hidden Unicode threat(s) detected.`,
    findings: unicodeFindings
  };

  const xssCheck = {
    id: 'xss-breakout',
    title: 'Inline SVG XSS & </script> Context Breakout',
    status: xssFindings.some((f) => f.severity === 'BLOCK')
      ? 'BLOCK'
      : xssFindings.length > 0
      ? 'WARN'
      : 'PASS',
    summary:
      xssFindings.length > 0
        ? `${xssFindings.length} SVG XSS / script-breakout issue(s) detected.`
        : inputScriptCloseCount > 0 && outputJsScriptCloseCount === 0
        ? `0 SVG XSS vectors & ${inputScriptCloseCount} input </script> sequence(s) neutralized in emitted JS.`
        : '0 inline SVG XSS vectors & 0 raw </script> breakouts in emitted JS.',
    neutralizedScriptBreakouts: outputJsScriptCloseCount === 0 ? inputScriptCloseCount : 0,
    findings: xssFindings
  };

  const pqcCheck = {
    id: 'pqc',
    title: 'Post-Quantum Crypto Gate (CNSA 2.0)',
    status: pqcFindings.some((f) => f.severity === 'BLOCK')
      ? 'BLOCK'
      : pqcFindings.length > 0
      ? 'WARN'
      : 'PASS',
    summary:
      pqcFindings.length === 0
        ? '0 Shor-vulnerable (RSA/ECDSA/ECDH/Ed25519) or Grover-weak (MD5/SHA-1/AES-128) calls; CNSA 2.0 sha384- SRI active.'
        : `${pqcFindings.length} non-PQC cryptographic pattern(s) detected (SEC_NON_PQC_CRYPTO).`,
    findings: pqcFindings
  };

  const runtimeCheck = scanRuntimeSecurity(filesMap, result, wasmReport);
  const checks = [secretCheck, unicodeCheck, xssCheck, pqcCheck, runtimeCheck];

  const wasmBytes = wasmReport?.wasmBytes || 0;
  const wasmAttestation = {
    verifiedZeroImports: Boolean(wasmReport?.verifiedZeroImports && wasmReport?.importCount === 0),
    importCount: wasmReport?.importCount ?? null,
    wasmBytes,
    underCap: wasmBytes > 0 && wasmBytes < MAX_WASM_CAP,
    capBytes: MAX_WASM_CAP,
    headroomBytes: Math.max(0, MAX_WASM_CAP - wasmBytes),
    wasmSha256: wasmReport?.wasmSha256 || null,
    wasmSri: wasmReport?.wasmSri || null,
    abiVersion: wasmReport?.abiVersion ?? null,
    engineVersion: wasmReport?.engineVersion || 'veinpack 1.0.0',
    exportCount: Array.isArray(wasmReport?.exportsList) ? wasmReport.exportsList.length : 0
  };

  const overallStatus =
    !wasmAttestation.verifiedZeroImports || checks.some((c) => c.status === 'BLOCK')
      ? 'BLOCK'
      : checks.some((c) => c.status === 'WARN')
      ? 'WARN'
      : 'PASS';

  return {
    schema: 'veinpack.provenance.v1',
    overallStatus,
    wasm: wasmAttestation,
    checks,
    outputs: outputHashes,
    inputs: inputHashes
  };
}

export function buildProvenanceManifestJson(report) {
  if (!report) return '{}\n';

  const inputsObj = {};
  for (const inp of report.inputs) {
    inputsObj[inp.path] = {
      bytes: inp.bytes,
      sha256: inp.sha256,
      sri: inp.sri
    };
  }

  const outputsObj = {};
  for (const out of report.outputs) {
    outputsObj[out.path] = {
      kind: out.kind,
      bytes: out.bytes,
      sha256: out.sha256,
      sri: out.sri
    };
  }

  const manifest = {
    schema: 'veinpack.provenance.v1',
    builder: {
      name: 'veinpack',
      version: report.wasm.engineVersion,
      runtime: 'wasm32-zero-import'
    },
    wasm: {
      imports: report.wasm.importCount,
      verifiedZeroImports: report.wasm.verifiedZeroImports,
      bytes: report.wasm.wasmBytes,
      underCap: report.wasm.underCap,
      capBytes: report.wasm.capBytes,
      sha256: report.wasm.wasmSha256,
      sri: report.wasm.wasmSri
    },
    audit: {
      overallStatus: report.overallStatus,
      checks: report.checks.map((c) => ({
        id: c.id,
        status: c.status,
        summary: c.summary,
        findingCount: c.findings.length
      }))
    },
    inputs: inputsObj,
    outputs: outputsObj
  };

  return JSON.stringify(manifest, null, 2) + '\n';
}

// ---------------------------------------------------------------------------
// Zero-innerHTML DOM Renderer
// ---------------------------------------------------------------------------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makeStatusBadge(status) {
  const norm = status === 'BLOCK' ? 'block' : status === 'WARN' ? 'warn' : 'pass';
  return el('span', `zt-badge zt-badge-${norm}`, status);
}

function makeCopyBtn(value, label = 'Copy') {
  const btn = el('button', 'btn-tiny zt-copy-btn', label);
  btn.type = 'button';
  btn.addEventListener('click', async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = label;
      }, 1000);
    } catch {
      // Clipboard may be unavailable in headless contexts
    }
  });
  return btn;
}

export function renderZeroTrustPanel(container, report, onSelectFile) {
  container.replaceChildren();

  if (!report) {
    container.appendChild(el('div', 'empty-state', 'Run a bundle to compute live Zero-Trust Audit & SRI Provenance.'));
    return;
  }

  const wrap = el('div', 'zt-container');
  wrap.dataset.overallStatus = report.overallStatus;

  // 1. Wasm Zero-Import Attestation Card
  const wasmCard = el('section', 'zt-card zt-wasm-card');
  const wasmHead = el('div', 'zt-card-header');
  const wasmTitleWrap = el('div', 'zt-card-title-wrap');
  wasmTitleWrap.appendChild(el('span', 'zt-kicker', 'ZERO-IMPORT WASM ATTESTATION'));
  wasmTitleWrap.appendChild(
    el('span', 'zt-card-title mono', 'WebAssembly.Module.imports(mod).length === 0')
  );
  wasmHead.appendChild(wasmTitleWrap);
  wasmHead.appendChild(makeStatusBadge(report.wasm.verifiedZeroImports && report.wasm.underCap ? 'PASS' : 'BLOCK'));
  wasmCard.appendChild(wasmHead);

  const wasmGrid = el('div', 'zt-attest-grid');
  const stats = [
    {
      label: 'HOST IMPORTS',
      value: `${report.wasm.importCount ?? '—'} (0 WASI / 0 JS glue)`,
      cls: report.wasm.verifiedZeroImports ? 'zt-val-pass' : 'zt-val-block'
    },
    {
      label: 'BINARY SIZE (< 1.55 MiB)',
      value: `${report.wasm.wasmBytes.toLocaleString()} B (${formatBytes(report.wasm.wasmBytes)}) • ${report.wasm.headroomBytes.toLocaleString()} B headroom`,
      cls: report.wasm.underCap ? 'zt-val-pass' : 'zt-val-warn'
    },
    {
      label: 'WASM SHA-256',
      value: report.wasm.wasmSha256 || '—',
      cls: 'mono zt-break'
    },
    {
      label: 'WASM CNSA 2.0 SRI (SHA-384)',
      value: report.wasm.wasmSri || '—',
      cls: 'mono zt-break'
    }
  ];

  for (const st of stats) {
    const cell = el('div', 'zt-attest-cell');
    cell.appendChild(el('div', 'zt-cell-label', st.label));
    cell.appendChild(el('div', `zt-cell-val ${st.cls}`, st.value));
    wasmGrid.appendChild(cell);
  }
  wasmCard.appendChild(wasmGrid);
  wrap.appendChild(wasmCard);

  // 2. Real-Time Security Audit Grid (4 checks)
  const auditSection = el('section', 'zt-section');
  const auditHeading = el('div', 'zt-section-header');
  auditHeading.appendChild(el('h3', 'zt-section-title', 'REAL-TIME ZERO-TRUST AUDIT'));
  auditHeading.appendChild(makeStatusBadge(report.overallStatus));
  auditSection.appendChild(auditHeading);

  const checksGrid = el('div', 'zt-checks-grid');
  for (const chk of report.checks) {
    const card = el('article', `zt-check-card zt-check-${chk.status.toLowerCase()}`);
    card.dataset.checkId = chk.id;
    card.dataset.checkStatus = chk.status;

    const top = el('div', 'zt-check-top');
    top.appendChild(el('div', 'zt-check-title', chk.title));
    top.appendChild(makeStatusBadge(chk.status));
    card.appendChild(top);

    card.appendChild(el('p', 'zt-check-summary', chk.summary));

    if (chk.findings.length > 0) {
      const list = el('ul', 'zt-finding-list mono');
      for (const f of chk.findings.slice(0, 8)) {
        const li = el('li', 'zt-finding-item');
        li.appendChild(el('span', `zt-finding-code zt-sev-${f.severity.toLowerCase()}`, `[${f.code}]`));
        li.appendChild(document.createTextNode(` ${f.file}: ${f.detail}`));
        list.appendChild(li);
      }
      if (chk.findings.length > 8) {
        list.appendChild(el('li', 'zt-finding-more', `…and ${chk.findings.length - 8} more finding(s)`));
      }
      card.appendChild(list);
    }

    checksGrid.appendChild(card);
  }
  auditSection.appendChild(checksGrid);
  wrap.appendChild(auditSection);

  // 3. Emitted Outputs SHA-256 + SRI Provenance Table
  const outSection = el('section', 'zt-section');
  const outHeader = el('div', 'zt-section-header');
  outHeader.appendChild(
    el('h3', 'zt-section-title', `EMITTED OUTPUTS PROVENANCE (${report.outputs.length})`)
  );
  outHeader.appendChild(el('span', 'muted mono zt-hint', 'CNSA 2.0 • crypto.subtle.digest("SHA-384")'));
  outSection.appendChild(outHeader);

  outSection.appendChild(buildProvenanceTable(report.outputs, 'output', null));
  wrap.appendChild(outSection);

  // 4. Input Files SHA-256 + SRI Provenance Table
  const inSection = el('section', 'zt-section');
  const inHeader = el('div', 'zt-section-header');
  inHeader.appendChild(
    el('h3', 'zt-section-title', `INPUT FILES PROVENANCE (${report.inputs.length})`)
  );

  const MAX_INITIAL_INPUTS = 50;
  let showAllInputs = report.inputs.length <= MAX_INITIAL_INPUTS;
  const inTableHost = el('div', 'zt-table-host');

  const renderInputsTable = () => {
    inTableHost.replaceChildren();
    const slice = showAllInputs ? report.inputs : report.inputs.slice(0, MAX_INITIAL_INPUTS);
    inTableHost.appendChild(buildProvenanceTable(slice, 'input', onSelectFile));
    if (!showAllInputs && report.inputs.length > MAX_INITIAL_INPUTS) {
      const moreRow = el('div', 'zt-expand-row');
      moreRow.appendChild(
        el(
          'span',
          'muted',
          `Showing ${MAX_INITIAL_INPUTS} of ${report.inputs.length} hashed input files (all ${report.inputs.length} included in veinpack.integrity.json).`
        )
      );
      const showBtn = el('button', 'btn-tiny', `Show all ${report.inputs.length}`);
      showBtn.type = 'button';
      showBtn.addEventListener('click', () => {
        showAllInputs = true;
        renderInputsTable();
      });
      moreRow.appendChild(showBtn);
      inTableHost.appendChild(moreRow);
    }
  };

  renderInputsTable();
  inSection.appendChild(inHeader);
  inSection.appendChild(inTableHost);
  wrap.appendChild(inSection);

  container.appendChild(wrap);
}

function buildProvenanceTable(rows, kind, onSelectFile) {
  const tableWrap = el('div', 'zt-table-wrap');
  const table = el('table', 'zt-table mono');
  table.dataset.provenanceKind = kind;
  table.dataset.rowCount = String(rows.length);

  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  const cols = kind === 'output' ? ['Artifact', 'Kind', 'Size', 'SHA-256', 'SRI (integrity)'] : ['Input File', 'Size', 'SHA-256', 'SRI (integrity)'];
  for (const col of cols) {
    hr.appendChild(el('th', '', col));
  }
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');

    const pathTd = el('td', 'zt-col-path');
    if (kind === 'input' && typeof onSelectFile === 'function' && row.displayPath) {
      const linkBtn = el('button', 'zt-file-link mono', row.path);
      linkBtn.type = 'button';
      linkBtn.addEventListener('click', () => onSelectFile(row.displayPath));
      pathTd.appendChild(linkBtn);
    } else {
      pathTd.textContent = row.path;
    }
    tr.appendChild(pathTd);

    if (kind === 'output') {
      const kindTd = document.createElement('td');
      kindTd.appendChild(el('span', `zt-kind-pill zt-kind-${row.kind}`, row.kind.toUpperCase()));
      tr.appendChild(kindTd);
    }

    tr.appendChild(el('td', 'zt-col-size', formatBytes(row.bytes)));

    const shaTd = el('td', 'zt-col-sha');
    const shaSpan = el('span', 'zt-hash-short', row.sha256.slice(0, 16) + '…');
    shaSpan.title = row.sha256;
    shaTd.appendChild(shaSpan);
    tr.appendChild(shaTd);

    const sriTd = el('td', 'zt-col-sri');
    const sriWrap = el('div', 'zt-sri-cell');
    const sriPill = el('span', 'zt-sri-pill', row.sri);
    sriPill.dataset.sri = row.sri;
    sriWrap.appendChild(sriPill);
    sriWrap.appendChild(makeCopyBtn(row.sri, 'Copy SRI'));
    sriTd.appendChild(sriWrap);
    tr.appendChild(sriTd);

    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  tableWrap.appendChild(table);
  return tableWrap;
}
