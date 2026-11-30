// Minimal ZIP reader/writer (store + deflate via CompressionStream). Browser, worker and Node 20+.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();
const toBytes = (d) => (typeof d === 'string' ? enc.encode(d) : d instanceof Uint8Array ? d : new Uint8Array(d));

async function streamBytes(bytes, stream) {
  const s = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export const deflateRaw = (b) => streamBytes(b, new CompressionStream('deflate-raw'));
export const inflateRaw = (b) => streamBytes(b, new DecompressionStream('deflate-raw'));

function dosDateTime(d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

/**
 * Build a ZIP archive.
 * @param {{name:string, data:string|Uint8Array, compress?:boolean}[]} files
 * @returns {Promise<Uint8Array>}
 */
export async function zip(files, { compress = true, date = new Date() } = {}) {
  const { time, date: dd } = dosDateTime(date);
  const locals = []; const centrals = []; let offset = 0;
  const seen = new Set();
  for (const f of files) {
    let name = f.name;
    for (let i = 2; seen.has(name.toLowerCase()); i++) name = f.name.replace(/(\.[^.]*)?$/, (ext) => ` (${i})${ext || ''}`);
    seen.add(name.toLowerCase());
    const raw = toBytes(f.data);
    const nameBytes = enc.encode(name);
    const crc = crc32(raw);
    let body = raw, method = 0;
    if ((f.compress ?? compress) && raw.length > 64) {
      const d = await deflateRaw(raw);
      if (d.length < raw.length) { body = d; method = 8; }
    }
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, method, true); lh.setUint16(10, time, true); lh.setUint16(12, dd, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, body.length, true); lh.setUint32(22, raw.length, true);
    lh.setUint16(26, nameBytes.length, true); lh.setUint16(28, 0, true);
    locals.push(new Uint8Array(lh.buffer), nameBytes, body);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, method, true); ch.setUint16(12, time, true); ch.setUint16(14, dd, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, body.length, true); ch.setUint32(24, raw.length, true);
    ch.setUint16(28, nameBytes.length, true); ch.setUint32(42, offset, true);
    centrals.push(new Uint8Array(ch.buffer), nameBytes);
    offset += 30 + nameBytes.length + body.length;
    if (offset > 0xfffffff0) throw new Error('ZIP larger than 4 GB is not supported.');
  }
  const cdSize = centrals.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}

export class ZipError extends Error {}

/** Read a ZIP archive into a Map of name -> async () => Uint8Array. */
export function unzip(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError('Not a valid ZIP-based file (it may be corrupt or password-protected).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) throw new ZipError('ZIP directory is damaged.');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (flags & 1) throw new ZipError('Encrypted files are not supported.');
    entries.set(name, async () => {
      if (dv.getUint32(lho, true) !== 0x04034b50) throw new ZipError('ZIP entry is damaged.');
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
      const data = b.subarray(start, start + csize);
      if (method === 0) return data.slice();
      if (method === 8) {
        const out = await inflateRaw(data);
        if (out.length !== usize) throw new ZipError('ZIP entry size mismatch (file may be corrupt).');
        return out;
      }
      throw new ZipError(`Unsupported ZIP compression method ${method}.`);
    });
  }
  return entries;
}
