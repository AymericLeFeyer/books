// Données de l'appli : lectures et écritures (react-query).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Answer, BookDetail, BookResult, BookSummary, ChapterDetail, Health, Kind, Message, Status } from '@shared/types';
import { api } from './api';

export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: () => api<Health>('/api/health'), refetchInterval: 60_000 });
export const useBooks = () => useQuery({ queryKey: ['books'], queryFn: () => api<BookSummary[]>('/api/books') });
export const useBook = (id: string) => useQuery({ queryKey: ['book', id], queryFn: () => api<BookDetail>(`/api/books/${encodeURIComponent(id)}`) });
export const useChapter = (id: string) => useQuery({ queryKey: ['chapter', id], queryFn: () => api<ChapterDetail>(`/api/chapters/${encodeURIComponent(id)}`) });
export const useAnswers = () => useQuery({ queryKey: ['answers'], queryFn: () => api<Answer[]>('/api/answers') });
export const useCatalog = (q: string) => useQuery({
  queryKey: ['catalog', q], enabled: q.trim().length > 1, staleTime: 10 * 60_000,
  queryFn: () => api<BookResult[]>(`/api/catalog/search?q=${encodeURIComponent(q.trim())}`),
});

export function useRefresh() {
  const qc = useQueryClient();
  return () => { for (const key of ['books', 'book', 'chapter', 'health', 'answers', 'catalog']) void qc.invalidateQueries({ queryKey: [key] }); };
}
const onError = (e: Error) => toast.error(e.message);

export interface AddBook { source: 'google' | 'openlibrary' | 'manuel'; sourceId?: string; status: Status; kind?: Kind; title?: string; authors?: string[]; volumes?: number | null }
export interface BookPatch { kind?: Kind; title?: string; subtitle?: string | null; authors?: string[]; status?: Status; pageCount?: number | null; volumes?: number | null; startedAt?: string | null; finishedAt?: string | null }

export function useBookActions() {
  const refresh = useRefresh();
  const add = useMutation({ mutationFn: (b: AddBook) => api<BookDetail>('/api/books', 'POST', b), onSuccess: refresh, onError });
  const update = useMutation({ mutationFn: ({ id, ...p }: BookPatch & { id: string }) => api<BookDetail>(`/api/books/${id}`, 'PATCH', p), onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: (id: string) => api(`/api/books/${id}`, 'DELETE'), onSuccess: refresh, onError });
  const progress = useMutation({
    mutationFn: ({ id, ...p }: { id: string; page?: number | null; chapter?: string | null; volume?: number | null }) => api<BookDetail>(`/api/books/${id}/progress`, 'POST', p),
    onSuccess: refresh, onError,
  });
  const cover = useMutation({ mutationFn: ({ id, ...b }: { id: string; url?: string; image?: string; type?: string }) => api<BookDetail>(`/api/books/${id}/cover`, 'PUT', b), onSuccess: refresh, onError });
  const addChapter = useMutation({
    mutationFn: ({ bookId, ...c }: { bookId: string; number: string; title?: string; volume?: number | null }) => api<ChapterDetail>(`/api/books/${bookId}/chapters`, 'POST', c),
    onSuccess: refresh, onError,
  });
  return { add, update, remove, progress, cover, addChapter };
}

export interface Said { message: Message; reply: Message | null; replyError: string | null }
export function useChapterActions(id: string) {
  const refresh = useRefresh();
  const say = useMutation({
    mutationFn: (b: { text: string; mode: 'voix' | 'texte'; reply: boolean; newSession?: boolean }) => api<Said>(`/api/chapters/${id}/messages`, 'POST', b),
    onSuccess: (r) => { refresh(); if (r.replyError) toast.error(r.replyError); }, onError,
  });
  const reply = useMutation({ mutationFn: () => api<{ reply: Message }>(`/api/chapters/${id}/reply`, 'POST', {}), onSuccess: refresh, onError });
  const summarize = useMutation({ mutationFn: () => api<ChapterDetail>(`/api/chapters/${id}/summary`, 'POST', {}), onSuccess: refresh, onError });
  const update = useMutation({
    mutationFn: (p: { number?: string; title?: string; volume?: number | null; tldr?: string; points?: string[] }) => api<ChapterDetail>(`/api/chapters/${id}`, 'PATCH', p),
    onSuccess: refresh, onError,
  });
  const remove = useMutation({ mutationFn: () => api(`/api/chapters/${id}`, 'DELETE'), onSuccess: refresh, onError });
  const editMessage = useMutation({ mutationFn: ({ mid, text }: { mid: string; text: string }) => api<Message>(`/api/messages/${mid}`, 'PATCH', { text }), onSuccess: refresh, onError });
  const removeMessage = useMutation({ mutationFn: (mid: string) => api(`/api/messages/${mid}`, 'DELETE'), onSuccess: refresh, onError });
  return { say, reply, summarize, update, remove, editMessage, removeMessage };
}

export function useAsk() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (question: string) => api<Answer>('/api/ask', 'POST', { question }), onSuccess: refresh, onError });
}
export function useForget() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id: string) => api(`/api/answers/${id}`, 'DELETE'), onSuccess: refresh, onError });
}
export const transcribe = (audio: string, mime: string, chapterId?: string) =>
  api<{ text: string }>('/api/transcribe', 'POST', { audio, mime, chapterId }).then((r) => r.text);

/** Lit un texte avec la voix de Piper ; rend une fonction pour couper. */
let current: HTMLAudioElement | null = null;
export async function speak(text: string): Promise<void> {
  stopSpeaking();
  const r = await fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || `Piper : erreur ${r.status}`);
  const url = URL.createObjectURL(await r.blob());
  const audio = new Audio(url);
  current = audio;
  audio.onended = () => { URL.revokeObjectURL(url); if (current === audio) current = null; };
  await audio.play();
}
export function stopSpeaking() { current?.pause(); current = null; }
