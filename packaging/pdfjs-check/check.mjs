// Open each PDF given with pdf.js, as Riyeser PDF does (desktop/src/renderer/editor.js), and say what happens.
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
for (const f of process.argv.slice(2)) {
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(f)), isEvalSupported: false }).promise;
    const p = await doc.getPage(1);
    const t = await p.getTextContent();
    console.log(`pdf.js OK   ${f}: ${doc.numPages} page(s), text: ${t.items.map((i) => i.str).join(' ').slice(0, 80)}`);
  } catch (e) {
    console.log(`pdf.js FAIL ${f}: ${e.name}: ${e.message}`);
  }
}
