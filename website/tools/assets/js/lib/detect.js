// File signature (magic number) detection. Never trusts the extension alone.
import { unzip } from './zip.js';

const startsWith = (b, sig, off = 0) => sig.every((x, i) => b[off + i] === x);
const ascii = (b, off, len) => String.fromCharCode(...b.subarray(off, off + len));

/**
 * @param {Uint8Array} head first ~4 KB of the file
 * @param {Blob} file full file (needed for ZIP inspection)
 * @returns {Promise<{kind:string, label:string, error?:string}>}
 */
export async function detect(head, file) {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return { kind: 'jpeg', label: 'JPG image' };
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'png', label: 'PNG image' };
  if (ascii(head, 0, 6) === 'GIF87a' || ascii(head, 0, 6) === 'GIF89a') return { kind: 'gif', label: 'GIF image' };
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') return { kind: 'webp', label: 'WebP image' };
  if (ascii(head, 0, 2) === 'BM' && head.length > 26) return { kind: 'bmp', label: 'BMP image' };
  if (ascii(head, 4, 4) === 'ftyp') {
    const brand = ascii(head, 8, 4);
    if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return { kind: 'heic', label: 'HEIC photo' };
    if (/^(avif|avis)$/.test(brand)) return { kind: 'avif', label: 'AVIF image' };
    return { kind: 'unsupported', label: 'Video/media file', error: 'Video and audio files are not supported.' };
  }
  if (ascii(head, 0, 5) === '%PDF-') return { kind: 'pdf', label: 'PDF', error: 'PDF conversion is not offered here. Use the free Riyeser PDF program, which converts PDFs to and from Word, Excel and images.' };
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return { kind: 'ole', label: 'Legacy Office file', error: 'Old .xls/.doc files are not supported. Open in Excel and save as .xlsx first.' };
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    try {
      const entries = unzip(new Uint8Array(await file.arrayBuffer()));
      if (entries.has('xl/workbook.xml')) return { kind: 'xlsx', label: 'Excel workbook' };
      if (entries.has('word/document.xml')) return { kind: 'docx', label: 'Word document', error: 'Word conversion is not offered here. Use the free Riyeser PDF program.' };
      return { kind: 'zip', label: 'ZIP archive', error: 'ZIP archives are not converted. Extract the files first.' };
    } catch (e) { return { kind: 'corrupt', label: 'Damaged file', error: e.message }; }
  }
  // Text formats: must be valid UTF-8 without NUL bytes.
  if (head.includes(0)) return { kind: 'binary', label: 'Unknown file', error: 'This file type is not supported.' };
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(head.length < 4096 ? head : head.subarray(0, 4093)); }
  catch { return { kind: 'text-legacy', label: 'Text (non-UTF-8)', error: 'Text files must be UTF-8. Re-save the file as "CSV UTF-8".' }; }
  const t = text.replace(/^﻿/, '').trimStart();
  if (t.startsWith('[') || t.startsWith('{')) return { kind: 'json', label: 'JSON data' };
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.tsv') || (/\t/.test(t.split('\n')[0]) && !/,/.test(t.split('\n')[0]))) return { kind: 'tsv', label: 'TSV data' };
  if (name.endsWith('.csv') || /,|;/.test(t.split('\n')[0])) return { kind: 'csv', label: 'CSV data' };
  return { kind: 'text', label: 'Plain text', error: 'Plain text files are not converted here.' };
}

/** Supported output formats per detected input kind. */
export const MATRIX = {
  jpeg: ['png', 'webp', 'jpeg'], png: ['jpeg', 'webp', 'png'], webp: ['jpeg', 'png'], gif: ['png', 'jpeg', 'webp'],
  bmp: ['png', 'jpeg', 'webp'], avif: ['jpeg', 'png', 'webp'], heic: ['jpeg', 'png', 'webp'],
  xlsx: ['csv', 'json'], csv: ['xlsx', 'json'], tsv: ['csv', 'xlsx'], json: ['csv', 'xlsx'],
};
export const OUT_LABEL = { jpeg: 'JPG', png: 'PNG', webp: 'WebP', csv: 'CSV (UTF-8)', xlsx: 'Excel (.xlsx)', json: 'JSON' };
export const IMAGE_KINDS = new Set(['jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic']);
