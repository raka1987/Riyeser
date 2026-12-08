// Riyeser Invoices - builds the screens into web/dist (esbuild; no other tools).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'dist');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// Locally the tools may live outside the project (RIYESER_NODE_PATH).
const nodePaths = process.env.RIYESER_NODE_PATH ? [process.env.RIYESER_NODE_PATH] : [];
await build({
  entryPoints: [join(ROOT, 'web', 'main.jsx')],
  bundle: true, minify: process.argv.includes('--dev') ? false : true, sourcemap: false,
  format: 'esm', target: ['chrome110'], outfile: join(OUT, 'app.js'),
  jsx: 'automatic', loader: { '.jsx': 'jsx', '.mjs': 'js' }, nodePaths,
  define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
});
cpSync(join(ROOT, 'web', 'index.html'), join(OUT, 'index.html'));
cpSync(join(ROOT, 'web', 'styles.css'), join(OUT, 'styles.css'));
if (existsSync(join(ROOT, 'web', 'assets'))) cpSync(join(ROOT, 'web', 'assets'), join(OUT, 'assets'), { recursive: true });
console.log('Built web/dist');

// The web and phone app for riyeser.com/invoices (npm run build -- --cloud): the same screens, answered in the browser.
if (process.argv.includes('--cloud')) {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
  const C = join(ROOT, 'web', 'dist-cloud');
  rmSync(C, { recursive: true, force: true }); mkdirSync(C, { recursive: true });
  await build({
    entryPoints: [join(ROOT, 'web', 'cloud', 'main.jsx')],
    bundle: true, minify: true, format: 'esm', target: ['chrome100', 'safari15'], outfile: join(C, 'app.js'),
    jsx: 'automatic', loader: { '.jsx': 'jsx', '.mjs': 'js' }, nodePaths,
    define: { 'process.env.NODE_ENV': '"production"', __VERSION__: JSON.stringify(VERSION) }, logLevel: 'warning',
  });
  const html = readFileSync(join(ROOT, 'web', 'index.html'), 'utf8')
    .replace('<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="theme-color" content="#ffffff">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Invoices">\n<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="assets/apple-touch-icon.png">')
    .replace(/"(app\.js|styles\.css)"/g, `"$1?v=${VERSION}"`);
  writeFileSync(join(C, 'index.html'), html);
  cpSync(join(ROOT, 'web', 'styles.css'), join(C, 'styles.css'));
  cpSync(join(ROOT, 'web', 'assets'), join(C, 'assets'), { recursive: true });
  cpSync(join(ROOT, 'web', 'cloud', 'manifest.webmanifest'), join(C, 'manifest.webmanifest'));
  writeFileSync(join(C, 'sw.js'), readFileSync(join(ROOT, 'web', 'cloud', 'sw.js'), 'utf8').replace('__VERSION__', VERSION));
  console.log('Built web/dist-cloud (riyeser.com/invoices)');
}
