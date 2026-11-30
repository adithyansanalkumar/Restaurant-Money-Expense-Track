import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/db';
import { seedDefaults } from '../db/repo';
import { saveCashUp } from '../db/cashupRepo';
import { formatMoney } from '../domain/money';
import { nov30 } from '../domain/__fixtures__/cashup';

const drive = vi.hoisted(() => ({
  ensureFolder: vi.fn(async (name: string, parent?: string) => `${name}@${parent ?? 'root'}`),
  uploadOrReplace: vi.fn(async (_n: string, _p: string, _b: Blob, _m: string) => ({ id: 'x', version: '1' })),
}));
vi.mock('../sync/drive', async (orig) => ({ ...(await orig<typeof import('../sync/drive')>()), ...drive }));
vi.mock('../sync/share', async (orig) => ({ ...(await orig<typeof import('../sync/share')>()), ledgerParentFolder: async () => 'F1' }));
const auth = vi.hoisted(() => ({ email: 'adi@x.com' as string | null }));
vi.mock('../sync/auth', async (orig) => ({ ...(await orig<typeof import('../sync/auth')>()), currentEmail: async () => auth.email }));

import { Offline } from '../sync/auth';
import { cashupNoteName, flushPendingCashUpNotes, formatCashUpNote, writeCashUpNote } from './cashupNote';

const money = (c: number) => formatMoney(c, 'EUR', 'en');
const catName = (id: string) => ({ 'cat:expense:9': 'Wages', 'cat:expense:3': 'Groceries' }[id] ?? id);
const { id: _i, updatedAt: _u, deviceId: _d, deleted: _x, ...input } = nov30;
const pending = async () => (await db.meta.get('cashupNotesPending'))?.value;

describe('formatCashUpNote', () => {
  const text = formatCashUpNote(nov30, catName, money, 'en');
  const lines = text.split('\n');

  it('reads like the paper note', () => {
    expect(lines[0]).toBe('CASH-UP · Mon 30 Nov 2026');
    expect(text).toContain('Nizar (Wages)');
    expect(lines.filter((l) => l.startsWith('Just Eat'))).toHaveLength(2);
    expect(text).not.toContain('Uber Eats');
    expect(lines.find((l) => l.startsWith('GLOBAL TOTAL'))).toMatch(/€1,013\.70$/);
    expect(lines.find((l) => l.startsWith('Stays in till'))).toMatch(/€86\.00$/);
  });

  it('right-aligns every amount line to one width', () => {
    const amountLines = lines.slice(1).filter((l) => l.trim() !== '');
    expect(new Set(amountLines.map((l) => l.length)).size).toBe(1);
  });
});

it('names the file by day', () => {
  expect(cashupNoteName('2026-11-30', 'en')).toBe('30 Nov 2026.txt');
});

describe('writeCashUpNote', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await seedDefaults();
    await saveCashUp(input);
    auth.email = 'adi@x.com';
    drive.uploadOrReplace.mockReset().mockResolvedValue({ id: 'x', version: '1' });
  });

  it('writes into Cash-up/<month>', async () => {
    expect(await writeCashUpNote('2026-11-30')).toBe('written');
    const [name, parent, blob] = drive.uploadOrReplace.mock.calls[0];
    expect(name).toBe('30 Nov 2026.txt');
    expect(parent).toBe('2026-11@Cash-up@F1');
    expect(await (blob as Blob).text()).toContain('GLOBAL TOTAL');
  });

  it('skips when not signed in', async () => {
    auth.email = null;
    expect(await writeCashUpNote('2026-11-30')).toBe('skipped');
    expect(await pending()).toBeUndefined();
  });

  it('queues when offline and flushes later', async () => {
    drive.uploadOrReplace.mockRejectedValueOnce(new Offline());
    expect(await writeCashUpNote('2026-11-30')).toBe('queued');
    expect(await pending()).toEqual(['2026-11-30']);
    expect(await flushPendingCashUpNotes()).toBe(1);
    expect(await pending()).toEqual([]);
  });
});
