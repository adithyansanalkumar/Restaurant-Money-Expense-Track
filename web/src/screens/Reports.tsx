import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Glass } from '../ui/Glass';
import { TrendLines, type TrendLine } from '../ui/charts/TrendLines';
import { useMoney } from '../ui/useMoney';
import { todayISO } from '../domain/clock';
import { bySupplier, cashOut, compare, mostlyFallback, summarize } from '../domain/totals';
import { cashControl, reportRange, salesSources, spendingChanges, trend, weekdayTill, type ReportPeriod } from '../domain/reports';
import type { CashUp, Category, Cents, Entry, ISODate, Payment, Supplier } from '../domain/types';
import { listLive, peekLive } from '../db/repo';
import { listCashUps } from '../db/cashupRepo';
import { t, useLanguage } from '../i18n';
import { useSettings } from '../settings/store';
import { exportExcel, exportFilename } from '../export/workbook';
import { shareOrDownload } from '../export/share';
import { saveExportToDrive } from '../export/drive';
import { currentEmail } from '../sync/auth';
import { isAdoptPending, useSyncStatus } from '../sync/sync';

const PERIODS: ReportPeriod[] = ['week', 'month', 'year'];
// Source colours are mixed from the theme's own tokens, so both Dark and Classic stay coherent.
const C_CASH = 'var(--accent)';
const C_CARD = 'color-mix(in srgb, var(--accent) 55%, var(--text))';
const C_TICKETS = 'color-mix(in srgb, var(--accent) 50%, var(--bg))';
const C_APPS = ['var(--label)', 'var(--muted)', 'color-mix(in srgb, var(--muted) 50%, var(--bg))'];
const C_OTHER = 'var(--line-strong)';

const card: CSSProperties = { borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 };
const h2: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 500, color: 'var(--label)' };
const mono: CSSProperties = { fontFamily: 'var(--mono)', fontSize: 13, textAlign: 'right' };
const select: CSSProperties = { width: '100%', minHeight: 44, borderRadius: 10, padding: '0 10px', color: 'var(--text)', font: '500 14px var(--sans)' };
const listRow = (first: boolean): CSSProperties => ({ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, borderTop: first ? undefined : '1px solid var(--line)', fontSize: 14 });
/** A known date for each weekday (0 = Sunday), only used to print its name. */
const weekdayDate = (wd: number) => (wd < 2 ? `2026-11-${29 + wd}` : `2026-12-0${wd - 1}`);

export function Reports() {
  const lang = useLanguage();
  const { fmt, view } = useMoney();
  const { device } = useSettings();
  const ws = device.weekStart;
  const today = todayISO();
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [back, setBack] = useState(0);
  const [follow, setFollow] = useState('till');
  const [versus, setVersus] = useState('delivery');
  const [entries, setEntries] = useState<Entry[]>(() => peekLive<Entry>('entries') ?? []);
  const [payments, setPayments] = useState<Payment[]>(() => peekLive<Payment>('payments') ?? []);
  const [categories, setCategories] = useState<Category[]>(() => peekLive<Category>('categories') ?? []);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => peekLive<Supplier>('suppliers') ?? []);
  const [cashups, setCashups] = useState<CashUp[]>(() => peekLive<CashUp>('cashups') ?? []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { revision } = useSyncStatus();

  useEffect(() => {
    let live = true;
    void (async () => {
      const [e, p, c, s, cu] = await Promise.all([listLive<Entry>('entries'), listLive<Payment>('payments'), listLive<Category>('categories'), listLive<Supplier>('suppliers'), listCashUps()]);
      if (live) { setEntries(e); setPayments(p); setCategories(c); setSuppliers(s); setCashups(cu); }
    })();
    return () => { live = false; };
  }, [revision]); // revision: a sync changed rows

  const range = useMemo(() => reportRange(period, today, ws, back), [period, today, ws, back]);
  const before = useMemo(() => reportRange(period, today, ws, back + 1), [period, today, ws, back]);
  const earliest = useMemo(() => entries.reduce<ISODate | null>((m, e) => (m === null || e.date < m ? e.date : m), null), [entries]);

  const sum = useMemo(() => summarize(entries, range.from, range.to, view), [entries, range, view]);
  const prevSum = useMemo(() => summarize(entries, before.from, before.to, view), [entries, before, view]);
  const src = useMemo(() => salesSources(entries, range, view), [entries, range, view]);
  const weekdays = useMemo(() => weekdayTill(entries, range, view), [entries, range, view]);
  const spending = useMemo(() => spendingChanges(entries, range, before, view), [entries, range, before, view]);
  const supplierRows = useMemo(() => bySupplier(entries, range.from, range.to, view).slice(0, 4), [entries, range, view]);
  const cash = useMemo(() => cashControl(cashups, range), [cashups, range]);
  const billsPaid = useMemo(() => cashOut(payments, range.from, range.to), [payments, range]);
  const points = useMemo(
    () => [follow, versus].filter(Boolean).map((k) => trend(entries, range, period, view, ws, k)),
    [entries, follow, versus, range, period, view, ws],
  );

  // ----- labels -----
  const dfmt = (iso: string, opts: Intl.DateTimeFormatOptions) => {
    const [y, m, d = 1] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(y, m - 1, d)));
  };
  const rangeLabel = period === 'year' ? range.from.slice(0, 4)
    : period === 'month' ? dfmt(range.from, { month: 'long', year: 'numeric' })
    : `${dfmt(range.from, { day: 'numeric', month: 'short' })} – ${dfmt(range.to, { day: 'numeric', month: 'short' })}`;
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? t('reports.other');
  const supName = (id: string) => suppliers.find((s) => s.id === id)?.name ?? '';
  const vs = (now: Cents, was: Cents, goodWhenUp: boolean, withText = true): ReactNode => {
    const d = compare(now, was);
    if (d === null) return <span style={{ font: '500 11px var(--mono)', color: 'var(--muted)' }}>{withText ? t('reports.noBefore') : '–'}</span>;
    const pct = Math.round(Math.abs(d) * 100);
    const color = pct === 0 ? 'var(--muted)' : (d > 0) === goodWhenUp ? 'var(--in)' : 'var(--out)';
    const arrow = pct === 0 ? '=' : d > 0 ? '▲' : '▼';
    return <span style={{ font: '500 11px var(--mono)', color }}>{withText ? t('reports.vsBefore', { arrow, pct }) : `${arrow} ${pct}%`}</span>;
  };

  // ----- evolution -----
  const used = (kind: Category['kind']) => categories.filter((c) => c.kind === kind && (!c.archived || entries.some((e) => e.categoryId === c.id)));
  const seriesName = (k: string) => k === 'till' ? t('cashup.till') : k === 'delivery' ? t('reports.deliveryApps') : k === 'profit' ? t('reports.profitShort')
    : k === 'pay:cash' ? t('reports.cash') : k === 'pay:card' ? t('cashup.card') : k === 'pay:tickets' ? t('cashup.tickets')
    : k.startsWith('app:') ? k.slice(4) : catName(k.slice(4));
  const seriesColor = (k: string) => k === 'till' || k === 'pay:cash' ? C_CASH : k.startsWith('pay:') ? C_CARD : k === 'profit' ? 'var(--in)'
    : k === 'delivery' || k.startsWith('app:') ? 'var(--label)'
    : categories.find((c) => c.id === k.slice(4))?.kind === 'expense' ? 'var(--out)' : 'var(--in)';
  const options = (
    <>
      <optgroup label={t('reports.sales')}>
        {['till', 'delivery', ...src.apps.map((a) => `app:${a.app}`), 'pay:cash', 'pay:card', 'pay:tickets', 'profit'].map((k) => <option key={k} value={k}>{seriesName(k)}</option>)}
      </optgroup>
      <optgroup label={t('reports.trendIn')}>{used('income').map((c) => <option key={c.id} value={`cat:${c.id}`}>{c.name}</option>)}</optgroup>
      <optgroup label={t('reports.spending')}>{used('expense').map((c) => <option key={c.id} value={`cat:${c.id}`}>{c.name}</option>)}</optgroup>
    </>
  );
  const isFuture = (label: string) => (label.length > 7 ? label > today : label > today.slice(0, 7));
  const axisLabels = (points[0] ?? []).map((p) => period === 'year' ? dfmt(p.label, { month: 'short' })
    : period === 'week' ? dfmt(p.label, { weekday: 'short' }) : String(Number(p.label.slice(8))));
  const lines: TrendLine[] = points.map((pts, i) => {
    const k = i ? versus : follow;
    const color = i && seriesColor(versus) === seriesColor(follow) ? 'var(--muted)' : seriesColor(k);
    return { name: seriesName(k), color, dashed: i > 0, values: pts.map((p) => (isFuture(p.label) ? null : p.cents)) };
  });
  const active = (points[0] ?? []).filter((p) => p.cents !== 0 && !isFuture(p.label));
  type Pt = (typeof active)[number];
  const best = active.reduce<Pt | null>((a, p) => (!a || p.cents > a.cents ? p : a), null);
  const worst = active.reduce<Pt | null>((a, p) => (!a || p.cents < a.cents ? p : a), null);
  const when = (label: string) => (period === 'year' ? dfmt(label, { month: 'long' }) : dfmt(label, { weekday: 'short', day: 'numeric', month: 'short' }));
  const yearly = period === 'year';
  const facts: [string, string][] = best && worst ? [
    [yearly ? t('reports.avgMonth') : t('reports.avgDay'), fmt(Math.round(active.reduce((s, p) => s + p.cents, 0) / active.length))],
    [yearly ? t('reports.bestMonth') : t('reports.bestDay'), `${fmt(best.cents)} · ${when(best.label)}`],
    [yearly ? t('reports.quietMonth') : t('reports.quietDay'), `${fmt(worst.cents)} · ${when(worst.label)}`],
  ] : [];

  // ----- sources -----
  const sources = [
    { key: 'cash', label: t('reports.cash'), cents: src.cash, color: C_CASH, sub: true },
    { key: 'card', label: t('cashup.card'), cents: src.card, color: C_CARD, sub: true },
    { key: 'tickets', label: t('cashup.tickets'), cents: src.tickets, color: C_TICKETS, sub: true },
    ...src.apps.map((a, i) => ({ key: `app:${a.app}`, label: a.app, cents: a.cents, color: C_APPS[Math.min(i, C_APPS.length - 1)], sub: false })),
    ...(src.other ? [{ key: 'other', label: t('reports.otherIncome'), cents: src.other, color: C_OTHER, sub: false }] : []),
  ];
  const salesTotal = sources.reduce((s, x) => s + x.cents, 0);
  const pct = (c: Cents) => `${salesTotal ? Math.round((c / salesTotal) * 100) : 0}%`;
  const tillTotal = src.cash + src.card + src.tickets;
  const srcRow: CSSProperties = { display: 'grid', gridTemplateColumns: '12px minmax(0, 1fr) auto 44px', gap: 8, alignItems: 'center' };

  // ----- weekdays, in the restaurant's week order -----
  const order = Array.from({ length: 7 }, (_, i) => (ws + i) % 7);
  const wmax = Math.max(1, ...weekdays.map((v) => v ?? 0));
  const topValue = Math.max(...weekdays.map((v) => v ?? -1));
  const spendMax = Math.max(1, ...spending.map((s) => s.cents));

  const doExport = async () => {
    setBusy(true); setMessage('');
    try {
      const blob = await exportExcel(range.from, range.to);
      const filename = exportFilename(range.from, range.to);
      const res = await shareOrDownload(blob, filename);
      let text = res === 'shared' ? t('reports.shared') : t('reports.downloaded');
      // Best effort copy in Google Drive when signed in; a failure here is not worth alarming anyone.
      try {
        if ((await currentEmail()) && !(await isAdoptPending())) {
          await saveExportToDrive(blob, filename);
          text += ` · ${t('reports.savedDrive')}`;
        }
      } catch { /* the export itself worked */ }
      setMessage(text);
    } catch {
      setMessage(t('reports.exportFailed'));
    } finally { setBusy(false); }
  };

  const periodLabels: Record<ReportPeriod, string> = { week: t('home.week'), month: t('home.month'), year: t('home.year') };
  const stepBtn: CSSProperties = { width: 44, height: 44, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text)' };
  const prevDisabled = !earliest || earliest >= range.from;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520, margin: '0 auto' }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>{t('reports.title')}</h1>

      {/* 1. period */}
      <div role="group" aria-label={t('reports.range')} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4, padding: 4, borderRadius: 12, background: 'var(--deep)', border: '1px solid var(--line)' }}>
        {PERIODS.map((p) => (
          <button key={p} type="button" aria-pressed={period === p} onClick={() => { setPeriod(p); setBack(0); }} style={{
            minHeight: 40, border: 0, borderRadius: 8, background: period === p ? 'var(--raised)' : 'transparent',
            font: '500 14px var(--sans)', color: period === p ? 'var(--text)' : 'var(--label)',
          }}>{periodLabels[p]}</button>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <button type="button" className="glass" aria-label={t('reports.prev')} disabled={prevDisabled} onClick={() => setBack(back + 1)} style={{ ...stepBtn, opacity: prevDisabled ? 0.35 : 1 }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <span data-testid="range-label" style={{ fontSize: 17, fontWeight: 500, textAlign: 'center' }}>{rangeLabel}</span>
        <button type="button" className="glass" aria-label={t('reports.next')} disabled={back === 0} onClick={() => setBack(back - 1)} style={{ ...stepBtn, opacity: back === 0 ? 0.35 : 1 }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      </div>

      {/* 2. key numbers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {[
          { k: t('reports.sales'), v: sum.in, d: vs(sum.in, prevSum.in, true), id: 'range-in' },
          { k: t('reports.spending'), v: sum.out, d: vs(sum.out, prevSum.out, false), id: 'range-out' },
          { k: t('reports.profitShort'), v: sum.profit, d: vs(sum.profit, prevSum.profit, true), id: 'range-profit' },
        ].map((x) => (
          <Glass key={x.id} style={{ borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{x.k}</span>
            <span data-testid={x.id} style={{ fontSize: 16, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: x.id === 'range-profit' ? (x.v < 0 ? 'var(--out)' : 'var(--in)') : 'var(--text)' }}>
              {/* whole euros: three amounts share a phone-width row */}
              {(x.id === 'range-profit' ? fmt(x.v, { sign: true }) : fmt(x.v)).replace(/[.,]\d{2}(?=\D*$)/, '')}
            </span>
            {x.d}
          </Glass>
        ))}
      </div>
      {mostlyFallback(sum, view) ? (
        <div role="note" style={{ fontSize: 13, fontWeight: 500, color: 'var(--accent)', border: '1px solid var(--line-strong)', borderRadius: 10, padding: '8px 12px' }}>{t('tax.mostlyIncl')}</div>
      ) : sum.fallbackCount > 0 && (
        <div style={{ fontSize: 12, color: 'var(--label)' }}>{sum.fallbackCount === 1 ? t('home.fallbackNoteOne') : t('home.fallbackNote', { n: sum.fallbackCount })}</div>
      )}

      {/* 3. where the money comes from */}
      <Glass as="section" aria-label={t('reports.sources')} style={card}>
        <h2 style={h2}>{t('reports.sources')}</h2>
        {salesTotal === 0 ? <span style={{ fontSize: 13, color: 'var(--muted)' }}>{t('reports.noData')}</span> : (
          <>
            <div aria-hidden="true" style={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', gap: 2 }}>
              {sources.filter((s) => s.cents > 0).map((s) => <span key={s.key} style={{ flex: s.cents, background: s.color }} />)}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {tillTotal !== 0 && (
                <div style={{ ...srcRow, minHeight: 28, fontSize: 14 }}>
                  <span /><span style={{ fontWeight: 500 }}>{t('cashup.till')}</span>
                  <span data-testid="source-till" style={mono}>{fmt(tillTotal)}</span>
                  <span style={{ ...mono, fontSize: 12, color: 'var(--label)' }}>{pct(tillTotal)}</span>
                </div>
              )}
              {sources.filter((s) => s.cents !== 0).map((s) => (
                <div key={s.key} data-testid="source-row" style={{ ...srcRow, minHeight: s.sub ? 24 : 28, fontSize: s.sub ? 12 : 14, paddingLeft: s.sub ? 16 : 0, color: s.sub ? 'var(--label)' : 'var(--text)' }}>
                  <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: s.color }} />
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.label}</span>
                  <span style={mono}>{fmt(s.cents)}</span>
                  <span style={{ ...mono, fontSize: 12, color: 'var(--label)' }}>{pct(s.cents)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </Glass>

      {/* 4. evolution */}
      <Glass as="section" aria-label={t('reports.trend')} style={card}>
        <h2 style={h2}>{t('reports.trend')}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--muted)', minWidth: 0 }}>
            {t('reports.follow')}
            <select className="field" value={follow} onChange={(e) => setFollow(e.target.value)} style={select}>{options}</select>
          </label>
          <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--muted)', minWidth: 0 }}>
            {t('reports.compare')}
            <select className="field" value={versus} onChange={(e) => setVersus(e.target.value)} style={select}>
              <option value="">{t('reports.nothing')}</option>{options}
            </select>
          </label>
        </div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--label)' }}>
          {lines.map((l, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <svg aria-hidden="true" width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke={l.color} strokeWidth="2" strokeDasharray={l.dashed ? '4 3' : undefined} /></svg>
              {l.name} · <span data-testid={i ? 'trend-total-2' : 'trend-total'}>{fmt(l.values.reduce<number>((s, v) => s + (v ?? 0), 0))}</span>
            </span>
          ))}
        </div>
        <TrendLines lines={lines} labels={axisLabels} ariaLabel={t('reports.trend')} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {facts.length === 0 ? <span style={{ fontSize: 13, color: 'var(--muted)' }}>{t('reports.noData')}</span> : facts.map(([k, v]) => (
            <div key={k} style={{ flex: '1 1 120px', background: 'var(--deep)', borderRadius: 10, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{k}</span>
              <span style={{ fontSize: 14, fontWeight: 500 }}>{v}</span>
            </div>
          ))}
        </div>
      </Glass>

      {/* 5. weekdays */}
      <Glass as="section" aria-label={t('reports.weekdays')} style={card}>
        <h2 style={h2}>{t('reports.weekdays')}</h2>
        <svg role="img" aria-label={t('reports.weekdays')} viewBox="0 0 340 150" width="100%" style={{ display: 'block' }}>
          {order.map((wd, i) => {
            const v = weekdays[wd], bw = 34, x = i * (bw + (340 - 7 * bw) / 6), h = v ? (v / wmax) * 100 : 0, top = v !== null && v === topValue;
            const text = { fontFamily: 'var(--mono)', fontSize: 10, fill: top ? 'var(--text)' : 'var(--muted)' } as const;
            return (
              <g key={wd}>
                {v === null
                  ? <text x={x + bw / 2} y={112} textAnchor="middle" style={text}>–</text>
                  : <>
                      <rect x={x} y={120 - h} width={bw} height={Math.max(h, 2)} rx="5" fill={top ? 'var(--accent)' : 'var(--raised)'}><title>{fmt(v)}</title></rect>
                      <text x={x + bw / 2} y={114 - h} textAnchor="middle" style={text}>{Math.round(v / 100)}</text>
                    </>}
                <text x={x + bw / 2} y={140} textAnchor="middle" style={{ ...text, fill: 'var(--muted)' }}>{dfmt(weekdayDate(wd), { weekday: 'short' })}</text>
              </g>
            );
          })}
        </svg>
      </Glass>

      {/* 6. spending */}
      <Glass as="section" aria-label={t('reports.spending')} style={card}>
        <h2 style={h2}>{t('reports.spending')}</h2>
        {spending.length === 0 && <span style={{ fontSize: 13, color: 'var(--muted)' }}>{t('reports.noSpending')}</span>}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {spending.map((s, i) => (
            <div key={s.categoryId} data-testid="spending-row" style={listRow(i === 0)}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{catName(s.categoryId)}</span>
                <span aria-hidden="true" style={{ display: 'block', height: 4, borderRadius: 2, marginTop: 4, background: 'var(--out)', opacity: 0.8, width: `${(s.cents / spendMax) * 100}%` }} />
              </span>
              <span style={mono}>{fmt(s.cents)}</span>
              <span style={{ width: 58, textAlign: 'right' }}>{vs(s.cents, s.before, false, false)}</span>
            </div>
          ))}
        </div>
        {supplierRows.length > 0 && (
          <>
            <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{t('reports.topSuppliers')}</span>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {supplierRows.map((r, i) => (
                <div key={r.supplierId} data-testid="supplier-row" style={listRow(i === 0)}>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{supName(r.supplierId)}</span>
                  <span style={mono}>{fmt(r.cents)}</span>
                  <span style={{ ...mono, width: 58, fontSize: 12, color: 'var(--label)' }}>{Math.round(r.share * 100)}%</span>
                </div>
              ))}
            </div>
          </>
        )}
      </Glass>

      {/* 7. cash control */}
      <Glass as="section" aria-label={t('reports.cashControl')} style={card}>
        <h2 style={h2}>{t('reports.cashControl')}</h2>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {[
            { k: t('reports.takenOut'), v: fmt(cash.takenOut), c: 'var(--text)', id: 'taken-out' },
            { k: t('reports.paidFromTill'), v: fmt(cash.spent), c: cash.spent ? 'var(--out)' : 'var(--text)', id: 'paid-from-till' },
            ...(cash.lastDate ? [{ k: t('reports.leftOn', { date: dfmt(cash.lastDate, { day: 'numeric', month: 'short' }) }), v: fmt(cash.left ?? 0), c: 'var(--accent)', id: 'left-in-till' }] : []),
            { k: t('reports.billsPaid'), v: fmt(billsPaid), c: 'var(--text)', id: 'cash-out' },
          ].map((r, i) => (
            <div key={r.id} style={listRow(i === 0)}>
              <span style={{ flex: 1, minWidth: 0 }}>{r.k}</span>
              <span data-testid={r.id} style={{ ...mono, color: r.c }}>{r.v}</span>
            </div>
          ))}
        </div>
      </Glass>

      {/* 8. export */}
      <button type="button" className="glass" disabled={busy} onClick={() => void doExport()} style={{
        minHeight: 56, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        font: '500 16px var(--sans)', color: 'var(--text)',
      }}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--in)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16v16H4z" /><path d="M4 10h16M10 4v16" /></svg>
        {busy ? t('reports.exporting') : t('reports.export')}
      </button>
      <div role="status" style={{ minHeight: 18, textAlign: 'center', fontSize: 13, color: 'var(--label)' }}>{message}</div>
    </div>
  );
}
