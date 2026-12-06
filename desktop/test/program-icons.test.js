// The owner's report 6 (5 Dec 2026): the Windows desktop, Start menu, taskbar, installer and window icons must match the
// program icons on the website. The website's icons (website/assets/icons/<key>.svg, from website/icons.mjs) are the one
// source: website/make-icons.sh renders every Windows icon from them. This checks each program's .ico (every size Windows
// asks for, the window's the same file as the installer's) and that its picture is the website's, by comparing the
// 256 px image inside the .ico with the website's 160 px tile (website/assets/apps/<key>.png).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..'); const WEB = path.join(ROOT, '..', 'website');
const read = (f) => fs.readFileSync(path.join(ROOT, f));
// build folder -> [program, website icon key, the window's icon file]
const APPS = { '.': ['Riyeser Documents', 'documents', 'icon'], central: ['Riyeser Central', 'central', 'icon-central'], pdf: ['Riyeser PDF Plus', 'pdf', 'icon-pdf'],
  services: ['Riyeser As Built', 'as-built', 'icon-services'], team: ['Riyeser Link Chat', 'link', 'icon-team'], link: ['Riyeser Link Office', 'link-office', 'icon-link'] };

function icoFrames(buf) {
  const n = buf.readUInt16LE(4); const out = [];
  for (let i = 0; i < n; i++) { const e = 6 + i * 16; out.push({ size: buf[e] || 256, data: buf.subarray(buf.readUInt32LE(e + 12), buf.readUInt32LE(e + 12) + buf.readUInt32LE(e + 8)) }); }
  return out;
}
/** A plain 8-bit RGB/RGBA PNG -> { w, h, px(x, y) -> [r, g, b] on white }. */
function png(buf) {
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20); const type = buf[25]; const bpp = type === 6 ? 4 : type === 2 ? 3 : 0;
  assert.ok(bpp && buf[24] === 8 && buf[28] === 0, 'an 8-bit RGB(A) PNG');
  const idat = []; for (let o = 8; o < buf.length;) { const len = buf.readUInt32BE(o); const t = buf.toString('ascii', o + 4, o + 8); if (t === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat)); const stride = w * bpp; const img = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? img[y * stride + x - bpp] : 0; const b = y ? img[(y - 1) * stride + x] : 0; const c = x >= bpp && y ? img[(y - 1) * stride + x - bpp] : 0;
      const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
      img[y * stride + x] = (line[x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
  }
  return { w, h, px: (x, y) => { const i = y * stride + x * bpp; const al = bpp === 4 ? img[i + 3] / 255 : 1; return [0, 1, 2].map((k) => Math.round(img[i + k] * al + 255 * (1 - al))); } };
}
/** Mean difference (0-255) between two pictures, sampled on a 64 x 64 grid. Different art scores 15 and more. */
function differ(a, b) {
  let sum = 0; const N = 64;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const p = a.px(Math.floor((i + 0.5) * a.w / N), Math.floor((j + 0.5) * a.h / N)); const q = b.px(Math.floor((i + 0.5) * b.w / N), Math.floor((j + 0.5) * b.h / N));
    sum += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
  }
  return sum / (N * N * 3);
}

for (const [dir, [name, key, win]] of Object.entries(APPS)) {
  test(`${name}: the Windows icon is the website's (${key}), at every size`, () => {
    const ico = read(`build/${dir}/icon.ico`); const frames = icoFrames(ico);
    assert.deepStrictEqual(frames.map((f) => f.size), [16, 20, 24, 32, 40, 48, 64, 96, 128, 256], 'every size Windows asks for');
    assert.ok(read(`src/renderer/${win}.ico`).equals(ico), 'the window and tray use the same icon as the installer and shortcuts');
    const web = png(fs.readFileSync(path.join(WEB, 'assets', 'apps', `${key}.png`)));
    const d = differ(png(frames.find((f) => f.size === 256).data), web);
    assert.ok(d < 8, `${name}'s icon looks like the website's (difference ${d.toFixed(1)})`);
    assert.ok(differ(png(read(`build/${dir}/icon.png`)), web) < 8, 'build icon.png too');
    assert.ok(differ(png(read(`src/renderer/${win}.png`)), web) < 8, `${win}.png (Linux, tray) too`);
    for (const s of [16, 24, 32, 48]) assert.deepStrictEqual([png(read(`build/${dir}/icon-${s}.png`)).w], [s], `the heavier small art at ${s} px is kept`);
  });
}
test('make-icons.sh renders every Windows app from the website, one pair at a time', () => {
  const sh = fs.readFileSync(path.join(WEB, 'make-icons.sh'), 'utf8');
  assert.match(sh, /for pair in \.:documents central:central link:link-office pdf:pdf services:as-built team:link; do/);
  assert.doesNotMatch(sh, /for pair in "/, 'not one quoted word (only the last pair ran)');
});
