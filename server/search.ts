// La recherche dans toute la base : ce qu'il a raconté et les synthèses, découpés en morceaux, avec un embedding
// (Ollama sur le Mac, bge-m3, multilingue). Si Ollama ne répond pas, la recherche se fait sur les mots.
import { EMBED_MODEL, OLLAMA_URL } from './config.ts';
import { allChunks, dequeue, getChapter, getBook, listMessages, nextQueued, queuedSince, replaceChunks, type ChunkRow, chapterLabel } from './db.ts';

type Embed = (texts: string[]) => Promise<Float32Array[]>;

async function ollamaEmbed(texts: string[]): Promise<Float32Array[]> {
  const r = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({ model: EMBED_MODEL, input: texts, keep_alive: '10m' }),
  });
  if (!r.ok) throw new Error(`Ollama embed ${r.status} : ${(await r.text()).slice(0, 160)}`);
  const j = await r.json() as { embeddings?: number[][] };
  if (!j.embeddings || j.embeddings.length !== texts.length) throw new Error('Ollama : embeddings manquants');
  return j.embeddings.map((e) => Float32Array.from(e));
}
let embedImpl: Embed = ollamaEmbed;
export const setEmbed = (fn: Embed) => { embedImpl = fn; };
export const embed = (texts: string[]) => embedImpl(texts);

export async function embeddingsUp(): Promise<boolean> {
  try { await embed(['ok']); return true; } catch { return false; }
}

/** Découpe un texte en morceaux d'environ `size` caractères, aux fins de phrases. */
export function split(text: string, size = 900): string[] {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/);
  const out: string[] = []; let cur = '';
  for (const s of sentences) {
    if (cur && cur.length + s.length > size) { out.push(cur); cur = ''; }
    cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) out.push(cur);
  return out.flatMap((c) => (c.length > size * 1.6 ? c.match(new RegExp(`.{1,${size}}(\\s|$)`, 'g')) ?? [c] : [c])).map((c) => c.trim()).filter(Boolean);
}

/** Les morceaux d'un chapitre : la synthèse, puis ce qu'il a raconté (ses messages, pas ceux de l'IA). */
export function chunksOf(chapterId: string): { kind: string; text: string }[] {
  const ch = getChapter(chapterId);
  if (!ch) return [];
  const book = getBook(ch.bookId)!;
  const head = `${book.title} — ${chapterLabel(ch.number, ch.title)}`;
  const out: { kind: string; text: string }[] = [];
  if (ch.tldr || ch.points.length) out.push({ kind: 'synthese', text: `${head}\nTL;DR : ${ch.tldr}\n${ch.points.map((p) => `- ${p}`).join('\n')}` });
  const told = listMessages(chapterId).filter((m) => m.role === 'moi').map((m) => m.text).join(' ');
  for (const part of split(told)) out.push({ kind: 'recit', text: `${head}\n${part}` });
  return out;
}

/** Refait l'index d'un chapitre ; sans embeddings (Ollama absent), les morceaux sont gardés pour la recherche par mots. */
export async function indexChapter(chapterId: string): Promise<boolean> {
  const since = queuedSince(chapterId);
  const ch = getChapter(chapterId);
  if (!ch) { dequeue(chapterId); return true; }
  const parts = chunksOf(chapterId);
  let vectors: Float32Array[] | null = null;
  try { vectors = parts.length ? await embed(parts.map((p) => p.text)) : []; } catch { vectors = null; }
  replaceChunks(chapterId, ch.bookId, parts.map((p, i) => ({ ...p, embedding: vectors?.[i] ?? null, model: vectors ? EMBED_MODEL : null })));
  if (vectors) dequeue(chapterId, since ?? undefined);
  return !!vectors;
}

let running = false;
/** Vide la file d'indexation (un chapitre à la fois) ; s'arrête au premier échec d'Ollama, reprend au prochain appel. */
export async function drainIndex(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const tried = new Set<string>();
    for (let id = nextQueued(); id && !tried.has(id); id = nextQueued()) {
      tried.add(id);
      if (!(await indexChapter(id))) break;
    }
  } finally { running = false; }
}
let timer: NodeJS.Timeout | null = null;
/** Indexation un peu après le dernier changement (plusieurs messages d'affilée = un seul passage). */
export function scheduleIndex(ms = 4000): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void drainIndex(); }, ms);
  timer.unref?.();
}

const cosine = (a: Float32Array, b: Float32Array) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]!; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};
const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3);

export interface Hit extends ChunkRow { score: number }
/** Les meilleurs morceaux pour une question : embeddings (si possible) + un petit bonus pour les mots en commun. */
export async function retrieve(question: string, k = 8): Promise<Hit[]> {
  const chunks = allChunks();
  if (!chunks.length) return [];
  let q: Float32Array | null = null;
  try { [q] = await embed([question]) as [Float32Array]; } catch { q = null; }
  const qw = new Set(words(question));
  const scored = chunks.map((c) => {
    const cw = words(c.text);
    const overlap = qw.size ? cw.filter((w) => qw.has(w)).length / Math.max(4, qw.size * 2) : 0;
    const sem = q && c.embedding && c.embedding.length === q.length ? cosine(q, c.embedding) : 0;
    return { ...c, score: (q ? sem : 0) + Math.min(0.3, overlap) };
  }).sort((a, b) => b.score - a.score);
  // pas plus de 3 morceaux d'un même chapitre : les citations restent variées
  const per = new Map<string, number>(); const out: Hit[] = [];
  for (const h of scored) {
    if (h.score <= 0.05) break;
    const n = per.get(h.chapterId) ?? 0;
    if (n >= 3) continue;
    per.set(h.chapterId, n + 1); out.push(h);
    if (out.length >= k) break;
  }
  return out;
}
