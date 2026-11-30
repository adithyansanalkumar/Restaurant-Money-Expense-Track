import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Glass } from '../ui/Glass';
import type { Route } from '../ui/router';
import { useMoney } from '../ui/useMoney';
import { getCashupDay, setCashupDay } from '../ui/cashupDay';
import { businessDayISO } from '../domain/businessDay';
import { DEFAULT_DELIVERY_APPS, carryOver, cashupTotals } from '../domain/cashup';
import { parseAmount } from '../domain/money';
import type { CashUp as CashUpRow, Category, Cents, ISODate } from '../domain/types';
import { deleteCashUp, handEnteredCount, listCashUps, saveCashUp } from '../db/cashupRepo';
import { listLive } from '../db/repo';
import { writeCashUpNote } from '../export/cashupNote';
import { currentEmail } from '../sync/auth';
import { useSyncStatus } from '../sync/sync';
import { t, useLanguage } from '../i18n';

type SpentForm = { id: string; name: string; amount: string; categoryId: string };
type DeliveryForm = { id: string; app: string; amount: string };
type Form = {
  notes: string; coins: string; left: string; leftManual: boolean; card: string; tickets: string; takenOut: string;
  spent: SpentForm[]; delivery: DeliveryForm[];
};

const IN = 'var(--in)';
const OUT = 'var(--out)';
const MUTED = 'var(--muted)';
const LABEL = 'var(--label)';
const LINE = '1px solid var(--line)';
const mono: CSSProperties = { fontFamily: 'var(--mono)', fontVariantNumeric: 'tabular-nums' };
const section: CSSProperties = { borderRadius: 16, padding: '8px 16px', display: 'flex', flexDirection: 'column' };
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 };
const sumRow: CSSProperties = { ...rowStyle, borderTop: LINE, color: 'var(--text)' };
const linkBtn: CSSProperties = { minHeight: 44, border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 14, padding: 0, textAlign: 'left' };

/** '' counts as 0; anything parseAmount rejects is invalid (null). */
const cents = (s: string): Cents | null => (s.trim() === '' ? 0 : parseAmount(s));
const num = (s: string): Cents => cents(s) ?? 0;
const newId = () => Math.random().toString(36).slice(2, 10);

function addDays(iso: ISODate, n: number): ISODate {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function CashUp({ onGo }: { onGo: (r: Route) => void }) {
  const lang = useLanguage();
  const { fmt, locale } = useMoney();
  const { revision } = useSyncStatus();
  const today = businessDayISO(new Date());
  const [date, setDate] = useState<ISODate>(() => getCashupDay() ?? today);
  const [all, setAll] = useState<CashUpRow[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [hand, setHand] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const formDate = useRef<ISODate | null>(null);

  const sep = useMemo(() => new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? ',', [locale]);
  const toText = (c: Cents) => (c ? (c / 100).toFixed(2).replace('.', sep) : '');
  const dayLabel = (iso: ISODate, opts: Intl.DateTimeFormatOptions) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(y, m - 1, d)));
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      const [rows, c, h] = await Promise.all([listCashUps(), listLive<Category>('categories'), handEnteredCount(date)]);
      if (!live) return;
      setAll(rows);
      setCats(c);
      setHand(h);
      // A sync (revision bump) refreshes the lists only: rebuilding the form would wipe what the owner is typing.
      if (formDate.current === date) return;
      formDate.current = date;
      setConfirmDelete(false);
      const ex = rows.find((r) => r.date === date);
      setForm(ex ? {
        notes: toText(ex.notes), coins: toText(ex.coins), left: toText(ex.leftYesterday), leftManual: ex.leftYesterdayManual,
        card: toText(ex.card), tickets: toText(ex.tickets), takenOut: toText(ex.takenOut),
        spent: ex.spent.map((l) => ({ ...l, amount: toText(l.amount) })),
        delivery: ex.delivery.map((l) => ({ ...l, amount: toText(l.amount) })),
      } : {
        notes: '', coins: '', left: '', leftManual: false, card: '', tickets: '', takenOut: '', spent: [],
        delivery: DEFAULT_DELIVERY_APPS.map((app) => ({ id: newId(), app, amount: '' })),
      });
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, revision]);

  const carry = useMemo(() => carryOver(all, date), [all, date]);
  const expenseCats = cats.filter((c) => c.kind === 'expense' && !c.archived);
  const existing = all.some((r) => r.date === date);

  if (!form) return <div />;

  const leftText = form.leftManual ? form.left : toText(carry.amount);
  const figures = {
    notes: num(form.notes), coins: num(form.coins), leftYesterday: num(leftText), card: num(form.card), tickets: num(form.tickets),
    takenOut: num(form.takenOut),
    spent: form.spent.map((l) => ({ id: l.id, name: l.name.trim(), amount: num(l.amount), categoryId: l.categoryId })),
    delivery: form.delivery.map((l) => ({ id: l.id, app: l.app.trim(), amount: num(l.amount) })),
  };
  const tot = cashupTotals(figures);
  const texts = [form.notes, form.coins, leftText, form.card, form.tickets, form.takenOut, ...form.spent.map((l) => l.amount), ...form.delivery.map((l) => l.amount)];
  const invalid = texts.some((s) => cents(s) === null);

  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  const setSpent = (i: number, p: Partial<SpentForm>) => set({ spent: form.spent.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const setDelivery = (i: number, p: Partial<DeliveryForm>) => set({ delivery: form.delivery.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  // "Mon 30" in every language (Intl alone gives "30 Mon" in English).
  const shortDay = (iso: ISODate) => `${dayLabel(iso, { weekday: 'short' })} ${Number(iso.slice(8))}`;

  const save = async () => {
    setBusy(true);
    try {
      await saveCashUp({
        ...figures,
        date,
        leftYesterdayManual: form.leftManual,
        spent: figures.spent.filter((l) => l.amount !== 0 || l.name),
        delivery: figures.delivery.filter((l) => l.app),
        createdBy: (await currentEmail()) ?? '',
      });
      void writeCashUpNote(date).catch(() => {});
      setCashupDay(null);
      onGo('home');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    await deleteCashUp(date);
    setCashupDay(null);
    onGo('home');
  };

  const money = (c: Cents, testId?: string, color?: string) => (
    <span data-testid={testId} style={{ ...mono, color: c < 0 ? OUT : color }}>{fmt(c)}</span>
  );
  const field = (label: string, value: string, onChange: (v: string) => void, opts: { auto?: boolean } = {}) => {
    const bad = cents(value) === null;
    return (
      <input aria-label={label} inputMode="decimal" className="field" value={value} placeholder="0"
        onChange={(e) => onChange(e.target.value)}
        style={{ ...mono, width: 120, height: 40, borderRadius: 8, padding: '0 12px', textAlign: 'right', fontSize: 15, color: opts.auto ? LABEL : 'var(--text)',
          borderStyle: opts.auto ? 'dashed' : 'solid', borderColor: bad ? OUT : undefined }} />
    );
  };
  const row = (label: ReactNode, control: ReactNode, style = rowStyle) => (
    <div style={style}><span style={{ color: LABEL, fontSize: 14, minWidth: 0 }}>{label}</span>{control}</div>
  );
  const head = (label: string, total: ReactNode) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: LABEL, padding: '8px 0 4px' }}><span>{label}</span>{total}</div>
  );

  const strip = [4, 3, 2, 1, 0].map((n) => addDays(today, -n));
  const parts: [string, Cents, string][] = [
    [t('cashup.cashPlusSpent'), tot.cashSales + tot.spentTotal, IN],
    [t('cashup.card'), figures.card, 'var(--label)'],
    [t('cashup.tickets'), figures.tickets, '#6e6e73'],
    [t('cashup.delivery'), tot.deliveryTotal, 'var(--accent)'],
  ];
  const positive = parts.reduce((s, [, v]) => s + Math.max(0, v), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520, margin: '0 auto', paddingBottom: 200, color: 'var(--text)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <button type="button" onClick={() => { setCashupDay(null); onGo('home'); }} style={{ ...linkBtn, color: LABEL }}>{t('cashup.back')}</button>
        <button type="button" onClick={() => setPicking(!picking)} aria-label={t('cashup.pickDate')}
          style={{ border: 0, background: 'transparent', color: 'var(--text)', fontSize: 20, fontWeight: 500, minHeight: 44 }}>
          {t('cashup.title')} · {dayLabel(date, { day: 'numeric', month: 'short' })}
        </button>
        <span style={{ width: 44 }} />
      </div>
      {picking && (
        <input type="date" className="field" aria-label={t('cashup.pickDate')} value={date} max={today}
          onChange={(e) => { if (e.target.value) { setDate(e.target.value); setPicking(false); } }}
          style={{ height: 44, borderRadius: 10, padding: '0 12px', color: 'var(--text)' }} />
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 4 }}>
        {strip.map((d) => {
          const on = d === date;
          const saved = all.some((r) => r.date === d);
          return (
            <button key={d} type="button" aria-pressed={on} onClick={() => setDate(d)}
              style={{ minHeight: 48, border: 0, borderRadius: 8, background: on ? 'var(--raised)' : 'var(--card)', color: on ? 'var(--text)' : MUTED, fontSize: 12,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
              {shortDay(d)}
              <i aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 3, background: saved ? IN : 'transparent', border: saved ? 0 : `1px solid ${MUTED}` }} />
            </button>
          );
        })}
      </div>

      {hand > 0 && (
        <div role="note" style={{ fontSize: 13, color: LABEL, border: LINE, borderRadius: 10, padding: '8px 12px' }}>{t('cashup.handNotice', { n: hand })}</div>
      )}

      <Glass style={section}>
        {head(t('cashup.tillCount'), money(tot.cashSales))}
        {row(t('cashup.notes'), field(t('cashup.notes'), form.notes, (v) => set({ notes: v })))}
        {row(t('cashup.coins'), field(t('cashup.coins'), form.coins, (v) => set({ coins: v })))}
        {row(t('cashup.inTill'), money(tot.inTill), sumRow)}
        {row(
          <span style={{ display: 'flex', flexDirection: 'column' }}>
            − {t('cashup.leftYesterday')}
            {!form.leftManual && carry.from && (
              <span data-testid="leftFrom" style={{ ...mono, fontSize: 11, color: MUTED }}>{t('cashup.from', { day: shortDay(carry.from) })}</span>
            )}
          </span>,
          field(t('cashup.leftYesterday'), leftText, (v) => set({ left: v, leftManual: true }), { auto: !form.leftManual }),
        )}
        {row(t('cashup.cashSales'), money(tot.cashSales, 'cashSales'), sumRow)}
      </Glass>

      <Glass style={section}>
        {head(t('cashup.restaurant'), money(tot.restaurant))}
        {row(t('cashup.card'), field(t('cashup.card'), form.card, (v) => set({ card: v })))}
        {row(t('cashup.tickets'), field(t('cashup.tickets'), form.tickets, (v) => set({ tickets: v })))}
        {form.spent.map((l, i) => (
          <div key={l.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 0', borderTop: LINE }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input aria-label={t('cashup.spentName')} placeholder={t('cashup.spentName')} className="field" value={l.name}
                onChange={(e) => setSpent(i, { name: e.target.value })}
                style={{ flex: 1, minWidth: 0, height: 40, borderRadius: 8, padding: '0 12px', color: 'var(--text)', fontSize: 14 }} />
              {field(t('cashup.amount'), l.amount, (v) => setSpent(i, { amount: v }))}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select aria-label={t('cashup.category')} className="field" value={l.categoryId} onChange={(e) => setSpent(i, { categoryId: e.target.value })}
                style={{ flex: 1, minWidth: 0, height: 36, borderRadius: 8, padding: '0 8px', color: LABEL, fontSize: 13 }}>
                {expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button type="button" onClick={() => set({ spent: form.spent.filter((_, j) => j !== i) })}
                style={{ ...linkBtn, color: MUTED, fontSize: 13 }}>{t('cashup.remove')}</button>
            </div>
          </div>
        ))}
        <button type="button" style={linkBtn}
          onClick={() => set({ spent: [...form.spent, { id: newId(), name: '', amount: '', categoryId: expenseCats[0]?.id ?? '' }] })}>
          {t('cashup.addSpent')}
        </button>
        {row(t('cashup.restaurantTotal'), money(tot.restaurant, 'restaurantTotal'), sumRow)}
      </Glass>

      <Glass style={section}>
        {head(t('cashup.delivery'), money(tot.deliveryTotal))}
        <datalist id="cashup-apps">{DEFAULT_DELIVERY_APPS.map((a) => <option key={a} value={a} />)}</datalist>
        {form.delivery.map((l, i) => (
          <div key={l.id} style={rowStyle}>
            <input aria-label={t('cashup.app')} list="cashup-apps" value={l.app} onChange={(e) => setDelivery(i, { app: e.target.value })}
              style={{ flex: 1, minWidth: 0, border: 0, background: 'transparent', color: LABEL, fontSize: 14, padding: 0 }} />
            {field(l.app || t('cashup.app'), l.amount, (v) => setDelivery(i, { amount: v }))}
          </div>
        ))}
        <button type="button" style={linkBtn}
          onClick={() => set({ delivery: [...form.delivery, { id: newId(), app: DEFAULT_DELIVERY_APPS[0], amount: '' }] })}>
          {t('cashup.addDelivery')}
        </button>
        {row(t('cashup.deliveryTotal'), money(tot.deliveryTotal), sumRow)}
      </Glass>

      <Glass style={section}>
        {head(t('cashup.close'), money(tot.staysInTill))}
        {row(t('cashup.inTill'), money(tot.inTill))}
        {row(`− ${t('cashup.takenOut')}`, field(t('cashup.takenOut'), form.takenOut, (v) => set({ takenOut: v })))}
        {row(t('cashup.stays'), money(tot.staysInTill, 'stays'), sumRow)}
      </Glass>

      {existing && (confirmDelete ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, border: LINE, borderRadius: 10, padding: 12 }}>
          <span style={{ fontSize: 14 }}>{t('cashup.deleteConfirm', { day: shortDay(date) })}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => void remove()} style={{ flex: 1, minHeight: 44, borderRadius: 10, border: 0, background: OUT, color: 'var(--text)' }}>{t('cashup.deleteYes')}</button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="glass" style={{ flex: 1, minHeight: 44, borderRadius: 10 }}>{t('cashup.cancel')}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirmDelete(true)} style={{ ...linkBtn, color: MUTED, alignSelf: 'center' }}>{t('cashup.delete')}</button>
      ))}

      <div className="glass-bar" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: '12px 16px calc(12px + env(safe-area-inset-bottom))', borderWidth: '1px 0 0', zIndex: 10 }}>
        <div style={{ maxWidth: 520, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span style={{ color: LABEL, fontSize: 13 }}>{t('cashup.global')}</span>
            <span data-testid="global" style={{ ...mono, fontSize: 24, fontWeight: 500, color: tot.global < 0 ? OUT : IN }}>{fmt(tot.global)}</span>
          </div>
          <div aria-hidden="true" style={{ display: 'flex', height: 4, gap: 2, borderRadius: 2, overflow: 'hidden' }}>
            {parts.map(([k, v, c]) => <div key={k} style={{ width: `${positive ? (Math.max(0, v) / positive) * 100 : 25}%`, background: c }} />)}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 16px', fontSize: 12, color: LABEL }}>
            {parts.map(([k, v]) => <span key={k} style={{ display: 'flex', justifyContent: 'space-between' }}>{k}<span style={{ ...mono, color: 'var(--text)' }}>{fmt(v)}</span></span>)}
          </div>
          <button type="button" disabled={invalid || busy} onClick={() => void save()}
            style={{ minHeight: 48, borderRadius: 10, border: 0, background: invalid ? 'var(--raised)' : 'var(--accent)', color: invalid ? MUTED : 'var(--on-accent)', fontSize: 16, fontWeight: 500 }}>
            {t('cashup.save', { day: shortDay(date) })}
          </button>
        </div>
      </div>
    </div>
  );
}
