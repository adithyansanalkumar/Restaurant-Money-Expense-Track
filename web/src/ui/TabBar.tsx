import type { MouseEvent, ReactNode } from 'react';
import type { Route } from './router';
import { t as translate, useLanguage, type Key } from '../i18n';

const svg = (children: ReactNode, w = 18, sw = 1.5) => (
  <svg aria-hidden="true" width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

const TABS: { route: Route; label: Key; icon: ReactNode }[] = [
  { route: 'home', label: 'tab.home', icon: svg(<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />) },
  { route: 'bills', label: 'tab.bills', icon: svg(<><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>) },
  { route: 'reports', label: 'tab.reports', icon: svg(<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />) },
  { route: 'settings', label: 'tab.settings', icon: svg(<><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="8" /></>) },
];

export function TabBar({ current, onGo }: { current: Route; onGo: (r: Route) => void }) {
  useLanguage();
  const click = (r: Route) => (e: MouseEvent) => { e.preventDefault(); onGo(r); };
  const tab = (t: (typeof TABS)[number]) => {
    const active = current === t.route;
    return (
      <a key={t.route} href={`#/${t.route}`} onClick={click(t.route)}
        aria-current={active ? 'page' : undefined}
        style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          alignSelf: 'stretch', minHeight: 44, gap: 4, textDecoration: 'none',
          color: active ? 'var(--text)' : 'var(--muted)', fontSize: 11, fontWeight: 500,
        }}>
        {t.icon}{translate(t.label)}
      </a>
    );
  };
  return (
    <nav className="glass-bar tab-bar" aria-label={translate('tab.main')}>
      {tab(TABS[0])}
      {tab(TABS[1])}
      <a href="#/add" aria-label={translate('tab.add')} onClick={click('add')}
        style={{
          justifySelf: 'center', width: 56, height: 44, borderRadius: 10,
          background: 'var(--accent)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-accent)',
        }}>
        {svg(<path d="M12 5v14M5 12h14" />, 20, 2)}
      </a>
      {tab(TABS[2])}
      {tab(TABS[3])}
    </nav>
  );
}
