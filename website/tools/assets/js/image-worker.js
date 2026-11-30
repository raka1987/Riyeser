// Web Worker: decode → crop/rotate/resize → encode, off the main thread.
import { decode, process, plan } from './lib/imageops.js';

self.onmessage = async (e) => {
  const { id, op, file, opts } = e.data;
  try {
    const bmp = await decode(file);
    if (op === 'probe') {
      self.postMessage({ id, ok: true, width: bmp.width, height: bmp.height });
    } else {
      plan(bmp.width, bmp.height, opts); // validate limits early
      const r = await process(bmp, opts);
      self.postMessage({ id, ok: true, ...r, srcWidth: bmp.width, srcHeight: bmp.height });
    }
    bmp.close?.();
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message || String(err) });
  }
};
