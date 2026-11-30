// Image pipeline shared by Riyeser Image, Convert and Scan. Works in a Worker (OffscreenCanvas) or on the main thread.
// Decoding honours EXIF orientation; re-encoding through canvas strips all metadata (EXIF, GPS, XMP).

export const LIMITS = { maxInputPixels: 60_000_000, maxOutputPixels: 36_000_000, maxSide: 16_384 };
export class ImageOpError extends Error {}

export const OUTPUT_TYPES = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const extFor = (mime) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime] || 'img');

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
async function toBlob(canvas, type, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new ImageOpError('Encoding failed — the image may be too large for this browser.'))), type, quality));
}

/** Decode a Blob/File into an ImageBitmap with EXIF orientation applied. */
export async function decode(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch {
    const t = (blob.type || '').toLowerCase();
    if (/heic|heif/.test(t) || /\.(heic|heif)$/i.test(blob.name || '')) throw new ImageOpError('This browser cannot open HEIC/HEIF photos. Open the photo on the iPhone/Mac and share it as JPEG, or use Safari on macOS/iOS.');
    throw new ImageOpError('This image could not be opened. It may be corrupt or in an unsupported format.');
  }
  if (bmp.width * bmp.height > LIMITS.maxInputPixels) { bmp.close?.(); throw new ImageOpError(`Image is too large (${Math.round(bmp.width * bmp.height / 1e6)} MP). The limit is ${LIMITS.maxInputPixels / 1e6} MP.`); }
  return bmp;
}

/** Does the bitmap contain any non-opaque pixels? (sampled for speed) */
export function hasAlpha(source, w, h) {
  const s = Math.min(1, 256 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
  const c = makeCanvas(cw, ch); const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, cw, ch);
  const d = g.getImageData(0, 0, cw, ch).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}

/**
 * Compute the output size for given options without processing.
 * opts: { crop:{x,y,w,h}|null (source px), rotate:0|90|180|270, width?, height?, lock:true }
 */
export function plan(srcW, srcH, opts) {
  const crop = opts.crop || { x: 0, y: 0, w: srcW, h: srcH };
  const rot = ((opts.rotate || 0) % 360 + 360) % 360;
  let baseW = rot % 180 ? crop.h : crop.w, baseH = rot % 180 ? crop.w : crop.h;
  let w = opts.width ? Math.round(opts.width) : 0, h = opts.height ? Math.round(opts.height) : 0;
  if (w && !h) h = opts.lock === false ? baseH : Math.round(baseH * w / baseW);
  else if (h && !w) w = opts.lock === false ? baseW : Math.round(baseW * h / baseH);
  else if (!w && !h) { w = baseW; h = baseH; }
  w = Math.max(1, w); h = Math.max(1, h);
  if (w > LIMITS.maxSide || h > LIMITS.maxSide) throw new ImageOpError(`Output sides are limited to ${LIMITS.maxSide} px.`);
  if (w * h > LIMITS.maxOutputPixels) throw new ImageOpError(`Output would be ${Math.round(w * h / 1e6)} MP; the limit is ${LIMITS.maxOutputPixels / 1e6} MP. Choose a smaller size.`);
  return { crop, rot, w, h };
}

/**
 * Process one bitmap. Returns { blob, width, height, alphaFlattened }.
 * opts: plan opts + { type:'image/jpeg'|..., quality:0..1, flipH, background:'#fff' }
 */
export async function process(bmp, opts) {
  const { crop, rot, w, h } = plan(bmp.width, bmp.height, opts);
  // 1) crop + rotate at source resolution
  const rw = rot % 180 ? crop.h : crop.w, rh = rot % 180 ? crop.w : crop.h;
  let stage = makeCanvas(rw, rh);
  let g = stage.getContext('2d');
  g.save();
  g.translate(rw / 2, rh / 2);
  g.rotate((rot * Math.PI) / 180);
  if (opts.flipH) g.scale(-1, 1);
  g.drawImage(bmp, crop.x, crop.y, crop.w, crop.h, -crop.w / 2, -crop.h / 2, crop.w, crop.h);
  g.restore();
  // 2) high-quality downscale by halving steps
  let cw = rw, ch = rh;
  while (cw / 2 >= w && ch / 2 >= h) {
    const nw = Math.round(cw / 2), nh = Math.round(ch / 2);
    const next = makeCanvas(nw, nh); const ng = next.getContext('2d');
    ng.imageSmoothingQuality = 'high'; ng.drawImage(stage, 0, 0, nw, nh);
    stage = next; cw = nw; ch = nh;
  }
  const out = makeCanvas(w, h); const og = out.getContext('2d');
  const type = opts.type || 'image/png';
  let alphaFlattened = false;
  if (type === 'image/jpeg') {
    if (hasAlpha(stage, cw, ch)) alphaFlattened = true;
    og.fillStyle = opts.background || '#FFFFFF'; og.fillRect(0, 0, w, h);
  }
  og.imageSmoothingQuality = 'high';
  og.drawImage(stage, 0, 0, w, h);
  if (opts.filter) opts.filter(og, w, h);
  const blob = await toBlob(out, type, opts.quality ?? 0.9);
  if (blob.type !== type) throw new ImageOpError(`This browser cannot save ${extFor(type).toUpperCase()} images. Choose another format.`);
  return { blob, width: w, height: h, alphaFlattened };
}
