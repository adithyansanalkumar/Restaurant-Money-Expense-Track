import type { ISODate } from './types';

/**
 * The restaurant's working day: before `cutoffHour` (local time) it is still the previous date,
 * so a till closed at 01:30 belongs to the evening before.
 */
export function businessDayISO(now: Date, cutoffHour = 5): ISODate {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getHours() < cutoffHour ? 1 : 0));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
