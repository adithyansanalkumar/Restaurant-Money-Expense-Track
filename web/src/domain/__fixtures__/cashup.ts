import type { CashUp } from '../types';

/** The owner's paper note of 30 Nov: 250 cash, CB 350,60, TR 9, spent 204, Just Eat 200,10; 86 stays. */
export const nov30: CashUp = {
  id: 'cashup:2026-11-30', date: '2026-11-30', notes: 30000, coins: 3600, leftYesterday: 8600,
  leftYesterdayManual: false, card: 35060, tickets: 900,
  spent: [{ id: 's1', name: 'Nizar', amount: 20000, categoryId: 'cat:expense:9' }, { id: 's2', name: 'Achat', amount: 400, categoryId: 'cat:expense:3' }],
  delivery: [{ id: 'd1', app: 'Just Eat', amount: 17820 }, { id: 'd2', app: 'Just Eat', amount: 2190 }, { id: 'd3', app: 'Uber Eats', amount: 0 }],
  takenOut: 25000, createdBy: '', updatedAt: 1, deviceId: 'd', deleted: false,
};
