// OCR adapter. Riyeser does not bundle an OCR engine (language support is pending approval — spec §13).
// Engines, in order of preference:
//  1. A deploy-time plugin, enabled with <meta name="rft-ocr-plugin" content="/tools/assets/js/ocr-plugin.js"> on the Scan page, that sets window.RiyeserOCR =
//     { languages: [{code,label}], recognize(blob, lang) -> Promise<{text, confidence (0-100)|null}> }
//     (e.g. a self-hosted tesseract.js build — files must be served from your own domain).
//  2. The browser's built-in TextDetector (Shape Detection API) where available. Latin script only, no confidence.
// If neither exists, OCR is reported as unavailable and the user can type text manually.

let loaded = null;
export async function engine() {
  if (loaded) return loaded;
  const pluginUrl = globalThis.document?.querySelector('meta[name="rft-ocr-plugin"]')?.content;
  if (pluginUrl) { try { await import(new URL(pluginUrl, location.href).href); } catch (e) { console.warn('[ocr] plugin failed to load', e); } }
  if (globalThis.RiyeserOCR?.recognize) loaded = { name: 'plugin', languages: globalThis.RiyeserOCR.languages || [{ code: 'eng', label: 'English' }] };
  else if ('TextDetector' in globalThis) loaded = { name: 'browser', languages: [{ code: 'auto', label: 'Automatic (browser)' }] };
  else loaded = { name: null, languages: [] };
  return loaded;
}

export async function recognize(blob, lang) {
  const e = await engine();
  if (e.name === 'plugin') return globalThis.RiyeserOCR.recognize(blob, lang);
  if (e.name === 'browser') {
    const bmp = await createImageBitmap(blob);
    const blocks = await new globalThis.TextDetector().detect(bmp);
    bmp.close?.();
    blocks.sort((a, b) => a.boundingBox.y - b.boundingBox.y || a.boundingBox.x - b.boundingBox.x);
    return { text: blocks.map((b) => b.rawValue).join('\n'), confidence: null };
  }
  throw new Error('Text recognition is not available in this browser.');
}
