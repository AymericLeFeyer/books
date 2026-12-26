// Ajouter un livre : recherche (titre, auteur ou ISBN) dans Google Books et Open Library, ou à la main.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Search, X } from 'lucide-react';
import { Empty, Notice, PageHeader, Panel, Segmented } from 'vibe-design';
import { STATUS_LABEL, type BookResult, type Kind, type Status } from '@shared/types';
import { useBookActions, useCatalog } from '@/lib/queries';
import { CoverPlaceholder } from '@/components/book';

const STATUSES: Status[] = ['en_cours', 'a_lire', 'lu'];

export function Ajouter() {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [pick, setPick] = useState<BookResult | null>(null);
  const [manual, setManual] = useState(false);
  const search = useCatalog(debounced);
  useEffect(() => { const t = window.setTimeout(() => setDebounced(query), 350); return () => window.clearTimeout(t); }, [query]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="Books" title="Ajouter un livre" right={<button type="button" className="btn" onClick={() => { setManual(true); setPick(null); }}>À la main</button>} />
      <Panel>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Titre, auteur ou ISBN…"
            aria-label="Chercher un livre" className="h-11 w-full pr-9 pl-9" />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Effacer" className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted hover:text-text"><X size={14} /></button>}
        </div>
        <p className="mt-2 text-xs text-faint">Astuce : l’ISBN (au dos, sous le code-barres) trouve l’édition exacte.</p>
      </Panel>

      {(pick || manual) && <AddForm result={pick} onClose={() => { setPick(null); setManual(false); }} />}

      {debounced.trim().length > 1 && (
        search.isLoading ? <Empty>Recherche…</Empty>
          : search.error ? <Notice tone="warn">{search.error.message}</Notice>
            : !search.data?.length ? <Empty>Rien trouvé pour « {debounced.trim()} ». Essaie l’ISBN, ou ajoute-le à la main.</Empty>
              : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
                  {search.data.map((r) => (
                    <button type="button" key={`${r.source}:${r.sourceId}`} onClick={() => { setPick(r); setManual(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                      className="group flex flex-col gap-1.5 text-left">
                      {r.coverUrl
                        ? <img src={`/api/catalog/cover?url=${encodeURIComponent(r.coverUrl)}`} alt="" loading="lazy" className="aspect-[2/3] w-full rounded-md border border-line bg-panel-2 object-cover group-hover:border-hud/60"
                            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                        : <CoverPlaceholder title={r.title} className="w-full" />}
                      <div className="line-clamp-2 text-sm font-medium group-hover:text-hud">{r.title}</div>
                      <div className="line-clamp-1 text-xs text-muted">{r.authors.join(', ')}</div>
                      <div className="text-[11px] text-faint">{[r.published?.slice(0, 4), r.language, r.source === 'google' ? 'Google' : 'Open Library'].filter(Boolean).join(' · ')}</div>
                      {r.bookId && <div className="text-[11px] text-good">déjà dans tes livres</div>}
                    </button>
                  ))}
                </div>
              )
      )}
    </div>
  );
}

function AddForm({ result, onClose }: { result: BookResult | null; onClose: () => void }) {
  const { add } = useBookActions();
  const nav = useNavigate();
  const [status, setStatus] = useState<Status>('en_cours');
  const guessSerie = !!result && /\b(tome|vol\.?|volume)\s*\d+/i.test(`${result.title} ${result.subtitle ?? ''}`);
  const [kind, setKind] = useState<Kind>(guessSerie ? 'serie' : 'livre');
  const [title, setTitle] = useState('');
  const [authors, setAuthors] = useState('');
  const [volumes, setVolumes] = useState('');
  if (result?.bookId) {
    return <Notice action={<Link to={`/livres/${result.bookId}`} className="btn btn-primary">Ouvrir</Link>}>« {result.title} » est déjà dans tes livres.</Notice>;
  }
  return (
    <Panel title={result ? result.title : 'Ajouter à la main'} accent="var(--hud)" right={<button type="button" onClick={onClose} className="text-muted hover:text-text" aria-label="Fermer"><X size={14} /></button>}>
      <form className="flex flex-col gap-3" onSubmit={(e) => {
        e.preventDefault();
        add.mutate(result
          ? { source: result.source, sourceId: result.sourceId, status, kind, volumes: volumes ? Number(volumes) : null }
          : { source: 'manuel', title: title.trim(), authors: authors.split(',').map((a) => a.trim()).filter(Boolean), status, kind, volumes: volumes ? Number(volumes) : null },
        { onSuccess: (b) => nav(`/livres/${b.id}`) });
      }}>
        {result ? (
          <div className="text-sm text-muted">
            {result.authors.join(', ')}{result.published ? ` · ${result.published.slice(0, 4)}` : ''}{result.pageCount ? ` · ${result.pageCount} pages` : ''}
            {result.description && <p className="mt-2 line-clamp-4">{result.description}</p>}
          </div>
        ) : (
          <>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre" aria-label="Titre" autoFocus />
            <input value={authors} onChange={(e) => setAuthors(e.target.value)} placeholder="Auteurs, séparés par des virgules" aria-label="Auteurs" />
          </>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Statut" options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} value={status} onChange={setStatus} />
          <Segmented label="Type" options={[{ value: "livre", label: "Livre" }, { value: "serie", label: "Série (manga, BD)" }]} value={kind} onChange={setKind} />
          {kind === 'serie' && <input type="number" min={1} value={volumes} onChange={(e) => setVolumes(e.target.value)} placeholder="Tomes parus" className="w-32" aria-label="Tomes parus" />}
        </div>
        <button type="submit" className="btn btn-primary self-start" disabled={add.isPending || (!result && !title.trim())}>{add.isPending ? 'Ajout…' : 'Ajouter'}</button>
      </form>
    </Panel>
  );
}
