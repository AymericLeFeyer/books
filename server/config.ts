// Réglages, par variables d'environnement.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = (v: string | undefined, d: string) => (v ?? d).replace(/\/$/, '');

export const PORT = Number(process.env.PORT || 3330);
export const HOST = process.env.HOST || '127.0.0.1';
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
export const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'books.db');
/** Adresse publique : origine autorisée pour les écritures. */
export const PUBLIC_URL = url(process.env.PUBLIC_URL, 'https://books.lefeyer.fr');

/** Google Books (facultatif) : une clé d'API gratuite évite le quota anonyme partagé. */
export const GOOGLE_BOOKS_KEY = process.env.GOOGLE_BOOKS_KEY || '';

/** Le Mac (192.168.68.79) : Whisper (dictée), Piper (voix de l'IA), Ollama (embeddings, et IA de secours). */
export const WHISPER_URL = url(process.env.WHISPER_URL, 'http://192.168.68.79:8000');
export const WHISPER_MODEL = process.env.WHISPER_MODEL || 'whisper.cpp large-v3-turbo';
export const PIPER_URL = url(process.env.PIPER_URL, 'http://192.168.68.79:8010');
export const PIPER_VOICE = process.env.PIPER_VOICE || 'fr_FR-siwis-medium';
export const OLLAMA_URL = url(process.env.OLLAMA_URL, 'http://192.168.68.79:11434');
export const EMBED_MODEL = process.env.EMBED_MODEL || 'bge-m3';
/** Le modèle « maison » (réglé par le mode IA de Mac admin) : seulement si le QG n'est pas branché. */
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'maison';

/** Le QG AyLabs : le Bibliothécaire (Claude, par le moteur du Mac) répond, résume et cherche. */
export const QG_URL = url(process.env.QG_URL, '');
export const QG_TOKEN = process.env.QG_TOKEN || '';
/** La clé que le QG présente pour lire `/api/agent/*` (relances du Bibliothécaire). */
export const AGENT_TOKEN = process.env.AGENT_TOKEN || '';

if (DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
