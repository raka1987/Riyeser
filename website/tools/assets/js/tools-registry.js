// Single source of truth for the /tools directory, sidebar and help pages.
// icon: inner SVG markup for a 24×24 stroke icon.

// HOSTED_TOOLS: Forms and Transfer need the Riyeser Tools server (server/). Set to false for a static-only site;
// scripts/export-static.mjs does this automatically when publishing to riyeser.com (GitHub Pages).
export const HOSTED_TOOLS = false;

const ALL_TOOLS = [
  { slug: 'qr', name: 'Riyeser QR', sub: 'QR Code Generator', category: 'Create', desc: 'Create QR codes for websites, menus, Wi-Fi, contacts and business cards.',
    icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4"/>' },
  { slug: 'convert', name: 'Riyeser Convert', sub: 'File Conversion', category: 'Files', desc: 'PDF to Word, Word to PDF, photos to JPG or PDF, and Excel to CSV — plus more document, photo and spreadsheet conversions.',
    icon: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>' },
  { slug: 'transfer', name: 'Riyeser Transfer', sub: 'Share Large Files', category: 'Files', hosted: true, desc: 'Send large files with a password-protected link and expiry date.',
    icon: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>' },
  { slug: 'forms', name: 'Riyeser Forms', sub: 'Online Form Builder', category: 'Business', hosted: true, desc: 'Create surveys, feedback and registration forms and collect responses.',
    icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>' },
  { slug: 'calc', name: 'Riyeser Calc', sub: 'Business Calculators', category: 'Business', desc: 'Sales tax, VAT and GST, margin, markup, discount and loan calculators. Works with any country.',
    icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 18h.01M12 18h4"/>' },
  { slug: 'notes', name: 'Riyeser Notes', sub: 'Digital Notebook', category: 'Organise', desc: 'Write notes, meeting minutes and checklists. Saved privately in your browser.',
    icon: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>' },
  { slug: 'tasks', name: 'Riyeser Tasks', sub: 'Task Management', category: 'Organise', desc: 'Plan your work with due dates, priorities, checklists and repeating tasks.',
    icon: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>' },
  { slug: 'scan', name: 'Riyeser Scan', sub: 'Document Scanner', category: 'Files', desc: 'Scan paper documents with your camera, straighten pages and export PDF.',
    icon: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>' },
  { slug: 'templates', name: 'Riyeser Templates', sub: 'Business Templates', category: 'Business', desc: 'Ready-to-use letters, office and safety templates. Fill in and download.',
    icon: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>' },
  { slug: 'image', name: 'Riyeser Image', sub: 'Image Editing Tools', category: 'Create', desc: 'Resize, crop, rotate and compress images for web, social and print.',
    icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>' },
];

export const TOOLS = ALL_TOOLS.filter((t) => HOSTED_TOOLS || !t.hosted);
export const CATEGORIES = ['All', 'Create', 'Files', 'Business', 'Organise'];
export const toolBySlug = (slug) => TOOLS.find((t) => t.slug === slug);
/** App-style icon (same artwork as riyeser.com's Programs menu): assets/img/apps/tool-<slug>.png */
export const appIcon = (slug, base, size = 44) => `<img src="${base}assets/img/apps/tool-${slug}.png" alt="" width="${size}" height="${size}" style="border-radius:${Math.round(size * 0.22)}px;display:block">`;
export const iconSvg = (inner, size = 24) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
