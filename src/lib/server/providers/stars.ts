export interface StarsProvider {
  readonly mode: string;
  validateUsername(username: string): Promise<boolean>;
  getPrice(quantity: number): Promise<number>;
  purchase(input: { username: string; quantity: number; orderId: string }): Promise<{ status: 'pending'; demo: boolean }>;
  getStatus(orderId: string): Promise<'pending' | 'completed' | 'failed'>;
}

export class MockStarsProvider implements StarsProvider {
  readonly mode = 'mock';
  async validateUsername(username: string) { return /^[A-Za-z0-9_]{5,32}$/.test(username.replace(/^@/, '')); }
  async getPrice(quantity: number) { return quantity * 200; }
  async purchase() { return { status: 'pending' as const, demo: true }; }
  async getStatus() { return 'pending' as const; }
}

/** Safe adapter placeholder: no undocumented PayStars paths or payloads are assumed. */
export class PayStarsProvider implements StarsProvider {
  readonly mode = 'paystars';
  private configured() { return process.env.PAYSTARS_ENABLED === 'true' && Boolean(process.env.PAYSTARS_API_KEY && process.env.PAYSTARS_BASE_URL); }
  async validateUsername(username: string) { if (!this.configured()) throw new Error('PayStars is disabled or not configured'); return /^[A-Za-z0-9_]{5,32}$/.test(username.replace(/^@/, '')); }
  async getPrice(quantity: number) { if (!this.configured()) throw new Error('PayStars is disabled or not configured'); return quantity * 200; }
  async purchase(): Promise<{ status: 'pending'; demo: boolean }> { if (!this.configured()) throw new Error('PayStars is disabled or not configured'); throw new Error('PayStars adapter needs its documented API contract before sending requests'); }
  async getStatus(): Promise<'pending' | 'completed' | 'failed'> { if (!this.configured()) throw new Error('PayStars is disabled or not configured'); return 'pending'; }
}
