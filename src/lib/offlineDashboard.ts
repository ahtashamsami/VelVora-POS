// Dashboard numbers that keep working offline:
// - the last report from the server is saved per date range / staff filter,
// - bills made offline (not synced yet) are added on top so totals update at once,
// - with no saved report, the report is built from the bills kept on this device.
import type { AnalyticsReport, Bill, ProfitLossBucket, Product } from '../types/pos.ts';
import { getPendingOfflineBillIds, loadWorkspaceCache } from './offlineSync.ts';

const REPORT_CACHE_KEY = 'velvora_pos_dashboard_cache_v1';
const MAX_CACHED = 12;

type CacheMap = Record<string, { savedAt: string; report: AnalyticsReport }>;

function cacheKey(from: string, to: string, salespersonId: string): string {
  return `${from}|${to}|${salespersonId}`;
}

function readCache(): CacheMap {
  try {
    const raw = JSON.parse(window.localStorage.getItem(REPORT_CACHE_KEY) || '{}');
    return raw && typeof raw === 'object' ? (raw as CacheMap) : {};
  } catch {
    return {};
  }
}

export function saveDashboardReport(from: string, to: string, salespersonId: string, report: AnalyticsReport): void {
  try {
    const cache = readCache();
    cache[cacheKey(from, to, salespersonId)] = { savedAt: new Date().toISOString(), report };
    const keys = Object.keys(cache).sort((a, b) => cache[b].savedAt.localeCompare(cache[a].savedAt));
    for (const k of keys.slice(MAX_CACHED)) delete cache[k];
    window.localStorage.setItem(REPORT_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // storage full: dashboard still works from local bills
  }
}

export function loadDashboardReport(from: string, to: string, salespersonId: string): AnalyticsReport | null {
  return readCache()[cacheKey(from, to, salespersonId)]?.report ?? null;
}

/** Calendar date (YYYY-MM-DD, UTC) of a bill, the same way the server's report groups bills. */
export function billDay(createdAt: string): string {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(createdAt) ? createdAt : `${createdAt.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? createdAt.slice(0, 10) : d.toISOString().slice(0, 10);
}

function inRange(b: Bill, from: string, to: string, salespersonId: string): boolean {
  if (b.status !== 'completed') return false;
  const day = billDay(b.createdAt);
  if (day < from || day > to) return false;
  if (salespersonId && String(b.createdById) !== salespersonId) return false;
  return true;
}

/** Offline bills (not on the server yet) for this range. */
export function pendingOfflineBills(from: string, to: string, salespersonId: string): Bill[] {
  const cache = loadWorkspaceCache();
  if (!cache) return [];
  const pending = getPendingOfflineBillIds();
  return cache.bills.filter((b) => b.id < 0 && pending.has(b.id) && inRange(b, from, to, salespersonId));
}

/** Synced bills kept on this device for this range (used when there is no saved report). */
function cachedServerBills(from: string, to: string, salespersonId: string): Bill[] {
  const cache = loadWorkspaceCache();
  if (!cache) return [];
  return cache.bills.filter((b) => b.id > 0 && inRange(b, from, to, salespersonId));
}

function emptyBucket(): ProfitLossBucket {
  return { grossRevenue: 0, returnsRefund: 0, netRevenue: 0, costValue: 0, profitOrLoss: 0, marginPercent: 0, unitsSold: 0 };
}

function finishBucket(b: ProfitLossBucket): ProfitLossBucket {
  const grossRevenue = Number(b.grossRevenue.toFixed(2));
  const netRevenue = Number((b.grossRevenue - b.returnsRefund).toFixed(2));
  const costValue = Number(b.costValue.toFixed(2));
  const profitOrLoss = Number((netRevenue - costValue).toFixed(2));
  return {
    grossRevenue,
    returnsRefund: Number(b.returnsRefund.toFixed(2)),
    netRevenue,
    costValue,
    profitOrLoss,
    marginPercent: netRevenue > 0 ? Number(((profitOrLoss / netRevenue) * 100).toFixed(1)) : 0,
    unitsSold: b.unitsSold,
  };
}

/** Adds bills to a report (summary, profit, ledger). Returns a new report. */
export function addBillsToReport(base: AnalyticsReport, extra: Bill[], products: Product[]): AnalyticsReport {
  if (extra.length === 0) return base;
  const costOf = new Map(products.map((p) => [p.id, Number(p.costPrice) || 0]));
  const s = { ...base.summary };
  const retail = { ...base.profitLoss.retail };
  const wholesale = { ...base.profitLoss.wholesale };

  for (const b of extra) {
    s.billsCount += 1;
    s.grossSale += b.subTotal;
    s.totalDiscount += b.discount;
    s.totalSale += b.grandTotal;
    s.netSaleAfterReturns += b.grandTotal;
    s.creditSale += b.creditAmount;
    if (b.paymentMethod === 'bank') s.bankSale += b.paidAmount;
    else s.cashSale += b.paidAmount;
    for (const it of b.items) {
      s.totalItemsSold += it.qty;
      const bucket = it.priceTier === 'wholesale' ? wholesale : retail;
      if (it.priceTier === 'wholesale') s.wholesaleSale += it.lineTotal;
      else s.retailSale += it.lineTotal;
      bucket.grossRevenue += it.lineTotal;
      bucket.unitsSold += it.qty;
      bucket.costValue += (costOf.get(it.productId) ?? 0) * it.qty;
    }
  }
  const round = (n: number) => Number(n.toFixed(2));
  for (const k of ['grossSale', 'totalDiscount', 'totalSale', 'netSaleAfterReturns', 'creditSale', 'bankSale', 'cashSale', 'wholesaleSale', 'retailSale'] as const) {
    s[k] = round(s[k]);
  }
  const r = finishBucket(retail);
  const w = finishBucket(wholesale);
  const total = finishBucket({
    grossRevenue: r.grossRevenue + w.grossRevenue,
    returnsRefund: r.returnsRefund + w.returnsRefund,
    netRevenue: 0,
    costValue: r.costValue + w.costValue,
    profitOrLoss: 0,
    marginPercent: 0,
    unitsSold: r.unitsSold + w.unitsSold,
  });
  const bills = [...extra, ...base.bills].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { ...base, summary: s, profitLoss: { retail: r, wholesale: w, total }, bills };
}

/** Report built only from what this device has (no internet and nothing saved for this range). */
export function buildLocalReport(from: string, to: string, salespersonId: string): AnalyticsReport {
  const cache = loadWorkspaceCache();
  const products = cache?.products ?? [];
  const inventoryValue = products.reduce((sum, p) => sum + (Number(p.costPrice) || 0) * Math.max(0, p.stock), 0);
  const base: AnalyticsReport = {
    from,
    to,
    year: Number(to.slice(0, 4)) || new Date().getFullYear(),
    salespersonId: salespersonId ? Number(salespersonId) : null,
    salespersonName: null,
    salespeople: [],
    summary: {
      billsCount: 0,
      grossSale: 0,
      totalDiscount: 0,
      totalSale: 0,
      returnsCount: 0,
      totalReturns: 0,
      netSaleAfterReturns: 0,
      inventoryValue: Number(inventoryValue.toFixed(2)),
      bankSale: 0,
      cashSale: 0,
      creditSale: 0,
      onlineSale: 0,
      onlineOrdersCount: 0,
      onlinePendingCount: 0,
      onlinePendingTotal: 0,
      retailSale: 0,
      wholesaleSale: 0,
      totalItemsSold: 0,
    },
    profitLoss: { retail: emptyBucket(), wholesale: emptyBucket(), total: emptyBucket() },
    monthly: [],
    bills: [],
    topProducts: [],
  };
  return addBillsToReport(base, cachedServerBills(from, to, salespersonId), products);
}

export function withPendingOfflineBills(report: AnalyticsReport, from: string, to: string, salespersonId: string): AnalyticsReport {
  const extra = pendingOfflineBills(from, to, salespersonId);
  // Never count a bill twice if the server already has it
  const known = new Set(report.bills.map((b) => b.id));
  return addBillsToReport(report, extra.filter((b) => !known.has(b.id)), loadWorkspaceCache()?.products ?? []);
}
