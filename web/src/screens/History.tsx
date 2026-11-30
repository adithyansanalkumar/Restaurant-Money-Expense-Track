import { useCallback, useEffect, useMemo, useState } from 'react';
import { Glass } from '../ui/Glass';
import type { Route } from '../ui/router';
import { setEditing } from '../ui/editing';
import { groupCashupRows, shortDate } from '../domain/cashup';
import { setCashupDay } from '../ui/cashupDay';
import { useMoney } from '../ui/useMoney';
import { shownAmount } from '../domain/totals';
import type { Category, Entry, Payment, Supplier } from '../domain/types';
import { db } from '../db/db';
import { listLive, peekLive, softDelete } from '../db/repo';
import { t, useLanguage } from '../i18n';
import { useSyncStatus } from '../sync/sync';
import { PhotoViewer } from './PhotoViewer';

const IN = 'var(--in)';
const OUT = 'var(--out)';

export function History({ onGo }: { onGo: (r: Route) => void }) {
  useLanguage();
  const { fmt, view } = useMoney();
  const [entries, setEntries] = useState<Entry[]>(() => peekLive<Entry>('entries') ?? []);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => peekLive<Supplier>('suppliers') ?? []);
  const [categories, setCategories] = useState<Category[]>(() => peekLive<Category>('categories') ?? []);
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<Entry | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const { revision } = useSyncStatus();

  const load = useCallback(async () => {
    const [e, s, c] = await Promise.all([listLive<Entry>('entries'), listLive<Supplier>('suppliers'), listLive<Category>('categories')]);
    setEntries(e); setSuppliers(s); setCategories(c);
  }, []);
  useEffect(() => { void load(); }, [load, revision]); // revision: a sync changed rows

  const supplierName = (id?: string) => suppliers.find((s) => s.id === id)?.name ?? '';
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? '';
  const title = (e: Entry) => (e.kind === 'income' ? (e.channel || catName(e.categoryId) || t('history.collection')) : (supplierName(e.supplierId) || catName(e.categoryId)));

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupCashupRows(entries, (d) => t('cashup.tillRow', { date: shortDate(d) }))
      .filter((e) => !q || title(e).toLowerCase().includes(q) || (e.note ?? '').toLowerCase().includes(q))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updatedAt - a.updatedAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, suppliers, query]);

  const confirmDelete = async () => {
    const e = pending;
    if (!e) return;
    await db.transaction('rw', [db.entries, db.payments, db.meta], async () => {
      await softDelete('entries', e.id);
      const pays = await db.payments.where('entryId').equals(e.id).toArray();
      for (const p of pays as Payment[]) if (!p.deleted) await softDelete('payments', p.id);
    });
    setPending(null);
    await load();
  };

  // Entries made by a cash-up are edited through their sheet, so the two never disagree.
  const edit = (e: Entry) => {
    if (e.cashupId) { setCashupDay(e.date); onGo('cashup'); return; }
    setEditing(e); onGo('add');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button type="button" className="glass" aria-label={t('history.back')} onClick={() => onGo('home')}
          style={{ width: 44, height: 44, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <h1 style={{ margin: 0, fontSize: 26, fontWeight: 500 }}>{t('history.title')}</h1>
      </div>
      <input className="field" type="search" aria-label={t('history.search')} placeholder={t('history.search')} value={query}
        onChange={(e) => setQuery(e.target.value)} style={{ height: 44, borderRadius: 10, padding: '0 16px', font: '500 14px var(--sans)', color: 'var(--text)' }} />
      <Glass style={{ borderRadius: 16, padding: '4px 16px', display: 'flex', flexDirection: 'column' }}>
        {rows.length === 0 && <div style={{ fontSize: 13, color: 'var(--muted)', padding: '16px 0' }}>{t('history.empty')}</div>}
        {rows.map((e, i) => {
          const income = e.kind === 'income';
          const { cents, fallback } = shownAmount(e, view);
          return (
            <div key={e.id} data-testid="history-row" style={{ display: 'flex', alignItems: 'center', gap: 4, borderTop: i ? '1px solid var(--line)' : undefined }}>
              <button type="button" aria-label={`${t('history.edit')}: ${title(e)}`} onClick={() => edit(e)} style={{
                flex: 1, minHeight: 56, display: 'flex', alignItems: 'center', gap: 12, border: 0, background: 'transparent', color: 'var(--text)', textAlign: 'left', padding: '6px 0',
              }}>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{title(e)}</span>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>{[e.date, e.note].filter(Boolean).join(' · ')}</span>
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                  <span style={{ fontSize: 15, fontWeight: 500, color: income ? IN : OUT }}>{income ? fmt(cents, { sign: true }) : fmt(-cents)}</span>
                  {fallback && <span data-testid="incl-tag" style={{ fontSize: 11, color: 'var(--muted)' }}>{t('tax.inclTag')}</span>}
                </span>
              </button>
              {e.photoId && (
                <button type="button" aria-label={t('bills.viewPhoto')} onClick={() => setPhoto(e.photoId!)} style={{ width: 44, height: 44, border: 0, background: 'transparent', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                </button>
              )}
              {!e.cashupId && <button type="button" aria-label={t('history.delete')} onClick={() => setPending(e)} style={{ width: 44, height: 44, border: 0, background: 'transparent', color: 'var(--label)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
              </button>}
            </div>
          );
        })}
      </Glass>

      {photo && <PhotoViewer photoId={photo} onClose={() => setPhoto(null)} onGo={onGo} />}

      {pending && (
        <div role="dialog" aria-modal="true" aria-label={t('history.deleteConfirm')} onClick={() => setPending(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 20, padding: 20 }}>
          <Glass strong onClick={(ev) => ev.stopPropagation()} style={{ width: '100%', maxWidth: 360, borderRadius: 16, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 500 }}>{t('history.deleteConfirm')}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => setPending(null)} style={{ flex: 1, minHeight: 48, borderRadius: 16, border: '1px solid var(--line-strong)', background: 'transparent', fontWeight: 500 }}>{t('history.cancel')}</button>
              <button type="button" onClick={() => void confirmDelete()} style={{ flex: 1, minHeight: 48, borderRadius: 16, border: 0, background: OUT, color: '#3D0A0A', fontWeight: 500 }}>{t('history.confirm')}</button>
            </div>
          </Glass>
        </div>
      )}
    </div>
  );
}
