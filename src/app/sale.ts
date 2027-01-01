/** A price with this many percent off, in whole so'm. */
export const salePrice = (price: number, percent: number) => percent && price ? Math.max(1, Math.round(price * (100 - percent) / 100)) : price;
export type SaleKind = 'stars' | 'gifts' | 'premium';
/** What is cheaper now, in percent. `until`: Unix seconds, 0 when the admin ends it by hand. */
export type Sale = Record<SaleKind, number> & { until: number; /** For how many people it is (0: for everybody), and how many places are still free. */ limit: number; left: number; /** Single goods with a percent of their own, by saleKey. */ items: Record<string, number> };
export const saleKey = (kind: SaleKind, item: string | number) => `${kind}:${item}`;
/** Percent off one thing: its own or the general one, whichever is more. `item`: a number of Stars, a gift's id or months of Premium. */
export const saleOf = (sale: Sale | null | undefined, kind: SaleKind, item: string | number) => sale ? Math.max(sale[kind], sale.items[saleKey(kind, item)] ?? 0) : 0;
export const mostSale = 50;
/** Whole percents and halves: 2.5 makes 200 so'm of 205. */
export const isPercent = (value: number) => Number.isInteger(value * 2) && value >= 0 && value <= mostSale;
/** A sale for one customer. `until`: Unix seconds, 0 without an end; `uses`: purchases left, null for any number. */
export type OwnSale = Record<SaleKind, number> & { until: number; uses: number | null };
/** What a regular customer gets, and how much more has to be paid in for the next step. */
export type Loyal = { percent: number; next: { percent: number; left: number } | null };
type Off = Record<SaleKind, number> & { items: Record<string, number> };
/** What a changed sale lowers that the one before did not lower as much: kinds and saleKeys. Only this is worth a new post. */
export const saleNews = (now: Off, before: Off | null) => [
  ...(['stars', 'gifts', 'premium'] as const).filter(kind => now[kind] > (before?.[kind] ?? 0)),
  ...Object.keys(now.items).filter(key => { const kind = key.split(':')[0] as SaleKind; return now.items[key] > Math.max(now[kind], before?.[kind] ?? 0, before?.items[key] ?? 0); }),
];
/** How long a sale goes on yet, in round numbers: "3 kun", on its last day "5 soat". Half an hour more is not a day more: clocks differ. */
export function saleTime(until: number) {
  const minutes = Math.max(1, Math.round((until * 1000 - Date.now()) / 60_000)), hours = Math.ceil(minutes / 60);
  return minutes < 60 ? `${minutes} daqiqa` : hours < 24 ? `${hours} soat` : `${Math.ceil((minutes - 30) / 1440)} kun`;
}
