import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db } from '../db/db';
import { setLanguage } from '../i18n';
import { put, seedDefaults } from '../db/repo';
import { saveShared } from '../settings/store';
import { formatMoney } from '../domain/money';
import { novemberEntries, novemberPayments } from '../domain/__fixtures__/november';
import type { CashUp, Category, Entry, Payment } from '../domain/types';
import { Reports } from './Reports';

vi.mock('../domain/clock', () => ({ todayISO: () => '2026-11-25' }));
const shareMock = vi.hoisted(() => vi.fn().mockResolvedValue('downloaded'));
vi.mock('../export/share', () => ({ shareOrDownload: shareMock }));
const driveMock = vi.hoisted(() => ({ save: vi.fn(async (_b: Blob, _n: string) => {}), email: null as string | null }));
vi.mock('../export/drive', () => ({ saveExportToDrive: (b: Blob, n: string) => driveMock.save(b, n) }));
vi.mock('../sync/auth', async (orig) => ({ ...(await orig<typeof import('../sync/auth')>()), currentEmail: async () => driveMock.email }));

const fmt = (c: number, sign = false) => formatMoney(c, 'EUR', 'fr-FR', { sign }).replace(/\s+/g, ' ');
const norm = (s: string | null) => (s ?? '').replace(/\s+/g, ' ');
const whole = (c: number, sign = false) => fmt(c, sign).replace(/[.,]\d{2}(?=\D*$)/, ''); // key numbers show whole euros

beforeEach(async () => {
  setLanguage('en');
  await Promise.all(db.tables.map((t) => t.clear()));
  await seedDefaults();
  await saveShared({ restaurantName: 'X', country: 'FR', currency: 'EUR', billLanguage: 'fra', taxView: 'incl', photoBackup: false, ocrMode: 'device' });
  for (const e of novemberEntries) await put<Entry>('entries', e);
  for (const p of novemberPayments) await put<Payment>('payments', { ...p, date: '2026-11-20' });
  shareMock.mockClear();
  driveMock.save.mockClear().mockResolvedValue(undefined);
  driveMock.email = null;
});

test('opens on this month: key numbers, spending and bills paid', async () => {
  render(<Reports />);
  // November: in 980000, out 450000 + 296000
  await waitFor(() => expect(norm(screen.getByTestId('range-profit').textContent)).toBe(whole(234000, true)));
  expect(screen.getByTestId('range-label').textContent).toBe('November 2026');
  expect(norm(screen.getByTestId('range-in').textContent)).toBe(whole(980000));
  expect(norm(screen.getByTestId('cash-out').textContent)).toBe(fmt(296000));
  expect(screen.getByRole('button', { name: 'Month' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getAllByTestId('spending-row')).toHaveLength(2);
});

test('the arrows step back a month and forward again; year view covers the whole year', async () => {
  render(<Reports />);
  await waitFor(() => expect(norm(screen.getByTestId('range-profit').textContent)).toBe(whole(234000, true)));
  fireEvent.click(screen.getByRole('button', { name: 'Previous period' }));
  await waitFor(() => expect(norm(screen.getByTestId('range-profit').textContent)).toBe(whole(209000, true)));
  expect(screen.getByTestId('range-label').textContent).toBe('October 2026');
  fireEvent.click(screen.getByRole('button', { name: 'Next period' }));
  await waitFor(() => expect(screen.getByTestId('range-label').textContent).toBe('November 2026'));
  fireEvent.click(screen.getByRole('button', { name: 'Year' }));
  // 209000 + 980000 - 450000 - 296000 - 50000
  await waitFor(() => expect(norm(screen.getByTestId('range-profit').textContent)).toBe(whole(393000, true)));
});

test('export button builds the file for the period shown and shares it', async () => {
  render(<Reports />);
  fireEvent.click(screen.getByRole('button', { name: 'Export to Excel' }));
  await waitFor(() => expect(shareMock).toHaveBeenCalled());
  expect(shareMock.mock.calls[0][1]).toBe('restaurant-2026-11-01_2026-11-30.xlsx');
  expect(await screen.findByText('Downloaded')).toBeTruthy();
});

test('export: signed out saves nothing to Drive', async () => {
  render(<Reports />);
  fireEvent.click(await screen.findByRole('button', { name: 'Export to Excel' }));
  await waitFor(() => expect(shareMock).toHaveBeenCalled());
  await screen.findByText('Downloaded');
  expect(driveMock.save).not.toHaveBeenCalled();
});

test('export: signed in also saves to Google Drive and says so', async () => {
  driveMock.email = 'adi@x.com';
  render(<Reports />);
  fireEvent.click(await screen.findByRole('button', { name: 'Export to Excel' }));
  expect(await screen.findByText(/Saved to Google Drive/)).toBeTruthy();
  expect(driveMock.save).toHaveBeenCalledTimes(1);
  expect((driveMock.save.mock.calls[0] as unknown as [Blob, string])[1]).toMatch(/\.xlsx$/);
});

test('export: a Drive failure is silent (the export itself still worked)', async () => {
  driveMock.email = 'adi@x.com';
  driveMock.save.mockRejectedValue(new Error('offline'));
  render(<Reports />);
  fireEvent.click(await screen.findByRole('button', { name: 'Export to Excel' }));
  await screen.findByText('Downloaded');
  expect(screen.queryByText(/Saved to Google Drive/)).toBeNull();
  expect(screen.queryByText('Export failed')).toBeNull();
});

test('top suppliers: the four biggest, with their share of money out', async () => {
  await db.entries.clear();
  const names = ['Metro', 'Promocash', 'Boucherie', 'Primeur', 'Cave'];
  const cents = [40000, 20000, 15000, 10000, 5000]; // + 10000 with no supplier = 100000
  for (let i = 0; i < names.length; i++) {
    await put('suppliers', { id: `s${i}`, name: names[i] } as any);
    await put<Entry>('entries', { id: `x${i}`, kind: 'expense', date: '2026-11-10', amountIncl: cents[i], categoryId: 'cat-food', supplierId: `s${i}`, method: 'cash', createdBy: '' } as any);
  }
  await put<Entry>('entries', { id: 'nosup', kind: 'expense', date: '2026-11-10', amountIncl: 10000, categoryId: 'cat-food', method: 'cash', createdBy: '' } as any);
  render(<Reports />);
  await waitFor(() => expect(screen.getAllByTestId('supplier-row')).toHaveLength(4));
  const rows = screen.getAllByTestId('supplier-row').map((r) => norm(r.textContent));
  expect(rows[0]).toBe(`Metro${fmt(40000)}40%`);
  expect(rows[3]).toBe(`Primeur${fmt(10000)}10%`);
});

test('a category named "Other" gives no duplicate React key (M8)', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const names = ['Other', 'B'];
    for (let i = 0; i < names.length; i++) {
      await put('categories', { id: `k${i}`, kind: 'expense', name: names[i], order: 10 + i } as any);
      await put<Entry>('entries', { id: `k${i}`, kind: 'expense', date: '2026-11-11', amountIncl: 9000 - i * 1000, categoryId: `k${i}`, method: 'cash', createdBy: '' } as any);
    }
    render(<Reports />);
    await waitFor(() => expect(screen.getAllByTestId('spending-row').map((r) => norm(r.textContent)).filter((x) => x.startsWith(`Other${fmt(9000)}`))).toHaveLength(1));
    expect(err.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false);
  } finally { err.mockRestore(); }
});

test('excl view with most amounts lacking HT shows the banner (I4)', async () => {
  await saveShared({ taxView: 'excl' });
  await db.entries.clear();
  await put<Entry>('entries', { id: 'a', kind: 'income', date: '2026-11-10', amountIncl: 1000, categoryId: 'c', method: 'card', createdBy: '' } as any);
  render(<Reports />);
  expect(await screen.findByText('Most amounts here include tax — add HT amounts under More to see a true HT profit')).toBeTruthy();
});

test('cash-up data: till in sources, till vs delivery over time, one app or a category, and cash control', async () => {
  const cid = 'cashup:2026-11-20';
  const gen = { updatedAt: 1, deviceId: 'd1', deleted: false, createdBy: 'u1', date: '2026-11-20', kind: 'income', status: 'paid', cashupId: cid, categoryId: 'inc-dine' } as const;
  await put<Entry>('entries', { ...gen, id: `${cid}:cash`, amountIncl: 59300, method: 'cash' });
  await put<Entry>('entries', { ...gen, id: `${cid}:card`, amountIncl: 25000, method: 'card' });
  await put<Entry>('entries', { ...gen, id: `${cid}:delivery:Uber Eats`, amountIncl: 2500, method: 'transfer', note: 'Uber Eats' });
  await put<Category>('categories', { id: 'cat-food', name: 'Marchandise', kind: 'expense', archived: false, updatedAt: 1, deviceId: 'd1', deleted: false });
  await put<CashUp>('cashups', {
    id: cid, date: '2026-11-20', notes: 60000, coins: 1300, leftYesterday: 2000, leftYesterdayManual: false, card: 25000, tickets: 0,
    spent: [{ id: 'l1', name: 'Pain', amount: 800, categoryId: 'cat-food' }], delivery: [{ id: 'd', app: 'Uber Eats', amount: 2500 }], takenOut: 50000, createdBy: 'u1',
  } as any);
  render(<Reports />);
  await waitFor(() => expect(norm(screen.getByTestId('trend-total').textContent)).toBe(fmt(84300)));
  expect(norm(screen.getByTestId('source-till').textContent)).toBe(fmt(84300));
  expect(norm(screen.getByTestId('trend-total-2').textContent)).toBe(fmt(2500));
  expect(norm(screen.getByTestId('taken-out').textContent)).toBe(fmt(50000));
  expect(norm(screen.getByTestId('paid-from-till').textContent)).toBe(fmt(800));
  expect(norm(screen.getByTestId('left-in-till').textContent)).toBe(fmt(11300)); // 613 € in the till − 500 € taken out
  const pick = screen.getByLabelText('Follow');
  fireEvent.change(pick, { target: { value: 'app:Uber Eats' } });
  expect(norm(screen.getByTestId('trend-total').textContent)).toBe(fmt(2500));
  fireEvent.change(pick, { target: { value: 'cat:cat-food' } });
  expect(norm(screen.getByTestId('trend-total').textContent)).toBe(fmt(450000));
});
