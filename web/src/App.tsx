// Le cadre de Vibe Design et les pages.
import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { Home, Library, Plus, Settings } from 'lucide-react';
import { AppShell, SidebarSection, StatusRow, type NavItem } from 'vibe-design';
import { useBooks, useHealth } from '@/lib/queries';
import { Accueil } from '@/pages/Accueil';
import { Livres } from '@/pages/Livres';
import { Livre } from '@/pages/Livre';
import { Chapitre } from '@/pages/Chapitre';
import { Ajouter } from '@/pages/Ajouter';
import { Reglages } from '@/pages/Reglages';

export function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const { data: books } = useBooks();
  const { data: health } = useHealth();
  const nav: NavItem[] = [
    { to: '/', label: 'Accueil', icon: Home, end: true },
    { to: '/livres', label: 'Mes livres', short: 'Livres', icon: Library },
    { to: '/ajouter', label: 'Ajouter', icon: Plus },
    { to: '/reglages', label: 'Réglages', icon: Settings, mobile: 'more', bottom: true },
  ];
  const n = (s: string) => (books ? String(books.filter((b) => b.status === s).length) : '…');
  const mac = health ? [health.whisper, health.piper, health.embeddings].filter(Boolean).length : null;
  const status = (
    <SidebarSection title="État">
      <StatusRow label="Livres" value={books ? String(books.length) : '…'} tone="info" />
      <StatusRow label="En cours" value={n('en_cours')} tone="info" />
      <StatusRow label="Chapitres racontés" value={health ? String(health.chapters) : '…'} tone="info" />
      <StatusRow label="Bibliothécaire" value={!health ? '…' : health.ai === 'qg' ? 'QG' : 'Ollama'} tone={!health ? 'off' : health.ai === 'qg' ? 'good' : 'warn'} />
      <StatusRow label="Voix (Mac)" value={mac === null ? '…' : `${mac}/3`} tone={mac === null ? 'off' : mac === 3 ? 'good' : mac ? 'warn' : 'bad'} />
    </SidebarSection>
  );
  return (
    <AppShell brand={{ name: 'Books', tagline: 'ce que j’ai lu', icon: '/icon.svg' }} nav={nav} sidebar={status}>
      <Routes>
        <Route path="/" element={<Accueil />} />
        <Route path="/livres" element={<Livres />} />
        <Route path="/livres/:id" element={<Livre />} />
        <Route path="/chapitres/:id" element={<Chapitre />} />
        <Route path="/ajouter" element={<Ajouter />} />
        <Route path="/reglages" element={<Reglages />} />
        <Route path="*" element={<Accueil />} />
      </Routes>
    </AppShell>
  );
}
