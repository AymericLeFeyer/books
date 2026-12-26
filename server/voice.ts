// La voix, sur le Mac : Whisper transcrit ce qu'il raconte, Piper lit les réponses de l'IA. L'audio ne sort pas de la maison.
import { PIPER_URL, PIPER_VOICE, WHISPER_MODEL, WHISPER_URL } from './config.ts';
import { HttpError } from './http.ts';

/** Sur du silence, Whisper invente des phrases toutes faites : on les retire. */
const GHOSTS = /^(merci( d'avoir regardé| de votre attention)?[.!]?|sous-titr(es|age) (réalisés? )?par .*|thank you[.!]?|\.+|…)$/i;
export const withoutGhosts = (t: string) => (GHOSTS.test(t.trim()) ? '' : t.trim());

export async function transcribe(audioB64: string, mime: string, hint = ''): Promise<string> {
  const bytes = Buffer.from(audioB64, 'base64');
  if (!bytes.length) throw new HttpError(400, 'Enregistrement vide');
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mime || 'audio/webm' }), `chapitre.${ext}`);
  form.append('model', WHISPER_MODEL);
  form.append('language', 'fr');
  form.append('response_format', 'json');
  // le titre du livre et les mots du chapitre aident Whisper à bien écrire les noms propres
  if (hint) form.append('prompt', hint.slice(0, 600));
  let res: Response;
  try { res = await fetch(`${WHISPER_URL}/v1/audio/transcriptions`, { method: 'POST', body: form, signal: AbortSignal.timeout(180_000) }); }
  catch (e) { throw new HttpError(503, `Whisper (Mac) injoignable : ${(e as Error).message}`); }
  if (!res.ok) throw new HttpError(502, `Whisper ${res.status} : ${(await res.text()).slice(0, 200)}`);
  const body = await res.json() as { text?: string };
  return withoutGhosts(String(body.text || '').replace(/\s*\n\s*/g, ' '));
}

/** Texte → WAV (Piper). Le markdown éventuel est retiré pour ne pas lire les astérisques. */
export async function synthesize(text: string): Promise<Uint8Array> {
  const plain = text.replace(/[*_`#>]+/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 3000);
  if (!plain) throw new HttpError(400, 'Rien à lire');
  let res: Response;
  try {
    res = await fetch(`${PIPER_URL}/synthesize`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: plain, voice: PIPER_VOICE }), signal: AbortSignal.timeout(90_000),
    });
  } catch (e) { throw new HttpError(503, `Piper (Mac) injoignable : ${(e as Error).message}`); }
  if (!res.ok) throw new HttpError(502, `Piper ${res.status} : ${(await res.text()).slice(0, 200)}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function up(url: string): Promise<boolean> {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(2500) }); return r.status < 500; } catch { return false; }
}
export const whisperUp = () => up(`${WHISPER_URL}/`);
export const piperUp = () => up(`${PIPER_URL}/health`);
