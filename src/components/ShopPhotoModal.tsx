import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { apiRequest, buildApiUrl } from '../lib/api.ts';
import type { Product } from '../types/pos.ts';

interface ShopPhotoModalProps {
  product: Product;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

/** Shrinks a photo in the browser so uploads stay small (max 1000px, JPEG). */
async function resizeToJpeg(file: File, maxSide = 1000, quality = 0.82): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read this photo.'));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not process this photo.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const BODY_TYPES: Array<{ id: 'slim' | 'medium' | 'curvy' | 'plus'; label: string }> = [
  { id: 'slim', label: 'Slim' },
  { id: 'medium', label: 'Medium' },
  { id: 'curvy', label: 'Curvy' },
  { id: 'plus', label: 'Plus' },
];

/** One tile per body shape: the shop shows this photo to customers who picked that shape. */
function ModelPhotos({ product, onNotify }: { product: Product; onNotify: ShopPhotoModalProps['onNotify'] }) {
  const [models, setModels] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);

  useEffect(() => {
    apiRequest<{ models: Record<string, string> }>(`/api/products/${product.id}/shop-media`)
      .then((d) => setModels(d.models || {}))
      .catch(() => undefined);
  }, [product.id]);

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const type = target.current;
    if (!file || !type) return;
    setBusy(type);
    try {
      const dataUrl = await resizeToJpeg(file);
      await apiRequest(`/api/products/${product.id}/model-image/${type}`, { method: 'PUT', body: { dataUrl } });
      setModels((m) => ({ ...m, [type]: String(Date.now()) }));
      onNotify('Model photo saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save the photo.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (type: string) => {
    setBusy(type);
    try {
      await apiRequest(`/api/products/${product.id}/model-image/${type}`, { method: 'DELETE' });
      setModels((m) => {
        const next = { ...m };
        delete next[type];
        return next;
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove the photo.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-5">
      <p className="text-sm font-semibold text-[#2B1D1B]">Model photos by body shape</p>
      <p className="text-[11px] text-[#6E5A56] mt-0.5">
        Optional. Customers who choose this body shape in "My fit" see this photo. Use only photos of models who agreed to it.
      </p>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void upload(e)} />
      <div className="grid grid-cols-4 gap-2 mt-2">
        {BODY_TYPES.map((b) => {
          const v = models[b.id];
          return (
            <div key={b.id} className="text-center">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  target.current = b.id;
                  fileRef.current?.click();
                }}
                aria-label={`${v ? 'Change' : 'Add'} ${b.label} model photo`}
                className="w-full aspect-[4/5] rounded-lg border border-dashed border-[#C9A9A6] bg-[#FAF7F4] overflow-hidden flex items-center justify-center cursor-pointer disabled:opacity-60"
              >
                {busy === b.id ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#6B1E33]" />
                ) : v ? (
                  <img
                    src={buildApiUrl(`/api/shop/model-image/${product.id}/${b.id}?v=${encodeURIComponent(v)}`)}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ImagePlus className="w-4 h-4 text-[#6E5A56]" />
                )}
              </button>
              <p className="text-[11px] font-medium text-[#2B1D1B] mt-1">{b.label}</p>
              {v && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void remove(b.id)}
                  className="text-[10px] text-[#B91C1C] cursor-pointer"
                >
                  Remove
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ShopPhotoModal({ product, onClose, onSaved, onNotify }: ShopPhotoModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(
    product.imageVersion
      ? buildApiUrl(`/api/shop/image/${product.id}?v=${encodeURIComponent(product.imageVersion)}`)
      : null
  );
  const [pending, setPending] = useState<string | null>(null);
  const [visible, setVisible] = useState(product.onlineVisible !== false);
  const [busy, setBusy] = useState(false);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeToJpeg(file);
      setPending(dataUrl);
      setPreview(dataUrl);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not read this photo.', 'error');
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      if (pending) {
        await apiRequest(`/api/products/${product.id}/image`, { method: 'PUT', body: { dataUrl: pending } });
      }
      if (visible !== (product.onlineVisible !== false)) {
        await apiRequest(`/api/products/${product.id}/online`, { method: 'PATCH', body: { visible } });
      }
      await onSaved();
      onNotify('Online shop details saved.');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = async () => {
    setBusy(true);
    try {
      await apiRequest(`/api/products/${product.id}/image`, { method: 'DELETE' });
      setPreview(null);
      setPending(null);
      await onSaved();
      onNotify('Photo removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove the photo.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#2B1D1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E9DFD9] p-6 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-2xl font-semibold text-[#2B1D1B]">Online Shop</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-[#6E5A56] mt-1">
          {product.name} · {product.color} · {product.size}
        </p>

        <div className="mt-4 h-56 rounded-xl bg-[#FAF7F4] border border-[#E9DFD9] overflow-hidden flex items-center justify-center">
          {preview ? (
            <img src={preview} alt={product.name} className="w-full h-full object-cover" />
          ) : (
            <p className="text-xs text-[#6E5A56] px-6 text-center">
              No photo yet. The shop shows the VelVora logo in this colour until you add one.
            </p>
          )}
        </div>
        <p className="text-[11px] text-[#6E5A56] mt-2">
          One photo is used for every size of this product in {product.color}.
        </p>

        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e)} />
        <div className="flex gap-2 mt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="flex-1 h-10 rounded-lg border border-[#6B1E33] text-[#6B1E33] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <ImagePlus className="w-4 h-4" />
            {preview ? 'Change Photo' : 'Add Photo'}
          </button>
          {product.imageVersion && !pending && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void removePhoto()}
              aria-label="Remove photo"
              className="w-10 h-10 rounded-lg border border-[#E9DFD9] text-[#B91C1C] inline-flex items-center justify-center disabled:opacity-60 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <ModelPhotos product={product} onNotify={onNotify} />

        <label className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[#E9DFD9] px-3 py-2.5 cursor-pointer">
          <span className="text-sm text-[#2B1D1B]">Show in online shop</span>
          <input
            type="checkbox"
            checked={visible}
            onChange={(e) => setVisible(e.target.checked)}
            className="w-5 h-5 accent-[#6B1E33]"
          />
        </label>

        <div className="flex gap-2.5 mt-5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="flex-1 h-10 rounded-lg border border-[#E9DFD9] text-xs font-semibold text-[#6E5A56] disabled:opacity-60 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="flex-1 h-10 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold disabled:opacity-60 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
