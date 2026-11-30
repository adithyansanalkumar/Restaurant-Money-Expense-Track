import type { CashUp, Category, Cents, Entry, ISODate } from './types';

export const DEFAULT_DELIVERY_APPS = ['Uber Eats', 'Deliveroo'];

export const cashupId = (date: ISODate): string => `cashup:${date}`;

export type CashUpTotals = {
  inTill: Cents; cashSales: Cents; spentTotal: Cents; restaurant: Cents;
  deliveryTotal: Cents; global: Cents; staysInTill: Cents;
};

type Figures = Pick<CashUp, 'notes' | 'coins' | 'leftYesterday' | 'card' | 'tickets' | 'spent' | 'delivery' | 'takenOut'>;

/** The owner's paper method: spent money is added back because it left the till before the count. */
export function cashupTotals(c: Figures): CashUpTotals {
  const inTill = c.notes + c.coins;
  const cashSales = inTill - c.leftYesterday;
  const spentTotal = c.spent.reduce((s, l) => s + l.amount, 0);
  const restaurant = cashSales + c.card + c.tickets + spentTotal;
  const deliveryTotal = c.delivery.reduce((s, l) => s + l.amount, 0);
  return { inTill, cashSales, spentTotal, restaurant, deliveryTotal, global: restaurant + deliveryTotal, staysInTill: inTill - c.takenOut };
}

/** What stayed in the till after the latest live cash-up before `date`. */
export function carryOver(all: CashUp[], date: ISODate): { amount: Cents; from: ISODate | null } {
  const prev = all.filter((c) => !c.deleted && c.date < date).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return prev ? { amount: cashupTotals(prev).staysInTill, from: prev.date } : { amount: 0, from: null };
}

export type EntryDraft = Omit<Entry, 'updatedAt' | 'deviceId' | 'deleted'>;

function incomeCategory(cats: Category[], name: string): Category | undefined {
  const live = cats.filter((c) => c.kind === 'income' && !c.archived && !c.deleted);
  return live.find((c) => c.name === name) ?? live[0];
}

/** The collection and expense entries a cash-up stands for, with ids derived from the date. */
export function cashupEntries(c: CashUp, cats: Category[]): EntryDraft[] {
  const t = cashupTotals(c);
  const cid = cashupId(c.date);
  const dine = incomeCategory(cats, 'Dine-in');
  const deliv = incomeCategory(cats, 'Delivery apps');
  const base = { date: c.date, status: 'paid' as const, cashupId: cid, createdBy: c.createdBy };
  const income = (role: string, amount: Cents, method: Entry['method'], cat: Category | undefined, note?: string): EntryDraft => ({
    ...base, id: `${cid}:${role}`, kind: 'income', amountIncl: amount, method,
    categoryId: cat?.id ?? '', channel: cat?.name ?? '', ...(note ? { note } : {}),
  });
  const out: EntryDraft[] = [];
  const cash = t.cashSales + t.spentTotal;
  if (cash !== 0) out.push(income('cash', cash, 'cash', dine));
  if (c.card > 0) out.push(income('card', c.card, 'card', dine));
  if (c.tickets > 0) out.push(income('tickets', c.tickets, 'other', dine));
  const perApp = new Map<string, Cents>();
  for (const l of c.delivery) perApp.set(l.app, (perApp.get(l.app) ?? 0) + l.amount);
  for (const [app, amount] of perApp) if (amount > 0) out.push(income(`delivery:${app}`, amount, 'transfer', deliv, app));
  for (const l of c.spent) {
    if (l.amount > 0) {
      out.push({ ...base, id: `${cid}:spent:${l.id}`, kind: 'expense', amountIncl: l.amount, method: 'cash', categoryId: l.categoryId, note: l.name });
    }
  }
  return out;
}

/** What a generated entry stands for in its cash-up: 'cash', 'card', 'tickets', 'delivery:<app>', 'spent:<line>'; '' for hand-entered. */
export const cashupRole = (e: Entry): string => (e.cashupId ? e.id.slice(e.cashupId.length + 1) : '');

/** The till part of a cash-up (cash + card + tickets): the day's "Caisse total". */
export const isTillEntry = (e: Entry): boolean => e.kind === 'income' && ['cash', 'card', 'tickets'].includes(cashupRole(e));

/** "2026-11-30" -> "30/11/26". */
export const shortDate = (d: ISODate) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

/**
 * For lists only: each cash-up's till entries become one row titled `tillLabel(date)` (summed).
 * Delivery entries are titled by app, or, with `mergeDelivery`, summed into one row per cash-up.
 * The stored entries are untouched.
 */
export function groupCashupRows(entries: Entry[], tillLabel: (date: ISODate) => string, mergeDelivery = false): Entry[] {
  const out: Entry[] = [];
  const merged = new Map<string, Entry>();
  const add = (key: string, e: Entry, make: () => Entry) => {
    const row = merged.get(key);
    if (row) { row.amountIncl += e.amountIncl; row.updatedAt = Math.max(row.updatedAt, e.updatedAt); return; }
    const first = make();
    merged.set(key, first);
    out.push(first);
  };
  for (const e of entries) {
    const role = cashupRole(e);
    if (isTillEntry(e)) {
      add(`${e.cashupId}:till`, e, () => ({ ...e, id: `${e.cashupId}:till`, channel: tillLabel(e.date), amountExcl: undefined, note: undefined }));
    } else if (role.startsWith('delivery:')) {
      if (mergeDelivery) add(`${e.cashupId}:delivery`, e, () => ({ ...e, id: `${e.cashupId}:delivery`, amountExcl: undefined, note: undefined }));
      else out.push({ ...e, channel: e.note || e.channel, note: undefined });
    } else out.push(e);
  }
  return out;
}
