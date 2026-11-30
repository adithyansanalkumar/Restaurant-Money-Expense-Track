import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Glass } from '../ui/Glass';
import { ProfitBars } from '../ui/charts/ProfitBars';
import { Donut } from '../ui/charts/Donut';
import { useMoney } from '../ui/useMoney';
import { todayISO } from '../domain/clock';
import { byCategory, bySupplier, cashOut, mostlyFallback, series, summarize } from '../domain/totals';
import type { Category, Entry, ISODate, Payment, Supplier } from '../domain/types';
import { listLive } from '../db/repo';
import { cashupRole, isTillEntry } from '../domain/cashup';
import { Segmented } from '../ui/Segmented';
import { t, useLanguage } from '../i18n';
import { exportExcel, exportFilename } from '../export/workbook';
import { shareOrDownload } from '../export/share';
import { saveExportToDrive } from '../export/drive';
import { currentEmail } from '../sync/auth';
import { isAdoptPending, useSyncStatus } from '../sync/sync';

type TrendBucket = 'day' | 'week' | 'month';
type Preset = '3M' | '6M' | '1Y' | 'custom';
const PRESETS: Preset[] = ['3M', '6M', '1Y', 'custom'];
const MONTHS: Record<'3M' | '6M' | '1Y', number> = { '3M': 3, '6M': 6, '1Y': 12 };
const COLORS = ['var(--accent)', '#cfcfd3', 'var(--label)', '#6e6e73', '#4a4a4f'];
const IN = 'var(--in)';
const OUT = 'var(--out)';
const field: CSSProperties = { minHeight: 44, borderRadius: 10, border: '1px solid var(--line-strong)', background: 'var(--line)', color: 'var(--text)', padding: '0 12px', font: '500 14px var(--sans)' };

/** First day of the month that is `back` months before the month of `today`. */
function monthsBack(today: ISODate, back: number): ISODate {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1 - back;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

export function Reports() {
  const lang = useLanguage();
  const { fmt, view } = useMoney();
  const [preset, setPreset] = useState<Preset>('6M');
  const today = todayISO();
  const [customFrom, setCustomFrom] = useState<ISODate>(monthsBack(today, 0));
  const [customTo, setCustomTo] = useState<ISODate>(today);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [pick, setPick] = useState('till');
  const [bucket, setBucket] = useState<TrendBucket>('week');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { revision } = useSyncStatus();

  useEffect(() => {
    let live = true;
    void (async () => {
      const [e, p, c, s] = await Promise.all([listLive<Entry>('entries'), listLive<Payment>('payments'), listLive<Category>('categories'), listLive<Supplier>('suppliers')]);
      if (live) { setEntries(e); setPayments(p); setCategories(c); setSuppliers(s); }
    })();
    return () => { live = false; };
  }, [revision]); // revision: a sync changed rows

  const range = preset === 'custom'
    ? { from: customFrom, to: customTo }
    : { from: monthsBack(today, MONTHS[preset] - 1), to: today };
  const valid = range.from <= range.to;

  const sum = useMemo(() => summarize(entries, range.from, range.to, view), [entries, range.from, range.to, view]);
  const data = useMemo(() => (valid ? series(entries, range.from, range.to, 'month', view) : []), [entries, range.from, range.to, view, valid]);
  const cash = useMemo(() => cashOut(payments, range.from, range.to), [payments, range.from, range.to]);
  const slices = useMemo(() => {
    const cats = byCategory(entries, range.from, range.to, view);
    const name = (id: string) => categories.find((c) => c.id === id)?.name ?? '';
    const top = cats.slice(0, 4).map((c, i) => ({ key: c.categoryId, label: name(c.categoryId), cents: c.cents, color: COLORS[i] }));
    const rest = cats.slice(4).reduce((s, c) => s + c.cents, 0);
    if (rest > 0) top.push({ key: ' other', label: t('reports.other'), cents: rest, color: COLORS[4] });
    return top;
  }, [entries, categories, range.from, range.to, view, lang]);
  // top 5 suppliers, then "Other" (the rest, and spending with no supplier), as a share of money out
  const supplierRows = useMemo(() => {
    const rows = bySupplier(entries, range.from, range.to, view);
    const name = (id: string) => suppliers.find((s) => s.id === id)?.name ?? '';
    const top = rows.slice(0, 5).map((r) => ({ key: r.supplierId, label: name(r.supplierId), cents: r.cents }));
    const shown = top.reduce((s, r) => s + r.cents, 0);
    if (sum.out - shown > 0) top.push({ key: ' other', label: t('reports.other'), cents: sum.out - shown });
    return top;
  }, [entries, suppliers, range.from, range.to, view, sum.out, lang]);

  // Evolution of one thing over the range: the till, one delivery app, or one category.
  const apps = useMemo(() => [...new Set(entries.map(cashupRole).filter((r) => r.startsWith('delivery:')).map((r) => r.slice(9)))].sort(), [entries]);
  const trendCat = pick.startsWith('cat:') ? categories.find((c) => c.id === pick.slice(4)) : undefined;
  const trend = useMemo(() => {
    if (!valid) return [];
    const match = pick === 'till' ? isTillEntry
      : pick.startsWith('app:') ? (e: Entry) => cashupRole(e) === `delivery:${pick.slice(4)}`
      : (e: Entry) => e.categoryId === pick.slice(4);
    return series(entries.filter(match), range.from, range.to, bucket, view).map((d) => ({ ...d, profit: d.in + d.out }));
  }, [entries, pick, bucket, view, range.from, range.to, valid]);
  const trendTotal = trend.reduce((s, d) => s + d.profit, 0);
  const trendLabel = (l: string) => {
    const [y, m, d = 1] = l.split('-').map(Number);
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', month: 'short', ...(l.length > 7 ? { day: 'numeric' } : {}) }).format(new Date(Date.UTC(y, m - 1, d)));
  };
  // Average over the days/weeks/months that had any money, so closed days don't drag it down.
  const trendActive = trend.filter((d) => d.profit !== 0).length;
  const usedCats = (kind: Category['kind']) => categories.filter((c) => c.kind === kind && (!c.archived || entries.some((e) => e.categoryId === c.id)));

  const monthFmt = (iso: string, opts: Intl.DateTimeFormatOptions) => {
    const [y, m] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(y, m - 1, 1)));
  };
  const rangeLabel = preset === 'custom' ? `${range.from} – ${range.to}` : `${monthFmt(range.from, { month: 'short' })} – ${monthFmt(range.to, { month: 'short' })}`;
  const labels: Record<Preset, string> = { '3M': t('reports.r3m'), '6M': t('reports.r6m'), '1Y': t('reports.r1y'), custom: t('reports.custom') };
  const totalSlices = slices.reduce((s, x) => s + x.cents, 0);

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>{t('reports.title')}</h1>
        <div className="glass" role="group" aria-label={t('reports.range')} style={{ display: 'flex', padding: 3, borderRadius: 16 }}>
          {PRESETS.map((p) => (
            <button key={p} type="button" aria-pressed={preset === p} onClick={() => setPreset(p)} style={{
              minHeight: 44, minWidth: 44, padding: '0 12px', border: 0, borderRadius: 21, background: preset === p ? 'var(--text)' : 'transparent',
              font: `${preset === p ? 500 : 400} 12px var(--sans)`, color: preset === p ? 'var(--bg)' : 'var(--label)',
            }}>{labels[p]}</button>
          ))}
        </div>
      </div>

      {preset === 'custom' && (
        <div style={{ display: 'flex', gap: 8 }}>
          <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--label)' }}>{t('reports.from')}
            <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} style={field} />
          </label>
          <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--label)' }}>{t('reports.to')}
            <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} style={field} />
          </label>
        </div>
      )}

      <Glass style={{ borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 13, color: 'var(--label)', fontWeight: 500 }}>{t('reports.profit', { range: rangeLabel })}</span>
          <span data-testid="range-profit" style={{ fontSize: 34, fontWeight: 500, color: sum.profit < 0 ? OUT : 'var(--text)' }}>{fmt(sum.profit, { sign: true })}</span>
        </div>
        <ProfitBars data={data} />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
          {data.map((d) => <span key={d.label}>{monthFmt(d.label + '-01', { month: 'short' })}</span>)}
        </div>
        {mostlyFallback(sum, view) ? (
          <div role="note" style={{ fontSize: 13, fontWeight: 500, color: 'var(--accent)', background: 'rgba(232,163,61,0.14)', border: '1px solid rgba(232,163,61,0.4)', borderRadius: 10, padding: '8px 12px' }}>{t('tax.mostlyIncl')}</div>
        ) : sum.fallbackCount > 0 && (
          <div style={{ fontSize: 12, color: 'var(--label)' }}>
            {sum.fallbackCount === 1 ? t('home.fallbackNoteOne') : t('home.fallbackNote', { n: sum.fallbackCount })}
          </div>
        )}
      </Glass>

      <Glass as="section" aria-label={t('reports.trend')} style={{ borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 13, fontWeight: 500, color: 'var(--label)' }}>{t('reports.trend')}</h2>
          <select className="field" aria-label={t('reports.trendWhat')} value={pick} onChange={(e) => setPick(e.target.value)}
            style={{ ...field, flex: 1, maxWidth: 220 }}>
            <optgroup label={t('cashup.title')}>
              <option value="till">{t('cashup.till')}</option>
              {apps.map((a) => <option key={a} value={`app:${a}`}>{a}</option>)}
            </optgroup>
            <optgroup label={t('reports.trendIn')}>
              {usedCats('income').map((c) => <option key={c.id} value={`cat:${c.id}`}>{c.name}</option>)}
            </optgroup>
            <optgroup label={t('reports.trendOut')}>
              {usedCats('expense').map((c) => <option key={c.id} value={`cat:${c.id}`}>{c.name}</option>)}
            </optgroup>
          </select>
        </div>
        <Segmented label={t('reports.trendStep')} value={bucket} onChange={setBucket} small
          options={[{ value: 'day', label: t('home.day') }, { value: 'week', label: t('home.week') }, { value: 'month', label: t('home.month') }]} />
        <div style={{ display: 'flex', gap: 24 }}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{t('reports.trendTotal')}</span>
            <span data-testid="trend-total" style={{ fontSize: 22, fontWeight: 500 }}>{fmt(trendTotal)}</span>
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{t('reports.trendAverage')}</span>
            <span style={{ fontSize: 22, fontWeight: 500, color: 'var(--label)' }}>{fmt(trendActive ? Math.round(trendTotal / trendActive) : 0)}</span>
          </span>
        </div>
        <ProfitBars data={trend} color={trendCat?.kind === 'expense' ? OUT : IN} />
        {trend.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
            <span>{trendLabel(trend[0].label)}</span><span>{trendLabel(trend[trend.length - 1].label)}</span>
          </div>
        )}
      </Glass>

      <Glass style={{ borderRadius: 16, padding: 16, display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ flex: 'none' }}>
          <Donut slices={slices} centerLabel={t('reports.moneyOut')} centerValue={fmt(sum.out)} />
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12 }}>
          {slices.length === 0 && <span style={{ color: 'var(--muted)' }}>{t('reports.noSpending')}</span>}
          {slices.map((s) => (
            <div key={s.key} data-testid="legend-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: s.color }} />
              <span style={{ flex: 1 }}>{s.label}</span>
              <span style={{ fontWeight: 500 }}>{Math.round((s.cents / totalSlices) * 100)}%</span>
            </div>
          ))}
        </div>
      </Glass>

      {supplierRows.length > 0 && (
        <Glass as="section" aria-label={t('reports.bySupplier')} style={{ borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 13, fontWeight: 500, color: 'var(--label)' }}>{t('reports.bySupplier')}</h2>
          {supplierRows.map((r) => (
            <div key={r.key} data-testid="supplier-row" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, minHeight: 28 }}>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
              <span style={{ fontWeight: 500 }}>{fmt(r.cents)}</span>
              <span style={{ width: 40, textAlign: 'right', fontWeight: 500, color: 'var(--label)' }}>{sum.out ? Math.round((r.cents / sum.out) * 100) : 0}%</span>
            </div>
          ))}
        </Glass>
      )}

      <Glass style={{ borderRadius: 16, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--label)' }}>{t('reports.cashOut')}</span>
        <span data-testid="cash-out" style={{ fontSize: 17, fontWeight: 500, color: OUT }}>{fmt(cash)}</span>
      </Glass>

      <button type="button" className="glass" disabled={busy || !valid} onClick={() => void doExport()} style={{
        minHeight: 56, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        font: '500 16px var(--sans)', color: 'var(--text)', borderColor: 'rgba(76,195,138,0.6)',
      }}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={IN} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16v16H4z" /><path d="M4 10h16M10 4v16" /></svg>
        {busy ? t('reports.exporting') : t('reports.export')}
      </button>
      <div role="status" style={{ minHeight: 18, textAlign: 'center', fontSize: 13, color: 'var(--label)' }}>{message}</div>
    </div>
  );
}
