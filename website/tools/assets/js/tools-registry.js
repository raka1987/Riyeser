// Single source of truth for the /tools directory, sidebar and help pages.
// icon: inner SVG markup for a 24×24 stroke icon. color: the program window's top edge when installed (like Bookings' pink).

// HOSTED_TOOLS: Forms and Transfer need the Riyeser Tools server (server/). Set to false for a static-only site;
// scripts/export-static.mjs does this automatically when publishing to riyeser.com (GitHub Pages).
export const HOSTED_TOOLS = false;

const ALL_TOOLS = [
  { slug: 'qr', color: '#334155', name: 'Riyeser QR', sub: 'QR Code Generator', category: 'Create', desc: 'Create QR codes for websites, menus, Wi-Fi, contacts and business cards.',
    icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4"/>' },
  { slug: 'pdf', color: '#dc2626', name: 'Riyeser PDF', sub: 'PDF Viewer', category: 'Files', desc: 'Open and read PDFs: zoom, rotate, find text, copy words, print and save a copy. Nothing is uploaded.',
    icon: '<path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h6.8l4.7 4.7v4.3"/><path d="M14 3v5h5M6 4.5v16A1.5 1.5 0 0 0 7.5 22H10"/><path d="M11.5 18c1.2-2.2 3-3.4 5-3.4s3.8 1.2 5 3.4c-1.2 2.2-3 3.4-5 3.4s-3.8-1.2-5-3.4z"/><circle cx="16.5" cy="18" r="1.2"/>' },
  { slug: 'convert', color: '#0f766e', name: 'Riyeser Convert', sub: 'File Conversion', category: 'Files', desc: 'PDF to Word, Word to PDF, photos to JPG or PDF, and Excel to CSV — plus more document, photo and spreadsheet conversions.',
    icon: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>' },
  { slug: 'transfer', color: '#0b5cff', name: 'Riyeser Transfer', sub: 'Share Large Files', category: 'Files', hosted: true, desc: 'Send large files with a password-protected link and expiry date.',
    icon: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>' },
  { slug: 'forms', color: '#0b5cff', name: 'Riyeser Forms', sub: 'Online Form Builder', category: 'Business', hosted: true, desc: 'Create surveys, feedback and registration forms and collect responses.',
    icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>' },
  { slug: 'calc', color: '#2563eb', name: 'Riyeser Calc', sub: 'Business Calculators', category: 'Business', desc: 'Sales tax, VAT and GST, margin, markup, discount and loan calculators. Works with any country.',
    icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 18h.01M12 18h4"/>' },
  { slug: 'notes', color: '#c2703d', name: 'Riyeser Notes', sub: 'Digital Notebook', category: 'Organise', desc: 'Write notes, meeting minutes and checklists. Saved privately in your browser.',
    icon: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>' },
  { slug: 'tasks', color: '#059669', name: 'Riyeser Tasks', sub: 'Task Management', category: 'Organise', desc: 'Plan your work with due dates, priorities, checklists and repeating tasks.',
    icon: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>' },
  { slug: 'scan', color: '#0284c7', name: 'Riyeser Scan', sub: 'Document Scanner', category: 'Files', desc: 'Scan paper documents with your camera, straighten pages and export PDF.',
    icon: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>' },
  { slug: 'templates', color: '#6d28d9', name: 'Riyeser Templates', sub: 'Business Templates', category: 'Business', desc: 'Ready-to-use letters, office and safety templates. Fill in and download.',
    icon: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>' },
  { slug: 'image', color: '#8b5cf6', name: 'Riyeser Image', sub: 'Image Editing Tools', category: 'Create', desc: 'Resize, crop, rotate and compress images for web, social and print.',
    icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>' },
];

// A short run-down shown on each tool's page: what it does, then how to use it in three steps.
export const HOW_TO = {
  qr: { what: 'Makes a QR code that people scan with their phone camera to open your website, menu, Wi-Fi, contact details and more.',
    steps: ['Choose what the QR code is for, such as a website, Wi-Fi or a contact', 'Type the details, and pick colours or add your logo if you like', 'Download it as PNG, SVG or JPG and put it on signs, menus, cards or flyers'] },
  convert: { what: 'Changes a file from one type to another — PDF to Word, Word to PDF, photos to JPG or PDF, Excel to CSV and more. Files stay on your device.',
    steps: ['Pick “Convert from” and “Convert to”, or tap one of the popular choices', 'Add your files — drag them in or choose them', 'Press Convert, then download the new files'] },
  pdf: { what: 'A free PDF viewer: open a PDF on this device to read it, zoom, rotate, search the words, copy text, print it or save a copy. To sign, fill in or edit PDFs, use Riyeser PDF Plus for Windows.',
    steps: ['Press Open PDF, or drop a PDF onto the page', 'Scroll or use the arrows to change page; zoom with + and −', 'Type in Find in PDF to jump to each match, then print or save a copy'] },
  calc: { what: 'Quick business sums: add or remove sales tax, VAT or GST, work out margin and markup, discounts, percentage change and loan repayments.',
    steps: ['Choose a calculator from the list', 'Enter your amounts — for tax, type your rate or pick your country for a suggested rate', 'Press Calculate, then copy or print the result'] },
  notes: { what: 'A private notebook for notes, meeting minutes and checklists. Notes save by themselves on this device — nothing is uploaded.',
    steps: ['Press New note and start typing — it saves as you go', 'Find notes again with search, or pin the ones you use most', 'Download a backup now and then to keep a copy or move to another device'] },
  tasks: { what: 'A simple to-do list for work: due dates, priorities, checklists and tasks that repeat daily, weekly or monthly.',
    steps: ['Type a task and press Add — set a due date, priority or repeat if needed', 'Tick tasks off when done; repeating tasks come back by themselves', 'Use Today and Upcoming to see what’s next, and Export to keep a copy'] },
  scan: { what: 'Turns paper into a neat PDF using your phone or computer camera — straightens and crops each page for you.',
    steps: ['Take a photo of each page, or upload photos you already have', 'Drag the corners to fit the page, and reorder or rotate pages', 'Press Export scan to download a PDF'] },
  templates: { what: 'Ready-made business letters, office forms and safety templates you can fill in and download.',
    steps: ['Search or browse for the template you need', 'Fill in the boxes — the preview updates as you type', 'Download it as Word or PDF, or get a blank copy to fill in later'] },
  image: { what: 'Resize, crop, rotate, compress and change the format of photos for websites, social media and print.',
    steps: ['Upload an image or drag it in', 'Choose what to do — resize, crop, rotate or compress — and check the preview', 'Download the finished image'] },
};

export const TOOLS = ALL_TOOLS.filter((t) => HOSTED_TOOLS || !t.hosted);
export const CATEGORIES = ['All', 'Create', 'Files', 'Business', 'Organise'];
export const toolBySlug = (slug) => TOOLS.find((t) => t.slug === slug);
/** App-style icon (same artwork as riyeser.com's Programs menu): assets/img/apps/tool-<slug>.png */
export const appIcon = (slug, base, size = 44) => `<img src="${base}assets/img/apps/tool-${slug}.png" alt="" width="${size}" height="${size}" style="border-radius:${Math.round(size * 0.22)}px;display:block">`;
export const iconSvg = (inner, size = 24) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
