import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { db } from '../db/db';
import { setLanguage } from '../i18n';
import { put, seedDefaults } from '../db/repo';
import { saveShared } from '../settings/store';
import type { Entry, Payment, Supplier } from '../domain/types';
import { getEditing, setEditing } from '../ui/editing';
import { History } from './History';

vi.mock('../domain/clock', () => ({ todayISO: () => '2026-11-12' }));
const showAll = () => fireEvent.click(screen.getByRole('button', { name: 'All' }));

beforeEach(async () => {
  setLanguage('en');
  setEditing(null);
  await Promise.all(db.tables.map((t) => t.clear()));
  await seedDefaults();
  await saveShared({ restaurantName: 'R', country: 'FR', currency: 'EUR', billLanguage: 'fra', taxView: 'incl', photoBackup: false, ocrMode: 'device' });
  window.location.hash = '';
});

const entry = (id: string, over: Partial<Entry>): Omit<Entry, 'updatedAt' | 'deviceId' | 'deleted'> => ({
  id, kind: 'expense', date: '2026-11-10', amountIncl: 10000, categoryId: 'cat:expense:0', method: 'cash', status: 'paid', createdBy: '', ...over,
});

async function seed() {
  await put<Supplier>('suppliers', { id: 's1', name: 'Metro' });
  await put<Supplier>('suppliers', { id: 's2', name: 'Boucherie Martin' });
  await put<Entry>('entries', entry('e1', { supplierId: 's1', date: '2026-11-12' }));
  await put<Entry>('entries', entry('e2', { supplierId: 's2', note: 'veal order' }));
  await put<Entry>('entries', entry('e3', { supplierId: 's2', date: '2026-11-01', note: 'other' }));
  await put<Payment>('payments', { id: 'p1', entryId: 'e1', date: '2026-11-12', amount: 10000, method: 'cash', createdBy: '' });
}

test('lists newest first and the search filters by supplier name or note', async () => {
  await seed();
  render(<History onGo={vi.fn()} />); showAll();
  await screen.findByText('Metro');
  expect(screen.getAllByTestId('history-row')).toHaveLength(3);
  fireEvent.change(screen.getByLabelText('Search supplier or note'), { target: { value: 'metro' } });
  expect(screen.getAllByTestId('history-row')).toHaveLength(1);
  fireEvent.change(screen.getByLabelText('Search supplier or note'), { target: { value: 'veal' } });
  const rows = screen.getAllByTestId('history-row');
  expect(rows).toHaveLength(1);
  expect(rows[0].textContent).toContain('Boucherie Martin');
});

test('delete asks first and soft-deletes entry and its payments only after confirming', async () => {
  await seed();
  render(<History onGo={vi.fn()} />); showAll();
  await screen.findByText('Metro');
  const row = screen.getAllByTestId('history-row')[0];
  fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
  expect(screen.getByText('Delete this entry?')).toBeTruthy();
  expect((await db.entries.get('e1'))!.deleted).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByText('Delete this entry?')).toBeNull();
  expect((await db.entries.get('e1'))!.deleted).toBe(false);
  fireEvent.click(within(screen.getAllByTestId('history-row')[0]).getByRole('button', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
  await waitFor(async () => expect((await db.entries.get('e1'))!.deleted).toBe(true));
  expect((await db.payments.get('p1'))!.deleted).toBe(true);
  await waitFor(() => expect(screen.getAllByTestId('history-row')).toHaveLength(2));
});

test('tapping a row opens the entry for editing', async () => {
  await seed();
  const go = vi.fn();
  render(<History onGo={go} />); showAll();
  await screen.findByText('Metro');
  fireEvent.click(within(screen.getAllByTestId('history-row')[0]).getByRole('button', { name: /Edit entry/ }));
  expect(getEditing()?.id).toBe('e1');
  expect(go).toHaveBeenCalledWith('add');
});

test('excl view marks only rows that fell back to the incl amount', async () => {
  await saveShared({ taxView: 'excl' });
  await put<Supplier>('suppliers', { id: 's1', name: 'Metro' });
  await put<Entry>('entries', entry('a', { supplierId: 's1', amountExcl: 9000 }));
  await put<Entry>('entries', entry('b', { supplierId: 's1', date: '2026-11-01' }));
  render(<History onGo={vi.fn()} />); showAll();
  await screen.findAllByText('Metro');
  expect(screen.getAllByTestId('incl-tag')).toHaveLength(1);
  expect(within(screen.getAllByTestId('history-row')[1]).getByTestId('incl-tag')).toBeTruthy();
});

test('rows with a photo show a camera button that opens the viewer', async () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
  await put<Supplier>('suppliers', { id: 's1', name: 'Metro' });
  await db.photos.add({ id: 'ph1', blob: new Blob(['a']), createdAt: 1, backedUp: false });
  await put<Entry>('entries', entry('e1', { supplierId: 's1', photoId: 'ph1' }));
  await put<Entry>('entries', entry('e2', { supplierId: 's1' }));
  render(<History onGo={vi.fn()} />); showAll();
  await screen.findAllByTestId('history-row');
  const btns = screen.getAllByLabelText('View bill photo');
  expect(btns).toHaveLength(1);
  fireEvent.click(btns[0]);
  expect(await screen.findByText('Save to phone')).toBeInTheDocument();
});

test('an entry made by a cash-up opens the cash-up, not the entry editor', async () => {
  await put<Entry>('entries', entry('c1', { kind: 'income', categoryId: 'cat:income:0', cashupId: 'cashup:2026-11-10', note: 'from till' }));
  const onGo = vi.fn();
  render(<History onGo={onGo} />); showAll();
  await screen.findAllByTestId('history-row');
  fireEvent.click(within(screen.getAllByTestId('history-row')[0]).getByRole('button', { name: /Edit entry/ }));
  expect(onGo).toHaveBeenCalledWith('cashup');
  expect(getEditing()).toBeNull();
});

test('day filter: opens on today, steps between days, shows the day totals', async () => {
  await seed(); // e1 on 11-12 (today), e2 on 11-10, e3 on 11-01
  await put<Entry>('entries', entry('i1', { kind: 'income', categoryId: 'cat:income:0', date: '2026-11-12', amountIncl: 30000 }));
  render(<History onGo={vi.fn()} />);
  await screen.findByText('Metro');
  expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByTestId('history-row')).toHaveLength(2);
  const totals = screen.getByTestId('history-totals').textContent!;
  expect(totals).toMatch(/300/); expect(totals).toMatch(/100/); expect(totals).toMatch(/200/);
  expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
  expect(screen.getByRole('button', { name: 'Yesterday' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('No entries for this day')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-11-10' } });
  expect(screen.getByRole('button', { name: 'Pick a day' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByTestId('history-row')).toHaveLength(1);
  showAll();
  expect(screen.getAllByTestId('history-row')).toHaveLength(4);
  expect(screen.getAllByTestId('history-dayhead')).toHaveLength(3);
});
