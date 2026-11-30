# Daily Cash-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-page nightly till sheet that does the owner's cash-up maths, carries the till float forward, turns each day into collection/expense entries, and writes a plain-text copy to Google Drive.

**Architecture:** A new synced `cashups` table holds one record per business day (fixed id `cashup:<date>`). Pure functions in `domain/cashup.ts` compute totals, the carry-over and the derived entries; a repo module writes the cash-up and diffs its generated entries. A Drive writer formats the note and uploads it (or queues it when offline). The `CashUp` screen and a Home card are the UI.

**Tech Stack:** React 18 + TypeScript (strict, `noUnusedLocals`), Dexie 4 (IndexedDB), Vitest + Testing Library + fake-indexeddb, Google Drive REST via `sync/drive.ts`.

**Spec:** `docs/superpowers/specs/2026-11-30-daily-cash-up-design.md` (read it first: the 30/11 table is the source of truth for the maths).

**All commands run from `web/`.** There is no git repository in this project: skip every commit step, or run `git init` first if the owner asks for one.

## Global Constraints

- Money is integer cents (`Cents`) everywhere; parse with `parseAmount`, show with `useMoney().fmt` in UI.
- Business day cut-off: before **05:00** local time it is still the previous date.
- One live cash-up per date; id `cashup:<YYYY-MM-DD>`. Generated entry ids: `cashup:<date>:cash`, `:card`, `:tickets`, `:delivery:<app>`, `:spent:<lineId>`.
- Default delivery apps, in order: `Uber Eats`, `Deliveroo`, `Just Eat`.
- Drive path: `<ledgerParentFolder()>/Cash-up/<YYYY-MM>/<D MMM YYYY>.txt`, `text/plain; charset=utf-8`, in the app language.
- Every new UI string in both `i18n/en.ts` and `i18n/fr.ts` (French: Caisse, Billets, Pièces, CB, Tickets resto, Reste en caisse, Sorti de la caisse). `i18n.test.ts` already checks the two dictionaries have the same keys.
- Visual style: existing tokens in `ui/theme.css` (graphite surfaces, `#e8a33d` accent, `--in` green, mono figures, radius 10 controls / 16 cards, 4px grid). No gradients, no glows.
- Do not change `domain/clock.ts` (nine test files mock it with only `todayISO`); the business day lives in a new file.

## Review Focus

1. **Re-saving with fewer lines** (a spent line or delivery app removed, card set to 0): the old generated entries must be soft-deleted, not left counting. Test in Task 3.
2. **Fixing an earlier day**: the next day's "left yesterday" follows unless it was typed by hand. Test in Tasks 1 and 5.
3. **A sync from a device without the `cashups` table**: a `ledger.json` with no `cashups` key parses as `[]`, and unknown top-level keys survive a merge + upload. Test in Task 2.
4. **Closing at 01:30** shows the previous date as "today" on the Home card and in the day strip. Test in Tasks 1 and 6.
5. **Empty or junk input** in an amount field ("", "abc"): counts as 0 in totals, never NaN, and Save is blocked while a field is invalid. Test in Task 5.

---

### Task 1: Cash-up domain (types, maths, carry-over, generated entries, business day)

**Files:**
- Modify: `src/domain/types.ts` (add `CashUp`, `SpentLine`, `DeliveryLine`; add `cashupId?: Id` to `Entry`)
- Create: `src/domain/cashup.ts`, `src/domain/businessDay.ts`
- Test: `src/domain/cashup.test.ts`

**Interfaces:**
- Produces:
  - `interface CashUp extends Base { date: ISODate; notes: Cents; coins: Cents; leftYesterday: Cents; leftYesterdayManual: boolean; card: Cents; tickets: Cents; spent: SpentLine[]; delivery: DeliveryLine[]; takenOut: Cents; createdBy: string }`
  - `type SpentLine = { id: Id; name: string; amount: Cents; categoryId: Id }`, `type DeliveryLine = { id: Id; app: string; amount: Cents }`
  - `const DEFAULT_DELIVERY_APPS = ['Uber Eats', 'Deliveroo', 'Just Eat']`
  - `cashupId(date: ISODate): string` → `` `cashup:${date}` ``
  - `type CashUpTotals = { inTill; cashSales; spentTotal; restaurant; deliveryTotal; global; staysInTill }` (all `Cents`)
  - `cashupTotals(c: Pick<CashUp, 'notes'|'coins'|'leftYesterday'|'card'|'tickets'|'spent'|'delivery'|'takenOut'>): CashUpTotals`
  - `carryOver(all: CashUp[], date: ISODate): { amount: Cents; from: ISODate | null }` — `staysInTill` of the latest live cash-up with an earlier date; `{ amount: 0, from: null }` if none.
  - `type EntryDraft = Omit<Entry, 'updatedAt'|'deviceId'|'deleted'>` and `cashupEntries(c: CashUp, cats: Category[]): EntryDraft[]`
  - `businessDayISO(now: Date, cutoffHour = 5): ISODate` in `businessDay.ts`

- [ ] **Step 1: Write the failing tests** in `src/domain/cashup.test.ts`:

```ts
const nov30: CashUp = { id: 'cashup:2026-11-30', date: '2026-11-30', notes: 30000, coins: 3600, leftYesterday: 8600,
  leftYesterdayManual: false, card: 35060, tickets: 900,
  spent: [{ id: 's1', name: 'Nizar', amount: 20000, categoryId: 'cat:expense:9' }, { id: 's2', name: 'Achat', amount: 400, categoryId: 'cat:expense:3' }],
  delivery: [{ id: 'd1', app: 'Just Eat', amount: 17820 }, { id: 'd2', app: 'Just Eat', amount: 2190 }, { id: 'd3', app: 'Uber Eats', amount: 0 }],
  takenOut: 25000, createdBy: '', updatedAt: 1, deviceId: 'd', deleted: false };

test('30/11 paper note totals', () => {
  expect(cashupTotals(nov30)).toEqual({ inTill: 33600, cashSales: 25000, spentTotal: 20400, restaurant: 81360,
    deliveryTotal: 20010, global: 101370, staysInTill: 8600 });
});
test('carryOver takes the latest earlier live day', () => {
  const nov29 = { ...nov30, id: 'cashup:2026-11-29', date: '2026-11-29' };            // stays 8600
  const nov28 = { ...nov30, id: 'cashup:2026-11-28', date: '2026-11-28', takenOut: 0 }; // stays 33600
  expect(carryOver([nov28, nov29, nov30], '2026-11-30')).toEqual({ amount: 8600, from: '2026-11-29' });
  expect(carryOver([{ ...nov29, deleted: true }, nov28], '2026-11-30')).toEqual({ amount: 33600, from: '2026-11-28' });
  expect(carryOver([], '2026-11-30')).toEqual({ amount: 0, from: null });
});
test('cashupEntries: cash includes spent, delivery summed per app, zero lines skipped', () => {
  const cats = [{ id: 'cat:income:0', name: 'Dine-in', kind: 'income', archived: false }, { id: 'cat:income:2', name: 'Delivery apps', kind: 'income', archived: false }] as Category[];
  const byId = Object.fromEntries(cashupEntries(nov30, cats).map((x) => [x.id, x]));
  expect(Object.keys(byId).sort()).toEqual(['cashup:2026-11-30:card', 'cashup:2026-11-30:cash', 'cashup:2026-11-30:delivery:Just Eat',
    'cashup:2026-11-30:spent:s1', 'cashup:2026-11-30:spent:s2', 'cashup:2026-11-30:tickets']);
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
```

- [ ] **Step 2: Run** `npx vitest run src/domain/cashup.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the types and functions above. Income category lookup: live non-archived income category named `'Dine-in'`, else the first live non-archived income category (cash/card/tickets); `'Delivery apps'` with the same fallback (delivery). Cash entry amount = `cashSales + spentTotal`, emitted when `!== 0`; card/tickets/delivery/spent when `> 0`. `channel` = the category name (as `AddEntry` sets it). Entries copy `createdBy` from the cash-up.
- [ ] **Step 4: Run** `npx vitest run src/domain/cashup.test.ts` — Expected: PASS.

---

### Task 2: Storage and sync for `cashups`

**Files:**
- Modify: `src/db/db.ts` (add `cashups!: Table<CashUp, string>`; add `this.version(2).stores({ cashups: 'id, updatedAt, date' })`, leaving version 1 as is)
- Modify: `src/db/repo.ts` (`SyncedTable` adds `'cashups'`)
- Modify: `src/sync/merge.ts` (`Ledger.cashups`, `LEDGER_TABLES`, `emptyLedger`, `merge`; unknown top-level keys carried in `extra`)
- Modify: `src/sync/sync.ts` (~line 243, the `writeJson` call: write `{ ...merged.extra, ...merged }` without the `extra` key)
- Test: `src/sync/merge.test.ts`

**Interfaces:**
- Produces: `Ledger` gains `cashups: CashUp[]` and optional `extra?: Record<string, unknown>`. `parseLedger` puts every top-level key other than `schema` and the `LEDGER_TABLES` names into `extra`, and treats a missing `cashups` as `[]`. `merge(a, b)` returns `extra: { ...a.extra, ...b.extra }` when either has one.

- [ ] **Step 1: Write the failing tests** in `merge.test.ts`:
  - `parseLedger({ schema: 1, entries: [], payments: [], suppliers: [], categories: [], settings: [] }).cashups` equals `[]`.
  - `parseLedger({ ...thatLedger, cashups: [row], futureThing: [1] })` gives `cashups` with the row and `extra` equal to `{ futureThing: [1] }`.
  - `merge` of two ledgers holding the same cash-up id keeps the higher `updatedAt`.
  - `merge(a, b).extra` holds the keys of both.
- [ ] **Step 2: Run** `npx vitest run src/sync/merge.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Where an existing test builds a full `Ledger` literal, add `cashups: []`.
- [ ] **Step 4: Run** `npx vitest run src/sync src/db` — Expected: PASS.

---

### Task 3: Saving and deleting a cash-up

**Files:**
- Create: `src/db/cashupRepo.ts`
- Test: `src/db/cashupRepo.test.ts`

**Interfaces:**
- Consumes: `cashupId`, `cashupEntries`, `EntryDraft` (Task 1); `put`, `softDelete`, `listLive`, `seedDefaults` (`db/repo.ts`).
- Produces:
  - `saveCashUp(input: Omit<CashUp, 'id'|'updatedAt'|'deviceId'|'deleted'>): Promise<CashUp>` — `put('cashups', { ...input, id: cashupId(input.date) })`; then `put('entries', draft)` for each generated draft (by its derived id), and `softDelete('entries', id)` for every live entry with this `cashupId` whose id is not in the new set. Categories from `listLive('categories')`.
  - `deleteCashUp(date: ISODate): Promise<void>` — soft-deletes the cash-up and every live entry with its `cashupId`.
  - `listCashUps(): Promise<CashUp[]>` — live rows.
  - `handEnteredCount(date: ISODate): Promise<number>` — live entries on `date` with no `cashupId` that are income, or cash expenses.

- [ ] **Step 1: Write the failing tests** (fake-indexeddb comes from `test-setup.ts`; call `seedDefaults()` first; reuse the Task 1 fixture without its Base fields):
  - save 30/11 → 6 live entries with `cashupId: 'cashup:2026-11-30'`; income sum 101370; expense sum 20400.
  - re-save with `spent` = only `s1`, `card: 0`, `delivery: []` → the live generated ids are exactly `…:cash`, `…:tickets`, `…:spent:s1`, and the cash entry's `amountIncl` is 45000.
  - `deleteCashUp('2026-11-30')` → no live cash-up and no live entries with that `cashupId`.
  - one hand income entry (no `cashupId`) plus one card expense on 2026-11-30 → `handEnteredCount('2026-11-30') === 1`.
- [ ] **Step 2: Run** `npx vitest run src/db/cashupRepo.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the four functions.
- [ ] **Step 4: Run** `npx vitest run src/db` — Expected: PASS.

---

### Task 4: The Drive note

**Files:**
- Modify: `src/sync/drive.ts` (add `uploadOrReplace`)
- Create: `src/export/cashupNote.ts`
- Modify: `src/App.tsx` (the post-sync effect that calls `backupPendingPhotos` also calls `flushPendingCashUpNotes`)
- Test: `src/export/cashupNote.test.ts`; one case in `src/sync/drive.test.ts`

**Interfaces:**
- Consumes: `cashupTotals` (Task 1); `listCashUps` (Task 3); `ensureFolder`, `findFile` (`sync/drive.ts`); `ledgerParentFolder` (`sync/share.ts`); `currentEmail`, `Offline`, `AuthNeeded` (`sync/auth.ts`); `translate`, `getLanguage`, `Lang` (`i18n`); `formatMoney`.
- Produces:
  - `uploadOrReplace(name: string, parentId: Id, blob: Blob, mime: string): Promise<{ id: string; version: string }>` — `findFile(name, parentId)` then the existing private `upload(found?.id ?? null, …)`.
  - `cashupNoteName(date: ISODate, lang: Lang): string` — `Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })` + `'.txt'`.
  - `formatCashUpNote(c: CashUp, catName: (id: string) => string, money: (c: Cents) => string, lang: Lang): string`
  - `writeCashUpNote(date: ISODate): Promise<'written' | 'skipped' | 'queued'>` — `'skipped'` when `currentEmail()` is null; on `Offline`, `AuthNeeded` or a fetch failure, adds the date to `db.meta` key `'cashupNotesPending'` (string array, no duplicates) and returns `'queued'`.
  - `flushPendingCashUpNotes(): Promise<number>` — retries each queued date, removes it on success, returns how many were written.

- [ ] **Step 1: Write the failing tests:**
  - `formatCashUpNote(nov30, …, 'en')` starts with `'CASH-UP · Mon 30 Nov 2026'`; contains `'Nizar (Wages)'`; has a `Just Eat` line per delivery line with amount > 0 and none for `Uber Eats` at 0; has `'GLOBAL TOTAL'` with `€1,013.70` and `'Stays in till'` with `€86.00`; every line that ends in an amount has the same length (right-aligned column).
  - `cashupNoteName('2026-11-30', 'en') === '30 Nov 2026.txt'`.
  - `writeCashUpNote('2026-11-30')` with `currentEmail` mocked to null → `'skipped'` and nothing queued; with the drive calls throwing `Offline` → `'queued'` and `meta.cashupNotesPending` equals `['2026-11-30']`; then `flushPendingCashUpNotes()` with drive working → `1` and the queue is empty.
  - `uploadOrReplace` when the file exists sends an update for that id (assert the same way the existing `writeJson` update test does).
- [ ] **Step 2: Run** `npx vitest run src/export/cashupNote.test.ts src/sync/drive.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Folder: `ensureFolder(date.slice(0, 7), await ensureFolder('Cash-up', await ledgerParentFolder()))`. Line labels use the same i18n keys as the screen; add them to `en.ts`/`fr.ts` here if Task 5 has not yet. Lines and order follow the spec's 30/11 table.
- [ ] **Step 4: Run** `npx vitest run src/export src/sync` — Expected: PASS.

---

### Task 5: The Cash-up screen

**Files:**
- Create: `src/screens/CashUp.tsx`, `src/ui/cashupDay.ts`
- Modify: `src/ui/router.ts` (`'cashup'` in `Route` and `ROUTES`), `src/App.tsx` (render `<CashUp onGo={go} />` in a `scene app-shell` without the tab bar, like `owe`), `src/i18n/en.ts`, `src/i18n/fr.ts`
- Test: `src/screens/CashUp.test.tsx`

**Interfaces:**
- Consumes: Tasks 1, 3, 4; `useMoney()`, `parseAmount`, `useSettings()`, `currentEmail`.
- Produces:
  - `ui/cashupDay.ts`: `getCashupDay(): ISODate | null`, `setCashupDay(d: ISODate | null): void` (same pattern as `ui/editing.ts`).
  - `CashUp({ onGo }: { onGo: (r: Route) => void })` — opens `getCashupDay() ?? businessDayISO(new Date())`.

Behaviour (spec "Screen" items 1–4 and 6; no "take out today's cash" button):
- Day strip: 5 days ending at the business day; dot filled when a live cash-up exists. Tapping the title opens a native `<input type="date">` for older days.
- "Left yesterday": from `carryOver` while `leftYesterdayManual` is false; typing in it sets `leftYesterdayManual: true`. Caption `from <weekday day>` (mono, muted) while not manual.
- Spent line category picker: live non-archived expense categories. Lines removable.
- Delivery: the three default apps always listed; "+ Another delivery line" adds a line whose app is picked from those or typed.
- Inputs: `inputMode="decimal"`; keep the typed text in state; a value that fails `parseAmount` (and is not empty) counts as 0, gets an `--out` border, and disables Save. Empty counts as 0 and is valid.
- A negative computed figure (e.g. cash sales below 0) shows in `--out` red and is still saveable.
- Hand-entered notice when `handEnteredCount(date) > 0`, with the spec's copy.
- Save → `saveCashUp`, then `void writeCashUpNote(date)`, then `onGo('home')`. When the day already exists, a "Delete this day" text button with an in-page confirm step (no `confirm()`), calling `deleteCashUp`.

- [ ] **Step 1: Write the failing tests** (mock `../sync/auth` `currentEmail` → null as other screen tests do; `seedDefaults()`):
  - typing the 30/11 values shows cash sales 250,00, restaurant 813,60, global 1 013,70 and stays 86,00 (formatted with the test's `fmt`).
  - with a saved 2026-11-29 cash-up that stays 8600, opening 2026-11-30 pre-fills left yesterday with 86 and a caption containing `29`.
  - typing `abc` in Notes disables Save and no text on screen contains `NaN`.
  - clicking Save → `listLive('entries')` has 6 entries with `cashupId`.
  - an existing hand income entry on the day shows the notice.
- [ ] **Step 2: Run** `npx vitest run src/screens/CashUp.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the screen, route and strings.
- [ ] **Step 4: Run** `npx vitest run src/screens src/i18n` — Expected: PASS.

---

### Task 6: Entry points and the editing guard

**Files:**
- Modify: `src/screens/Home.tsx` (card under the period switcher), `src/screens/History.tsx:58` (`edit`), `src/screens/PhotoViewer.tsx:36` (`open`)
- Test: `src/screens/Home.test.tsx`, `src/screens/History.test.tsx`

**Interfaces:**
- Consumes: `listCashUps` (Task 3), `cashupTotals` (Task 1), `setCashupDay` (Task 5), `businessDayISO` (Task 1).
- Produces: none.

Home card "Today's cash-up": a `glass` button, full width, radius 16; label left; right side either muted "Not done" or the business day's global total in mono. Tap → `setCashupDay(null)`, `onGo('cashup')`. Reloads on the existing `revision` dependency. Guard: if `e.cashupId`, `setCashupDay(e.date)` and `onGo('cashup')` instead of `setEditing(e)` / `'add'`.

- [ ] **Step 1: Write the failing tests:** Home shows "Not done" with no cash-ups; with `vi.setSystemTime(new Date(2026, 11, 1, 1, 30))` and a cash-up on 2026-11-30, it shows that day's global total; clicking it calls `onGo('cashup')`. History: clicking a row whose entry has `cashupId` calls `onGo('cashup')`, not `'add'`.
- [ ] **Step 2: Run** `npx vitest run src/screens/Home.test.tsx src/screens/History.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the whole suite and build:** `npx vitest run` then `npm run build` — Expected: all tests pass, build succeeds.
- [ ] **Step 5: Check in a browser** (`npx vite --port 5173`, phone width): fill the 30/11 note, save, see the Home card show 1 013,70 € and the entries in History; open the next day and see 86,00 pre-filled.
