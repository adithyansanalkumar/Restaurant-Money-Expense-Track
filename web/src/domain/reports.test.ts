import { expect, test } from 'vitest';
import { cashControl, reportRange, salesSources, spendingChanges, trend, weekdayTill } from './reports';
import type { CashUp, Entry } from './types';

const b = { updatedAt: 1, deviceId: 'd', deleted: false, createdBy: 'u', status: 'paid' } as const;
const inc = (id: string, date: string, amount: number, extra: Partial<Entry> = {}): Entry =>
  ({ ...b, id, date, kind: 'income', amountIncl: amount, method: 'cash', categoryId: 'dine', ...extra }) as Entry;
const till = (date: string, role: string, amount: number) => inc(`cashup:${date}:${role}`, date, amount, { cashupId: `cashup:${date}` });
const out = (id: string, date: string, amount: number, categoryId: string) =>
  ({ ...b, id, date, kind: 'expense', amountIncl: amount, method: 'transfer', categoryId }) as Entry;
const entries: Entry[] = [
  till('2026-11-27', 'cash', 30000), till('2026-11-27', 'card', 50000), till('2026-11-27', 'tickets', 10000),
  till('2026-11-27', 'delivery:Uber Eats', 7000), till('2026-11-27', 'delivery:Deliveroo', 4000),
  till('2026-11-28', 'cash', 40000), till('2026-11-21', 'card', 60000),
  inc('hand', '2026-11-28', 5000),
  out('x1', '2026-11-25', 60000, 'march'), out('x0', '2026-10-20', 40000, 'march'), out('x2', '2026-10-05', 180000, 'rent'),
];
const nov = { from: '2026-11-01', to: '2026-11-30' }, oct = { from: '2026-10-01', to: '2026-10-31' };

test('ranges step back whole weeks, months and years', () => {
  expect(reportRange('month', '2026-11-30', 1, 1)).toEqual(oct);
  expect(reportRange('week', '2026-11-30', 1, 1)).toEqual({ from: '2026-11-23', to: '2026-11-29' });
  expect(reportRange('year', '2026-11-30', 1, 1)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
});

test('sales are split into till payment types, each app and hand-typed income', () => {
  const s = salesSources(entries, nov, 'incl');
  expect([s.cash, s.card, s.tickets, s.other]).toEqual([70000, 110000, 10000, 5000]);
  expect(s.apps).toEqual([{ app: 'Uber Eats', cents: 7000 }, { app: 'Deliveroo', cents: 4000 }]);
});

test('evolution follows one thing per day, or per month in year view', () => {
  const days = trend(entries, nov, 'month', 'incl', 1, 'till');
  expect(days).toHaveLength(30);
  expect(days.find((d) => d.label === '2026-11-27')?.cents).toBe(90000);
  expect(trend(entries, nov, 'month', 'incl', 1, 'delivery').reduce((s, d) => s + d.cents, 0)).toBe(11000);
  expect(trend(entries, nov, 'month', 'incl', 1, 'pay:card').reduce((s, d) => s + d.cents, 0)).toBe(110000);
  const months = trend(entries, { from: '2026-01-01', to: '2026-12-31' }, 'year', 'incl', 1, 'cat:march');
  expect(months.map((m) => m.cents).slice(9, 11)).toEqual([40000, 60000]);
});

test('weekday average only counts days the till was open', () => {
  const w = weekdayTill(entries, nov, 'incl');
  expect(w[5]).toBe(90000); // Friday 27 Nov
  expect(w[6]).toBe(50000); // Saturdays 21 and 28 Nov: 600 € and 400 €
  expect(w[1]).toBeNull();
});

test('spending lists each category with the period before, including ones that stopped', () => {
  expect(spendingChanges(entries, nov, oct, 'incl')).toEqual([
    { categoryId: 'march', cents: 60000, before: 40000 },
    { categoryId: 'rent', cents: 0, before: 180000 },
  ]);
});

test('cash control sums what left the till and keeps what stayed after the last day', () => {
  const c = (date: string, takenOut: number, spent: number[]): CashUp => ({
    ...b, id: `cashup:${date}`, date, notes: 50000, coins: 5000, leftYesterday: 0, leftYesterdayManual: false,
    card: 0, tickets: 0, delivery: [], takenOut, spent: spent.map((amount, i) => ({ id: String(i), name: 'x', amount, categoryId: 'march' })),
  });
  expect(cashControl([c('2026-11-28', 40000, [500]), c('2026-11-20', 0, [300, 200]), c('2026-10-30', 9999, [])], nov))
    .toEqual({ takenOut: 40000, spent: 1000, left: 15000, lastDate: '2026-11-28' });
});
