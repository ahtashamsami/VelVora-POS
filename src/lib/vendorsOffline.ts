// Offline support for Vendors & Purchases.
// The last vendor list (with every entry) is kept in localStorage, so the
// screen opens without internet. Changes made offline go into a small queue
// and are sent to the server, in order, when the internet comes back.

import { ApiHttpError, apiRequest, isNetworkOfflineError } from './api.ts';
import type { Vendor, VendorEntry, VendorEntryType } from '../types/pos.ts';

const CACHE_KEY = 'velvora_pos_vendors_cache_v1';
const QUEUE_KEY = 'velvora_pos_vendors_queue_v1';

export interface VendorFields {
  name: string;
  phone: string;
  address: string;
  notes: string;
}

export interface EntryFields {
  type: VendorEntryType;
  date: string;
  amount: number;
  description: string;
  refNo: string;
}

interface VendorCache {
  vendors: Vendor[];
  entries: VendorEntry[];
  savedAt: string;
}

type QueueOp =
  | { op: 'createVendor'; tempId: number; data: VendorFields }
  | { op: 'updateVendor'; id: number; data: VendorFields }
  | { op: 'deleteVendor'; id: number }
  | { op: 'addEntry'; tempId: number; vendorId: number; data: EntryFields }
  | { op: 'deleteEntry'; id: number };

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: keep going without the cache
  }
}

function readCache(): VendorCache {
  return read<VendorCache>(CACHE_KEY, { vendors: [], entries: [], savedAt: '' });
}

function readQueue(): QueueOp[] {
  return read<QueueOp[]>(QUEUE_KEY, []);
}

function writeQueue(q: QueueOp[]): void {
  write(QUEUE_KEY, q);
}

function tempId(): number {
  return -(Date.now() * 1000 + Math.floor(Math.random() * 1000));
}

/** After the server gives a real id, swap the temp id in the saved copy too. */
function remapCached(kind: 'vendor' | 'entry', oldId: number, newId: number): void {
  const c = readCache();
  if (kind === 'vendor') {
    c.vendors = c.vendors.map((v) => (v.id === oldId ? { ...v, id: newId } : v));
    c.entries = c.entries.map((e) => (e.vendorId === oldId ? { ...e, vendorId: newId } : e));
  } else {
    c.entries = c.entries.map((e) => (e.id === oldId ? { ...e, id: newId } : e));
  }
  write(CACHE_KEY, c);
}

/** Totals are always recomputed from the entries, so offline changes show at once. */
function withTotals(vendors: Vendor[], entries: VendorEntry[]): Vendor[] {
  return vendors.map((v) => {
    const mine = entries.filter((e) => e.vendorId === v.id);
    const totalPurchase = mine.filter((e) => e.type === 'purchase').reduce((s, e) => s + e.amount, 0);
    const totalPaid = mine.filter((e) => e.type === 'payment').reduce((s, e) => s + e.amount, 0);
    const last = mine.reduce<string | null>((m, e) => (!m || e.date > m ? e.date : m), null);
    return {
      ...v,
      totalPurchase,
      totalPaid,
      balance: Math.round((totalPurchase - totalPaid) * 100) / 100,
      entryCount: mine.length,
      lastEntryDate: last,
    };
  });
}

function sortEntries(list: VendorEntry[]): VendorEntry[] {
  return [...list].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
}

function saveCache(vendors: Vendor[], entries: VendorEntry[]): VendorCache {
  const cache: VendorCache = {
    vendors: withTotals(vendors, entries).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    ),
    entries: sortEntries(entries),
    savedAt: new Date().toISOString(),
  };
  write(CACHE_KEY, cache);
  return cache;
}

export function getPendingVendorChanges(): number {
  return readQueue().length;
}

export function getCachedVendors(): { vendors: Vendor[]; entries: VendorEntry[] } {
  const c = readCache();
  return { vendors: withTotals(c.vendors, c.entries), entries: c.entries };
}

function nowStamp(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

let flushing: Promise<{ synced: number; errors: string[] }> | null = null;

/** Sends queued offline changes to the server. Safe to call any time. */
export function flushVendorQueue(): Promise<{ synced: number; errors: string[] }> {
  if (flushing) return flushing;
  flushing = (async () => {
    const idMap = new Map<number, number>();
    const mapId = (id: number) => idMap.get(id) ?? id;
    let synced = 0;
    const errors: string[] = [];
    let queue = readQueue();
    while (queue.length > 0) {
      const item = queue[0];
      try {
        if (item.op === 'createVendor') {
          try {
            const res = await apiRequest<{ vendor: Vendor }>('/api/vendors', { method: 'POST', body: item.data });
            idMap.set(item.tempId, res.vendor.id);
            remapCached('vendor', item.tempId, res.vendor.id);
          } catch (err) {
            // Same name already on the server (e.g. added from another phone): use that vendor.
            if (err instanceof ApiHttpError && err.status === 409) {
              const list = await apiRequest<{ vendors: Vendor[] }>('/api/vendors');
              const found = list.vendors.find((v) => v.name.toLowerCase() === item.data.name.trim().toLowerCase());
              if (!found) throw err;
              idMap.set(item.tempId, found.id);
              remapCached('vendor', item.tempId, found.id);
            } else {
              throw err;
            }
          }
        } else if (item.op === 'updateVendor') {
          await apiRequest(`/api/vendors/${mapId(item.id)}`, { method: 'PUT', body: item.data });
        } else if (item.op === 'deleteVendor') {
          await apiRequest(`/api/vendors/${mapId(item.id)}`, { method: 'DELETE' });
        } else if (item.op === 'addEntry') {
          const res = await apiRequest<{ entry: VendorEntry }>(`/api/vendors/${mapId(item.vendorId)}/entries`, {
            method: 'POST',
            body: item.data,
          });
          if (res.entry) {
            idMap.set(item.tempId, res.entry.id);
            remapCached('entry', item.tempId, res.entry.id);
          }
        } else if (item.op === 'deleteEntry') {
          await apiRequest(`/api/vendor-entries/${mapId(item.id)}`, { method: 'DELETE' });
        }
        synced += 1;
      } catch (err) {
        if (isNetworkOfflineError(err)) break; // still offline: try again later
        // The server refused this change (e.g. already deleted): drop it, keep the rest.
        if (!(err instanceof ApiHttpError && err.status === 404)) {
          errors.push(err instanceof Error ? err.message : 'A vendor change could not be synced.');
        }
      }
      // Later queued items may point at temp ids that now have real ids.
      queue = readQueue().slice(1).map((q) => {
        if (q.op === 'updateVendor' || q.op === 'deleteVendor' || q.op === 'deleteEntry') {
          return { ...q, id: mapId(q.id) };
        }
        if (q.op === 'addEntry') return { ...q, vendorId: mapId(q.vendorId) };
        return q;
      });
      writeQueue(queue);
    }
    return { synced, errors };
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/**
 * Loads vendors: sends offline changes first, then fetches fresh data and
 * saves it for offline use. Without internet it returns the saved copy.
 */
export async function loadVendors(): Promise<{
  vendors: Vendor[];
  entries: VendorEntry[];
  offline: boolean;
  syncErrors: string[];
}> {
  let syncErrors: string[] = [];
  try {
    if (readQueue().length > 0) {
      const res = await flushVendorQueue();
      syncErrors = res.errors;
      if (readQueue().length > 0) throw new Error('offline');
    }
    const res = await apiRequest<{ vendors: Vendor[]; entries: VendorEntry[] }>('/api/vendors?entries=1');
    const cache = saveCache(res.vendors, res.entries || []);
    return { vendors: cache.vendors, entries: cache.entries, offline: false, syncErrors };
  } catch (err) {
    if (!isNetworkOfflineError(err) && !(err instanceof Error && err.message === 'offline')) throw err;
    const c = getCachedVendors();
    return { vendors: c.vendors, entries: c.entries, offline: true, syncErrors };
  }
}

// ---------------------------------------------------------------------------
// Changes: saved locally right away, then sent to the server (now or later)
// ---------------------------------------------------------------------------

function nameTaken(vendors: Vendor[], name: string, exceptId?: number): boolean {
  const n = name.trim().toLowerCase();
  return vendors.some((v) => v.id !== exceptId && v.name.trim().toLowerCase() === n);
}

export function saveVendorLocal(data: VendorFields, editId?: number): Vendor {
  const cache = readCache();
  const name = data.name.trim();
  if (!name) throw new Error('Vendor name is required.');
  if (nameTaken(cache.vendors, name, editId)) throw new Error(`Vendor "${name}" is already registered.`);
  const clean = { ...data, name };
  let vendor: Vendor;
  if (editId != null) {
    const existing = cache.vendors.find((v) => v.id === editId);
    if (!existing) throw new Error('Vendor not found.');
    vendor = { ...existing, ...clean };
    cache.vendors = cache.vendors.map((v) => (v.id === editId ? vendor : v));
    const q = readQueue();
    const pendingCreate = q.find((x) => x.op === 'createVendor' && x.tempId === editId);
    if (pendingCreate && pendingCreate.op === 'createVendor') {
      pendingCreate.data = clean; // not on the server yet: just change what will be sent
      writeQueue(q);
    } else {
      writeQueue([...q, { op: 'updateVendor', id: editId, data: clean }]);
    }
  } else {
    const id = tempId();
    vendor = {
      id,
      ...clean,
      createdAt: nowStamp(),
      totalPurchase: 0,
      totalPaid: 0,
      balance: 0,
      entryCount: 0,
      lastEntryDate: null,
    };
    cache.vendors = [...cache.vendors, vendor];
    writeQueue([...readQueue(), { op: 'createVendor', tempId: id, data: clean }]);
  }
  saveCache(cache.vendors, cache.entries);
  return vendor;
}

export function deleteVendorLocal(id: number): void {
  const cache = readCache();
  const entryIds = new Set(cache.entries.filter((e) => e.vendorId === id).map((e) => e.id));
  saveCache(
    cache.vendors.filter((v) => v.id !== id),
    cache.entries.filter((e) => e.vendorId !== id)
  );
  const q = readQueue();
  if (id < 0) {
    // Never reached the server: forget every queued change for it.
    writeQueue(
      q.filter(
        (x) =>
          !(x.op === 'createVendor' && x.tempId === id) &&
          !((x.op === 'updateVendor' || x.op === 'deleteVendor') && x.id === id) &&
          !(x.op === 'addEntry' && x.vendorId === id) &&
          !(x.op === 'deleteEntry' && entryIds.has(x.id))
      )
    );
  } else {
    writeQueue([...q, { op: 'deleteVendor', id }]);
  }
}

export function addEntryLocal(vendorId: number, data: EntryFields, createdByName: string): VendorEntry {
  if (!(data.amount > 0)) throw new Error('Amount must be more than 0.');
  const cache = readCache();
  if (!cache.vendors.some((v) => v.id === vendorId)) throw new Error('Vendor not found.');
  const id = tempId();
  const entry: VendorEntry = {
    id,
    vendorId,
    type: data.type,
    date: data.date,
    amount: Math.round(data.amount * 100) / 100,
    description: data.description.trim(),
    refNo: data.refNo.trim(),
    createdByName,
    createdAt: nowStamp(),
  };
  saveCache(cache.vendors, [...cache.entries, entry]);
  writeQueue([...readQueue(), { op: 'addEntry', tempId: id, vendorId, data: { ...data, amount: entry.amount } }]);
  return entry;
}

export function deleteEntryLocal(entryId: number): void {
  const cache = readCache();
  saveCache(
    cache.vendors,
    cache.entries.filter((e) => e.id !== entryId)
  );
  const q = readQueue();
  if (entryId < 0) {
    writeQueue(q.filter((x) => !(x.op === 'addEntry' && x.tempId === entryId)));
  } else {
    writeQueue([...q, { op: 'deleteEntry', id: entryId }]);
  }
}
