// L'IA : le Bibliothécaire du QG AyLabs (Claude, par le moteur du Mac : POST <QG>/api/agent/bibliothecaire).
// Sans QG branché (en local), le modèle « maison » d'Ollama répond à sa place. Les tests remplacent `ask` (setAsk).
import { OLLAMA_MODEL, OLLAMA_URL, QG_TOKEN, QG_URL } from './config.ts';
import { HttpError } from './http.ts';

export interface AskInput { system: string; prompt: string; schema?: Record<string, unknown>; label: string }
type Ask = (a: AskInput) => Promise<string>;

export const aiMode = (): 'qg' | 'ollama' => (QG_URL && QG_TOKEN ? 'qg' : 'ollama');

async function viaQg(a: AskInput): Promise<string> {
  let r: Response;
  try {
    r = await fetch(`${QG_URL}/api/agent/bibliothecaire`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${QG_TOKEN}` },
      body: JSON.stringify(a), signal: AbortSignal.timeout(6 * 60_000),
    });
  } catch (e) { throw new HttpError(503, `Le Bibliothécaire (QG) ne répond pas : ${(e as Error).message}`); }
  const j = await r.json().catch(() => ({})) as { text?: string; error?: string };
  if (!r.ok) throw new HttpError(502, `Le Bibliothécaire : ${j.error ?? `erreur ${r.status}`}`);
  return String(j.text ?? '');
}

async function viaOllama(a: AskInput): Promise<string> {
  let r: Response;
  try {
    r = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(5 * 60_000),
      body: JSON.stringify({ model: OLLAMA_MODEL, stream: false, think: false, format: a.schema, messages: [{ role: 'system', content: a.system }, { role: 'user', content: a.prompt }] }),
    });
  } catch (e) { throw new HttpError(503, `Ollama (Mac) injoignable : ${(e as Error).message}`); }
  if (!r.ok) throw new HttpError(502, `Ollama ${r.status} : ${(await r.text()).slice(0, 200)}`);
  return String(((await r.json()) as { message?: { content?: string } }).message?.content ?? '');
}

let impl: Ask = (a) => (aiMode() === 'qg' ? viaQg(a) : viaOllama(a));
export const setAsk = (fn: Ask) => { impl = fn; };
export const ask = (a: AskInput) => impl(a);

/** Une réponse JSON (Claude peut l'entourer de ```json, ou d'une phrase) : le premier objet trouvé. */
export function readJson<T>(text: string): T {
  const t = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  try { return JSON.parse(t) as T; } catch { /* on cherche l'objet */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)) as T; } catch { /* rien */ } }
  throw new HttpError(502, 'Réponse de l’IA illisible');
}
