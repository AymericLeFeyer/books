// La base SQLite : livres, progression, chapitres, séances et messages, index de recherche, questions.
// Migrations à la suite, jamais modifiées une fois publiées.
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE } from './config.ts';
import type {
  Answer, Book, BookDetail, BookSummary, Chapter, ChapterDetail, ChapterSummary, Citation, Kind, Log, Message, ProgressEvent, Role, Status,
} from '../shared/types.ts';

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const MIGRATIONS = [
  `CREATE TABLE books (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'livre', title TEXT NOT NULL, subtitle TEXT, authors TEXT NOT NULL DEFAULT '[]',
     isbn TEXT, publisher TEXT, published TEXT, page_count INTEGER, description TEXT NOT NULL DEFAULT '', language TEXT,
     source TEXT NOT NULL, source_id TEXT, cover BLOB, cover_type TEXT,
     status TEXT NOT NULL DEFAULT 'a_lire', current_page INTEGER, current_chapter TEXT, current_volume INTEGER, volumes INTEGER,
     started_at TEXT, finished_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
   );
   CREATE UNIQUE INDEX idx_books_source ON books (source, source_id) WHERE source_id IS NOT NULL;
   CREATE TABLE progress (
     id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, at TEXT NOT NULL,
     page INTEGER, chapter TEXT, volume INTEGER
   );
   CREATE INDEX idx_progress_book ON progress (book_id, at);
   CREATE TABLE chapters (
     id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE, number TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
     volume INTEGER, position REAL NOT NULL, tldr TEXT NOT NULL DEFAULT '', points TEXT NOT NULL DEFAULT '[]', summarized_at TEXT, summarized_upto INTEGER,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL
   );
   CREATE INDEX idx_chapters_book ON chapters (book_id, position);
   CREATE TABLE logs (id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE, started_at TEXT NOT NULL);
   CREATE INDEX idx_logs_chapter ON logs (chapter_id, started_at);
   CREATE TABLE messages (
     id TEXT PRIMARY KEY, log_id TEXT NOT NULL REFERENCES logs(id) ON DELETE CASCADE, chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
     role TEXT NOT NULL, mode TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL
   );
   CREATE INDEX idx_messages_chapter ON messages (chapter_id, created_at);
   -- l'index de recherche : morceaux de ce qu'il a raconté et des synthèses, avec leur embedding (Float32)
   CREATE TABLE chunks (
     id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
     kind TEXT NOT NULL, text TEXT NOT NULL, embedding BLOB, model TEXT, created_at TEXT NOT NULL
   );
   CREATE INDEX idx_chunks_chapter ON chunks (chapter_id);
   -- les chapitres dont l'index est à refaire (messages ou synthèse changés)
   CREATE TABLE index_queue (chapter_id TEXT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE, since TEXT NOT NULL);
   CREATE TABLE questions (id TEXT PRIMARY KEY, question TEXT NOT NULL, answer TEXT NOT NULL, citations TEXT NOT NULL, created_at TEXT NOT NULL);`,
];

const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
for (let i = version; i < MIGRATIONS.length; i++) {
  db.exec('BEGIN');
  try { db.exec(MIGRATIONS[i]!); db.exec(`PRAGMA user_version = ${i + 1}`); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
type Row = Record<string, unknown>;
const json = <T>(v: unknown, d: T): T => { try { return v ? JSON.parse(String(v)) as T : d; } catch { return d; } };
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ── livres ──
const BOOK_COLS = `b.id, b.kind, b.title, b.subtitle, b.authors, b.isbn, b.publisher, b.published, b.page_count, b.description, b.language,
  b.source, b.source_id, b.cover IS NOT NULL AS has_cover, b.status, b.current_page, b.current_chapter, b.current_volume, b.volumes,
  b.started_at, b.finished_at, b.created_at, b.updated_at`;

function toBook(r: Row): Book {
  return {
    id: String(r.id), kind: r.kind as Kind, title: String(r.title), subtitle: str(r.subtitle), authors: json(r.authors, []),
    isbn: str(r.isbn), publisher: str(r.publisher), published: str(r.published), pageCount: num(r.page_count),
    description: String(r.description ?? ''), language: str(r.language), source: r.source as Book['source'], sourceId: str(r.source_id),
    hasCover: !!r.has_cover, status: r.status as Status, currentPage: num(r.current_page), currentChapter: str(r.current_chapter),
    currentVolume: num(r.current_volume), volumes: num(r.volumes), startedAt: str(r.started_at), finishedAt: str(r.finished_at),
    createdAt: String(r.created_at), updatedAt: String(r.updated_at),
  };
}
const toSummary = (r: Row): BookSummary => ({ ...toBook(r), chapters: Number(r.chapter_count ?? 0), lastLogAt: str(r.last_log_at) });

const SUMMARY_SQL = `SELECT ${BOOK_COLS},
  (SELECT COUNT(*) FROM chapters c WHERE c.book_id = b.id) AS chapter_count,
  (SELECT MAX(m.created_at) FROM messages m JOIN chapters c ON c.id = m.chapter_id WHERE c.book_id = b.id AND m.role = 'moi') AS last_log_at
  FROM books b`;

export function listBooks(): BookSummary[] {
  return (db.prepare(`${SUMMARY_SQL} ORDER BY COALESCE(last_log_at, b.updated_at) DESC`).all() as Row[]).map(toSummary);
}
export function getBook(id: string): Book | null {
  const r = db.prepare(`SELECT ${BOOK_COLS} FROM books b WHERE b.id = ?`).get(id) as Row | undefined;
  return r ? toBook(r) : null;
}
export function getBookDetail(id: string): BookDetail | null {
  const r = db.prepare(`${SUMMARY_SQL} WHERE b.id = ?`).get(id) as Row | undefined;
  if (!r) return null;
  return { ...toSummary(r), chapterList: listChapters(id), progress: listProgress(id) };
}
export function findBySource(source: string, sourceId: string): string | null {
  const r = db.prepare('SELECT id FROM books WHERE source = ? AND source_id = ?').get(source, sourceId) as Row | undefined;
  return r ? String(r.id) : null;
}
export function bookIdsBySource(): Map<string, string> {
  return new Map((db.prepare('SELECT id, source, source_id FROM books WHERE source_id IS NOT NULL').all() as Row[]).map((r) => [`${r.source}:${r.source_id}`, String(r.id)]));
}

export interface NewBook {
  kind: Kind; title: string; subtitle?: string | null; authors: string[]; isbn?: string | null; publisher?: string | null; published?: string | null;
  pageCount?: number | null; description?: string; language?: string | null; source: Book['source']; sourceId?: string | null;
  status: Status; volumes?: number | null; cover?: { data: Uint8Array; type: string } | null;
}
export function insertBook(b: NewBook): string {
  const id = uid(); const t = now();
  db.prepare(`INSERT INTO books (id, kind, title, subtitle, authors, isbn, publisher, published, page_count, description, language, source, source_id,
      cover, cover_type, status, volumes, current_volume, started_at, finished_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, b.kind, b.title, b.subtitle ?? null, JSON.stringify(b.authors), b.isbn ?? null, b.publisher ?? null, b.published ?? null, b.pageCount ?? null,
    b.description ?? '', b.language ?? null, b.source, b.sourceId ?? null, b.cover?.data ?? null, b.cover?.type ?? null, b.status, b.volumes ?? null,
    b.kind === 'serie' && b.status !== 'a_lire' ? 1 : null,
    b.status === 'en_cours' || b.status === 'lu' ? t.slice(0, 10) : null, b.status === 'lu' ? t.slice(0, 10) : null, t, t,
  );
  return id;
}

export interface BookPatch {
  kind?: Kind; title?: string; subtitle?: string | null; authors?: string[]; status?: Status; pageCount?: number | null; volumes?: number | null;
  description?: string; startedAt?: string | null; finishedAt?: string | null;
}
const PATCH_COLS: Record<keyof BookPatch, string> = {
  kind: 'kind', title: 'title', subtitle: 'subtitle', authors: 'authors', status: 'status', pageCount: 'page_count', volumes: 'volumes',
  description: 'description', startedAt: 'started_at', finishedAt: 'finished_at',
};
export function updateBook(id: string, p: BookPatch): void {
  const before = getBook(id);
  if (!before) return;
  const sets: string[] = []; const vals: (string | number | null)[] = [];
  for (const [k, col] of Object.entries(PATCH_COLS) as [keyof BookPatch, string][]) {
    if (!(k in p)) continue;
    const v = p[k];
    sets.push(`${col} = ?`); vals.push(k === 'authors' ? JSON.stringify(v) : (v as string | number | null));
  }
  // passer « en cours » ou « lu » date le début et la fin s'ils manquent
  const today = now().slice(0, 10);
  if (p.status && p.status !== before.status) {
    if ((p.status === 'en_cours' || p.status === 'lu') && !before.startedAt && !('startedAt' in p)) { sets.push('started_at = ?'); vals.push(today); }
    if (p.status === 'lu' && !('finishedAt' in p)) { sets.push('finished_at = ?'); vals.push(today); }
    if (p.status === 'en_cours' && before.finishedAt && !('finishedAt' in p)) { sets.push('finished_at = NULL'); }
  }
  if (!sets.length) return;
  sets.push('updated_at = ?'); vals.push(now());
  db.prepare(`UPDATE books SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
}
export function setCover(id: string, cover: { data: Uint8Array; type: string } | null): void {
  db.prepare('UPDATE books SET cover = ?, cover_type = ?, updated_at = ? WHERE id = ?').run(cover?.data ?? null, cover?.type ?? null, now(), id);
}
export function getCover(id: string): { data: Uint8Array; type: string } | null {
  const r = db.prepare('SELECT cover, cover_type FROM books WHERE id = ? AND cover IS NOT NULL').get(id) as Row | undefined;
  return r ? { data: r.cover as Uint8Array, type: String(r.cover_type || 'image/jpeg') } : null;
}
export function deleteBook(id: string): boolean {
  return db.prepare('DELETE FROM books WHERE id = ?').run(id).changes > 0;
}

// ── progression ──
export function listProgress(bookId: string): ProgressEvent[] {
  return (db.prepare('SELECT * FROM progress WHERE book_id = ? ORDER BY at DESC LIMIT 50').all(bookId) as Row[])
    .map((r) => ({ id: String(r.id), at: String(r.at), page: num(r.page), chapter: str(r.chapter), volume: num(r.volume) }));
}
/**
 * « J'en suis là » : page, chapitre ou tome (ce qui est donné). Un livre « à lire » passe « en cours » ;
 * la dernière page d'un livre ou le dernier tome d'une série ne le fait pas passer « lu » tout seul (il le dit lui-même).
 */
export function setProgress(bookId: string, p: { page?: number | null; chapter?: string | null; volume?: number | null }): void {
  const b = getBook(bookId);
  if (!b) return;
  const sets: string[] = []; const vals: (string | number | null)[] = [];
  if ('page' in p) { sets.push('current_page = ?'); vals.push(p.page ?? null); }
  if ('chapter' in p) { sets.push('current_chapter = ?'); vals.push(p.chapter ?? null); }
  if ('volume' in p) { sets.push('current_volume = ?'); vals.push(p.volume ?? null); }
  if (!sets.length) return;
  tx(() => {
    db.prepare(`UPDATE books SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...vals, now(), bookId);
    if (b.status === 'a_lire') updateBook(bookId, { status: 'en_cours' });
    const cur = getBook(bookId)!;
    db.prepare('INSERT INTO progress (id, book_id, at, page, chapter, volume) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uid(), bookId, now(), cur.currentPage, cur.currentChapter, cur.currentVolume);
  });
}

// ── chapitres ──
const toChapter = (r: Row): Chapter => ({
  id: String(r.id), bookId: String(r.book_id), number: String(r.number), title: String(r.title ?? ''), volume: num(r.volume), position: Number(r.position),
  tldr: String(r.tldr ?? ''), points: json(r.points, []), summarizedAt: str(r.summarized_at), stale: !!r.stale, createdAt: String(r.created_at), updatedAt: String(r.updated_at),
});
const CHAPTER_SQL = `SELECT c.*,
  (SELECT COUNT(*) FROM messages m WHERE m.chapter_id = c.id) AS message_count,
  (SELECT MAX(m.created_at) FROM messages m WHERE m.chapter_id = c.id) AS last_at,
  (c.summarized_at IS NOT NULL AND EXISTS (SELECT 1 FROM messages m WHERE m.chapter_id = c.id AND m.role = 'moi' AND m.rowid > COALESCE(c.summarized_upto, 0))) AS stale
  FROM chapters c`;
const toChapterSummary = (r: Row): ChapterSummary => ({ ...toChapter(r), messages: Number(r.message_count ?? 0), lastAt: str(r.last_at) });

export function listChapters(bookId: string): ChapterSummary[] {
  return (db.prepare(`${CHAPTER_SQL} WHERE c.book_id = ? ORDER BY c.volume IS NULL, c.volume, c.position`).all(bookId) as Row[]).map(toChapterSummary);
}
export function getChapter(id: string): ChapterSummary | null {
  const r = db.prepare(`${CHAPTER_SQL} WHERE c.id = ?`).get(id) as Row | undefined;
  return r ? toChapterSummary(r) : null;
}
/** Position de tri : le nombre du numéro (« 3 », « III », « Chapitre 12 ») ; sinon après les autres. */
export function positionOf(number: string, fallback: number): number {
  const n = /\d+(?:[.,]\d+)?/.exec(number)?.[0];
  if (n) return Number(n.replace(',', '.'));
  const roman = /^\s*([ivxlcdm]+)\s*$/i.exec(number)?.[1];
  if (roman) {
    const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
    let total = 0; const s = roman.toLowerCase();
    for (let i = 0; i < s.length; i++) { const a = v[s[i]!]!; const b = v[s[i + 1]!] ?? 0; total += a < b ? -a : a; }
    return total;
  }
  if (/prologue|pr[ée]face|introduction|avant-propos/i.test(number)) return 0;
  return fallback;
}
export function createChapter(bookId: string, c: { number: string; title?: string; volume?: number | null }): string {
  const existing = db.prepare('SELECT id FROM chapters WHERE book_id = ? AND number = ? AND volume IS ?').get(bookId, c.number, c.volume ?? null) as Row | undefined;
  if (existing) return String(existing.id);
  const max = (db.prepare('SELECT MAX(position) AS m FROM chapters WHERE book_id = ?').get(bookId) as Row).m;
  const id = uid(); const t = now();
  db.prepare('INSERT INTO chapters (id, book_id, number, title, volume, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, bookId, c.number, c.title ?? '', c.volume ?? null, positionOf(c.number, Number(max ?? 0) + 1), t, t);
  return id;
}
export function updateChapter(id: string, p: { number?: string; title?: string; volume?: number | null; tldr?: string; points?: string[] }): void {
  const sets: string[] = []; const vals: (string | number | null)[] = [];
  if (p.number !== undefined) { sets.push('number = ?', 'position = ?'); vals.push(p.number, positionOf(p.number, getChapter(id)?.position ?? 0)); }
  if (p.title !== undefined) { sets.push('title = ?'); vals.push(p.title); }
  if ('volume' in p) { sets.push('volume = ?'); vals.push(p.volume ?? null); }
  if (p.tldr !== undefined) { sets.push('tldr = ?'); vals.push(p.tldr); }
  if (p.points !== undefined) { sets.push('points = ?'); vals.push(JSON.stringify(p.points)); }
  if (!sets.length) return;
  sets.push('updated_at = ?'); vals.push(now());
  db.prepare(`UPDATE chapters SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  if (p.tldr !== undefined || p.points !== undefined || p.title !== undefined) queueIndex(id);
}
export function saveSummary(id: string, s: { tldr: string; points: string[]; title?: string }): void {
  const ch = getChapter(id);
  db.prepare('UPDATE chapters SET tldr = ?, points = ?, title = CASE WHEN title = \'\' AND ? != \'\' THEN ? ELSE title END, summarized_at = ?, summarized_upto = (SELECT MAX(rowid) FROM messages WHERE chapter_id = ?), updated_at = ? WHERE id = ?')
    .run(s.tldr, JSON.stringify(s.points), s.title ?? '', s.title ?? '', now(), id, now(), id);
  if (ch) queueIndex(id);
}
export function deleteChapter(id: string): boolean {
  return db.prepare('DELETE FROM chapters WHERE id = ?').run(id).changes > 0;
}

// ── séances et messages ──
const SESSION_GAP_MS = 2 * 3600_000;
const toMessage = (r: Row): Message => ({
  id: String(r.id), chapterId: String(r.chapter_id), logId: String(r.log_id), role: r.role as Role, mode: r.mode as Message['mode'], text: String(r.text), createdAt: String(r.created_at),
});
export function listMessages(chapterId: string): Message[] {
  return (db.prepare('SELECT * FROM messages WHERE chapter_id = ? ORDER BY created_at, rowid').all(chapterId) as Row[]).map(toMessage);
}
export function listLogs(chapterId: string): Log[] {
  const logs = (db.prepare('SELECT * FROM logs WHERE chapter_id = ? ORDER BY started_at').all(chapterId) as Row[])
    .map((r): Log => ({ id: String(r.id), chapterId, startedAt: String(r.started_at), messages: [] }));
  const byId = new Map(logs.map((l) => [l.id, l]));
  for (const m of listMessages(chapterId)) byId.get(m.logId)?.messages.push(m);
  return logs.filter((l) => l.messages.length);
}
/** La séance en cours (dernier message il y a moins de 2 h), sinon une nouvelle. */
function currentLog(chapterId: string, newSession: boolean): string {
  const last = db.prepare('SELECT log_id, created_at FROM messages WHERE chapter_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(chapterId) as Row | undefined;
  if (!newSession && last && Date.now() - Date.parse(String(last.created_at)) < SESSION_GAP_MS) return String(last.log_id);
  const id = uid();
  db.prepare('INSERT INTO logs (id, chapter_id, started_at) VALUES (?, ?, ?)').run(id, chapterId, now());
  return id;
}
export function addMessage(chapterId: string, m: { role: Role; mode: Message['mode']; text: string; newSession?: boolean }): Message {
  const id = uid();
  tx(() => {
    const logId = currentLog(chapterId, !!m.newSession);
    db.prepare('INSERT INTO messages (id, log_id, chapter_id, role, mode, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, logId, chapterId, m.role, m.mode, m.text, now());
    db.prepare('UPDATE chapters SET updated_at = ? WHERE id = ?').run(now(), chapterId);
    if (m.role === 'moi') queueIndex(chapterId);
  });
  return toMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Row);
}
export function getMessage(id: string): Message | null {
  const r = db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Row | undefined;
  return r ? toMessage(r) : null;
}
export function updateMessage(id: string, text: string): void {
  const m = getMessage(id);
  db.prepare('UPDATE messages SET text = ? WHERE id = ?').run(text, id);
  if (m) queueIndex(m.chapterId);
}
export function deleteMessage(id: string): void {
  const m = getMessage(id);
  db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  if (m) { db.prepare('DELETE FROM logs WHERE id = ? AND NOT EXISTS (SELECT 1 FROM messages WHERE log_id = ?)').run(m.logId, m.logId); queueIndex(m.chapterId); }
}

export function getChapterDetail(id: string): ChapterDetail | null {
  const c = getChapter(id);
  if (!c) return null;
  const book = getBook(c.bookId)!;
  const all = listChapters(c.bookId);
  const i = all.findIndex((x) => x.id === id);
  return { ...c, book, logs: listLogs(id), prev: all[i - 1] ?? null, next: all[i + 1] ?? null };
}

// ── index de recherche ──
export function queueIndex(chapterId: string): void {
  db.prepare('INSERT INTO index_queue (chapter_id, since) VALUES (?, ?) ON CONFLICT (chapter_id) DO NOTHING').run(chapterId, now());
}
export function nextQueued(): string | null {
  const r = db.prepare('SELECT chapter_id FROM index_queue ORDER BY since LIMIT 1').get() as Row | undefined;
  return r ? String(r.chapter_id) : null;
}
export function dequeue(chapterId: string, since?: string): void {
  if (since) db.prepare('DELETE FROM index_queue WHERE chapter_id = ? AND since <= ?').run(chapterId, since);
  else db.prepare('DELETE FROM index_queue WHERE chapter_id = ?').run(chapterId);
}
export function queuedSince(chapterId: string): string | null {
  const r = db.prepare('SELECT since FROM index_queue WHERE chapter_id = ?').get(chapterId) as Row | undefined;
  return r ? String(r.since) : null;
}
export function queueAll(): number {
  return Number(db.prepare('INSERT OR IGNORE INTO index_queue (chapter_id, since) SELECT id, ? FROM chapters').run(now()).changes);
}
export function replaceChunks(chapterId: string, bookId: string, chunks: { kind: string; text: string; embedding: Float32Array | null; model: string | null }[]): void {
  tx(() => {
    db.prepare('DELETE FROM chunks WHERE chapter_id = ?').run(chapterId);
    const ins = db.prepare('INSERT INTO chunks (id, chapter_id, book_id, kind, text, embedding, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const c of chunks) ins.run(uid(), chapterId, bookId, c.kind, c.text, c.embedding ? new Uint8Array(c.embedding.buffer, c.embedding.byteOffset, c.embedding.byteLength) : null, c.model, now());
  });
}
export interface ChunkRow { id: string; chapterId: string; bookId: string; kind: string; text: string; embedding: Float32Array | null; bookTitle: string; chapter: string }
export function allChunks(): ChunkRow[] {
  return (db.prepare(`SELECT k.id, k.chapter_id, k.book_id, k.kind, k.text, k.embedding, b.title AS book_title, c.number, c.title
      FROM chunks k JOIN chapters c ON c.id = k.chapter_id JOIN books b ON b.id = k.book_id`).all() as Row[]).map((r) => {
    const e = r.embedding as Uint8Array | null;
    return {
      id: String(r.id), chapterId: String(r.chapter_id), bookId: String(r.book_id), kind: String(r.kind), text: String(r.text),
      embedding: e ? new Float32Array(e.buffer.slice(e.byteOffset, e.byteOffset + e.byteLength)) : null,
      bookTitle: String(r.book_title), chapter: chapterLabel(String(r.number), String(r.title ?? '')),
    };
  });
}
export const chapterLabel = (number: string, title: string) => {
  const n = /^\d/.test(number) || /^[ivxlcdm]+$/i.test(number) ? `Chapitre ${number}` : number;
  return title ? `${n} · ${title}` : n;
};
export function indexStats(): { indexed: number; pending: number } {
  return {
    indexed: Number((db.prepare('SELECT COUNT(*) AS n FROM chunks WHERE embedding IS NOT NULL').get() as Row).n),
    pending: Number((db.prepare('SELECT COUNT(*) AS n FROM index_queue').get() as Row).n),
  };
}

// ── questions à toute la base ──
export function saveAnswer(a: { question: string; answer: string; citations: Citation[] }): Answer {
  const id = uid(); const t = now();
  db.prepare('INSERT INTO questions (id, question, answer, citations, created_at) VALUES (?, ?, ?, ?, ?)').run(id, a.question, a.answer, JSON.stringify(a.citations), t);
  return { id, ...a, createdAt: t };
}
export function listAnswers(limit = 20): Answer[] {
  return (db.prepare('SELECT * FROM questions ORDER BY created_at DESC LIMIT ?').all(limit) as Row[])
    .map((r) => ({ id: String(r.id), question: String(r.question), answer: String(r.answer), citations: json(r.citations, []), createdAt: String(r.created_at) }));
}
export function deleteAnswer(id: string): void { db.prepare('DELETE FROM questions WHERE id = ?').run(id); }

export function counts(): { books: number; chapters: number } {
  return {
    books: Number((db.prepare('SELECT COUNT(*) AS n FROM books').get() as Row).n),
    chapters: Number((db.prepare('SELECT COUNT(*) AS n FROM chapters').get() as Row).n),
  };
}

/** Pour les relances du Bibliothécaire : les livres en cours et leur dernière activité. */
export function inProgress(): { id: string; title: string; authors: string[]; currentChapter: string | null; currentPage: number | null; currentVolume: number | null; lastActivity: string }[] {
  return listBooks().filter((b) => b.status === 'en_cours').map((b) => ({
    id: b.id, title: b.title, authors: b.authors, currentChapter: b.currentChapter, currentPage: b.currentPage, currentVolume: b.currentVolume,
    lastActivity: [b.lastLogAt, b.startedAt, b.updatedAt].filter(Boolean).sort().at(-1)!,
  }));
}
