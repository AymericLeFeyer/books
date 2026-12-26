// Recherche de livres : Google Books (bonnes couvertures pour les éditions françaises), Open Library en complément.
// Les deux sans clé. Les couvertures sont copiées dans la base à l'ajout : rien ne dépend d'eux ensuite.
import type { BookResult } from '../shared/types.ts';
import { GOOGLE_BOOKS_KEY } from './config.ts';

/** Sans clé, Google Books partage un quota anonyme souvent épuisé (429) : Open Library prend alors le relais. */
const gkey = () => (GOOGLE_BOOKS_KEY ? `&key=${encodeURIComponent(GOOGLE_BOOKS_KEY)}` : '');

const UA = { 'user-agent': 'books-journal/0.1 (+https://github.com/AymericLeFeyer/books)' };

async function getJson(url: string, ms = 8000): Promise<unknown> {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
}

const isbnOnly = (q: string) => { const d = q.replace(/[\s-]/g, ''); return /^(97[89])?\d{9}[\dXx]$/.test(d) ? d : null; };
const clean = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null);
const stripHtml = (s: string) => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

interface GVolume {
  id: string;
  volumeInfo?: {
    title?: string; subtitle?: string; authors?: string[]; publisher?: string; publishedDate?: string; description?: string; pageCount?: number; language?: string;
    industryIdentifiers?: { type: string; identifier: string }[]; imageLinks?: Record<string, string>;
  };
}
export function fromGoogle(v: GVolume): BookResult | null {
  const i = v.volumeInfo;
  if (!i?.title) return null;
  const ids = i.industryIdentifiers ?? [];
  const isbn = ids.find((x) => x.type === 'ISBN_13')?.identifier ?? ids.find((x) => x.type === 'ISBN_10')?.identifier ?? null;
  const img = i.imageLinks?.thumbnail ?? i.imageLinks?.smallThumbnail ?? null;
  return {
    source: 'google', sourceId: v.id, title: i.title, subtitle: clean(i.subtitle), authors: i.authors ?? [], isbn, publisher: clean(i.publisher),
    published: clean(i.publishedDate), pageCount: i.pageCount || null, description: stripHtml(i.description ?? ''), language: clean(i.language),
    // https, sans l'effet « page cornée », et une taille lisible
    coverUrl: img ? img.replace(/^http:/, 'https:').replace(/&edge=curl/, '').replace(/zoom=\d/, 'zoom=1') : null,
  };
}

interface OLDoc {
  key: string; title?: string; subtitle?: string; author_name?: string[]; cover_i?: number; first_publish_year?: number; isbn?: string[];
  number_of_pages_median?: number; publisher?: string[]; language?: string[];
}
export function fromOpenLibrary(d: OLDoc): BookResult | null {
  if (!d.title) return null;
  const isbn = d.isbn?.find((x) => x.length === 13) ?? d.isbn?.[0] ?? null;
  return {
    source: 'openlibrary', sourceId: d.key, title: d.title, subtitle: clean(d.subtitle), authors: d.author_name ?? [], isbn,
    publisher: d.publisher?.[0] ?? null, published: d.first_publish_year ? String(d.first_publish_year) : null, pageCount: d.number_of_pages_median || null,
    description: '', language: d.language?.includes('fre') ? 'fr' : (d.language?.[0] ?? null),
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : null,
  };
}

async function google(q: string): Promise<BookResult[]> {
  const isbn = isbnOnly(q);
  const query = isbn ? `isbn:${isbn}` : q;
  const j = await getJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=20&printType=books${gkey()}`) as { items?: GVolume[] };
  return (j.items ?? []).map(fromGoogle).filter((x): x is BookResult => !!x);
}
async function openLibrary(q: string): Promise<BookResult[]> {
  const isbn = isbnOnly(q);
  const fields = 'key,title,subtitle,author_name,cover_i,first_publish_year,isbn,number_of_pages_median,publisher,language';
  const j = await getJson(`https://openlibrary.org/search.json?${isbn ? `isbn=${isbn}` : `q=${encodeURIComponent(q)}`}&limit=12&fields=${fields}`) as { docs?: OLDoc[] };
  return (j.docs ?? []).map(fromOpenLibrary).filter((x): x is BookResult => !!x);
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Google d'abord (éditions françaises en tête), puis ce qu'Open Library a en plus (même titre + auteur = doublon). */
export function merge(g: BookResult[], o: BookResult[]): BookResult[] {
  const key = (b: BookResult) => `${norm(b.title)}|${norm(b.authors[0] ?? '')}`;
  const fr = (b: BookResult) => (b.language === 'fr' ? 0 : 1);
  const seen = new Set<string>(); const out: BookResult[] = [];
  for (const b of [...g].sort((a, b) => fr(a) - fr(b) || Number(!!b.coverUrl) - Number(!!a.coverUrl))) {
    const k = key(b);
    if (seen.has(k) && !b.isbn) continue;
    seen.add(k); out.push(b);
  }
  for (const b of o) { const k = key(b); if (!seen.has(k)) { seen.add(k); out.push(b); } }
  return out.slice(0, 24);
}

export async function searchBooks(q: string): Promise<BookResult[]> {
  const [g, o] = await Promise.allSettled([google(q), openLibrary(q)]);
  const gs = g.status === 'fulfilled' ? g.value : []; const os = o.status === 'fulfilled' ? o.value : [];
  if (g.status === 'rejected' && o.status === 'rejected') throw new Error(`Recherche impossible : ${(g.reason as Error).message}, ${(o.reason as Error).message}`);
  return merge(gs, os);
}

/** Le détail complet d'un résultat (Google : description entière ; Open Library : description de l'œuvre). */
export async function bookDetail(source: 'google' | 'openlibrary', id: string): Promise<BookResult> {
  if (source === 'google') {
    const r = fromGoogle(await getJson(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(id)}?${gkey().slice(1)}`) as GVolume);
    if (!r) throw new Error('Livre introuvable chez Google Books');
    return r;
  }
  if (!/^\/works\/OL\w+$/.test(id)) throw new Error('Identifiant Open Library invalide');
  const [w, s] = await Promise.all([
    getJson(`https://openlibrary.org${id}.json`) as Promise<{ title?: string; description?: string | { value: string }; covers?: number[] }>,
    getJson(`https://openlibrary.org/search.json?q=key:${encodeURIComponent(id)}&limit=1&fields=key,title,subtitle,author_name,cover_i,first_publish_year,isbn,number_of_pages_median,publisher,language`) as Promise<{ docs?: OLDoc[] }>,
  ]);
  const base = s.docs?.[0] ? fromOpenLibrary(s.docs[0]) : null;
  const desc = typeof w.description === 'string' ? w.description : w.description?.value ?? '';
  return { ...(base ?? { source: 'openlibrary', sourceId: id, title: w.title ?? 'Sans titre', subtitle: null, authors: [], isbn: null, publisher: null, published: null, pageCount: null, language: null, coverUrl: w.covers?.[0] ? `https://covers.openlibrary.org/b/id/${w.covers[0]}-L.jpg` : null }), description: desc };
}

const COVER_HOSTS = /^(books\.google\.[a-z.]+|books\.googleusercontent\.com|covers\.openlibrary\.org|archive\.org|[\w-]+\.us\.archive\.org)$/;
/** Télécharge une couverture (hôtes connus seulement) ; null si rien d'utilisable (Open Library renvoie un pixel quand il n'a rien). */
export async function fetchCover(url: string | null): Promise<{ data: Uint8Array; type: string } | null> {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !COVER_HOSTS.test(u.hostname)) return null;
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(10_000), redirect: 'follow' });
    const host = new URL(r.url).hostname;
    if (!r.ok || !COVER_HOSTS.test(host)) return null;
    const type = r.headers.get('content-type')?.split(';')[0] ?? '';
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    const data = new Uint8Array(await r.arrayBuffer());
    if (data.length < 1500 || data.length > 5e6) return null;
    return { data, type };
  } catch { return null; }
}
