import { db } from '../db/db';
import { listCashUps } from '../db/cashupRepo';
import { listLive } from '../db/repo';
import { cashupTotals } from '../domain/cashup';
import { formatMoney } from '../domain/money';
import type { CashUp, Category, Cents, ISODate, SharedSettings } from '../domain/types';
import { getLanguage, translate, type Lang } from '../i18n';
import { COUNTRY_DEFAULTS } from '../settings/store';
import { currentEmail } from '../sync/auth';
import { ensureFolder, uploadOrReplace } from '../sync/drive';
import { ledgerParentFolder } from '../sync/share';

const PENDING = 'cashupNotesPending';

function dayParts(date: ISODate, lang: Lang) {
  const [y, m, d] = date.split('-').map(Number);
  const parts = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .formatToParts(new Date(Date.UTC(y, m - 1, d)));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { weekday: get('weekday'), day: get('day'), month: get('month'), year: get('year') };
}

/** "30 Nov 2026.txt" (en), "30 nov. 2026.txt" (fr). */
export function cashupNoteName(date: ISODate, lang: Lang): string {
  const p = dayParts(date, lang);
  return `${p.day} ${p.month} ${p.year}.txt`;
}

/** Plain-text copy of the sheet, in the paper note's order, amounts right-aligned in one column. */
export function formatCashUpNote(c: CashUp, catName: (id: string) => string, money: (c: Cents) => string, lang: Lang): string {
  const tr = (k: Parameters<typeof translate>[1]) => translate(lang, k);
  const t = cashupTotals(c);
  const p = dayParts(c.date, lang);
  const groups: [string, Cents][][] = [
    [[tr('cashup.notes'), c.notes], [tr('cashup.coins'), c.coins], [tr('cashup.inTill'), t.inTill],
      [tr('cashup.leftYesterday'), -c.leftYesterday], [tr('cashup.cashSales'), t.cashSales]],
    [[tr('cashup.card'), c.card], [tr('cashup.tickets'), c.tickets],
      ...c.spent.filter((l) => l.amount !== 0).map((l): [string, Cents] => [`${l.name} (${catName(l.categoryId)})`, l.amount]),
      [tr('cashup.restaurantTotal'), t.restaurant]],
    [...c.delivery.filter((l) => l.amount > 0).map((l): [string, Cents] => [l.app, l.amount]), [tr('cashup.deliveryTotal'), t.deliveryTotal]],
    [[tr('cashup.noteGlobal'), t.global]],
    [[tr('cashup.inTill'), t.inTill], [tr('cashup.takenOut'), -c.takenOut], [tr('cashup.noteStays'), t.staysInTill]],
  ];
  const rows = groups.map((g) => g.map(([label, cents]) => [label, money(cents)] as const));
  const lw = Math.max(...rows.flat().map(([l]) => l.length));
  const aw = Math.max(...rows.flat().map(([, a]) => a.length));
  const body = rows.map((g) => g.map(([l, a]) => `${l.padEnd(lw)}  ${a.padStart(aw)}`).join('\n')).join('\n\n');
  return `${tr('cashup.noteTitle')} · ${p.weekday} ${p.day} ${p.month} ${p.year}\n\n${body}\n`;
}

async function readQueue(): Promise<ISODate[]> {
  return ((await db.meta.get(PENDING))?.value as ISODate[] | undefined) ?? [];
}

async function upload(date: ISODate): Promise<boolean> {
  const c = (await listCashUps()).find((x) => x.date === date);
  if (!c) return true; // deleted since: nothing to write
  const shared = (await db.settings.toArray()).find((s) => !s.deleted) as SharedSettings | undefined;
  const currency = shared?.currency ?? 'EUR';
  const locale = (shared && COUNTRY_DEFAULTS[shared.country]?.locale) || 'en-US';
  const cats = await listLive<Category>('categories');
  const lang = getLanguage();
  const text = formatCashUpNote(c, (id) => cats.find((x) => x.id === id)?.name ?? '', (v) => formatMoney(v, currency, locale), lang);
  const folder = await ensureFolder(date.slice(0, 7), await ensureFolder('Cash-up', await ledgerParentFolder()));
  await uploadOrReplace(cashupNoteName(date, lang), folder, new Blob([text], { type: 'text/plain' }), 'text/plain; charset=utf-8');
  return true;
}

/** Writes the day's note to Drive; offline or failing, queues it for the next sync. Signed out: skipped. */
export async function writeCashUpNote(date: ISODate): Promise<'written' | 'skipped' | 'queued'> {
  if (!(await currentEmail())) return 'skipped';
  try {
    await upload(date);
    return 'written';
  } catch {
    const q = await readQueue();
    if (!q.includes(date)) await db.meta.put({ key: PENDING, value: [...q, date] });
    return 'queued';
  }
}

/** Retries queued notes; returns how many were written. */
export async function flushPendingCashUpNotes(): Promise<number> {
  const q = await readQueue();
  if (!q.length || !(await currentEmail())) return 0;
  let done = 0;
  const left: ISODate[] = [];
  for (const date of q) {
    try { await upload(date); done++; } catch { left.push(date); }
  }
  await db.meta.put({ key: PENDING, value: left });
  return done;
}
