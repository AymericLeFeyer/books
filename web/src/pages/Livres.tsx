// Mes livres : la bibliothèque, filtrée par statut et cherchée par titre ou auteur.
import { Link, useSearchParams } from 'react-router';
import { Plus, Search } from 'lucide-react';
import { Empty, PageHeader, Segmented } from 'vibe-design';
import { STATUS_LABEL, type Status } from '@shared/types';
import { useBooks } from '@/lib/queries';
import { Bar, Cover, ratio, whereAt } from '@/components/book';

type Filter = Status | 'tous';
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function Livres() {
  const { data: books } = useBooks();
  const [params, setParams] = useSearchParams();
  const filter = (params.get('statut') as Filter) || 'tous';
  const q = params.get('q') ?? '';
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const n = (s: Status) => books?.filter((b) => b.status === s).length ?? 0;
  const list = (books ?? []).filter((b) => (filter === 'tous' || b.status === filter) && (!q || fold(`${b.title} ${b.authors.join(' ')}`).includes(fold(q))));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="Books" title="Mes livres" right={<Link to="/ajouter" className="btn btn-primary"><Plus size={14} /> Ajouter</Link>} />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<Filter> label="Statut" value={filter} onChange={(v) => set('statut', v === 'tous' ? '' : v)}
          options={[{ value: 'tous', label: `Tous ${books?.length ?? ''}` }, ...(['en_cours', 'a_lire', 'lu', 'abandonne'] as Status[]).map((s) => ({ value: s, label: `${STATUS_LABEL[s]} ${n(s)}` }))]} />
        <div className="relative min-w-48 flex-1">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input type="search" value={q} onChange={(e) => set('q', e.target.value)} placeholder="Titre, auteur…" className="w-full pl-8" aria-label="Chercher dans mes livres" />
        </div>
      </div>
      {!books ? <Empty>Chargement…</Empty> : !list.length ? (
        <Empty>{books.length ? 'Aucun livre ne correspond.' : <>Ta bibliothèque est vide : <Link to="/ajouter" className="text-hud hover:underline">ajoute ton premier livre</Link>.</>}</Empty>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {list.map((b) => (
            <Link key={b.id} to={`/livres/${b.id}`} className="group flex flex-col gap-1.5">
              <Cover book={b} className="w-full transition group-hover:border-hud/60" />
              <Bar value={b.status === 'en_cours' ? ratio(b) : null} />
              <div className="line-clamp-2 text-sm font-medium group-hover:text-hud">{b.title}</div>
              <div className="line-clamp-1 text-xs text-muted">{b.authors.join(', ')}</div>
              {b.status === 'en_cours' && whereAt(b) && <div className="text-xs text-hud/80">{whereAt(b)}</div>}
              {b.chapters > 0 && <div className="text-xs text-faint">{b.chapters} chapitre{b.chapters > 1 ? 's' : ''} raconté{b.chapters > 1 ? 's' : ''}</div>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
