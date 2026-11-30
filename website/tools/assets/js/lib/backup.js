// Validation for Notes / Tasks backup files. Pure functions (unit-tested in Node).

export class BackupError extends Error {}
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;

const isStr = (v, max = 1e7) => typeof v === 'string' && v.length <= max;
const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const ID_RE = /^[\w@.:-]{1,120}$/;

/**
 * Validate and normalise a Notes backup. Returns { notebooks, notes } with only known fields.
 * HTML is NOT sanitised here — callers must sanitise in the browser before storing.
 */
export function validateNotesBackup(text) {
  if (typeof text !== 'string') throw new BackupError('Backup must be a text file.');
  if (text.length > MAX_BACKUP_BYTES) throw new BackupError('Backup file is too large (25 MB limit).');
  let d;
  try { d = JSON.parse(text); } catch { throw new BackupError('This is not a valid backup file (JSON could not be read).'); }
  if (!d || d.app !== 'riyeser-notes') throw new BackupError('This file is not a Riyeser Notes backup.');
  if (d.schema_version !== 1) throw new BackupError(`Backup version ${d.schema_version} is not supported by this version of Notes.`);
  if (!Array.isArray(d.notes) || !Array.isArray(d.notebooks ?? [])) throw new BackupError('Backup is missing its notes list.');
  if (d.notes.length > 20000) throw new BackupError('Backup has too many notes.');
  const notebooks = (d.notebooks || []).filter((b) => b && ID_RE.test(b.id) && isStr(b.name, 200)).map((b) => ({ id: b.id, name: b.name.trim() || 'Notebook' }));
  const bookIds = new Set(notebooks.map((b) => b.id));
  const notes = [];
  let skipped = 0;
  for (const n of d.notes) {
    if (!n || !ID_RE.test(n.id) || !isStr(n.title ?? '', 500) || !isStr(n.html ?? '', 5_000_000)) { skipped++; continue; }
    notes.push({
      id: n.id,
      title: (n.title || '').slice(0, 200),
      html: n.html || '',
      notebookId: bookIds.has(n.notebookId) ? n.notebookId : null,
      favourite: n.favourite === true,
      createdAt: isIso(n.createdAt) ? n.createdAt : new Date().toISOString(),
      updatedAt: isIso(n.updatedAt) ? n.updatedAt : new Date().toISOString(),
      deletedAt: isIso(n.deletedAt) ? n.deletedAt : null,
    });
  }
  return { notebooks, notes, skipped };
}

export function validateTasksBackup(text) {
  if (typeof text !== 'string' || text.length > MAX_BACKUP_BYTES) throw new BackupError('Backup file is too large or unreadable.');
  let d;
  try { d = JSON.parse(text); } catch { throw new BackupError('This is not a valid backup file (JSON could not be read).'); }
  if (!d || d.app !== 'riyeser-tasks') throw new BackupError('This file is not a Riyeser Tasks backup.');
  if (d.schema_version !== 1) throw new BackupError(`Backup version ${d.schema_version} is not supported.`);
  if (!Array.isArray(d.tasks)) throw new BackupError('Backup is missing its task list.');
  const tasks = []; let skipped = 0;
  for (const t of d.tasks) {
    if (!t || !ID_RE.test(t.id) || !isStr(t.title, 500) || !t.title.trim()) { skipped++; continue; }
    tasks.push({
      id: t.id, title: t.title.slice(0, 300), notes: isStr(t.notes ?? '', 20000) ? (t.notes || '') : '',
      due: t.due && /^\d{4}-\d{2}-\d{2}$/.test(t.due.date) ? { date: t.due.date, time: /^\d{2}:\d{2}$/.test(t.due.time || '') ? t.due.time : null, tz: isStr(t.due.tz, 64) ? t.due.tz : 'UTC' } : null,
      priority: ['high', 'medium', 'low', 'none'].includes(t.priority) ? t.priority : 'none',
      checklist: Array.isArray(t.checklist) ? t.checklist.filter((c) => c && isStr(c.text, 500)).slice(0, 200).map((c) => ({ id: isStr(c.id, 64) ? c.id : String(Math.random()).slice(2), text: c.text, done: c.done === true })) : [],
      recurrence: t.recurrence && typeof t.recurrence === 'object' ? t.recurrence : null,
      seriesId: isStr(t.seriesId ?? '', 120) ? t.seriesId || null : null,
      completedAt: isIso(t.completedAt) ? t.completedAt : null,
      createdAt: isIso(t.createdAt) ? t.createdAt : new Date().toISOString(),
      remind: t.remind === true,
    });
  }
  return { tasks, skipped };
}
