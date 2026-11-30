import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { db } from './db';
import { listLive, put, seedDefaults } from './repo';
import { deleteCashUp, handEnteredCount, listCashUps, reconcileCashUpEntries, saveCashUp } from './cashupRepo';
import type { Entry } from '../domain/types';
import { nov30 } from '../domain/__fixtures__/cashup';

const { id: _id, updatedAt: _u, deviceId: _d, deleted: _x, ...input } = nov30;
const mine = async () => (await listLive<Entry>('entries')).filter((e) => e.cashupId === 'cashup:2026-11-30');
const sum = (es: Entry[], kind: Entry['kind']) => es.filter((e) => e.kind === kind).reduce((s, e) => s + e.amountIncl, 0);

beforeEach(async () => {
  vi.useRealTimers();
  await Promise.all(db.tables.map((t) => t.clear()));
  await seedDefaults();
});

it('saving the 30/11 cash-up creates its six entries', async () => {
  const c = await saveCashUp(input);
  expect(c.id).toBe('cashup:2026-11-30');
  const es = await mine();
  expect(es).toHaveLength(6);
  expect(sum(es, 'income')).toBe(101370);
  expect(sum(es, 'expense')).toBe(20400);
  expect(await listCashUps()).toHaveLength(1);
});

it('re-saving with fewer lines removes the old entries', async () => {
  await saveCashUp(input);
  await saveCashUp({ ...input, spent: [input.spent[0]], card: 0, delivery: [] });
  const es = await mine();
  expect(es.map((e) => e.id).sort()).toEqual(['cashup:2026-11-30:cash', 'cashup:2026-11-30:spent:s1', 'cashup:2026-11-30:tickets']);
  expect(es.find((e) => e.id === 'cashup:2026-11-30:cash')!.amountIncl).toBe(45000);
  expect(await listCashUps()).toHaveLength(1);
});

it('deleting a cash-up removes it and its entries', async () => {
  await saveCashUp(input);
  await deleteCashUp('2026-11-30');
  expect(await listCashUps()).toHaveLength(0);
  expect(await mine()).toHaveLength(0);
});

it('counts hand-entered income and cash expenses on the day', async () => {
  const base = { date: '2026-11-30', categoryId: 'x', createdBy: '' };
  await put<Entry>('entries', { ...base, kind: 'income', amountIncl: 1000, method: 'cash' });
  await put<Entry>('entries', { ...base, kind: 'expense', amountIncl: 500, method: 'card' });
  await saveCashUp(input);
  expect(await handEnteredCount('2026-11-30')).toBe(1);
});

it('fixing an earlier day updates the next day that follows it', async () => {
  await saveCashUp({ ...input, date: '2026-11-29' });                 // stays 8600
  await saveCashUp({ ...input, leftYesterday: 8600, leftYesterdayManual: false });
  await saveCashUp({ ...input, date: '2026-11-29', takenOut: 20000 }); // now stays 13600
  const next = (await listCashUps()).find((c) => c.date === '2026-11-30')!;
  expect(next.leftYesterday).toBe(13600);
  const cash = (await mine()).find((e) => e.id === 'cashup:2026-11-30:cash')!;
  expect(cash.amountIncl).toBe(33600 - 13600 + 20400);
});

it('reconcile removes generated entries another phone left behind', async () => {
  await saveCashUp(input);
  await put<Entry>('entries', { id: 'cashup:2026-11-30:spent:other', date: '2026-11-30', kind: 'expense', amountIncl: 20000,
    method: 'cash', categoryId: 'cat:expense:9', cashupId: 'cashup:2026-11-30', createdBy: '' });
  expect(await mine()).toHaveLength(7);
  await reconcileCashUpEntries();
  expect((await mine()).map((e) => e.id)).not.toContain('cashup:2026-11-30:spent:other');
  expect(await mine()).toHaveLength(6);
});
