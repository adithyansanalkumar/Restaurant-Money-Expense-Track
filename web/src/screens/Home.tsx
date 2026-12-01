import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Glass } from '../ui/Glass';
import { InOutLine } from '../ui/charts/InOutLine';
import type { Route } from '../ui/router';
import { useMoney } from '../ui/useMoney';
import { todayISO } from '../domain/clock';
import { periodRange, previousRange, type Period } from '../domain/period';
import { compare, mostlyFallback, series, shownAmount, summarize } from '../domain/totals';
import { dueBucket, openBills, supplierBalances } from '../domain/credit';
import type { CashUp, Category, Entry, Payment, Supplier } from '../domain/types';
import { listLive, peekLive } from '../db/repo';
import { listCashUps } from '../db/cashupRepo';
import { businessDayISO } from '../domain/businessDay';
import { cashupTotals, groupCashupRows, shortDate } from '../domain/cashup';
import { setCashupDay } from '../ui/cashupDay';
import { t, useLanguage } from '../i18n';
import { useSettings } from '../settings/store';
import { SyncStatus } from '../ui/SyncStatus';
import { syncNow, useSyncStatus } from '../sync/sync';

const IN = 'var(--in)';
const OUT = 'var(--out)';
const PERIODS: Period[] = ['day', 'week', 'month', 'year'];
const card: CSSProperties = { borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 4 };

export function Home({ onGo }: { onGo: (r: Route) => void }) {
  const lang = useLanguage();
  const { shared, device } = useSettings();
  const { fmt, view } = useMoney();
  const [period, setPeriod] = useState<Period>('month');
  const [entries, setEntries] = useState<Entry[]>(() => peekLive<Entry>('entries') ?? []);
  const [payments, setPayments] = useState<Payment[]>(() => peekLive<Payment>('payments') ?? []);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => peekLive<Supplier>('suppliers') ?? []);
  const [categories, setCategories] = useState<Category[]>(() => peekLive<Category>('categories') ?? []);
  const [cashups, setCashups] = useState<CashUp[]>(() => peekLive<CashUp>('cashups') ?? []);
  const [ready, setReady] = useState(() => peekLive('entries') !== undefined);
  const { running, revision } = useSyncStatus();
  const businessDay = businessDayISO(new Date());
  const todayCashup = cashups.find((c) => c.date === businessDay);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [e, p, s, c, cu] = await Promise.all([
        listLive<Entry>('entries'), listLive<Payment>('payments'), listLive<Supplier>('suppliers'), listLive<Category>('categories'), listCashUps(),
      ]);
      if (live) { setEntries(e); setPayments(p); setSuppliers(s); setCategories(c); setCashups(cu); setReady(true); }
    })();
    return () => { live = false; };
  }, [revision]);

  const today = todayISO();
  const ws = device.weekStart;
  const range = periodRange(period, today, ws);
  const prev = previousRange(period, today, ws);
  const sum = useMemo(() => summarize(entries, range.from, range.to, view), [entries, range.from, range.to, view]);
  const prevSum = useMemo(() => summarize(entries, prev.from, prev.to, view), [entries, prev.from, prev.to, view]);
  const delta = compare(sum.profit, prevSum.profit);
  const bucket = period === 'year' ? 'month' : 'day';
  const data = useMemo(() => series(entries, range.from, range.to, bucket, view, ws), [entries, range.from, range.to, bucket, view, ws]);
  const todaySum = useMemo(() => summarize(entries, today, today, view), [entries, today, view]);

  const owed = useMemo(() => supplierBalances(entries, payments).reduce((s, b) => s + b.owed, 0), [entries, payments]);
  const dueSoon = useMemo(
    () => openBills(entries, payments).filter((b) => { const k = dueBucket(b.entry, today); return k === 'overdue' || k === 'thisWeek'; }).length,
    [entries, payments, today],
  );

  const recent = useMemo(
    () => groupCashupRows(entries, (d) => t('cashup.tillRow', { date: shortDate(d) }), true).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updatedAt - a.updatedAt)).slice(0, 5),
    [entries, lang],
  );
  const supplierName = (id?: string) => suppliers.find((s) => s.id === id)?.name;
  const catName = (id: string) => categories.find((c) => c.id === id)?.name;

  const dateFmt = (opts: Intl.DateTimeFormatOptions, iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(y, m - 1, d)));
  };
  const periodLabel = period === 'day' ? t('home.today')
    : period === 'week' ? t('home.thisWeek')
    : period === 'month' ? dateFmt({ month: 'long' }, today) : today.slice(0, 4);
  const labels: Record<Period, string> = { day: t('home.day'), week: t('home.week'), month: t('home.month'), year: t('home.year') };
  const total = sum.in + sum.out;
  const inPct = total === 0 ? 50 : (sum.in / total) * 100;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 13, color: 'var(--label)' }}>{dateFmt({ weekday: 'long', day: 'numeric', month: 'long' }, today)}</div>
          <div style={{ fontSize: 24, lineHeight: '32px', fontWeight: 500 }}>{shared?.restaurantName}</div>
          <SyncStatus />
        </div>
        <button type="button" className="glass" aria-label={t('home.sync')} aria-busy={running} disabled={running} onClick={() => { void syncNow(); }}
          style={{ width: 44, height: 44, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--label)' }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" /><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" /><path d="M21 3v5h-5" /><path d="M3 21v-5h5" /></svg>
        </button>
      </div>

      <div role="group" aria-label={t('home.period')} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4, padding: 4, borderRadius: 12, background: 'var(--deep)', border: '1px solid var(--line)' }}>
        {PERIODS.map((p) => (
          <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} style={{
            minHeight: 40, border: 0, borderRadius: 8, background: period === p ? 'var(--raised)' : 'transparent',
            boxShadow: period === p ? 'inset 0 1px 0 rgba(255,255,255,0.08)' : undefined,
            font: '500 14px var(--sans)', color: period === p ? 'var(--text)' : 'var(--label)',
          }}>{labels[p]}</button>
        ))}
      </div>

      <button type="button" className="glass" onClick={() => { setCashupDay(null); onGo('cashup'); }} style={{
        borderRadius: 16, padding: '12px 16px', minHeight: 56, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, color: 'var(--text)', textAlign: 'left',
      }}>
        <span style={{ fontSize: 15, fontWeight: 500 }}>{t('cashup.homeCard')}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {todayCashup
            ? <span style={{ fontFamily: 'var(--mono)', fontSize: 15, color: IN }}>{fmt(cashupTotals(todayCashup).global)}</span>
            : <span style={{ fontSize: 13, color: 'var(--muted)' }}>{t('cashup.notDone')}</span>}
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
        </span>
      </button>

      <Glass style={{ borderRadius: 16, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 13, color: 'var(--label)' }}>{t('home.profit', { period: periodLabel })}</div>
          {delta !== null && (
            <div style={{ fontFamily: 'var(--mono)', fontSize: 12, color: delta >= 0 ? IN : OUT }}>
              {t('home.vsLast', { arrow: delta >= 0 ? '+' : '−', pct: Math.round(Math.abs(delta) * 100) })}
            </div>
          )}
        </div>
        <div style={{ fontSize: 44, fontWeight: 500, letterSpacing: '-0.02em', lineHeight: 1, padding: '4px 0' }}>{fmt(sum.profit, { sign: true })}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div aria-hidden="true" style={{ display: 'flex', height: 4, borderRadius: 2, overflow: 'hidden', gap: 2 }}>
            <div style={{ width: `${inPct}%`, background: IN }} />
            <div style={{ width: `${100 - inPct}%`, background: '#5a5a5f' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--label)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><i aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: IN }} />{t('home.in')}<span style={{ fontFamily: 'var(--mono)', color: 'var(--text)' }}>{fmt(sum.in)}</span></span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><i aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: '#5a5a5f' }} />{t('home.out')}<span style={{ fontFamily: 'var(--mono)', color: 'var(--text)' }}>{fmt(sum.out)}</span></span>
          </div>
        </div>
        {mostlyFallback(sum, view) ? (
          <div role="note" style={{ fontSize: 13, fontWeight: 500, color: 'var(--accent)', background: 'rgba(232,163,61,0.14)', border: '1px solid rgba(232,163,61,0.4)', borderRadius: 10, padding: '8px 12px' }}>{t('tax.mostlyIncl')}</div>
        ) : sum.fallbackCount > 0 && (
          <div style={{ fontSize: 12, color: 'var(--label)' }}>
            {sum.fallbackCount === 1 ? t('home.fallbackNoteOne') : t('home.fallbackNote', { n: sum.fallbackCount })}
          </div>
        )}
        <InOutLine data={data} />
      </Glass>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        <Glass style={card} data-testid="today-in">
          <div style={{ fontSize: 13, color: 'var(--label)' }}>{t('home.todayIn')}</div>
          <div style={{ fontSize: 24, lineHeight: '32px', fontWeight: 500, color: IN }}>{fmt(todaySum.in, { sign: true })}</div>
        </Glass>
        <Glass style={card} data-testid="today-out">
          <div style={{ fontSize: 13, color: 'var(--label)' }}>{t('home.todayOut')}</div>
          <div style={{ fontSize: 24, lineHeight: '32px', fontWeight: 500 }}>{todaySum.out === 0 ? fmt(0) : fmt(-todaySum.out)}</div>
        </Glass>
      </div>

      {owed > 0 && (
        <button type="button" className="glass" onClick={() => onGo('owe')} style={{
          borderRadius: 16, padding: 16, display: 'flex', alignItems: 'center', gap: 16, color: 'var(--text)',
          textAlign: 'left', minHeight: 44, width: '100%',
        }}>
          <span aria-hidden="true" className="receipt"><span className="receipt-slip"><i /><i /><i /><i /><i /></span><span className="receipt-edge" /></span>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 15, fontWeight: 500 }}>{t('home.owed', { amount: fmt(owed) })}</span>
            {dueSoon > 0 && <span style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--accent)' }}>{dueSoon === 1 ? t('home.billsDueOne') : t('home.billsDue', { n: dueSoon })}</span>}
          </span>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      )}

      <Glass style={{ borderRadius: 16, padding: '4px 16px 8px', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
          <div style={{ fontSize: 13, color: 'var(--label)' }}>{t('home.recent')}</div>
          <button type="button" onClick={() => onGo('history')} style={{ minHeight: 44, minWidth: 44, border: 0, background: 'transparent', color: 'var(--label)', fontSize: 13, padding: 0 }}>{t('home.seeAll')}</button>
        </div>
        {ready && recent.length === 0 && <div style={{ fontSize: 13, color: 'var(--muted)', padding: '4px 0 12px' }}>{t('home.noActivity')}</div>}
        {recent.map((e) => {
          const income = e.kind === 'income';
          const name = income ? (e.channel || catName(e.categoryId) || t('history.collection')) : (supplierName(e.supplierId) ?? catName(e.categoryId) ?? '');
          const { cents, fallback } = shownAmount(e, view);
          return (
            <div key={e.id} data-testid="recent-row" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, borderTop: '1px solid var(--line)' }}>
              <span aria-hidden="true" style={{ width: 32, height: 32, flex: 'none', borderRadius: 8, background: 'var(--raised)', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  {income ? <><path d="M12 4v11M7 10l5 5 5-5" /><path d="M5 20h14" /></> : <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h4" /></>}
                </svg>
              </span>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{[income ? undefined : catName(e.categoryId), e.date].filter(Boolean).join(' · ')}</span>
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                <span style={{ fontFamily: 'var(--mono)', fontSize: 14, color: income ? IN : 'var(--text)' }}>{income ? fmt(cents, { sign: true }) : fmt(-cents)}</span>
                {fallback && <span data-testid="incl-tag" style={{ fontSize: 11, color: 'var(--muted)' }}>{t('tax.inclTag')}</span>}
              </span>
            </div>
          );
        })}
      </Glass>
    </div>
  );
}
