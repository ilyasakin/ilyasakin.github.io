/**
 * bloodpdf v1.0.0 — Global Production HTML+CSS Document Presets (13 Presets).
 *
 * Shared by the Live Web Studio (`web/app.js`), the reproducible benchmark
 * suite (`bench/run.mjs`), and Chrome 159 visual/structural verification.
 *
 * Every preset exercises real-world paged-media features with zero external
 * network dependencies (caps: [] / SSRF-impossible):
 *   1. invoice       — Global Enterprise SaaS Invoice (USD/EUR, SVG logo + QR)
 *   2. report        — 4-Page Executive Financial Report (SVG charts, repeating <thead>, bookmarks)
 *   3. showcase      — 3-Page HTML5/CSS3 & Media Lab (JPEG/RGBA PNG, column-count, float, forms, colspan/rowspan)
 *   4. catalog       — Visual Product Catalog (2×3 CSS Grid, 6 raster covers, absolute badges, box-shadow)
 *   5. telemetry     — Lab Telemetry & Audit Sheet (circular avatar, ellipsis, gradient bars, SVG waveform, signature)
 *   6. resume        — Modern 2-Column CV / Resume (CSS Grid, Flexbox pills, SVG monogram)
 *   7. spec          — Technical Paper / API Spec (TOC #anchor links, code blocks, SVG diagram, bookmarks)
 *   8. ticket        — Boarding Pass & VIP Summit Pass (SFO→ZRH, dashed tear line, barcode + 2D QR)
 *   9. multilingual  — Global UTF-8 & Multi-Currency (EN·DE·FR·ES·PL·TR ğüşiöçĞÜŞİÖÇ, $€£¥₺, math & ligatures)
 *  10. stress50      — 50+ Page Multi-Region Ledger Stress Test (2,150 rows, sub-50ms)
 *  11. stress100     — 100+ Page Extreme Ledger Stress Test (4,300 rows, live in browser Wasm)
 *  12. rtl-arabic    — Arabic & Persian RTL Commercial Invoice (dir="rtl", harakat, Lam-Alef, BiDi, QR)
 *  13. world-scripts — Global World Scripts & Alphabets Specimen (14 writing systems, BiDi, GPOS, CJK UAX #14)
 */
import { getPresetMedia } from './preset-media.js';

/**
 * Deterministic 21x21 QR-like SVG matrix (valid finder patterns, timing tracks,
 * alignment pattern, and deterministic data modules) for crisp vector rendering.
 */
function buildVectorQrSvg(seed, sizePt, fg = '#0f172a', bg = '#ffffff') {
  const N = 21;
  const cell = sizePt / N;
  const grid = Array.from({ length: N }, () => new Uint8Array(N));

  const drawFinder = (r0, c0) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = border || inner ? 1 : 0;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, N - 7);
  drawFinder(N - 7, 0);

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    grid[6][i] = i % 2 === 0 ? 1 : 0;
    grid[i][6] = i % 2 === 0 ? 1 : 0;
  }

  // Deterministic PRNG for data modules
  let s = seed >>> 0;
  const nextBit = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s >>> 24) & 1;
  };
  const inFinderZone = (r, c) =>
    (r < 8 && c < 8) || (r < 8 && c >= N - 8) || (r >= N - 8 && c < 8) || r === 6 || c === 6;

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (!inFinderZone(r, c)) {
        grid[r][c] = nextBit();
      }
    }
  }

  let rects = `<rect x="0" y="0" width="${sizePt}" height="${sizePt}" fill="${bg}"/>`;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (grid[r][c]) {
        const x = (c * cell).toFixed(2);
        const y = (r * cell).toFixed(2);
        const w = (cell + 0.08).toFixed(2);
        rects += `<rect x="${x}" y="${y}" width="${w}" height="${w}" fill="${fg}"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePt}" height="${sizePt}" viewBox="0 0 ${sizePt} ${sizePt}">${rects}</svg>`;
}

/**
 * Deterministic Code-128 style crisp vector barcode SVG.
 */
function buildVectorBarcodeSvg(seed, widthPt, heightPt, fg = '#0f172a') {
  const widths = [2, 1, 2, 3, 1, 1, 2, 1, 3, 2, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 2, 3, 1, 1, 2, 2, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 2, 3, 1, 2];
  let s = seed >>> 0;
  let totalUnits = 0;
  const seq = [];
  for (let i = 0; i < widths.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const w = (i < 4 || i > widths.length - 5) ? widths[i] : (1 + ((s >>> 20) % 3));
    seq.push(w);
    totalUnits += w;
  }
  const unit = widthPt / totalUnits;
  let x = 0;
  let bars = '';
  for (let i = 0; i < seq.length; i++) {
    const bw = seq[i] * unit;
    if (i % 2 === 0) {
      bars += `<rect x="${x.toFixed(2)}" y="0" width="${bw.toFixed(2)}" height="${heightPt}" fill="${fg}"/>`;
    }
    x += bw;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPt}" height="${heightPt}" viewBox="0 0 ${widthPt} ${heightPt}">${bars}</svg>`;
}

// ============================================================================
// PRESET 1 — Global Enterprise SaaS Invoice (USD / EUR + SVG QR)
// ============================================================================
const INVOICE_QR = buildVectorQrSvg(0x20260842, 74, '#111827', '#ffffff');

const PRESET_INVOICE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice NSC-2026-0842 — Northstar Cloud Inc.</title>
  <meta name="author" content="Northstar Cloud Inc." />
  <style>
    :root {
      --crimson: #c8102e;
      --ink: #111827;
      --muted: #4b5563;
      --soft: #6b7280;
      --line: #e5e7eb;
      --surface: #f8fafc;
      --emerald: #047857;
      --emerald-bg: #ecfdf5;
    }
    @page {
      size: A4 portrait;
      margin: 15mm 15mm 16mm 15mm;
      @bottom-left {
        content: "Northstar Cloud Inc. · EIN 94-3810492 · San Francisco & Zürich";
        font-family: "IBM Plex Sans", sans-serif;
        font-size: 7.5pt;
        color: #6b7280;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.5pt;
        color: #6b7280;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", sans-serif;
      font-size: 9.2pt;
      line-height: 1.45;
      color: var(--ink);
    }
    .accent-bar {
      height: 4pt;
      background: linear-gradient(90deg, #c8102e 0%, #881337 55%, #111827 100%);
      border-radius: 2pt;
      margin-bottom: 16pt;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 18pt;
    }
    .brand-block {
      display: flex;
      align-items: center;
      gap: 11pt;
    }
    .company-name {
      font-size: 14pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--ink);
      margin: 0 0 2pt 0;
    }
    .company-sub {
      font-size: 8pt;
      color: var(--muted);
      margin: 0;
    }
    .invoice-meta {
      text-align: right;
    }
    .doc-label {
      font-size: 17pt;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: var(--crimson);
      margin: 0 0 4pt 0;
    }
    .status-badge {
      display: inline-block;
      background-color: var(--emerald-bg);
      color: var(--emerald);
      border: 1pt solid #a7f3d0;
      border-radius: 99pt;
      padding: 2pt 9pt;
      font-size: 7.8pt;
      font-weight: 700;
      letter-spacing: 0.03em;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 10pt;
      background-color: var(--surface);
      border: 1pt solid var(--line);
      border-radius: 6pt;
      padding: 11pt 13pt;
      margin-bottom: 16pt;
    }
    .meta-col h3 {
      margin: 0 0 5pt 0;
      font-size: 7.2pt;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--crimson);
    }
    .meta-col p {
      margin: 0 0 2pt 0;
      font-size: 8.3pt;
      color: var(--muted);
    }
    .meta-col strong {
      color: var(--ink);
      font-weight: 700;
    }
    .mono {
      font-family: "IBM Plex Mono", monospace;
    }
    table.items {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 14pt;
    }
    table.items thead th {
      background-color: #111827;
      color: #ffffff;
      font-size: 7.8pt;
      font-weight: 700;
      letter-spacing: 0.05em;
      padding: 7.5pt 8pt;
      text-align: left;
    }
    table.items thead th.num {
      text-align: right;
    }
    table.items tbody td {
      padding: 8.5pt 8pt;
      border-bottom: 0.75pt solid var(--line);
      vertical-align: top;
      font-size: 8.6pt;
    }
    table.items tbody tr:nth-child(even) td {
      background-color: #fafafa;
    }
    .item-title {
      font-weight: 700;
      color: var(--ink);
      margin-bottom: 2pt;
    }
    .item-desc {
      font-size: 7.7pt;
      color: var(--soft);
    }
    td.num {
      text-align: right;
      font-family: "IBM Plex Mono", monospace;
      white-space: nowrap;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16pt;
      margin-top: 8pt;
    }
    .payment-card {
      flex: 1;
      display: flex;
      gap: 12pt;
      align-items: center;
      border: 1pt solid var(--line);
      border-radius: 6pt;
      padding: 10pt 12pt;
      background-color: var(--surface);
    }
    .qr-box {
      padding: 4pt;
      background-color: #ffffff;
      border: 0.75pt solid #d1d5db;
      border-radius: 4pt;
      text-align: center;
    }
    .qr-caption {
      font-size: 6.5pt;
      font-family: "IBM Plex Mono", monospace;
      color: var(--soft);
      margin-top: 2pt;
    }
    .bank-info h4 {
      margin: 0 0 4pt 0;
      font-size: 8pt;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--ink);
    }
    .bank-info p {
      margin: 0 0 2.5pt 0;
      font-size: 7.15pt;
      color: var(--muted);
    }
    .totals-box {
      width: 205pt;
      border: 1pt solid var(--line);
      border-radius: 6pt;
      overflow: hidden;
    }
    .total-line {
      display: flex;
      justify-content: space-between;
      padding: 6pt 10pt;
      font-size: 8.5pt;
      border-bottom: 0.75pt solid var(--line);
    }
    .total-line span.lbl {
      color: var(--muted);
    }
    .total-line.grand {
      background-color: #111827;
      color: #ffffff;
      font-size: 10.2pt;
      font-weight: 700;
      border-bottom: none;
      padding: 8.5pt 10pt;
    }
    .total-line.grand span.lbl {
      color: #fca5a5;
    }
    .total-line.eur {
      background-color: #fef2f2;
      color: #991b1b;
      font-size: 8pt;
      font-weight: 700;
      border-bottom: none;
    }
    .notes-box {
      margin-top: 16pt;
      padding: 9pt 12pt;
      border-left: 3pt solid var(--crimson);
      background-color: #fff5f5;
      border-radius: 0 5pt 5pt 0;
      font-size: 7.9pt;
      color: #374151;
      break-inside: avoid;
    }
    .notes-box strong {
      color: var(--ink);
    }
    .sig-strip {
      display: flex;
      justify-content: space-between;
      margin-top: 18pt;
      padding-top: 10pt;
      border-top: 0.75pt solid var(--line);
      font-size: 7.6pt;
      color: var(--soft);
    }
    @media (max-width: 195mm) {
      body { font-size: 8.4pt; }
      .accent-bar { margin-bottom: 8pt; }
      .header { margin-bottom: 9pt; }
      .meta-grid { margin-bottom: 8pt; padding: 7pt 9pt; }
      .meta-col p { font-size: 7.7pt; }
      .totals-box { width: 162pt; }
      .summary-row { gap: 9pt; margin-top: 5pt; }
      .payment-card { padding: 7pt 9pt; gap: 8pt; }
      .qr-box svg { width: 56pt; height: 56pt; }
      .bank-info p { font-size: 6.6pt; }
      table.items { margin-bottom: 7pt; }
      table.items thead th, table.items tbody td { padding: 4.8pt 5pt; font-size: 7.6pt; }
      .item-desc { font-size: 7.1pt; }
      .total-line { padding: 4.5pt 8pt; font-size: 7.9pt; }
      .total-line.grand { padding: 6.5pt 8pt; font-size: 9.2pt; }
      .notes-box { margin-top: 7pt; padding: 6pt 9pt; font-size: 7.3pt; }
      .sig-strip { margin-top: 7pt; padding-top: 6pt; }
    }
    @media (max-width: 165mm) {
      body { font-size: 8.1pt; }
      .header { flex-direction: column; gap: 8pt; }
      .invoice-meta { text-align: left; }
      .doc-label { font-size: 13.5pt; }
      .company-name { font-size: 11.5pt; }
      .meta-grid { grid-template-columns: 1fr; gap: 7pt; padding: 8pt 10pt; }
      table.items thead th { font-size: 6.7pt; padding: 5pt 4pt; }
      table.items tbody td { font-size: 7.3pt; padding: 5.5pt 4pt; }
      .summary-row { display: block; }
      .totals-box { width: 100%; }
      .payment-card { width: 100%; flex: none; margin-bottom: 10pt; }
      .sig-strip { flex-direction: column; gap: 3pt; }
    }
    @media (min-width: 245mm) {
      body { font-size: 10pt; }
      .totals-box { width: 240pt; }
      .meta-grid { gap: 16pt; padding: 13pt 16pt; }
    }
    @media (min-width: 340mm) {
      body { font-size: 10.6pt; }
      .totals-box { width: 270pt; }
    }
    @media (max-height: 225mm) {
      .accent-bar { margin-bottom: 6pt; }
      .header { margin-bottom: 7pt; }
      .meta-grid { margin-bottom: 7pt; padding: 6pt 10pt; }
      table.items { margin-bottom: 6pt; }
      table.items thead th { padding: 5pt 7pt; }
      table.items tbody td { padding: 4pt 7pt; }
      .summary-row { margin-top: 4pt; }
      .payment-card { padding: 6pt 9pt; }
      .total-line { padding: 4pt 9pt; }
      .total-line.grand { padding: 6pt 9pt; }
      .notes-box { margin-top: 6pt; padding: 5.5pt 9pt; font-size: 7.4pt; }
      .sig-strip { margin-top: 6pt; padding-top: 5pt; }
    }
  </style>
</head>
<body>
  <div class="accent-bar"></div>

  <div class="header">
    <div class="brand-block">
      <svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
        <rect x="0" y="0" width="44" height="44" rx="9" fill="#111827"/>
        <path d="M11 10 H24 L33 19 V34 H11 Z" fill="#1f2937" stroke="#e5192e" stroke-width="1.8"/>
        <path d="M24 10 V19 H33 Z" fill="#e5192e"/>
        <circle cx="22" cy="26" r="4.5" fill="#ff4d5e"/>
        <rect x="15" y="15" width="7" height="2" rx="1" fill="#f9fafb"/>
      </svg>
      <div>
        <div class="company-name">Northstar Cloud Inc.</div>
        <p class="company-sub">548 Market Street, Suite 41200, San Francisco, CA 94104, USA</p>
        <p class="company-sub">EIN: 94-3810492 · EU VAT: CHE-412.890.114 · billing@northstar.cloud</p>
      </div>
    </div>
    <div class="invoice-meta">
      <div class="doc-label">INVOICE</div>
      <div class="status-badge">✓ PAID · SETTLED</div>
    </div>
  </div>

  <div class="meta-grid">
    <div class="meta-col">
      <h3>BILL TO</h3>
      <p><strong>Helios Robotics Corp.</strong></p>
      <p>301 Congress Ave, Floor 14</p>
      <p>Austin, TX 78701, United States</p>
      <p>Account ID: <span class="mono">HRC-ENT-0491</span></p>
    </div>
    <div class="meta-col">
      <h3>INVOICE DETAILS</h3>
      <p>Invoice No: <strong class="mono">NSC-2026-0842</strong></p>
      <p>PO Ref: <span class="mono">PO-2026-Q4-882</span></p>
      <p>Issue Date: <strong>December 27, 2026</strong></p>
      <p>Due Date: <strong>January 10, 2027</strong></p>
    </div>
    <div class="meta-col">
      <h3>CONTRACT &amp; CURRENCY</h3>
      <p>Plan: <strong>Enterprise Edge PDF</strong></p>
      <p>Period: <strong>December 2026 (Q4)</strong></p>
      <p>Currency: <strong>USD ($) · Ref EUR (€)</strong></p>
      <p>ECB Rate: <span class="mono">€1 = $1.0840</span></p>
    </div>
  </div>

  <table class="items">
    <thead>
      <tr>
        <th style="width: 46%;">DESCRIPTION</th>
        <th style="width: 15%;">PERIOD</th>
        <th class="num" style="width: 9%;">QTY</th>
        <th class="num" style="width: 15%;">UNIT PRICE</th>
        <th class="num" style="width: 15%;">AMOUNT ($)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>
          <div class="item-title">Enterprise PDF Cluster — Unlimited Wasm Workers</div>
          <div class="item-desc">Zero-import (caps: []) WebAssembly rendering · 2.5M pages/month SLA</div>
        </td>
        <td>Dec 01–31, 2026</td>
        <td class="num">1</td>
        <td class="num">$4,800.00</td>
        <td class="num">$4,800.00</td>
      </tr>
      <tr>
        <td>
          <div class="item-title">Multi-Region Edge Distribution (US-East + Frankfurt)</div>
          <div class="item-desc">Active-active global failover · Mean &lt; 6 ms cold-start latency</div>
        </td>
        <td>Dec 01–31, 2026</td>
        <td class="num">2</td>
        <td class="num">$950.00</td>
        <td class="num">$1,900.00</td>
      </tr>
      <tr>
        <td>
          <div class="item-title">SOC 2 Security Audit &amp; SSRF-Impossible Certification</div>
          <div class="item-desc">Deterministic SHA-256 verification and compile-time capability report</div>
        </td>
        <td>Q4 2026</td>
        <td class="num">1</td>
        <td class="num">$1,200.00</td>
        <td class="num">$1,200.00</td>
      </tr>
      <tr>
        <td>
          <div class="item-title">24/7 Priority Engineering &amp; Custom Font Subsetting</div>
          <div class="item-desc">Full Unicode TrueType subsetting (OpenType GPOS/GSUB) and SDK support</div>
        </td>
        <td>Dec 01–31, 2026</td>
        <td class="num">1</td>
        <td class="num">$650.00</td>
        <td class="num">$650.00</td>
      </tr>
    </tbody>
  </table>

  <div class="summary-row">
    <div class="payment-card">
      <div class="qr-box">
        ${INVOICE_QR}
        <div class="qr-caption">SEPA / ACH QR</div>
      </div>
      <div class="bank-info">
        <h4>PAYMENT &amp; VERIFICATION DETAILS</h4>
        <p><strong>Mercury Commercial Bank</strong> — San Francisco, CA</p>
        <p>ACH Routing / Acct: <span class="mono">021000021 · 9804128831</span></p>
        <p>IBAN (EUR): <span class="mono">CH93 0076 2011 6238 5295 7</span></p>
        <p>SWIFT / BIC: <span class="mono">UBSWCHZH80A</span> · Ref: <span class="mono">NSC-2026-0842</span></p>
      </div>
    </div>

    <div class="totals-box">
      <div class="total-line">
        <span class="lbl">Subtotal</span>
        <span class="mono">$8,550.00</span>
      </div>
      <div class="total-line">
        <span class="lbl">Tax (8.25%)</span>
        <span class="mono">$705.38</span>
      </div>
      <div class="total-line grand">
        <span class="lbl">TOTAL DUE</span>
        <span class="mono">$9,255.38</span>
      </div>
      <div class="total-line eur">
        <span class="lbl">EUR Equivalent</span>
        <span class="mono">€8,538.17</span>
      </div>
    </div>
  </div>

  <div class="notes-box">
    <strong>Note:</strong> Amount settled in full via ACH transfer on December 27, 2026. Generated deterministically by the <strong>bloodpdf</strong> pure-Blood (<code>caps: []</code>) engine with 0.9989 SSIM Chrome 159 visual parity, embedded TrueType UTF-8 subsetting, and searchable/copyable Unicode text streams.
  </div>

  <div class="sig-strip">
    <span>• 0 Wasm Host Import · caps: [] · SSRF-Impossible</span>
    <span class="mono">SHA-256 Deterministic Output ✓</span>
  </div>
</body>
</html>`;

// ============================================================================
// PRESET 2 — Multi-Page Executive Financial Report (3–4 pages)
// ============================================================================
function buildExecutiveReportHtml() {
  const subsidiaries = [
    ['EMEA Cloud Core', 'İstanbul / Frankfurt', '$14.82M', '$12.41M', '+38.4%', '86.2%', 'Exceeded'],
    ['North America Edge', 'New York / Virginia', '$16.40M', '$13.94M', '+44.1%', '85.0%', 'Exceeded'],
    ['DACH Enterprise', 'Berlin / Zürich', '$6.18M', '$5.11M', '+35.9%', '82.7%', 'On Track'],
    ['UK & Nordics', 'London / Stockholm', '$4.95M', '$4.18M', '+41.8%', '84.4%', 'Exceeded'],
    ['APAC Serverless', 'Tokyo / Singapore', '$3.85M', '$3.12M', '+49.2%', '81.0%', 'Exceeded'],
    ['LATAM Fintech', 'São Paulo / Mexico', '$2.40M', '$1.94M', '+31.6%', '80.8%', 'On Track'],
  ];

  // 42 quarterly subsidiary ledger lines to cleanly span Page 3 -> Page 4 with repeating <thead>
  const quarters = ['Q1 2025', 'Q2 2025', 'Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026'];
  let ledgerRows = '';
  let idx = 1;
  for (let q = 0; q < quarters.length; q++) {
    for (let s = 0; s < 5; s++) {
      const sub = subsidiaries[(q + s) % subsidiaries.length];
      const base = 1.65 + q * 0.24 + s * 0.31;
      const rev = base.toFixed(2);
      const cost = (base * (0.145 + (s % 3) * 0.012)).toFixed(2);
      const ebitda = (base - Number(cost)).toFixed(2);
      const margin = (((Number(ebitda) / base) * 100)).toFixed(1);
      const status = Number(margin) >= 84.0 ? 'Strong' : 'Target';
      const badgeCls = status === 'Strong' ? 'pill-ok' : 'pill-mid';
      ledgerRows += `<tr>
        <td class="mono">LDG-${String(idx).padStart(3, '0')}</td>
        <td><strong>${sub[0]}</strong></td>
        <td class="mono">${quarters[q]}</td>
        <td class="num">$${rev}M</td>
        <td class="num">$${cost}M</td>
        <td class="num">$${ebitda}M</td>
        <td class="num">${margin}%</td>
        <td><span class="pill ${badgeCls}">${status}</span></td>
      </tr>\n`;
      idx++;
    }
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Kronos Ventures — Q4 2026 Executive Financial Report</title>
  <meta name="author" content="Kronos Ventures Finance Office" />
  <style>
    :root {
      --crimson: #c8102e;
      --crimson-dark: #881337;
      --ink: #0f172a;
      --muted: #475569;
      --line: #e2e8f0;
      --surface: #f8fafc;
    }
    @page {
      size: A4 portrait;
      margin: 18mm 15mm 18mm 15mm;
      @top-left {
        content: "KRONOS VENTURES · Q4 2026 EXECUTIVE FINANCIAL REPORT";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7pt;
        color: #64748b;
      }
      @top-right {
        content: "BOARD CONFIDENTIAL";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7pt;
        font-weight: 700;
        color: #c8102e;
      }
      @bottom-left {
        content: "Deterministic PDF/1.7 · Generated by bloodpdf v1.0.0";
        font-family: "IBM Plex Sans", sans-serif;
        font-size: 7.5pt;
        color: #64748b;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.5pt;
        font-weight: 700;
        color: #0f172a;
      }
    }
    @page :first {
      margin-top: 14mm;
      @top-left { content: ""; }
      @top-right { content: ""; }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", sans-serif;
      font-size: 9pt;
      line-height: 1.48;
      color: var(--ink);
    }
    .cover-banner {
      background: linear-gradient(135deg, #0b090e 0%, #2a0a14 60%, #991b1b 100%);
      color: #ffffff;
      padding: 20pt 22pt;
      border-radius: 8pt;
      margin-bottom: 16pt;
    }
    .cover-kicker {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.5pt;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #fca5a5;
      margin-bottom: 5pt;
    }
    .cover-title {
      font-size: 20pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin: 0 0 6pt 0;
      color: #ffffff;
    }
    .cover-sub {
      font-size: 9.2pt;
      color: #e2e8f0;
      margin: 0;
    }
    h1 {
      font-size: 13.5pt;
      font-weight: 700;
      color: var(--ink);
      border-bottom: 1.5pt solid var(--crimson);
      padding-bottom: 4pt;
      margin: 14pt 0 9pt 0;
    }
    h2 {
      font-size: 10.8pt;
      font-weight: 700;
      color: #1e293b;
      margin: 12pt 0 6pt 0;
    }
    h3 {
      font-size: 9.2pt;
      font-weight: 700;
      color: var(--crimson);
      margin: 9pt 0 4pt 0;
    }
    p { margin: 0 0 7pt 0; color: #334155; }
    .kpi-grid {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr 1fr;
      gap: 9pt;
      margin: 10pt 0 14pt 0;
    }
    .kpi-card {
      border: 1pt solid var(--line);
      border-top: 2.5pt solid var(--crimson);
      border-radius: 6pt;
      padding: 9pt 10pt;
      background-color: var(--surface);
      break-inside: avoid;
    }
    .kpi-label {
      font-size: 7pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }
    .kpi-val {
      font-family: "IBM Plex Mono", monospace;
      font-size: 14.5pt;
      font-weight: 700;
      color: var(--ink);
      margin: 3pt 0 2pt 0;
    }
    .kpi-delta {
      font-size: 7.5pt;
      font-weight: 700;
      color: #047857;
    }
    table.data {
      width: 100%;
      border-collapse: collapse;
      margin: 8pt 0 12pt 0;
      font-size: 8pt;
    }
    table.data thead th {
      background-color: #0f172a;
      color: #ffffff;
      text-align: left;
      padding: 6pt 7pt;
      font-size: 7.2pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    table.data thead th.num { text-align: right; }
    table.data tbody td {
      padding: 5.2pt 7pt;
      border-bottom: 0.6pt solid var(--line);
    }
    table.data tbody tr:nth-child(even) td {
      background-color: #f8fafc;
    }
    td.num {
      text-align: right;
      font-family: "IBM Plex Mono", monospace;
    }
    .mono { font-family: "IBM Plex Mono", monospace; }
    .pill {
      display: inline-block;
      padding: 1.5pt 6pt;
      border-radius: 99pt;
      font-size: 6.8pt;
      font-weight: 700;
      white-space: nowrap;
    }
    .pill-ok { background-color: #ecfdf5; color: #047857; }
    .pill-mid { background-color: #eff6ff; color: #1d4ed8; }
    .chart-card {
      border: 1pt solid var(--line);
      border-radius: 6pt;
      padding: 11pt 12pt;
      background-color: #ffffff;
      margin-bottom: 12pt;
      break-inside: avoid;
    }
    .chart-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 6pt;
    }
    .chart-title {
      font-size: 9.5pt;
      font-weight: 700;
      color: var(--ink);
    }
    .chart-sub {
      font-size: 7.5pt;
      color: var(--muted);
    }
    .page-break {
      break-before: page;
    }
    .callout-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10pt;
      margin-top: 10pt;
    }
    .callout {
      border: 1pt solid var(--line);
      border-left: 3pt solid var(--crimson);
      border-radius: 0 5pt 5pt 0;
      padding: 9pt 11pt;
      background-color: var(--surface);
      break-inside: avoid;
    }
    .callout h3 { margin-top: 0; }
    .chart-card svg { max-width: 100%; height: auto; display: block; }
    @media (max-width: 195mm) {
      .kpi-grid { grid-template-columns: 1fr 1fr; }
      .chart-card svg { width: 100%; height: auto; }
      table.data { font-size: 7.4pt; }
    }
    @media (max-width: 165mm) {
      body { font-size: 8.1pt; }
      .cover-banner { padding: 13pt 14pt; }
      .cover-title { font-size: 15pt; }
      .kpi-val { font-size: 12pt; }
      .callout-grid { grid-template-columns: 1fr; }
      .chart-head { flex-direction: column; gap: 2pt; }
      table.data thead th, table.data tbody td { padding: 4pt 4pt; font-size: 6.8pt; }
    }
    @media (min-width: 245mm) {
      body { font-size: 9.8pt; }
      .cover-title { font-size: 22pt; }
      .chart-card svg { width: 100%; height: auto; }
    }
    @media (min-width: 340mm) {
      body { font-size: 10.6pt; }
      .kpi-grid { gap: 14pt; }
      .callout-grid { gap: 16pt; }
    }
    @media (max-height: 225mm) {
      .cover-banner { padding: 13pt 16pt; margin-bottom: 10pt; }
      .kpi-grid { margin: 7pt 0 9pt 0; }
    }
  </style>
</head>
<body>
  <div class="cover-banner">
    <div class="cover-kicker">KRONOS VENTURES · BOARD OF DIRECTORS PACKAGE · FY2026</div>
    <div class="cover-title">Q4 2026 Executive Financial Report</div>
    <p class="cover-sub">Consolidated Annual Recurring Revenue, Gross Margin Expansion, Subsidiary Ledger &amp; FY2027 Capital Allocation Guidance</p>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Annual Recurring Rev</div>
      <div class="kpi-val">$48.6M</div>
      <div class="kpi-delta">↗ +41.2% YoY</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Gross Margin</div>
      <div class="kpi-val">84.8%</div>
      <div class="kpi-delta">↗ +320 bps YoY</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Dollar Retention</div>
      <div class="kpi-val">126.4%</div>
      <div class="kpi-delta">↗ Enterprise 134%</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Free Cash Flow</div>
      <div class="kpi-val">$11.4M</div>
      <div class="kpi-delta">↗ 23.5% FCF Margin</div>
    </div>
  </div>

  <h1>1. Executive Summary</h1>
  <p>Kronos Ventures concluded FY2026 with <strong>$48.6 million</strong> in Annual Recurring Revenue, outperforming the revised Q3 board plan by $2.1M (+4.5%). Growth was led by enterprise migrations away from legacy headless-browser rendering clusters toward zero-import WebAssembly compute, cutting infrastructure COGS per million documents by 68%.</p>
  <p>Operating leverage accelerated in the second half of the year: consolidated gross margin reached <strong>84.8%</strong> while Rule-of-40 performance climbed to <strong>64.7%</strong>. Cash and marketable securities ended Q4 at $74.2M with zero long-term debt.</p>

  <h2>1.1 Regional Subsidiary Summary (FY2026)</h2>
  <table class="data">
    <thead>
      <tr>
        <th>Operating Unit</th>
        <th>Primary Hubs</th>
        <th class="num">FY26 ARR</th>
        <th class="num">Recognized Rev</th>
        <th class="num">YoY Growth</th>
        <th class="num">Gross Margin</th>
        <th>Plan Status</th>
      </tr>
    </thead>
    <tbody>
      ${subsidiaries.map((s) => `<tr>
        <td><strong>${s[0]}</strong></td>
        <td>${s[1]}</td>
        <td class="num">${s[2]}</td>
        <td class="num">${s[3]}</td>
        <td class="num">${s[4]}</td>
        <td class="num">${s[5]}</td>
        <td><span class="pill ${s[6] === 'Exceeded' ? 'pill-ok' : 'pill-mid'}">${s[6]}</span></td>
      </tr>`).join('\n')}
    </tbody>
  </table>

  <div class="page-break"></div>
  <h1>2. Revenue &amp; Margin Analytics</h1>
  <p>The charts below illustrate eight consecutive quarters of top-line expansion and structural gross margin improvement following the rollout of our deterministic edge engine across EMEA, North America, and APAC regions.</p>

  <h2>2.1 Quarterly Revenue Growth (FY2025 Q1 – FY2026 Q4)</h2>
  <div class="chart-card">
    <div class="chart-head">
      <span class="chart-title">Quarterly Recognized Revenue ($ Millions)</span>
      <span class="chart-sub">Vector inline SVG Bar Chart · 8-Quarter Series</span>
    </div>
    <svg xmlns="http://www.w3.org/2000/svg" width="470" height="175" viewBox="0 0 470 175">
      <rect x="0" y="0" width="470" height="175" fill="#ffffff"/>
      <line x1="42" y1="20" x2="455" y2="20" stroke="#e2e8f0" stroke-width="0.8"/>
      <line x1="42" y1="55" x2="455" y2="55" stroke="#e2e8f0" stroke-width="0.8"/>
      <line x1="42" y1="90" x2="455" y2="90" stroke="#e2e8f0" stroke-width="0.8"/>
      <line x1="42" y1="125" x2="455" y2="125" stroke="#e2e8f0" stroke-width="0.8"/>
      <line x1="42" y1="148" x2="455" y2="148" stroke="#94a3b8" stroke-width="1"/>
      <text x="36" y="24" font-size="8" fill="#64748b" text-anchor="end">$15M</text>
      <text x="36" y="59" font-size="8" fill="#64748b" text-anchor="end">$11M</text>
      <text x="36" y="94" font-size="8" fill="#64748b" text-anchor="end">$7M</text>
      <text x="36" y="129" font-size="8" fill="#64748b" text-anchor="end">$3M</text>
      <rect x="58"  y="96" width="32" height="52" rx="3" fill="#94a3b8"/>
      <rect x="108" y="88" width="32" height="60" rx="3" fill="#94a3b8"/>
      <rect x="158" y="79" width="32" height="69" rx="3" fill="#64748b"/>
      <rect x="208" y="68" width="32" height="80" rx="3" fill="#475569"/>
      <rect x="258" y="59" width="32" height="89" rx="3" fill="#be123c"/>
      <rect x="308" y="48" width="32" height="100" rx="3" fill="#c8102e"/>
      <rect x="358" y="36" width="32" height="112" rx="3" fill="#e11d48"/>
      <rect x="408" y="23" width="32" height="125" rx="3" fill="#9f1239"/>
      <text x="74"  y="92" font-size="7.5" font-weight="bold" fill="#334155" text-anchor="middle">6.2</text>
      <text x="124" y="84" font-size="7.5" font-weight="bold" fill="#334155" text-anchor="middle">7.1</text>
      <text x="174" y="75" font-size="7.5" font-weight="bold" fill="#334155" text-anchor="middle">8.2</text>
      <text x="224" y="64" font-size="7.5" font-weight="bold" fill="#334155" text-anchor="middle">9.4</text>
      <text x="274" y="55" font-size="7.5" font-weight="bold" fill="#9f1239" text-anchor="middle">10.4</text>
      <text x="324" y="44" font-size="7.5" font-weight="bold" fill="#9f1239" text-anchor="middle">11.7</text>
      <text x="374" y="32" font-size="7.5" font-weight="bold" fill="#9f1239" text-anchor="middle">13.1</text>
      <text x="424" y="19" font-size="7.5" font-weight="bold" fill="#9f1239" text-anchor="middle">14.6</text>
      <text x="74"  y="163" font-size="7.5" fill="#475569" text-anchor="middle">25Q1</text>
      <text x="124" y="163" font-size="7.5" fill="#475569" text-anchor="middle">25Q2</text>
      <text x="174" y="163" font-size="7.5" fill="#475569" text-anchor="middle">25Q3</text>
      <text x="224" y="163" font-size="7.5" fill="#475569" text-anchor="middle">25Q4</text>
      <text x="274" y="163" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q1</text>
      <text x="324" y="163" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q2</text>
      <text x="374" y="163" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q3</text>
      <text x="424" y="163" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q4</text>
    </svg>
  </div>

  <h2>2.2 Gross Margin &amp; Net Retention Trajectory</h2>
  <div class="chart-card">
    <div class="chart-head">
      <span class="chart-title">Gross Margin (%) vs Operating Margin (%)</span>
      <span class="chart-sub">Vector inline SVG Line Chart · Crimson = Gross, Slate = Operating</span>
    </div>
    <svg xmlns="http://www.w3.org/2000/svg" width="470" height="170" viewBox="0 0 470 170">
      <rect x="0" y="0" width="470" height="170" fill="#ffffff"/>
      <line x1="42" y1="20" x2="455" y2="20" stroke="#e2e8f0" stroke-width="0.8"/>
      <line x1="42" y1="58" x2="455" y2="58" stroke="#e2e8f0" stroke-width="0.8"/>
      <line x1="42" y1="96" x2="455" y2="96" stroke="#e2e8f0" stroke-width="0.8"/>
      <line x1="42" y1="138" x2="455" y2="138" stroke="#94a3b8" stroke-width="1"/>
      <text x="36" y="24" font-size="8" fill="#64748b" text-anchor="end">90%</text>
      <text x="36" y="62" font-size="8" fill="#64748b" text-anchor="end">60%</text>
      <text x="36" y="100" font-size="8" fill="#64748b" text-anchor="end">30%</text>
      <text x="36" y="140" font-size="8" fill="#64748b" text-anchor="end">0%</text>
      <polygon points="74,40 124,38 174,36 224,34 274,31 324,29 374,27 424,25 424,138 74,138" fill="#ffe4e6" fill-opacity="0.55"/>
      <polyline points="74,40 124,38 174,36 224,34 274,31 324,29 374,27 424,25" fill="none" stroke="#c8102e" stroke-width="2.2"/>
      <polyline points="74,119 124,116 174,112 224,108 274,103 324,98 374,94 424,89" fill="none" stroke="#0f172a" stroke-width="2" stroke-dasharray="4 3"/>
      <circle cx="74" cy="40" r="3" fill="#c8102e"/>
      <circle cx="124" cy="38" r="3" fill="#c8102e"/>
      <circle cx="174" cy="36" r="3" fill="#c8102e"/>
      <circle cx="224" cy="34" r="3" fill="#c8102e"/>
      <circle cx="274" cy="31" r="3" fill="#c8102e"/>
      <circle cx="324" cy="29" r="3" fill="#c8102e"/>
      <circle cx="374" cy="27" r="3" fill="#c8102e"/>
      <circle cx="424" cy="25" r="3.6" fill="#c8102e"/>
      <circle cx="74" cy="119" r="2.6" fill="#0f172a"/>
      <circle cx="174" cy="112" r="2.6" fill="#0f172a"/>
      <circle cx="274" cy="103" r="2.6" fill="#0f172a"/>
      <circle cx="424" cy="89" r="3.2" fill="#0f172a"/>
      <text x="424" y="16" font-size="7.5" font-weight="bold" fill="#c8102e" text-anchor="middle">84.8%</text>
      <text x="424" y="82" font-size="7.5" font-weight="bold" fill="#0f172a" text-anchor="middle">24.2%</text>
      <text x="74"  y="156" font-size="7.5" fill="#475569" text-anchor="middle">25Q1</text>
      <text x="124" y="156" font-size="7.5" fill="#475569" text-anchor="middle">25Q2</text>
      <text x="174" y="156" font-size="7.5" fill="#475569" text-anchor="middle">25Q3</text>
      <text x="224" y="156" font-size="7.5" fill="#475569" text-anchor="middle">25Q4</text>
      <text x="274" y="156" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q1</text>
      <text x="324" y="156" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q2</text>
      <text x="374" y="156" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q3</text>
      <text x="424" y="156" font-size="7.5" fill="#0f172a" text-anchor="middle">26Q4</text>
    </svg>
  </div>

  <div class="callout-grid">
    <div class="callout">
      <h3>Infrastructure Efficiency</h3>
      <p>Replacing headless Chrome containers with zero-import Wasm workers reduced compute memory footprints from 512 MB per pod to under 8 MB — expanding hosting gross margin by +320 bps.</p>
    </div>
    <div class="callout">
      <h3>Enterprise Expansion</h3>
      <p>Customers on >$250k ACV contracts grew from 34 to 58 (+71% YoY), driven by regulated fintech and government e-invoicing teams requiring deterministic, SSRF-impossible PDF pipelines.</p>
    </div>
  </div>

  <div class="page-break"></div>
  <h1>3. Detailed Subsidiary Ledger (Multi-Page Repeating Header)</h1>
  <p>The ledger below spans multiple pages to verify automatic pagination and repeating <code>&lt;thead&gt;</code> header continuity across every page boundary.</p>

  <table class="data">
    <thead>
      <tr>
        <th style="width: 11%;">Entry ID</th>
        <th style="width: 21%;">Subsidiary</th>
        <th style="width: 12%;">Quarter</th>
        <th class="num" style="width: 12%;">Revenue</th>
        <th class="num" style="width: 11%;">COGS</th>
        <th class="num" style="width: 12%;">EBITDA</th>
        <th class="num" style="width: 9%;">Margin</th>
        <th style="width: 12%;">Tier</th>
      </tr>
    </thead>
    <tbody>
      ${ledgerRows}
    </tbody>
  </table>

  <h1>4. Risk Outlook &amp; FY2027 Guidance</h1>
  <p>For FY2027, management guides to <strong>$66.5M–$69.0M ARR</strong> (+37–42% YoY) with sustained gross margins above 85% and free cash flow margin of 25–27%. Key focus areas include sovereign EU cloud expansion, automated SOC-2 Type II evidence exports, and multi-language CJK/RTL typography packs.</p>
</body>
</html>`;
}

// ============================================================================
// PRESET 3 — Modern 2-Column CV / Resume (CSS Grid + Flexbox + SVG Avatar)
// ============================================================================
const PRESET_RESUME_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Elena Rostova — Principal Systems Architect</title>
  <meta name="author" content="Elena Rostova" />
  <style>
    :root {
      --obsidian: #11131a;
      --slate: #1e2330;
      --crimson: #d91b34;
      --crimson-soft: #fef2f2;
      --ink: #0f172a;
      --muted: #475569;
      --line: #e2e8f0;
    }
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", sans-serif;
      font-size: 8.6pt;
      line-height: 1.44;
      color: var(--ink);
      background-color: #ffffff;
    }
    .cv-grid {
      display: grid;
      grid-template-columns: 196pt 1fr;
      min-height: 100vh;
    }
    .sidebar {
      background-color: var(--obsidian);
      color: #e2e8f0;
      padding: 24pt 18pt 20pt 18pt;
      min-height: 100vh;
    }
    .avatar-wrap {
      display: flex;
      align-items: center;
      gap: 11pt;
      margin-bottom: 16pt;
      padding-bottom: 14pt;
      border-bottom: 1pt solid #2a3040;
    }
    .side-name {
      font-size: 14.5pt;
      font-weight: 700;
      color: #ffffff;
      line-height: 1.15;
      margin: 0 0 3pt 0;
    }
    .side-role {
      font-size: 7.8pt;
      color: #fda4af;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin: 0;
    }
    .side-sec {
      margin-bottom: 15pt;
    }
    .side-sec h2 {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.3pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.12em;
      color: #ff5b6e;
      margin: 0 0 7pt 0;
      padding-bottom: 3pt;
      border-bottom: 0.75pt solid #2a3040;
    }
    .contact-item {
      display: flex;
      align-items: center;
      gap: 6pt;
      font-size: 7.8pt;
      color: #cbd5e1;
      margin-bottom: 4.5pt;
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 4.5pt;
    }
    .pill {
      display: inline-block;
      background-color: #1e2433;
      border: 0.75pt solid #364156;
      color: #f1f5f9;
      border-radius: 99pt;
      padding: 2pt 7pt;
      font-size: 7.1pt;
      font-family: "IBM Plex Mono", monospace;
    }
    .pill.accent {
      background-color: #3a111a;
      border-color: #e11d48;
      color: #fecdd3;
    }
    .lang-row {
      margin-bottom: 6pt;
    }
    .lang-head {
      display: flex;
      justify-content: space-between;
      font-size: 7.7pt;
      margin-bottom: 2.5pt;
      color: #e2e8f0;
    }
    .lang-track {
      height: 4pt;
      background-color: #273042;
      border-radius: 99pt;
      overflow: hidden;
    }
    .lang-fill {
      height: 4pt;
      background-color: #e11d48;
      border-radius: 99pt;
    }
    .edu-title {
      font-weight: 700;
      color: #ffffff;
      font-size: 8.1pt;
    }
    .edu-sub {
      font-size: 7.5pt;
      color: #94a3b8;
      margin-bottom: 7pt;
    }
    .main {
      padding: 24pt 24pt 20pt 22pt;
    }
    .main-header {
      margin-bottom: 14pt;
      padding-bottom: 11pt;
      border-bottom: 1.5pt solid var(--crimson);
    }
    .summary-title {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.4pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.12em;
      color: var(--crimson);
      margin: 0 0 4pt 0;
    }
    .summary-text {
      margin: 0;
      font-size: 8.8pt;
      color: #334155;
      line-height: 1.5;
    }
    .main-sec {
      margin-bottom: 14pt;
    }
    .main-sec h2 {
      font-size: 10.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--ink);
      margin: 0 0 9pt 0;
      display: flex;
      align-items: center;
      gap: 6pt;
    }
    .role-card {
      border-left: 2.2pt solid var(--crimson);
      padding-left: 10pt;
      margin-bottom: 11pt;
      break-inside: avoid;
    }
    .role-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 2pt;
    }
    .role-title {
      font-size: 9.6pt;
      font-weight: 700;
      color: var(--ink);
    }
    .role-date {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.4pt;
      color: var(--crimson);
      font-weight: 700;
    }
    .role-org {
      font-size: 8.1pt;
      font-weight: 700;
      color: var(--muted);
      margin-bottom: 4pt;
    }
    ul.bullets {
      margin: 0;
      padding-left: 12pt;
      color: #334155;
    }
    ul.bullets li {
      margin-bottom: 3pt;
      font-size: 8.2pt;
    }
    .proj-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8pt;
    }
    .proj-card {
      border: 0.8pt solid var(--line);
      border-radius: 5pt;
      padding: 8pt 9pt;
      background-color: #f8fafc;
    }
    .proj-name {
      font-weight: 700;
      font-size: 8.4pt;
      color: var(--ink);
      margin-bottom: 2pt;
    }
    .proj-meta {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7pt;
      color: var(--crimson);
      margin-bottom: 3pt;
    }
    .proj-desc {
      font-size: 7.7pt;
      color: var(--muted);
      margin: 0;
    }
    @media (max-width: 195mm) {
      .cv-grid { grid-template-columns: 162pt 1fr; }
      .sidebar { padding: 18pt 13pt; }
      .main { padding: 18pt 16pt; }
      .proj-grid { grid-template-columns: 1fr; }
    }
    @media (max-width: 165mm) {
      body { font-size: 8pt; line-height: 1.36; }
      .cv-grid { grid-template-columns: 1fr; min-height: auto; }
      .sidebar { min-height: auto; padding: 12pt 14pt; }
      .main { padding: 11pt 14pt; }
      .main-header { margin-bottom: 7pt; padding-bottom: 6pt; }
      .main-sec { margin-bottom: 7pt; }
      .main-sec h2 { margin-bottom: 5pt; font-size: 9.5pt; }
      .role-card { margin-bottom: 6pt; }
      ul.bullets li { margin-bottom: 1.5pt; font-size: 7.7pt; }
      .proj-grid { grid-template-columns: 1fr 1fr; gap: 6pt; }
      .proj-card { padding: 6pt 7pt; }
      .role-top { flex-direction: column; gap: 1pt; }
    }
    @media (min-width: 245mm) {
      .cv-grid { grid-template-columns: 225pt 1fr; }
      body { font-size: 9.2pt; }
      .sidebar { padding: 24pt 20pt; }
      .main { padding: 24pt 28pt; }
    }
    @media (min-width: 340mm) {
      .cv-grid { grid-template-columns: 260pt 1fr; }
      .proj-grid { grid-template-columns: 1fr 1fr 1fr; }
      body { font-size: 10pt; }
    }
    @media (max-height: 225mm) {
      .sidebar { padding: 14pt 14pt; }
      .side-sec { margin-bottom: 9pt; }
      .avatar-wrap { margin-bottom: 10pt; padding-bottom: 9pt; }
      .main { padding: 14pt 18pt; }
      .main-header { margin-bottom: 9pt; padding-bottom: 7pt; }
      .main-sec { margin-bottom: 9pt; }
      .role-card { margin-bottom: 7pt; }
    }
  </style>
</head>
<body>
  <div class="cv-grid">
    <aside class="sidebar">
      <div class="avatar-wrap">
        <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
          <defs>
            <linearGradient id="av" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#e11d48"/>
              <stop offset="100%" stop-color="#881337"/>
            </linearGradient>
          </defs>
          <circle cx="24" cy="24" r="23" fill="url(#av)" stroke="#fda4af" stroke-width="1.5"/>
          <circle cx="24" cy="24" r="18" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1"/>
          <text x="24" y="29" font-size="16" font-weight="bold" fill="#ffffff" text-anchor="middle">ER</text>
        </svg>
        <div>
          <div class="side-name">Elena Rostova</div>
          <div class="side-role">Principal Systems Architect</div>
        </div>
      </div>

      <div class="side-sec">
        <h2>Contact</h2>
        <div class="contact-item">• Zürich, Switzerland / San Francisco, CA</div>
        <div class="contact-item">• elena.rostova@northstar.dev</div>
        <div class="contact-item">• github.com/erostova-sys</div>
        <div class="contact-item">• +41 44 580 20 26</div>
      </div>

      <div class="side-sec">
        <h2>Core Languages</h2>
        <div class="pills">
          <span class="pill accent">Blood</span>
          <span class="pill accent">Rust</span>
          <span class="pill accent">WebAssembly</span>
          <span class="pill">C / C++20</span>
          <span class="pill">TypeScript</span>
          <span class="pill">LLVM IR</span>
          <span class="pill">Zig</span>
        </div>
      </div>

      <div class="side-sec">
        <h2>Systems &amp; Edge</h2>
        <div class="pills">
          <span class="pill">Capability Sandboxing</span>
          <span class="pill">PDF / TrueType</span>
          <span class="pill">Layout Engines</span>
          <span class="pill">Cloudflare Workers</span>
          <span class="pill">Formal Verification</span>
          <span class="pill">Zero-Copy IPC</span>
        </div>
      </div>

      <div class="side-sec">
        <h2>Spoken Languages</h2>
        <div class="lang-row">
          <div class="lang-head"><span>English</span><span>Native</span></div>
          <div class="lang-track"><div class="lang-fill" style="width: 100%;"></div></div>
        </div>
        <div class="lang-row">
          <div class="lang-head"><span>Deutsch</span><span>C2 Fluent</span></div>
          <div class="lang-track"><div class="lang-fill" style="width: 96%;"></div></div>
        </div>
        <div class="lang-row">
          <div class="lang-head"><span>Français</span><span>B2 Professional</span></div>
          <div class="lang-track"><div class="lang-fill" style="width: 72%;"></div></div>
        </div>
      </div>

      <div class="side-sec">
        <h2>Education</h2>
        <div class="edu-title">M.Sc. Computer Science</div>
        <div class="edu-sub">ETH Zürich · 2017–2019<br/>Thesis: Capability-Safe Wasm Isolation</div>
        <div class="edu-title">B.Sc. Computer Engineering</div>
        <div class="edu-sub">TU Munich · 2013–2017<br/>High Honor · GPA 3.94 / 4.00</div>
      </div>
    </aside>

    <main class="main">
      <div class="main-header">
        <div class="summary-title">Executive Profile</div>
        <p class="summary-text">Systems architect with 9+ years designing deterministic compilers, zero-trust WebAssembly runtimes, and high-throughput document rendering engines. Proven track record replacing multi-hundred-megabyte browser fleets with sub-megabyte, memory-safe binaries serving 40M+ monthly financial documents with zero SSRF attack surface.</p>
      </div>

      <section class="main-sec">
        <h2>Professional Experience</h2>

        <div class="role-card">
          <div class="role-top">
            <span class="role-title">Principal Systems Architect</span>
            <span class="role-date">2023 — PRESENT</span>
          </div>
          <div class="role-org">Northstar Cloud Inc. · Zürich &amp; San Francisco</div>
          <ul class="bullets">
            <li>Architected a pure-Blood (<code>caps: []</code>) HTML/CSS-to-PDF engine compiling to a single zero-import WebAssembly binary, cutting p99 invoice render latency from 420 ms (Headless Chrome) to <strong>3.8 ms</strong>.</li>
            <li>Eliminated an entire class of SSRF and local-file-inclusion vulnerabilities by enforcing zero host syscalls at compile time across the HTML5, CSS3, TrueType subsetter, and PDF 1.7 writer pipeline.</li>
            <li>Led 14 systems engineers across Zürich and San Francisco; delivered 99.995% availability across Cloudflare Workers and bare-metal ARM64 clusters.</li>
          </ul>
        </div>

        <div class="role-card">
          <div class="role-top">
            <span class="role-title">Staff Runtime Engineer — Edge Compute</span>
            <span class="role-date">2020 — 2023</span>
          </div>
          <div class="role-org">Helios Cloud Infrastructure · Berlin, Germany</div>
          <ul class="bullets">
            <li>Built deterministic instruction-metered Wasm sandboxes executing untrusted customer plugins with strict memory quotas and reproducible snapshots.</li>
            <li>Designed a zero-copy TrueType glyph subsetting &amp; OpenType shaping microservice supporting Latin, European, Cyrillic, and Greek scripts at 18,000 docs/sec per node.</li>
            <li>Reduced fleet container image sizes from 1.2 GB to 4.8 MB, saving €480K/year in egress and memory reservation costs.</li>
          </ul>
        </div>

        <div class="role-card">
          <div class="role-top">
            <span class="role-title">Senior Compiler &amp; Graphics Engineer</span>
            <span class="role-date">2018 — 2020</span>
          </div>
          <div class="role-org">Alpine FinTech Systems · Geneva &amp; London</div>
          <ul class="bullets">
            <li>Implemented an embedded PDF/A invoice signing &amp; vector graphics generator compliant with European PEPPOL and Swiss QR-bill standards.</li>
            <li>Authored an SIMD-accelerated RFC 1951 DEFLATE encoder achieving 2.4× higher throughput on transactional banking statements.</li>
          </ul>
        </div>
      </section>

      <section class="main-sec">
        <h2>Selected Open-Source &amp; Publications</h2>
        <div class="proj-grid">
          <div class="proj-card">
            <div class="proj-name">bloodpdf — Zero-Import PDF Engine</div>
            <div class="proj-meta">Blood · Wasm · MIT · 0 Host Imports</div>
            <p class="proj-desc">Pure-Blood HTML5 + CSS3 Grid/Flex/Paged Media renderer with TrueType UTF-8 subsetting and deterministic PDF 1.7 output.</p>
          </div>
          <div class="proj-card">
            <div class="proj-name">Wasm-Isolated Document Pipelines</div>
            <div class="proj-meta">EuroSys Workshop 2025 · Best Paper</div>
            <p class="proj-desc">Formal security analysis proving compile-time capability elimination outperforms seccomp/gVisor for untrusted HTML rendering.</p>
          </div>
        </div>
      </section>
    </main>
  </div>
</body>
</html>`;

// ============================================================================
// PRESET 4 — Boarding Pass & Event Ticket (Flexbox + Dashed Tear Line + SVG Barcode)
// ============================================================================
const TICKET_BARCODE = buildVectorBarcodeSvg(0x190704a, 240, 38, '#0f172a');
const TICKET_QR = buildVectorQrSvg(0x7c1907, 68, '#0f172a', '#ffffff');
const CONF_QR = buildVectorQrSvg(0xb100dc0f, 70, '#ffffff', '#140c10');

const PRESET_TICKET_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Boarding Pass IST → ZRH &amp; BLOODCONF 2026 VIP Pass</title>
  <meta name="author" content="Crimson Air &amp; BLOODCONF" />
  <style>
    :root {
      --crimson: #d91b34;
      --crimson-dark: #881337;
      --obsidian: #100c11;
      --ink: #0f172a;
      --muted: #64748b;
      --line: #cbd5e1;
    }
    @page {
      size: A4 portrait;
      margin: 15mm 14mm 15mm 14mm;
      @bottom-center {
        content: "Vector SVG Barcode & QR · Zero External Assets · bloodpdf v1.0.0";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.2pt;
        color: #64748b;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", sans-serif;
      color: var(--ink);
      font-size: 9pt;
    }
    .sheet-title {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 14pt;
      padding-bottom: 6pt;
      border-bottom: 1pt solid #e2e8f0;
    }
    .sheet-title h1 {
      margin: 0;
      font-size: 12pt;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .sheet-title span {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.5pt;
      color: var(--muted);
    }

    /* Boarding Pass Card */
    .pass {
      display: flex;
      border: 1.2pt solid #cbd5e1;
      border-radius: 10pt;
      overflow: hidden;
      background-color: #ffffff;
      margin-bottom: 22pt;
      break-inside: avoid;
    }
    .pass-main {
      flex: 1;
      display: flex;
      flex-direction: column;
    }
    .pass-stub {
      width: 158pt;
      border-left: 1.6pt dashed #94a3b8;
      background-color: #f8fafc;
      display: flex;
      flex-direction: column;
    }
    .pass-head {
      background: linear-gradient(90deg, #111827 0%, #7f1d1d 65%, #c8102e 100%);
      color: #ffffff;
      padding: 10pt 14pt;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .airline {
      display: flex;
      align-items: center;
      gap: 7pt;
      font-weight: 700;
      font-size: 10.5pt;
      letter-spacing: 0.06em;
    }
    .cabin-badge {
      background-color: #ffffff;
      color: #991b1b;
      padding: 2pt 7pt;
      border-radius: 99pt;
      font-size: 7pt;
      font-weight: 700;
      letter-spacing: 0.06em;
    }
    .stub-head {
      background-color: #c8102e;
      color: #ffffff;
      padding: 10pt 12pt;
      font-weight: 700;
      font-size: 8.2pt;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      text-align: center;
    }
    .pass-body {
      padding: 13pt 14pt 12pt 14pt;
    }
    .route-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12pt;
    }
    .airport-code {
      font-family: "IBM Plex Mono", monospace;
      font-size: 25pt;
      font-weight: 700;
      line-height: 1;
      color: var(--ink);
    }
    .airport-city {
      font-size: 7.8pt;
      color: var(--muted);
      margin-top: 2pt;
    }
    .flight-arc {
      flex: 1;
      text-align: center;
      padding: 0 10pt;
    }
    .flight-dur {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.2pt;
      color: var(--crimson);
      font-weight: 700;
      margin-bottom: 2pt;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 1.4fr 1fr 0.8fr 0.8fr;
      gap: 8pt;
      padding: 9pt 10pt;
      background-color: #f8fafc;
      border: 0.75pt solid #e2e8f0;
      border-radius: 6pt;
      margin-bottom: 11pt;
    }
    .kv label {
      display: block;
      font-size: 6.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
      margin-bottom: 2pt;
    }
    .kv .val {
      font-family: "IBM Plex Mono", monospace;
      font-size: 9.5pt;
      font-weight: 700;
      color: var(--ink);
    }
    .kv .val.hot {
      color: var(--crimson);
    }
    .barcode-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10pt;
    }
    .barcode-num {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7pt;
      letter-spacing: 0.14em;
      color: var(--muted);
      margin-top: 3pt;
    }
    .stub-body {
      padding: 11pt 12pt;
      display: flex;
      flex-direction: column;
      gap: 8pt;
    }
    .stub-pair {
      display: flex;
      justify-content: space-between;
      border-bottom: 0.6pt solid #e2e8f0;
      padding-bottom: 5pt;
    }
    .stub-qr {
      text-align: center;
      padding-top: 2pt;
    }

    /* Second Card: Dark Obsidian VIP Conference Ticket */
    .vip-ticket {
      display: flex;
      border-radius: 10pt;
      overflow: hidden;
      background-color: #100c11;
      color: #f5efee;
      border: 1.2pt solid #4c131d;
      break-inside: avoid;
    }
    .vip-main {
      flex: 1;
      padding: 16pt 18pt;
    }
    .vip-stub {
      width: 158pt;
      border-left: 1.6pt dashed #e5192e;
      background-color: #180d12;
      padding: 14pt 12pt;
      text-align: center;
    }
    .vip-kicker {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.2pt;
      letter-spacing: 0.16em;
      color: #ff5b6e;
      text-transform: uppercase;
      margin-bottom: 4pt;
    }
    .vip-title {
      font-size: 18pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin: 0 0 4pt 0;
      color: #ffffff;
    }
    .vip-sub {
      font-size: 8.4pt;
      color: #cbd5e1;
      margin: 0 0 12pt 0;
    }
    .vip-badges {
      display: flex;
      gap: 6pt;
      margin-bottom: 12pt;
    }
    .vbadge {
      padding: 2.5pt 8pt;
      border-radius: 99pt;
      font-family: "IBM Plex Mono", monospace;
      font-size: 7pt;
      font-weight: 700;
      border: 0.8pt solid #e5192e;
      background-color: #2f0b13;
      color: #fecdd3;
    }
    .vbadge.em {
      border-color: #10b981;
      background-color: #064e3b;
      color: #a7f3d0;
    }
    .vip-grid {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 8pt;
      border-top: 0.8pt solid #2e1d24;
      padding-top: 10pt;
    }
    .vip-grid label {
      display: block;
      font-size: 6.5pt;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #9ca3af;
      margin-bottom: 2pt;
    }
    .vip-grid .val {
      font-family: "IBM Plex Mono", monospace;
      font-size: 8.6pt;
      font-weight: 700;
      color: #ffffff;
    }
    .tear-hint {
      display: flex;
      align-items: center;
      gap: 10pt;
      font-family: "IBM Plex Mono", monospace;
      font-size: 7pt;
      color: var(--muted);
      margin: 14pt 0 10pt 0;
      letter-spacing: 0.1em;
    }
    .tear-line {
      flex: 1;
      height: 0;
      border-top: 1pt dashed #94a3b8;
    }
    .barcode-row svg, .flight-arc svg { max-width: 100%; height: auto; }
    @media (max-width: 195mm) {
      .pass-stub, .vip-stub { width: 132pt; }
      .airport-code { font-size: 20pt; }
      .pass-body { padding: 10pt 11pt; }
    }
    @media (max-width: 165mm) {
      .sheet-title { flex-direction: column; gap: 2pt; margin-bottom: 8pt; padding-bottom: 4pt; }
      .sheet-title h1 { font-size: 10pt; }
      .pass, .vip-ticket { display: block; margin-bottom: 10pt; }
      .pass-main, .vip-main { flex: none; }
      .pass-head { padding: 6.5pt 10pt; }
      .pass-body { padding: 8pt 10pt; }
      .route-row { margin-bottom: 7pt; }
      .info-grid { grid-template-columns: 1fr 1fr; gap: 5pt; padding: 6pt 8pt; margin-bottom: 7pt; }
      .pass-stub { width: 100%; border-left: none; border-top: 1.4pt dashed #94a3b8; }
      .stub-head { padding: 5pt 10pt; font-size: 7.4pt; }
      .stub-body { padding: 7pt 10pt; gap: 4pt; }
      .stub-pair { padding-bottom: 3pt; }
      .stub-qr svg { width: 46pt; height: 46pt; }
      .vip-main { padding: 10pt 12pt; }
      .vip-title { font-size: 14pt; }
      .vip-stub { width: 100%; border-left: none; border-top: 1.4pt dashed #e5192e; padding: 9pt 10pt; }
      .vip-grid { grid-template-columns: 1fr 1fr; gap: 6pt; padding-top: 7pt; }
      .airport-code { font-size: 18pt; }
      .barcode-row { flex-direction: column; align-items: flex-start; gap: 5pt; }
    }
    @media (min-width: 245mm) {
      body { font-size: 9.8pt; }
      .pass-stub, .vip-stub { width: 185pt; }
      .airport-code { font-size: 28pt; }
    }
    @media (min-width: 340mm) {
      .pass-stub, .vip-stub { width: 215pt; }
      .airport-code { font-size: 32pt; }
    }
    @media (max-height: 225mm) {
      .pass { margin-bottom: 12pt; }
      .tear-hint { margin: 8pt 0 7pt 0; }
      .pass-body { padding: 9pt 12pt; }
      .vip-main { padding: 11pt 14pt; }
    }
  </style>
</head>
<body>
  <div class="sheet-title">
    <h1>Electronic Boarding Pass &amp; Event Credential</h1>
    <span>PNR: KBT84Z · ISSUED 27 DEC 2026</span>
  </div>

  <!-- Ticket 1: International Boarding Pass -->
  <div class="pass">
    <div class="pass-main">
      <div class="pass-head">
        <div class="airline">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="10" fill="#e5192e"/>
            <path d="M6 13 L18 8 L14 13 L18 16 L11 14 L8 17 Z" fill="#ffffff"/>
          </svg>
          <span>CRIMSON AIRLINES</span>
        </div>
        <span class="cabin-badge">BUSINESS · PRIORITY</span>
      </div>
      <div class="pass-body">
        <div class="route-row">
          <div>
            <div class="airport-code">SFO</div>
            <div class="airport-city">San Francisco Intl</div>
          </div>
          <div class="flight-arc">
            <div class="flight-dur">LX 0039 · 11h 15m</div>
            <svg xmlns="http://www.w3.org/2000/svg" width="145" height="22" viewBox="0 0 145 22">
              <line x1="6" y1="11" x2="139" y2="11" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="4 3"/>
              <circle cx="6" cy="11" r="3.5" fill="#c8102e"/>
              <circle cx="139" cy="11" r="3.5" fill="#0f172a"/>
              <polygon points="66,5 82,11 66,17 70,11" fill="#c8102e"/>
            </svg>
          </div>
          <div style="text-align: right;">
            <div class="airport-code">ZRH</div>
            <div class="airport-city">Zürich Airport</div>
          </div>
        </div>

        <div class="info-grid">
          <div class="kv">
            <label>Passenger Name</label>
            <div class="val">ROSTOVA / ELENA</div>
          </div>
          <div class="kv">
            <label>Boarding Time</label>
            <div class="val">18:45 PST</div>
          </div>
          <div class="kv">
            <label>Gate</label>
            <div class="val hot">G14</div>
          </div>
          <div class="kv">
            <label>Seat</label>
            <div class="val hot">04A</div>
          </div>
        </div>

        <div class="barcode-row">
          <div>
            ${TICKET_BARCODE}
            <div class="barcode-num">M1ROSTOVA/ELENA ENSC84Z SFOZRH LX 0039 361J004A0012</div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 7pt; color: #64748b; text-transform: uppercase;">Group</div>
            <div style="font-family: 'IBM Plex Mono', monospace; font-size: 16pt; font-weight: 700; color: #c8102e;">01</div>
          </div>
        </div>
      </div>
    </div>

    <div class="pass-stub">
      <div class="stub-head">GATE STUB · TEAR HERE</div>
      <div class="stub-body">
        <div class="stub-pair">
          <div class="kv"><label>Flight</label><div class="val">LX 0039</div></div>
          <div class="kv"><label>Route</label><div class="val">SFO→ZRH</div></div>
        </div>
        <div class="stub-pair">
          <div class="kv"><label>Gate</label><div class="val hot">G14</div></div>
          <div class="kv"><label>Seat</label><div class="val hot">04A</div></div>
        </div>
        <div class="stub-pair">
          <div class="kv"><label>Date</label><div class="val">28 DEC</div></div>
          <div class="kv"><label>Seq</label><div class="val">0012</div></div>
        </div>
        <div class="stub-qr">
          ${TICKET_QR}
        </div>
      </div>
    </div>
  </div>

  <div class="tear-hint">
    <span class="tear-line"></span>
    <span>DETACH ALONG PERFORATION</span>
    <span class="tear-line"></span>
  </div>

  <!-- Ticket 2: Dark Obsidian Systems Conference VIP Pass -->
  <div class="vip-ticket">
    <div class="vip-main">
      <div class="vip-kicker">SYSTEMS &amp; WEBASSEMBLY SUMMIT · ZÜRICH</div>
      <div class="vip-title">BLOODCONF 2026</div>
      <p class="vip-sub">Kongresshaus Zürich · Claridenstrasse 5, Zürich · Dec 29–30, 2026</p>
      <div class="vip-badges">
        <span class="vbadge">SPEAKER · ALL ACCESS</span>
        <span class="vbadge em">✓ VERIFIED CREDENTIAL</span>
      </div>
      <div class="vip-grid">
        <div>
          <label>Attendee</label>
          <div class="val">Elena Rostova</div>
        </div>
        <div>
          <label>Main Hall</label>
          <div class="val">Hall A · Row 1</div>
        </div>
        <div>
          <label>Pass ID</label>
          <div class="val">#BC26-0001</div>
        </div>
      </div>
    </div>
    <div class="vip-stub">
      <div style="font-family: 'IBM Plex Mono', monospace; font-size: 7.2pt; color: #ff5b6e; letter-spacing: 0.1em; margin-bottom: 8pt;">SCAN AT ENTRY</div>
      <div style="display: inline-block; padding: 5pt; border: 1pt solid #4c131d; border-radius: 6pt; background-color: #140c10;">
        ${CONF_QR}
      </div>
      <div style="font-family: 'IBM Plex Mono', monospace; font-size: 7pt; color: #9ca3af; margin-top: 7pt;">VIP · KEYNOTE TRACK</div>
      <div style="font-family: 'IBM Plex Mono', monospace; font-size: 8.5pt; font-weight: 700; color: #ffffff; margin-top: 2pt;">GATE 02 · 09:00</div>
    </div>
  </div>
</body>
</html>`;

// ============================================================================
// PRESET 5 — Technical Paper / API Specification (TOC #anchors, Code, Bookmarks)
// ============================================================================
const PRESET_SPEC_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>bloodpdf v1.0.0 — Architecture &amp; Zero-Import Wasm ABI Specification</title>
  <meta name="author" content="İlyas Akın" />
  <style>
    :root {
      --crimson: #c8102e;
      --ink: #0f172a;
      --muted: #475569;
      --line: #e2e8f0;
      --code-bg: #0f1117;
      --code-fg: #f1f5f9;
    }
    @page {
      size: A4 portrait;
      margin: 18mm 16mm 18mm 16mm;
      @top-left {
        content: "bloodpdf v1.0.0 — Architecture & Wasm ABI Specification";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.2pt;
        color: #64748b;
      }
      @top-right {
        content: "RFC-BPDF-001";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.2pt;
        font-weight: 700;
        color: #c8102e;
      }
      @bottom-left {
        content: "https://ilyasakin.dev/bloodpdf/ · MIT License";
        font-family: "IBM Plex Sans", sans-serif;
        font-size: 7.2pt;
        color: #64748b;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.5pt;
        font-weight: 700;
        color: #0f172a;
      }
    }
    @page :first {
      @top-left { content: ""; }
      @top-right { content: ""; }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", sans-serif;
      font-size: 9.2pt;
      line-height: 1.52;
      color: var(--ink);
    }
    .paper-head {
      border-bottom: 2pt solid var(--crimson);
      padding-bottom: 11pt;
      margin-bottom: 14pt;
    }
    .doc-tag {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.5pt;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: var(--crimson);
      text-transform: uppercase;
      margin-bottom: 4pt;
    }
    .paper-title {
      font-size: 19pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin: 0 0 5pt 0;
      color: var(--ink);
    }
    .paper-meta {
      font-size: 8.2pt;
      color: var(--muted);
    }
    .paper-meta a {
      color: var(--crimson);
      text-decoration: underline;
    }
    .toc-box {
      background-color: #f8fafc;
      border: 1pt solid var(--line);
      border-radius: 6pt;
      padding: 11pt 14pt;
      margin-bottom: 14pt;
    }
    .toc-title {
      font-family: "IBM Plex Mono", monospace;
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ink);
      margin: 0 0 6pt 0;
    }
    .toc-list {
      margin: 0;
      padding-left: 14pt;
    }
    .toc-list li {
      margin-bottom: 3pt;
      font-size: 8.6pt;
    }
    .toc-list a {
      color: #0f172a;
      text-decoration: none;
      font-weight: 700;
    }
    .toc-sub {
      color: var(--muted);
      font-weight: 400;
      font-size: 8pt;
    }
    h1 {
      font-size: 13pt;
      font-weight: 700;
      color: var(--ink);
      margin: 16pt 0 7pt 0;
      padding-bottom: 3pt;
      border-bottom: 1pt solid var(--line);
    }
    h2 {
      font-size: 10.5pt;
      font-weight: 700;
      color: #1e293b;
      margin: 12pt 0 5pt 0;
    }
    h3 {
      font-size: 9.2pt;
      font-weight: 700;
      color: var(--crimson);
      margin: 9pt 0 4pt 0;
    }
    p { margin: 0 0 7pt 0; color: #334155; }
    a { color: var(--crimson); }
    code {
      font-family: "IBM Plex Mono", monospace;
      font-size: 8.1pt;
      background-color: #f1f5f9;
      padding: 1pt 4pt;
      border-radius: 3pt;
      color: #9f1239;
    }
    pre {
      background-color: var(--code-bg);
      color: var(--code-fg);
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.8pt;
      line-height: 1.48;
      padding: 10pt 12pt;
      border-radius: 6pt;
      border-left: 3pt solid var(--crimson);
      margin: 8pt 0 11pt 0;
      white-space: pre-wrap;
      break-inside: avoid;
    }
    pre code {
      background-color: transparent;
      color: inherit;
      padding: 0;
    }
    .callout {
      padding: 9pt 12pt;
      border-radius: 5pt;
      margin: 9pt 0 11pt 0;
      font-size: 8.4pt;
      break-inside: avoid;
    }
    .callout-sec {
      background-color: #fef2f2;
      border: 0.8pt solid #fecaca;
      border-left: 3.2pt solid var(--crimson);
      color: #7f1d1d;
    }
    .callout-det {
      background-color: #ecfdf5;
      border: 0.8pt solid #a7f3d0;
      border-left: 3.2pt solid #059669;
      color: #064e3b;
    }
    .callout-title {
      font-weight: 700;
      margin-bottom: 2pt;
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.8pt;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    table.abi {
      width: 100%;
      border-collapse: collapse;
      margin: 8pt 0 12pt 0;
      font-size: 8.1pt;
    }
    table.abi thead th {
      background-color: #0f172a;
      color: #ffffff;
      padding: 6pt 8pt;
      text-align: left;
      font-size: 7.4pt;
      text-transform: uppercase;
    }
    table.abi tbody td {
      padding: 5.5pt 8pt;
      border-bottom: 0.7pt solid var(--line);
      vertical-align: top;
    }
    .diagram-box {
      border: 1pt solid var(--line);
      border-radius: 6pt;
      padding: 10pt;
      background-color: #ffffff;
      text-align: center;
      margin: 10pt 0 12pt 0;
      break-inside: avoid;
    }
    .diagram-box svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
    .page-break { break-before: page; }
    @media (max-width: 195mm) {
      .diagram-box svg { width: 100%; height: auto; }
      table.abi { font-size: 7.4pt; }
      pre { font-size: 7.2pt; }
    }
    @media (max-width: 165mm) {
      body { font-size: 8.1pt; }
      .paper-title { font-size: 14.5pt; }
      table.abi thead th, table.abi tbody td { padding: 4pt 4.5pt; font-size: 6.9pt; }
      pre { font-size: 6.6pt; padding: 7pt 8pt; }
      code { font-size: 7.1pt; overflow-wrap: break-word; }
    }
    @media (min-width: 245mm) {
      body { font-size: 10pt; }
      .diagram-box svg { width: 100%; height: auto; }
    }
    @media (min-width: 340mm) {
      body { font-size: 10.6pt; }
    }
  </style>
</head>
<body>
  <div class="paper-head">
    <div class="doc-tag">TECHNICAL SPECIFICATION · RFC-BPDF-001 · VERSION 1.0.0</div>
    <div class="paper-title">bloodpdf: Pure-Blood Zero-Import HTML/CSS to PDF Engine</div>
    <div class="paper-meta">
      Author: <strong>İlyas Akın</strong> · Live Studio:
      <a href="https://ilyasakin.dev/bloodpdf/">https://ilyasakin.dev/bloodpdf/</a> · Source:
      <a href="https://github.com/ilyasakin/bloodpdf">github.com/ilyasakin/bloodpdf</a>
    </div>
  </div>

  <div class="toc-box">
    <div class="toc-title">Table of Contents (Clickable Internal PDF Links)</div>
    <ol class="toc-list">
      <li><a href="#sec-overview">Overview &amp; Motivation</a> <span class="toc-sub">— Why replace Headless Chrome for document generation</span></li>
      <li><a href="#sec-security">Capability Security Model (caps: [])</a> <span class="toc-sub">— Compile-time SSRF &amp; LFI impossibility</span></li>
      <li><a href="#sec-pipeline">Pure-Blood Compilation Pipeline</a> <span class="toc-sub">— HTML5 → CSS3 → Layout → Pagination → PDF 1.7</span></li>
      <li><a href="#sec-wasm-abi">Zero-Import WebAssembly ABI</a> <span class="toc-sub">— Linear memory contract &amp; Edge Worker integration</span></li>
      <li><a href="#sec-typography">TrueType UTF-8 Subsetting &amp; /ToUnicode</a> <span class="toc-sub">— Full Unicode copy-paste fidelity</span></li>
    </ol>
  </div>

  <h1 id="sec-overview">1. Overview &amp; Motivation</h1>
  <p>Production SaaS teams overwhelmingly generate invoices, regulatory reports, and tickets by spinning up 400 MB+ Headless Chromium containers. This introduces multi-hundred-millisecond cold starts, high memory overhead, non-deterministic PDF streams, and severe Server-Side Request Forgery (SSRF) risks whenever user-supplied HTML is rendered.</p>
  <p><code>bloodpdf</code> solves all four problems from a single pure-Blood codebase: it compiles to both a sub-megabyte native CLI binary and a <strong>zero-import WebAssembly module</strong> that runs identically in browsers, Node.js, and Cloudflare Workers.</p>

  <h1 id="sec-security">2. Capability Security Model (caps: [])</h1>
  <div class="callout callout-sec">
    <div class="callout-title">Security Invariant — SSRF-Impossible by Construction</div>
    Both <code>core/package.blood</code> and <code>wasm/package.blood</code> declare <code>caps: []</code> with zero <code>unsafe</code> blocks. The Blood compiler mathematically prevents any network socket, DNS lookup, filesystem read, subprocess spawn, or ambient clock access anywhere in the rendering engine.
  </div>
  <p>When compiled to WebAssembly, <code>WebAssembly.Module.imports(mod).length === 0</code> holds strictly. Even malicious HTML containing <code>&lt;img src="http://169.254.169.254/latest/meta-data/"&gt;</code> or <code>&lt;link href="file:///etc/passwd"&gt;</code> cannot perform I/O because no host import exists to invoke.</p>

  <pre><code>// core/package.blood — enforced at compile time by Blood 0.0.25
package bloodpdf {
  version: "1.0.0",
  caps: [],        // ZERO host capabilities: no Fs, no Net, no Env, no Clock
}</code></pre>

  <div class="page-break"></div>
  <h1 id="sec-pipeline">3. Pure-Blood Compilation Pipeline</h1>
  <p>Every document flows through six deterministic, pure in-memory stages without invoking any C library (no FreeType, no HarfBuzz, no zlib, no Skia):</p>

  <div class="diagram-box">
    <svg xmlns="http://www.w3.org/2000/svg" width="465" height="92" viewBox="0 0 465 92">
      <rect x="4"   y="22" width="76" height="44" rx="6" fill="#0f172a"/>
      <rect x="98"  y="22" width="76" height="44" rx="6" fill="#1e293b"/>
      <rect x="192" y="22" width="80" height="44" rx="6" fill="#7f1d1d"/>
      <rect x="290" y="22" width="76" height="44" rx="6" fill="#c8102e"/>
      <rect x="384" y="22" width="76" height="44" rx="6" fill="#047857"/>
      <text x="42"  y="41" font-size="8.5" font-weight="bold" fill="#ffffff" text-anchor="middle">HTML5</text>
      <text x="42"  y="54" font-size="6.8" fill="#cbd5e1" text-anchor="middle">Tokenizer/DOM</text>
      <text x="136" y="41" font-size="8.5" font-weight="bold" fill="#ffffff" text-anchor="middle">CSS3</text>
      <text x="136" y="54" font-size="6.8" fill="#cbd5e1" text-anchor="middle">Cascade/@page</text>
      <text x="232" y="41" font-size="8.5" font-weight="bold" fill="#ffffff" text-anchor="middle">Layout</text>
      <text x="232" y="54" font-size="6.8" fill="#fecdd3" text-anchor="middle">Flex/Grid/Table</text>
      <text x="328" y="41" font-size="8.5" font-weight="bold" fill="#ffffff" text-anchor="middle">Paginate</text>
      <text x="328" y="54" font-size="6.8" fill="#ffe4e6" text-anchor="middle">thead/Counters</text>
      <text x="422" y="41" font-size="8.5" font-weight="bold" fill="#ffffff" text-anchor="middle">PDF 1.7</text>
      <text x="422" y="54" font-size="6.8" fill="#d1fae5" text-anchor="middle">Flate/TTF/XRef</text>
      <line x1="80" y1="44" x2="96" y2="44" stroke="#64748b" stroke-width="1.5"/>
      <polygon points="93,40 98,44 93,48" fill="#64748b"/>
      <line x1="174" y1="44" x2="190" y2="44" stroke="#64748b" stroke-width="1.5"/>
      <polygon points="187,40 192,44 187,48" fill="#64748b"/>
      <line x1="272" y1="44" x2="288" y2="44" stroke="#64748b" stroke-width="1.5"/>
      <polygon points="285,40 290,44 285,48" fill="#64748b"/>
      <line x1="366" y1="44" x2="382" y2="44" stroke="#64748b" stroke-width="1.5"/>
      <polygon points="379,40 384,44 379,48" fill="#64748b"/>
    </svg>
  </div>

  <h2>3.1 Supported Layout &amp; Media Subsystems</h2>
  <table class="abi">
    <thead>
      <tr>
        <th style="width: 23%;">Module</th>
        <th style="width: 17%;">Capabilities</th>
        <th style="width: 60%;">Core Responsibilities</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><code>html.blood</code> / <code>css.blood</code></td>
        <td><code>caps: []</code></td>
        <td>Tolerant HTML5 tree builder, SVG case preservation, CSS3 specificity cascade, <code>var()</code>, <code>calc()</code>, <code>@page</code> margin boxes.</td>
      </tr>
      <tr>
        <td><code>font.blood</code> / <code>text.blood</code></td>
        <td><code>caps: []</code></td>
        <td>TrueType SFNT parser &amp; glyph subsetter, Type0/CIDFontType2 <code>/ToUnicode</code> CMap, UTF-8 wrapping &amp; justification.</td>
      </tr>
      <tr>
        <td><code>image.blood</code> / <code>svg.blood</code></td>
        <td><code>caps: []</code></td>
        <td>Pure-Blood PNG decoder (all 5 scanline filters + alpha SMask), JPEG SOF passthrough, crisp inline SVG vector paths.</td>
      </tr>
      <tr>
        <td><code>layout.blood</code> / <code>paginate.blood</code></td>
        <td><code>caps: []</code></td>
        <td>Block, Inline, Flexbox, CSS Grid, auto-sized Tables, repeating <code>&lt;thead&gt;</code>, bookmarks, clickable <code>#anchor</code> &amp; URI links.</td>
      </tr>
    </tbody>
  </table>

  <h1 id="sec-wasm-abi">4. Zero-Import WebAssembly ABI</h1>
  <p>The Wasm module exposes a minimal linear-memory interface with zero imports, allowing instant instantiation inside Cloudflare Workers, Deno Deploy, Node.js 20+, and browsers:</p>

  <pre><code>import { createEngine } from 'bloodpdf';

const engine = await createEngine(); // 0 Wasm host imports verified at load
const pdfBytes = engine.render(html, {
  pageSize: 'A4',
  landscape: false,
  fonts: [
    { family: 'IBM Plex Sans', weight: 400, data: plexRegularTtf },
    { family: 'IBM Plex Sans', weight: 700, data: plexBoldTtf },
  ],
});</code></pre>

  <div class="page-break"></div>
  <h1 id="sec-typography">5. TrueType UTF-8 Subsetting &amp; /ToUnicode</h1>
  <p>Standard 14 PDF fonts only encode WinAnsi (CP1252) glyphs and cannot represent Turkish characters (<code>ğüşiöçĞÜŞİÖÇ</code>) or the Turkish Lira sign (<code>₺</code>). To deliver compact, universally copy-pasteable UTF-8 PDFs, <code>bloodpdf</code> parses TrueType SFNT tables directly in pure Blood and emits an embedded <code>Type0 / CIDFontType2</code> font with:</p>
  <ul>
    <li><strong>Minimal glyph subsetting:</strong> Only glyphs referenced by the document (plus <code>.notdef</code> and recursive composite components) are packed into <code>/FontFile2</code>.</li>
    <li><strong>FlateDecode compression:</strong> Every font stream and page content stream is compressed with pure-Blood RFC 1951 DEFLATE.</li>
    <li><strong>Exact <code>/ToUnicode</code> CMap:</strong> Maps every 16-bit glyph ID back to its exact Unicode scalar value so macOS Preview, Chrome PDF, Adobe Reader, and <code>pdftotext</code> copy-paste UTF-8 flawlessly.</li>
  </ul>

  <div class="callout callout-det">
    <div class="callout-title">Determinism Guarantee</div>
    Because <code>core/</code> has no clock or PRNG capabilities, rendering the same HTML + CSS + fonts on macOS ARM64, Linux x86_64, or Browser WebAssembly produces <strong>100% byte-for-byte identical SHA-256 PDFs</strong>.
  </div>

  <h3>5.1 External References</h3>
  <p>Explore the interactive studio at <a href="https://ilyasakin.dev/bloodpdf/">https://ilyasakin.dev/bloodpdf/</a> or inspect the source code and verification suite at <a href="https://github.com/ilyasakin/bloodpdf">https://github.com/ilyasakin/bloodpdf</a>. Return to <a href="#sec-overview">Section 1 (Overview)</a> via this internal PDF link.</p>
</body>
</html>`;

// ============================================================================
// PRESET 6 & 11 — 50+ / 100+ Page Multi-Region Table Stress Test Generator
// ============================================================================
export function generateStress50Html(rowCount = 2150, badgeLabel = '50+ PAGE') {
  const regions = ['US-EAST', 'EU-WEST', 'AP-NE', 'EU-CEN', 'UK-LON', 'CH-ZRH', 'SG-SIN', 'NL-AMS'];
  const services = [
    'Wasm PDF Render',
    'Invoice Batch',
    'Ledger Export',
    'Board Report',
    'Ticket Issue',
    'Spec Compile',
  ];
  const statuses = ['SETTLED', 'VERIFIED', 'CLEARED', 'AUDITED'];
  const currencies = ['$', '€', '£'];

  const chunks = new Array(rowCount + 2);
  chunks[0] = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>bloodpdf ${badgeLabel} Table Stress Benchmark (${rowCount} Rows)</title>
  <meta name="author" content="bloodpdf Benchmark Suite" />
  <style>
    @page {
      size: A4 portrait;
      margin: 15mm 12mm 15mm 12mm;
      @top-left {
        content: "BLOODPDF · ${badgeLabel} TABLE STRESS TEST (${rowCount} ROWS)";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7pt;
        color: #64748b;
      }
      @top-right {
        content: "CAPS: [] · ZERO-IMPORT WASM";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7pt;
        font-weight: 700;
        color: #c8102e;
      }
      @bottom-left {
        content: "Repeating <thead> Pagination Benchmark · Deterministic PDF 1.7";
        font-family: "IBM Plex Sans", sans-serif;
        font-size: 7pt;
        color: #64748b;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.2pt;
        font-weight: 700;
        color: #0f172a;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", sans-serif;
      font-size: 7.8pt;
      line-height: 1.28;
      color: #0f172a;
    }
    .banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 9pt 12pt;
      background-color: #111827;
      color: #ffffff;
      border-radius: 5pt;
      border-left: 4pt solid #e5192e;
      margin-bottom: 9pt;
    }
    .banner h1 {
      margin: 0;
      font-size: 11.5pt;
      font-weight: 700;
      color: #ffffff;
    }
    .banner .meta {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.5pt;
      color: #fda4af;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    thead th {
      background-color: #1e293b;
      color: #ffffff;
      font-family: "IBM Plex Mono", monospace;
      font-size: 6.9pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 5pt 5.5pt;
      text-align: left;
      border-bottom: 1.2pt solid #c8102e;
    }
    thead th.num { text-align: right; }
    tbody td {
      padding: 3.4pt 5.5pt;
      border-bottom: 0.5pt solid #e2e8f0;
      font-size: 7.3pt;
    }
    tbody tr:nth-child(even) td {
      background-color: #f8fafc;
    }
    td.mono {
      font-family: "IBM Plex Mono", monospace;
      white-space: nowrap;
    }
    td.num {
      text-align: right;
      font-family: "IBM Plex Mono", monospace;
      white-space: nowrap;
    }
    .ok {
      color: #047857;
      font-family: "IBM Plex Mono", monospace;
      font-weight: 700;
      font-size: 6.7pt;
    }
    @media (max-width: 195mm) {
      thead th { font-size: 6.3pt; padding: 4pt 3.5pt; }
      tbody td { font-size: 6.6pt; padding: 2.8pt 3.5pt; }
    }
    @media (max-width: 165mm) {
      .banner { flex-direction: column; align-items: flex-start; gap: 3pt; padding: 7pt 9pt; }
      .banner h1 { font-size: 9.5pt; }
      thead th { font-size: 5.7pt; padding: 3.5pt 2.5pt; }
      tbody td { font-size: 6pt; padding: 2.4pt 2.5pt; }
      td.mono { white-space: normal; }
    }
    @media (min-width: 245mm) {
      body { font-size: 8.6pt; }
      thead th { font-size: 7.6pt; padding: 6pt 7pt; }
      tbody td { font-size: 8pt; padding: 4pt 7pt; }
    }
    @media (min-width: 340mm) {
      body { font-size: 9.4pt; }
      thead th { font-size: 8.2pt; padding: 7pt 9pt; }
      tbody td { font-size: 8.8pt; padding: 4.8pt 9pt; }
    }
  </style>
</head>
<body>
  <div class="banner">
    <h1>Multi-Page Transaction Ledger — ${badgeLabel} Stress Test</h1>
    <div class="meta">${rowCount.toLocaleString('en-US')} ROWS · REPEATING &lt;thead&gt; · LIVE IN WASM</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width: 11%;">TX ID</th>
        <th style="width: 10%;">Region</th>
        <th style="width: 18%;">Workload</th>
        <th style="width: 18%;">Timestamp</th>
        <th class="num" style="width: 9%;">Docs</th>
        <th class="num" style="width: 11%;">Latency</th>
        <th class="num" style="width: 13%;">Amount</th>
        <th style="width: 10%;">Status</th>
      </tr>
    </thead>
    <tbody>`;

  for (let i = 1; i <= rowCount; i++) {
    const reg = regions[i % regions.length];
    const svc = services[i % services.length];
    const st = statuses[i % statuses.length];
    const cur = currencies[i % currencies.length];
    const docs = 12 + ((i * 37) % 480);
    const ms = (1.4 + ((i * 13) % 75) / 10).toFixed(1);
    const amt = (48.5 + ((i * 197) % 9400) / 10).toFixed(2);
    const day = String(1 + (i % 28)).padStart(2, '0');
    const hr = String(i % 24).padStart(2, '0');
    const mn = String((i * 7) % 60).padStart(2, '0');
    chunks[i] = `<tr><td class="mono">TX-${String(i).padStart(5, '0')}</td><td class="mono">${reg}</td><td>${svc}</td><td class="mono">2026-12-${day} ${hr}:${mn}</td><td class="num">${docs}</td><td class="num">${ms} ms</td><td class="num">${cur}${amt}</td><td class="ok">${st}</td></tr>`;
  }

  chunks[rowCount + 1] = `</tbody></table></body></html>`;
  return chunks.join('\n');
}

// ============================================================================
// PRESET 3 — 3-Page All HTML5/CSS3 Elements & Media Lab (JPEG + RGBA PNG + Forms)
// ============================================================================
function buildMediaShowcaseHtml() {
  const media = getPresetMedia();
  const rows = [];
  for (let i = 1; i <= 24; i++) {
    rows.push(`      <tr>
        <td><strong>Module #${String(i).padStart(2, '0')}</strong></td>
        <td>Deterministic Pipeline Verification Row — UTF-8 &amp; Kerning</td>
        <td>Verified</td>
        <td class="num">${(15 + i * 3).toFixed(1)} KB</td>
        <td class="num">${(0.15 + (i % 7) * 0.08).toFixed(2)} ms</td>
      </tr>`);
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>2026 Annual Engineering &amp; Media Showcase</title>
<style>
  @page {
    size: A4;
    margin: 18mm 14mm 18mm 14mm;
    @top-left { content: "2026 ANNUAL ENGINEERING REPORT"; font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #64748b; }
    @top-right { content: "PUBLIC · v1.0.0 · 0.9989 SSIM"; font-family: "IBM Plex Mono"; font-size: 7.5pt; color: #be123c; }
    @bottom-left { content: "Pure-Blood Ecosystem · caps: []"; font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #64748b; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #475569; }
  }
  @page :first {
    margin-top: 12mm;
    @top-left { content: ""; }
    @top-right { content: ""; }
  }
  * { box-sizing: border-box; }
  body { font-family: "IBM Plex Sans", sans-serif; font-size: 9pt; line-height: 1.45; color: #0f172a; margin: 0; }
  .hero-wrap { position: relative; border-radius: 10px; overflow: hidden; margin-bottom: 14px; border: 1px solid #1e293b; }
  .hero-img { display: block; width: 100%; height: 180px; object-fit: cover; }
  .hero-cap {
    background: linear-gradient(90deg, #09090c, #4c0519);
    color: #ffffff;
    padding: 10px 14px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .hero-cap h1 { margin: 0; font-size: 13.5pt; }
  .hero-cap .meta { font-family: "IBM Plex Mono", monospace; font-size: 7.5pt; color: #fda4af; }
  .editorial {
    column-count: 2;
    column-gap: 18px;
    column-rule: 1px solid #cbd5e1;
    margin-bottom: 14px;
    text-align: justify;
  }
  .editorial p { margin: 0 0 8px 0; }
  .float-card {
    float: left;
    width: 112px;
    margin: 2px 12px 6px 0;
    padding: 6px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    background: #f8fafc;
    text-align: center;
  }
  .float-card img { width: 72px; height: 72px; display: block; margin: 0 auto 4px auto; }
  .float-card span { font-size: 7pt; color: #475569; }
  .clearfix { clear: both; }
  .gallery { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 0; }
  figure { margin: 0; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px; background: #ffffff; }
  figure img.cover { width: 100%; height: 92px; object-fit: cover; border-radius: 4px; display: block; }
  figure img.contain { width: 100%; height: 92px; object-fit: contain; background: #09090c; border-radius: 4px; display: block; }
  figcaption { font-size: 7.5pt; color: #475569; margin-top: 5px; }
  .widgets { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 12px; margin: 12px 0; }
  .panel { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; background: #f8fafc; }
  .panel h3 { margin: 0 0 6px 0; font-size: 9pt; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; }
  kbd { font-family: "IBM Plex Mono", monospace; font-size: 7.5pt; background: #e2e8f0; border: 1px solid #94a3b8; border-radius: 3px; padding: 1px 4px; }
  mark { background: #fef08a; padding: 0 2px; }
  dl { margin: 4px 0 0 0; }
  dt { font-weight: 700; font-size: 8.2pt; color: #0f172a; margin-top: 4px; }
  dd { margin: 0 0 2px 12px; font-size: 8pt; color: #334155; }
  details { border: 1px solid #cbd5e1; border-radius: 5px; padding: 6px 10px; background: #ffffff; margin: 10px 0; }
  summary { font-weight: 700; font-size: 8.5pt; color: #be123c; }
  table.complex { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 8pt; break-before: page; }
  table.complex caption { font-weight: 700; font-size: 9pt; text-align: left; margin-bottom: 5px; color: #0f172a; }
  table.complex th { background: #0f172a; color: #ffffff; padding: 5px 6px; border: 1px solid #0f172a; text-align: left; }
  table.complex td { padding: 4.5px 6px; border: 1px solid #cbd5e1; vertical-align: middle; }
  table.complex tr.grp td { background: #e2e8f0; font-weight: 700; break-after: avoid; }
  table.complex tfoot td { background: #0f172a; color: #ffffff; font-weight: 700; }
  .num { text-align: right; font-family: "IBM Plex Mono", monospace; }
  .svg-panel { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background: #ffffff; margin-top: 12px; break-inside: avoid; }
  .svg-panel svg { max-width: 100%; height: auto; }
  @media (max-width: 195mm) {
    .svg-panel svg { width: 100%; height: auto; }
    .editorial { column-gap: 12px; }
    table.complex { font-size: 7.4pt; }
  }
  @media (max-width: 165mm) {
    body { font-size: 8pt; }
    .hero-img { height: 125px; }
    .hero-cap { flex-direction: column; align-items: flex-start; gap: 3px; }
    .hero-cap h1 { font-size: 11pt; }
    .editorial { column-count: 1; }
    .gallery { grid-template-columns: 1fr; }
    .widgets { grid-template-columns: 1fr; }
    table.complex { font-size: 6.7pt; }
    table.complex th, table.complex td { padding: 3.5px 4px; }
  }
  @media (min-width: 245mm) {
    body { font-size: 9.6pt; }
    .editorial { column-count: 2; column-gap: 22px; }
    .hero-img { height: 185px; object-fit: contain; background: #09090c; }
    .svg-panel svg { width: 100%; height: auto; }
  }
  @media (min-width: 340mm) {
    body { font-size: 10.4pt; }
    .editorial { column-count: 2; column-gap: 28px; }
    .gallery { gap: 18px; }
  }
  @media (max-height: 225mm) {
    .hero-img { height: 138px; object-fit: contain; background: #09090c; }
    .hero-wrap { margin-bottom: 9px; }
    figure img.cover, figure img.contain { height: 78px; }
  }
</style>
</head>
<body>
  <div class="hero-wrap">
    <img class="hero-img" src="${media.heroJpeg}" alt="bloodpdf hero">
    <div class="hero-cap">
      <h1>2026 HTML5, CSS3 &amp; Embedded Media Showcase</h1>
      <div class="meta">0.9989 SSIM · 0 HOST IMPORTS</div>
    </div>
  </div>

  <div class="editorial">
    <p>This document exercises <mark>pure-Blood (caps: [])</mark> layout fidelity across images, multi-column text, floats, form widgets, and multi-page tables. Chemical formulas like H<sub>2</sub>O and physics equations such as E = mc<sup>2</sup> render alongside <u>underlined</u> and <s>strikethrough</s> inline spans.</p>
    <p>Developers run <kbd>blood test</kbd> and <kbd>./scripts/build.sh --release</kbd> to emit a sub-1 MB native CLI and browser Wasm module with OpenType GPOS/GSUB shaping aligned to Chromium Blink.</p>
  </div>

  <div style="margin: 10px 0;">
    <div class="float-card">
      <img src="${media.alphaSealPng}" alt="RGBA Alpha Seal">
      <span>32-bit RGBA PNG</span>
    </div>
    <p style="margin:0 0 6px 0;"><strong>32-bit RGBA Alpha PNG &amp; Float Wrap:</strong> The verification seal on the left is a real RGBA PNG encoded with a PDF <code>/SMask</code> transparency channel (transparent corners and translucent glass halo). Body copy wraps naturally around the <code>float: left</code> exclusion box before clearing below.</p>
    <p style="margin:0;">Below, the dual-column <code>&lt;figure&gt;</code> gallery verifies <code>object-fit: cover</code> (genuine baseline JPEG <code>/DCTDecode</code>) alongside <code>object-fit: contain</code> (aspect-preserved PNG).</p>
    <div class="clearfix"></div>
  </div>

  <div class="gallery">
    <figure>
      <img class="cover" src="${media.heroJpeg}" alt="JPEG cover">
      <figcaption><strong>Figure 1:</strong> Baseline JPEG (<code>/DCTDecode</code>) — <code>object-fit: cover</code></figcaption>
    </figure>
    <figure>
      <img class="contain" src="${media.prismIconPng}" alt="PNG contain">
      <figcaption><strong>Figure 2:</strong> Embedded PNG emblem — <code>object-fit: contain</code></figcaption>
    </figure>
  </div>

  <div class="widgets">
    <div class="panel">
      <h3>Native Form Controls &amp; Audit Status</h3>
      <div style="margin-bottom:5px;"><input type="checkbox" checked> 0 Wasm Host Imports Verified</div>
      <div style="margin-bottom:5px;"><input type="checkbox" checked> Chromium 159 1:1 Parity (0.9989 SSIM)</div>
      <div style="margin-bottom:6px;"><input type="radio" checked> Production Profile &nbsp;&nbsp; <input type="radio"> Staging</div>
      <div style="margin-bottom:5px;">Coverage (99%): <progress value="99" max="100" style="width:110px;"></progress></div>
      <div style="margin-bottom:5px;">SSIM Score (0.99): <meter value="0.99" min="0" max="1" style="width:110px;"></meter></div>
      <div>Release Channel: <select><option>2026 Q4 — Final</option></select></div>
    </div>
    <div class="panel">
      <h3>Architecture Glossary (&lt;dl&gt;)</h3>
      <dl>
        <dt>caps: []</dt>
        <dd>Compile-time proof of zero network, filesystem, or shell syscalls.</dd>
        <dt>LayoutUnit (1/64 px)</dt>
        <dd>Fixed-point Blink TablesNG and line-height snapping grid.</dd>
        <dt>GPOS / GSUB</dt>
        <dd>OpenType kerning and ligature glyph substitution tables.</dd>
      </dl>
    </div>
  </div>

  <details open>
    <summary>Expanded Details Block (&lt;details open&gt;) — Isolation Guarantee</summary>
    <p style="margin:5px 0 0 0;font-size:8pt;">HTML5 parsing, CSS3 cascade, PNG/JPEG decoding, SVG vectorization, TrueType subsetting, and RFC 1951 DEFLATE run entirely inside <code>core/</code> with zero external dependencies.</p>
  </details>

  <table class="complex">
    <caption>Table 1: Subsystem Measurements (colspan, rowspan, repeating thead &amp; tfoot)</caption>
    <thead>
      <tr>
        <th style="width:16%;">Module</th>
        <th style="width:32%;">Subcomponent</th>
        <th style="width:16%;">Status</th>
        <th class="num" style="width:18%;">Footprint</th>
        <th class="num" style="width:18%;">Latency</th>
      </tr>
    </thead>
    <tbody>
      <tr class="grp"><td colspan="5">Core Pure-Blood Pipeline (caps: [])</td></tr>
      <tr>
        <td rowspan="2"><strong>Parser &amp; CSS</strong></td>
        <td>HTML5 Tokenizer + Tree Builder</td>
        <td>Active · 308 Tests</td>
        <td class="num">118 KB</td>
        <td class="num">0.42 ms</td>
      </tr>
      <tr>
        <td>CSS3 Cascade + @page + var()</td>
        <td>Active · Blink UA</td>
        <td class="num">142 KB</td>
        <td class="num">0.58 ms</td>
      </tr>
${rows.join('\n')}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="3">TOTAL VERIFIED SUBSYSTEMS (26 ROWS)</td>
        <td class="num">968.5 KB</td>
        <td class="num">4.79 ms</td>
      </tr>
    </tfoot>
  </table>

  <div class="svg-panel">
    <strong style="font-size:8.8pt;">Vector SVG Graphics (&lt;linearGradient&gt;, &lt;radialGradient&gt;, Cubic Bezier)</strong>
    <svg width="480" height="105" viewBox="0 0 480 105" style="display:block;margin-top:6px;">
      <defs>
        <linearGradient id="gBar" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#0f172a"/>
          <stop offset="100%" stop-color="#e11d48"/>
        </linearGradient>
        <radialGradient id="gOrb" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fda4af"/>
          <stop offset="100%" stop-color="#9f1239"/>
        </radialGradient>
      </defs>
      <rect x="10" y="14" width="210" height="22" rx="4" fill="url(#gBar)"/>
      <text x="18" y="29" font-size="9" fill="#ffffff" font-weight="bold">bloodpdf.wasm — 968 KB</text>
      <rect x="10" y="46" width="130" height="22" rx="4" fill="#334155"/>
      <text x="18" y="61" font-size="9" fill="#ffffff">Brotli — 283 KB</text>
      <circle cx="290" cy="48" r="32" fill="url(#gOrb)"/>
      <text x="290" y="52" text-anchor="middle" font-size="11" font-weight="bold" fill="#ffffff">99.9%</text>
      <path d="M 350 78 C 375 18, 415 18, 465 42" fill="none" stroke="#be123c" stroke-width="2.5"/>
      <circle cx="465" cy="42" r="4" fill="#0f172a"/>
      <text x="350" y="96" font-size="8" fill="#475569">Bezier + Radial + Linear Gradient</text>
    </svg>
  </div>
</body>
</html>`;
}

// ============================================================================
// PRESET 4 — Visual Product Catalog (2×3 CSS Grid, 6 Embedded Images, Badges)
// ============================================================================
function buildProductCatalogHtml() {
  const media = getPresetMedia();
  const cards = [
    { name: 'bloodpdf v1.0', tag: '0.9989 SSIM', price: '$0 (MIT)', img: media.heroJpeg, desc: 'Chrome 159 1:1 HTML5/CSS3 to PDF 1.7 engine with OpenType GPOS/GSUB and vector SVG.', stat: '283 KB Brotli' },
    { name: 'bloodkit v1.2', tag: '723x BASH', price: '$0 (MIT)', img: media.catalogCovers[1], desc: 'Virtual Bash & O(1) CoW VFS sandbox runtime for AI agents with Node N-API and zero imports.', stat: '1.39 ms / 100 cmd' },
    { name: 'bloodywasm', tag: '100% W3C', price: '$0 (MIT)', img: media.catalogCovers[2], desc: 'Pure-Blood WebAssembly 1.0 + WASI Preview 1 runtime with deterministic fuel metering.', stat: '0 host imports' },
    { name: 'blooddoom', tag: 'DOOM 1:1', price: '$0 (MIT)', img: media.catalogCovers[0], desc: '1:1 Doom WAD engine with spatial DMX audio and software rasterizer compiled to Wasm.', stat: '557 KB Wasm' },
    { name: 'bloodquake', tag: 'TRUE 3D', price: '$0 (MIT)', img: media.catalogCovers[4], desc: 'Quake 1 BSP29/MDL 3D software renderer with 80 WAV channels and 120 Hz mouse interpolation.', stat: '627 KB Wasm' },
    { name: 'bloodpsx', tag: 'PS1 SILICON', price: '$0 (MIT)', img: media.catalogCovers[3], desc: 'PlayStation 1 (R3000A, GTE, GPU, SPU Reverb, MDEC) emulator written in safe Pure Blood.', stat: 'caps: [] · 0 unsafe' },
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Pure-Blood 2026 Product Catalog</title>
<style>
  @page {
    size: A4;
    margin: 14mm 14mm 16mm 14mm;
    @bottom-left { content: "Pure-Blood Open-Source Catalog · Zero-Import WebAssembly"; font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #64748b; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #475569; }
  }
  * { box-sizing: border-box; }
  body { font-family: "IBM Plex Sans", sans-serif; font-size: 8.5pt; color: #0f172a; margin: 0; }
  .banner {
    background: linear-gradient(120deg, #09090c, #881337);
    color: #ffffff;
    border-radius: 10px;
    padding: 14px 18px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 14px;
  }
  .banner-l { display: flex; gap: 12px; align-items: center; }
  .banner-l img { width: 44px; height: 44px; border-radius: 8px; }
  .banner h1 { margin: 0; font-size: 15pt; }
  .banner p { margin: 2px 0 0 0; font-size: 8pt; color: #fecdd3; }
  .catalog-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
  .card {
    position: relative;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    overflow: hidden;
    background: #ffffff;
    box-shadow: 0 2px 5px rgba(15, 23, 42, 0.08);
    break-inside: avoid;
  }
  .card-img-wrap { position: relative; height: 102px; background: #09090c; }
  .card-img-wrap img { width: 100%; height: 102px; object-fit: cover; display: block; }
  .card-badge {
    position: absolute;
    top: 7px;
    right: 7px;
    background: #be123c;
    color: #ffffff;
    font-family: "IBM Plex Mono", monospace;
    font-size: 6.8pt;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 4px;
  }
  .card-body { padding: 9px 11px; }
  .card-top { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; }
  .card-top h2 { margin: 0; font-size: 10.5pt; color: #0f172a; }
  .card-price { font-family: "IBM Plex Mono", monospace; font-size: 8pt; color: #15803d; font-weight: 700; }
  .card-desc { margin: 0 0 6px 0; font-size: 7.8pt; color: #334155; line-height: 1.38; }
  .card-foot {
    display: flex;
    justify-content: space-between;
    font-family: "IBM Plex Mono", monospace;
    font-size: 7.2pt;
    color: #64748b;
    border-top: 1px solid #f1f5f9;
    padding-top: 5px;
  }
  .summary-box {
    border: 1px solid #cbd5e1;
    border-left: 4px solid #be123c;
    border-radius: 6px;
    padding: 10px 12px;
    background: #f8fafc;
    font-size: 8pt;
  }
  @media (max-width: 165mm) {
    .catalog-grid { grid-template-columns: 1fr; }
    .banner { flex-direction: column; align-items: flex-start; gap: 8px; padding: 11px 12px; }
    .banner h1 { font-size: 12.5pt; }
  }
  @media (min-width: 245mm) {
    body { font-size: 9pt; }
    .catalog-grid { grid-template-columns: 1fr 1fr 1fr; gap: 14px; }
  }
  @media (min-width: 340mm) {
    body { font-size: 9.8pt; }
    .catalog-grid { grid-template-columns: 1fr 1fr 1fr; gap: 18px; }
    .card-img-wrap, .card-img-wrap img { height: 150px; }
  }
  @media (max-height: 225mm) {
    .banner { padding: 10px 14px; margin-bottom: 10px; }
    .card-img-wrap, .card-img-wrap img { height: 78px; }
    .catalog-grid { gap: 9px; margin-bottom: 10px; }
  }
</style>
</head>
<body>
  <div class="banner">
    <div class="banner-l">
      <img src="${media.prismIconPng}" alt="icon">
      <div>
        <h1>Pure-Blood 2026 Product Catalog</h1>
        <p>6 Zero-Dependency WebAssembly &amp; Native Systems · caps: [] · 0 unsafe</p>
      </div>
    </div>
    <div style="text-align:right;font-family:'IBM Plex Mono',monospace;font-size:8pt;">
      2026-12-28<br>Global Edition
    </div>
  </div>
  <div class="catalog-grid">
${cards.map((c) => `    <div class="card">
      <div class="card-img-wrap">
        <img src="${c.img}" alt="${c.name}">
        <span class="card-badge">${c.tag}</span>
      </div>
      <div class="card-body">
        <div class="card-top"><h2>${c.name}</h2><span class="card-price">${c.price}</span></div>
        <p class="card-desc">${c.desc}</p>
        <div class="card-foot"><span>${c.stat}</span><span>MIT · Pure Blood</span></div>
      </div>
    </div>`).join('\n')}
  </div>
  <div class="summary-box">
    <strong>Catalog Note:</strong> Every card above is laid out with a 2-column CSS Grid, <code>object-fit: cover</code> embedded raster imagery, <code>position: absolute</code> status badges, <code>overflow: hidden</code> rounded masks, and subtle elevation shadows — rendered in ~8 ms with zero host imports.
  </div>
</body>
</html>`;
}

// ============================================================================
// PRESET 5 — Lab Telemetry & Audit Sheet (Avatar, Ellipsis, Gradient Bars, Wave)
// ============================================================================
function buildTelemetryLabHtml() {
  const media = getPresetMedia();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Lab Telemetry &amp; Verification Audit</title>
<style>
  @page {
    size: A4;
    margin: 15mm 14mm 15mm 14mm;
    @top-left { content: "LABORATORY TELEMETRY & AUDIT REPORT"; font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #64748b; }
    @top-right { content: "PROTOCOL: LAB-2026-8841"; font-family: "IBM Plex Mono"; font-size: 7.5pt; color: #0f172a; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #475569; }
  }
  * { box-sizing: border-box; }
  body { font-family: "IBM Plex Sans", sans-serif; font-size: 8.5pt; color: #0f172a; margin: 0; }
  .top-id {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 2px solid #0f172a;
    padding-bottom: 10px;
    margin-bottom: 14px;
  }
  .patient { display: flex; gap: 12px; align-items: center; }
  .avatar { width: 52px; height: 52px; border-radius: 50%; object-fit: cover; border: 2px solid #be123c; }
  .sc { font-variant: small-caps; letter-spacing: 0.06em; color: #64748b; font-size: 8pt; }
  .ellipsis-cell { max-width: 145px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  table.lab { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 8pt; }
  table.lab th { background: #1e293b; color: #ffffff; padding: 6px 8px; text-align: left; }
  table.lab td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
  .range-bar {
    position: relative;
    width: 140px;
    height: 8px;
    border-radius: 4px;
    background: linear-gradient(90deg, #3b82f6 0%, #10b981 35%, #10b981 72%, #ef4444 100%);
  }
  .range-dot {
    position: absolute;
    top: -2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #0f172a;
    border: 2px solid #ffffff;
  }
  .flag-ok { color: #15803d; font-weight: 700; font-size: 7.5pt; background: #dcfce7; padding: 2px 6px; border-radius: 10px; white-space: nowrap; }
  .flag-hi { color: #b91c1c; font-weight: 700; font-size: 7.5pt; background: #fee2e2; padding: 2px 6px; border-radius: 10px; white-space: nowrap; }
  .chart-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; margin-bottom: 14px; }
  pre.audit {
    background: #0f172a;
    color: #e2e8f0;
    font-family: "IBM Plex Mono", monospace;
    font-size: 7.3pt;
    padding: 10px 12px;
    border-radius: 6px;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    margin: 0 0 14px 0;
  }
  .sign-row { display: flex; justify-content: space-between; align-items: flex-end; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; }
  .chart-box svg { max-width: 100%; height: auto; }
  @media (max-width: 195mm) {
    .chart-box svg { width: 100%; height: auto; }
    .range-bar { width: 95px; }
    .ellipsis-cell { max-width: 95px; }
  }
  @media (max-width: 165mm) {
    body { font-size: 7.7pt; }
    .top-id { flex-direction: column; align-items: flex-start; gap: 8px; }
    table.lab { font-size: 7pt; }
    table.lab th, table.lab td { padding: 4px 4px; }
    .range-bar { width: 72px; }
    .ellipsis-cell { max-width: 78px; }
    .sign-row { flex-direction: column; align-items: flex-start; gap: 8px; }
  }
  @media (min-width: 245mm) {
    body { font-size: 9.4pt; }
    .range-bar { width: 175px; }
    .ellipsis-cell { max-width: 210px; }
    .chart-box svg { width: 100%; height: auto; }
  }
  @media (min-width: 340mm) {
    body { font-size: 10.2pt; }
    .range-bar { width: 210px; }
  }
</style>
</head>
<body>
  <div class="top-id">
    <div class="patient">
      <img class="avatar" src="${media.prismIconPng}" alt="Sample Avatar">
      <div>
        <div class="sc">Verified System Specimen</div>
        <h1 style="margin:2px 0;font-size:13pt;">ARK-M3PRO-01 · Global Parity Run</h1>
        <div style="font-size:7.8pt;color:#475569;">Date: 2026-12-28 · Engine: bloodpdf v1.0.0 (Zero-Import Wasm)</div>
      </div>
    </div>
    <img src="${media.alphaSealPng}" style="width:48px;height:48px;" alt="Verified Seal">
  </div>

  <table class="lab">
    <thead>
      <tr>
        <th style="width:30%;">Metric (Ellipsis Overflow Test)</th>
        <th style="width:13%;">Measured</th>
        <th style="width:17%;">Reference</th>
        <th style="width:27%;">Visual Range Bar</th>
        <th style="width:13%;">Status</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="ellipsis-cell">Mean Chrome 159 Structural Similarity (23 Cases)</td>
        <td><strong>0.9989</strong></td>
        <td>0.950 – 1.000</td>
        <td><div class="range-bar"><div class="range-dot" style="left:77%;"></div></div></td>
        <td><span class="flag-ok">OPTIMAL</span></td>
      </tr>
      <tr>
        <td class="ellipsis-cell">Mean Absolute Pixel Error (MAE @ 150 DPI)</td>
        <td><strong>0.09</strong></td>
        <td>0.00 – 2.50</td>
        <td><div class="range-bar"><div class="range-dot" style="left:41%;"></div></div></td>
        <td><span class="flag-ok">OPTIMAL</span></td>
      </tr>
      <tr>
        <td class="ellipsis-cell">Warm Wasm Invoice Render Latency (Single-Thread)</td>
        <td><strong>4.79 ms</strong></td>
        <td>&lt; 15.0 ms</td>
        <td><div class="range-bar"><div class="range-dot" style="left:31%;"></div></div></td>
        <td><span class="flag-ok">FAST</span></td>
      </tr>
      <tr>
        <td class="ellipsis-cell">Single-File Zero-Import Wasm Artifact Footprint Limit</td>
        <td><strong>968 KB</strong></td>
        <td>&lt; 1024 KB</td>
        <td><div class="range-bar"><div class="range-dot" style="left:84%;"></div></div></td>
        <td><span class="flag-hi">NEAR CAP</span></td>
      </tr>
    </tbody>
  </table>

  <div class="chart-box">
    <strong style="font-size:8.5pt;">Vector SVG Area Waveform &amp; Latency Profile (50 Samples)</strong>
    <svg width="500" height="110" viewBox="0 0 500 110" style="display:block;margin-top:6px;">
      <defs>
        <linearGradient id="waveFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e11d48" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#e11d48" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <line x1="30" y1="15" x2="490" y2="15" stroke="#e2e8f0" stroke-width="1"/>
      <line x1="30" y1="50" x2="490" y2="50" stroke="#e2e8f0" stroke-width="1"/>
      <line x1="30" y1="85" x2="490" y2="85" stroke="#cbd5e1" stroke-width="1"/>
      <path d="M 30 70 L 75 62 L 120 65 L 165 44 L 210 54 L 255 36 L 300 48 L 345 26 L 390 38 L 435 29 L 480 32 L 480 85 L 30 85 Z" fill="url(#waveFill)"/>
      <path d="M 30 70 L 75 62 L 120 65 L 165 44 L 210 54 L 255 36 L 300 48 L 345 26 L 390 38 L 435 29 L 480 32" fill="none" stroke="#be123c" stroke-width="2"/>
      <text x="4" y="18" font-size="7" fill="#64748b">10ms</text>
      <text x="8" y="53" font-size="7" fill="#64748b">5ms</text>
      <text x="8" y="88" font-size="7" fill="#64748b">0ms</text>
      <text x="30" y="102" font-size="7" fill="#64748b">t=0</text>
      <text x="250" y="102" font-size="7" fill="#64748b">t=25</text>
      <text x="464" y="102" font-size="7" fill="#64748b">t=50</text>
    </svg>
  </div>

  <pre class="audit">SHA-256 Audit Digest (pre-wrap + overflow-wrap):
cli_sha256  = add585976c04f1e2bdd5226523af2e1eee78de9cb5f941c8a07b2d4c1190fa12cd8810aa77bc99120044ff11223344556677889900aabbccddeeff
wasm_sha256 = add585976c04f1e2bdd5226523af2e1eee78de9cb5f941c8a07b2d4c1190fa12cd8810aa77bc99120044ff11223344556677889900aabbccddeeff
status      = VERIFIED_BIT_IDENTICAL (0 Wasm host imports)</pre>

  <div class="sign-row">
    <div>
      <strong>Electronic Approval &amp; Vector Signature</strong><br>
      <span style="font-size:7.6pt;color:#475569;">Principal Systems Auditor · 2026-12-28</span>
    </div>
    <svg width="160" height="36" viewBox="0 0 160 36">
      <path d="M 8 28 C 18 6, 26 6, 30 24 C 34 10, 44 10, 50 24 C 58 14, 72 18, 92 22 C 110 25, 128 16, 152 20" fill="none" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="6" y1="33" x2="154" y2="33" stroke="#94a3b8" stroke-width="0.8"/>
    </svg>
  </div>
</body>
</html>`;
}

// ============================================================================
// PRESET 9 — Global UTF-8, Multi-Script & Multi-Currency Typography Showcase
// ============================================================================
const PRESET_MULTILINGUAL_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Global UTF-8, OpenType GPOS/GSUB &amp; Multi-Currency Showcase</title>
<style>
  @page {
    size: A4 portrait;
    margin: 15mm 15mm 16mm 15mm;
    @bottom-left { content: "bloodpdf · Embedded TrueType Type0 / CIDFontType2 + /ToUnicode CMap"; font-family: "IBM Plex Sans"; font-size: 7.5pt; color: #64748b; }
    @bottom-right { content: "Page " counter(page) " / " counter(pages); font-family: "IBM Plex Mono"; font-size: 7.5pt; color: #475569; }
  }
  * { box-sizing: border-box; }
  body { font-family: "IBM Plex Sans", sans-serif; font-size: 9pt; line-height: 1.48; color: #0f172a; margin: 0; }
  .hero {
    background: linear-gradient(120deg, #0f172a, #881337);
    color: #ffffff;
    border-radius: 8px;
    padding: 14px 16px;
    margin-bottom: 14px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .hero h1 { margin: 0; font-size: 14pt; }
  .hero p { margin: 3px 0 0 0; font-size: 8pt; color: #fecdd3; }
  .lang-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; }
  .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 9px 11px; background: #f8fafc; }
  .card h2 { margin: 0 0 4px 0; font-size: 8.6pt; color: #be123c; display: flex; justify-content: space-between; }
  .card p { margin: 0; font-size: 8.2pt; color: #1e293b; }
  .tag { font-family: "IBM Plex Mono", monospace; font-size: 7pt; color: #475569; }
  table.fx { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 8.2pt; }
  table.fx th { background: #0f172a; color: #ffffff; padding: 6px 8px; text-align: left; }
  table.fx th.num, table.fx td.num { text-align: right; font-family: "IBM Plex Mono", monospace; }
  table.fx td { padding: 5.5px 8px; border-bottom: 1px solid #e2e8f0; }
  .typo-box { border: 1px solid #cbd5e1; border-left: 4px solid #be123c; border-radius: 6px; padding: 10px 12px; background: #ffffff; }
  .typo-box h3 { margin: 0 0 5px 0; font-size: 9pt; }
  .mono { font-family: "IBM Plex Mono", monospace; font-size: 8.2pt; }
  @media (max-width: 165mm) {
    body { font-size: 8pt; }
    .hero { flex-direction: column; align-items: flex-start; gap: 5px; }
    .hero h1 { font-size: 11.5pt; }
    .lang-grid { grid-template-columns: 1fr; }
    table.fx { font-size: 7.1pt; }
    table.fx th, table.fx td { padding: 4px 4px; }
  }
  @media (min-width: 245mm) {
    body { font-size: 9.6pt; }
    .lang-grid { grid-template-columns: 1fr 1fr 1fr; gap: 12px; }
  }
  @media (min-width: 340mm) {
    body { font-size: 10.4pt; }
    .lang-grid { grid-template-columns: 1fr 1fr 1fr; gap: 16px; }
  }
  @media (max-height: 225mm) {
    .hero { padding: 10px 14px; margin-bottom: 9px; }
    .lang-grid { gap: 7px; margin-bottom: 9px; }
  }
</style>
</head>
<body>
  <div class="hero">
    <div>
      <h1>Global UTF-8 &amp; OpenType Typography</h1>
      <p>TrueType Subsetting · /ToUnicode Searchable CMap · GPOS Kerning · GSUB Ligatures</p>
    </div>
    <div class="mono" style="text-align:right;color:#fda4af;">EN · DE · FR · ES · PL · TR</div>
  </div>

  <div class="lang-grid">
    <div class="card">
      <h2><span>English (US / UK)</span><span class="tag">en-US</span></h2>
      <p>Sphinx of black quartz, judge my vow. Deterministic PDF 1.7 layout with zero host imports and exact Chrome 159 kerning.</p>
    </div>
    <div class="card">
      <h2><span>Deutsch (DACH)</span><span class="tag">de-DE</span></h2>
      <p>Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich. Prüfsummen, Umlaute (ÄÖÜäöüß) und Währungszeichen (€).</p>
    </div>
    <div class="card">
      <h2><span>Français (EU / CH)</span><span class="tag">fr-FR</span></h2>
      <p>Voix ambiguë d’un cœur qui, au zéphyr, préfère les jattes de kiwis. Caractères accentués : ÉÈÊËÀÂÇÎÏÔÙÛŒ.</p>
    </div>
    <div class="card">
      <h2><span>Español (ES / LATAM)</span><span class="tag">es-ES</span></h2>
      <p>¿Qué factura electrónica certificada? El veloz murciélago hindú comía feliz cardillo y kiwi — ÑñÁÉÍÓÚÜ¡!</p>
    </div>
    <div class="card">
      <h2><span>Polski (CEE)</span><span class="tag">pl-PL</span></h2>
      <p>Zażółć gęślą jaźń — pełne kodowanie UTF-8 dla faktur europejskich i znaków diakrytycznych: ĄĆĘŁŃÓŚŹŻ.</p>
    </div>
    <div class="card">
      <h2><span>Türkçe (e-Fatura / GİB)</span><span class="tag">tr-TR</span></h2>
      <p>Pijamalı hasta yağız şoföre çabucak güvendi. Tam Türkçe alt kümeleme: <strong>ğüşiöçĞÜŞİÖÇ</strong> · KDV (%20) · <strong>₺114.600,00</strong>.</p>
    </div>
  </div>

  <table class="fx">
    <thead>
      <tr>
        <th style="width:24%;">Settlement Corridor</th>
        <th style="width:26%;">Tax / Standard</th>
        <th style="width:16%;">Currency</th>
        <th class="num" style="width:17%;">Net Amount</th>
        <th class="num" style="width:17%;">Gross Total</th>
      </tr>
    </thead>
    <tbody>
      <tr><td>San Francisco → Austin</td><td>US Sales Tax (8.25%)</td><td>USD ($)</td><td class="num">$8,550.00</td><td class="num">$9,255.38</td></tr>
      <tr><td>Zürich → Frankfurt</td><td>EU PEPPOL / MwSt (19%)</td><td>EUR (€)</td><td class="num">€7,420.00</td><td class="num">€8,829.80</td></tr>
      <tr><td>London → Edinburgh</td><td>UK MTD VAT (20%)</td><td>GBP (£)</td><td class="num">£6,180.00</td><td class="num">£7,416.00</td></tr>
      <tr><td>Tokyo → Singapore</td><td>JP Consumption (10%)</td><td>JPY (¥)</td><td class="num">¥1,240,000</td><td class="num">¥1,364,000</td></tr>
      <tr><td>İstanbul → Ankara</td><td>GİB e-Fatura KDV (20%)</td><td>TRY (₺)</td><td class="num">₺95.500,00</td><td class="num">₺114.600,00</td></tr>
    </tbody>
  </table>

  <div class="typo-box">
    <h3>OpenType GPOS Kerning, GSUB Ligatures &amp; Technical Symbols</h3>
    <p style="margin:0 0 6px 0;"><strong>Kerning pairs:</strong> AVATAR · WAVE · To · Yo · LT · P.A.V. — <strong>Ligatures:</strong> fi · fl · ffi · ffl · office · workflow · offline</p>
    <p class="mono" style="margin:0;">Math &amp; Science: H<sub>2</sub>O · E = mc<sup>2</sup> · ± × ÷ ≠ ≤ ≥ ∞ √ π ∑ ∫ → ↔ ✓ • —</p>
  </div>
</body>
</html>`;

// ============================================================================
// PRESET 12 — Arabic & Persian RTL Commercial Invoice (dir="rtl", Harakat, BiDi)
// ============================================================================
const RTL_INVOICE_QR = buildVectorQrSvg(0x20260627, 74, '#111827', '#ffffff');

const PRESET_RTL_ARABIC_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>فاتورة إلكترونية INV-2026-0842 — شركة النجم السحابي للأنظمة</title>
  <meta name="author" content="شركة النجم السحابي للأنظمة" />
  <style>
    :root {
      --crimson: #c8102e;
      --ink: #111827;
      --muted: #4b5563;
      --soft: #6b7280;
      --line: #e5e7eb;
      --surface: #f8fafc;
      --emerald: #047857;
      --emerald-bg: #ecfdf5;
    }
    @page {
      size: A4 portrait;
      margin: 12mm 14mm 13mm 14mm;
      @bottom-left {
        content: "Page " counter(page) " / " counter(pages);
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.5pt;
        color: #6b7280;
      }
      @bottom-right {
        content: "bloodpdf.dev · ZATCA e-Invoice · INV-2026-0842";
        font-family: "IBM Plex Sans", sans-serif;
        font-size: 7.5pt;
        color: #6b7280;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      direction: rtl;
      font-family: "Noto Sans Arabic", "IBM Plex Sans", sans-serif;
      font-size: 8.6pt;
      line-height: 1.48;
      color: var(--ink);
    }
    .accent-bar {
      height: 3.5pt;
      background: linear-gradient(270deg, #c8102e 0%, #881337 55%, #111827 100%);
      border-radius: 2pt;
      margin-bottom: 8pt;
    }
    .bismillah-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #111827;
      color: #f9fafb;
      border-radius: 6pt;
      padding: 5pt 11pt;
      margin-bottom: 10pt;
    }
    .bismillah-text {
      font-size: 10pt;
      font-weight: 700;
      color: #ffffff;
    }
    .hamdala-text {
      font-size: 7.9pt;
      color: #fda4af;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 11pt;
      gap: 10pt;
    }
    .brand-block {
      display: flex;
      align-items: center;
      gap: 9pt;
    }
    .company-name {
      font-size: 12.5pt;
      font-weight: 700;
      color: var(--ink);
      margin: 0 0 1.5pt 0;
    }
    .company-sub {
      font-size: 7.7pt;
      color: var(--muted);
      margin: 0;
    }
    .invoice-meta {
      text-align: left;
    }
    .doc-label {
      font-size: 14pt;
      font-weight: 700;
      color: var(--crimson);
      margin: 0 0 2pt 0;
    }
    .doc-id {
      font-family: "IBM Plex Mono", "Noto Sans Arabic", monospace;
      font-size: 8pt;
      color: var(--ink);
      font-weight: 700;
      margin: 0 0 3pt 0;
    }
    .status-badge {
      display: inline-block;
      background-color: var(--emerald-bg);
      color: var(--emerald);
      border: 1pt solid #a7f3d0;
      border-radius: 99pt;
      padding: 1.5pt 8pt;
      font-size: 7.4pt;
      font-weight: 700;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 9pt;
      background-color: var(--surface);
      border: 1pt solid var(--line);
      border-radius: 6pt;
      padding: 8pt 11pt;
      margin-bottom: 11pt;
    }
    .meta-col h3 {
      margin: 0 0 3.5pt 0;
      font-size: 7.8pt;
      font-weight: 700;
      color: var(--crimson);
      border-bottom: 0.75pt solid #e2e8f0;
      padding-bottom: 2.5pt;
    }
    .meta-col p {
      margin: 0 0 2pt 0;
      font-size: 7.9pt;
      color: var(--muted);
    }
    .meta-col strong {
      color: var(--ink);
      font-weight: 700;
    }
    .mono {
      font-family: "IBM Plex Mono", "IBM Plex Sans", monospace;
      font-size: 7.8pt;
    }
    table.items {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 10pt;
    }
    table.items thead th {
      background-color: #111827;
      color: #ffffff;
      font-size: 7.8pt;
      font-weight: 700;
      padding: 6pt 7pt;
      text-align: right;
    }
    table.items thead th.num {
      text-align: left;
    }
    table.items tbody td {
      padding: 6pt 7pt;
      border-bottom: 0.75pt solid var(--line);
      vertical-align: top;
      font-size: 8.1pt;
    }
    table.items tbody tr:nth-child(even) td {
      background-color: #fafafa;
    }
    .item-title {
      font-weight: 700;
      color: var(--ink);
      margin-bottom: 1.5pt;
    }
    .item-desc {
      font-size: 7.4pt;
      color: var(--soft);
    }
    td.num {
      text-align: left;
      font-family: "IBM Plex Mono", "Noto Sans Arabic", monospace;
      white-space: nowrap;
      font-size: 7.9pt;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12pt;
      margin-top: 4pt;
      break-inside: avoid;
    }
    .totals-box {
      width: 210pt;
      border: 1pt solid var(--line);
      border-radius: 6pt;
      overflow: hidden;
    }
    .total-line {
      display: flex;
      justify-content: space-between;
      padding: 4.5pt 9pt;
      font-size: 8pt;
      border-bottom: 0.75pt solid var(--line);
    }
    .total-line span.lbl {
      color: var(--muted);
    }
    .total-line.grand {
      background-color: #111827;
      color: #ffffff;
      font-size: 9.4pt;
      font-weight: 700;
      border-bottom: none;
      padding: 6.5pt 9pt;
    }
    .total-line.grand span.lbl {
      color: #fca5a5;
    }
    .total-line.sar-sub {
      background-color: #fef2f2;
      color: #991b1b;
      font-size: 7.6pt;
      font-weight: 700;
      border-bottom: none;
    }
    .payment-card {
      flex: 1;
      display: flex;
      gap: 10pt;
      align-items: center;
      border: 1pt solid var(--line);
      border-radius: 6pt;
      padding: 7.5pt 10pt;
      background-color: var(--surface);
    }
    .qr-box {
      padding: 3.5pt;
      background-color: #ffffff;
      border: 0.75pt solid #d1d5db;
      border-radius: 4pt;
      text-align: center;
      flex-shrink: 0;
    }
    .qr-caption {
      font-size: 6.2pt;
      font-family: "IBM Plex Mono", monospace;
      color: var(--soft);
      margin-top: 2pt;
    }
    .bank-info h4 {
      margin: 0 0 3pt 0;
      font-size: 8pt;
      font-weight: 700;
      color: var(--ink);
    }
    .bank-info p {
      margin: 0 0 2pt 0;
      font-size: 7.3pt;
      color: var(--muted);
    }
    .persian-note {
      margin-top: 10pt;
      padding: 7.5pt 11pt;
      border-right: 3.5pt solid var(--crimson);
      background-color: #fff5f5;
      border-radius: 5pt 0 0 5pt;
      font-size: 7.8pt;
      color: #374151;
      break-inside: avoid;
    }
    .persian-note strong {
      color: #991b1b;
    }
    @media (max-width: 165mm) {
      body { font-size: 8pt; }
      .bismillah-bar { flex-direction: column; align-items: flex-start; gap: 3pt; }
      .header { flex-direction: column; }
      .invoice-meta { text-align: right; }
      .meta-grid { grid-template-columns: 1fr; }
      .summary-row { flex-direction: column; }
      .totals-box { width: 100%; }
      table.items thead th, table.items tbody td { padding: 5pt 5pt; font-size: 7.4pt; }
    }
    @media (min-width: 245mm) {
      body { font-size: 9.8pt; }
      .totals-box { width: 245pt; }
    }
    @media (min-width: 340mm) {
      body { font-size: 10.6pt; }
      .totals-box { width: 270pt; }
    }
    @media (max-height: 225mm) {
      .bismillah-bar { margin-bottom: 8pt; padding: 4pt 10pt; }
      .header { margin-bottom: 9pt; }
      .meta-grid { margin-bottom: 9pt; padding: 7pt 10pt; }
      table.items tbody td { padding: 5pt 7pt; }
      .persian-note { margin-top: 8pt; padding: 6pt 10pt; }
    }
  </style>
</head>
<body>
  <div class="accent-bar"></div>

  <div class="bismillah-bar">
    <span class="bismillah-text">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</span>
    <span class="hamdala-text">الحمد لله رب العالمين · السنة المالية ٢٠٢٦</span>
  </div>

  <div class="header">
    <div class="brand-block">
      <svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
        <rect x="0" y="0" width="44" height="44" rx="9" fill="#111827"/>
        <polygon points="22,6 26.5,14 35,14 29,21 32,30 22,25.5 12,30 15,21 9,14 17.5,14" fill="none" stroke="#ff4d5e" stroke-width="1.8"/>
        <polygon points="22,11 31,22 22,33 13,22" fill="#c8102e" fill-opacity="0.88"/>
        <circle cx="22" cy="22" r="3.2" fill="#ffffff"/>
      </svg>
      <div>
        <h1 class="company-name">شركة النجم السحابي للأنظمة الإلكترونية</h1>
        <p class="company-sub">الرياض · المملكة العربية السعودية · بوابة الفوترة الإلكترونية — bloodpdf.dev</p>
      </div>
    </div>
    <div class="invoice-meta">
      <div class="doc-label">فاتورة إلكترونية</div>
      <div class="doc-id">INV-2026-0842 · ٢٠٢٦/١٢/٢٨</div>
      <span class="status-badge">معتمدة · ZATCA Phase 2 ✓</span>
    </div>
  </div>

  <div class="meta-grid">
    <div class="meta-col">
      <h3>بيانات المورد والنظام الآلي</h3>
      <p><strong>شركة النجم السحابي للأنظمة — ذ.م.م</strong></p>
      <p>طريق الملك فهد، حي العليا، الرياض 12214</p>
      <p>الرقم الضريبي: <span class="mono">310482910400003</span></p>
      <p>البريد الإلكتروني: <span class="mono">billing@bloodpdf.dev</span></p>
    </div>
    <div class="meta-col">
      <h3>بيانات العميل ومرجع الطلب</h3>
      <p><strong>مجموعة المدار الرقمي للتقنية المتقدمة</strong></p>
      <p>مركز الملك عبدالله المالي، الرياض — المملكة العربية السعودية</p>
      <p>مرجع العقد: <span class="mono">PO-KSA-2026-119</span> · تاريخ الاستحقاق: <span class="mono">2027-01-27</span></p>
      <p>العملة والمرجع: <span class="mono">SAR 42,500.00</span> · بوابة <span class="mono">bloodpdf.dev</span></p>
    </div>
  </div>

  <table class="items">
    <thead>
      <tr>
        <th style="width:7%;">رقم</th>
        <th style="width:45%;">البند والوصف التفصيلي</th>
        <th class="num" style="width:12%;">الكمية</th>
        <th class="num" style="width:18%;">سعر الوحدة</th>
        <th class="num" style="width:18%;">الإجمالي</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="mono">٠١</td>
        <td>
          <div class="item-title">ترخيص محرك الطباعة الإلكترونية الآلي — SKU-WASM-01</div>
          <div class="item-desc">رخصة مؤسسية لتوليد ملفات PDF 1.7 بحتمية كاملة وتشكيل عربي متكامل بدون استيراد خارجي.</div>
        </td>
        <td class="num">2</td>
        <td class="num">SAR 10,500.00</td>
        <td class="num">SAR 21,000.00</td>
      </tr>
      <tr>
        <td class="mono">٠٢</td>
        <td>
          <div class="item-title">بوابة التكامل الآمن مع الفوترة الإلكترونية — SKU-ZATCA-02</div>
          <div class="item-desc">ربط مباشر وتوقيع رقمي ورموز استجابة سريعة (QR) مع التحقق الفوري من الإجمال والضريبة.</div>
        </td>
        <td class="num">1</td>
        <td class="num">SAR 9,800.00</td>
        <td class="num">SAR 9,800.00</td>
      </tr>
      <tr>
        <td class="mono">٠٣</td>
        <td>
          <div class="item-title">حزمة خطوط الطباعة العالمية والتوطين — SKU-I18N-03</div>
          <div class="item-desc">دعم الخطوط العربية والفارسية والعبرية والآسيوية مع تثبيت الحركات (Harakat) وروابط لام-ألف.</div>
        </td>
        <td class="num">1</td>
        <td class="num">SAR 6,156.52</td>
        <td class="num">SAR 6,156.52</td>
      </tr>
    </tbody>
  </table>

  <div class="summary-row">
    <div class="payment-card">
      <div class="qr-box">
        ${RTL_INVOICE_QR}
        <div class="qr-caption">ZATCA TLV QR</div>
      </div>
      <div class="bank-info">
        <h4>بيانات التحويل البنكي والتحقق الإلكتروني</h4>
        <p><strong>البنك:</strong> مصرف الراجحي — الرياض · الفرع الرئيسي</p>
        <p><strong>رقم الآيبان (IBAN):</strong> <span class="mono">SA44 2000 0001 2345 6789 1011</span></p>
        <p><strong>المرجع المالي:</strong> <span class="mono">INV-2026-0842</span> · <span class="mono">billing@bloodpdf.dev</span></p>
        <p><strong>التحقق الفوري:</strong> امسح رمز الاستجابة السريعة للتحقق عبر <span class="mono">bloodpdf.dev</span></p>
      </div>
    </div>

    <div class="totals-box">
      <div class="total-line">
        <span class="lbl">المجموع قبل الضريبة</span>
        <span class="mono">SAR 36,956.52</span>
      </div>
      <div class="total-line">
        <span class="lbl">ضريبة القيمة المضافة (15%)</span>
        <span class="mono">SAR 5,543.48</span>
      </div>
      <div class="total-line grand">
        <span class="lbl">الإجمالي المستحق</span>
        <span class="mono">SAR 42,500.00</span>
      </div>
      <div class="total-line sar-sub">
        <span>إجمال الفاتورة للعام ٢٠٢٦</span>
        <span class="mono">INV-2026-0842</span>
      </div>
    </div>
  </div>

  <div class="persian-note">
    <strong>یادداشت فارسی (Persian / Farsi RTL Support):</strong>
    فاکتور الکترونیکی با پشتیبانی کامل از حروف پ چ ژ گ و اتصال هوشمند حروف فارسی و عربی در سال ۲۰۲۶.
    این سند با موتور خالص <span class="mono">bloodpdf</span> بدون هیچ وابستگی خارجی تولید شده و متن آن با ترتیب منطقی کامل قابل جستجو و کپی است.
  </div>
</body>
</html>`;

// ============================================================================
// PRESET 13 — Global World Scripts & Alphabets Specimen (14 Writing Systems)
// ============================================================================
const PRESET_WORLD_SCRIPTS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Global World Scripts &amp; Alphabets Specimen — 14 Writing Systems</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 13mm 13mm 13mm;
      @bottom-left {
        content: "bloodpdf · Global Writing Systems Conformance (BiDi RTL · GSUB/GPOS · UAX #14 CJK)";
        font-family: "IBM Plex Sans", sans-serif;
        font-size: 7pt;
        color: #64748b;
      }
      @bottom-right {
        content: "Page " counter(page) " / " counter(pages);
        font-family: "IBM Plex Mono", monospace;
        font-size: 7pt;
        color: #475569;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", "Noto Sans Arabic", "Noto Sans Hebrew", "Noto Sans Devanagari", "Noto Sans Thai", "Noto Sans Georgian", "Noto Sans Armenian", "Noto Sans CJK Subset", sans-serif;
      font-size: 8.3pt;
      line-height: 1.44;
      color: #0f172a;
    }
    .hero {
      background: linear-gradient(120deg, #09090d 0%, #4c0519 52%, #9f1239 100%);
      color: #ffffff;
      border-radius: 8pt;
      padding: 11pt 14pt;
      margin-bottom: 10pt;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10pt;
    }
    .hero h1 {
      margin: 0;
      font-size: 13.5pt;
      letter-spacing: -0.02em;
    }
    .hero p {
      margin: 2.5pt 0 0 0;
      font-size: 7.6pt;
      color: #fecdd3;
    }
    .hero-pill {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.4pt;
      font-weight: 700;
      padding: 4pt 8pt;
      border-radius: 5pt;
      background: rgba(255, 255, 255, 0.12);
      border: 0.75pt solid rgba(254, 205, 211, 0.35);
      color: #ffe4e6;
      white-space: nowrap;
      text-align: right;
    }
    .sec-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      border-bottom: 1.25pt solid #111827;
      padding-bottom: 2.5pt;
      margin: 9pt 0 6pt 0;
    }
    .sec-head h2 {
      margin: 0;
      font-size: 8.8pt;
      font-weight: 700;
      color: #9f1239;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .sec-head span {
      font-family: "IBM Plex Mono", monospace;
      font-size: 6.9pt;
      color: #64748b;
    }
    .grid-3 {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 7pt;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7pt;
    }
    .card {
      border: 0.75pt solid #cbd5e1;
      border-radius: 5.5pt;
      padding: 7pt 9pt;
      background: #f8fafc;
      break-inside: avoid;
    }
    .card-rtl {
      border-right: 3pt solid #c8102e;
      background: #fffafb;
    }
    .card-cjk {
      border-left: 3pt solid #111827;
      background: #ffffff;
    }
    .card-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 3.5pt;
      gap: 4pt;
    }
    .card-name {
      font-size: 7.9pt;
      font-weight: 700;
      color: #0f172a;
    }
    .card-tag {
      font-family: "IBM Plex Mono", monospace;
      font-size: 6.5pt;
      color: #be123c;
      background: #ffe4e6;
      padding: 1pt 4.5pt;
      border-radius: 3pt;
      white-space: nowrap;
    }
    .sample {
      margin: 0;
      font-size: 8.1pt;
      line-height: 1.48;
      color: #1e293b;
    }
    .sample-ar {
      font-family: "Noto Sans Arabic", "IBM Plex Sans", sans-serif;
      font-size: 8.8pt;
      line-height: 1.65;
    }
    .sample-he {
      font-family: "Noto Sans Hebrew", "IBM Plex Sans", sans-serif;
      font-size: 8.8pt;
      line-height: 1.55;
    }
    .sample-ka {
      font-family: "Noto Sans Georgian", "IBM Plex Sans", sans-serif;
    }
    .sample-hy {
      font-family: "Noto Sans Armenian", "IBM Plex Sans", sans-serif;
    }
    .sample-hi {
      font-family: "Noto Sans Devanagari", "IBM Plex Sans", sans-serif;
      font-size: 8.6pt;
      line-height: 1.55;
    }
    .sample-th {
      font-family: "Noto Sans Thai", "IBM Plex Sans", sans-serif;
      font-size: 8.6pt;
      line-height: 1.58;
    }
    .sample-cjk {
      font-family: "Noto Sans CJK Subset", "IBM Plex Sans", sans-serif;
      font-size: 8.1pt;
      line-height: 1.55;
    }
    .currency-strip {
      margin-top: 9pt;
      padding: 8pt 11pt;
      border-radius: 6pt;
      background: #111827;
      color: #f8fafc;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10pt;
      break-inside: avoid;
    }
    .currency-label {
      font-size: 7.4pt;
      font-weight: 700;
      color: #fda4af;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .currency-glyphs {
      font-family: "IBM Plex Sans", sans-serif;
      font-size: 11.5pt;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: #ffffff;
    }
    .currency-codes {
      font-family: "IBM Plex Mono", monospace;
      font-size: 6.8pt;
      color: #cbd5e1;
      text-align: right;
    }
    @media (max-width: 165mm) {
      body { font-size: 7.6pt; }
      .hero { flex-direction: column; align-items: flex-start; }
      .grid-3, .grid-2 { grid-template-columns: 1fr; }
      .currency-strip { flex-direction: column; align-items: flex-start; }
    }
    @media (min-width: 245mm) {
      body { font-size: 9pt; }
      .sample { font-size: 8.8pt; }
    }
    @media (min-width: 340mm) {
      body { font-size: 9.8pt; }
      .sample { font-size: 9.5pt; }
    }
    @media (max-height: 225mm) {
      .hero { padding: 8pt 12pt; margin-bottom: 7pt; }
      .sec-head { margin: 6pt 0 4pt 0; }
      .card { padding: 5.5pt 7.5pt; }
    }
  </style>
</head>
<body>
  <div class="hero">
    <div>
      <h1>Global World Scripts &amp; Alphabets Specimen</h1>
      <p>14 Writing Systems · BiDi RTL &amp; Contextual Arabic Shaping · OpenType GPOS Marks · UAX #14 CJK Line-Breaking</p>
    </div>
    <div class="hero-pill">14 ALPHABETS · PDF 1.7<br>0 HOST IMPORTS · UTF-8</div>
  </div>

  <!-- 1. RTL SCRIPTS -->
  <div class="sec-head">
    <h2>1. Right-to-Left Scripts (BiDi · GSUB Shaping · Harakat &amp; Niqqud)</h2>
    <span>AR · FA · HE</span>
  </div>
  <div class="grid-3">
    <div class="card card-rtl">
      <div class="card-top">
        <span class="card-name">Arabic (العربية)</span>
        <span class="card-tag">RTL · GSUB</span>
      </div>
      <p class="sample sample-ar" dir="rtl">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ — الفاتورة الإلكترونية والنظام الآلي للطباعة الحتمية · INV-2026 (٢٠٢٦).</p>
    </div>
    <div class="card card-rtl">
      <div class="card-top">
        <span class="card-name">Persian (فارسی)</span>
        <span class="card-tag">RTL · پ چ ژ گ</span>
      </div>
      <p class="sample sample-ar" dir="rtl">فاکتور الکترونیکی با پشتیبانی کامل از حروف پ، چ، ژ، گ و اتصال ک/ی برای چاپ دقیق اسناد (۲۰۲۶).</p>
    </div>
    <div class="card card-rtl">
      <div class="card-top">
        <span class="card-name">Hebrew (עברית)</span>
        <span class="card-tag">RTL · Niqqud</span>
      </div>
      <p class="sample sample-he" dir="rtl">שָׁלוֹם עוֹלָם! מָנוֹעַ PDF 1.7 מַהִיר וְדֶטֶרְמִינִיסְטִי — גרסה 2026, סה״כ ₪14,850.00.</p>
    </div>
  </div>

  <!-- 2. EUROPEAN & EURASIAN -->
  <div class="sec-head">
    <h2>2. European &amp; Eurasian Alphabets</h2>
    <span>TR · VI · EL · RU/UK · KA · HY</span>
  </div>
  <div class="grid-3">
    <div class="card">
      <div class="card-top">
        <span class="card-name">Turkish &amp; Extended Latin</span>
        <span class="card-tag">TR · EU</span>
      </div>
      <p class="sample">Pijamalı hasta yağız şoföre çabucak güvendi: <strong>ğüşiöçĞÜŞİÖÇ</strong> · ÄÖÜß · ÉÈÊÇ · ŁŻŹĆŚ · ₺ €.</p>
    </div>
    <div class="card">
      <div class="card-top">
        <span class="card-name">Vietnamese (Tiếng Việt)</span>
        <span class="card-tag">Chữ Quốc ngữ</span>
      </div>
      <p class="sample">Tiếng Việt — Chữ Quốc ngữ: Tôi có thể ăn thủy tinh mà không hại gì. Đầy đủ thanh điệu (ă â đ ê ô ơ ư).</p>
    </div>
    <div class="card">
      <div class="card-top">
        <span class="card-name">Greek (Ελληνικά)</span>
        <span class="card-tag">EL · Poly-Acc</span>
      </div>
      <p class="sample">Ελληνικά — Ξεσκεπάζω την ψυχοφθόρα βδελυγμία. Πλήρης υποστήριξη ελληνικού αλφαβήτου και τόνων (Ω α β γ).</p>
    </div>
    <div class="card">
      <div class="card-top">
        <span class="card-name">Cyrillic (Русский &amp; Українська)</span>
        <span class="card-tag">RU · UK</span>
      </div>
      <p class="sample">Съешь ещё этих мягких французских булок, да выпей же чаю. Українська абетка: Її Єє Ґґ Іі.</p>
    </div>
    <div class="card">
      <div class="card-top">
        <span class="card-name">Georgian (ქართული)</span>
        <span class="card-tag">KA · Mkhedruli</span>
      </div>
      <p class="sample sample-ka">ქართული — ბეჭდვის სწრაფი და ზუსტი სისტემა PDF 1.7 ფორმატში, სრული უნიკოდის მხარდაჭერით.</p>
    </div>
    <div class="card">
      <div class="card-top">
        <span class="card-name">Armenian (Հայերեն)</span>
        <span class="card-tag">HY · U+0530</span>
      </div>
      <p class="sample sample-hy">Հայերեն — Այբուբենի ամբողջական աջակցություն PDF 1.7 փաստաթղթերի ստեղծման համար՝ արագ և ճշգրիտ։</p>
    </div>
  </div>

  <!-- 3. EAST ASIAN (CJK UAX #14 WRAPPING) -->
  <div class="sec-head">
    <h2>3. East Asian CJK Scripts (UAX #14 Line-Breaking &amp; Kinsoku Shori)</h2>
    <span>JA · ZH-Hans/Hant · KO</span>
  </div>
  <div class="grid-3">
    <div class="card card-cjk">
      <div class="card-top">
        <span class="card-name">Japanese (日本語)</span>
        <span class="card-tag">漢字・かな</span>
      </div>
      <p class="sample sample-cjk">日本語（漢字・ひらがな・カタカナ）の組版テストです。純粋なBlood言語で書かれたbloodpdfエンジンは、外部インポートゼロのWebAssemblyとしてブラウザ上で高速に動作し、UAX #14禁則処理に従って美しい改行とPDF 1.7出力を実現します。</p>
    </div>
    <div class="card card-cjk">
      <div class="card-top">
        <span class="card-name">Chinese (简/繁中文)</span>
        <span class="card-tag">ZH · UAX #14</span>
      </div>
      <p class="sample sample-cjk">简体中文与繁體中文排版测试：本引擎采用纯Blood语言编写，零外部导入且支持确定性PDF 1.7输出。系统遵循UAX #14标准自动换行，确保标点符号（。、，！？）不会出现在行首，适用于全球电子发票与技術文檔。</p>
    </div>
    <div class="card card-cjk">
      <div class="card-top">
        <span class="card-name">Korean (한국어 한글)</span>
        <span class="card-tag">KO · Hangul</span>
      </div>
      <p class="sample sample-cjk">한국어 한글 조판 테스트입니다. 순수 Blood 언어로 작성된 bloodpdf 엔진은 외부 임포트 없는 WebAssembly 환경에서 결정론적인 PDF 1.7 문서를 밀리초 단위로 생성하며, 긴 문단도 자연스럽게 줄바꿈됩니다.</p>
    </div>
  </div>

  <!-- 4. SOUTH & SOUTHEAST ASIAN (GPOS MARKS) -->
  <div class="sec-head">
    <h2>4. South &amp; Southeast Asian Scripts (OpenType GPOS Combining Marks)</h2>
    <span>HI · TH</span>
  </div>
  <div class="grid-2">
    <div class="card">
      <div class="card-top">
        <span class="card-name">Devanagari / Hindi (हिन्दी — देवनागरी)</span>
        <span class="card-tag">HI · GPOS</span>
      </div>
      <p class="sample sample-hi">हिन्दी (देवनागरी) — भारत की प्रमुख लिपि। शुद्ध Blood भाषा में निर्मित तेज़ और सटीक PDF 1.7 इंजन, मात्राओं और संयुक्ताक्षरों के समर्थन सहित।</p>
    </div>
    <div class="card">
      <div class="card-top">
        <span class="card-name">Thai (ภาษาไทย)</span>
        <span class="card-tag">TH · Tone Marks</span>
      </div>
      <p class="sample sample-th">ภาษาไทย — การจัดวางสระและวรรณยุกต์ด้วย OpenType GPOS อย่างแม่นยำ สร้างเอกสาร PDF 1.7 ที่รวดเร็วและปลอดภัยในเบราว์เซอร์</p>
    </div>
  </div>

  <!-- 5. GLOBAL CURRENCY & TECHNICAL SYMBOL STRIP -->
  <div class="currency-strip">
    <div>
      <div class="currency-label">Global Currency &amp; Technical Symbols</div>
      <div class="currency-glyphs">₺  €  £  ¥  ₩  ₹  ₪  ₽  ₿  —  •  ✓</div>
    </div>
    <div class="currency-codes">
      TRY · EUR · GBP · JPY · KRW<br>
      INR · ILS · RUB · BTC · UTF-8
    </div>
  </div>
</body>
</html>`;

export const PRESETS = [
  {
    id: 'invoice',
    index: 1,
    name: 'Enterprise SaaS Invoice',
    shortName: 'SaaS Invoice',
    tag: '1p · USD/EUR · QR',
    description: 'Global enterprise SaaS invoice ($ / €) with inline SVG mark, itemized cloud table & vector payment QR code.',
    pageSize: 'A4',
    landscape: false,
    html: PRESET_INVOICE_HTML,
  },
  {
    id: 'report',
    index: 2,
    name: 'Executive Financial Report',
    shortName: 'Exec Report',
    tag: '4p · Charts · thead',
    description: 'Multi-page board report with SVG bar & line charts, repeating <thead>, @page counters & PDF bookmarks.',
    pageSize: 'A4',
    landscape: false,
    html: buildExecutiveReportHtml(),
  },
  {
    id: 'showcase',
    index: 3,
    name: 'HTML5/CSS3 & Media Lab',
    shortName: 'All Elements',
    tag: '3p · JPEG/PNG · Forms',
    description: '3-page showcase: baseline JPEG, 32-bit RGBA PNG /SMask, column-count: 2, float, form widgets, colspan/rowspan & SVG.',
    pageSize: 'A4',
    landscape: false,
    get html() {
      if (!this._cached) this._cached = buildMediaShowcaseHtml();
      return this._cached;
    },
  },
  {
    id: 'catalog',
    index: 4,
    name: 'Visual Product Catalog',
    shortName: 'Image Catalog',
    tag: '2×3 Grid · 6 Images',
    description: '2×3 CSS Grid catalog with 6 embedded raster covers, object-fit: cover, position: absolute badges & box-shadow.',
    pageSize: 'A4',
    landscape: false,
    get html() {
      if (!this._cached) this._cached = buildProductCatalogHtml();
      return this._cached;
    },
  },
  {
    id: 'telemetry',
    index: 5,
    name: 'Lab Telemetry & Audit',
    shortName: 'Lab Audit',
    tag: 'Ellipsis · Wave · Sign',
    description: 'Circular avatar, RGBA seal, text-overflow: ellipsis, linear-gradient range bars, SVG area waveform & signature.',
    pageSize: 'A4',
    landscape: false,
    get html() {
      if (!this._cached) this._cached = buildTelemetryLabHtml();
      return this._cached;
    },
  },
  {
    id: 'resume',
    index: 6,
    name: 'Modern 2-Column Resume',
    shortName: '2-Col Resume',
    tag: 'CSS Grid · Flexbox',
    description: 'Two-column executive resume using CSS Grid, Flexbox skill pills, rounded SVG monogram & border accents.',
    pageSize: 'A4',
    landscape: false,
    html: PRESET_RESUME_HTML,
  },
  {
    id: 'spec',
    index: 7,
    name: 'Architecture RFC & Spec',
    shortName: 'API Spec',
    tag: '3p · TOC · Outlines',
    description: 'Multi-page architecture spec with clickable #anchor TOC, external links, monospace code blocks & SVG diagram.',
    pageSize: 'A4',
    landscape: false,
    html: PRESET_SPEC_HTML,
  },
  {
    id: 'ticket',
    index: 8,
    name: 'Boarding Pass & VIP Pass',
    shortName: 'Boarding Pass',
    tag: 'SFO→ZRH · Barcode',
    description: 'Flexbox airline boarding pass & summit VIP pass with dashed tear line, vector Code-128 barcode & 2D QR codes.',
    pageSize: 'A4',
    landscape: false,
    html: PRESET_TICKET_HTML,
  },
  {
    id: 'multilingual',
    index: 9,
    name: 'Global UTF-8 & Currencies',
    shortName: 'Global UTF-8',
    tag: 'EN·DE·FR·TR·PL · $€£¥₺',
    description: 'Pan-European & Turkish UTF-8 (ğüşiöçĞÜŞİÖÇ, ÄÖÜß, ÉÈÊÇ, ŁŻŹĆŚ), multi-currency ($ € £ ¥ ₺) & OpenType ligatures.',
    pageSize: 'A4',
    landscape: false,
    html: PRESET_MULTILINGUAL_HTML,
  },
  {
    id: 'stress50',
    index: 10,
    name: '50-Page Ledger Stress Test',
    shortName: '50p Stress',
    tag: '50+ Pages · Sub-50ms',
    description: '2,150-row multi-region global ledger benchmarking repeating <thead> & @page counters live in WebAssembly.',
    pageSize: 'A4',
    landscape: false,
    get html() {
      if (!this._cached) this._cached = generateStress50Html(2150, '50+ PAGE');
      return this._cached;
    },
  },
  {
    id: 'stress100',
    index: 11,
    name: '100-Page Extreme Stress Test',
    shortName: '100p Stress',
    tag: '100+ Pages · 4,300 Rows',
    description: '4,300-row extreme multi-page ledger generating 100+ deterministic PDF pages live in the browser with 0 imports.',
    pageSize: 'A4',
    landscape: false,
    get html() {
      if (!this._cached) this._cached = generateStress50Html(4300, '100+ PAGE');
      return this._cached;
    },
  },
  {
    id: 'rtl-arabic',
    index: 12,
    name: 'Arabic & Persian RTL Invoice',
    shortName: 'فاتورة RTL',
    tag: 'AR/FA · BiDi · Harakat',
    description: 'Full dir="rtl" Arabic & Persian commercial e-invoice with harakat, Lam-Alef ligatures, mixed LTR SKUs/IBAN, Arabic-Indic digits & ZATCA QR.',
    pageSize: 'A4',
    landscape: false,
    html: PRESET_RTL_ARABIC_HTML,
  },
  {
    id: 'world-scripts',
    index: 13,
    name: 'Global World Scripts (14 Alphabets)',
    shortName: 'World Scripts',
    tag: '14 Scripts · CJK · RTL',
    description: 'Typography conformance specimen covering 14 writing systems: Arabic, Persian, Hebrew, Turkish, Vietnamese, Greek, Cyrillic, Georgian, Armenian, Japanese, Chinese, Korean, Hindi & Thai.',
    pageSize: 'A4',
    landscape: false,
    html: PRESET_WORLD_SCRIPTS_HTML,
  },
  {
    id: 'gcpm',
    index: 14,
    name: 'CSS GCPM Level 3 Publishing Specimen',
    shortName: 'CSS GCPM 3',
    tag: 'Footnotes · TOC · Running',
    description: 'Complete W3C CSS GCPM Level 3 publishing showcase: footnotes (@footnote, ::footnote-call/marker, inline/compact & per-page reset), running elements (element()), string-set/bookmark content(before|after|first-letter), auto TOC (target-counter/text + LTR & RTL leader()), CSS bookmarks (levels 1..7, open/closed) & @page :nth(An+B of group).',
    pageSize: 'A4',
    landscape: false,
    html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>CSS GCPM Level 3 — Publishing Specimen</title>
  <meta name="author" content="bloodpdf Publishing Engine" />
  <style>
    @page {
      size: A4;
      margin: 22mm 18mm 22mm 18mm;
      @top-center {
        content: element(doc-header);
        vertical-align: bottom;
        padding-bottom: 4pt;
      }
      @bottom-left {
        content: string(section-title, last);
        font-family: "IBM Plex Sans", sans-serif;
        font-size: 7.5pt;
        color: #64748b;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "IBM Plex Mono", monospace;
        font-size: 7.5pt;
        color: #475569;
      }
      @footnote {
        border-top: 0.75pt solid #94a3b8;
        padding-top: 5pt;
        margin-top: 10pt;
      }
    }

    @page :first {
      @top-center { content: none; }
      @bottom-left { content: "W3C CSS GCPM Level 3 · Zero-Flag Opt-In"; }
    }

    @page :nth(2) {
      @top-right {
        content: "@page :nth(2)";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7pt;
        color: #c8102e;
        vertical-align: bottom;
        padding-bottom: 5pt;
      }
    }

    @page :nth(2n+1) {
      @bottom-center {
        content: "odd · :nth(2n+1)";
        font-family: "IBM Plex Mono", monospace;
        font-size: 6.8pt;
        color: #94a3b8;
      }
    }

    @page :first {
      @bottom-center { content: none; }
    }

    @page dense-notes {
      counter-reset: footnote;
      @footnote {
        border-top: 0.75pt solid #c8102e;
        background-color: #fff8f8;
        padding: 6pt 8pt;
        margin-top: 10pt;
      }
    }

    @page :nth(1 of dense-notes) {
      @top-right {
        content: ":nth(1 of dense-notes)";
        font-family: "IBM Plex Mono", monospace;
        font-size: 7pt;
        color: #0369a1;
        vertical-align: bottom;
        padding-bottom: 5pt;
      }
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans", sans-serif;
      font-size: 9.5pt;
      line-height: 1.55;
      color: #0f172a;
      counter-reset: chapter;
    }

    /* Running HTML header pulled into @page @top-center via content: element(doc-header) */
    .running-header {
      position: running(doc-header);
      font-size: 8pt;
      color: #334155;
      border-bottom: 0.5pt solid #cbd5e1;
      padding-bottom: 3pt;
    }
    .running-badge {
      display: inline-block;
      background: #c8102e;
      color: #ffffff;
      font-family: "IBM Plex Mono", monospace;
      font-size: 6.5pt;
      font-weight: 700;
      padding: 1pt 4pt;
      border-radius: 2pt;
      margin-right: 5pt;
    }

    /* Cover & Automatic Table of Contents */
    .cover-banner {
      background: #0f172a;
      color: #f8fafc;
      padding: 20pt 22pt;
      border-radius: 6pt;
      border-left: 5pt solid #c8102e;
      margin-bottom: 18pt;
    }
    .cover-kicker {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.5pt;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #fda4af;
      margin: 0 0 6pt 0;
    }
    .cover-title {
      font-size: 20pt;
      line-height: 1.2;
      margin: 0 0 6pt 0;
      color: #ffffff;
      bookmark-level: none;
    }
    .cover-sub {
      margin: 0;
      font-size: 9.5pt;
      color: #cbd5e1;
    }
    .cover-banner code {
      background: rgba(255, 255, 255, 0.14);
      color: #fda4af;
    }

    .toc-card {
      border: 0.75pt solid #e2e8f0;
      border-radius: 6pt;
      padding: 14pt 16pt;
      background: #f8fafc;
      margin-bottom: 14pt;
    }
    .toc-title {
      font-size: 11pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #0f172a;
      margin: 0 0 10pt 0;
      padding-bottom: 5pt;
      border-bottom: 1pt solid #cbd5e1;
      bookmark-level: none;
    }
    .toc-item {
      display: block;
      text-decoration: none;
      color: #0f172a;
      font-size: 9.5pt;
      padding: 3.5pt 0;
    }
    .toc-item::before {
      content: target-counter(attr(href), chapter) ". " target-text(attr(href)) " ";
      font-weight: 600;
    }
    .toc-item::after {
      content: " " leader(dotted) " " target-counter(attr(href), page);
      color: #475569;
    }
    .toc-sub {
      display: block;
      text-decoration: none;
      color: #475569;
      font-size: 8.8pt;
      padding: 2pt 0 2pt 16pt;
    }
    .toc-sub::before {
      content: target-counter(attr(href), chapter) "." target-counter(attr(href), section) " " target-text(attr(href)) " ";
    }
    .toc-sub::after {
      content: " " leader(dotted) " " target-counter(attr(href), page);
      color: #64748b;
    }
    .toc-rtl {
      display: block;
      direction: rtl;
      text-decoration: none;
      color: #0369a1;
      font-size: 8.6pt;
      margin-top: 6pt;
      padding-top: 5pt;
      border-top: 0.5pt dashed #cbd5e1;
    }
    .toc-rtl::before {
      content: "\\200F RTL BiDi Leader · " target-text(attr(href)) " ";
      font-weight: 600;
    }
    .toc-rtl::after {
      content: "\\200F " leader(dotted) " \\200F" target-counter(attr(href), page);
      color: #475569;
    }

    .xref-note {
      font-size: 8.8pt;
      color: #334155;
      background: #fff1f2;
      border-left: 3pt solid #c8102e;
      padding: 8pt 10pt;
      border-radius: 3pt;
    }
    .xref-inline::after {
      content: "“" target-text("#ch3") "” (page " target-counter("#ch3", page, lower-roman) " / p." target-counter("#ch3", page) ")";
      font-weight: 600;
      color: #9f1239;
    }

    /* Chapters, Bookmarks & Running Strings */
    .chapter {
      break-before: page;
      counter-increment: chapter;
      counter-reset: section;
    }
    .chapter-dense {
      page: dense-notes;
      counter-increment: chapter;
      counter-reset: section;
    }
    h2.ch-heading {
      font-size: 14pt;
      color: #0f172a;
      margin: 0 0 10pt 0;
      padding-bottom: 5pt;
      border-bottom: 1.25pt solid #c8102e;
      string-set: section-title content();
      bookmark-level: 1;
      bookmark-label: "Ch. " counter(chapter) ": " content();
      bookmark-state: open;
    }
    h2.ch-heading.closed-bm {
      bookmark-state: closed;
    }
    h2#ch3::before {
      content: "§ ";
      color: #c8102e;
    }
    h2#ch3::after {
      content: " [W3C]";
      font-size: 8.5pt;
      font-weight: 600;
      color: #64748b;
    }
    h2#ch3 {
      string-set: section-title content(before) content(first-letter) " · " content() content(after);
      bookmark-label: content(before) content() content(after);
    }
    h3.sec-heading {
      font-size: 10.5pt;
      color: #1e293b;
      margin: 12pt 0 5pt 0;
      counter-increment: section;
      bookmark-level: 2;
      bookmark-label: attr(data-bm);
    }
    .deep-bm {
      font-size: 8.5pt;
      color: #475569;
      background: #f8fafc;
      border-left: 2.5pt solid #0369a1;
      padding: 6pt 9pt;
      margin-top: 10pt;
      border-radius: 2pt;
      bookmark-level: 7;
      bookmark-label: attr(data-bm);
    }
    p { margin: 0 0 8pt 0; text-align: justify; }

    /* Footnotes */
    .fn {
      float: footnote;
      font-size: 8pt;
      line-height: 1.4;
      color: #334155;
      text-align: left;
    }
    .fn-inline {
      float: footnote;
      footnote-display: inline;
      font-size: 8pt;
      line-height: 1.4;
      color: #334155;
    }
    .fn-compact {
      float: footnote;
      footnote-display: compact;
      font-size: 8pt;
      line-height: 1.4;
      color: #334155;
    }
    ::footnote-call {
      content: counter(footnote);
      font-size: 0.72em;
      font-weight: 700;
      vertical-align: super;
      color: #c8102e;
    }
    ::footnote-marker {
      content: counter(footnote) ". ";
      font-weight: 700;
      color: #0f172a;
    }

    /* Feature Summary Table */
    table.spec-tbl {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.3pt;
      margin-top: 8pt;
    }
    table.spec-tbl th {
      background: #0f172a;
      color: #ffffff;
      text-align: left;
      padding: 5.5pt 7pt;
      font-weight: 600;
    }
    table.spec-tbl td {
      border-bottom: 0.5pt solid #cbd5e1;
      padding: 5pt 7pt;
      vertical-align: top;
    }
    table.spec-tbl tr:nth-child(even) td { background: #f8fafc; }
    code {
      font-family: "IBM Plex Mono", monospace;
      font-size: 7.8pt;
      background: #f1f5f9;
      padding: 0.5pt 3pt;
      border-radius: 2pt;
      color: #be123c;
    }
  </style>
</head>
<body>
  <div class="running-header">
    <span class="running-badge">GCPM 3</span>
    <strong>bloodpdf</strong> — W3C CSS Generated Content for Paged Media Specimen
  </div>

  <!-- PAGE 1: COVER + AUTOMATIC TABLE OF CONTENTS -->
  <div class="cover-banner">
    <p class="cover-kicker">W3C CSS GCPM Level 3 · Zero-Import Wasm · Deterministic PDF 1.7</p>
    <h1 class="cover-title">CSS Paged Media &amp; GCPM Level 3</h1>
    <p class="cover-sub">Footnotes, Running Elements, Automatic Cross-Reference TOC with Leaders, CSS Bookmarks &amp; <code>@page :nth()</code> — all computed natively inside pure Blood.</p>
  </div>

  <div class="toc-card">
    <div class="toc-title">Automatic Table of Contents</div>
    <a class="toc-item" href="#ch1"></a>
    <a class="toc-sub" href="#s1-1"></a>
    <a class="toc-sub" href="#s1-2"></a>
    <a class="toc-item" href="#ch2"></a>
    <a class="toc-sub" href="#s2-1"></a>
    <a class="toc-item" href="#ch3"></a>
    <a class="toc-rtl" dir="rtl" href="#ch3"></a>
  </div>

  <div class="xref-note">
    <strong>Live Cross-Reference:</strong> Jump directly to <span class="xref-inline"></span>, or inspect the W3C specification at
    <a href="https://www.w3.org/TR/css-gcpm-3/" style="color:#c8102e;">w3.org/TR/css-gcpm-3</a>.
    Every page number and dotted leader above is resolved automatically by <code>bloodpdf</code>’s two-pass anchor resolver.
  </div>

  <!-- PAGE 2: FOOTNOTES + RUNNING HEADER + @page :nth(2) -->
  <section class="chapter">
    <h2 id="ch1" class="ch-heading">Footnotes &amp; Dynamic Bottom Areas</h2>
    <p>
      Academic papers, legal briefs, and regulatory filings require true paged-media footnotes that sit at the bottom of the exact page where they are cited<span class="fn">Declared with standard <code>float: footnote</code>; the element is lifted out of the paragraph flow, leaving an inline <code>::footnote-call</code> superscript in place.</span>.
      Unlike fixed footers, the <code>@footnote</code> area shrinks the body height dynamically so main prose never collides with citation text<span class="fn">Styled via <code>@page { @footnote { border-top: 0.75pt solid #94a3b8; padding-top: 5pt; margin-top: 10pt; } }</code>.</span>.
    </p>

    <h3 id="s1-1" class="sec-heading" data-bm="1.1 Call &amp; Marker Pseudo-Elements">Call &amp; Marker Pseudo-Elements</h3>
    <p>
      Both the in-text citation and the bottom-of-page marker are independently styleable using <code>::footnote-call</code> and <code>::footnote-marker</code>, driven by the automatic <code>counter(footnote)</code> counter<span class="fn">PDF/UA-1 tagged renders automatically map every <code>float: footnote</code> element to a semantic <code>/Note</code> structure tag.</span>.
      When a citation near the bottom of a page would push the combined body line and footnote past the page area, <code>bloodpdf</code> advances both together onto the next page.
    </p>

    <h3 id="s1-2" class="sec-heading" data-bm="1.2 Running Headers &amp; Strings">Running Headers &amp; Dynamic Strings</h3>
    <p>
      Look at the top and bottom margins of this page: the rich HTML badge header is pulled from <code>position: running(doc-header)</code> via <code>content: element(doc-header)</code>, the bottom-left chapter title comes from <code>string-set: section-title content()</code>, and the top-right crimson tag is injected solely on page 2 by <code>@page :nth(2)</code>.
    </p>
  </section>

  <!-- PAGE 3: NAMED PAGE PER-PAGE COUNTER RESET + INLINE FOOTNOTES + CLOSED BOOKMARKS -->
  <section class="chapter-dense">
    <h2 id="ch2" class="ch-heading closed-bm">Inline Footnotes, Per-Page Reset &amp; Bookmarks</h2>
    <p>
      This chapter switches to the named page <code>page: dense-notes</code>, which declares <code>@page dense-notes { counter-reset: footnote; }</code>, a tinted <code>@footnote</code> box, and a page-group selector <code>@page :nth(1 of dense-notes)</code> shown in the top-right margin. Notice that footnote numbering restarts cleanly at <strong>1</strong> on this page<span class="fn-inline">First inline note (<code>footnote-display: inline</code>).</span>, while consecutive short notes pack side-by-side<span class="fn-inline">Second inline note.</span> and <code>footnote-display: compact</code> notes automatically share a row when they fit<span class="fn-compact">Compact note A.</span> on one line<span class="fn-compact">Compact note B.</span>.
    </p>

    <h3 id="s2-1" class="sec-heading" data-bm="2.1 Collapsed PDF Outlines">Collapsed PDF Outlines &amp; Custom Labels</h3>
    <p>
      In your PDF viewer’s outline panel, Chapter 1 opens expanded (<code>bookmark-state: open</code>) with formatted labels via <code>bookmark-label: "Ch. " counter(chapter) ": " content()</code>, while Chapter 2 starts collapsed (<code>bookmark-state: closed</code>, emitting a negative <code>/Count</code> in PDF <code>/Outlines</code>) and the cover title is omitted via <code>bookmark-level: none</code>.
    </p>
    <p>
      Notice also the bottom-center margin box on this odd page (page 3): <code>@page :nth(2n+1)</code> automatically targets every odd page after the cover without affecting even pages.
    </p>
    <div class="deep-bm" data-bm="Deep Outline Level 7 (GCPM §6)">
      <strong>Deep Bookmark Level (&gt; 6):</strong> This callout declares <code>bookmark-level: 7</code> (no 6-level HTML heading cap) and is emitted directly into the PDF <code>/Outlines</code> tree.
    </div>
  </section>

  <!-- PAGE 4: FEATURE MATRIX + BACK-REFERENCE -->
  <section class="chapter">
    <h2 id="ch3" class="ch-heading">CSS GCPM Level 3 Reference Matrix</h2>
    <p>
      Every feature demonstrated in this document is 100% opt-in CSS — documents that do not use GCPM rules incur zero overhead and preserve exact Chromium 159 parity<span class="fn">Back-reference check: Chapter 1 begins on page 2, verified by <code>target-counter</code> on page 1.</span>.
    </p>
    <table class="spec-tbl">
      <thead>
        <tr>
          <th style="width: 24%;">Module</th>
          <th style="width: 38%;">CSS Syntax</th>
          <th style="width: 38%;">Behavior in bloodpdf</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Footnotes</strong></td>
          <td><code>float: footnote</code>, <code>@footnote</code>, <code>::footnote-call</code>, <code>::footnote-marker</code>, <code>footnote-display</code>, <code>footnote-policy</code></td>
          <td>Dynamic bottom-area shrinking, overflow convergence, <code>max-height</code> deferral, per-page <code>counter-reset: footnote</code>, PDF/UA-1 <code>/Note</code>.</td>
        </tr>
        <tr>
          <td><strong>Running Elements</strong></td>
          <td><code>position: running(name)</code>, <code>content: element(name, first|start|last|first-except)</code></td>
          <td>Lifts rich HTML/CSS headers &amp; footers out of flow and paints them inside any of the 16 <code>@page</code> margin boxes.</td>
        </tr>
        <tr>
          <td><strong>Cross-References</strong></td>
          <td><code>target-counter()</code>, <code>target-counters()</code>, <code>target-text()</code></td>
          <td>Resolves target section counters, DOM/pseudo text, and 2-pass exact page numbers (decimal, roman, alpha).</td>
        </tr>
        <tr>
          <td><strong>Leaders</strong></td>
          <td><code>leader(dotted | solid | space | "...")</code></td>
          <td>Right-aligned grid tiling so TOC dot leaders line up vertically across every row.</td>
        </tr>
        <tr>
          <td><strong>Bookmarks &amp; :nth()</strong></td>
          <td><code>bookmark-level</code>, <code>bookmark-label</code>, <code>bookmark-state</code>, <code>@page :nth(An+B)</code></td>
          <td>Custom hierarchical PDF <code>/Outlines</code> with negative <code>/Count</code> for closed nodes &amp; An+B page selectors.</td>
        </tr>
      </tbody>
    </table>
  </section>
</body>
</html>`,
  },
];

export function getPresetById(id) {
  return PRESETS.find((p) => p.id === id) || PRESETS[0];
}
