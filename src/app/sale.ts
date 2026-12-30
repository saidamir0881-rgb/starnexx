/** A price with this many percent off, in whole so'm. */
export const salePrice = (price: number, percent: number) => percent && price ? Math.max(1, Math.round(price * (100 - percent) / 100)) : price;
export type SaleKind = 'stars' | 'gifts' | 'premium';
/** What is cheaper now, in percent. `until`: Unix seconds, 0 when the admin ends it by hand. */
export type Sale = Record<SaleKind, number> & { until: number; /** For how many people it is (0: for everybody), and how many places are still free. */ limit: number; left: number; /** Single goods with a percent of their own, by saleKey. */ items: Record<string, number> };
export const saleKey = (kind: SaleKind, item: string | number) => `${kind}:${item}`;
/** Percent off one thing: its own or the general one, whichever is more. `item`: a number of Stars, a gift's id or months of Premium. */
export const saleOf = (sale: Sale | null | undefined, kind: SaleKind, item: string | number) => sale ? Math.max(sale[kind], sale.items[saleKey(kind, item)] ?? 0) : 0;
export const mostSale = 50;
export const saleEnd = (until: number) => new Date((until + 5 * 3600) * 1000).toISOString().replace(/^\d+-(\d+)-(\d+)T(\d+:\d+).*/, (_, month, day, time) => `${Number(day)}-${['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'][Number(month) - 1]} ${time}`);
