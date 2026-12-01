import type { CashUp, Cents, Entry, Id, ISODate } from './types';
import { cashupRole, cashupTotals, isTillEntry } from './cashup';
import { previousRange, periodRange } from './period';
import { byCategory, series, shownAmount } from './totals';

type View = 'incl' | 'excl';
export type ReportPeriod = 'week' | 'month' | 'year';
type Range = { from: ISODate; to: ISODate };

const live = (entries: Entry[], r: Range) => entries.filter((e) => !e.deleted && e.date >= r.from && e.date <= r.to);

/** The week / month / year `back` periods before the one containing `today`. */
export function reportRange(period: ReportPeriod, today: ISODate, ws: 0 | 1, back: number): Range {
  let r = periodRange(period, today, ws);
  for (let i = 0; i < back; i++) r = previousRange(period, r.from, ws);
  return r;
}

/** Money in by source: the till split by how it was paid, each delivery app, and income typed by hand. */
export function salesSources(entries: Entry[], r: Range, view: View) {
  const s = { cash: 0, card: 0, tickets: 0, other: 0 };
  const apps = new Map<string, Cents>();
  for (const e of live(entries, r)) {
    if (e.kind !== 'income') continue;
    const c = shownAmount(e, view).cents, role = cashupRole(e);
    if (role === 'cash' || role === 'card' || role === 'tickets') s[role] += c;
    else if (role.startsWith('delivery:')) apps.set(role.slice(9), (apps.get(role.slice(9)) ?? 0) + c);
    else s.other += c;
  }
  return { ...s, apps: [...apps].map(([app, cents]) => ({ app, cents })).sort((a, b) => b.cents - a.cents) };
}

/**
 * What the Evolution chart can follow: 'till', 'delivery', 'app:<name>', 'pay:cash|card|tickets',
 * 'profit' or 'cat:<categoryId>'. One value per day (week/month) or per month (year).
 */
export function trend(entries: Entry[], r: Range, period: ReportPeriod, view: View, ws: 0 | 1, key: string) {
  const match: (e: Entry) => boolean =
    key === 'till' ? isTillEntry
    : key === 'delivery' ? (e) => cashupRole(e).startsWith('delivery:')
    : key.startsWith('app:') ? (e) => cashupRole(e) === `delivery:${key.slice(4)}`
    : key.startsWith('pay:') ? (e) => cashupRole(e) === key.slice(4)
    : key.startsWith('cat:') ? (e) => e.categoryId === key.slice(4)
    : () => true;
  return series(entries.filter(match), r.from, r.to, period === 'year' ? 'month' : 'day', view, ws)
    .map((d) => ({ label: d.label, cents: key === 'profit' ? d.profit : d.in + d.out }));
}

/** Average till per weekday (0 = Sunday), over the days that had a till; null for a weekday never open. */
export function weekdayTill(entries: Entry[], r: Range, view: View): (Cents | null)[] {
  const perDay = new Map<ISODate, Cents>();
  for (const e of live(entries, r)) if (isTillEntry(e)) perDay.set(e.date, (perDay.get(e.date) ?? 0) + shownAmount(e, view).cents);
  const sums = Array<number>(7).fill(0), counts = Array<number>(7).fill(0);
  for (const [d, c] of perDay) {
    if (c === 0) continue;
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    sums[wd] += c; counts[wd]++;
  }
  return sums.map((s, i) => (counts[i] ? Math.round(s / counts[i]) : null));
}

/** Spending per category now and in the period before, biggest first; categories that stopped come last. */
export function spendingChanges(entries: Entry[], r: Range, before: Range, view: View) {
  const prev = new Map(byCategory(entries, before.from, before.to, view).map((c) => [c.categoryId, c.cents]));
  const rows: { categoryId: Id; cents: Cents; before: Cents }[] = byCategory(entries, r.from, r.to, view)
    .map((c) => ({ categoryId: c.categoryId, cents: c.cents, before: prev.get(c.categoryId) ?? 0 }));
  for (const [id, cents] of prev) if (!rows.some((x) => x.categoryId === id)) rows.push({ categoryId: id, cents: 0, before: cents });
  return rows;
}

/** The cash side of the period's cash-ups. `left` is what stayed in the till after the last one. */
export function cashControl(cashups: CashUp[], r: Range) {
  const days = cashups.filter((c) => !c.deleted && c.date >= r.from && c.date <= r.to).sort((a, b) => (a.date < b.date ? -1 : 1));
  const last = days[days.length - 1];
  return {
    takenOut: days.reduce((s, c) => s + c.takenOut, 0),
    spent: days.reduce((s, c) => s + cashupTotals(c).spentTotal, 0),
    left: last ? cashupTotals(last).staysInTill : null,
    lastDate: last?.date ?? null,
  };
}
