#!/usr/bin/env node
// Ensures every standalone static sub-app under public/<app>/index.html has
// <base href="/<app>/" /> inside <head>, so Vercel/Next.js clean-URL rewrites
// (/bloodpdf -> /bloodpdf/index.html without trailing slash) always resolve
// relative ./styles.css, ./app.js, and ./bloodpdf.wasm under /<app>/.
import fs from 'node:fs';
import path from 'node:path';

const publicDir = path.resolve(process.cwd(), 'public');
if (!fs.existsSync(publicDir)) process.exit(0);

for (const entry of fs.readdirSync(publicDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const htmlPath = path.join(publicDir, entry.name, 'index.html');
  if (!fs.existsSync(htmlPath)) continue;

  const expected = `<base href="/${entry.name}/" />`;
  const html = fs.readFileSync(htmlPath, 'utf8');
  if (/<base\s[^>]*href\s*=/i.test(html)) continue;

  const updated = html.replace(/(<head[^>]*>\r?\n?)/i, `$1  ${expected}\n`);
  if (updated !== html) {
    fs.writeFileSync(htmlPath, updated, 'utf8');
    console.log(`[ensure-public-base-href] injected ${expected} into public/${entry.name}/index.html`);
  }
}
