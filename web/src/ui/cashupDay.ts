import type { ISODate } from '../domain/types';

// Tiny module-level hand-off (like ui/editing.ts): Home/History set the day, the 'cashup' route opens it.
let day: ISODate | null = null;
export const getCashupDay = (): ISODate | null => day;
export const setCashupDay = (d: ISODate | null) => { day = d; };
