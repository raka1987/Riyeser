// Riyeser QR encoder — ISO/IEC 18004 byte-mode encoder, versions 1–40, ECC L/M/Q/H.
// Pure functions, no DOM: runs in the browser, workers and Node (unit tests).

export const ECC = { L: 0, M: 1, Q: 2, H: 3 };
const FORMAT_BITS = [1, 0, 3, 2]; // L, M, Q, H

const ECC_CODEWORDS_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const NUM_ERROR_CORRECTION_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

export class QrError extends Error {}

function numRawDataModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const na = Math.floor(ver / 7) + 2;
    r -= (25 * na - 10) * na - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}
function numDataCodewords(ver, ecl) {
  return Math.floor(numRawDataModules(ver) / 8) - ECC_CODEWORDS_PER_BLOCK[ecl][ver] * NUM_ERROR_CORRECTION_BLOCKS[ecl][ver];
}
/** Maximum UTF-8 byte payload for a version/ECC level in byte mode. */
export function byteCapacity(ver, ecl) {
  const ccBits = ver <= 9 ? 8 : 16;
  return Math.floor((numDataCodewords(ver, ecl) * 8 - 4 - ccBits) / 8);
}

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function rsDivisor(degree) {
  const res = new Array(degree).fill(0);
  res[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < res.length; j++) {
      res[j] = gfMul(res[j], root);
      if (j + 1 < res.length) res[j] ^= res[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return res;
}
function rsRemainder(data, divisor) {
  const res = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ res.shift();
    res.push(0);
    divisor.forEach((c, i) => { res[i] ^= gfMul(c, factor); });
  }
  return res;
}

export function utf8(str) { return Array.from(new TextEncoder().encode(str)); }

/**
 * Encode text into a QR matrix.
 * @returns {{size:number, version:number, ecl:string, mask:number, modules:boolean[][]}}
 */
export function encode(text, { ecl = 'M', minVersion = 1, maxVersion = 40, mask = -1 } = {}) {
  const e = ECC[ecl];
  if (e === undefined) throw new QrError('Unknown error-correction level');
  const bytes = utf8(text);
  if (bytes.length === 0) throw new QrError('Nothing to encode');
  let ver;
  for (ver = minVersion; ver <= maxVersion; ver++) if (bytes.length <= byteCapacity(ver, e)) break;
  if (ver > maxVersion) throw new QrError(`Content is too long for a QR code (${bytes.length} bytes; maximum ${byteCapacity(maxVersion, e)} at this error-correction level).`);

  // Bit stream
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const capBits = numDataCodewords(ver, e) * 8;
  push(0, Math.min(4, capBits - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    data.push(v);
  }

  // ECC + interleave
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[e][ver];
  const eccLen = ECC_CODEWORDS_PER_BLOCK[e][ver];
  const raw = Math.floor(numRawDataModules(ver) / 8);
  const numShort = numBlocks - (raw % numBlocks);
  const shortLen = Math.floor(raw / numBlocks);
  const div = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, div);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const codewords = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((blk, j) => { if (i !== shortLen - eccLen || j >= numShort) codewords.push(blk[i]); });
  }

  // Matrix
  const size = ver * 4 + 17;
  const mods = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { mods[y][x] = dark; fn[y][x] = true; };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)); const x = cx + dx, y = cy + dy;
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const align = alignmentPositions(ver, size);
  const na = align.length;
  for (let i = 0; i < na; i++) for (let j = 0; j < na; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const drawFormat = (m) => {
    const d = (FORMAT_BITS[e] << 3) | m;
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((d << 10) | rem) ^ 0x5412;
    const bit = (i) => ((b >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  drawFormat(0); // reserve
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((b >>> i) & 1) !== 0; const a = size - 11 + (i % 3), c = Math.floor(i / 3);
      set(a, c, dark); set(c, a, dark);
    }
  }
  // Codewords (zig-zag)
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j; const up = ((right + 1) & 2) === 0; const y = up ? size - 1 - vert : vert;
      if (!fn[y][x] && i < codewords.length * 8) { mods[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
    }
  }
  const applyMask = (m) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (fn[y][x]) continue;
      let inv;
      switch (m) {
        case 0: inv = (x + y) % 2 === 0; break;
        case 1: inv = y % 2 === 0; break;
        case 2: inv = x % 3 === 0; break;
        case 3: inv = (x + y) % 3 === 0; break;
        case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: inv = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        default: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      }
      if (inv) mods[y][x] = !mods[y][x];
    }
  };
  let chosen = mask;
  if (chosen < 0) {
    let best = Infinity;
    for (let m = 0; m < 8; m++) {
      applyMask(m); drawFormat(m);
      const p = penalty(mods, size);
      if (p < best) { best = p; chosen = m; }
      applyMask(m);
    }
  }
  applyMask(chosen); drawFormat(chosen);
  return { size, version: ver, ecl, mask: chosen, modules: mods };
}

function alignmentPositions(ver, size) {
  if (ver === 1) return [];
  const na = Math.floor(ver / 7) + 2;
  const step = Math.floor((ver * 8 + na * 3 + 5) / (na * 4 - 4)) * 2;
  const res = [6];
  for (let pos = size - 7; res.length < na; pos -= step) res.splice(1, 0, pos);
  return res;
}

function penalty(m, size) {
  let p = 0;
  const lines = (get) => {
    for (let a = 0; a < size; a++) {
      let run = 1;
      for (let b = 1; b <= size; b++) {
        if (b < size && get(a, b) === get(a, b - 1)) run++;
        else { if (run >= 5) p += 3 + (run - 5); run = 1; }
      }
      for (let b = 0; b + 10 < size; b++) {
        const s = [];
        for (let k = 0; k < 11; k++) s.push(get(a, b + k) ? 1 : 0);
        const str = s.join('');
        if (str === '10111010000' || str === '00001011101') p += 40;
      }
    }
  };
  lines((r, c) => m[r][c]);
  lines((c, r) => m[r][c]);
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (m[y][x]) dark++;
    if (x < size - 1 && y < size - 1) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
    }
  }
  const total = size * size;
  p += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return p;
}

// ---------- Payload builders (escaping per de-facto standards) ----------

/** Escape special characters for MECARD-style Wi-Fi strings: \ ; , : " */
export function escapeWifi(s) { return String(s).replace(/([\\;,:"])/g, '\\$1'); }

export function wifiPayload({ ssid, password = '', auth = 'WPA', hidden = false }) {
  if (!ssid) throw new QrError('Network name (SSID) is required.');
  const T = auth === 'nopass' ? 'nopass' : auth;
  if (T !== 'nopass' && !password) throw new QrError('Password is required for secured networks.');
  let s = `WIFI:T:${T};S:${escapeWifi(ssid)};`;
  if (T !== 'nopass') s += `P:${escapeWifi(password)};`;
  if (hidden) s += 'H:true;';
  return s + ';';
}

/** Escape vCard 3.0 text values: backslash, comma, semicolon, newline. */
export function escapeVcard(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\r?\n/g, '\\n');
}

export function vcardPayload(c) {
  if (!c.firstName && !c.lastName && !c.org) throw new QrError('Enter a name or organisation.');
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw new QrError('Email address looks invalid.');
  if (c.url) validateUrl(c.url);
  const L = ['BEGIN:VCARD', 'VERSION:3.0'];
  L.push(`N:${escapeVcard(c.lastName || '')};${escapeVcard(c.firstName || '')};;;`);
  L.push(`FN:${escapeVcard([c.firstName, c.lastName].filter(Boolean).join(' ') || c.org)}`);
  if (c.org) L.push(`ORG:${escapeVcard(c.org)}`);
  if (c.title) L.push(`TITLE:${escapeVcard(c.title)}`);
  if (c.phone) L.push(`TEL;TYPE=CELL:${escapeVcard(c.phone)}`);
  if (c.workPhone) L.push(`TEL;TYPE=WORK:${escapeVcard(c.workPhone)}`);
  if (c.email) L.push(`EMAIL:${escapeVcard(c.email)}`);
  if (c.url) L.push(`URL:${escapeVcard(c.url)}`);
  if (c.address) L.push(`ADR;TYPE=WORK:;;${escapeVcard(c.address)};;;;`);
  L.push('END:VCARD');
  return L.join('\r\n');
}

/** Accept http(s) URLs only; returns normalised URL string. */
export function validateUrl(input) {
  const s = String(input || '').trim();
  if (!s) throw new QrError('Enter a website address.');
  let u;
  try { u = new URL(s); } catch { throw new QrError('Enter a full address including https://'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new QrError('Only http:// and https:// links are supported.');
  if (!u.hostname || !u.hostname.includes('.') && u.hostname !== 'localhost') throw new QrError('The address needs a domain such as example.com.');
  return s;
}

// ---------- Rendering helpers ----------

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) throw new QrError('Colours must be hex values like #0b5cff.');
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lum([r, g, b]) {
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** WCAG contrast ratio between two hex colours. */
export function contrastRatio(a, b) {
  const la = lum(hexToRgb(a)), lb = lum(hexToRgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Foreground must be darker than background for reliable scanning. */
export function colourWarnings(fg, bg) {
  const w = [];
  const ratio = contrastRatio(fg, bg);
  if (ratio < 4) w.push(`Low contrast (${ratio.toFixed(1)}:1). Many phones need at least 4:1 — choose a darker code or lighter background.`);
  if (lum(hexToRgb(fg)) > lum(hexToRgb(bg))) w.push('Light-on-dark (inverted) codes are not supported by some scanners.');
  return w;
}
/** Logo area must stay within the safe fraction for the ECC level. */
export const LOGO_MAX_FRACTION = { L: 0, M: 0.12, Q: 0.18, H: 0.22 };

export function toSvg(qr, { fg = '#000000', bg = '#ffffff', quiet = 4, logo = null, logoFraction = 0.2 } = {}) {
  const n = qr.size + quiet * 2;
  let path = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (!qr.modules[y][x]) continue;
      let run = 1;
      while (x + run < qr.size && qr.modules[y][x + run]) run++;
      path += `M${x + quiet},${y + quiet}h${run}v1h-${run}z`;
      x += run - 1;
    }
  }
  let logoSvg = '';
  if (logo) {
    const s = n * logoFraction, o = (n - s) / 2, pad = s * 0.08;
    logoSvg = `<rect x="${o - pad}" y="${o - pad}" width="${s + pad * 2}" height="${s + pad * 2}" rx="${pad}" fill="${bg}"/>` +
      `<image x="${o}" y="${o}" width="${s}" height="${s}" href="${logo}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect width="${n}" height="${n}" fill="${bg}"/><path d="${path}" fill="${fg}"/>${logoSvg}</svg>`;
}
