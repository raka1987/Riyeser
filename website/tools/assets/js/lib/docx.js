// DOCX writer for the shared document model (same blocks as pdf.js documentToPdf).
// Uses real Heading styles, list numbering and table header rows so output is accessible.
import { zip } from './zip.js';
import { escapeXml } from './xml.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function runs(text, { bold = false, size, color, caps = false } = {}) {
  const rpr = (bold ? '<w:b/>' : '') + (caps ? '<w:caps/>' : '') + (color ? `<w:color w:val="${color}"/>` : '') + (size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : '');
  return String(text ?? '').split(/\r?\n/).map((line, i) =>
    (i ? '<w:r><w:br/></w:r>' : '') + `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`).join('');
}
const p = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;

// Riyeser document colours (the programs' printed documents): ink, muted, lines, table heading band.
const INK = '0F1D3D', MUTED = '5B6780', LINE = 'E2E6EC', BAND = 'F7F8FA';
const hex = (c) => String(c || '#102344').replace('#', '').toUpperCase();

/** The programs' document header: business on the left, the title in the accent colour on the right, a rule under both. */
function headXml(h) {
  if (!h || !(h.business || h.title || h.meta?.length)) return '';
  const acc = hex(h.accent);
  const none = '<w:top w:val="nil"/><w:left w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/>';
  const left = (h.business ? p(runs(h.business, { bold: true, size: 26 }), '<w:spacing w:after="40"/>') : '') +
    (h.lines || []).map((l) => p(runs(l, { size: 18, color: MUTED }), '<w:spacing w:after="0"/>')).join('') || p('');
  const right = (h.title ? p(runs(h.title, { bold: true, size: 40, color: acc }), '<w:jc w:val="right"/><w:spacing w:after="60"/>') : '') +
    (h.ref ? p(runs(h.ref, { bold: true, size: 22 }), '<w:jc w:val="right"/><w:spacing w:after="40"/>') : '') +
    (h.meta || []).map(([k, v]) => p(runs(k + '  ', { size: 18, color: MUTED }) + runs(v ?? '', { size: 18 }), '<w:jc w:val="right"/><w:spacing w:after="0"/>')).join('') || p('');
  const cell = (w, inner) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:tcMar><w:bottom w:w="200" w:type="dxa"/></w:tcMar></w:tcPr>${inner}</w:tc>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="9638" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${none}<w:bottom w:val="single" w:sz="12" w:space="0" w:color="${acc}"/></w:tblBorders><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid><w:gridCol w:w="5300"/><w:gridCol w:w="4338"/></w:tblGrid><w:tr>${cell(5300, left)}${cell(4338, right)}</w:tr></w:tbl>` + p('', '<w:spacing w:after="240"/>');
}

function blockXml(b) {
  switch (b.type) {
    case 'h1': return p(runs(b.text), '<w:pStyle w:val="Heading1"/>');
    case 'h2': return p(runs(b.text, b.accent ? { color: b.accent } : {}), '<w:pStyle w:val="Heading2"/>');
    case 'small': return p(runs(b.text, { size: 17, color: MUTED }));
    case 'li': return p(runs(b.text), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    case 'pagebreak': return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    case 'hr': return p('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="E2E6EC"/></w:pBdr>');
    case 'sig': return p('', '<w:spacing w:before="600"/>') + p(runs('_______________________________')) + p(runs(b.text || 'Signature', { size: 18, color: '5A6B80' }));
    case 'table': {
      const rows = b.rows || []; if (!rows.length) return '';
      const cols = Math.max(...rows.map((r) => r.length));
      const tw = 9638;
      // kv: label | value rows (muted labels, no heading). Otherwise row 1 is the heading: grey capitals on a light band.
      const widths = Array.from({ length: cols }, (_, ci) => (b.kv && cols === 2 ? (ci ? 6750 : 2888) : Math.floor(tw / cols)));
      const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
      const body = rows.map((r, ri) => { const th = ri === 0 && !b.kv; return `<w:tr>${th ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${Array.from({ length: cols }, (_, ci) =>
        `<w:tc><w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${th ? `<w:shd w:val="clear" w:color="auto" w:fill="${BAND}"/>` : ''}</w:tcPr>${p(th ? runs(r[ci] ?? '', { bold: true, size: 16, color: MUTED, caps: true }) : runs(r[ci] ?? '', b.kv && ci === 0 ? { color: MUTED } : {}), '<w:spacing w:after="0"/>')}</w:tc>`).join('')}</w:tr>`; }).join('');
      return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${tw}" w:type="dxa"/><w:tblLook w:val="04A0" w:firstRow="${b.kv ? 0 : 1}" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>${grid}${body}</w:tbl>` + p('');
    }
    default: return p(runs(b.text));
  }
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-AU"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="0F1D3D"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="0" w:after="200"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/><w:color w:val="0F1D3D"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/><w:color w:val="102344"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="E2E6EC"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="E2E6EC"/><w:right w:val="nil"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E6EC"/><w:insideV w:val="nil"/></w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

/** @returns {Promise<Uint8Array>} */
export async function documentToDocx(blocks, { title = 'Document', lang = 'en', footer = '', page = 'A4', head = null } = {}) {
  const acc = head && hex(head.accent);
  const body = headXml(head) + blocks.map((b) => blockXml(head && b.type === 'h2' ? { ...b, accent: acc } : b)).join('');
  const footerRef = footer ? '<w:footerReference w:type="default" r:id="rId3"/>' : '';
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr>${footerRef}${page === 'Letter' ? '<w:pgSz w:w="12240" w:h="15840"/>' : '<w:pgSz w:w="11906" w:h="16838"/>'}<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>${footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>' },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${footer ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}</Relationships>` },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: STYLES.replace('en-AU', escapeXml(lang)) },
    { name: 'word/numbering.xml', data: NUMBERING },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(title)}</dc:title><dc:language>${escapeXml(lang)}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>` },
    { name: 'docProps/app.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Riyeser Free Tools</Application></Properties>' },
  ];
  // Footer like the programs' documents: a thin rule, the footer text on the left, "Page X of Y" on the right.
  const fld = (code) => `<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${MUTED}"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${MUTED}"/></w:rPr><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${MUTED}"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${MUTED}"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="${MUTED}"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
  if (footer) files.push({ name: 'word/footer1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}>${p(runs(footer, { size: 16, color: MUTED }) + '<w:r><w:tab/></w:r>' + runs('Page ', { size: 16, color: MUTED }) + fld('PAGE') + runs(' of ', { size: 16, color: MUTED }) + fld('NUMPAGES'),
    `<w:pBdr><w:top w:val="single" w:sz="4" w:space="6" w:color="${LINE}"/></w:pBdr><w:tabs><w:tab w:val="right" w:pos="9638"/></w:tabs>`)}</w:ftr>` });
  return zip(files);
}
