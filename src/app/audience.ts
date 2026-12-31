/** Who a message goes to. `ask`: the number the admin chooses with it — its label, usual value, least and most. */
export const audiences = {
  all: { title: 'Hammaga' },
  fresh: { title: 'Hali xarid qilmaganlar' },
  buyers: { title: 'Xarid qilganlar' },
  asleep: { title: 'Kirmay qo‘yganlar', hint: 'Oldin xarid qilgan, lekin anchadan beri do‘konga kirmagan', ask: ['Necha kundan beri kirmagan', 14, 1, 365] },
  top: { title: 'Ko‘p pul kiritganlar', hint: 'Karta orqali jami shuncha yoki undan ko‘p kiritganlar', ask: ['Kamida, so‘m', 100_000, 1, 100_000_000] },
  balance: { title: 'Balansida puli borlar', hint: 'Puli turibdi, xarid qilmagan: eslatib qo‘yish kifoya', ask: ['Kamida, so‘m', 3_000, 1, 100_000_000] },
  rent: { title: 'NFT ijaraga olganlar' },
} as const satisfies Record<string, { title: string; hint?: string; ask?: readonly [string, number, number, number] }>;
export type AudienceKind = keyof typeof audiences;
export type Audience = { kind: AudienceKind; n: number };

/** "asleep:14" or "all". Null when it is not one of ours. */
export function readAudience(text: string): Audience | null {
  const [, name, digits] = text.match(/^([a-z]+)(?::(\d{1,9}))?$/) ?? [];
  if (!name || !Object.hasOwn(audiences, name)) return null;
  const kind = name as AudienceKind, group: { title: string; ask?: readonly [string, number, number, number] } = audiences[kind];
  if (!group.ask) return digits === undefined ? { kind, n: 0 } : null;
  const n = Number(digits);
  return digits !== undefined && n >= group.ask[2] && n <= group.ask[3] ? { kind, n } : null;
}
export const audienceName = (text: string) => {
  const audience = readAudience(text);
  if (!audience) return '';
  return audiences[audience.kind].title + (audience.kind === 'asleep' ? `, ${audience.n} kun` : audience.n ? `, ${audience.n.toLocaleString('ru-RU')} so‘mdan` : '');
};
