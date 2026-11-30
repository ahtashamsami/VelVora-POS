import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Settings2,
  Truck,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

type OrderStatus = 'new' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

interface OnlineOrder {
  id: number;
  orderNumber: string;
  status: OrderStatus;
  customerName: string;
  phone: string;
  city: string;
  address: string;
  notes: string;
  subTotal: number;
  deliveryFee: number;
  grandTotal: number;
  billId: number | null;
  createdAt: string;
  items: Array<{ productName: string; sku: string; size: string; color: string; unitPrice: number; qty: number; lineTotal: number }>;
}

interface ShopSettings {
  open: boolean;
  whatsapp: string;
  deliveryFee: number;
  freeDeliveryOver: number;
  announcement: string;
}

interface OnlineOrdersViewProps {
  currency: string;
  canEditSettings: boolean;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onChanged?: () => void;
}

const TABS: Array<{ id: OrderStatus | 'all'; label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'shipped', label: 'Shipped' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'all', label: 'All' },
];

const STATUS_STYLE: Record<OrderStatus, string> = {
  new: 'bg-[#FDF2F4] text-[#6B1E33] border-[#F3C9D2]',
  confirmed: 'bg-[#FFF7E8] text-[#92590B] border-[#F5DDB0]',
  shipped: 'bg-[#EEF4FF] text-[#2B4C8C] border-[#C9D8F5]',
  delivered: 'bg-[#EEF8F2] text-[#2E7D5B] border-[#C3E6D2]',
  cancelled: 'bg-[#F4F2F1] text-[#6E5A56] border-[#E2DCD9]',
};

const NEXT_STEP: Partial<Record<OrderStatus, { to: OrderStatus; label: string; icon: typeof Check }>> = {
  new: { to: 'confirmed', label: 'Confirm Order', icon: Check },
  confirmed: { to: 'shipped', label: 'Mark Shipped', icon: Truck },
  shipped: { to: 'delivered', label: 'Mark Delivered (Cash Received)', icon: Check },
};

function waLink(phone: string, text: string) {
  return `https://wa.me/${phone.replace(/^0/, '92')}?text=${encodeURIComponent(text)}`;
}

function formatWhen(ts: string) {
  const d = new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime())
    ? ts
    : d.toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function OnlineOrdersView({ currency, canEditSettings, onNotify, onChanged }: OnlineOrdersViewProps) {
  const [tab, setTab] = useState<OrderStatus | 'all'>('new');
  const [orders, setOrders] = useState<OnlineOrder[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = tab === 'all' ? '' : `?status=${tab}`;
      const data = await apiRequest<{ orders: OnlineOrder[]; counts: Record<string, number> }>(`/api/online-orders${q}`);
      setOrders(data.orders);
      setCounts(data.counts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load online orders.', 'error');
    } finally {
      setLoading(false);
    }
  }, [tab, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const move = async (order: OnlineOrder, to: OrderStatus) => {
    setBusyId(order.id);
    try {
      await apiRequest(`/api/online-orders/${order.id}/status`, { method: 'PATCH', body: { status: to } });
      onNotify(
        to === 'cancelled'
          ? `${order.orderNumber} cancelled. Stock returned.`
          : to === 'delivered'
            ? `${order.orderNumber} delivered and added to sales.`
            : `${order.orderNumber} marked ${to}.`
      );
      setConfirmCancelId(null);
      await load();
      onChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update the order.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const shopUrl = `${window.location.origin}/shop`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-semibold text-[#2B1D1B]">Online Orders</h2>
          <p className="text-sm text-[#6E5A56]">
            Orders from your website. Stock is reserved when the customer orders. Cancelling puts it back.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={shopUrl}
            target="_blank"
            rel="noreferrer"
            className="h-10 px-3 rounded-lg border border-[#E9DFD9] bg-white text-xs font-semibold text-[#6B1E33] inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-4 h-4" /> Open Shop
          </a>
          {canEditSettings && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="h-10 px-3 rounded-lg border border-[#E9DFD9] bg-white text-xs font-semibold text-[#2B1D1B] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-4 h-4" /> Shop Settings
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh"
            className="w-10 h-10 rounded-lg border border-[#E9DFD9] bg-white inline-flex items-center justify-center text-[#6E5A56] cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const n = t.id === 'all' ? undefined : counts[t.id];
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 h-9 px-3.5 rounded-full text-xs font-semibold border cursor-pointer ${
                tab === t.id ? 'bg-[#6B1E33] text-white border-[#6B1E33]' : 'bg-white text-[#6E5A56] border-[#E9DFD9]'
              }`}
            >
              {t.label}
              {n ? <span className="ml-1.5 opacity-80">{n}</span> : null}
            </button>
          );
        })}
      </div>

      {!loading && orders.length === 0 && (
        <div className="bg-white rounded-2xl border border-[#E9DFD9] p-8 text-center text-sm text-[#6E5A56]">
          {tab === 'new' ? 'No new online orders right now.' : 'No orders here.'}
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {orders.map((o) => {
          const next = NEXT_STEP[o.status];
          const NextIcon = next?.icon;
          const canCancel = o.status !== 'cancelled' && o.status !== 'delivered';
          const busy = busyId === o.id;
          return (
            <article key={o.id} className="bg-white rounded-2xl border border-[#E9DFD9] p-4 space-y-3">
              <header className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-sm font-semibold text-[#2B1D1B]">{o.orderNumber}</p>
                  <p className="text-xs text-[#6E5A56]">{formatWhen(o.createdAt)}</p>
                </div>
                <span className={`text-[11px] font-semibold capitalize border rounded-full px-2.5 py-1 ${STATUS_STYLE[o.status]}`}>
                  {o.status}
                </span>
              </header>

              <div className="text-sm">
                <p className="font-semibold text-[#2B1D1B]">{o.customerName}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-xs">
                  <a href={`tel:${o.phone}`} className="inline-flex items-center gap-1 text-[#6B1E33] font-medium">
                    <Phone className="w-3.5 h-3.5" /> {o.phone}
                  </a>
                  <a
                    href={waLink(o.phone, `Assalam o Alaikum ${o.customerName}, VelVora se aap ka order ${o.orderNumber} confirm karna tha.`)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#2E7D5B] font-medium"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                </div>
                <p className="mt-1.5 text-xs text-[#6E5A56] flex gap-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    {o.address}, <strong className="text-[#2B1D1B]">{o.city}</strong>
                  </span>
                </p>
                {o.notes && <p className="mt-1.5 text-xs bg-[#FAF7F4] rounded-lg px-2.5 py-1.5">Note: {o.notes}</p>}
              </div>

              <ul className="text-xs divide-y divide-[#F1EAE6] border-y border-[#F1EAE6]">
                {o.items.map((it, i) => (
                  <li key={i} className="py-1.5 flex justify-between gap-2">
                    <span>
                      {it.qty} × {it.productName}{' '}
                      <span className="text-[#6E5A56]">
                        ({it.color}, {it.size}) <span className="font-mono">{it.sku}</span>
                      </span>
                    </span>
                    <span className="font-mono tabular-nums">{it.lineTotal.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
              <div className="text-xs flex justify-between text-[#6E5A56]">
                <span>Delivery</span>
                <span className="font-mono">{o.deliveryFee ? o.deliveryFee.toLocaleString() : 'Free'}</span>
              </div>
              <div className="flex justify-between font-semibold text-sm">
                <span>Cash to collect</span>
                <span className="font-mono">
                  {currency} {o.grandTotal.toLocaleString()}
                </span>
              </div>

              {(next || canCancel) && (
                <div className="flex gap-2 pt-1">
                  {next && NextIcon && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void move(o, next.to)}
                      className="flex-1 h-10 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <NextIcon className="w-4 h-4" />}
                      {next.label}
                    </button>
                  )}
                  {canCancel &&
                    (confirmCancelId === o.id ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void move(o, 'cancelled')}
                        className="h-10 px-3 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
                      >
                        Yes, cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmCancelId(o.id)}
                        className="h-10 px-3 rounded-lg border border-[#E9DFD9] text-xs font-semibold text-[#B91C1C] disabled:opacity-60 cursor-pointer"
                      >
                        Cancel
                      </button>
                    ))}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {settingsOpen && <ShopSettingsModal onClose={() => setSettingsOpen(false)} onNotify={onNotify} currency={currency} />}
    </div>
  );
}

function ShopSettingsModal({ onClose, onNotify, currency }: { onClose: () => void; onNotify: OnlineOrdersViewProps['onNotify']; currency: string }) {
  const [s, setS] = useState<ShopSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiRequest<{ settings: ShopSettings }>('/api/shop-admin/settings')
      .then((d) => setS(d.settings))
      .catch((err) => onNotify(err instanceof Error ? err.message : 'Could not load shop settings.', 'error'));
  }, [onNotify]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!s) return;
    setSaving(true);
    try {
      const d = await apiRequest<{ settings: ShopSettings }>('/api/shop-admin/settings', { method: 'PUT', body: s });
      setS(d.settings);
      onNotify('Shop settings saved.');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const input = 'mt-1 w-full h-10 px-3 rounded-lg border border-[#E9DFD9] text-sm focus:outline-none focus:border-[#6B1E33]';
  return (
    <div className="fixed inset-0 z-50 bg-[#2B1D1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <form onSubmit={save} className="w-full max-w-sm bg-white rounded-2xl border border-[#E9DFD9] p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-2xl font-semibold text-[#2B1D1B]">Shop Settings</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 flex items-center justify-center text-[#6E5A56] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!s ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#6B1E33]" />
          </div>
        ) : (
          <>
            <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E9DFD9] px-3 py-2.5 cursor-pointer">
              <span className="text-sm">Taking online orders</span>
              <input type="checkbox" checked={s.open} onChange={(e) => setS({ ...s, open: e.target.checked })} className="w-5 h-5 accent-[#6B1E33]" />
            </label>
            <label className="block text-xs font-medium text-[#6E5A56]">
              WhatsApp number
              <input className={input} value={s.whatsapp} onChange={(e) => setS({ ...s, whatsapp: e.target.value })} placeholder="03001234567" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-[#6E5A56]">
                Delivery charge ({currency})
                <input className={input} type="number" min={0} value={s.deliveryFee} onChange={(e) => setS({ ...s, deliveryFee: Number(e.target.value) })} />
              </label>
              <label className="block text-xs font-medium text-[#6E5A56]">
                Free delivery over
                <input className={input} type="number" min={0} value={s.freeDeliveryOver} onChange={(e) => setS({ ...s, freeDeliveryOver: Number(e.target.value) })} />
              </label>
            </div>
            <p className="text-[11px] text-[#6E5A56]">Set "Free delivery over" to 0 to always charge delivery.</p>
            <label className="block text-xs font-medium text-[#6E5A56]">
              Message at top of shop (optional)
              <input className={input} maxLength={140} value={s.announcement} onChange={(e) => setS({ ...s, announcement: e.target.value })} placeholder="Eid sale: new arrivals this week" />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="w-full h-10 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
