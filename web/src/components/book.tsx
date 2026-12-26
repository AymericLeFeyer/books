// Petites pièces communes : couverture, statut, point de lecture, dates.
import { BookOpen } from 'lucide-react';
import { cx } from 'vibe-design';
import { STATUS_LABEL, type Book, type Status } from '@shared/types';

export function Cover({ book, className }: { book: Pick<Book, 'id' | 'title' | 'hasCover' | 'updatedAt'>; className?: string }) {
  return book.hasCover
    ? <img src={`/api/books/${book.id}/cover?v=${encodeURIComponent(book.updatedAt)}`} alt="" loading="lazy" className={cx('aspect-[2/3] rounded-md border border-line bg-panel-2 object-cover', className)} />
    : <CoverPlaceholder title={book.title} className={className} />;
}
export function CoverPlaceholder({ title, className }: { title: string; className?: string }) {
  return (
    <div className={cx('flex aspect-[2/3] flex-col items-center justify-center gap-2 rounded-md border border-line bg-panel-2 p-2 text-center', className)}>
      <BookOpen size={22} className="text-hud/70" />
      <span className="line-clamp-4 text-xs text-muted">{title}</span>
    </div>
  );
}

const TONE: Record<Status, string> = {
  a_lire: 'border-line text-muted', en_cours: 'border-hud/50 text-hud bg-hud/10', lu: 'border-good/50 text-good bg-good/10', abandonne: 'border-line text-faint',
};
export const StatusBadge = ({ status }: { status: Status }) => (
  <span className={cx('inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10.5px] uppercase tracking-wider', TONE[status])}>{STATUS_LABEL[status]}</span>
);

/** « Tome 3 · chapitre 4 · p. 87 / 320 » (ce qui est connu). */
export function whereAt(b: Pick<Book, 'kind' | 'currentVolume' | 'volumes' | 'currentChapter' | 'currentPage' | 'pageCount'>): string {
  const parts: string[] = [];
  if (b.kind === 'serie' && b.currentVolume) parts.push(`tome ${b.currentVolume}${b.volumes ? ` / ${b.volumes}` : ''}`);
  if (b.currentChapter) parts.push(/^\d+$|^[ivxlcdm]+$/i.test(b.currentChapter) ? `chapitre ${b.currentChapter}` : b.currentChapter);
  if (b.currentPage) parts.push(`p. ${b.currentPage}${b.pageCount ? ` / ${b.pageCount}` : ''}`);
  return parts.join(' · ');
}
/** Avancement 0–1 : pages, sinon tomes. */
export function ratio(b: Pick<Book, 'kind' | 'currentVolume' | 'volumes' | 'currentPage' | 'pageCount' | 'status'>): number | null {
  if (b.status === 'lu') return 1;
  if (b.kind === 'serie' && b.currentVolume && b.volumes) return Math.min(1, b.currentVolume / b.volumes);
  if (b.currentPage && b.pageCount) return Math.min(1, b.currentPage / b.pageCount);
  return null;
}
export const Bar = ({ value }: { value: number | null }) => value === null ? null : (
  <div className="h-1 w-full overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-hud" style={{ width: `${Math.round(value * 100)}%` }} /></div>
);

export const frDate = (iso: string | null) => iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
export const frDateTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export function sinceDays(iso: string | null): string {
  if (!iso) return 'jamais';
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d <= 0 ? 'aujourd’hui' : d === 1 ? 'hier' : `il y a ${d} jours`;
}
export const chapterName = (c: { number: string; title: string }) => {
  const n = /^\d/.test(c.number) || /^[ivxlcdm]+$/i.test(c.number) ? `Chapitre ${c.number}` : c.number;
  return c.title ? `${n} · ${c.title}` : n;
};
