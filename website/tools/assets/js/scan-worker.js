// Web Worker: perspective correction, rotation and document filters for Riyeser Scan.
import { warp, rotate, filter, outputSize, validQuad } from './lib/scanops.js';

self.onmessage = async (e) => {
  const { id, blob, corners, rot = 0, mode = 'original', brightness = 0, contrast = 0, maxSide = 2600, quality = 0.88 } = e.data;
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const sw = bmp.width, sh = bmp.height;
    // Work at a capped resolution to bound memory on phones.
    const k = Math.min(1, 4000 / Math.max(sw, sh));
    const W = Math.round(sw * k), H = Math.round(sh * k);
    const c = new OffscreenCanvas(W, H); const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, W, H); bmp.close();
    let { data } = g.getImageData(0, 0, W, H);
    let w = W, h = H;
    const q = corners.map(([x, y]) => [x * W, y * H]);
    const full = corners.every(([x, y], i) => Math.abs(x - [0, 1, 1, 0][i]) < 1e-3 && Math.abs(y - [0, 0, 1, 1][i]) < 1e-3);
    if (!full) {
      if (!validQuad(q)) throw new Error('The crop corners cross over. Drag each corner to its matching page corner.');
      [w, h] = outputSize(q, maxSide);
      data = warp(data, W, H, q, w, h);
    } else if (Math.max(W, H) > maxSide) {
      const s = maxSide / Math.max(W, H); const c2 = new OffscreenCanvas(Math.round(W * s), Math.round(H * s));
      c2.getContext('2d').drawImage(c, 0, 0, c2.width, c2.height);
      ({ data } = c2.getContext('2d').getImageData(0, 0, c2.width, c2.height)); w = c2.width; h = c2.height;
    }
    const r = rotate(data, w, h, rot); data = r.data; w = r.width; h = r.height;
    filter(data, w, h, mode, { brightness, contrast });
    const out = new OffscreenCanvas(w, h);
    out.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
    const jpeg = await out.convertToBlob({ type: 'image/jpeg', quality });
    self.postMessage({ id, ok: true, jpeg, width: w, height: h });
  } catch (err) { self.postMessage({ id, ok: false, error: err.message || String(err) }); }
};
