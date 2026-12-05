import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Edit2, Globe, ImagePlus, Lock, Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { ShopPhotoModal } from './ShopPhotoModal.tsx';
import { buildApiUrl } from '../lib/api.ts';
import { tryOfflineLogin } from '../lib/offlineSession.ts';
import { ScanButton } from './ScanButton.tsx';
import {
  deleteProductOfflineSafe,
  adjustProductStockOfflineSafe,
  saveProductOfflineSafe,
} from '../lib/offlineSync.ts';
import type { Product, StoreSettings } from '../types/pos.ts';

interface ProductsViewProps {
  products: Product[];
  canManageProducts: boolean;
  canViewWholesale: boolean;
  settings: StoreSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  currentUsername: string;
}

const DEFAULT_CATEGORIES = ['Bra', 'Underwear', 'Pantie', 'Lingerie', 'Sleepwear', 'Shapewear'];
// Categories added with "+ Add category" are kept on this device; once a product
// uses one, it shows on every device because the list also reads product categories.
const CUSTOM_CATEGORIES_KEY = 'velvora_pos_custom_categories_v1';
const ADD_CATEGORY_VALUE = '__add_category__';

function readCustomCategories(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_CATEGORIES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((c) => typeof c === 'string' && c.trim()) : [];
  } catch {
    return [];
  }
}
const PAGE_SIZE = 10;

interface ProductFormState {
  name: string;
  sku: string;
  category: string;
  size: string;
  color: string;
  retailPrice: string;
  wholesalePrice: string;
  costPrice: string;
  stock: string;
  lowStockThreshold: string;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  sku: '',
  category: 'Bra',
  size: '34C',
  color: 'Burgundy',
  retailPrice: '',
  wholesalePrice: '',
  costPrice: '',
  stock: '10',
  lowStockThreshold: '5',
};

export function ProductsView({
  products,
  canManageProducts,
  canViewWholesale,
  settings,
  onRefresh,
  onNotify,
  currentUsername,
}: ProductsViewProps) {
  const isAdmin = canManageProducts;
  const cur = settings.currencySymbol || 'Rs.';

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [shopProduct, setShopProduct] = useState<Product | null>(null);

  const [customCategories, setCustomCategories] = useState<string[]>(() => readCustomCategories());
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [newCategory, setNewCategory] = useState('');

  const formCategories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of [...DEFAULT_CATEGORIES, ...customCategories, ...products.map((p) => p.category)]) {
      const t = (c || '').trim();
      if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
    }
    return Array.from(seen.values());
  }, [customCategories, products]);

  const categories = useMemo(() => ['All', ...formCategories], [formCategories]);

  function addCategory(): string | null {
    const name = newCategory.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) return null;
    const existing = formCategories.find((c) => c.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const next = [...customCategories, name];
    setCustomCategories(next);
    try {
      window.localStorage.setItem(CUSTOM_CATEGORIES_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    return name;
  }

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock <= p.lowStockThreshold).length,
    [products]
  );
  const hasLowStock = lowStockCount > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (lowStockOnly && p.stock > p.lowStockThreshold) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.size.toLowerCase().includes(q) ||
        p.color.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, lowStockOnly]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, categoryFilter, lowStockOnly]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const paginatedProducts = useMemo(
    () => filtered.slice(pageStart, pageStart + PAGE_SIZE),
    [filtered, pageStart]
  );

  function openAddModal() {
    setEditingProduct(null);
    setForm({
      ...EMPTY_FORM,
      sku: `VLV-${Math.floor(1000 + Math.random() * 9000)}`,
    });
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditingProduct(product);
    setForm({
      name: product.name,
      sku: product.sku,
      category: product.category,
      size: product.size,
      color: product.color,
      retailPrice: String(product.retailPrice),
      wholesalePrice: String(product.wholesalePrice),
      costPrice: String(product.costPrice),
      stock: String(product.stock),
      lowStockThreshold: String(product.lowStockThreshold),
    });
    setModalOpen(true);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim().toUpperCase(),
        category: form.category.trim(),
        size: form.size.trim(),
        color: form.color.trim(),
        retailPrice: Number(form.retailPrice) || 0,
        wholesalePrice: Number(form.wholesalePrice) || 0,
        costPrice: Number(form.costPrice) || 0,
        stock: Math.floor(Number(form.stock) || 0),
        lowStockThreshold: Math.floor(Number(form.lowStockThreshold) || 5),
      };

      const res = await saveProductOfflineSafe(editingProduct ? editingProduct.id : null, payload);
      if (editingProduct) {
        onNotify(
          res.offline
            ? `Updated ${payload.name} offline (will sync when online).`
            : `Updated ${payload.name}.`,
          'success'
        );
      } else {
        onNotify(
          res.offline
            ? `Added ${payload.name} offline (will sync when online).`
            : `Added ${payload.name}.`,
          'success'
        );
      }

      setModalOpen(false);
      if (!res.offline) {
        await onRefresh();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save product.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleStockDelta(product: Product, delta: number) {
    try {
      const res = await adjustProductStockOfflineSafe(product.id, delta);
      if (res.offline) {
        onNotify(`Stock adjusted offline for ${product.name} (will sync when online).`, 'success');
      } else {
        await onRefresh();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update stock.', 'error');
    }
  }

  function openDeleteModal(product: Product) {
    setDeletingProduct(product);
    setDeletePassword('');
    setDeleteError(null);
  }

  function closeDeleteModal() {
    setDeletingProduct(null);
    setDeletePassword('');
    setDeleteError(null);
  }

  async function handleConfirmDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!deletingProduct) return;
    if (!deletePassword) {
      setDeleteError('Please enter your account password to confirm deletion.');
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await deleteProductOfflineSafe(
        { id: deletingProduct.id, name: deletingProduct.name },
        deletePassword,
        async (pw) => Boolean(await tryOfflineLogin(currentUsername, pw))
      );
      onNotify(
        res.offline
          ? `Deleted ${deletingProduct.name} on this phone (offline). It will be removed from the database when online.`
          : `Deleted ${deletingProduct.name}.`,
        'success'
      );
      closeDeleteModal();
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete product.';
      setDeleteError(msg);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Filter & Admin Action Bar */}
      <section className="bg-white border border-[#E9DFD9] rounded-xl p-4 space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-[#6E5A56] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, size, or color..."
            className="w-full h-11 pl-10 pr-11 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 text-sm focus:outline-none focus:border-[#6B1E33] focus:bg-white"
          />
          <ScanButton onScan={(code) => setSearch(code)} onError={(m) => onNotify(m, 'error')} />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full h-11 px-3 rounded-lg border border-[#E9DFD9] bg-white text-xs font-medium text-[#2B1D1B] focus:outline-none focus:border-[#6B1E33]"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setLowStockOnly((v) => !v)}
            className={`w-full h-11 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              lowStockOnly
                ? 'bg-[#FECACA] border-[#EF4444] text-[#991B1B] font-semibold'
                : hasLowStock
                  ? 'bg-[#FEE2E2] border-[#FCA5A5] text-[#B91C1C] hover:bg-[#FECACA]'
                  : 'bg-white border-[#E9DFD9] text-[#6E5A56] hover:text-[#2B1D1B]'
            }`}
          >
            {hasLowStock ? `Low Stock (${lowStockCount})` : 'Low Stock'}
          </button>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openAddModal}
            className="w-full h-11 px-4 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        )}
      </section>

      {/* Products Table */}
      <section className="bg-white border border-[#E9DFD9] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E9DFD9] flex items-center justify-between text-xs text-[#6E5A56]">
          <span>
            {filtered.length === 0 ? (
              <>
                Showing <strong className="text-[#2B1D1B] font-mono tabular-nums">0</strong> of{' '}
                <strong className="text-[#2B1D1B] font-mono tabular-nums">{products.length}</strong> products
              </>
            ) : (
              <>
                Showing{' '}
                <strong className="text-[#2B1D1B] font-mono tabular-nums">
                  {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, filtered.length)}
                </strong>{' '}
                of <strong className="text-[#2B1D1B] font-mono tabular-nums">{filtered.length}</strong> products
              </>
            )}
          </span>
          {!isAdmin && <span>Read-only Price & Stock lookup</span>}
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#2B1D1B]">No products found</p>
            <p className="text-xs text-[#6E5A56] mt-1">
              Adjust your search or category filter, or add a new VelVora item.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9DFD9] bg-[#FAF7F4] text-xs font-semibold text-[#6E5A56]">
                  <th className="py-3 px-4">Product & Variant</th>
                  <th className="py-3 px-4 text-right">Retail</th>
                  {canViewWholesale && <th className="py-3 px-4 text-right">Wholesale</th>}
                  <th className="py-3 px-4 text-center">Stock</th>
                  {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9DFD9] text-sm">
                {paginatedProducts.map((p) => {
                  const isLow = p.stock <= p.lowStockThreshold;
                  return (
                    <tr key={p.id} className="hover:bg-[#FAF7F4]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                        {p.imageVersion ? (
                          <img
                            src={buildApiUrl(`/api/shop/image/${p.id}?v=${encodeURIComponent(p.imageVersion)}`)}
                            alt=""
                            loading="lazy"
                            className="w-9 h-11 rounded-md object-cover border border-[#E9DFD9] shrink-0"
                          />
                        ) : null}
                        <div className="min-w-0">
                        <div className="font-medium text-[#2B1D1B] flex items-center gap-1.5">
                          {p.name}
                          {p.onlineVisible === false && (
                            <span className="text-[10px] font-semibold text-[#6E5A56] bg-[#FAF7F4] border border-[#E9DFD9] rounded px-1.5 py-0.5">
                              Hidden online
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#6E5A56] mt-0.5">
                          <span className="font-mono">{p.sku}</span> · {p.category} · {p.size} · {p.color}
                        </div>
                        </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#2B1D1B] whitespace-nowrap">
                        {cur} {p.retailPrice.toLocaleString()}
                      </td>
                      {canViewWholesale && (
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#6E5A56] whitespace-nowrap">
                          {cur} {p.wholesalePrice.toLocaleString()}
                        </td>
                      )}
                      <td className="py-3 px-4 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleStockDelta(p, -1)}
                              aria-label="Decrease stock"
                              className="w-7 h-7 rounded border border-[#E9DFD9] bg-white hover:bg-[#FAF7F4] flex items-center justify-center text-[#6E5A56] cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                          )}
                          <span
                            className={`font-mono tabular-nums font-semibold min-w-[36px] text-center ${
                              p.stock === 0
                                ? 'text-[#B91C1C]'
                                : isLow
                                  ? 'text-[#B45309]'
                                  : 'text-[#2E7D5B]'
                            }`}
                          >
                            {p.stock}
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleStockDelta(p, 1)}
                              aria-label="Increase stock"
                              className="w-7 h-7 rounded border border-[#E9DFD9] bg-white hover:bg-[#FAF7F4] flex items-center justify-center text-[#6E5A56] cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setShopProduct(p)}
                              aria-label={`Online shop photo for ${p.name}`}
                              title="Online shop photo"
                              className="w-9 h-9 rounded-lg hover:bg-[#FAF7F4] inline-flex items-center justify-center text-[#6E5A56] hover:text-[#6B1E33] cursor-pointer"
                            >
                              {p.imageVersion ? <Globe className="w-4 h-4" /> : <ImagePlus className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              aria-label={`Edit ${p.name}`}
                              className="w-9 h-9 rounded-lg hover:bg-[#FAF7F4] inline-flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B] cursor-pointer"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openDeleteModal(p)}
                              aria-label={`Delete ${p.name}`}
                              className="w-9 h-9 rounded-lg hover:bg-[#FEF2F2] inline-flex items-center justify-center text-[#6E5A56] hover:text-[#B91C1C] cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar (10 products per page) */}
        {filtered.length > PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-[#E9DFD9] bg-[#FAF7F4]/60 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#6E5A56]">
              Page <strong className="font-mono tabular-nums text-[#2B1D1B]">{safePage}</strong> of{' '}
              <strong className="font-mono tabular-nums text-[#2B1D1B]">{totalPages}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 rounded-lg border border-[#E9DFD9] bg-white hover:bg-[#FAF7F4] text-xs font-medium text-[#2B1D1B] inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => setCurrentPage(pageNum)}
                  className={`w-8 h-8 rounded-lg border font-mono tabular-nums text-xs font-semibold transition-colors cursor-pointer ${
                    pageNum === safePage
                      ? 'bg-[#6B1E33] border-[#6B1E33] text-white'
                      : 'bg-white border-[#E9DFD9] text-[#6E5A56] hover:text-[#2B1D1B] hover:bg-[#FAF7F4]'
                  }`}
                >
                  {pageNum}
                </button>
              ))}
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2.5 rounded-lg border border-[#E9DFD9] bg-white hover:bg-[#FAF7F4] text-xs font-medium text-[#2B1D1B] inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#2B1D1B]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl border border-[#E9DFD9] max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-[#E9DFD9] flex items-center justify-between sticky top-0 bg-white">
              <h3 className="font-display text-2xl font-semibold text-[#2B1D1B]">
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-9 h-9 flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-[#6E5A56]">Product Name</span>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Velvet Lace Balconette Bra"
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] text-sm focus:outline-none focus:border-[#6B1E33]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">SKU / Code</span>
                  <span className="relative block mt-1">
                    <input
                      type="text"
                      required
                      value={form.sku}
                      onChange={(e) => setForm({ ...form, sku: e.target.value })}
                      placeholder="VLV-BR105 or scan barcode"
                      className="w-full h-11 pl-3 pr-11 rounded-lg border border-[#E9DFD9] font-mono text-sm focus:outline-none focus:border-[#6B1E33]"
                    />
                    <ScanButton
                      onScan={(code) => {
                        const clash = products.find(
                          (p) =>
                            p.sku.trim().toLowerCase() === code.trim().toLowerCase() &&
                            p.id !== editingProduct?.id
                        );
                        setForm((f) => ({ ...f, sku: code }));
                        if (clash) onNotify(`Code ${code} is already used by ${clash.name}.`, 'error');
                      }}
                      onError={(m) => onNotify(m, 'error')}
                    />
                  </span>
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Category</span>
                  <select
                    value={formCategories.includes(form.category) ? form.category : ''}
                    onChange={(e) => {
                      if (e.target.value === ADD_CATEGORY_VALUE) {
                        setNewCategory('');
                        setNewCategoryOpen(true);
                        return;
                      }
                      setForm({ ...form, category: e.target.value });
                    }}
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] bg-white text-sm focus:outline-none focus:border-[#6B1E33]"
                  >
                    {!formCategories.includes(form.category) && (
                      <option value="" disabled>
                        {form.category || 'Choose category'}
                      </option>
                    )}
                    {formCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    <option value={ADD_CATEGORY_VALUE}>+ Add category…</option>
                  </select>
                  {newCategoryOpen && (
                    <div className="mt-2 flex gap-2">
                      <input
                        type="text"
                        autoFocus
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const added = addCategory();
                            if (added) {
                              setForm({ ...form, category: added });
                              setNewCategoryOpen(false);
                            }
                          }
                        }}
                        placeholder="New category name"
                        className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[#E9DFD9] text-sm focus:outline-none focus:border-[#6B1E33]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const added = addCategory();
                          if (added) {
                            setForm({ ...form, category: added });
                            setNewCategoryOpen(false);
                          }
                        }}
                        className="h-10 px-3 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold cursor-pointer"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewCategoryOpen(false)}
                        className="h-10 w-10 rounded-lg border border-[#E9DFD9] flex items-center justify-center text-[#6E5A56] cursor-pointer"
                        aria-label="Cancel new category"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Size</span>
                  <input
                    type="text"
                    required
                    value={form.size}
                    onChange={(e) => setForm({ ...form, size: e.target.value })}
                    placeholder="32B / 34C / M / L"
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] text-sm focus:outline-none focus:border-[#6B1E33]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Color</span>
                  <input
                    type="text"
                    required
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    placeholder="Ivory / Burgundy / Noir"
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] text-sm focus:outline-none focus:border-[#6B1E33]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Stock Quantity</span>
                  <input
                    type="number"
                    min={0}
                    required
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] font-mono tabular-nums text-sm focus:outline-none focus:border-[#6B1E33]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Retail Price ({cur})</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={form.retailPrice}
                    onChange={(e) => setForm({ ...form, retailPrice: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] font-mono tabular-nums text-sm focus:outline-none focus:border-[#6B1E33]"
                  />
                </label>

                {canViewWholesale && (
                  <label className="block">
                    <span className="text-xs font-medium text-[#6E5A56]">Wholesale Price ({cur})</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      required
                      value={form.wholesalePrice}
                      onChange={(e) => setForm({ ...form, wholesalePrice: e.target.value })}
                      className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] font-mono tabular-nums text-sm focus:outline-none focus:border-[#6B1E33]"
                    />
                  </label>
                )}

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Cost Price ({cur})</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.costPrice}
                    onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] font-mono tabular-nums text-sm focus:outline-none focus:border-[#6B1E33]"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-[#6E5A56]">Low Stock Alert At</span>
                  <input
                    type="number"
                    min={0}
                    value={form.lowStockThreshold}
                    onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] font-mono tabular-nums text-sm focus:outline-none focus:border-[#6B1E33]"
                  />
                </label>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex-1 h-11 rounded-lg border border-[#E9DFD9] text-xs font-semibold text-[#6E5A56] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingProduct ? 'Save Changes' : 'Add Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {shopProduct && (
        <ShopPhotoModal
          product={shopProduct}
          onClose={() => setShopProduct(null)}
          onSaved={onRefresh}
          onNotify={onNotify}
        />
      )}

      {/* Delete Confirmation Modal with Password Verification */}
      {deletingProduct && (
        <div className="fixed inset-0 z-50 bg-[#2B1D1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E9DFD9] p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-2xl font-semibold text-[#2B1D1B]">Delete Product</h3>
              <button
                type="button"
                onClick={closeDeleteModal}
                aria-label="Close delete confirmation"
                className="w-8 h-8 flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[#6E5A56] mt-2">
              Remove <strong className="text-[#2B1D1B]">{deletingProduct.name}</strong> ({deletingProduct.sku}) from your active catalog? Existing bill history will remain intact.
            </p>

            <form onSubmit={handleConfirmDelete} className="mt-4 space-y-4">
              <label className="block">
                <span className="text-xs font-medium text-[#6E5A56] inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#6B1E33]" />
                  <span>Confirm with your account password</span>
                </span>
                <input
                  type="password"
                  required
                  autoFocus
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => {
                    setDeletePassword(e.target.value);
                    if (deleteError) setDeleteError(null);
                  }}
                  placeholder="Enter your password"
                  className="mt-1.5 w-full h-11 px-3 rounded-lg border border-[#E9DFD9] text-sm text-[#2B1D1B] focus:outline-none focus:border-[#6B1E33]"
                />
              </label>

              {deleteError && (
                <div className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                  {deleteError}
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={closeDeleteModal}
                  className="flex-1 h-10 rounded-lg border border-[#E9DFD9] text-xs font-semibold text-[#6E5A56] disabled:opacity-60 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleting || !deletePassword}
                  className="flex-1 h-10 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {deleting ? 'Verifying...' : 'Confirm Delete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
