#!/usr/bin/env node
/**
 * Minify dashboard JS -> *.min.js siblings.
 *
 * Source of truth stays unminified (pytest / node tests / manual edits target
 * js/*.js). index.html loads the .min.js build. After each build this script
 * rewrites the ?v= tags in index.html with a content hash (mh-xxxx), because
 * the server sends Cache-Control: immutable for versioned assets - rebuilding
 * under the same tag would keep browsers on stale JS for up to a year.
 *
 * Usage: node minify.mjs            (called automatically from start_dashboard.bat)
 * Requires terser once: npm install --save-dev terser (installed in dashboard/)
 */
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join, dirname, basename, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = dirname(fileURLToPath(import.meta.url));
const JS_DIR = join(ROOT, 'js');
const HTML_PATH = join(ROOT, 'index.html');

async function collect(dir) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collect(full)));
    } else if (extname(entry.name) === '.js' && !entry.name.endsWith('.min.js')) {
      out.push(full);
    }
  }
  return out;
}

let minify;
try {
  ({ minify } = await import('terser'));
} catch {
  console.log('[minify] terser not installed - skipping (npm install --save-dev terser once).');
  process.exit(0);
}

const files = await collect(JS_DIR);
const built = [];
let totalRaw = 0;
let totalMin = 0;
for (const file of files) {
  const code = await readFile(file, 'utf8');
  const result = await minify(code, {
    compress: true,
    mangle: true,
    format: { comments: false },
    sourceMap: false,
  });
  if (result.error) {
    console.error(`[minify] ERROR ${basename(file)}: ${result.error}`);
    process.exitCode = 1;
    continue;
  }
  const outPath = file.replace(/\.js$/, '.min.js');
  const minCode = result.code;
  await writeFile(outPath, minCode, 'utf8');
  built.push(outPath);
  const rawSize = (await stat(file)).size;
  const minSize = (await stat(outPath)).size;
  totalRaw += rawSize;
  totalMin += minSize;
  console.log(
    `[minify] ${basename(file).padEnd(22)} ${(rawSize / 1024).toFixed(0).padStart(5)} KB -> ` +
    `${(minSize / 1024).toFixed(0).padStart(4)} KB (-${(100 - (minSize / rawSize) * 100).toFixed(0)}%)`
  );
}

// Rewrite <script src="js/....min.js?v=..."> tags with a content hash so the
// immutable browser cache can never serve a stale build.
let html = await readFile(HTML_PATH, 'utf8');
let tagged = 0;
for (const outPath of built) {
  const rel = relative(ROOT, outPath).split('\\').join('/'); // js/core/utils.min.js (no leading slash)
  const escaped = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`("${escaped}\\?v=)[^"]*(")`, 'g');
  const hash = createHash('sha256').update(await readFile(outPath, 'utf8')).digest('hex').slice(0, 8);
  html = html.replace(re, (_match, pre, post) => {
    tagged += 1;
    return `${pre}mh-${hash}${post}`;
  });
}
if (tagged > 0) {
  await writeFile(HTML_PATH, html, 'utf8');
}
console.log(
  `[minify] total ${(totalRaw / 1024).toFixed(0)} KB -> ${(totalMin / 1024).toFixed(0)} KB ` +
  `(-${(100 - (totalMin / totalRaw) * 100).toFixed(0)}%) | ${tagged} tag(s) rehashed`
);
