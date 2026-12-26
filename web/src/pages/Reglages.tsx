// Réglages : thème, état des services du Mac et de l'IA, index de recherche.
import { RefreshCw } from 'lucide-react';
import { PageHeader, Panel, StatusRow, ThemePicker } from 'vibe-design';
import { toast } from 'sonner';
import { useHealth, useRefresh } from '@/lib/queries';
import { api } from '@/lib/api';

export function Reglages() {
  const { data: h } = useHealth();
  const refresh = useRefresh();
  const tone = (ok: boolean | undefined) => (ok === undefined ? 'off' : ok ? 'good' : 'bad');
  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="Books" title="Réglages" />
      <Panel title="Apparence"><ThemePicker /></Panel>
      <Panel title="Services">
        <div className="flex flex-col gap-1">
          <StatusRow label="IA" value={!h ? '…' : h.ai === 'qg' ? 'Bibliothécaire (QG, Claude)' : 'Ollama « maison » (QG pas branché)'} tone={!h ? 'off' : h.ai === 'qg' ? 'good' : 'warn'} />
          <StatusRow label="Whisper (dictée, Mac)" value={!h ? '…' : h.whisper ? 'prêt' : 'injoignable'} tone={tone(h?.whisper)} />
          <StatusRow label="Piper (voix, Mac)" value={!h ? '…' : h.piper ? 'prêt' : 'injoignable'} tone={tone(h?.piper)} />
          <StatusRow label="Embeddings (Ollama, Mac)" value={!h ? '…' : h.embeddings ? 'prêts' : 'injoignables'} tone={tone(h?.embeddings)} />
        </div>
        <p className="mt-3 text-xs text-muted">L’audio et les embeddings restent à la maison (Mac). Seuls les textes passent par Claude, via le Bibliothécaire du QG.</p>
      </Panel>
      <Panel title="Index de recherche" right={
        <button type="button" className="btn" onClick={() => api<{ queued: number }>('/api/index/rebuild', 'POST', {}).then((r) => { toast.success(`${r.queued} chapitre(s) à réindexer`); refresh(); }, (e: Error) => toast.error(e.message))}>
          <RefreshCw size={13} /> Tout réindexer
        </button>
      }>
        <div className="flex flex-col gap-1">
          <StatusRow label="Morceaux indexés" value={h ? String(h.indexed) : '…'} tone="info" />
          <StatusRow label="Chapitres en attente" value={h ? String(h.pendingIndex) : '…'} tone={!h ? 'off' : h.pendingIndex ? 'warn' : 'good'} />
        </div>
      </Panel>
    </div>
  );
}
