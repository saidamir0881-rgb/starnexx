import { Address, beginCell, Cell, external, internal, loadTransaction, SendMode, storeMessage } from '@ton/core';
import { mnemonicToPrivateKey, mnemonicValidate } from '@ton/crypto';
import { WalletContractV4, WalletContractV5R1 } from '@ton/ton';
import { DeliveryError } from './delivery-error';

/** The shop's own TON wallet. The secret words come from the server settings and never leave this file. */
const env = () => ({
  words: (process.env.TON_WALLET_WORDS || '').trim().toLowerCase().split(/[\s,]+/).filter(Boolean),
  version: (process.env.TON_WALLET_VERSION || 'v5r1').trim().toLowerCase(),
  apiKey: process.env.TONCENTER_API_KEY?.trim() || '',
  api: (process.env.TONCENTER_URL || 'https://toncenter.com/api/v2').replace(/\/$/, ''),
  rates: process.env.TON_RATE_URL || 'https://tonapi.io/v2/rates?tokens=ton&currencies=uzs',
});
export const missingWalletSettings = () => (env().words.length ? [] : ['TON_WALLET_WORDS']);

type Wallet = { contract: WalletContractV4 | WalletContractV5R1; secretKey: Buffer };
let opened: { id: string; wallet: Promise<Wallet> } | undefined;

function openWallet(): Promise<Wallet> {
  const { words, version } = env();
  const id = `${version}:${words.join(' ')}`;
  if (opened?.id !== id) {
    opened = { id, wallet: (async () => {
      if (version !== 'v5r1' && version !== 'v4r2') throw new DeliveryError('TON_WALLET_VERSION v5r1 yoki v4r2 bo‘lishi kerak');
      if (words.length !== 24 || !await mnemonicValidate(words)) throw new DeliveryError('TON_WALLET_WORDS noto‘g‘ri: hamyonning 24 ta so‘zi kerak');
      const { publicKey, secretKey } = await mnemonicToPrivateKey(words);
      return { contract: version === 'v4r2' ? WalletContractV4.create({ workchain: 0, publicKey }) : WalletContractV5R1.create({ workchain: 0, publicKey }), secretKey };
    })() };
  }
  return opened.wallet;
}

async function call<T>(method: string, params: Record<string, unknown>, post = false): Promise<T> {
  const { api, apiKey } = env();
  const query = post ? '' : `?${new URLSearchParams(params as Record<string, string>)}`;
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`${api}/${method}${query}`, {
      method: post ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(apiKey && { 'x-api-key': apiKey }) },
      body: post ? JSON.stringify(params) : undefined, signal: AbortSignal.timeout(15_000), cache: 'no-store',
    }).catch(() => { throw new DeliveryError('TON tarmog‘iga ulanib bo‘lmadi', true); });
    // Without an API key toncenter allows about one request per second.
    if (response.status === 429 && attempt < 4) { await new Promise(resolve => setTimeout(resolve, 1200 * attempt)); continue; }
    const data = await response.json().catch(() => null) as { ok?: boolean; result?: T } | null;
    if (!response.ok || !data?.ok || data.result === undefined) throw new DeliveryError(`TON tarmog‘i javob bermadi (${method}, ${response.status})`, true);
    return data.result;
  }
}

/** `readAt` is the chain time of the answer: it proves that an expired payment can no longer land. */
export async function walletState() {
  const { contract } = await openWallet();
  const address = contract.address.toString({ bounceable: false });
  const info = await call<{ balance: string | number; state: string; sync_utime: number }>('getAddressInformation', { address });
  let seqno = 0;
  if (info.state === 'active') {
    const answer = await call<{ exit_code: number; stack: [string, string][] }>('runGetMethod', { address, method: 'seqno', stack: [] }, true);
    seqno = answer.exit_code === 0 ? Number(answer.stack?.[0]?.[1]) : NaN;
    if (!Number.isSafeInteger(seqno)) throw new DeliveryError('Hamyon holatini o‘qib bo‘lmadi', true);
  } else if (info.state === 'frozen') throw new DeliveryError('Hamyon muzlatilgan');
  return { address, balance: BigInt(info.balance) > 0n ? BigInt(info.balance) : 0n, seqno, active: info.state === 'active', readAt: Number(info.sync_utime) || 0 };
}

export const sameAddress = (a: string, b: string) => { try { return Address.parse(a).equals(Address.parse(b)); } catch { return false; } };

/** Reads the text that Fragment attaches to a payment, such as "50 Telegram Stars ... Ref#abc". */
export function paymentComment(payload: string) {
  try {
    const slice = Cell.fromBase64(payload).beginParse();
    return slice.loadUint(32) === 0 ? slice.loadStringTail() : '';
  } catch { return ''; }
}

export type Payment = { to: string; amount: bigint; payload: string };

/** Signs one payment. Nothing is sent: the chain accepts this message once, and only before `validUntil`. */
export async function signPayment(payment: Payment, state: { seqno: number; active: boolean }, validUntil: number) {
  const { contract, secretKey } = await openWallet();
  const transfer = {
    seqno: state.seqno, secretKey, timeout: validUntil, sendMode: SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
    messages: [internal({
      to: Address.parse(payment.to), value: payment.amount, body: Cell.fromBase64(payment.payload),
      bounce: Address.isFriendly(payment.to) ? Address.parseFriendly(payment.to).isBounceable : true,
    })],
  };
  const body = contract instanceof WalletContractV5R1 ? contract.createTransfer(transfer) : contract.createTransfer(transfer);
  const message = external({ to: contract.address, init: state.active ? undefined : contract.init, body });
  return { boc: beginCell().store(storeMessage(message)).endCell().toBoc().toString('base64'), bodyHash: body.hash().toString('hex') };
}

export const broadcast = (boc: string) => call<unknown>('sendBoc', { boc }, true);

/** Looks for the signed message among the wallet's latest transactions. */
export async function findPayment(bodyHash: string, payment: { to: string; amount: bigint }): Promise<'sent' | 'rejected' | null> {
  const { contract } = await openWallet();
  const rows = await call<{ data: string }[]>('getTransactions', { address: contract.address.toString(), limit: '30' });
  for (const row of rows) {
    const transaction = loadTransaction(Cell.fromBase64(row.data).beginParse());
    if (transaction.inMessage?.info.type !== 'external-in' || transaction.inMessage.body.hash().toString('hex') !== bodyHash) continue;
    // The wallet used the message up; no outgoing payment means that there was not enough money.
    const paid = transaction.outMessages.values().some(({ info }) => info.type === 'internal' && info.dest.equals(Address.parse(payment.to)) && info.value.coins === payment.amount);
    return paid ? 'sent' : 'rejected';
  }
  return null;
}

let rate: { value: number; at: number } | undefined;
/** So'm for one TON. The admin's own rate wins when it is higher, so that a loss is noticed. */
export async function tonPrice(adminRate: number) {
  if (!rate || Date.now() - rate.at > 60_000) {
    const data = await fetch(env().rates, { cache: 'no-store', signal: AbortSignal.timeout(10_000) }).then(r => r.json()).catch(() => null) as { rates?: { TON?: { prices?: { UZS?: number } } } } | null;
    const value = Number(data?.rates?.TON?.prices?.UZS);
    rate = value > 0 ? { value, at: Date.now() } : undefined;
  }
  const price = Math.max(adminRate, rate?.value ?? 0);
  if (!price) throw new DeliveryError('TON kursini aniqlab bo‘lmadi', true);
  return price;
}
