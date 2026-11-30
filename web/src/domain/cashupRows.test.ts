import { expect, test } from 'vitest';
import { groupCashupRows, isTillEntry, shortDate } from './cashup';
import type { Entry } from './types';

const base = { date: '2026-11-29', status: 'paid', updatedAt: 1, deviceId: 'd', deleted: false, createdBy: 'me', categoryId: 'dine', channel: 'Dine-in' } as const;
const e = (id: string, amount: number, extra: Partial<Entry> = {}): Entry =>
  ({ ...base, id, kind: 'income', amountIncl: amount, method: 'cash', ...extra }) as Entry;
const cid = 'cashup:2026-11-29';

test('a cash-up shows one till row, delivery rows by app, other entries unchanged', () => {
  const rows = groupCashupRows([
    e(`${cid}:cash`, 59300, { cashupId: cid }),
    e(`${cid}:card`, 25000, { cashupId: cid, method: 'card' }),
    e(`${cid}:tickets`, 15000, { cashupId: cid, method: 'other' }),
    e(`${cid}:delivery:Uber Eats`, 2500, { cashupId: cid, channel: 'Delivery apps', note: 'Uber Eats' }),
    e(`${cid}:delivery:Deliveroo`, 2500, { cashupId: cid, channel: 'Delivery apps', note: 'Deliveroo' }),
    e(`${cid}:spent:x`, 400, { cashupId: cid, kind: 'expense', note: 'Bread' }),
    e('hand', 1000),
  ], (d) => `Caisse (${d})`);
  expect(rows.map((r) => [r.channel, r.amountIncl])).toEqual([
    ['Caisse (2026-11-29)', 99300], ['Uber Eats', 2500], ['Deliveroo', 2500], ['Dine-in', 400], ['Dine-in', 1000],
  ]);
});

test('only cash, card and tickets count as the till', () => {
  expect(isTillEntry(e(`${cid}:card`, 1, { cashupId: cid }))).toBe(true);
  expect(isTillEntry(e(`${cid}:delivery:Uber Eats`, 1, { cashupId: cid }))).toBe(false);
  expect(isTillEntry(e('cash', 1))).toBe(false);
});

test('recent activity can sum the delivery apps into one row', () => {
  const rows = groupCashupRows([
    e(`${cid}:delivery:Uber Eats`, 2500, { cashupId: cid, channel: 'Delivery apps', note: 'Uber Eats' }),
    e(`${cid}:delivery:Deliveroo`, 3000, { cashupId: cid, channel: 'Delivery apps', note: 'Deliveroo' }),
  ], shortDate, true);
  expect(rows.map((r) => [r.channel, r.amountIncl])).toEqual([['Delivery apps', 5500]]);
  expect(shortDate('2026-11-30')).toBe('30/11/26');
});
