import { carryOver, cashupEntries, cashupId } from '../domain/cashup';
import type { CashUp, Category, Entry, ISODate } from '../domain/types';
import { listLive, put, softDelete } from './repo';

export type CashUpInput = Omit<CashUp, 'id' | 'updatedAt' | 'deviceId' | 'deleted'>;

const generatedFor = (date: ISODate) => listLive<Entry>('entries', (e) => e.cashupId === cashupId(date));

/** Writes one sheet and brings its generated entries in line: new ones put, stale ones soft-deleted. */
async function writeOne(input: CashUpInput): Promise<CashUp> {
  const saved = await put<CashUp>('cashups', { ...input, id: cashupId(input.date) });
  const drafts = cashupEntries(saved, await listLive<Category>('categories'));
  const keep = new Set(drafts.map((d) => d.id));
  for (const d of drafts) await put<Entry>('entries', d);
  for (const e of await generatedFor(input.date)) if (!keep.has(e.id)) await softDelete('entries', e.id);
  return saved;
}

/**
 * The next saved day takes its "left yesterday" from `date`: re-save it so its entries follow a fix.
 * One step is enough, because what stays in the till does not depend on "left yesterday".
 */
async function refreshNextDay(date: ISODate): Promise<void> {
  const all = await listCashUps();
  const next = all.filter((c) => c.date > date).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  if (!next || next.leftYesterdayManual) return;
  const left = carryOver(all, next.date).amount;
  if (left === next.leftYesterday) return;
  const { id: _i, updatedAt: _u, deviceId: _d, deleted: _x, ...rest } = next;
  await writeOne({ ...rest, leftYesterday: left });
}

export async function saveCashUp(input: CashUpInput): Promise<CashUp> {
  const saved = await writeOne(input);
  await refreshNextDay(input.date);
  return saved;
}

export async function deleteCashUp(date: ISODate): Promise<void> {
  await softDelete('cashups', cashupId(date));
  for (const e of await generatedFor(date)) await softDelete('entries', e.id);
  await refreshNextDay(date);
}

export const listCashUps = (): Promise<CashUp[]> => listLive<CashUp>('cashups');

/**
 * After a sync: two phones that saved the same day leave two sets of generated entries (the sheet
 * itself merges to one). Soft-deletes every generated entry the winning sheet would not create.
 */
export async function reconcileCashUpEntries(): Promise<number> {
  const [sheets, cats, generated] = await Promise.all([
    listCashUps(), listLive<Category>('categories'), listLive<Entry>('entries', (e) => !!e.cashupId),
  ]);
  const wanted = new Map(sheets.map((c) => [c.id, new Set(cashupEntries(c, cats).map((d) => d.id))]));
  let removed = 0;
  for (const e of generated) {
    if (!wanted.get(e.cashupId!)?.has(e.id)) { await softDelete('entries', e.id); removed++; }
  }
  return removed;
}

/** Money on `date` the owner typed by hand that a cash-up would also cover: income, and cash expenses. */
export async function handEnteredCount(date: ISODate): Promise<number> {
  const hand = await listLive<Entry>('entries', (e) =>
    e.date === date && !e.cashupId && (e.kind === 'income' || (e.kind === 'expense' && e.method === 'cash')));
  return hand.length;
}
