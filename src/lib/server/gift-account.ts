import { DeliveryError } from './delivery-error';

/**
 * The Telegram account that gives the gifts. Bots cannot hide who sent a gift, an account can.
 * It is connected only while a gift is being sent: two servers using one login at once would end it.
 */
export const missingGiftSettings = () => (/^\d+:[a-f0-9]{32}:.+/i.test(process.env.GIFT_ACCOUNT?.trim() ?? '') ? [] : ['GIFT_ACCOUNT']);

/** Telegram's own answer that a request was refused. Anything else means the connection failed. */
export class Refusal extends Error {
  constructor(readonly code: number, readonly text: string, /** How long Telegram wants to be left alone, in seconds. */ readonly wait = Number(text.match(/_WAIT_(\d+)$/)?.[1] ?? 0)) { super(text); }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Answer = Record<string, any>;
type Connection = { call: (request: { _: string } & Record<string, unknown>) => Promise<Answer>; close: () => Promise<void> };

/** What Telegram has refused for a while, and until when. */
const blocked = new Map<string, number>();

async function connect(): Promise<Connection> {
  const testUrl = process.env.GIFT_ACCOUNT_URL;
  if (testUrl) return {
    call: async request => {
      const response = await fetch(testUrl, { method: 'POST', signal: AbortSignal.timeout(30_000), body: JSON.stringify(request, (_, value) => (value && typeof value === 'object' && 'low' in value ? value.toString() : value)) });
      const answer = await response.json() as { result?: Answer; error?: { code: number; text: string } };
      if (answer.error) throw new Refusal(answer.error.code, answer.error.text);
      return answer.result!;
    },
    close: async () => {},
  };
  const { MemoryStorage, TelegramClient, tl } = await import('@mtcute/node');
  const [apiId, apiHash, ...session] = process.env.GIFT_ACCOUNT!.trim().split(':');
  const client = new TelegramClient({ apiId: Number(apiId), apiHash, storage: new MemoryStorage(), disableUpdates: true, logLevel: 1 });
  const close = () => client.destroy().catch(() => {});
  try { await client.importSession(session.join(':')); } catch { await close(); throw new DeliveryError('GIFT_ACCOUNT noto‘g‘ri. Akkauntni qayta ulang.'); }
  return {
    call: async request => {
      // Asking again while Telegram says no only makes it longer.
      const rest = Math.ceil(((blocked.get(request._) ?? 0) - Date.now()) / 1000);
      if (rest > 0) throw new Refusal(420, `FLOOD_WAIT_${rest}`);
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Telegram did not answer')), 30_000); });
      try { return await Promise.race([client.call(request as never), late]) as Answer; }
      catch (error) {
        if (!tl.RpcError.is(error)) { console.warn(`Telegram: ${request._} failed: ${error instanceof Error ? error.message : error}`); throw error; }
        const { seconds } = error as { seconds?: number };
        if (seconds && error.text.startsWith('FLOOD')) { blocked.set(request._, Date.now() + seconds * 1000); console.warn(`Telegram: ${request._} must wait ${seconds} s`); }
        else console.warn(`Telegram: ${request._} refused: ${error.code} ${error.text}`);
        throw new Refusal(error.code, error.text, seconds);
      }
      finally { clearTimeout(timer); }
    },
    close,
  };
}

/** A connection opened while the buyer is still deciding. Used by one delivery, or closed after a minute: the login must not stay open. */
const shared = globalThis as typeof globalThis & { starnexGiftLine?: { connection: Promise<Connection>; timer: NodeJS.Timeout } };
export function warmGiftAccount() {
  // Right after a start the server before this one may still be using the login.
  if (shared.starnexGiftLine || missingGiftSettings().length || (process.uptime() < 90 && !process.env.GIFT_ACCOUNT_URL)) return;
  const connection = connect().then(async line => {
    try { await line.call({ _: 'users.getUsers', id: [{ _: 'inputUserSelf' }] }); return line; } catch (error) { await line.close(); throw error; }
  });
  const line = shared.starnexGiftLine = { connection, timer: setTimeout(() => { if (shared.starnexGiftLine === line) shared.starnexGiftLine = undefined; void connection.then(({ close }) => close(), () => {}); }, 60_000) };
  line.timer.unref();
  connection.catch(() => { clearTimeout(line.timer); if (shared.starnexGiftLine === line) shared.starnexGiftLine = undefined; });
}
async function takeLine() {
  const ready = shared.starnexGiftLine;
  shared.starnexGiftLine = undefined;
  clearTimeout(ready?.timer);
  return await ready?.connection.catch(() => null) ?? connect(); // Whatever went wrong is met again, and reported.
}

const refusals: [RegExp, string][] = [
  [/^(AUTH_KEY|SESSION_|USER_DEACTIVATED)/, 'Sovg‘a akkaunti uzilgan. Uni qayta ulab, GIFT_ACCOUNT’ni yangilang.'],
  [/^USERNAME_/, 'Bunday username topilmadi'],
  [/DISALLOWED|USER_PRIVACY|PEER_ID_INVALID/, 'Qabul qiluvchi sovg‘a olishni yopib qo‘ygan'],
  [/^BALANCE_TOO_LOW/, 'Sovg‘a akkauntida Stars yetmadi'],
  [/MESSAGE_(INVALID|TOO_LONG)/, 'Telegram sovg‘aga yozilgan tabrikni qabul qilmadi'],
  [/^STARGIFT_(USAGE_LIMITED|SOLD_OUT|INVALID|NOT)/, 'Telegram bu sovg‘ani hozir sotmayapti'],
  [/FROZEN|RESTRICTED|PEER_FLOOD/, 'Telegram sovg‘a akkauntini chekladi'],
];
/** The same problem in words for the admin. Used only while nothing can have been paid. */
export function explain(error: unknown) {
  if (error instanceof DeliveryError) return error;
  if (!(error instanceof Refusal)) return new DeliveryError('Sovg‘a akkauntiga ulanib bo‘lmadi', true);
  if (/^FLOOD/.test(error.text)) return new DeliveryError(`Telegram sovg‘a akkauntini vaqtincha to‘xtatdi${error.wait ? `, ${error.wait < 90 ? `${error.wait} soniyadan` : `${Math.ceil(error.wait / 60)} daqiqadan`} keyin o‘zi ochiladi` : ', birozdan keyin o‘zi ochiladi'}. Ungacha qayta bosmang.`, error.wait <= 900, error.wait);
  const known = refusals.find(([pattern]) => pattern.test(error.text));
  return new DeliveryError(known?.[1] ?? `Telegram: ${error.text}`, !known && (error.code === 420 || error.code >= 500));
}

const self = { _: 'inputPeerSelf' };
const text = (value: unknown) => String(value);

export async function openGiftAccount() {
  const { Long } = await import('@mtcute/node');
  const { call, close } = await takeLine();
  const invoice = (peer: Answer, gift: string, note: string | null) => ({ _: 'inputInvoiceStarGift', hideName: true, peer, giftId: Long.fromString(gift), ...(note ? { message: { _: 'textWithEntities', text: note, entities: [] } } : {}) });
  return {
    close,
    async who() {
      const [user] = await call({ _: 'users.getUsers', id: [{ _: 'inputUserSelf' }] }) as unknown as Answer[];
      return { name: [user.firstName, user.lastName].filter(Boolean).join(' '), username: (user.username ?? user.usernames?.find((name: Answer) => name.active)?.username ?? null) as string | null };
    },
    async balance() {
      const { balance } = await call({ _: 'payments.getStarsStatus', peer: self });
      return balance._ === 'starsAmount' ? Number(balance.amount) : 0;
    },
    async find(username: string): Promise<Answer> {
      const { peer, users } = await call({ _: 'contacts.resolveUsername', username });
      const user = peer._ === 'peerUser' && users.find((one: Answer) => text(one.id) === text(peer.userId));
      if (!user) throw new DeliveryError('Sovg‘ani faqat odamga yuborib bo‘ladi, bu username boshqa narsaniki');
      return { _: 'inputPeerUser', userId: user.id, accessHash: user.accessHash };
    },
    /** Opens a payment. Nothing is paid yet; Telegram takes each form's payment only once. */
    async form(peer: Answer, gift: string, note: string | null) {
      const form = await call({ _: 'payments.getPaymentForm', invoice: invoice(peer, gift, note) });
      const stars = form.invoice.prices.reduce((sum: number, price: Answer) => sum + Number(price.amount), 0);
      return { id: text(form.formId), stars, currency: form.invoice.currency as string };
    },
    async pay(form: string, peer: Answer, gift: string, note: string | null) {
      const answer = await call({ _: 'payments.sendStarsForm', formId: Long.fromString(form), invoice: invoice(peer, gift, note) });
      if (answer._ !== 'payments.paymentResult') throw new Refusal(400, 'VERIFICATION_NEEDED');
    },
    /** The account's latest payments for this gift to this person. */
    async payments(peer: Answer, gift: string): Promise<string[]> {
      const { history = [] } = await call({ _: 'payments.getStarsTransactions', outbound: true, peer: self, offset: '', limit: 30 });
      return history.filter((payment: Answer) => !payment.failed && !payment.refund
        && text(payment.stargift?.id) === gift && text(payment.peer?.peer?.userId) === text(peer.userId)).map((payment: Answer) => text(payment.id));
    },
  };
}
export type GiftAccount = Awaited<ReturnType<typeof openGiftAccount>>;
