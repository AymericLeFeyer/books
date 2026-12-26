// Types partagés entre le serveur et l'interface.

/** à lire → en cours → lu (ou abandonné en route). */
export type Status = 'a_lire' | 'en_cours' | 'lu' | 'abandonne';
export const STATUS_LABEL: Record<Status, string> = { a_lire: 'À lire', en_cours: 'En cours', lu: 'Lu', abandonne: 'Abandonné' };
/** Un livre seul, ou une série (mangas, BD) dont on suit le tome en cours. */
export type Kind = 'livre' | 'serie';

export interface Book {
  id: string;
  kind: Kind;
  title: string;
  subtitle: string | null;
  authors: string[];
  isbn: string | null;
  publisher: string | null;
  published: string | null;
  pageCount: number | null;
  description: string;
  language: string | null;
  source: 'google' | 'openlibrary' | 'manuel';
  sourceId: string | null;
  hasCover: boolean;
  status: Status;
  /** où j'en suis : page, chapitre (texte libre : « 4 », « IV », « Le biais d'ancrage »), tome pour une série */
  currentPage: number | null;
  currentChapter: string | null;
  currentVolume: number | null;
  /** nombre de tomes parus (série) */
  volumes: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookSummary extends Book {
  chapters: number;
  /** dernière fois qu'il a raconté un chapitre (ISO), null si jamais */
  lastLogAt: string | null;
}

export interface Chapter {
  id: string;
  bookId: string;
  /** numéro tel qu'il le dit (« 3 », « III », « Prologue ») ; sert aussi au tri */
  number: string;
  title: string;
  volume: number | null;
  position: number;
  tldr: string;
  points: string[];
  /** quand le TL;DR a été rédigé ; null = jamais. `stale` = des messages sont arrivés depuis */
  summarizedAt: string | null;
  stale: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface ChapterSummary extends Chapter { messages: number; lastAt: string | null }

export type Role = 'moi' | 'ia';
export interface Message {
  id: string;
  chapterId: string;
  logId: string;
  role: Role;
  /** voix (transcrite par Whisper) ou texte tapé ; l'IA est toujours `texte` */
  mode: 'voix' | 'texte';
  text: string;
  createdAt: string;
}
/** Une séance : les messages d'un même moment sur un chapitre (nouvelle séance après 2 h sans rien). */
export interface Log { id: string; chapterId: string; startedAt: string; messages: Message[] }

export interface ChapterDetail extends Chapter { book: Book; logs: Log[]; prev: ChapterSummary | null; next: ChapterSummary | null }
export interface BookDetail extends BookSummary { chapterList: ChapterSummary[]; progress: ProgressEvent[] }

export interface ProgressEvent { id: string; at: string; page: number | null; chapter: string | null; volume: number | null }

/** Un résultat de recherche de livre (Google Books ou Open Library), pas encore dans la base. */
export interface BookResult {
  source: 'google' | 'openlibrary';
  sourceId: string;
  title: string;
  subtitle: string | null;
  authors: string[];
  isbn: string | null;
  publisher: string | null;
  published: string | null;
  pageCount: number | null;
  description: string;
  language: string | null;
  coverUrl: string | null;
  /** déjà dans la base */
  bookId?: string | null;
}

export interface Citation { n: number; bookId: string; bookTitle: string; chapterId: string; chapter: string; excerpt: string }
export interface Answer { id: string; question: string; answer: string; citations: Citation[]; createdAt: string }

export interface Health {
  books: number;
  chapters: number;
  /** l'IA (le Bibliothécaire du QG, ou Ollama en secours), Whisper, Piper, Ollama pour les embeddings */
  ai: 'qg' | 'ollama' | 'aucune';
  whisper: boolean;
  piper: boolean;
  embeddings: boolean;
  indexed: number;
  pendingIndex: number;
}
