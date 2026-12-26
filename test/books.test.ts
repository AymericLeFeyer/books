// Books en mémoire, avec un faux Bibliothécaire et de faux embeddings : livres, progression, chapitres, discussion,
// résumé, index, question à toute la base, route des relances.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routes, type Body } from '../server/http.ts';
import { setAsk, readJson, type AskInput } from '../server/ai.ts';
import { setEmbed, split, drainIndex, retrieve } from '../server/search.ts';
import { positionOf, insertBook } from '../server/db.ts';
import { merge, fromGoogle } from '../server/catalog.ts';
import { withoutGhosts } from '../server/voice.ts';
import { agentAuthorized } from '../server/routes.ts';
import { cleanTitle, plain } from '../server/librarian.ts';
import type { Answer, BookDetail, BookSummary, ChapterDetail, Message } from '../shared/types.ts';

async function call<T = unknown>(method: string, path: string, body: Body = {}): Promise<T> {
  const url = new URL(path, 'http://x');
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(url.pathname);
    if (m) return await r.handler({ params: { ...m.groups }, body, query: url.searchParams }) as T;
  }
  throw new Error(`pas de route ${method} ${path}`);
}

// faux embeddings : un sac de mots sur quelques thèmes, assez pour que la recherche trouve le bon chapitre
const THEMES = ['ancrage', 'confirmation', 'disponibilite', 'chiffre', 'prix', 'avis', 'souvenir', 'exemple'];
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
setEmbed(async (texts) => texts.map((t) => Float32Array.from(THEMES.map((w): number => (fold(t).includes(w) ? 1 : 0)).concat([0.01]))));

const asked: AskInput[] = [];
setAsk(async (a) => {
  asked.push(a);
  if (a.label.includes('résumé')) return '```json\n{"titre":"Le biais d\'ancrage","tldr":"Le premier chiffre entendu tire nos estimations.","points":["Un prix affiché sert d\'ancre","Même un chiffre au hasard influence"]}\n```';
  if (a.label === 'Books · question') return JSON.stringify({ reponse: 'C’est dans Les biais cognitifs, chapitre 1 [1].', sources: [1] });
  return 'Exactement, le premier chiffre sert de point de départ. Tu as un exemple dans ta vie ?';
});

test('positions de chapitres : chiffres, romains, prologue', () => {
  assert.equal(positionOf('3', 9), 3);
  assert.equal(positionOf('Chapitre 12', 9), 12);
  assert.equal(positionOf('IV', 9), 4);
  assert.equal(positionOf('Prologue', 9), 0);
  assert.equal(positionOf('Épilogue', 9), 9);
});

test('catalogue : Google en tête, doublons Open Library écartés, couverture https', () => {
  const g = fromGoogle({ id: 'g1', volumeInfo: { title: 'Les biais cognitifs', authors: ['A. Auteur'], language: 'fr', imageLinks: { thumbnail: 'http://books.google.com/books/content?id=g1&zoom=5&edge=curl' } } })!;
  assert.equal(g.coverUrl, 'https://books.google.com/books/content?id=g1&zoom=1');
  const o = { ...g, source: 'openlibrary' as const, sourceId: '/works/OL1W', title: 'Les Biais cognitifs' };
  const other = { ...o, sourceId: '/works/OL2W', title: 'Autre livre' };
  assert.deepEqual(merge([g], [o, other]).map((b) => b.sourceId), ['g1', '/works/OL2W']);
});

test('Whisper : les phrases fantômes du silence sont retirées', () => {
  assert.equal(withoutGhosts('Merci d’avoir regardé.'.replace('’', "'")), '');
  assert.equal(withoutGhosts(' Le biais de confirmation. '), 'Le biais de confirmation.');
});

test('textes de l’IA sans markdown, titres sans « Chapitre N : »', () => {
  assert.equal(cleanTitle('Chapitre 11 : *L’ancrage*'), 'L’ancrage');
  assert.equal(plain('Le biais d’ancrage (*anchoring*) et **surtout** ça'), 'Le biais d’ancrage (anchoring) et surtout ça');
  assert.equal(plain('2 * 3 = 6'), '2 * 3 = 6');
});

test('découpage et lecture du JSON de l’IA', () => {
  const parts = split('Phrase une. '.repeat(200), 300);
  assert.ok(parts.length > 5 && parts.every((p) => p.length <= 320));
  assert.deepEqual(readJson('Voici : {"a": 1} voilà'), { a: 1 });
});

test('parcours complet : livre, progression, chapitre raconté, discussion, résumé, recherche', async () => {
  const bookId = insertBook({ kind: 'livre', title: 'Les biais cognitifs', authors: ['A. Auteur'], source: 'manuel', status: 'a_lire' });
  // un chapitre raconté fait passer le livre « en cours » et avance le point de lecture
  const ch = await call<ChapterDetail>('POST', `/api/books/${bookId}/chapters`, { number: '1', title: '' });
  let book = await call<BookDetail>('GET', `/api/books/${bookId}`);
  assert.equal(book.status, 'en_cours');
  assert.equal(book.currentChapter, '1');
  assert.ok(book.startedAt);
  // même numéro = même chapitre
  const again = await call<ChapterDetail>('POST', `/api/books/${bookId}/chapters`, { number: '1' });
  assert.equal(again.id, ch.id);

  // dictée sans discussion, puis avec : le Bibliothécaire répond et reçoit toute la conversation
  await call('POST', `/api/chapters/${ch.id}/messages`, { text: 'Le biais d’ancrage : un prix affiché sert de point de départ.', mode: 'voix' });
  const r = await call<{ message: Message; reply: Message | null; replyError: string | null }>('POST', `/api/chapters/${ch.id}/messages`, { text: 'Même un chiffre au hasard influence l’estimation.', mode: 'voix', reply: true });
  assert.equal(r.reply?.role, 'ia');
  assert.equal(r.replyError, null);
  assert.match(asked.at(-1)!.prompt, /prix affiché[\s\S]*chiffre au hasard/);

  // résumé : TL;DR, points, titre repris
  let detail = await call<ChapterDetail>('POST', `/api/chapters/${ch.id}/summary`);
  assert.equal(detail.title, 'Le biais d\'ancrage');
  assert.equal(detail.points.length, 2);
  assert.equal(detail.stale, false);
  assert.equal(detail.logs.length, 1);
  assert.equal(detail.logs[0]!.messages.length, 3);
  // un nouveau message rend le résumé « à refaire »
  await call('POST', `/api/chapters/${ch.id}/messages`, { text: 'Exemple : les soldes avec le prix barré.', mode: 'texte' });
  detail = await call<ChapterDetail>('GET', `/api/chapters/${ch.id}`);
  assert.equal(detail.stale, true);

  // un deuxième chapitre, sur un autre sujet
  const ch2 = await call<ChapterDetail>('POST', `/api/books/${bookId}/chapters`, { number: '2', title: 'Confirmation' });
  await call('POST', `/api/chapters/${ch2.id}/messages`, { text: 'Le biais de confirmation : on cherche ce qui confirme notre avis.', mode: 'voix' });
  book = await call<BookDetail>('GET', `/api/books/${bookId}`);
  assert.equal(book.currentChapter, '2');
  assert.deepEqual(book.chapterList.map((c) => c.number), ['1', '2']);

  await drainIndex();
  const hits = await retrieve('le prix et l’ancrage');
  assert.equal(hits[0]!.chapterId, ch.id);

  const a = await call<Answer>('POST', '/api/ask', { question: 'C’est où déjà, le prix qui sert d’ancrage ?' });
  assert.equal(a.citations.length, 1);
  assert.equal(a.citations[0]!.chapterId, ch.id);
  assert.match(a.citations[0]!.chapter, /Chapitre 1/);
  assert.equal((await call<Answer[]>('GET', '/api/answers')).length, 1);

  // progression à la main : page
  book = await call<BookDetail>('POST', `/api/books/${bookId}/progress`, { page: 87 });
  assert.equal(book.currentPage, 87);
  assert.equal(book.progress[0]!.page, 87);

  // passer « lu » date la fin
  book = await call<BookDetail>('PATCH', `/api/books/${bookId}`, { status: 'lu' });
  assert.ok(book.finishedAt);
  assert.ok((await call<BookSummary[]>('GET', '/api/books')).some((b) => b.id === bookId && b.chapters === 2));
});

test('l’IA en panne : ce qu’il a dit est gardé, l’erreur revient', async () => {
  const bookId = insertBook({ kind: 'serie', title: 'One Piece', authors: ['Eiichirō Oda'], source: 'manuel', status: 'en_cours', volumes: 100 });
  const ch = await call<ChapterDetail>('POST', `/api/books/${bookId}/chapters`, { number: '1', volume: 3 });
  assert.equal(ch.volume, 3);
  setAsk(async () => { throw new Error('QG injoignable'); });
  const r = await call<{ message: Message; reply: Message | null; replyError: string | null }>('POST', `/api/chapters/${ch.id}/messages`, { text: 'Luffy rencontre Zoro.', reply: true });
  assert.equal(r.reply, null);
  assert.match(r.replyError!, /QG injoignable/);
  assert.equal((await call<ChapterDetail>('GET', `/api/chapters/${ch.id}`)).logs[0]!.messages.length, 1);
});

test('relances du Bibliothécaire : clé obligatoire, livres en cours', async () => {
  assert.equal(agentAuthorized('Bearer nimporte'), false); // pas de AGENT_TOKEN en test : tout est refusé
  const list = await call<{ title: string; idle: number; sleeping: boolean }[]>('GET', '/api/agent/relance?days=3');
  assert.ok(list.some((b) => b.title === 'One Piece' && b.idle === 0 && !b.sleeping));
});
