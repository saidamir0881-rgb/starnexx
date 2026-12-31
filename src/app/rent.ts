/** Renting an NFT gift: it is shown on the renter's own Telegram profile until the days are over. */
export type RentItem = { /** The gift's address on the TON network. */ id: string; name: string; picture: string; /** Its owner's price for a day, in nanotons. */ perDay: number; /** Days its owner allows. */ from: number; to: number; model: string; backdrop: string };
/** How a price is made, the same in the shop and on the server. */
export type RentTerms = { /** So'm for one TON. */ rate: number; /** The network's fee in so'm, once for each rental. */ fee: number; daily: number; percent: number; cashback: number; /** The dearest rental, in so'm. */ max: number };
export type RentKind = { name: string; count: number };
export type RentPage = { open: boolean; /** The market's list is still being read. */ loading: boolean; items: RentItem[]; total: number; terms: RentTerms | null; kinds: RentKind[]; models: string[]; backdrops: string[] };
/** What the buyer has to do before the gift can be shown on their profile. */
export type RentLink = { ready: boolean; /** Our page that hands Telegram's login link over. Telegram takes such a link only from an outside browser. */ link: string | null };
/** Fragment's picture of a gift, by its name: "Plush Pepe #1719". Empty for a name without a number. */
export function nftPicture(name: string) {
  const [, kind, number] = name.match(/^(.+?)\s*#(\d+)$/) ?? [];
  return kind ? `https://nft.fragment.com/gift/${kind.toLowerCase().replace(/[^a-z0-9]/g, '')}-${number}.medium.jpg` : '';
}
export const rentLabel = (name: string, days: number, more = false) => `🖼 ${name}, ${more ? 'yana ' : ''}${days} kun`;
/** More days for a gift that is already rented, on the terms of this moment. */
export type RentMore = { item: RentItem; terms: RentTerms; /** When the rental ends without them. */ endsAt: string };

/** Everything the rental costs the shop, and its share on top, which grows with the days or with the price. What goes back as cashback is counted too. */
export function rentPrice(perDay: number, days: number, { rate, fee, daily, percent, cashback }: RentTerms) {
  const rent = perDay / 1e9 * rate * days;
  return Math.ceil((rent + fee + Math.max(daily * days, rent * percent / 100)) / (1 - cashback / 100) / 100) * 100;
}
/** The network's part of that price, once for each rental. The shop names it apart from the rent itself. */
export const rentFee = ({ fee, cashback }: RentTerms) => Math.floor(fee / (1 - cashback / 100) / 100) * 100;
/** The most days that this money buys, within what the owner and the shop allow; 0 when it is not enough for the shortest rental. */
export function longestRent(item: Pick<RentItem, 'perDay' | 'from' | 'to'>, terms: RentTerms, money = Infinity) {
  let low = item.from - 1, high = item.to;
  while (low < high) { const days = Math.ceil((low + high) / 2); if (rentPrice(item.perDay, days, terms) <= Math.min(terms.max, money)) low = days; else high = days - 1; }
  return low < item.from ? 0 : low;
}

export const rentSorts = [['mix', 'Ommabop'], ['cheap', 'Avval arzoni'], ['dear', 'Avval qimmati']] as const;
/** Bands of the price on the card, without the network's fee, in so'm. */
export const rentBands = [['all', 'Hamma narx', 0, Infinity], ['a', '2 000 gacha', 0, 2000], ['b', '2 000 – 5 000', 2001, 5000], ['c', '5 000 – 20 000', 5001, 20_000], ['d', '20 000 dan qimmat', 20_001, Infinity]] as const;
