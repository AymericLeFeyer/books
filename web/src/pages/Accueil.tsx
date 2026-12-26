// L'accueil : demander à toute la base (« c'est dans quel livre déjà ? »), à l'écrit ou à la voix ;
// les livres en cours, avec le bouton pour raconter le chapitre suivant ; les dernières questions.
import { useState } from 'react';
import { Link } from 'react-router';
import { BookOpen, Loader2, Mic, Plus, Search, Trash2 } from 'lucide-react';
import { Empty, Notice, PageHeader, Panel } from 'vibe-design';
import type { Answer } from '@shared/types';
import { useAnswers, useAsk, useBooks, useForget, useHealth } from '@/lib/queries';
import { Recorder } from '@/components/Recorder';
import { Bar, Cover, ratio, sinceDays, whereAt } from '@/components/book';

export function Accueil() {
  const { data: books } = useBooks();
  const { data: answers } = useAnswers();
  const { data: health } = useHealth();
  const ask = useAsk();
  const [q, setQ] = useState('');
  const [last, setLast] = useState<Answer | null>(null);
  const reading = (books ?? []).filter((b) => b.status === 'en_cours');
  const submit = (question: string) => {
    if (question.trim().length < 3) return;
    setQ(question);
    ask.mutate(question.trim(), { onSuccess: (a) => { setLast(a); setQ(''); } });
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="Books" title="Ce que j’ai lu" />

      <Panel title="Demander à mes livres" accent="var(--hud)">
        <form className="flex items-center gap-3" onSubmit={(e) => { e.preventDefault(); submit(q); }}>
          <div className="relative flex-1">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="C’est dans quel livre déjà, le truc sur… ?" className="h-11 w-full pl-9" aria-label="Question à toute la base" />
          </div>
          <button type="submit" className="btn btn-primary h-11" disabled={ask.isPending || q.trim().length < 3}>{ask.isPending ? <Loader2 size={14} className="animate-spin" /> : 'Demander'}</button>
          <Recorder size="sm" label="" onText={submit} disabled={ask.isPending} />
        </form>
        {health && !health.embeddings && <div className="mt-2"><Notice tone="warn">Ollama (embeddings) ne répond pas : la recherche se fait seulement sur les mots.</Notice></div>}
        {ask.isPending && <p className="mt-3 inline-flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" /> Le Bibliothécaire fouille tes notes…</p>}
        {last && !ask.isPending && <div className="mt-4"><AnswerCard a={last} /></div>}
      </Panel>

      <Panel title={`En cours · ${reading.length}`} right={<Link to="/ajouter" className="btn"><Plus size={13} /> Ajouter un livre</Link>}>
        {!books ? <Empty>Chargement…</Empty> : !reading.length ? (
          <p className="text-sm text-muted">Aucun livre en cours. <Link to="/livres?statut=a_lire" className="text-hud hover:underline">Choisis-en un à lire</Link> ou <Link to="/ajouter" className="text-hud hover:underline">ajoute celui que tu as commencé</Link>.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {reading.map((b) => (
              <div key={b.id} className="flex gap-3 rounded-md border border-line bg-panel-2 p-3">
                <Link to={`/livres/${b.id}`} className="w-16 shrink-0"><Cover book={b} className="w-16" /></Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Link to={`/livres/${b.id}`} className="line-clamp-2 font-medium hover:text-hud">{b.title}</Link>
                  <div className="text-xs text-muted">{whereAt(b) || 'point de lecture à donner'} · raconté {sinceDays(b.lastLogAt)}</div>
                  <Bar value={ratio(b)} />
                  <Link to={`/livres/${b.id}`} className="btn btn-primary mt-auto self-start"><Mic size={13} /> Raconter un chapitre</Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {!!answers?.filter((a) => a.id !== last?.id).length && (
        <Panel title="Dernières questions">
          <div className="flex flex-col gap-4">
            {answers.filter((a) => a.id !== last?.id).slice(0, 8).map((a) => <AnswerCard key={a.id} a={a} compact />)}
          </div>
        </Panel>
      )}
    </div>
  );
}

/** Une réponse : le texte (avec ses [n]) et les sources, chacune vers son chapitre. */
function AnswerCard({ a, compact }: { a: Answer; compact?: boolean }) {
  const forget = useForget();
  return (
    <div className="group flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-medium">{a.question}</div>
        <button type="button" onClick={() => forget.mutate(a.id)} className="text-faint opacity-0 transition hover:text-bad group-hover:opacity-100" aria-label="Oublier cette question"><Trash2 size={12} /></button>
      </div>
      <p className="text-sm leading-relaxed text-text/90">{a.answer}</p>
      {!!a.citations.length && (
        <div className={compact ? 'flex flex-wrap gap-2' : 'flex flex-col gap-2'}>
          {a.citations.map((c) => (
            <Link key={c.n} to={`/chapitres/${c.chapterId}`} className="rounded-md border border-line bg-panel-2 px-3 py-2 text-sm hover:border-hud/50">
              <div className="flex items-center gap-2"><span className="num text-hud">[{c.n}]</span><BookOpen size={12} className="text-muted" /><span className="font-medium">{c.bookTitle}</span><span className="text-muted">· {c.chapter}</span></div>
              {!compact && <p className="mt-1 line-clamp-2 text-xs text-muted">{c.excerpt}</p>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
