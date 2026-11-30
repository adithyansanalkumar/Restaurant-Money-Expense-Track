import { businessDayISO } from './businessDay';
import { carryOver, cashupEntries, cashupTotals } from './cashup';
import type { Category } from './types';
import { nov30 } from './__fixtures__/cashup';

test('30/11 paper note totals', () => {
  expect(cashupTotals(nov30)).toEqual({
    inTill: 33600, cashSales: 25000, spentTotal: 20400, restaurant: 81360,
    deliveryTotal: 20010, global: 101370, staysInTill: 8600,
  });
});

test('carryOver takes the latest earlier live day', () => {
  const nov29 = { ...nov30, id: 'cashup:2026-11-29', date: '2026-11-29' };
  const nov28 = { ...nov30, id: 'cashup:2026-11-28', date: '2026-11-28', takenOut: 0 };
  expect(carryOver([nov28, nov29, nov30], '2026-11-30')).toEqual({ amount: 8600, from: '2026-11-29' });
  expect(carryOver([{ ...nov29, deleted: true }, nov28], '2026-11-30')).toEqual({ amount: 33600, from: '2026-11-28' });
  expect(carryOver([], '2026-11-30')).toEqual({ amount: 0, from: null });
});

test('cashupEntries: cash includes spent, delivery summed per app, zero lines skipped', () => {
  const cats = [
    { id: 'cat:income:0', name: 'Dine-in', kind: 'income', archived: false },
    { id: 'cat:income:2', name: 'Delivery apps', kind: 'income', archived: false },
  ] as Category[];
  const byId = Object.fromEntries(cashupEntries(nov30, cats).map((x) => [x.id, x]));
  expect(Object.keys(byId).sort()).toEqual([
    'cashup:2026-11-30:card', 'cashup:2026-11-30:cash', 'cashup:2026-11-30:delivery:Just Eat',
    'cashup:2026-11-30:spent:s1', 'cashup:2026-11-30:spent:s2', 'cashup:2026-11-30:tickets',
  ]);
  expect(byId['cashup:2026-11-30:cash']).toMatchObject({ kind: 'income', method: 'cash', amountIncl: 45400, categoryId: 'cat:income:0', cashupId: 'cashup:2026-11-30', date: '2026-11-30', status: 'paid' });
  expect(byId['cashup:2026-11-30:tickets']).toMatchObject({ method: 'other', amountIncl: 900 });
  expect(byId['cashup:2026-11-30:delivery:Just Eat']).toMatchObject({ method: 'transfer', amountIncl: 20010, categoryId: 'cat:income:2', note: 'Just Eat' });
  expect(byId['cashup:2026-11-30:spent:s1']).toMatchObject({ kind: 'expense', method: 'cash', amountIncl: 20000, categoryId: 'cat:expense:9', note: 'Nizar' });
});

test('businessDayISO: before 05:00 is the previous day', () => {
  expect(businessDayISO(new Date(2026, 11, 1, 1, 30))).toBe('2026-11-30');
  expect(businessDayISO(new Date(2026, 11, 1, 5, 0))).toBe('2026-12-01');
  expect(businessDayISO(new Date(2026, 0, 1, 0, 10))).toBe('2025-12-31');
});
