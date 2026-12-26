// Ce que Books demande au Bibliothécaire : discuter d'un chapitre, le résumer, répondre à une question sur toute la base.
import { ask, readJson } from './ai.ts';
import { chapterLabel, getBook, getChapter, listChapters, listMessages, saveSummary } from './db.ts';
import { HttpError } from './http.ts';
import { retrieve } from './search.ts';
import type { Book, Citation, ChapterSummary } from '../shared/types.ts';

/** Sans markdown (*, **, _) : le texte est affiché tel quel et lu à voix haute. */
export const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|[\s(«])[*_]([^*_\n]+?)[*_](?=[\s).,;:!?»]|$)/g, '$1$2').replace(/^#+\s*/gm, '').trim();
/** Un titre deviné sans « Chapitre 11 : » devant. */
export const cleanTitle = (t: string) => plain(t).replace(/^(chapitre|chap\.?)\s*[\divxlcdm]+\s*[:.\-–—]\s*/i, '').replace(/^[«"]\s*|\s*[»"]$/g, '').trim();

const bookLine = (b: Book) => `« ${b.title}${b.subtitle ? ` : ${b.subtitle}` : ''} »${b.authors.length ? ` de ${b.authors.join(', ')}` : ''}`;

/** Les chapitres déjà résumés avant celui-ci (contexte de lecture), du plus proche au plus loin, bornés. */
function earlier(ch: ChapterSummary): string {
  const all = listChapters(ch.bookId).filter((c) => c.id !== ch.id && c.tldr && (c.volume ?? 0) * 1e4 + c.position < (ch.volume ?? 0) * 1e4 + ch.position);
  const lines = all.slice(-8).map((c) => `- ${chapterLabel(c.number, c.title)} : ${c.tldr}`);
  return lines.length ? `\n\nCe qu'il a retenu des chapitres précédents :\n${lines.join('\n')}` : '';
}

const transcript = (chapterId: string) =>
  listMessages(chapterId).map((m) => `${m.role === 'moi' ? 'Aymeric' : 'Toi'} : ${m.text}`).join('\n');

/** Discussion : il raconte, le Bibliothécaire relance (court, à l'oral : la réponse est lue par Piper). */
export async function reply(chapterId: string): Promise<string> {
  const ch = getChapter(chapterId);
  if (!ch) throw new HttpError(404, 'Chapitre introuvable');
  const book = getBook(ch.bookId)!;
  const system = `Aymeric lit ${bookLine(book)}. Il te raconte, souvent à la voix (transcrit par Whisper, il peut y avoir des fautes de transcription), ce qu'il a retenu de ${chapterLabel(ch.number, ch.title)}${ch.volume ? ` (tome ${ch.volume})` : ''}.
Ton rôle : l'aider à ancrer ce qu'il a appris, comme un ami qui a lu le livre.
- Réponds en 2 à 4 phrases, en français parlé, sans markdown ni listes : ta réponse est lue à voix haute.
- Reformule l'idée clé en une phrase, ajoute une précision ou un exemple concret s'il en manque un, corrige gentiment s'il se trompe sur le livre (dis-le si tu n'es pas sûr de ce que dit ce livre précis).
- Termine par UNE question qui le fait creuser ou relier à sa vie (travail, YouTube, domotique…), sauf s'il dit qu'il a fini.
- Tutoie-le. Ne résume pas tout le chapitre à sa place.`;
  const prompt = `Livre : ${bookLine(book)}${book.description ? `\nPrésentation de l'éditeur : ${book.description.slice(0, 1200)}` : ''}${earlier(ch)}\n\nLa conversation sur ce chapitre :\n${transcript(chapterId)}\n\nTa réponse :`;
  const text = plain(await ask({ system, prompt, label: `Books · ${book.title} · ${chapterLabel(ch.number, ch.title)}` }));
  if (!text) throw new HttpError(502, 'Le Bibliothécaire n’a rien répondu');
  return text;
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    titre: { type: 'string', description: 'titre court du chapitre s’il le donne ou s’il se déduit, sinon chaîne vide' },
    tldr: { type: 'string', description: '1 à 2 phrases' },
    points: { type: 'array', items: { type: 'string' }, description: '3 à 7 points clés, une phrase chacun' },
  },
  required: ['titre', 'tldr', 'points'],
};

/** TL;DR et points clés d'un chapitre, à partir de tout ce qu'il en a dit (et des relances). */
export async function summarize(chapterId: string): Promise<void> {
  const ch = getChapter(chapterId);
  if (!ch) throw new HttpError(404, 'Chapitre introuvable');
  const msgs = listMessages(chapterId);
  if (!msgs.some((m) => m.role === 'moi')) throw new HttpError(400, 'Raconte d’abord quelque chose sur ce chapitre');
  const book = getBook(ch.bookId)!;
  const system = `Tu rédiges la fiche de lecture d'un chapitre pour la base de connaissances d'Aymeric, à partir de ce qu'il en a raconté (transcription de sa voix, avec tes relances).
- Ce qui compte, c'est ce qu'IL a retenu et compris : n'invente pas de contenu du livre qu'il n'a pas évoqué. Une précision donnée dans la discussion et qu'il a acceptée peut y figurer.
- Corrige les fautes de transcription évidentes (noms propres, termes techniques).
- TL;DR : 1 à 2 phrases. Points clés : 3 à 7, une phrase chacun, concrets (un exemple, un nom de biais, un chiffre…), dans l'ordre du chapitre.
- Français, phrases complètes, sans « Aymeric pense que » : écris les idées directement.`;
  const prompt = `Livre : ${bookLine(book)}\nChapitre : ${chapterLabel(ch.number, ch.title)}${ch.volume ? ` (tome ${ch.volume})` : ''}\n\n${transcript(chapterId)}`;
  const out = readJson<{ titre?: string; tldr?: string; points?: unknown[] }>(
    await ask({ system, prompt, schema: SUMMARY_SCHEMA, label: `Books · résumé · ${book.title} · ${chapterLabel(ch.number, ch.title)}` }),
  );
  const tldr = plain(String(out.tldr ?? ''));
  const points = (out.points ?? []).map((p) => plain(String(p))).filter(Boolean).slice(0, 10);
  if (!tldr) throw new HttpError(502, 'Résumé vide');
  saveSummary(chapterId, { tldr, points, title: cleanTitle(String(out.titre ?? '')).slice(0, 120) });
}

const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    reponse: { type: 'string', description: 'la réponse, 1 à 5 phrases, avec les numéros des sources entre crochets, ex. [2]' },
    sources: { type: 'array', items: { type: 'integer' }, description: 'les numéros des sources utilisées' },
  },
  required: ['reponse', 'sources'],
};

/** Une question à toute la base : les passages les plus proches, puis le Bibliothécaire répond en citant livre et chapitre. */
export async function answer(question: string): Promise<{ answer: string; citations: Citation[] }> {
  const hits = await retrieve(question, 10);
  if (!hits.length) return { answer: 'Je ne trouve rien là-dessus dans tes livres pour l’instant : raconte d’abord quelques chapitres.', citations: [] };
  // une source = un chapitre (ses passages les plus proches, dans l'ordre de pertinence)
  const groups: { bookId: string; bookTitle: string; chapterId: string; chapter: string; parts: string[] }[] = [];
  for (const h of hits) {
    const body = h.text.split('\n').slice(1).join('\n') || h.text;
    const g = groups.find((x) => x.chapterId === h.chapterId);
    if (g) g.parts.push(body); else groups.push({ bookId: h.bookId, bookTitle: h.bookTitle, chapterId: h.chapterId, chapter: h.chapter, parts: [body] });
  }
  const sources = groups.slice(0, 6).map((g, i) => `[${i + 1}] ${g.bookTitle} — ${g.chapter}\n${g.parts.join('\n…\n')}`).join('\n\n');
  const system = `Tu réponds à Aymeric sur ce qu'il a lu, uniquement à partir de SES notes de lecture ci-dessous (numérotées).
- Dis dans quel livre et quel chapitre c'est, avec les numéros entre crochets [n].
- Si les notes ne répondent pas à la question, dis-le franchement (tu peux dire ce qui s'en approche le plus).
- Court : 1 à 5 phrases, en français, tutoiement.`;
  const out = readJson<{ reponse?: string; sources?: unknown[] }>(
    await ask({ system, prompt: `Ses notes :\n\n${sources}\n\nSa question : ${question}`, schema: ANSWER_SCHEMA, label: 'Books · question' }),
  );
  const max = Math.min(groups.length, 6);
  const used = new Set((out.sources ?? []).map(Number).filter((n) => n >= 1 && n <= max));
  for (const m of String(out.reponse ?? '').matchAll(/\[(\d+)\]/g)) { const n = Number(m[1]); if (n >= 1 && n <= max) used.add(n); }
  const citations: Citation[] = [...used].sort((a, b) => a - b).map((n) => {
    const g = groups[n - 1]!;
    return { n, bookId: g.bookId, bookTitle: g.bookTitle, chapterId: g.chapterId, chapter: g.chapter, excerpt: g.parts[0]!.replace(/\s+/g, ' ').slice(0, 280) };
  });
  return { answer: plain(String(out.reponse ?? '')) || 'Pas de réponse.', citations };
}
