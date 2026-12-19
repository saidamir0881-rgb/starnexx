export type PaymentStatus = 'pending' | 'confirmed' | 'failed';
export interface PaymentProvider {
  readonly mode: string;
  createPayment(input: { orderId: string; amount: number }): Promise<{ id: string; status: PaymentStatus; mock: boolean }>;
  verifyWebhook(rawBody: string, signature: string | undefined): boolean;
}

/** No external transfer is made. Mock payments can never confirm a real order. */
export class MockPaymentProvider implements PaymentProvider {
  readonly mode = 'mock';
  async createPayment(input: { orderId: string; amount: number }) {
    return { id: `mock_${input.orderId}`, status: 'pending' as const, mock: true };
  }
  verifyWebhook() { return false; }
}

/** Integration shell. Implement only after the wallet provider contract is supplied. */
export class WalletPaymentProvider implements PaymentProvider {
  readonly mode = 'wallet';
  async createPayment(): Promise<{ id: string; status: PaymentStatus; mock: boolean }> {
    if (process.env.WALLET_ENABLED !== 'true' || !process.env.WALLET_API_KEY || !process.env.WALLET_API_URL) throw new Error('Wallet provider is not configured');
    throw new Error('Wallet adapter needs the documented provider contract before it can make requests');
  }
  verifyWebhook() { return false; }
}
