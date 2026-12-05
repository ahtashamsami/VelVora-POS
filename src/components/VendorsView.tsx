import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  addEntryLocal,
  deleteEntryLocal,
  deleteVendorLocal,
  getCachedVendors,
  getPendingVendorChanges,
  loadVendors as loadVendorsData,
  saveVendorLocal,
} from '../lib/vendorsOffline.ts';
import { subscribeServerReachable } from '../lib/api.ts';
import type { StoreSettings, Vendor, VendorEntry, VendorEntryType } from '../types/pos.ts';

interface VendorsViewProps {
  settings: StoreSettings;
  currentUserName: string;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const inputCls =
  'mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] text-sm focus:outline-none focus:border-[#6B1E33]';

function todayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fmtDate(s: string | null): string {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return y && m && d ? `${d}-${m}-${y}` : s;
}

function errMsg(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

type VendorForm = { name: string; phone: string; address: string; notes: string };
const EMPTY_VENDOR: VendorForm = { name: '', phone: '', address: '', notes: '' };

export function VendorsView({ settings, currentUserName, onNotify }: VendorsViewProps) {
  const cur = settings.currencySymbol || 'Rs.';
  const money = (n: number) => `${cur} ${Math.round(n).toLocaleString()}`;

  // Start from the saved copy so the screen opens at once, even offline.
  const [vendors, setVendors] = useState<Vendor[]>(() => getCachedVendors().vendors);
  const [allEntries, setAllEntries] = useState<VendorEntry[]>(() => getCachedVendors().entries);
  const [offline, setOffline] = useState(false);
  const [pending, setPending] = useState(() => getPendingVendorChanges());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [vendorFormOpen, setVendorFormOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [vendorForm, setVendorForm] = useState<VendorForm>(EMPTY_VENDOR);
  const [saving, setSaving] = useState(false);

  const [openId, setOpenId] = useState<number | null>(null);
  const openVendor = vendors.find((v) => v.id === openId) ?? null;
  const openNameRef = useRef('');
  openNameRef.current = openVendor?.name ?? openNameRef.current;
  const entries = useMemo(
    () => (openVendor ? allEntries.filter((e) => e.vendorId === openVendor.id) : []),
    [allEntries, openVendor]
  );
  const entriesLoading = false;

  const showLocal = useCallback(() => {
    const c = getCachedVendors();
    setVendors(c.vendors);
    setAllEntries(c.entries);
    setPending(getPendingVendorChanges());
  }, []);

  const loadVendors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await loadVendorsData();
      // A vendor made offline gets a new id from the server: keep it open.
      setOpenId((prev) => {
        if (prev == null || res.vendors.some((v) => v.id === prev)) return prev;
        const name = openNameRef.current.toLowerCase();
        return res.vendors.find((v) => v.name.toLowerCase() === name)?.id ?? null;
      });
      setVendors(res.vendors);
      setAllEntries(res.entries);
      setOffline(res.offline);
      setPending(getPendingVendorChanges());
      if (res.syncErrors.length > 0) onNotify(res.syncErrors[0], 'error');
    } catch (err) {
      onNotify(errMsg(err, 'Vendors load nahi ho sake.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadVendors();
    const onBack = () => void loadVendors();
    window.addEventListener('online', onBack);
    const unsub = subscribeServerReachable((ok) => {
      if (ok && getPendingVendorChanges() > 0) onBack();
    });
    return () => {
      window.removeEventListener('online', onBack);
      unsub();
    };
  }, [loadVendors]);

  /** After a local change: show it now, and send it to the server if we can. */
  const afterChange = useCallback(() => {
    showLocal();
    if (navigator.onLine) void loadVendors();
    else setOffline(true);
  }, [showLocal, loadVendors]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q) ||
        v.address.toLowerCase().includes(q)
    );
  }, [vendors, search]);

  const totals = useMemo(
    () =>
      vendors.reduce(
        (acc, v) => ({
          purchase: acc.purchase + v.totalPurchase,
          paid: acc.paid + v.totalPaid,
          balance: acc.balance + v.balance,
        }),
        { purchase: 0, paid: 0, balance: 0 }
      ),
    [vendors]
  );

  function startAddVendor() {
    setEditingVendor(null);
    setVendorForm(EMPTY_VENDOR);
    setVendorFormOpen(true);
  }

  function startEditVendor(v: Vendor) {
    setEditingVendor(v);
    setVendorForm({ name: v.name, phone: v.phone, address: v.address, notes: v.notes });
    setVendorFormOpen(true);
  }

  function saveVendor(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const v = saveVendorLocal(vendorForm, editingVendor?.id);
      onNotify(editingVendor ? `Vendor ${v.name} update ho gaya.` : `Vendor ${v.name} register ho gaya.`, 'success');
      setVendorFormOpen(false);
      afterChange();
    } catch (err) {
      onNotify(errMsg(err, 'Vendor save nahi ho saka.'), 'error');
    } finally {
      setSaving(false);
    }
  }

  function deleteVendor(v: Vendor) {
    const ok = window.confirm(
      `"${v.name}" aur iska sara purchase record (${v.entryCount} entries) delete kar dein?`
    );
    if (!ok) return;
    deleteVendorLocal(v.id);
    onNotify(`Vendor ${v.name} delete ho gaya.`, 'success');
    setOpenId(null);
    afterChange();
  }

  const [entryType, setEntryType] = useState<VendorEntryType | null>(null);
  const [entryDate, setEntryDate] = useState(todayStr());
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryRef, setEntryRef] = useState('');

  function startEntry(type: VendorEntryType) {
    setEntryType(type);
    setEntryDate(todayStr());
    setEntryAmount('');
    setEntryDesc('');
    setEntryRef('');
  }

  function saveEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!openVendor || !entryType) return;
    setSaving(true);
    try {
      const entry = addEntryLocal(
        openVendor.id,
        { type: entryType, date: entryDate, amount: Number(entryAmount), description: entryDesc, refNo: entryRef },
        currentUserName
      );
      onNotify(
        entry.type === 'purchase'
          ? `${money(entry.amount)} ki purchase ${openVendor.name} se save ho gayi.`
          : `${money(entry.amount)} payment ${openVendor.name} ko save ho gayi.`,
        'success'
      );
      setEntryType(null);
      afterChange();
    } catch (err) {
      onNotify(errMsg(err, 'Entry save nahi ho saki.'), 'error');
    } finally {
      setSaving(false);
    }
  }

  function deleteEntry(entry: VendorEntry) {
    const ok = window.confirm(
      `${entry.type === 'purchase' ? 'Purchase' : 'Payment'} ${money(entry.amount)} (${fmtDate(entry.date)}) delete kar dein?`
    );
    if (!ok) return;
    deleteEntryLocal(entry.id);
    afterChange();
  }

  const offlineBanner = (offline || pending > 0) && (
    <div className="rounded-xl border border-[#F5D9A8] bg-[#FFF8EB] px-4 py-2.5 text-xs text-[#8A5A12] mb-4">
      {offline ? 'Offline: phone mein save shuda record dikh raha hai. ' : ''}
      {pending > 0
        ? `${pending} tabdeeli abhi server par nahi gayi, internet aate hi khud chali jayegi.`
        : 'Nayi entries yahan save hongi aur internet aate hi server par chali jayengi.'}
    </div>
  );

  // ------------------------------------------------------------------
  // Vendor detail (purchase record)
  // ------------------------------------------------------------------
  const detail = openVendor && (
    <div className="space-y-5">
      <section className="bg-white border border-[#E9DFD9] rounded-xl p-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => setOpenId(null)}
              className="w-10 h-10 shrink-0 rounded-lg border border-[#E9DFD9] flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B] cursor-pointer"
              aria-label="Back to vendors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#2B1D1B]">{openVendor.name}</h2>
              <div className="text-xs text-[#6E5A56] mt-0.5">
                <span className="font-mono text-[#2B1D1B]">{openVendor.phone || '—'}</span>
                {openVendor.address ? ` · ${openVendor.address}` : ''}
              </div>
              {openVendor.notes && <div className="text-xs text-[#6E5A56] mt-1">{openVendor.notes}</div>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => startEditVendor(openVendor)}
              className="h-9 px-3 rounded-lg border border-[#E9DFD9] text-xs font-medium text-[#6E5A56] hover:text-[#2B1D1B] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" /> Edit
            </button>
            <button
              type="button"
              onClick={() => deleteVendor(openVendor)}
              className="h-9 px-3 rounded-lg border border-[#FECACA] text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 mt-4">
          <div className="rounded-lg bg-[#FAF7F4] border border-[#E9DFD9] p-3">
            <div className="text-[11px] text-[#6E5A56]">Total Purchase</div>
            <div className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#2B1D1B]">
              {money(openVendor.totalPurchase)}
            </div>
          </div>
          <div className="rounded-lg bg-[#FAF7F4] border border-[#E9DFD9] p-3">
            <div className="text-[11px] text-[#6E5A56]">Paid</div>
            <div className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#2E7D5B]">
              {money(openVendor.totalPaid)}
            </div>
          </div>
          <div className="rounded-lg bg-[#FAF7F4] border border-[#E9DFD9] p-3">
            <div className="text-[11px] text-[#6E5A56]">Balance (Dena hai)</div>
            <div
              className={`font-mono tabular-nums text-sm sm:text-base font-bold ${
                openVendor.balance > 0 ? 'text-[#B91C1C]' : 'text-[#2E7D5B]'
              }`}
            >
              {money(openVendor.balance)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 mt-3">
          <button
            type="button"
            onClick={() => startEntry('purchase')}
            className="h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShoppingCart className="w-4 h-4" /> Add Purchase
          </button>
          <button
            type="button"
            onClick={() => startEntry('payment')}
            className="h-11 rounded-lg border border-[#2E7D5B] text-[#2E7D5B] hover:bg-[#2E7D5B]/5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Banknote className="w-4 h-4" /> Add Payment
          </button>
        </div>
      </section>

      <section className="bg-white border border-[#E9DFD9] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E9DFD9] text-sm font-semibold text-[#2B1D1B]">
          Purchase Record
        </div>
        {entriesLoading && entries.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#6E5A56]">Loading...</div>
        ) : entries.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#6E5A56]">
            Abhi koi entry nahi. "Add Purchase" se pehli purchase record karein.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9DFD9] bg-[#FAF7F4] text-xs font-semibold text-[#6E5A56]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9DFD9] text-sm">
                {entries.map((en) => (
                  <tr key={en.id} className="hover:bg-[#FAF7F4]/60 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">{fmtDate(en.date)}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          en.type === 'purchase'
                            ? 'bg-[#6B1E33]/10 text-[#6B1E33]'
                            : 'bg-[#2E7D5B]/10 text-[#2E7D5B]'
                        }`}
                      >
                        {en.type === 'purchase' ? 'Purchase' : 'Payment'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#6E5A56]">
                      {en.description || '—'}
                      {en.refNo ? <span className="font-mono"> · #{en.refNo}</span> : ''}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        en.type === 'purchase' ? 'text-[#2B1D1B]' : 'text-[#2E7D5B]'
                      }`}
                    >
                      {en.type === 'payment' ? '− ' : ''}
                      {money(en.amount)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => deleteEntry(en)}
                        className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                        aria-label="Delete entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );

  // ------------------------------------------------------------------
  // Vendor list
  // ------------------------------------------------------------------
  const list = (
    <div className="space-y-5">
      <section className="grid grid-cols-3 gap-2.5">
        <div className="bg-white border border-[#E9DFD9] rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-[#6E5A56]">Total Purchase</div>
          <div className="font-mono tabular-nums text-sm sm:text-lg font-bold text-[#2B1D1B]">
            {money(totals.purchase)}
          </div>
        </div>
        <div className="bg-white border border-[#E9DFD9] rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-[#6E5A56]">Total Paid</div>
          <div className="font-mono tabular-nums text-sm sm:text-lg font-bold text-[#2E7D5B]">
            {money(totals.paid)}
          </div>
        </div>
        <div className="bg-white border border-[#E9DFD9] rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-[#6E5A56]">Balance (Dena hai)</div>
          <div className="font-mono tabular-nums text-sm sm:text-lg font-bold text-[#B91C1C]">
            {money(totals.balance)}
          </div>
        </div>
      </section>

      <section className="bg-white border border-[#E9DFD9] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6E5A56] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor by name, phone, or city..."
            className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 text-sm focus:outline-none focus:border-[#6B1E33] focus:bg-white"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadVendors()}
            className="h-11 w-11 rounded-lg border border-[#E9DFD9] flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B] cursor-pointer"
            aria-label="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={startAddVendor}
            className="h-11 px-4 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Register Vendor</span>
          </button>
        </div>
      </section>

      <section className="bg-white border border-[#E9DFD9] rounded-xl overflow-hidden">
        {loading && vendors.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#6E5A56]">Loading vendors...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#6E5A56]">
            <Truck className="w-8 h-8 mx-auto mb-2 text-[#E9DFD9]" />
            {vendors.length === 0
              ? 'Abhi koi vendor register nahi. "Register Vendor" dabayein.'
              : 'Is search se koi vendor nahi mila.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9DFD9] bg-[#FAF7F4] text-xs font-semibold text-[#6E5A56]">
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4 text-right">Total Purchase</th>
                  <th className="py-3 px-4 text-right">Paid</th>
                  <th className="py-3 px-4 text-right">Balance</th>
                  <th className="py-3 px-4">Last Entry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9DFD9] text-sm">
                {filtered.map((v) => (
                  <tr
                    key={v.id}
                    onClick={() => setOpenId(v.id)}
                    className="hover:bg-[#FAF7F4]/60 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#2B1D1B]">{v.name}</div>
                      <div className="text-xs text-[#6E5A56] font-mono">{v.phone || '—'}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {money(v.totalPurchase)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2E7D5B] whitespace-nowrap">
                      {money(v.totalPaid)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        v.balance > 0 ? 'text-[#B91C1C]' : 'text-[#2E7D5B]'
                      }`}
                    >
                      {v.balance > 0 ? money(v.balance) : 'Clear'}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#6E5A56] font-mono whitespace-nowrap">
                      {fmtDate(v.lastEntryDate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );

  return (
    <>
      {offlineBanner}
      {openVendor ? detail : list}

      {/* Register / Edit Vendor */}
      {vendorFormOpen && (
        <div className="fixed inset-0 z-50 bg-[#2B1D1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E9DFD9] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E9DFD9] flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold text-[#2B1D1B]">
                {editingVendor ? 'Edit Vendor' : 'Register Vendor'}
              </h3>
              <button
                type="button"
                onClick={() => setVendorFormOpen(false)}
                className="w-9 h-9 flex items-center justify-center text-[#6E5A56] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveVendor} className="p-5 space-y-3.5">
              <label className="block">
                <span className="text-xs font-medium text-[#6E5A56]">Vendor / Company Name</span>
                <input
                  type="text"
                  required
                  value={vendorForm.name}
                  onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })}
                  placeholder="e.g. Aman Ullah"
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#6E5A56]">Phone Number</span>
                <input
                  type="text"
                  value={vendorForm.phone}
                  onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })}
                  placeholder="+92 3xx xxx xxxx"
                  className={`${inputCls} font-mono`}
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#6E5A56]">Address / City</span>
                <input
                  type="text"
                  value={vendorForm.address}
                  onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })}
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#6E5A56]">Notes (optional)</span>
                <input
                  type="text"
                  value={vendorForm.notes}
                  onChange={(e) => setVendorForm({ ...vendorForm, notes: e.target.value })}
                  placeholder="e.g. Bra supplier, Faisalabad"
                  className={inputCls}
                />
              </label>
              <button
                type="submit"
                disabled={saving}
                className="w-full h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingVendor ? 'Save Changes' : 'Register Vendor'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Purchase / Payment */}
      {entryType && openVendor && (
        <div className="fixed inset-0 z-50 bg-[#2B1D1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E9DFD9] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E9DFD9] flex items-center justify-between">
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#2B1D1B]">
                  {entryType === 'purchase' ? 'Add Purchase' : 'Add Payment'}
                </h3>
                <div className="text-xs text-[#6E5A56]">{openVendor.name}</div>
              </div>
              <button
                type="button"
                onClick={() => setEntryType(null)}
                className="w-9 h-9 flex items-center justify-center text-[#6E5A56] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={saveEntry} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Date</span>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className={inputCls}
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Amount ({cur})</span>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={entryAmount}
                    onChange={(e) => setEntryAmount(e.target.value)}
                    placeholder="300000"
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </label>
              </div>
              <label className="block">
                <span className="text-xs font-medium text-[#6E5A56]">
                  {entryType === 'purchase' ? 'Purchase details' : 'Payment details'}
                </span>
                <input
                  type="text"
                  value={entryDesc}
                  onChange={(e) => setEntryDesc(e.target.value)}
                  placeholder={entryType === 'purchase' ? 'e.g. 200 pcs bra, mixed sizes' : 'e.g. Cash / JazzCash / Bank'}
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#6E5A56]">
                  {entryType === 'purchase' ? 'Vendor bill no. (optional)' : 'Receipt no. (optional)'}
                </span>
                <input
                  type="text"
                  value={entryRef}
                  onChange={(e) => setEntryRef(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </label>
              <button
                type="submit"
                disabled={saving}
                className={`w-full h-11 rounded-lg text-white text-sm font-semibold cursor-pointer disabled:opacity-60 ${
                  entryType === 'purchase' ? 'bg-[#6B1E33] hover:bg-[#541627]' : 'bg-[#2E7D5B] hover:bg-[#256B4D]'
                }`}
              >
                {saving ? 'Saving...' : entryType === 'purchase' ? 'Save Purchase' : 'Save Payment'}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
