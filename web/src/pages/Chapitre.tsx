// Un chapitre : il raconte (voix d'abord), le Bibliothécaire discute s'il le veut, puis la fiche (TL;DR + points clés).
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, MessageCircle, Pencil, Send, Sparkles, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { Empty, Notice, PageHeader, Panel, cx } from 'vibe-design';
import { toast } from 'sonner';
import type { ChapterDetail, Message } from '@shared/types';
import { speak, stopSpeaking, useChapter, useChapterActions, useHealth } from '@/lib/queries';
import { Recorder } from '@/components/Recorder';
import { chapterName, frDateTime } from '@/components/book';

const pref = (k: string, d: boolean) => { const v = localStorage.getItem(`books:${k}`); return v === null ? d : v === '1'; };
const setPrefKey = (k: string, v: boolean) => localStorage.setItem(`books:${k}`, v ? '1' : '0');

export function Chapitre() {
  const { id = '' } = useParams();
  const { data, error } = useChapter(id);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Empty>Chargement…</Empty>;
  return <ChapterPage key={data.id} c={data} />;
}

function ChapterPage({ c }: { c: ChapterDetail }) {
  const actions = useChapterActions(c.id);
  const { data: health } = useHealth();
  const [discuss, setDiscuss] = useState(() => pref('discuter', true));
  const [aloud, setAloud] = useState(() => pref('voix-haute', true));
  const [pending, setPending] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const count = c.logs.reduce((n, l) => n + l.messages.length, 0);
  // descendre sur les nouveaux messages, pas à l'ouverture (le micro doit rester en vue)
  const seen = useRef(count);
  useEffect(() => {
    if (count === seen.current && !pending) return;
    seen.current = count;
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [count, pending]);
  useEffect(() => () => stopSpeaking(), []);

  const send = (text: string, mode: 'voix' | 'texte') => {
    setPending(text);
    actions.say.mutate({ text, mode, reply: discuss }, {
      onSuccess: (r) => { if (r.reply && aloud) speak(r.reply.text).catch((e: Error) => toast.error(e.message)); },
      onSettled: () => setPending(null),
    });
  };
  const thinking = actions.say.isPending && discuss || actions.reply.isPending;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        kicker={<Link to={`/livres/${c.book.id}`} className="inline-flex items-center gap-1 hover:underline"><ArrowLeft size={12} /> {c.book.title}</Link>}
        title={chapterName(c)}
        right={
          <div className="flex gap-1">
            {c.prev && <Link className="btn" to={`/chapitres/${c.prev.id}`} title={chapterName(c.prev)}><ChevronLeft size={14} /></Link>}
            {c.next && <Link className="btn" to={`/chapitres/${c.next.id}`} title={chapterName(c.next)}><ChevronRight size={14} /></Link>}
          </div>
        } />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Raconter ce chapitre">
            <div className="flex flex-col items-center gap-4 py-2">
              <Recorder chapterId={c.id} onText={(t) => send(t, 'voix')} disabled={actions.say.isPending}
                label={count ? 'Continuer à raconter' : 'Raconte ce que tu as retenu'} />
              <div className="flex flex-wrap justify-center gap-2">
                <Toggle on={discuss} onClick={() => { setDiscuss(!discuss); setPrefKey('discuter', !discuss); }} icon={MessageCircle}
                  label={discuss ? 'Le Bibliothécaire répond' : 'Dictée seule'} />
                <Toggle on={aloud} onClick={() => { setAloud(!aloud); setPrefKey('voix-haute', !aloud); if (aloud) stopSpeaking(); }} icon={aloud ? Volume2 : VolumeX}
                  label={aloud ? 'Réponses à voix haute' : 'Réponses écrites'} disabled={!discuss} />
              </div>
              {health && !health.whisper && <Notice tone="warn">Whisper (sur le Mac) ne répond pas : la dictée ne marchera pas, écris plutôt.</Notice>}
            </div>
            <form className="mt-2 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { send(draft.trim(), 'texte'); setDraft(''); } }}>
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} placeholder="…ou écris"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
                className="min-h-[44px] flex-1 resize-y" aria-label="Écrire au lieu de parler" />
              <button type="submit" className="btn btn-primary h-[44px]" disabled={!draft.trim() || actions.say.isPending} aria-label="Envoyer"><Send size={14} /></button>
            </form>
          </Panel>

          <Panel title="La conversation" right={count > 0 && !discuss && !thinking && (
            <button type="button" className="btn" onClick={() => actions.reply.mutate(undefined, { onSuccess: (r) => { if (aloud) speak(r.reply.text).catch(() => {}); } })}>
              <MessageCircle size={13} /> Demander son avis
            </button>
          )}>
            {!count && !pending ? <p className="text-sm text-muted">Rien encore. Ouvre le livre, appuie sur le micro et raconte : ce que tu as appris, ce qui t’a surpris, un exemple.</p> : (
              <div className="flex flex-col gap-4">
                {c.logs.map((l) => (
                  <div key={l.id} className="flex flex-col gap-2">
                    <div className="label">{frDateTime(l.startedAt)}</div>
                    {l.messages.map((m) => <Bubble key={m.id} m={m} chapterId={c.id} />)}
                  </div>
                ))}
                {pending && <div className="self-end max-w-[85%] rounded-lg border border-hud/30 bg-hud/5 px-3 py-2 text-sm opacity-60">{pending}</div>}
                {thinking && <div className="inline-flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" /> Le Bibliothécaire réfléchit…</div>}
                <div ref={end} />
              </div>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-4">
          <Fiche c={c} />
          <ChapterSettings c={c} />
        </div>
      </div>
    </div>
  );
}

function Toggle({ on, onClick, icon: Icon, label, disabled }: { on: boolean; onClick: () => void; icon: typeof Volume2; label: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on}
      className={cx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition disabled:opacity-40', on ? 'border-hud/50 bg-hud/10 text-hud' : 'border-line text-muted hover:text-text')}>
      <Icon size={13} /> {label}
    </button>
  );
}

function Bubble({ m, chapterId }: { m: Message; chapterId: string }) {
  const { editMessage, removeMessage } = useChapterActions(chapterId);
  const [edit, setEdit] = useState<string | null>(null);
  const mine = m.role === 'moi';
  if (edit !== null) {
    return (
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); editMessage.mutate({ mid: m.id, text: edit }, { onSuccess: () => setEdit(null) }); }}>
        <textarea value={edit} onChange={(e) => setEdit(e.target.value)} rows={4} autoFocus />
        <div className="flex gap-2"><button className="btn btn-primary" type="submit">Enregistrer</button><button className="btn" type="button" onClick={() => setEdit(null)}>Annuler</button></div>
      </form>
    );
  }
  return (
    <div className={cx('group flex max-w-[85%] flex-col gap-1', mine ? 'self-end items-end' : 'self-start')}>
      <div className={cx('whitespace-pre-wrap rounded-lg border px-3 py-2 text-sm leading-relaxed', mine ? 'border-hud/30 bg-hud/5' : 'border-line bg-panel-2')}>{m.text}</div>
      <div className="flex items-center gap-2 text-[11px] text-faint">
        <span>{mine ? (m.mode === 'voix' ? 'dit' : 'écrit') : 'Bibliothécaire'} · {new Date(m.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
        <span className="flex gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
          {!mine && <button type="button" className="hover:text-text" aria-label="Relire à voix haute" onClick={() => speak(m.text).catch((e: Error) => toast.error(e.message))}><Volume2 size={12} /></button>}
          {mine && <button type="button" className="hover:text-text" aria-label="Corriger" onClick={() => setEdit(m.text)}><Pencil size={12} /></button>}
          <button type="button" className="hover:text-bad" aria-label="Supprimer" onClick={() => { if (confirm('Supprimer ce message ?')) removeMessage.mutate(m.id); }}><Trash2 size={12} /></button>
        </span>
      </div>
    </div>
  );
}

/** La fiche : TL;DR et points clés, rédigés par le Bibliothécaire à partir de tout ce qu'il a raconté ; modifiables. */
function Fiche({ c }: { c: ChapterDetail }) {
  const { summarize, update } = useChapterActions(c.id);
  const [edit, setEdit] = useState<{ tldr: string; points: string } | null>(null);
  const told = c.logs.some((l) => l.messages.some((m) => m.role === 'moi'));
  const button = (
    <button type="button" className={cx('btn', (!c.summarizedAt || c.stale) && 'btn-primary')} disabled={!told || summarize.isPending} onClick={() => summarize.mutate()}>
      {summarize.isPending ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
      {summarize.isPending ? 'Rédaction…' : c.summarizedAt ? 'Refaire' : 'Résumer'}
    </button>
  );
  return (
    <Panel title="La fiche" right={!edit && button}>
      {edit ? (
        <form className="flex flex-col gap-2" onSubmit={(e) => {
          e.preventDefault();
          update.mutate({ tldr: edit.tldr.trim(), points: edit.points.split('\n').map((p) => p.replace(/^[-•]\s*/, '').trim()).filter(Boolean) }, { onSuccess: () => setEdit(null) });
        }}>
          <label className="label" htmlFor="tldr">TL;DR</label>
          <textarea id="tldr" rows={3} value={edit.tldr} onChange={(e) => setEdit({ ...edit, tldr: e.target.value })} />
          <label className="label" htmlFor="points">Points clés (un par ligne)</label>
          <textarea id="points" rows={7} value={edit.points} onChange={(e) => setEdit({ ...edit, points: e.target.value })} />
          <div className="flex gap-2"><button className="btn btn-primary" type="submit">Enregistrer</button><button className="btn" type="button" onClick={() => setEdit(null)}>Annuler</button></div>
        </form>
      ) : !c.tldr && !c.points.length ? (
        <p className="text-sm text-muted">{told ? 'Quand tu as fini de raconter, « Résumer » rédige le TL;DR et les points clés.' : 'Raconte d’abord le chapitre.'}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {c.stale && <Notice tone="warn">Tu as raconté des choses depuis le résumé : « Refaire » pour les y mettre.</Notice>}
          <div>
            <div className="label mb-1">TL;DR</div>
            <p className="text-sm leading-relaxed">{c.tldr}</p>
          </div>
          {!!c.points.length && (
            <div>
              <div className="label mb-1">Points clés</div>
              <ul className="flex flex-col gap-1.5 text-sm leading-relaxed">
                {c.points.map((p, i) => <li key={i} className="flex gap-2"><span className="num text-hud">{i + 1}.</span><span>{p}</span></li>)}
              </ul>
            </div>
          )}
          <button type="button" className="btn self-start" onClick={() => setEdit({ tldr: c.tldr, points: c.points.join('\n') })}><Pencil size={13} /> Corriger</button>
        </div>
      )}
    </Panel>
  );
}

function ChapterSettings({ c }: { c: ChapterDetail }) {
  const { update, remove } = useChapterActions(c.id);
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ number: c.number, title: c.title, volume: c.volume ? String(c.volume) : '' });
  if (!open) return <button type="button" className="btn self-start" onClick={() => setOpen(true)}><Pencil size={13} /> Numéro, titre{c.book.kind === 'serie' ? ', tome' : ''}</button>;
  return (
    <Panel title="Le chapitre" right={<button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-text" aria-label="Fermer"><X size={14} /></button>}>
      <form className="flex flex-col gap-2" onSubmit={(e) => {
        e.preventDefault();
        update.mutate({ number: f.number.trim(), title: f.title.trim(), volume: f.volume ? Number(f.volume) : null }, { onSuccess: () => setOpen(false) });
      }}>
        <div className="flex gap-2">
          <input aria-label="Numéro" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} className="w-24" placeholder="N°" />
          {c.book.kind === 'serie' && <input aria-label="Tome" type="number" min={1} value={f.volume} onChange={(e) => setF({ ...f, volume: e.target.value })} className="w-24" placeholder="Tome" />}
        </div>
        <input aria-label="Titre" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Titre (facultatif)" />
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" type="submit">Enregistrer</button>
          <button className="btn" type="button" onClick={() => {
            if (confirm(`Supprimer ${chapterName(c)}, sa conversation et sa fiche ? C’est définitif.`)) remove.mutate(undefined, { onSuccess: () => nav(`/livres/${c.book.id}`) });
          }}><Trash2 size={13} /> Supprimer</button>
        </div>
      </form>
    </Panel>
  );
}
