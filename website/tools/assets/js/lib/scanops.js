// Document scan image operations: perspective correction and document filters on raw RGBA buffers.
// Pure functions (no DOM) — used in scan-worker.js and unit-tested in Node.

/** Solve an 8x8 linear system with Gaussian elimination (partial pivoting). */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error('Corners are degenerate — drag them to the four corners of the page.');
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * Homography H mapping src points to dst points (4 each, [x,y]). Returns 3x3 as flat array of 9.
 */
export function homography(src, dst) {
  const A = []; const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]; const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [...h, 1];
}
export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Is the quad convex and in TL, TR, BR, BL order? */
export function validQuad(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return sign > 0; // clockwise in screen coordinates (y down)
}

/** Output size for a quad (pixels), capped to maxSide. */
export function outputSize(q, maxSide = 3000) {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  let h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, maxSide / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/**
 * Perspective-correct `src` (RGBA, sw×sh) so quad q (TL,TR,BR,BL in src px) fills an outW×outH output.
 * Bilinear sampling. Returns Uint8ClampedArray RGBA.
 */
export function warp(src, sw, sh, q, outW, outH) {
  const H = homography([[0, 0], [outW, 0], [outW, outH], [0, outH]], q); // dst -> src (inverse mapping)
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      let [fx, fy] = applyH(H, x + 0.5, y + 0.5);
      fx -= 0.5; fy -= 0.5;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const ax = fx - x0, ay = fy - y0;
      const o = (y * outW + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p = (xx, yy) => src[(Math.min(sh - 1, Math.max(0, yy)) * sw + Math.min(sw - 1, Math.max(0, xx))) * 4 + c];
        out[o + c] = (p(x0, y0) * (1 - ax) + p(x0 + 1, y0) * ax) * (1 - ay) + (p(x0, y0 + 1) * (1 - ax) + p(x0 + 1, y0 + 1) * ax) * ay;
      }
    }
  }
  return out;
}

/** Rotate RGBA by 90° steps. Returns {data, width, height}. */
export function rotate(data, w, h, deg) {
  const r = ((deg % 360) + 360) % 360;
  if (!r) return { data, width: w, height: h };
  const W = r === 180 ? w : h, Hh = r === 180 ? h : w;
  const out = new Uint8ClampedArray(W * Hh * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let nx, ny;
    if (r === 90) { nx = h - 1 - y; ny = x; } else if (r === 180) { nx = w - 1 - x; ny = h - 1 - y; } else { nx = y; ny = w - 1 - x; }
    const si = (y * w + x) * 4, di = (ny * W + nx) * 4;
    out[di] = data[si]; out[di + 1] = data[si + 1]; out[di + 2] = data[si + 2]; out[di + 3] = data[si + 3];
  }
  return { data: out, width: W, height: Hh };
}

const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** In-place document filters: 'original' | 'gray' | 'enhance' | 'bw'. brightness/contrast in -100..100. */
export function filter(data, w, h, mode = 'original', { brightness = 0, contrast = 0 } = {}) {
  const n = w * h;
  if (mode === 'gray' || mode === 'bw') for (let i = 0; i < n * 4; i += 4) { const l = luma(data, i); data[i] = data[i + 1] = data[i + 2] = l; }
  if (mode === 'enhance' || mode === 'gray') {
    // Contrast stretch using 1st/99th percentiles of luminance.
    const hist = new Uint32Array(256);
    for (let i = 0; i < n * 4; i += 4) hist[Math.round(luma(data, i))]++;
    let lo = 0, hi = 255, acc = 0;
    for (; lo < 255; lo++) { acc += hist[lo]; if (acc > n * 0.01) break; }
    acc = 0; for (; hi > 0; hi--) { acc += hist[hi]; if (acc > n * 0.01) break; }
    if (hi > lo) { const k = 255 / (hi - lo); for (let i = 0; i < n * 4; i++) if ((i & 3) !== 3) data[i] = (data[i] - lo) * k; }
  }
  if (mode === 'bw') {
    // Bradley adaptive threshold via integral image — robust to uneven lighting/shadows.
    const integ = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += data[(y * w + x) * 4]; integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + row; } }
    const s = Math.max(8, Math.round(Math.max(w, h) / 16)) >> 1; const t = 0.15;
    const out = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - s), x2 = Math.min(w - 1, x + s), y1 = Math.max(0, y - s), y2 = Math.min(h - 1, y + s);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum = integ[(y2 + 1) * (w + 1) + x2 + 1] - integ[y1 * (w + 1) + x2 + 1] - integ[(y2 + 1) * (w + 1) + x1] + integ[y1 * (w + 1) + x1];
      out[y * w + x] = data[(y * w + x) * 4] * count <= sum * (1 - t) ? 0 : 255;
    }
    for (let i = 0; i < n; i++) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = out[i];
  }
  if (brightness || contrast) {
    const c = (contrast / 100) + 1; const b = brightness * 1.28;
    for (let i = 0; i < n * 4; i++) if ((i & 3) !== 3) data[i] = (data[i] - 128) * c + 128 + b;
  }
  return data;
}
