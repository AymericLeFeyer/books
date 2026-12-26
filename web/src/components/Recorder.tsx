// Le gros bouton micro : on parle aussi longtemps qu'on veut, on arrête, le texte arrive (Whisper sur le Mac).
// Les longues tirades sont coupées aux pauses et transcrites pendant qu'on parle : à l'arrêt, il ne reste que la fin.
// Clavier : Espace pour commencer et finir (hors champ de texte), Échap pour annuler.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, X } from 'lucide-react';
import { cx } from 'vibe-design';
import { toast } from 'sonner';
import { useVoiceRecorder, type Recording } from '@/lib/useVoiceRecorder';
import { transcribe } from '@/lib/queries';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Recorder({ onText, chapterId, disabled, label = 'Raconter', size = 'lg' }: {
  onText: (text: string) => void; chapterId?: string; disabled?: boolean; label?: string; size?: 'lg' | 'sm';
}) {
  // morceaux transcrits dans l'ordre, même si Whisper répond dans le désordre
  const parts = useRef<Promise<string>[]>([]);
  const [busy, setBusy] = useState(false);
  const onSegment = useCallback((seg: Recording) => {
    parts.current.push(transcribe(seg.audio, seg.mime, chapterId).catch((e: Error) => { toast.error(e.message); return ''; }));
  }, [chapterId]);
  const rec = useVoiceRecorder(onSegment);

  const start = useCallback(() => { parts.current = []; void rec.start(); }, [rec]);
  const stop = useCallback(async () => {
    setBusy(true);
    try {
      const last = await rec.stop();
      if (last) parts.current.push(transcribe(last.audio, last.mime, chapterId).catch((e: Error) => { toast.error(e.message); return ''; }));
      const text = (await Promise.all(parts.current)).filter(Boolean).join(' ').trim();
      parts.current = [];
      if (text) onText(text); else toast.message('Rien entendu : vérifie le micro.');
    } finally { setBusy(false); }
  }, [rec, chapterId, onText]);
  const cancel = useCallback(() => { parts.current = []; rec.cancel(); }, [rec]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.code === 'Space' && !disabled && !busy) { e.preventDefault(); if (rec.recording) void stop(); else start(); }
      if (e.code === 'Escape' && rec.recording) cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rec.recording, disabled, busy, start, stop, cancel]);

  if (!rec.supported) return <p className="text-sm text-muted">Ce navigateur n’a pas accès au micro (il faut https) : écris plutôt.</p>;
  const big = size === 'lg';
  return (
    <div className={cx('flex items-center gap-4', big ? 'flex-col' : 'flex-row')}>
      <button type="button" disabled={disabled || busy} onClick={() => (rec.recording ? void stop() : start())}
        aria-label={rec.recording ? 'Arrêter et envoyer' : label}
        className={cx('relative flex shrink-0 items-center justify-center rounded-full border-2 transition disabled:opacity-50',
          big ? 'h-24 w-24' : 'h-12 w-12',
          rec.recording ? 'border-bad bg-bad/15 text-bad' : 'border-hud/60 bg-hud/10 text-hud hover:bg-hud/20')}>
        {rec.recording && <span className="absolute inset-0 rounded-full border-2 border-bad/60" style={{ transform: `scale(${1 + rec.level * 0.35})`, transition: 'transform 80ms' }} />}
        {busy ? <Loader2 size={big ? 34 : 20} className="animate-spin" /> : rec.recording ? <Square size={big ? 30 : 18} /> : <Mic size={big ? 38 : 22} />}
      </button>
      <div className={cx('text-sm', big ? 'text-center' : '')}>
        {busy ? <span className="text-muted">Transcription…</span>
          : rec.recording ? (
            <span className="inline-flex items-center gap-2">
              <span className="num text-bad">{clock(rec.seconds)}</span>
              <span className="text-muted">je t’écoute · Espace pour finir</span>
              <button type="button" onClick={cancel} className="rounded p-1 text-muted hover:text-text" aria-label="Annuler"><X size={14} /></button>
            </span>
          ) : label ? <span className="text-muted">{label} <span className="text-faint">· Espace</span></span> : null}
        {rec.recording && rec.mic && <div className="mt-0.5 text-xs text-faint">{rec.mic}</div>}
        {rec.error && <div className="mt-1 text-xs text-bad">{rec.error}</div>}
      </div>
    </div>
  );
}
