import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db } from '../db/db';
import { listLive, put, seedDefaults } from '../db/repo';
import { saveCashUp } from '../db/cashupRepo';
import { formatMoney } from '../domain/money';
import type { Entry } from '../domain/types';
import { setLanguage } from '../i18n';
import { saveShared } from '../settings/store';
import { setCashupDay } from '../ui/cashupDay';
import { nov30 } from '../domain/__fixtures__/cashup';

vi.mock('../sync/auth', async (orig) => ({ ...(await orig<typeof import('../sync/auth')>()), currentEmail: async () => null }));

import { CashUp } from './CashUp';

const fmt = (c: number) => formatMoney(c, 'EUR', 'fr-FR');
const type = (label: string, value: string, i = 0) => fireEvent.change(screen.getAllByLabelText(label)[i], { target: { value } });
const shown = (id: string) => screen.getByTestId(id).textContent;

beforeEach(async () => {
  setLanguage('en');
  await Promise.all(db.tables.map((t) => t.clear()));
  await seedDefaults();
  await saveShared({ restaurantName: 'R', country: 'FR', currency: 'EUR', billLanguage: 'fra', taxView: 'incl', photoBackup: false, ocrMode: 'device' });
  setCashupDay('2026-11-30');
});

async function fillNov30() {
  render(<CashUp onGo={vi.fn()} />);
  await screen.findByLabelText('Notes');
  type('Notes', '300');
  type('Coins', '36');
  type('Left yesterday', '86');
  type('Carte bleue', '350,60');
  type('Tickets resto', '9');
  fireEvent.click(screen.getByText('+ Money spent from the till'));
  fireEvent.click(screen.getByText('+ Money spent from the till'));
  type('What for', 'Nizar', 0);
  type('Amount', '200', 0);
  type('What for', 'Achat', 1);
  type('Amount', '4', 1);
  type('Uber Eats', '178,20');
  fireEvent.click(screen.getByText('+ Another delivery line'));
  type('App', 'Uber Eats', 2);
  type('Uber Eats', '21,90', 1);
  type('Taken out', '250');
}

test('does the 30/11 maths as the owner types', async () => {
  await fillNov30();
  expect(shown('cashSales')).toBe(fmt(25000));
  expect(shown('restaurantTotal')).toBe(fmt(81360));
  expect(shown('global')).toBe(fmt(101370));
  expect(shown('stays')).toBe(fmt(8600));
});

test("pre-fills left yesterday from the previous day's cash-up", async () => {
  const { id: _i, updatedAt: _u, deviceId: _d, deleted: _x, ...input } = nov30;
  await saveCashUp({ ...input, date: '2026-11-29' });
  render(<CashUp onGo={vi.fn()} />);
  await waitFor(() => expect((screen.getByLabelText('Left yesterday') as HTMLInputElement).value).toMatch(/^86[,.]00$/));
  expect(screen.getByTestId('leftFrom').textContent).toContain('29');
});

test('junk input blocks saving and never shows NaN', async () => {
  render(<CashUp onGo={vi.fn()} />);
  await screen.findByLabelText('Notes');
  type('Notes', 'abc');
  expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled();
  expect(document.body.textContent).not.toContain('NaN');
});

test('saving creates the collections and expenses', async () => {
  await fillNov30();
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
  await waitFor(async () => {
    const es = (await listLive<Entry>('entries')).filter((e) => e.cashupId === 'cashup:2026-11-30');
    expect(es).toHaveLength(6);
  });
});

test('warns about money already added by hand that day', async () => {
  await put<Entry>('entries', { date: '2026-11-30', kind: 'income', amountIncl: 1000, method: 'cash', categoryId: 'cat:income:0', createdBy: '' });
  render(<CashUp onGo={vi.fn()} />);
  expect(await screen.findByText(/added by hand/)).toBeInTheDocument();
});
