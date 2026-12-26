// L'API : livres, progression, chapitres, discussion, voix, recherche ; et la route du Bibliothécaire (relances).
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { route, parse, fields, notFound, bad, Raw, HttpError } from './http.ts';
import {
  addMessage, bookIdsBySource, counts, createChapter, deleteAnswer, deleteBook, deleteChapter, deleteMessage, findBySource, getBook, getBookDetail, getChapter,
  getChapterDetail, getCover, getMessage, inProgress, indexStats, insertBook, listAnswers, listBooks, queueAll, saveAnswer, setCover, setProgress, updateBook,
  updateChapter, updateMessage, chapterLabel,
} from './db.ts';
import { bookDetail, fetchCover, searchBooks } from './catalog.ts';
import { piperUp, synthesize, transcribe, whisperUp } from './voice.ts';
import { aiMode } from './ai.ts';
import { answer, reply, summarize } from './librarian.ts';
import { drainIndex, embeddingsUp, scheduleIndex } from './search.ts';
import { AGENT_TOKEN } from './config.ts';
import type { Health, Message } from '../shared/types.ts';

const id = z.string().min(1);
const status = z.enum(['a_lire', 'en_cours', 'lu', 'abandonne']);
const kind = z.enum(['livre', 'serie']);
const count = z.number().int().min(0).max(100_000).nullable();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ').nullable();
const text = (max: number) => z.string().trim().max(max);

// Les sondes du Mac : gardées 30 s (la barre latérale les demande souvent).
let probe: { at: number; whisper: boolean; piper: boolean; embeddings: boolean } | null = null;
async function probes() {
  if (probe && Date.now() - probe.at < 30_000) return probe;
  const [whisper, piper, embeddings] = await Promise.all([whisperUp(), piperUp(), embeddingsUp()]);
  probe = { at: Date.now(), whisper, piper, embeddings };
  if (embeddings) scheduleIndex(500);
  return probe;
}

route('GET', '/api/health', async (): Promise<Health> => {
  const p = await probes(); const s = indexStats();
  return { ...counts(), ai: aiMode(), whisper: p.whisper, piper: p.piper, embeddings: p.embeddings, indexed: s.indexed, pendingIndex: s.pending };
});

// ── livres ──
route('GET', '/api/books', () => listBooks());
route('GET', '/api/books/:id', ({ params }) => getBookDetail(params.id!) ?? (() => { throw notFound(); })());

route('GET', '/api/catalog/search', async ({ query }) => {
  const q = (query.get('q') ?? '').trim();
  if (q.length < 2) return [];
  const known = bookIdsBySource();
  return (await searchBooks(q)).map((r) => ({ ...r, bookId: known.get(`${r.source}:${r.sourceId}`) ?? null }));
});

/** Couverture d'un résultat de recherche, relayée (hôtes connus seulement : voir fetchCover) : la page n'appelle que Books. */
route('GET', '/api/catalog/cover', async ({ query }) => {
  const c = await fetchCover(query.get('url'));
  if (!c) throw notFound();
  return new Raw(c.type, c.data, { 'cache-control': 'public, max-age=86400' });
});

/** Ajout depuis Google Books / Open Library (`source` + `sourceId`), ou à la main (`title`, `authors`). */
route('POST', '/api/books', async ({ body }) => {
  const b = parse(z.object({
    source: z.enum(['google', 'openlibrary', 'manuel']).default('manuel'),
    sourceId: z.string().max(200).nullable().optional(),
    status: status.default('a_lire'),
    kind: kind.optional(),
    volumes: count.optional(),
    title: text(300).optional(),
    authors: z.array(text(200)).max(10).optional(),
    pageCount: count.optional(),
  }), body);
  if (b.source !== 'manuel') {
    if (!b.sourceId) throw bad('sourceId manquant');
    const existing = findBySource(b.source, b.sourceId);
    if (existing) return getBookDetail(existing);
    const r = await bookDetail(b.source, b.sourceId).catch((e: Error) => { throw new HttpError(502, e.message); });
    // un manga, une BD : « Tome 3 » ou « Vol. 3 » dans le titre → une série
    const looksSerie = /\b(tome|vol\.?|volume)\s*\d+/i.test(`${r.title} ${r.subtitle ?? ''}`);
    const newId = insertBook({
      kind: b.kind ?? (looksSerie ? 'serie' : 'livre'), title: r.title, subtitle: r.subtitle, authors: r.authors, isbn: r.isbn, publisher: r.publisher,
      published: r.published, pageCount: r.pageCount, description: r.description, language: r.language, source: b.source, sourceId: b.sourceId,
      status: b.status, volumes: b.volumes ?? null, cover: await fetchCover(r.coverUrl),
    });
    return getBookDetail(newId);
  }
  if (!b.title) throw bad('Titre manquant');
  const newId = insertBook({ kind: b.kind ?? 'livre', title: b.title, authors: b.authors ?? [], pageCount: b.pageCount ?? null, source: 'manuel', status: b.status, volumes: b.volumes ?? null });
  return getBookDetail(newId);
});

route('PATCH', '/api/books/:id', ({ params, body }) => {
  if (!getBook(params.id!)) throw notFound();
  updateBook(params.id!, fields({
    kind, title: text(300).min(1), subtitle: text(300).nullable(), authors: z.array(text(200)).max(10), status, pageCount: count, volumes: count,
    description: text(20_000), startedAt: day, finishedAt: day,
  }, body, true));
  return getBookDetail(params.id!);
});
route('DELETE', '/api/books/:id', ({ params }) => { if (!deleteBook(params.id!)) throw notFound(); return { ok: true }; });

route('GET', '/api/books/:id/cover', ({ params }) => {
  const c = getCover(params.id!);
  if (!c) throw notFound();
  return new Raw(c.type, c.data, { 'cache-control': 'public, max-age=86400' });
});
/** Changer la couverture : une autre adresse (Google Books, Open Library) ou une image envoyée (base64). */
route('PUT', '/api/books/:id/cover', async ({ params, body }) => {
  if (!getBook(params.id!)) throw notFound();
  const b = parse(z.object({ url: z.string().url().optional(), image: z.string().max(7_000_000).optional(), type: z.string().optional() }), body);
  if (b.image) {
    const type = b.type ?? 'image/jpeg';
    if (!/^image\/(jpeg|png|webp)$/.test(type)) throw bad('Image JPEG, PNG ou WebP attendue');
    setCover(params.id!, { data: new Uint8Array(Buffer.from(b.image, 'base64')), type });
  } else {
    const c = await fetchCover(b.url ?? null);
    if (!c) throw bad('Image introuvable à cette adresse');
    setCover(params.id!, c);
  }
  return getBookDetail(params.id!);
});

route('POST', '/api/books/:id/progress', ({ params, body }) => {
  if (!getBook(params.id!)) throw notFound();
  setProgress(params.id!, fields({ page: count, chapter: text(120).nullable().transform((v) => v || null), volume: count }, body, true));
  return getBookDetail(params.id!);
});

// ── chapitres ──
route('POST', '/api/books/:id/chapters', ({ params, body }) => {
  const book = getBook(params.id!);
  if (!book) throw notFound();
  const c = parse(z.object({ number: text(60).min(1, 'Numéro du chapitre manquant'), title: text(200).default(''), volume: count.optional() }), body);
  const cid = createChapter(book.id, { number: c.number, title: c.title, volume: c.volume ?? (book.kind === 'serie' ? book.currentVolume : null) });
  // raconter un chapitre plus loin que le point de lecture le fait avancer
  const ch = getChapter(cid)!;
  const curPos = book.currentChapter ? Number(/\d+/.exec(book.currentChapter)?.[0] ?? NaN) : NaN;
  if (book.status === 'a_lire' || !book.currentChapter || (Number.isFinite(curPos) && ch.position > curPos && (ch.volume ?? null) === (book.currentVolume ?? null))) {
    setProgress(book.id, { chapter: ch.number });
  }
  return getChapterDetail(cid);
});
route('GET', '/api/chapters/:id', ({ params }) => getChapterDetail(params.id!) ?? (() => { throw notFound(); })());
route('PATCH', '/api/chapters/:id', ({ params, body }) => {
  if (!getChapter(params.id!)) throw notFound();
  updateChapter(params.id!, fields({ number: text(60).min(1), title: text(200), volume: count, tldr: text(4000), points: z.array(text(600)).max(20) }, body, true));
  scheduleIndex();
  return getChapterDetail(params.id!);
});
route('DELETE', '/api/chapters/:id', ({ params }) => { if (!deleteChapter(params.id!)) throw notFound(); return { ok: true }; });

/**
 * Il raconte (voix transcrite ou texte). `reply` : le Bibliothécaire répond (discussion). Si l'IA échoue, ce qu'il a dit
 * est gardé quand même et l'erreur revient dans `replyError`.
 */
route('POST', '/api/chapters/:id/messages', async ({ params, body }) => {
  if (!getChapter(params.id!)) throw notFound();
  const b = parse(z.object({ text: text(30_000).min(1, 'Message vide'), mode: z.enum(['voix', 'texte']).default('texte'), reply: z.boolean().default(false), newSession: z.boolean().default(false) }), body);
  const message = addMessage(params.id!, { role: 'moi', mode: b.mode, text: b.text, newSession: b.newSession });
  scheduleIndex();
  let answerMsg: Message | null = null; let replyError: string | null = null;
  if (b.reply) {
    try { answerMsg = addMessage(params.id!, { role: 'ia', mode: 'texte', text: await reply(params.id!) }); }
    catch (e) { replyError = (e as Error).message; }
  }
  return { message, reply: answerMsg, replyError };
});
/** Faire répondre le Bibliothécaire maintenant (après plusieurs dictées sans discussion, ou après une erreur). */
route('POST', '/api/chapters/:id/reply', async ({ params }) => {
  if (!getChapter(params.id!)) throw notFound();
  return { reply: addMessage(params.id!, { role: 'ia', mode: 'texte', text: await reply(params.id!) }) };
});
route('POST', '/api/chapters/:id/summary', async ({ params }) => {
  if (!getChapter(params.id!)) throw notFound();
  await summarize(params.id!);
  scheduleIndex(500);
  return getChapterDetail(params.id!);
});
route('PATCH', '/api/messages/:id', ({ params, body }) => {
  if (!getMessage(params.id!)) throw notFound();
  updateMessage(params.id!, parse(z.object({ text: text(30_000).min(1) }), body).text);
  scheduleIndex();
  return getMessage(params.id!);
});
route('DELETE', '/api/messages/:id', ({ params }) => { if (!getMessage(params.id!)) throw notFound(); deleteMessage(params.id!); scheduleIndex(); return { ok: true }; });

// ── voix ──
route('POST', '/api/transcribe', async ({ body }) => {
  const b = parse(z.object({ audio: z.string().min(1).max(14_000_000), mime: z.string().max(80).default('audio/webm'), chapterId: id.optional() }), body);
  let hint = '';
  if (b.chapterId) {
    const ch = getChapter(b.chapterId);
    const book = ch ? getBook(ch.bookId) : null;
    if (ch && book) hint = `${book.title}, ${book.authors.join(', ')}. ${chapterLabel(ch.number, ch.title)}. ${ch.points.join(' ')}`;
  }
  return { text: await transcribe(b.audio, b.mime, hint) };
});
route('POST', '/api/tts', async ({ body }) => new Raw('audio/wav', await synthesize(parse(z.object({ text: text(3000).min(1) }), body).text), { 'cache-control': 'no-store' }));

// ── questions à toute la base ──
route('POST', '/api/ask', async ({ body }) => {
  const question = parse(z.object({ question: text(1000).min(3, 'Pose une vraie question') }), body).question;
  return saveAnswer({ question, ...(await answer(question)) });
});
route('GET', '/api/answers', () => listAnswers());
route('DELETE', '/api/answers/:id', ({ params }) => { deleteAnswer(params.id!); return { ok: true }; });
route('POST', '/api/index/rebuild', async () => { const queued = queueAll(); void drainIndex(); return { queued }; });

// ── le Bibliothécaire du QG (clé AGENT_TOKEN en Bearer) ──
export function agentAuthorized(header: string | undefined): boolean {
  if (!AGENT_TOKEN) return false;
  const got = Buffer.from((header ?? '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(AGENT_TOKEN);
  return got.length === want.length && timingSafeEqual(got, want);
}
/** Les livres en cours, leur point de lecture et leur dernière activité : le Bibliothécaire relance ceux qui dorment. */
route('GET', '/api/agent/relance', ({ query }) => {
  const days = Math.max(1, Math.min(60, Number(query.get('days') || 3)));
  const today = Date.now();
  return inProgress().map((b) => ({ ...b, idle: Math.floor((today - Date.parse(b.lastActivity)) / 86_400_000) })).map((b) => ({ ...b, sleeping: b.idle >= days }));
});
