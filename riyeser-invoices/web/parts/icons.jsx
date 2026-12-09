// Riyeser Invoices - line icons (drawn for Riyeser; 24x24, stroke).
const P = {
  home: <><path d="M3 11 12 4l9 7v9H5z" /><path d="M10 20v-5h4v5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" /></>,
  receipt: <><path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z" /><path d="M9 7.5h6M9 10.5h6M9 13.5h4" /></>,
  repeat: <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7" />,
  box: <path d="M12 3 3 7.5 12 12l9-4.5zM3 7.5v9L12 21l9-4.5v-9M12 12v9" />,
  cart: <><path d="M3 4h2l2.5 11h11L21 7H6.5" /><circle cx="9" cy="19.5" r="1.3" /><circle cx="17" cy="19.5" r="1.3" /></>,
  truck: <><rect x="2" y="7" width="12" height="10" rx="1" /><path d="M14 10h4l3 3v4h-7" /><circle cx="6" cy="18.5" r="1.5" /><circle cx="17" cy="18.5" r="1.5" /></>,
  wallet: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M16 12.5h2M3 9h15" /></>,
  bank: <path d="M3 10 12 4l9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  book: <path d="M2 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H2zM22 5h-7a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h8z" />,
  calc: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  gear: <><path d="M19.13 10.03 L21.49 10.55 L21.49 13.45 L19.13 13.97 L18.44 15.65 L19.73 17.69 L17.69 19.73 L15.65 18.44 L13.97 19.13 L13.45 21.49 L10.55 21.49 L10.03 19.13 L8.35 18.44 L6.31 19.73 L4.27 17.69 L5.56 15.65 L4.87 13.97 L2.51 13.45 L2.51 10.55 L4.87 10.03 L5.56 8.35 L4.27 6.31 L6.31 4.27 L8.35 5.56 L10.03 4.87 L10.55 2.51 L13.45 2.51 L13.97 4.87 L15.65 5.56 L17.69 4.27 L19.73 6.31 L18.44 8.35Z" /><circle cx="12" cy="12" r="3.1" /></>,
  winmin: <path d="M5 12h14" />,
  winmax: <rect x="5" y="5" width="14" height="14" rx="1" />,
  winrestore: <><rect x="5" y="8" width="11" height="11" rx="1" /><path d="M8 8V5h11v11h-3" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  bell: <path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  left: <path d="m15 6-6 6 6 6" />,
  pencil: <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3" />,
  print: <><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3" /><rect x="7" y="14" width="10" height="7" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
  ban: <><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></>,
  undo: <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />,
  check: <path d="m5 12 5 5 9-10" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  money: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 9.5v5M18 9.5v5" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  out: <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9" />,
  send: <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />,
  shield: <><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  panel: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 10l-2 2 2 2" /></>,
  columns: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 4v16" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  upload: <path d="M12 20V9M7 14l5-5 5 5M5 4h14" />,
  file: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5" /></>,
  tag: <><path d="M3 12V3h9l9 9-9 9z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
};
export default function Icon({ name, size = 18, className = '', title }) {
  return (
    <svg className={`ic ${className}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      {P[name] || P.info}
    </svg>
  );
}
