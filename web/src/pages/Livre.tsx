// La fiche d'un livre : où j'en suis (page, chapitre, tome), les chapitres racontés avec leur TL;DR, raconter le suivant.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, BookMarked, ExternalLink, Image, Mic, Pencil, Trash2, X } from 'lucide-react';
import { Empty, PageHeader, Panel, Segmented, cx } from 'vibe-design';
import { STATUS_LABEL, type BookDetail, type Status } from '@shared/types';
import { useBook, useBookActions } from '@/lib/queries';
import { Bar, Cover, StatusBadge, chapterName, frDate, ratio, sinceDays, whereAt } from '@/components/book';

const STATUSES: Status[] = ['a_lire', 'en_cours', 'lu', 'abandonne'];

export function Livre() {
  const { id = '' } = useParams();
  const { data: b, error } = useBook(id);
  if (error) return <Empty>{error.message}</Empty>;
  if (!b) return <Empty>Chargement…</Empty>;
  return <BookPage key={b.id} b={b} />;
}

/** Le numéro du prochain chapitre à raconter : après le plus loin raconté, ou le point de lecture. */
function nextNumber(b: BookDetail): string {
  const nums = b.chapterList.filter((c) => (b.kind !== 'serie' || c.volume === b.currentVolume)).map((c) => Number(/^\d+$/.test(c.number) ? c.number : NaN)).filter(Number.isFinite);
  if (nums.length) return String(Math.max(...nums) + 1);
  return b.currentChapter && /^\d+$/.test(b.currentChapter) ? b.currentChapter : '1';
}

function BookPage({ b }: { b: BookDetail }) {
  const { update, addChapter } = useBookActions();
  const nav = useNavigate();
  const [number, setNumber] = useState(nextNumber(b));
  const [title, setTitle] = useState('');
  const where = whereAt(b);
  const r = ratio(b);
  const volumes = b.kind === 'serie' ? [...new Set(b.chapterList.map((c) => c.volume))] : [null];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker={<Link to="/livres" className="inline-flex items-center gap-1 hover:underline"><ArrowLeft size={12} /> Mes livres</Link>}
        title={b.title} right={<StatusBadge status={b.status} />} />

      <div className="grid gap-5 md:grid-cols-[200px_1fr]">
        <div className="flex flex-col gap-3">
          <Cover book={b} className="mx-auto w-36 md:w-full" />
          <div className="text-sm text-muted">
            {b.subtitle && <div className="text-text/80">{b.subtitle}</div>}
            {b.authors.join(', ')}
            <div>{[b.publisher, b.published?.slice(0, 4), b.pageCount ? `${b.pageCount} pages` : null].filter(Boolean).join(' · ')}</div>
            {b.kind === 'serie' && <div>Série{b.volumes ? ` · ${b.volumes} tomes` : ''}</div>}
            {b.startedAt && <div className="mt-1">Commencé le {frDate(b.startedAt)}{b.finishedAt ? `, fini le ${frDate(b.finishedAt)}` : ''}</div>}
          </div>
          {b.sourceId && (
            <a className="btn self-start" target="_blank" rel="noreferrer"
              href={b.source === 'google' ? `https://books.google.fr/books?id=${b.sourceId}` : `https://openlibrary.org${b.sourceId}`}>
              <ExternalLink size={13} /> {b.source === 'google' ? 'Google Books' : 'Open Library'}
            </a>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Où j’en suis" right={<span className="text-xs text-muted">dernier récit : {sinceDays(b.lastLogAt)}</span>}>
            <div className="flex flex-col gap-3">
              <Segmented label="Statut" options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} value={b.status} onChange={(s) => update.mutate({ id: b.id, status: s })} />
              {where && <div className="text-sm">{where}</div>}
              <Bar value={r} />
              <ProgressForm b={b} />
            </div>
          </Panel>

          <Panel title="Raconter un chapitre" accent="var(--hud)">
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
              e.preventDefault();
              if (!number.trim()) return;
              addChapter.mutate({ bookId: b.id, number: number.trim(), title: title.trim() }, { onSuccess: (c) => nav(`/chapitres/${c.id}`) });
            }}>
              <label className="flex flex-col gap-1"><span className="label">Chapitre</span>
                <input value={number} onChange={(e) => setNumber(e.target.value)} className="w-28" placeholder="3, IV, Prologue" /></label>
              <label className="flex min-w-48 flex-1 flex-col gap-1"><span className="label">Titre (facultatif)</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="L’IA le devinera sinon" /></label>
              <button type="submit" className="btn btn-primary h-[38px]" disabled={addChapter.isPending}><Mic size={14} /> Raconter</button>
            </form>
            {b.kind === 'serie' && <p className="mt-2 text-xs text-muted">Le chapitre est rangé dans le tome en cours ({b.currentVolume ?? 'aucun'}) : change le tome dans « Où j’en suis » d’abord.</p>}
          </Panel>

          <Panel title={`Chapitres racontés · ${b.chapterList.length}`}>
            {!b.chapterList.length ? <p className="text-sm text-muted">Aucun chapitre raconté pour l’instant.</p> : (
              <div className="flex flex-col gap-4">
                {volumes.map((v) => (
                  <div key={v ?? 'x'} className="flex flex-col gap-2">
                    {b.kind === 'serie' && <div className="label">{v ? `Tome ${v}` : 'Sans tome'}</div>}
                    {b.chapterList.filter((c) => c.volume === v).map((c) => (
                      <Link key={c.id} to={`/chapitres/${c.id}`} className="group rounded-md border border-line bg-panel-2 px-3 py-2 hover:border-hud/50">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-medium group-hover:text-hud">{chapterName(c)}</span>
                          <span className="shrink-0 text-xs text-faint">{c.messages} message{c.messages > 1 ? 's' : ''}{c.stale ? ' · résumé à refaire' : !c.summarizedAt && c.messages ? ' · pas résumé' : ''}</span>
                        </div>
                        {c.tldr && <p className="mt-1 text-sm text-muted">{c.tldr}</p>}
                      </Link>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {b.description && (
            <Panel title="Présentation">
              <p className="line-clamp-[12] whitespace-pre-line text-sm leading-relaxed text-muted">{b.description}</p>
            </Panel>
          )}
          <EditBook b={b} />
        </div>
      </div>
    </div>
  );
}

function ProgressForm({ b }: { b: BookDetail }) {
  const { progress } = useBookActions();
  const [page, setPage] = useState(b.currentPage ? String(b.currentPage) : '');
  const [chapter, setChapter] = useState(b.currentChapter ?? '');
  const [volume, setVolume] = useState(b.currentVolume ? String(b.currentVolume) : '');
  const changed = page !== (b.currentPage ? String(b.currentPage) : '') || chapter !== (b.currentChapter ?? '') || volume !== (b.currentVolume ? String(b.currentVolume) : '');
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      progress.mutate({ id: b.id, page: page ? Number(page) : null, chapter: chapter.trim() || null, ...(b.kind === 'serie' ? { volume: volume ? Number(volume) : null } : {}) });
    }}>
      {b.kind === 'serie' && (
        <label className="flex flex-col gap-1"><span className="label">Tome</span>
          <input type="number" min={1} value={volume} onChange={(e) => setVolume(e.target.value)} className="w-20" /></label>
      )}
      <label className="flex flex-col gap-1"><span className="label">Chapitre</span>
        <input value={chapter} onChange={(e) => setChapter(e.target.value)} className="w-28" /></label>
      <label className="flex flex-col gap-1"><span className="label">Page{b.pageCount ? ` / ${b.pageCount}` : ''}</span>
        <input type="number" min={0} value={page} onChange={(e) => setPage(e.target.value)} className="w-24" /></label>
      <button type="submit" className={cx('btn h-[38px]', changed && 'btn-primary')} disabled={!changed || progress.isPending}><BookMarked size={14} /> J’en suis là</button>
    </form>
  );
}

function EditBook({ b }: { b: BookDetail }) {
  const { update, remove, cover } = useBookActions();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: b.title, subtitle: b.subtitle ?? '', authors: b.authors.join(', '), pageCount: b.pageCount ? String(b.pageCount) : '', kind: b.kind, volumes: b.volumes ? String(b.volumes) : '' });
  const [coverUrl, setCoverUrl] = useState('');
  if (!open) return <button type="button" className="btn self-start" onClick={() => setOpen(true)}><Pencil size={13} /> Modifier le livre</button>;
  const upload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => cover.mutate({ id: b.id, image: String(reader.result).split(',')[1], type: file.type });
    reader.readAsDataURL(file);
  };
  return (
    <Panel title="Modifier" right={<button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-text" aria-label="Fermer"><X size={14} /></button>}>
      <form className="flex flex-col gap-2" onSubmit={(e) => {
        e.preventDefault();
        update.mutate({
          id: b.id, title: f.title.trim(), subtitle: f.subtitle.trim() || null, authors: f.authors.split(',').map((a) => a.trim()).filter(Boolean),
          pageCount: f.pageCount ? Number(f.pageCount) : null, kind: f.kind, volumes: f.volumes ? Number(f.volumes) : null,
        }, { onSuccess: () => setOpen(false) });
      }}>
        <input aria-label="Titre" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Titre" />
        <input aria-label="Sous-titre" value={f.subtitle} onChange={(e) => setF({ ...f, subtitle: e.target.value })} placeholder="Sous-titre" />
        <input aria-label="Auteurs" value={f.authors} onChange={(e) => setF({ ...f, authors: e.target.value })} placeholder="Auteurs, séparés par des virgules" />
        <div className="flex flex-wrap gap-2">
          <Segmented label="Type" options={[{ value: "livre", label: "Livre" }, { value: "serie", label: "Série" }]} value={f.kind} onChange={(k) => setF({ ...f, kind: k })} />
          <input aria-label="Pages" type="number" min={1} value={f.pageCount} onChange={(e) => setF({ ...f, pageCount: e.target.value })} placeholder="Pages" className="w-24" />
          {f.kind === 'serie' && <input aria-label="Tomes parus" type="number" min={1} value={f.volumes} onChange={(e) => setF({ ...f, volumes: e.target.value })} placeholder="Tomes" className="w-24" />}
        </div>
        <button className="btn btn-primary self-start" type="submit">Enregistrer</button>
      </form>
      <div className="mt-4 flex flex-col gap-2">
        <div className="label">Couverture</div>
        <div className="flex flex-wrap gap-2">
          <input value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="Adresse Google Books / Open Library" className="min-w-48 flex-1" />
          <button type="button" className="btn" disabled={!coverUrl} onClick={() => cover.mutate({ id: b.id, url: coverUrl })}><Image size={13} /> Prendre</button>
          <label className="btn cursor-pointer"><Image size={13} /> Envoyer une image
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file); }} /></label>
        </div>
      </div>
      <button type="button" className="btn mt-4" onClick={() => {
        if (confirm(`Supprimer « ${b.title} », ses chapitres, ses conversations et ses fiches ? C’est définitif.`)) remove.mutate(b.id, { onSuccess: () => nav('/livres') });
      }}><Trash2 size={13} /> Supprimer le livre</button>
    </Panel>
  );
}
