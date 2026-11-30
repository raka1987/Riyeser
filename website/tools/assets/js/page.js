// Shell for static content pages (help, privacy, terms, accessibility).
import { mountShell } from './shell.js';
mountShell({ tool: document.body.dataset.tool || null, title: document.title });
