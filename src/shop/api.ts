const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export interface ShopVariant {
  id: number;
  size: string;
  color: string;
  price: number;
  inStock: boolean;
  imageVersion: string | null;
  /** Model photo versions by body type */
  models?: Partial<Record<'slim' | 'medium' | 'curvy' | 'plus', string>>;
}

export interface ShopProduct {
  key: string;
  name: string;
  category: string;
  price: number;
  variants: ShopVariant[];
}

export interface ShopSettings {
  open: boolean;
  whatsapp: string;
  deliveryFee: number;
  freeDeliveryOver: number;
  announcement: string;
}

export interface Catalog {
  store: { name: string; phone: string; address: string };
  settings: ShopSettings;
  products: ShopProduct[];
}

export interface PlacedOrder {
  orderNumber: string;
  subTotal: number;
  deliveryFee: number;
  grandTotal: number;
  items: Array<{ name: string; size: string; color: string; qty: number; lineTotal: number }>;
}

export interface TrackedOrder {
  orderNumber: string;
  status: 'new' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
  createdAt: string;
  grandTotal: number;
  items: Array<{ name: string; size: string; color: string; qty: number }>;
}

export class ShopApiError extends Error {
  productId?: number;
  available?: number;
  constructor(message: string, extra?: { productId?: number; available?: number }) {
    super(message);
    this.productId = extra?.productId;
    this.available = extra?.available;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new ShopApiError('No internet connection. Please check your connection and try again.');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ShopApiError(String(data.error || 'Something went wrong. Please try again.'), {
      productId: typeof data.productId === 'number' ? data.productId : undefined,
      available: typeof data.available === 'number' ? data.available : undefined,
    });
  }
  return data as T;
}

export const shopApi = {
  catalog: () => call<Catalog>('/api/shop/catalog'),
  placeOrder: (body: {
    name: string;
    phone: string;
    city: string;
    address: string;
    notes: string;
    website: string;
    items: Array<{ productId: number; qty: number }>;
  }) =>
    call<{ order: PlacedOrder; whatsapp: string }>('/api/shop/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  track: (orderNumber: string, phone: string) =>
    call<{ order: TrackedOrder }>(
      `/api/shop/orders/${encodeURIComponent(orderNumber.trim().toUpperCase())}?phone=${encodeURIComponent(phone)}`
    ),
};

export function imageUrl(variant: ShopVariant): string | null {
  if (!variant.imageVersion) return null;
  return `${API_BASE}/api/shop/image/${variant.id}?v=${encodeURIComponent(variant.imageVersion)}`;
}

export function modelImageUrl(variant: ShopVariant, bodyType: string): string | null {
  const v = variant.models?.[bodyType as keyof NonNullable<ShopVariant['models']>];
  if (!v) return null;
  return `${API_BASE}/api/shop/model-image/${variant.id}/${bodyType}?v=${encodeURIComponent(v)}`;
}

export function formatRs(n: number): string {
  return `Rs ${Math.round(n).toLocaleString('en-PK')}`;
}

/** WhatsApp link for a Pakistani number like 03001234567. */
export function whatsappLink(phone: string, text: string): string {
  const intl = phone.replace(/^0/, '92');
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}
