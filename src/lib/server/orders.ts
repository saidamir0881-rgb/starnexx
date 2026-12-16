export type DemoOrder = {
  id: string;
  userId: string;
  username: string;
  quantity: number;
  unitPrice: number;
  total: number;
  paymentStatus: string;
  deliveryStatus: string;
  createdAt: string;
};

// Demo-only process memory. Replace with database storage for persistent orders.
export const orders = new Map<string, DemoOrder>();
