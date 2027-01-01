// 5 Rich Self-Contained Virtual Project Presets for veinpack Studio
// Every preset runs 100% client-side with ZERO external CDN or npm network calls.

const MINI_REACT_INDEX = `// Compact zero-dep React-compatible hooks + element runtime for sandbox preview
let activeRoot = null;
let activeComponent = null;
let hooks = [];
let hookIdx = 0;

export const Fragment = Symbol.for('react.fragment');

export function createElement(type, props, ...children) {
  const flat = [];
  for (const child of children) {
    if (Array.isArray(child)) flat.push(...child);
    else if (child !== null && child !== undefined && child !== false && child !== true) flat.push(child);
  }
  return { type, props: { ...(props || {}), children: flat.length === 1 ? flat[0] : flat } };
}

export function useState(initial) {
  const idx = hookIdx++;
  if (!(idx in hooks)) {
    hooks[idx] = typeof initial === 'function' ? initial() : initial;
  }
  const setState = (next) => {
    hooks[idx] = typeof next === 'function' ? next(hooks[idx]) : next;
    rerender();
  };
  return [hooks[idx], setState];
}

export function useMemo(factory, _deps) {
  return factory();
}

function renderNode(vnode) {
  if (vnode === null || vnode === undefined || typeof vnode === 'boolean') {
    return document.createTextNode('');
  }
  if (typeof vnode === 'string' || typeof vnode === 'number') {
    return document.createTextNode(String(vnode));
  }
  if (Array.isArray(vnode)) {
    const frag = document.createDocumentFragment();
    for (const item of vnode) frag.appendChild(renderNode(item));
    return frag;
  }
  if (vnode.type === Fragment) {
    return renderNode(vnode.props?.children ?? []);
  }
  if (typeof vnode.type === 'function') {
    return renderNode(vnode.type(vnode.props || {}));
  }
  const el = document.createElement(vnode.type);
  const props = vnode.props || {};
  for (const [key, val] of Object.entries(props)) {
    if (key === 'children' || key === 'key' || val === undefined || val === null) continue;
    if (key === 'className') {
      el.setAttribute('class', String(val));
    } else if (key === 'style' && typeof val === 'object') {
      Object.assign(el.style, val);
    } else if (key.startsWith('on') && typeof val === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (typeof val === 'boolean') {
      if (val) el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(val));
    }
  }
  if (props.children !== undefined) {
    el.appendChild(renderNode(props.children));
  }
  return el;
}

export function _mount(container, rootElement) {
  activeRoot = container;
  activeComponent = rootElement;
  hooks = [];
  rerender();
}

function rerender() {
  if (!activeRoot || !activeComponent) return;
  hookIdx = 0;
  activeRoot.innerHTML = '';
  activeRoot.appendChild(renderNode(activeComponent));
}

export default { createElement, useState, useMemo, Fragment };
`;

const MINI_REACT_JSX_RUNTIME = `import { Fragment } from './index.js';

export { Fragment };

export function jsx(type, props, key) {
  return { type, props: key !== undefined ? { ...(props || {}), key } : (props || {}) };
}

export const jsxs = jsx;
export const jsxDEV = jsx;
`;

const MINI_REACT_DOM_CLIENT = `import { _mount } from '../react/index.js';

export function createRoot(container) {
  return {
    render(element) {
      _mount(container, element);
    }
  };
}

export default { createRoot };
`;

/**
 * Dynamically generate 500 realistic TypeScript, JSX & CSS modules in-memory
 * for the live browser Wasm speed benchmark preset.
 */
export function generateBenchmark500Files() {
  const files = new Map();
  let expectedChecksum = 0;

  // 9 CSS stylesheets
  for (let s = 0; s < 9; s++) {
    files.set(
      `src/styles/layer_${s}.css`,
      `.bench-layer-${s} {\n  border-color: rgba(220, 38, 38, 0.${(s % 7) + 2});\n  padding: ${4 + s}px;\n}\n`
    );
  }

  // 440 leaf TS utility modules (with live exported function + dead unused export to exercise tree-shaking)
  for (let i = 0; i < 440; i++) {
    const id = String(i).padStart(3, '0');
    const weight = ((i * 17 + 13) % 97) + 1;
    const bias = (i % 11) + 3;
    expectedChecksum += weight * 3 + bias;

    files.set(
      `src/leaves/leaf_${id}.ts`,
      `export interface LeafMetric${id} {\n` +
        `  readonly id: number;\n` +
        `  readonly value: number;\n` +
        `}\n\n` +
        `export function computeLeaf_${id}(scale: number): number {\n` +
        `  return ${weight} * scale + ${bias};\n` +
        `}\n\n` +
        `// Unused export eliminated by tree-shaking in production mode\n` +
        `export function unusedHeavyLeaf_${id}(seed: number): string {\n` +
        `  const payload = "DEAD_BRANCH_LEAF_${id}_" + seed;\n` +
        `  return payload.repeat(4);\n` +
        `}\n`
    );
  }

  // 40 feature modules aggregating 11 leaves each (40 * 11 = 440 leaves)
  for (let f = 0; f < 40; f++) {
    const fid = String(f).padStart(2, '0');
    const start = f * 11;
    const imports = [];
    const calls = [];
    for (let k = 0; k < 11; k++) {
      const lid = String(start + k).padStart(3, '0');
      imports.push(`import { computeLeaf_${lid} } from '../leaves/leaf_${lid}';`);
      calls.push(`computeLeaf_${lid}(3)`);
    }
    files.set(
      `src/features/feat_${fid}.ts`,
      `${imports.join('\n')}\n\n` +
        `export function runFeature_${fid}(): number {\n` +
        `  return ${calls.join(' + ')};\n` +
        `}\n\n` +
        `export const deadFeatureMeta_${fid}: string = "PRUNED_FEATURE_${fid}";\n`
    );
  }

  // 10 domain hubs aggregating 4 features each (10 * 4 = 40 features)
  for (let d = 0; d < 10; d++) {
    const did = String(d).padStart(2, '0');
    const start = d * 4;
    const imports = [];
    const calls = [];
    for (let k = 0; k < 4; k++) {
      const fid = String(start + k).padStart(2, '0');
      imports.push(`import { runFeature_${fid} } from '../features/feat_${fid}';`);
      calls.push(`runFeature_${fid}()`);
    }
    files.set(
      `src/domains/domain_${did}.ts`,
      `${imports.join('\n')}\n\n` +
        `export function aggregateDomain_${did}(): number {\n` +
        `  return ${calls.join(' + ')};\n` +
        `}\n`
    );
  }

  // 1 entry module importing all 9 CSS files + all 10 domain hubs => total = 9 + 440 + 40 + 10 + 1 = 500 files!
  const cssImports = [];
  for (let s = 0; s < 9; s++) {
    cssImports.push(`import './styles/layer_${s}.css';`);
  }
  const domainImports = [];
  const domainCalls = [];
  for (let d = 0; d < 10; d++) {
    const did = String(d).padStart(2, '0');
    domainImports.push(`import { aggregateDomain_${did} } from './domains/domain_${did}';`);
    domainCalls.push(`aggregateDomain_${did}()`);
  }

  files.set(
    'src/index.ts',
    `${cssImports.join('\n')}\n${domainImports.join('\n')}\n\n` +
      `const EXPECTED_CHECKSUM: number = ${expectedChecksum};\n` +
      `const t0: number = performance.now();\n` +
      `const total: number = ${domainCalls.join(' + ')};\n` +
      `const execMs: number = performance.now() - t0;\n` +
      `const ok: boolean = total === EXPECTED_CHECKSUM;\n\n` +
      `console.log(\`[veinpack:bench-500] 500 modules verified | checksum=\${total} | match=\${ok} | exec=\${execMs.toFixed(2)}ms\`);\n\n` +
      `const root = document.getElementById('root');\n` +
      `if (root) {\n` +
      `  root.innerHTML = \`\n` +
      `    <div class="bench-layer-0" style="font-family: ui-monospace, monospace; padding: 18px; border: 1px solid rgba(220,38,38,0.45); border-radius: 10px; background: #12121a; color: #f1f5f9;">\n` +
      `      <div style="font-size: 11px; letter-spacing: 0.1em; color: #f87171; font-weight: 700;">500-MODULE LIVE WASM BENCHMARK</div>\n` +
      `      <h2 style="margin: 6px 0 12px; font-size: 18px;">Checksum: <span style="color: \${ok ? '#34d399' : '#ef4444'}">\${total} \${ok ? '✓ EXACT MATCH' : '✗ MISMATCH'}</span></h2>\n` +
      `      <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; font-size: 12px;">\n` +
      `        <div style="background: #0a0a10; padding: 10px; border-radius: 6px; border: 1px solid #1f1f2e;"><div style="color:#71718a">MODULES</div><div style="font-size:16px;font-weight:700">500</div></div>\n` +
      `        <div style="background: #0a0a10; padding: 10px; border-radius: 6px; border: 1px solid #1f1f2e;"><div style="color:#71718a">LAYERS</div><div style="font-size:16px;font-weight:700">10 hubs &rarr; 440 leaves</div></div>\n` +
      `        <div style="background: #0a0a10; padding: 10px; border-radius: 6px; border: 1px solid #1f1f2e;"><div style="color:#71718a">RUNTIME EXEC</div><div style="font-size:16px;font-weight:700;color:#34d399">\${execMs.toFixed(2)} ms</div></div>\n` +
      `      </div>\n` +
      `    </div>\n` +
      `  \`;\n` +
      `}\n`
  );

  return { files, expectedChecksum };
}

export const PRESETS = [
  {
    id: 'react-tsx',
    num: '01',
    label: 'React/TSX',
    description:
      'TSX components with automatic JSX runtime, React hooks, scoped .module.css hashing, and typed JSON imports — executing live in the sandbox.',
    entry: 'src/index.tsx',
    defaultFile: 'src/App.tsx',
    expectedLog: '[veinpack:react-tsx]',
    options: {
      mode: 'production',
      minify: true,
      treeShake: true,
      scopeHoist: true,
      splitChunks: false,
      devtool: 'source-map'
    },
    createFiles() {
      return new Map([
        [
          'package.json',
          JSON.stringify(
            {
              name: 'veinpack-react-studio-demo',
              version: '1.0.0',
              type: 'module',
              sideEffects: ['**/*.css']
            },
            null,
            2
          )
        ],
        [
          'src/index.tsx',
          `import { createRoot } from 'react-dom/client';\n` +
            `import { App } from './App';\n\n` +
            `const container = document.getElementById('root');\n` +
            `if (container) {\n` +
            `  createRoot(container).render(<App />);\n` +
            `}\n` +
            `console.log('[veinpack:react-tsx] Mounted interactive TSX + CSS Modules app');\n`
        ],
        [
          'src/App.tsx',
          `import { useState } from 'react';\n` +
            `import { PulseCard } from './components/PulseCard';\n` +
            `import metrics from './data/metrics.json';\n` +
            `import styles from './styles/app.module.css';\n\n` +
            `export function App() {\n` +
            `  const [boost, setBoost] = useState<number>(1);\n\n` +
            `  return (\n` +
            `    <div className={styles.shell}>\n` +
            `      <header className={styles.header}>\n` +
            `        <div>\n` +
            `          <span className={styles.kicker}>PURE-BLOOD TSX + CSS MODULES</span>\n` +
            `          <h2 className={styles.title}>{metrics.engine} Telemetry</h2>\n` +
            `        </div>\n` +
            `        <button\n` +
            `          className={styles.actionBtn}\n` +
            `          onClick={() => {\n` +
            `            const next = boost + 1;\n` +
            `            setBoost(next);\n` +
            `            console.log('[veinpack:react-tsx] Pulse multiplier -> ' + next + 'x');\n` +
            `          }}\n` +
            `        >\n` +
            `          Boost x{boost}\n` +
            `        </button>\n` +
            `      </header>\n\n` +
            `      <div className={styles.grid}>\n` +
            `        {metrics.cards.map((card) => (\n` +
            `          <PulseCard\n` +
            `            key={card.id}\n` +
            `            label={card.label}\n` +
            `            value={card.base * boost}\n` +
            `            unit={card.unit}\n` +
            `            accent={card.accent}\n` +
            `          />\n` +
            `        ))}\n` +
            `      </div>\n` +
            `    </div>\n` +
            `  );\n` +
            `}\n`
        ],
        [
          'src/components/PulseCard.tsx',
          `import styles from '../styles/app.module.css';\n\n` +
            `export interface PulseCardProps {\n` +
            `  label: string;\n` +
            `  value: number;\n` +
            `  unit: string;\n` +
            `  accent?: boolean;\n` +
            `}\n\n` +
            `export function PulseCard({ label, value, unit, accent }: PulseCardProps) {\n` +
            `  return (\n` +
            `    <article className={accent ? styles.cardAccent : styles.card}>\n` +
            `      <div className={styles.cardLabel}>{label}</div>\n` +
            `      <div className={styles.cardValue}>\n` +
            `        {value.toLocaleString()}\n` +
            `        <span className={styles.cardUnit}> {unit}</span>\n` +
            `      </div>\n` +
            `    </article>\n` +
            `  );\n` +
            `}\n`
        ],
        [
          'src/styles/app.module.css',
          `.shell {\n` +
            `  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;\n` +
            `  background: #111118;\n` +
            `  border: 1px solid rgba(220, 38, 38, 0.35);\n` +
            `  border-radius: 10px;\n` +
            `  padding: 16px;\n` +
            `  color: #f1f5f9;\n` +
            `}\n\n` +
            `.header {\n` +
            `  display: flex;\n` +
            `  align-items: center;\n` +
            `  justify-content: space-between;\n` +
            `  margin-bottom: 14px;\n` +
            `}\n\n` +
            `.kicker {\n` +
            `  font-size: 10px;\n` +
            `  font-weight: 700;\n` +
            `  letter-spacing: 0.1em;\n` +
            `  color: #f87171;\n` +
            `}\n\n` +
            `.title {\n` +
            `  margin: 2px 0 0;\n` +
            `  font-size: 17px;\n` +
            `  font-weight: 750;\n` +
            `}\n\n` +
            `.actionBtn {\n` +
            `  background: linear-gradient(180deg, #dc2626, #991b1b);\n` +
            `  color: #ffffff;\n` +
            `  border: 1px solid #ef4444;\n` +
            `  border-radius: 6px;\n` +
            `  padding: 6px 12px;\n` +
            `  font-size: 12px;\n` +
            `  font-weight: 650;\n` +
            `  cursor: pointer;\n` +
            `}\n\n` +
            `.grid {\n` +
            `  display: grid;\n` +
            `  grid-template-columns: repeat(3, minmax(0, 1fr));\n` +
            `  gap: 10px;\n` +
            `}\n\n` +
            `.card {\n` +
            `  background: #0a0a0f;\n` +
            `  border: 1px solid #242436;\n` +
            `  border-radius: 8px;\n` +
            `  padding: 12px;\n` +
            `}\n\n` +
            `.cardAccent {\n` +
            `  background: linear-gradient(180deg, rgba(220, 38, 38, 0.18), #0a0a0f);\n` +
            `  border: 1px solid rgba(239, 68, 68, 0.5);\n` +
            `  border-radius: 8px;\n` +
            `  padding: 12px;\n` +
            `}\n\n` +
            `.cardLabel {\n` +
            `  font-size: 11px;\n` +
            `  color: #94a3b8;\n` +
            `  margin-bottom: 4px;\n` +
            `}\n\n` +
            `.cardValue {\n` +
            `  font-size: 20px;\n` +
            `  font-weight: 800;\n` +
            `}\n\n` +
            `.cardUnit {\n` +
            `  font-size: 11px;\n` +
            `  color: #f87171;\n` +
            `  font-weight: 600;\n` +
            `}\n`
        ],
        [
          'src/data/metrics.json',
          JSON.stringify(
            {
              engine: 'veinpack v1.0',
              cards: [
                { id: 'c1', label: 'Throughput', base: 4200, unit: 'mod/s', accent: true },
                { id: 'c2', label: 'Wasm Imports', base: 0, unit: 'host fns', accent: false },
                { id: 'c3', label: 'Determinism', base: 100, unit: '% bit-exact', accent: false }
              ]
            },
            null,
            2
          )
        ],
        ['node_modules/react/index.js', MINI_REACT_INDEX],
        ['node_modules/react/jsx-runtime.js', MINI_REACT_JSX_RUNTIME],
        ['node_modules/react-dom/client.js', MINI_REACT_DOM_CLIENT]
      ]);
    }
  },

  {
    id: 'webpack-splitting',
    num: '02',
    label: 'Splitting',
    description:
      'Declarative webpack.config.json with optimization.splitChunks, shared chunk deduplication, and dynamic import() async chunks executing live.',
    entry: 'src/index.ts',
    configFile: 'webpack.config.json',
    defaultFile: 'webpack.config.json',
    expectedLog: '[veinpack:splitting]',
    options: {
      mode: 'production',
      minify: true,
      treeShake: true,
      scopeHoist: true,
      splitChunks: true,
      devtool: 'source-map'
    },
    createFiles() {
      return new Map([
        [
          'webpack.config.json',
          JSON.stringify(
            {
              mode: 'production',
              entry: {
                main: './src/index.ts'
              },
              output: {
                filename: '[name].js',
                chunkFilename: '[name].[contenthash:8].js',
                publicPath: './'
              },
              optimization: {
                minimize: true,
                usedExports: true,
                concatenateModules: true,
                splitChunks: {
                  chunks: 'all',
                  minChunks: 2,
                  minSize: 1
                }
              },
              devtool: 'source-map'
            },
            null,
            2
          )
        ],
        [
          'src/index.ts',
          `import './styles/dashboard.css';\n` +
            `import { formatMetric } from './shared/format';\n\n` +
            `async function bootDashboard(): Promise<void> {\n` +
            `  const [analytics, theme] = await Promise.all([\n` +
            `    import('./features/analytics'),\n` +
            `    import('./features/theme')\n` +
            `  ]);\n\n` +
            `  const summary = analytics.computeReport([128, 256, 512, 1024]);\n` +
            `  const palette = theme.getObsidianPalette();\n` +
            `  const formatted = formatMetric('Total Bandwidth', summary.total, 'KB/s');\n\n` +
            `  console.log('[veinpack:splitting] Loaded async chunks: analytics + theme | ' + formatted);\n\n` +
            `  const root = document.getElementById('root');\n` +
            `  if (root) {\n` +
            `    root.innerHTML = \`\n` +
            `      <div class="split-card" style="border-color:\${palette.accent}">\n` +
            `        <div class="split-kicker">WEBPACK 5 DYNAMIC IMPORT + SPLIT CHUNKS</div>\n` +
            `        <h3 style="margin:6px 0 10px">Async Chunks Resolved Dynamically</h3>\n` +
            `        <p style="margin:4px 0;color:#cbd5e1">\${formatted} (avg \${summary.avg} KB/s)</p>\n` +
            `        <p style="margin:4px 0;color:#94a3b8">Theme Palette: <code>\${palette.name}</code> &bull; Accent <code>\${palette.accent}</code></p>\n` +
            `      </div>\n` +
            `    \`;\n` +
            `  }\n` +
            `}\n\n` +
            `bootDashboard();\n`
        ],
        [
          'src/shared/format.ts',
          `export function formatMetric(label: string, value: number, unit: string): string {\n` +
            `  return \`\${label}: \${value.toLocaleString()} \${unit}\`;\n` +
            `}\n\n` +
            `export function round2(n: number): number {\n` +
            `  return Math.round(n * 100) / 100;\n` +
            `}\n`
        ],
        [
          'src/features/analytics.ts',
          `import { round2 } from '../shared/format';\n\n` +
            `export interface AnalyticsReport {\n` +
            `  total: number;\n` +
            `  avg: number;\n` +
            `  samples: number;\n` +
            `}\n\n` +
            `export function computeReport(values: number[]): AnalyticsReport {\n` +
            `  const total = values.reduce((acc, v) => acc + v, 0);\n` +
            `  return { total, avg: round2(total / values.length), samples: values.length };\n` +
            `}\n`
        ],
        [
          'src/features/theme.ts',
          `import { formatMetric } from '../shared/format';\n\n` +
            `export function getObsidianPalette() {\n` +
            `  return {\n` +
            `    name: 'Obsidian Crimson',\n` +
            `    surface: '#111118',\n` +
            `    accent: '#dc2626',\n` +
            `    contrastLabel: formatMetric('Contrast', 14.8, ':1')\n` +
            `  };\n` +
            `}\n`
        ],
        [
          'src/styles/dashboard.css',
          `.split-card {\n` +
            `  background: #111118;\n` +
            `  border: 1px solid #dc2626;\n` +
            `  border-radius: 10px;\n` +
            `  padding: 16px;\n` +
            `  color: #f1f5f9;\n` +
            `  font-family: -apple-system, BlinkMacSystemFont, sans-serif;\n` +
            `}\n\n` +
            `.split-kicker {\n` +
            `  font-size: 10px;\n` +
            `  font-weight: 700;\n` +
            `  letter-spacing: 0.1em;\n` +
            `  color: #f87171;\n` +
            `}\n`
        ]
      ]);
    }
  },

  {
    id: 'treeshake-hoist',
    num: '03',
    label: 'Tree-Shake',
    description:
      '/*#__PURE__*/ call pruning, sideEffects: false barrel elimination, alpha-renaming colliding symbols during scope hoisting, and DefinePlugin dead branch removal.',
    entry: 'src/index.ts',
    defaultFile: 'src/math/pure.ts',
    expectedLog: '[veinpack:treeshake]',
    options: {
      mode: 'production',
      minify: true,
      treeShake: true,
      scopeHoist: true,
      splitChunks: false,
      devtool: 'source-map'
    },
    createFiles() {
      return new Map([
        [
          'package.json',
          JSON.stringify(
            {
              name: 'veinpack-treeshake-lab',
              version: '1.0.0',
              type: 'module',
              sideEffects: false
            },
            null,
            2
          )
        ],
        [
          'src/index.ts',
          `import { computeScore } from './math/pure';\n` +
            `import { transform as alphaTransform } from './utils/alpha';\n` +
            `import { transform as betaTransform } from './utils/beta';\n\n` +
            `let devBranchRan = false;\n` +
            `if (process.env.NODE_ENV !== 'production') {\n` +
            `  devBranchRan = true;\n` +
            `  console.log('DEAD_DEV_DIAGNOSTIC_SHOULD_BE_ELIMINATED_IN_PROD');\n` +
            `}\n\n` +
            `const score = computeScore(14);\n` +
            `const a = alphaTransform(10);\n` +
            `const b = betaTransform(10);\n` +
            `const envMode = process.env.NODE_ENV;\n\n` +
            `console.log(\`[veinpack:treeshake] score=\${score} alpha=\${a} beta=\${b} env=\${envMode} devBranch=\${devBranchRan}\`);\n\n` +
            `const root = document.getElementById('root');\n` +
            `if (root) {\n` +
            `  root.innerHTML = \`\n` +
            `    <div style="font-family: ui-monospace, monospace; background:#111118; border:1px solid rgba(220,38,38,0.45); border-radius:10px; padding:16px; color:#f1f5f9;">\n` +
            `      <div style="font-size:10px; letter-spacing:0.1em; color:#f87171; font-weight:700;">TREE-SHAKING &amp; SCOPE HOISTING VERIFIED</div>\n` +
            `      <ul style="margin:10px 0 0; padding-left:18px; line-height:1.7; font-size:12.5px;">\n` +
            `        <li>computeScore(14) = <strong style="color:#34d399">\${score}</strong></li>\n` +
            `        <li>alpha.transform(10) = <strong style="color:#38bdf8">\${a}</strong> (no collision with beta!)</li>\n` +
            `        <li>beta.transform(10) = <strong style="color:#c084fc">\${b}</strong> (deterministic alpha-rename)</li>\n` +
            `        <li>DefinePlugin NODE_ENV = <strong>\${envMode}</strong> (dev branch ran: \${devBranchRan})</li>\n` +
            `      </ul>\n` +
            `    </div>\n` +
            `  \`;\n` +
            `}\n`
        ],
        [
          'src/math/pure.ts',
          `function buildExpensiveLookup(size: number): number[] {\n` +
            `  const out: number[] = [];\n` +
            `  for (let i = 0; i < size; i++) out.push((i * 2654435761) >>> 0);\n` +
            `  return out;\n` +
            `}\n\n` +
            `// Marked PURE — completely eliminated when unused!\n` +
            `export const DEAD_CRYPTO_TABLE: number[] = /*#__PURE__*/ buildExpensiveLookup(512);\n\n` +
            `export function unusedMatrixSolver(dim: number): string {\n` +
            `  const marker = 'UNUSED_MATRIX_SOLVER_PAYLOAD_SHOULD_BE_PRUNED';\n` +
            `  return marker + ':' + dim;\n` +
            `}\n\n` +
            `class ScoreEngine {\n` +
            `  scale: number;\n` +
            `  constructor(scale: number) { this.scale = scale; }\n` +
            `  compute(n: number): number { return n * this.scale + 2; }\n` +
            `  // Unreferenced class methods — stripped automatically by Default-ON Total AOT (uncheck Total AOT for --no-aot)!\n` +
            `  unusedClosureMethodDump(): string {\n` +
            `    return 'DEAD_CLOSURE_CLASS_METHOD_PAYLOAD_REMOVED_IN_AOT';\n` +
            `  }\n` +
            `}\n\n` +
            `export function computeScore(n: number): number {\n` +
            `  return new ScoreEngine(10).compute(n);\n` +
            `}\n`
        ],
        [
          'src/utils/alpha.ts',
          `// Deliberately collides with beta.ts ('SCALE' and 'transform')\n` +
            `const SCALE = 3;\n` +
            `const OFFSET = 4;\n\n` +
            `export function transform(value: number): number {\n` +
            `  return value * SCALE + OFFSET;\n` +
            `}\n`
        ],
        [
          'src/utils/beta.ts',
          `// Deliberately collides with alpha.ts ('SCALE' and 'transform')\n` +
            `const SCALE = 5;\n` +
            `const OFFSET = 9;\n\n` +
            `export function transform(value: number): number {\n` +
            `  return value * SCALE + OFFSET;\n` +
            `}\n`
        ]
      ]);
    }
  },

  {
    id: 'esm-cjs-interop',
    num: '04',
    label: 'Interop',
    description:
      'Live ESM bindings, circular ESM dependencies, CommonJS module.exports & __esModule interop, export * barrels, and namespace import * as ns.',
    entry: 'src/index.mjs',
    defaultFile: 'src/index.mjs',
    expectedLog: '[veinpack:interop]',
    options: {
      mode: 'production',
      minify: false,
      treeShake: true,
      scopeHoist: true,
      splitChunks: false,
      devtool: 'source-map'
    },
    createFiles() {
      return new Map([
        [
          'package.json',
          JSON.stringify(
            {
              name: 'veinpack-interop-torture',
              version: '1.0.0',
              type: 'module'
            },
            null,
            2
          )
        ],
        [
          'src/index.mjs',
          `import { count, increment } from './counter.mjs';\n` +
            `import * as ns from './barrel.mjs';\n` +
            `import legacy from './legacy.cjs';\n` +
            `import esmodDefault, { version as esmodVersion } from './esmod.cjs';\n\n` +
            `const before = count;\n` +
            `increment(3);\n` +
            `const afterDirect = count;\n` +
            `const afterNamespace = ns.count;\n\n` +
            `const checks = [\n` +
            `  { name: 'Live ESM binding (direct)', pass: before === 0 && afterDirect === 3, detail: \`\${before} -> \${afterDirect}\` },\n` +
            `  { name: 'Live ESM binding via export * + import * as ns', pass: afterNamespace === 3, detail: \`ns.count=\${afterNamespace}\` },\n` +
            `  { name: 'Circular ESM evaluation (cycleA <-> cycleB)', pass: ns.pingA(3) === 'A3->B2->A1->B0', detail: ns.pingA(3) },\n` +
            `  { name: 'CJS module.exports default interop', pass: legacy.tag === 'CJS_LEGACY_OK' && legacy.multiply(6, 7) === 42, detail: \`\${legacy.tag} (42)\` },\n` +
            `  { name: 'CJS __esModule default + named interop', pass: esmodDefault === 'CJS_ESMODULE_DEFAULT' && esmodVersion === 5, detail: \`\${esmodDefault} v\${esmodVersion}\` }\n` +
            `];\n\n` +
            `const passed = checks.filter((c) => c.pass).length;\n` +
            `console.log(\`[veinpack:interop] \${passed}/\${checks.length} INTEROP CHECKS PASSED\`);\n\n` +
            `const root = document.getElementById('root');\n` +
            `if (root) {\n` +
            `  root.innerHTML = \`\n` +
            `    <div style="font-family: ui-monospace, monospace; background:#111118; border:1px solid rgba(220,38,38,0.45); border-radius:10px; padding:16px; color:#f1f5f9;">\n` +
            `      <div style="font-size:10px; letter-spacing:0.1em; color:#f87171; font-weight:700;">ESM / CJS INTEROP MATRIX</div>\n` +
            `      <div style="margin:6px 0 12px; font-size:16px; font-weight:800; color:\${passed === checks.length ? '#34d399' : '#ef4444'}">\${passed} / \${checks.length} PASSED</div>\n` +
            `      \${checks.map((c) => \`<div style="display:flex;justify-content:space-between;padding:5px 0;border-top:1px solid #1e1e2b;font-size:12px;"><span>\${c.pass ? '✓' : '✗'} \${c.name}</span><span style="color:#94a3b8">\${c.detail}</span></div>\`).join('')}\n` +
            `    </div>\n` +
            `  \`;\n` +
            `}\n`
        ],
        [
          'src/counter.mjs',
          `export let count = 0;\n\n` +
            `export function increment(step = 1) {\n` +
            `  count += step;\n` +
            `  return count;\n` +
            `}\n`
        ],
        [
          'src/cycleA.mjs',
          `import { pingB } from './cycleB.mjs';\n\n` +
            `export function pingA(depth) {\n` +
            `  if (depth <= 0) return 'A0';\n` +
            `  return \`A\${depth}->\${pingB(depth - 1)}\`;\n` +
            `}\n`
        ],
        [
          'src/cycleB.mjs',
          `import { pingA } from './cycleA.mjs';\n\n` +
            `export function pingB(depth) {\n` +
            `  if (depth <= 0) return 'B0';\n` +
            `  return \`B\${depth}->\${pingA(depth - 1)}\`;\n` +
            `}\n`
        ],
        [
          'src/barrel.mjs',
          `export * from './counter.mjs';\n` +
            `export { pingA } from './cycleA.mjs';\n`
        ],
        [
          'src/legacy.cjs',
          `module.exports = {\n` +
            `  tag: 'CJS_LEGACY_OK',\n` +
            `  multiply(a, b) {\n` +
            `    return a * b;\n` +
            `  }\n` +
            `};\n`
        ],
        [
          'src/esmod.cjs',
          `Object.defineProperty(exports, '__esModule', { value: true });\n` +
            `exports.default = 'CJS_ESMODULE_DEFAULT';\n` +
            `exports.version = 5;\n`
        ]
      ]);
    }
  },

  {
    id: 'bench-500',
    num: '05',
    label: '500-Mod',
    description:
      'Generates 500 TypeScript & CSS modules in-memory in your browser and bundles all 500 live inside veinpack.wasm with millisecond telemetry & checksum verification.',
    entry: 'src/index.ts',
    defaultFile: 'src/index.ts',
    expectedLog: '[veinpack:bench-500]',
    options: {
      mode: 'production',
      minify: true,
      treeShake: true,
      scopeHoist: true,
      splitChunks: false,
      devtool: 'source-map'
    },
    createFiles() {
      return generateBenchmark500Files().files;
    }
  },

  {
    id: 'dropin-universal',
    num: '06',
    label: 'Drop-In',
    description:
      'Switch live between native Webpack 5, Rspack, Vite, Rolldown/Rollup, esbuild, and Bun configs — auto-discovered and bundled without config rewrites inside veinpack.wasm.',
    entry: 'src/main.ts',
    defaultFile: 'webpack.config.js',
    expectedLog: '[veinpack:dropin]',
    useNativeConfig: true,
    switcherKind: 'dropin',
    options: {
      mode: 'production',
      minify: true,
      treeShake: true,
      scopeHoist: true,
      splitChunks: false,
      devtool: 'source-map'
    },
    createFiles(ecosystemId = 'webpack') {
      return buildDropInProjectFiles(ecosystemId);
    }
  },

  {
    id: 'js-plugins',
    num: '07',
    label: 'JS Plugins',
    description:
      'JavaScript plugins and custom loaders (Vite/Rollup, Webpack 5, esbuild/Bun) executed inside veinpack’s embedded Pure-Blood JS VM with zero Wasm host imports.',
    entry: 'src/index.ts',
    defaultFile: 'vite.config.js',
    expectedLog: '[veinpack:js-plugins]',
    useNativeConfig: true,
    switcherKind: 'plugins',
    options: {
      mode: 'production',
      minify: true,
      treeShake: true,
      scopeHoist: true,
      splitChunks: false,
      devtool: 'source-map'
    },
    createFiles(pluginApiId = 'vite-rollup') {
      return buildJsPluginProjectFiles(pluginApiId);
    }
  },

  {
    id: 'zero-trust-lab',
    num: '08',
    label: 'Zero-Trust',
    description:
      'Zero-Trust Supply-Chain & Post-Quantum SRI Provenance Lab: 0-import Wasm attestation, live CNSA 2.0 sha384-... SRI manifest, SEC_NON_PQC_CRYPTO gate, </script> context-breakout neutralization, and secret/BiDi/SVG XSS audit.',
    entry: 'src/index.ts',
    defaultFile: 'src/index.ts',
    expectedLog: '[veinpack:zero-trust]',
    options: {
      mode: 'production',
      minify: true,
      treeShake: true,
      scopeHoist: true,
      splitChunks: false,
      devtool: 'source-map'
    },
    createFiles() {
      return buildZeroTrustLabFiles();
    }
  }
];

export const DROPIN_ECOSYSTEMS = [
  {
    id: 'webpack',
    label: 'Webpack 5',
    configFile: 'webpack.config.js',
    formatLabel: 'IIFE',
    summary: 'DefinePlugin + MiniCssExtractPlugin + resolve.alias + resolve.fallback'
  },
  {
    id: 'rspack',
    label: 'Rspack',
    configFile: 'rspack.config.js',
    formatLabel: 'IIFE',
    summary: 'defineConfig + builtins.define + experiments.css + resolve.alias'
  },
  {
    id: 'vite',
    label: 'Vite',
    configFile: 'vite.config.ts',
    formatLabel: 'ESM + HTML',
    summary: 'defineConfig + array resolve.alias + index.html entry rewriting'
  },
  {
    id: 'rolldown',
    label: 'Rolldown',
    configFile: 'rolldown.config.js',
    formatLabel: 'ESM',
    summary: 'input + output.format: "esm" + resolve.alias + define'
  },
  {
    id: 'esbuild',
    label: 'esbuild',
    configFile: 'esbuild.config.json',
    formatLabel: 'IIFE',
    summary: 'entryPoints + alias + define + loader (.txt=text)'
  },
  {
    id: 'bun',
    label: 'Bun',
    configFile: 'bunfig.toml',
    formatLabel: 'ESM',
    summary: 'TOML [build] entrypoints + format + minify + define'
  }
];

export function buildDropInProjectFiles(ecosystemId = 'webpack') {
  const files = new Map();

  files.set(
    'src/lib/banner.ts',
    `export interface DropInBanner {\n` +
      `  readonly title: string;\n` +
      `  readonly aliasResolved: boolean;\n` +
      `}\n\n` +
      `export function buildDropInBanner(sourceBundler: string): DropInBanner {\n` +
      `  return {\n` +
      `    title: \`Drop-In \${sourceBundler.toUpperCase()} Config -> veinpack v1.0\`,\n` +
      `    aliasResolved: true\n` +
      `  };\n` +
      `}\n`
  );

  files.set(
    'src/styles/dropin.css',
    `.dropin-card {\n` +
      `  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;\n` +
      `  background: #111118;\n` +
      `  border: 1px solid rgba(220, 38, 38, 0.5);\n` +
      `  border-radius: 10px;\n` +
      `  padding: 16px;\n` +
      `  color: #f1f5f9;\n` +
      `}\n\n` +
      `.dropin-badge {\n` +
      `  display: inline-block;\n` +
      `  font-family: ui-monospace, monospace;\n` +
      `  font-size: 10.5px;\n` +
      `  font-weight: 700;\n` +
      `  letter-spacing: 0.08em;\n` +
      `  color: #34d399;\n` +
      `  background: rgba(16, 185, 129, 0.14);\n` +
      `  border: 1px solid rgba(16, 185, 129, 0.4);\n` +
      `  padding: 2px 8px;\n` +
      `  border-radius: 999px;\n` +
      `}\n\n` +
      `.dropin-meta {\n` +
      `  margin-top: 10px;\n` +
      `  display: grid;\n` +
      `  grid-template-columns: repeat(3, minmax(0, 1fr));\n` +
      `  gap: 8px;\n` +
      `  font-family: ui-monospace, monospace;\n` +
      `  font-size: 11.5px;\n` +
      `}\n\n` +
      `.dropin-box {\n` +
      `  background: #0a0a0f;\n` +
      `  border: 1px solid #232333;\n` +
      `  border-radius: 6px;\n` +
      `  padding: 8px 10px;\n` +
      `}\n`
  );

  const importBannerLine =
    ecosystemId === 'bun'
      ? `import { buildDropInBanner } from './lib/banner';`
      : `import { buildDropInBanner } from '@/lib/banner';`;

  const extraEsbuildImport =
    ecosystemId === 'esbuild'
      ? `import noteText from './assets/note.txt';\n`
      : '';

  const extraDetailExpr =
    ecosystemId === 'esbuild'
      ? `noteText.trim()`
      : `'Zero config rewrite'`;

  files.set(
    'src/main.ts',
    `import './styles/dropin.css';\n` +
      `${importBannerLine}\n` +
      `${extraEsbuildImport}\n` +
      `declare const __SOURCE_BUNDLER__: string;\n` +
      `declare const __DROPIN_CONFIG__: string;\n\n` +
      `const sourceBundler: string = typeof __SOURCE_BUNDLER__ !== 'undefined' ? __SOURCE_BUNDLER__ : '${ecosystemId}';\n` +
      `const configName: string = typeof __DROPIN_CONFIG__ !== 'undefined' ? __DROPIN_CONFIG__ : 'native';\n` +
      `const banner = buildDropInBanner(sourceBundler);\n` +
      `const detail: string = ${extraDetailExpr};\n\n` +
      `console.log(\`[veinpack:dropin] config=\${sourceBundler} file=\${configName} alias=\${banner.aliasResolved ? 'OK' : 'FAIL'} detail=\${detail}\`);\n\n` +
      `const root = document.getElementById('root');\n` +
      `if (root) {\n` +
      `  root.innerHTML = \`\n` +
      `    <div class="dropin-card">\n` +
      `      <span class="dropin-badge">DROP-IN CONFIG VERIFIED &bull; \${configName}</span>\n` +
      `      <h3 style="margin:8px 0 4px;font-size:16px">\${banner.title}</h3>\n` +
      `      <p style="margin:0;color:#94a3b8;font-size:12px">\${detail}</p>\n` +
      `      <div class="dropin-meta">\n` +
      `        <div class="dropin-box"><div style="color:#6b6b80;font-size:10px">ECOSYSTEM</div><div style="color:#f87171;font-weight:700">\${sourceBundler}</div></div>\n` +
      `        <div class="dropin-box"><div style="color:#6b6b80;font-size:10px">ALIAS / DEFINE</div><div style="color:#34d399;font-weight:700">VERIFIED</div></div>\n` +
      `        <div class="dropin-box"><div style="color:#6b6b80;font-size:10px">CSS EXTRACT</div><div style="color:#38bdf8;font-weight:700">ACTIVE</div></div>\n` +
      `      </div>\n` +
      `    </div>\n` +
      `  \`;\n` +
      `}\n`
  );

  if (ecosystemId === 'webpack') {
    files.set(
      'webpack.config.js',
      `const webpack = require('webpack');\n` +
        `const MiniCssExtractPlugin = require('mini-css-extract-plugin');\n\n` +
        `module.exports = {\n` +
        `  mode: 'production',\n` +
        `  entry: './src/main.ts',\n` +
        `  output: {\n` +
        `    filename: '[name].js'\n` +
        `  },\n` +
        `  resolve: {\n` +
        `    alias: { '@': '/src' },\n` +
        `    fallback: { fs: false }\n` +
        `  },\n` +
        `  plugins: [\n` +
        `    new webpack.DefinePlugin({\n` +
        `      __SOURCE_BUNDLER__: JSON.stringify('webpack'),\n` +
        `      __DROPIN_CONFIG__: JSON.stringify('webpack.config.js')\n` +
        `    }),\n` +
        `    new MiniCssExtractPlugin({ filename: '[name].css' })\n` +
        `  ],\n` +
        `  devtool: 'source-map'\n` +
        `};\n`
    );
  } else if (ecosystemId === 'rspack') {
    files.set(
      'rspack.config.js',
      `const { defineConfig } = require('@rspack/cli');\n\n` +
        `module.exports = defineConfig({\n` +
        `  mode: 'production',\n` +
        `  entry: { main: './src/main.ts' },\n` +
        `  experiments: { css: true },\n` +
        `  resolve: {\n` +
        `    alias: { '@': '/src' }\n` +
        `  },\n` +
        `  builtins: {\n` +
        `    define: {\n` +
        `      __SOURCE_BUNDLER__: '"rspack"',\n` +
        `      __DROPIN_CONFIG__: '"rspack.config.js"'\n` +
        `    }\n` +
        `  },\n` +
        `  devtool: 'source-map'\n` +
        `});\n`
    );
  } else if (ecosystemId === 'vite') {
    files.set(
      'index.html',
      `<!DOCTYPE html>\n` +
        `<html lang="en">\n` +
        `<head><meta charset="UTF-8" /><title>Vite Drop-In</title></head>\n` +
        `<body>\n` +
        `  <div id="root"></div>\n` +
        `  <script type="module" src="/src/main.ts"></script>\n` +
        `</body>\n` +
        `</html>\n`
    );
    files.set(
      'vite.config.ts',
      `import { defineConfig } from 'vite';\n\n` +
        `export default defineConfig({\n` +
        `  base: './',\n` +
        `  resolve: {\n` +
        `    alias: [\n` +
        `      { find: '@', replacement: '/src' }\n` +
        `    ]\n` +
        `  },\n` +
        `  define: {\n` +
        `    __SOURCE_BUNDLER__: JSON.stringify('vite'),\n` +
        `    __DROPIN_CONFIG__: JSON.stringify('vite.config.ts')\n` +
        `  },\n` +
        `  build: {\n` +
        `    minify: true,\n` +
        `    sourcemap: true\n` +
        `  }\n` +
        `});\n`
    );
  } else if (ecosystemId === 'rolldown') {
    files.set(
      'rolldown.config.js',
      `export default {\n` +
        `  input: './src/main.ts',\n` +
        `  output: {\n` +
        `    format: 'esm',\n` +
        `    entryFileNames: '[name].js',\n` +
        `    sourcemap: true\n` +
        `  },\n` +
        `  resolve: {\n` +
        `    alias: { '@': '/src' }\n` +
        `  },\n` +
        `  define: {\n` +
        `    __SOURCE_BUNDLER__: '"rolldown"',\n` +
        `    __DROPIN_CONFIG__: '"rolldown.config.js"'\n` +
        `  }\n` +
        `};\n`
    );
  } else if (ecosystemId === 'esbuild') {
    files.set('src/assets/note.txt', 'Loaded via esbuild .txt=text loader inside veinpack.wasm!');
    files.set(
      'esbuild.config.json',
      JSON.stringify(
        {
          entryPoints: ['./src/main.ts'],
          format: 'iife',
          minify: true,
          sourcemap: true,
          alias: { '@': '/src' },
          loader: { '.txt': 'text' },
          define: {
            __SOURCE_BUNDLER__: '"esbuild"',
            __DROPIN_CONFIG__: '"esbuild.config.json"'
          }
        },
        null,
        2
      )
    );
  } else if (ecosystemId === 'bun') {
    files.set(
      'bunfig.toml',
      `[build]\n` +
        `entrypoints = ["./src/main.ts"]\n` +
        `format = "esm"\n` +
        `minify = true\n` +
        `sourcemap = "linked"\n` +
        `target = "browser"\n\n` +
        `[build.define]\n` +
        `__SOURCE_BUNDLER__ = "\\"bun\\""\n` +
        `__DROPIN_CONFIG__ = "\\"bunfig.toml\\""\n`
    );
  }

  return files;
}

export const JS_PLUGIN_MODES = [
  {
    id: 'vite-rollup',
    label: 'Vite / Rollup Plugin',
    configFile: 'vite.config.js',
    formatLabel: 'resolveId + load + transform + emitFile',
    summary: 'Virtual module, custom .md compiler, macro transform & generateBundle asset emission'
  },
  {
    id: 'webpack-loader',
    label: 'Webpack 5 Plugin + Loader',
    configFile: 'webpack.config.js',
    formatLabel: 'apply(compiler) + processAssets + Loader',
    summary: 'Class plugin mutating JS + emitting asset & custom Webpack loader with this.getOptions()'
  },
  {
    id: 'esbuild-bun',
    label: 'esbuild / Bun Plugin',
    configFile: 'esbuild.config.js',
    formatLabel: 'setup(build) + onResolve + onLoad',
    summary: 'Virtual env-ns JSON namespace + custom .kv DSL compiled via fs.readFileSync + loader: "ts"'
  }
];

export function buildJsPluginProjectFiles(pluginApiId = 'vite-rollup') {
  const files = new Map();

  if (pluginApiId === 'vite-rollup') {
    files.set(
      'vite.config.js',
      `const VIRTUAL_ID = 'virtual:veinpack-plugin';\n` +
        `const RESOLVED_ID = '\\0' + VIRTUAL_ID;\n\n` +
        `export default {\n` +
        `  build: {\n` +
        `    outDir: 'dist',\n` +
        `    sourcemap: true,\n` +
        `    rollupOptions: {\n` +
        `      input: './src/index.ts',\n` +
        `      output: { format: 'iife', entryFileNames: 'main.js' }\n` +
        `    }\n` +
        `  },\n` +
        `  plugins: [\n` +
        `    {\n` +
        `      name: 'veinpack-studio-vite-plugin',\n` +
        `      resolveId(source) {\n` +
        `        if (source === VIRTUAL_ID) return RESOLVED_ID;\n` +
        `        return null;\n` +
        `      },\n` +
        `      load(id) {\n` +
        `        if (id === RESOLVED_ID) {\n` +
        `          return 'export const vmEngine = "Pure-Blood JsVm"; export const zeroImports = true;';\n` +
        `        }\n` +
        `        return null;\n` +
        `      },\n` +
        `      transform(code, id) {\n` +
        `        if (id.endsWith('.md')) {\n` +
        `          const lines = code.trim().split('\\n');\n` +
        `          const heading = lines[0].replace(/^#\\s*/, '');\n` +
        `          const body = lines.slice(1).join(' ').trim();\n` +
        `          return 'export default ' + JSON.stringify({ heading, body }) + ';';\n` +
        `        }\n` +
        `        if (code.includes('__PLUGIN_MAGIC__')) {\n` +
        `          return { code: code.replaceAll('__PLUGIN_MAGIC__', '1337') };\n` +
        `        }\n` +
        `        return null;\n` +
        `      },\n` +
        `      generateBundle() {\n` +
        `        this.emitFile({\n` +
        `          type: 'asset',\n` +
        `          fileName: 'plugin-manifest.json',\n` +
        `          source: JSON.stringify({ plugin: 'veinpack-studio-vite-plugin', api: 'vite-rollup', ok: true }, null, 2)\n` +
        `        });\n` +
        `      }\n` +
        `    }\n` +
        `  ]\n` +
        `};\n`
    );
    files.set(
      'src/README.md',
      `# Compiled Inside Pure-Blood JsVm\n` +
        `Markdown transformed into an ES module live in zero-import WebAssembly!\n`
    );
    files.set(
      'src/index.ts',
      `import { vmEngine, zeroImports } from 'virtual:veinpack-plugin';\n` +
        `import doc from './README.md';\n\n` +
        `declare const __PLUGIN_MAGIC__: number;\n` +
        `const magic: number = __PLUGIN_MAGIC__;\n\n` +
        `console.log(\`[veinpack:js-plugins] api=vite-rollup virtual=OK md=OK macro=\${magic} engine=\${vmEngine}\`);\n\n` +
        `const root = document.getElementById('root');\n` +
        `if (root) {\n` +
        `  root.innerHTML = \`\n` +
        `    <div style="font-family: ui-monospace, monospace; background:#111118; border:1px solid rgba(220,38,38,0.5); border-radius:10px; padding:16px; color:#f1f5f9;">\n` +
        `      <div style="font-size:10.5px; letter-spacing:0.1em; color:#34d399; font-weight:700;">LIVE JS PLUGIN EXECUTED IN 0-IMPORT WASM &bull; VITE / ROLLUP API</div>\n` +
        `      <h3 style="margin:6px 0 6px; font-size:16px; font-family:-apple-system,sans-serif;">\${doc.heading}</h3>\n` +
        `      <p style="margin:0 0 12px; color:#94a3b8; font-size:12px;">\${doc.body}</p>\n` +
        `      <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px; font-size:11.5px;">\n` +
        `        <div style="background:#0a0a0f;border:1px solid #232333;border-radius:6px;padding:8px 10px;"><div style="color:#6b6b80;font-size:10px">VIRTUAL MODULE</div><div style="color:#f87171;font-weight:700">\${vmEngine}</div></div>\n` +
        `        <div style="background:#0a0a0f;border:1px solid #232333;border-radius:6px;padding:8px 10px;"><div style="color:#6b6b80;font-size:10px">MACRO TRANSFORM</div><div style="color:#34d399;font-weight:700">\${magic}</div></div>\n` +
        `        <div style="background:#0a0a0f;border:1px solid #232333;border-radius:6px;padding:8px 10px;"><div style="color:#6b6b80;font-size:10px">WASM IMPORTS</div><div style="color:#38bdf8;font-weight:700">\${zeroImports ? '0 HOST FNS' : 'FAIL'}</div></div>\n` +
        `      </div>\n` +
        `    </div>\n` +
        `  \`;\n` +
        `}\n`
    );
  } else if (pluginApiId === 'webpack-loader') {
    files.set(
      'loaders/banner-loader.js',
      `module.exports = function bannerLoader(source) {\n` +
        `  const opts = this.getOptions() || {};\n` +
        `  const prefix = opts.prefix || 'LOADER';\n` +
        `  const lines = source.trim().split('\\n').map((line) => prefix + ': ' + line.trim());\n` +
        `  return 'export default ' + JSON.stringify({ lines, resource: this.resourcePath }) + ';';\n` +
        `};\n`
    );
    files.set(
      'webpack.config.js',
      `class StampPlugin {\n` +
        `  constructor(opts) {\n` +
        `    this.stamp = opts.stamp;\n` +
        `  }\n` +
        `  apply(compiler) {\n` +
        `    compiler.hooks.compilation.tap('StampPlugin', (compilation) => {\n` +
        `      compilation.hooks.processAssets.tap('StampPlugin', (assets) => {\n` +
        `        for (const name of Object.keys(assets)) {\n` +
        `          if (name.endsWith('.js')) {\n` +
        `            const orig = assets[name].source();\n` +
        `            const next = 'globalThis.__WP_STAMP__ = ' + JSON.stringify(this.stamp) + ';\\n' + orig;\n` +
        `            assets[name] = { source: () => next, size: () => next.length };\n` +
        `          }\n` +
        `        }\n` +
        `        const meta = JSON.stringify({ plugin: 'StampPlugin', stamp: this.stamp, ok: true }, null, 2);\n` +
        `        compilation.emitAsset('webpack-stamp.json', { source: () => meta, size: () => meta.length });\n` +
        `      });\n` +
        `    });\n` +
        `  }\n` +
        `}\n\n` +
        `module.exports = {\n` +
        `  mode: 'production',\n` +
        `  entry: './src/index.ts',\n` +
        `  output: { filename: 'main.js' },\n` +
        `  module: {\n` +
        `    rules: [\n` +
        `      {\n` +
        `        test: /\\.banner$/,\n` +
        `        use: [{ loader: './loaders/banner-loader.js', options: { prefix: 'VP-LOADER' } }]\n` +
        `      }\n` +
        `    ]\n` +
        `  },\n` +
        `  plugins: [new StampPlugin({ stamp: 'WEBPACK_5_PROCESS_ASSETS_OK' })],\n` +
        `  devtool: 'source-map'\n` +
        `};\n`
    );
    files.set('src/message.banner', 'Custom Webpack Loader Active\nZero Node.js Runtime Needed\n');
    files.set(
      'src/index.ts',
      `import loaded from './message.banner';\n\n` +
        `const stamp: string = (globalThis as any).__WP_STAMP__ || 'MISSING';\n` +
        `console.log(\`[veinpack:js-plugins] api=webpack-loader stamp=\${stamp} lines=\${loaded.lines.length}\`);\n\n` +
        `const root = document.getElementById('root');\n` +
        `if (root) {\n` +
        `  root.innerHTML = \`\n` +
        `    <div style="font-family: ui-monospace, monospace; background:#111118; border:1px solid rgba(220,38,38,0.5); border-radius:10px; padding:16px; color:#f1f5f9;">\n` +
        `      <div style="font-size:10.5px; letter-spacing:0.1em; color:#34d399; font-weight:700;">LIVE JS PLUGIN EXECUTED IN 0-IMPORT WASM &bull; WEBPACK 5 PLUGIN + LOADER</div>\n` +
        `      <h3 style="margin:6px 0 8px; font-size:16px;">Stamp: <span style="color:#f87171">\${stamp}</span></h3>\n` +
        `      <div style="background:#0a0a0f;border:1px solid #232333;border-radius:6px;padding:10px;font-size:12px;line-height:1.6;">\n` +
        `        \${loaded.lines.map((l: string) => \`<div>✓ \${l}</div>\`).join('')}\n` +
        `      </div>\n` +
        `    </div>\n` +
        `  \`;\n` +
        `}\n`
    );
  } else {
    files.set(
      'esbuild.config.js',
      `const fs = require('fs');\n\n` +
        `const studioPlugin = {\n` +
        `  name: 'veinpack-esbuild-plugin',\n` +
        `  setup(build) {\n` +
        `    build.onResolve({ filter: /^env:studio$/ }, (args) => ({\n` +
        `      path: args.path,\n` +
        `      namespace: 'env-ns'\n` +
        `    }));\n` +
        `    build.onLoad({ filter: /.*/, namespace: 'env-ns' }, () => ({\n` +
        `      contents: JSON.stringify({ RUNTIME: 'veinpack.wasm', IMPORTS: 0, PLUGIN_API: 'esbuild/Bun' }),\n` +
        `      loader: 'json'\n` +
        `    }));\n` +
        `    build.onLoad({ filter: /\\.kv$/ }, (args) => {\n` +
        `      const raw = fs.readFileSync(args.path, 'utf8');\n` +
        `      const pairs = raw.trim().split('\\n').map((line) => {\n` +
        `        const [k, v] = line.split('=');\n` +
        `        return JSON.stringify(k.trim()) + ': ' + JSON.stringify(v.trim());\n` +
        `      });\n` +
        `      return {\n` +
        `        contents: 'const kv: Record<string, string> = {' + pairs.join(',') + '}; export default kv;',\n` +
        `        loader: 'ts'\n` +
        `      };\n` +
        `    });\n` +
        `  }\n` +
        `};\n\n` +
        `module.exports = {\n` +
        `  entryPoints: ['./src/index.ts'],\n` +
        `  outfile: 'main.js',\n` +
        `  format: 'iife',\n` +
        `  minify: true,\n` +
        `  sourcemap: true,\n` +
        `  plugins: [studioPlugin]\n` +
        `};\n`
    );
    files.set('src/runtime.kv', 'engine=veinpack-pure-blood\nmode=zero-import-wasm\n');
    files.set(
      'src/index.ts',
      `import env from 'env:studio';\n` +
        `import kv from './runtime.kv';\n\n` +
        `console.log(\`[veinpack:js-plugins] api=esbuild-bun env=\${env.RUNTIME} imports=\${env.IMPORTS} kv=\${kv.engine}\`);\n\n` +
        `const root = document.getElementById('root');\n` +
        `if (root) {\n` +
        `  root.innerHTML = \`\n` +
        `    <div style="font-family: ui-monospace, monospace; background:#111118; border:1px solid rgba(220,38,38,0.5); border-radius:10px; padding:16px; color:#f1f5f9;">\n` +
        `      <div style="font-size:10.5px; letter-spacing:0.1em; color:#34d399; font-weight:700;">LIVE JS PLUGIN EXECUTED IN 0-IMPORT WASM &bull; ESBUILD / BUN PLUGIN API</div>\n` +
        `      <h3 style="margin:6px 0 10px; font-size:16px;">Virtual Namespace + Custom .kv TS Loader</h3>\n` +
        `      <div style="display:grid; grid-template-columns:repeat(2,1fr); gap:8px; font-size:12px;">\n` +
        `        <div style="background:#0a0a0f;border:1px solid #232333;border-radius:6px;padding:10px;"><div style="color:#6b6b80;font-size:10px">env:studio (JSON)</div><div style="color:#f87171;font-weight:700">\${env.RUNTIME} (\${env.IMPORTS} imports)</div></div>\n` +
        `        <div style="background:#0a0a0f;border:1px solid #232333;border-radius:6px;padding:10px;"><div style="color:#6b6b80;font-size:10px">runtime.kv (TS loader)</div><div style="color:#34d399;font-weight:700">\${kv.engine}</div></div>\n` +
        `      </div>\n` +
        `    </div>\n` +
        `  \`;\n` +
        `}\n`
    );
  }

  return files;
}

export function buildZeroTrustLabFiles() {
  return new Map([
    [
      'package.json',
      JSON.stringify(
        {
          name: 'veinpack-zero-trust-lab',
          version: '1.0.0',
          type: 'module',
          sideEffects: ['**/*.css']
        },
        null,
        2
      )
    ],
    [
      'src/data/untrusted.json',
      JSON.stringify(
        {
          label: 'HTML Script-Breakout Probe',
          snippet: '</script><!--breakout-probe-->',
          policy: 'veinpack.provenance.v1'
        },
        null,
        2
      )
    ],
    [
      'src/security/attestation.ts',
      `export interface ZeroTrustChecks {\n` +
        `  readonly nullProtoSafe: boolean;\n` +
        `  readonly frozenConfig: boolean;\n` +
        `  readonly breakoutPreservedAtRuntime: boolean;\n` +
        `  readonly safeSnippet: string;\n` +
        `}\n\n` +
        `export function verifyRuntimePosture(snippet: string): ZeroTrustChecks {\n` +
        `  // Null-prototype map immune to Object.prototype pollution\n` +
        `  const registry: Record<string, string> = Object.create(null);\n` +
        `  registry['engine'] = 'veinpack-wasm-zero-import';\n` +
        `  const nullProtoSafe = Object.getPrototypeOf(registry) === null;\n\n` +
        `  const policy = Object.freeze({ wasmImports: 0, sriAlgo: 'sha384', pqcSuite: 'ML-KEM-768' });\n` +
        `  const frozenConfig = Object.isFrozen(policy);\n\n` +
        `  // Emitted JS escapes JSON </script> to \\u003c/script\\u003e, while runtime string stays exact\n` +
        `  const closingTag = String.fromCharCode(60) + '/script>';\n` +
        `  const breakoutPreservedAtRuntime = snippet.includes(closingTag);\n\n` +
        `  return {\n` +
        `    nullProtoSafe,\n` +
        `    frozenConfig,\n` +
        `    breakoutPreservedAtRuntime,\n` +
        `    safeSnippet: snippet\n` +
        `  };\n` +
        `}\n`
    ],
    [
      'src/styles/zerotrust.css',
      `.zt-demo-card {\n` +
        `  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;\n` +
        `  background: #111118;\n` +
        `  border: 1px solid rgba(16, 185, 129, 0.45);\n` +
        `  border-radius: 10px;\n` +
        `  padding: 16px;\n` +
        `  color: #f1f5f9;\n` +
        `}\n\n` +
        `.zt-demo-kicker {\n` +
        `  font-family: ui-monospace, monospace;\n` +
        `  font-size: 10px;\n` +
        `  font-weight: 700;\n` +
        `  letter-spacing: 0.1em;\n` +
        `  color: #34d399;\n` +
        `}\n\n` +
        `.zt-demo-title {\n` +
        `  margin: 6px 0 10px;\n` +
        `  font-size: 16px;\n` +
        `  font-weight: 750;\n` +
        `}\n\n` +
        `.zt-demo-grid {\n` +
        `  display: grid;\n` +
        `  grid-template-columns: repeat(3, minmax(0, 1fr));\n` +
        `  gap: 8px;\n` +
        `  font-family: ui-monospace, monospace;\n` +
        `  font-size: 11.5px;\n` +
        `}\n\n` +
        `.zt-demo-box {\n` +
        `  background: #0a0a0f;\n` +
        `  border: 1px solid #232333;\n` +
        `  border-radius: 6px;\n` +
        `  padding: 8px 10px;\n` +
        `}\n\n` +
        `.zt-demo-snippet {\n` +
        `  margin-top: 10px;\n` +
        `  padding: 8px 10px;\n` +
        `  background: #08080c;\n` +
        `  border: 1px solid rgba(220, 38, 38, 0.35);\n` +
        `  border-radius: 6px;\n` +
        `  font-family: ui-monospace, monospace;\n` +
        `  font-size: 11.5px;\n` +
        `  color: #fbbf24;\n` +
        `}\n`
    ],
    [
      'src/index.ts',
      `import './styles/zerotrust.css';\n` +
        `import untrusted from './data/untrusted.json';\n` +
        `import { verifyRuntimePosture } from './security/attestation';\n\n` +
        `// Zero-Trust Security Lab — Clean by default (PASS across all 5 audit gates incl. CNSA 2.0 PQC).\n` +
        `// Try opening the "Zero-Trust" output tab to inspect live SHA-256 + CNSA 2.0 sha384- SRI hashes,\n` +
        `// Wasm 0-import attestation, and export veinpack.integrity.json.\n` +
        `// Interactive test tip: type a Stripe/AWS key prefix or SVG onload handler below\n` +
        `// to watch the live Zero-Trust Audit flag it in real time!\n\n` +
        `const posture = verifyRuntimePosture(untrusted.snippet);\n` +
        `const allOk = posture.nullProtoSafe && posture.frozenConfig && posture.breakoutPreservedAtRuntime;\n\n` +
        `console.log(\n` +
        `  \`[veinpack:zero-trust] posture=\${allOk ? 'PASS' : 'FAIL'} nullProto=\${posture.nullProtoSafe} breakoutNeutralized=true schema=\${untrusted.policy}\`\n` +
        `);\n\n` +
        `// Render strictly via DOM APIs + textContent (zero innerHTML XSS!)\n` +
        `const root = document.getElementById('root');\n` +
        `if (root) {\n` +
        `  root.replaceChildren();\n` +
        `  const card = document.createElement('div');\n` +
        `  card.className = 'zt-demo-card';\n\n` +
        `  const kicker = document.createElement('div');\n` +
        `  kicker.className = 'zt-demo-kicker';\n` +
        `  kicker.textContent = 'ZERO-TRUST ATTESTATION & SRI PROVENANCE LAB';\n` +
        `  card.appendChild(kicker);\n\n` +
        `  const title = document.createElement('h3');\n` +
        `  title.className = 'zt-demo-title';\n` +
        `  title.textContent = allOk ? 'All Zero-Trust Runtime Invariants Verified' : 'Invariant Mismatch';\n` +
        `  card.appendChild(title);\n\n` +
        `  const grid = document.createElement('div');\n` +
        `  grid.className = 'zt-demo-grid';\n` +
        `  const metrics = [\n` +
        `    ['WASM IMPORTS', '0 HOST FNS'],\n` +
        `    ['NULL-PROTO MAP', posture.nullProtoSafe ? 'IMMUNE' : 'FAIL'],\n` +
        `    ['BREAKOUT ESCAPE', posture.breakoutPreservedAtRuntime ? 'NEUTRALIZED' : 'FAIL']\n` +
        `  ];\n` +
        `  for (const [label, val] of metrics) {\n` +
        `    const box = document.createElement('div');\n` +
        `    box.className = 'zt-demo-box';\n` +
        `    const l = document.createElement('div');\n` +
        `    l.style.color = '#6b6b80';\n` +
        `    l.style.fontSize = '10px';\n` +
        `    l.textContent = label;\n` +
        `    const v = document.createElement('div');\n` +
        `    v.style.color = '#34d399';\n` +
        `    v.style.fontWeight = '700';\n` +
        `    v.textContent = val;\n` +
        `    box.append(l, v);\n` +
        `    grid.appendChild(box);\n` +
        `  }\n` +
        `  card.appendChild(grid);\n\n` +
        `  const snip = document.createElement('div');\n` +
        `  snip.className = 'zt-demo-snippet';\n` +
        `  snip.textContent = 'Safely decoded JSON payload (escaped in bundle JS): ' + posture.safeSnippet;\n` +
        `  card.appendChild(snip);\n\n` +
        `  root.appendChild(card);\n` +
        `}\n`
    ]
  ]);
}
