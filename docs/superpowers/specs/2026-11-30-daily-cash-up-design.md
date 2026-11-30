# Daily cash-up — design

Date: 2026-11-30 · App: `web/` (React 18 + Dexie PWA, Drive-synced ledger)

## Intent

The owner closes the till every night on a paper note (see the 30/11 example below). This replaces the paper with a screen in the app: they type the counts, the app does every subtraction and total, carries the till float to the next day, and the day's takings count as collections in Home, Reports and the Excel export without typing them twice. A plain-text copy of each day goes to their Google Drive so the record survives even if the app is lost.

Used at closing time, standing, on a phone, one thumb.

### The paper method (source of truth for the maths)

Worked example from the owner's note, 30 Nov:

| Step | Line | Amount |
| --- | --- | --- |
| 2–4 | Notes 300 + coins 36 = **in the till** | 336,00 |
| 5 | − left in the till yesterday | 86,00 |
| | = **cash sales** | 250,00 |
| 6 | + carte bleue (CB) | 350,60 |
| 7 | + tickets restaurant (TR) | 9,00 |
| 8 | + money spent from the till during the day (Nizar 200, Achat 4) | 204,00 |
| 9 | = **restaurant total** | 813,60 |
| 10 | + delivery payouts (Just Eat 178,20 + 21,90) | 200,10 |
| 11 | = **global total** | 1 013,70 |
| 12 | in the till (notes + coins) | 336,00 |
| 13 | − taken out (to the bank or the coffret) | 250,00 |
| 14–15 | = **stays in the till** → becomes step 5 of the next day | 86,00 |

Spent money is added back because it left the till before the count; it was still a sale.

## Goals

- One cash-up per calendar day, created and edited on one scrolling screen.
- All totals live as the owner types; nothing to compute by hand.
- "Left yesterday" pre-filled from the previous saved cash-up.
- Saving a cash-up creates/updates the matching collection and expense entries so Home, Reports, History and Excel stay correct.
- One readable `.txt` note per day written to Drive.

## Non-goals

- Counting notes/coins by denomination.
- Tracking where taken-out money went (bank vs coffret) or a coffret balance. "Taken out" is one number.
- A one-tap "take out today's cash" button (shown in a mockup, rejected by the owner).
- Reconciling against card-terminal or delivery-app reports.
- A tab-bar entry.
- Paying an "on credit" supplier bill from the till. The owner confirmed this never happens, so spent lines are always plain cash expenses, never `Payment`s against a bill.
- Linking a spent line to an expense already entered by hand.

## Anti-goals (a failure even if it works)

- Profit that is wrong because spent-from-till money is counted as sales but never as an expense.
- A cash-up and its entries disagreeing (e.g. an entry edited by hand in History).
- Money counted twice in Home or Reports.
- Losing cash-ups on sync.

## Screen (approved layout: mockup "A, made better", items 1, 2, 3, 4, 6)

Route `cashup` (add to `Route`/`ROUTES` in `ui/router.ts`), full screen like `add`/`owe`, no tab bar. Sections top to bottom:

1. **Header + day strip**: title "Cash-up", then the last 5 calendar days ending today. Each shows weekday + day number and a dot: filled `--in` green = saved, hollow = none. Tapping a day opens it. A date beyond the strip is reached by the existing date input pattern (builder's choice, e.g. tapping the title opens a date picker).
2. **Till count**: Notes, Coins → "In the till" (computed). "Left yesterday" (editable; pre-filled, dashed box + mono caption "from Sun 29" while untouched) → "Cash sales" (computed). Section header shows cash sales on the right.
3. **Restaurant**: Carte bleue, Tickets resto, then 0..n **spent lines** (name text, amount, expense category picked from existing expense categories; shown as "Nizar · Wages"). "+ Money spent from the till" adds a line; each line removable. Header shows restaurant total.
4. **Delivery**: one line per delivery app, pre-listed Uber Eats and Deliveroo at 0,00 (owner's choice; others can be typed); "+ Another delivery line" adds a line with an app picker (same app may appear twice). Header shows delivery total.
5. **Close the till**: In the till (computed, repeated), Taken out (input) → "Stays for tomorrow" (computed).
6. **Pinned bottom bar**: Global total (large, mono, `--in`), a thin 4-part bar and legend: Cash + spent · Carte bleue · Tickets · Delivery; then the primary "Save <day>" button.

Inputs use `inputMode="decimal"` and the app's existing money parsing (`domain/money.ts`: `parseAmount`, `sanitizeAmount`, `formatMoney`). All money is integer cents. Visual style follows the current theme tokens (`ui/theme.css`, graphite + ember accent, mono figures).

**Entry point**: a "Today's cash-up" card at the top of Home (below the period switcher), showing "Not done" or today's global total; tap opens `cashup` for today.

### Business day (owner closes between midnight and 2 am)

"Today" for the cash-up is the **business day**: before 05:00 local time it is still the previous calendar date. Add a `businessDayISO(now)` next to `todayISO` in `domain/clock.ts` (cut-off 05:00, a constant; builder's call on the exact hour, owner closes up to ~2 am). The Home card, the day strip's last day and the sheet's default date use it. Nothing else in the app changes its idea of "today".

### Hand-entered money on the same day

From now on the cash-up replaces typing the day's collections and till purchases by hand (owner's answer). When the sheet for day D opens and D already has live income entries, or cash expenses, **without** a `cashupId`, show a quiet notice at the top: "This day already has N entries added by hand. They will still count; remove them in History if the cash-up covers them." It lists nothing and blocks nothing. This includes hand-entered "Delivery apps" income.

Delivery lines are **that day's orders** per app (owner's answer), not the weekly bank payouts.

### One cash-up per day

The record id is fixed per date: `cashup:<YYYY-MM-DD>`. Two devices saving the same day offline → the normal last-write-wins merge keeps the later save. Generated entries use derived ids too (`cashup:<date>:<role>[:<lineId|app>]`), so a merge can never leave two sets.

Negative results (e.g. cash sales < 0 because the count is short) are shown in `--out` red and still saveable; the owner may be correcting a mistake.

## Data

### New synced table `cashups`

```ts
interface CashUp extends Base {
  date: ISODate;                // one live cash-up per date
  notes: Cents; coins: Cents;
  leftYesterday: Cents;
  leftYesterdayManual: boolean; // true once the owner edits it; then it no longer follows the previous day
  card: Cents; tickets: Cents;
  spent: { id: Id; name: string; amount: Cents; categoryId: Id }[];
  delivery: { id: Id; app: string; amount: Cents }[];
  takenOut: Cents;
  createdBy: string;
}
```

Derived (never stored): inTill = notes + coins; cashSales = inTill − leftYesterday; spentTotal; restaurant = cashSales + card + tickets + spentTotal; deliveryTotal; global = restaurant + deliveryTotal; staysInTill = inTill − takenOut. Put these in a pure `domain/cashup.ts` with unit tests using the 30/11 example (must give 250,00 / 813,60 / 1 013,70 / 86,00).

Plumbing: add the Dexie table (bump `RestoDB` to version 2, index `id, updatedAt, date`), add `'cashups'` to `LEDGER_TABLES`, `Ledger`, `emptyLedger`, `merge`; `parseLedger` treats a missing `cashups` as `[]` (older ledgers). Use the existing `put`/`softDelete` repo helpers so `updatedAt`/`deviceId` behave like other tables.

**Older app versions**: today's `parseLedger`/`merge` keep only known tables, so a device still on an old build would drop `cashups` from `ledger.json` when it uploads. Accepted risk (the PWA self-updates). In the new build, also make `parseLedger` + the upload path carry through unknown top-level tables untouched, so future additions don't repeat this.

### Carry-over

- "Left yesterday" for date D = `staysInTill` of the latest live cash-up with date < D; 0 if none.
- While `leftYesterdayManual` is false the value is recomputed whenever the sheet opens, so fixing an earlier day flows forward. Once edited, it is kept.
- The caption names the source day ("from Sun 29").

### Generated entries

On save, the app writes entries tagged with the cash-up (add optional `cashupId?: Id` to `Entry`), all dated D, `status: 'paid'`:

| Source | kind | method | channel / category |
| --- | --- | --- | --- |
| cashSales + spentTotal (if ≠ 0) | income | cash | the income category matching "Dine-in" (first income category if renamed/missing) |
| card (if > 0) | income | card | same as above |
| tickets (if > 0) | income | other | same as above |
| each delivery app total (summed per app, if > 0) | income | transfer | "Delivery apps" income category; `note` = app name |
| each spent line | expense | cash | its `categoryId`; `note` = line name |

On re-save: compute the new set, update entries matched by their derived id (see "One cash-up per day"), soft-delete the ones no longer needed, create new ones. Deleting a cash-up soft-deletes all its entries. Amounts are tax-inclusive (`amountIncl`), no `amountExcl`, like other quick entries (they show the existing "incl. tax" fallback tag in Excl view).

**Editing guard**: in History (and anywhere an entry opens `AddEntry`), an entry with `cashupId` opens the cash-up for its date instead of the entry editor.

## Drive note

After a successful save, and only when signed in to Drive: write `Cash-up/<YYYY-MM>/<D MMM YYYY>.txt` under the ledger's parent folder (`ledgerParentFolder()`, as `export/drive.ts` does for Exports), using `ensureFolder` + `uploadBlob` (`text/plain; charset=utf-8`). Re-saving the same day overwrites that file (find by name in the month folder, then update; don't create duplicates). Format: aligned two-column plain text in the app language, same lines and order as the paper table above, spent lines as `Name (Category)`, delivery lines per app, money via `formatMoney`.

Offline or failed upload: mark the cash-up as pending a note (e.g. a `meta` key listing dates), retry after the next successful sync (hook alongside `backupPendingPhotos` in `App.tsx`). Not signed in: skip silently; the Home card is unaffected.

## i18n

All new strings in `i18n/en.ts` and `i18n/fr.ts` (French terms: "Caisse", "Billets", "Pièces", "CB", "Tickets resto", "Reste en caisse", "Sorti de la caisse"). Builder chooses keys.

## Approaches considered

1. **New `cashups` table that generates entries** — chosen. The sheet is stored whole; Home/Reports/Excel keep working off entries; editing is one place. Cost: one more synced table and the old-version risk above.
2. Sheet fields hidden inside the day's entries, no new table — rejected: rebuilding the sheet from scattered entries is fragile and a hand-deleted entry breaks it.
3. New table read directly by Home/Reports, no generated entries — rejected: totals, profit, Reports and Excel would all need dual sources, with a real double-count risk.

## Left to the builder

Component split, i18n key names, how the far-past date is picked, exact Drive file lookup, test layout (follow existing `*.test.tsx` patterns with `fake-indexeddb`), and whether the Home card shares code with the existing stat cards.
