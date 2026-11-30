// Runs image jobs in a module Worker when OffscreenCanvas is available, otherwise on the main thread.
import { decode, process, plan } from './imageops.js';

const canWorker = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' &&
  (() => { try { return !!new OffscreenCanvas(1, 1).getContext('2d'); } catch { return false; } })();
let worker = null; let seq = 0; const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../image-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const p = pending.get(e.data.id); if (!p) return;
    pending.delete(e.data.id);
    e.data.ok ? p.resolve(e.data) : p.reject(new Error(e.data.error));
  };
  worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error('Image processor crashed — the image may be too large.')); pending.clear(); worker = null; };
  return worker;
}

/** Cancel everything in flight (terminates the worker). */
export function cancelAll() {
  if (worker) { worker.terminate(); worker = null; }
  for (const p of pending.values()) p.reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' }));
  pending.clear();
}

export async function runJob(op, file, opts = {}) {
  if (canWorker) {
    const id = ++seq;
    return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); getWorker().postMessage({ id, op, file, opts }); });
  }
  const bmp = await decode(file);
  try {
    if (op === 'probe') return { width: bmp.width, height: bmp.height };
    plan(bmp.width, bmp.height, opts);
    return { ...(await process(bmp, opts)), srcWidth: bmp.width, srcHeight: bmp.height };
  } finally { bmp.close?.(); }
}
export const usingWorker = canWorker;
