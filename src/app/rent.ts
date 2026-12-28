/** Renting an NFT gift: it is shown on the renter's own Telegram profile until the days are over. */
export const rentDays = [5, 10, 20, 30] as const;
export type RentTerm = { days: number; price: number };
export type RentItem = { /** The gift's address on the TON network. */ id: string; name: string; picture: string; terms: RentTerm[] };
/** What the buyer has to do before the gift can be shown on their profile. */
export type RentLink = { ready: boolean; link: string | null };
export const rentLabel = (name: string, days: number) => `🖼 ${name}, ${days} kun`;
