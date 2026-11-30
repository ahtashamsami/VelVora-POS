import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, Sparkles, Trash2, X } from 'lucide-react';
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
const ANGLES: Array<{ id: 'front' | 'back' | 'side'; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'side', label: 'Side' },
];

function ModelPhotos({ product, onNotify }: { product: Product; onNotify: ShopPhotoModalProps['onNotify'] }) {
  const [models, setModels] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  // AI photos waiting for the owner's OK (not on the shop yet)
  const [pending, setPending] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState(false);
  const stopBatch = useRef(false);
  const hasMainPhoto = !!product.imageVersion;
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

  const generate = async (slot: string): Promise<boolean> => {
    setBusy(slot);
    try {
      const d = await apiRequest<{ dataUrl: string }>(`/api/products/${product.id}/model-image/${slot}/generate`, {
        method: 'POST',
      });
      setPending((p) => ({ ...p, [slot]: d.dataUrl }));
      return true;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'The AI could not make this photo.', 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const generateAllEmpty = async () => {
    setBatch(true);
    stopBatch.current = false;
    for (const b of BODY_TYPES) {
      for (const a of ANGLES) {
        const slot = a.id === 'front' ? b.id : `${b.id}-${a.id}`;
        if (stopBatch.current) break;
        if (models[slot] || pending[slot]) continue;
        const ok = await generate(slot);
        if (!ok) stopBatch.current = true;
      }
    }
    setBatch(false);
  };

  const approve = async (slot: string) => {
    const dataUrl = pending[slot];
    if (!dataUrl) return;
    setBusy(slot);
    try {
      // Re-encode as a smaller JPEG before saving
      const blob = await (await fetch(dataUrl)).blob();
      const small = await resizeToJpeg(new File([blob], 'ai.png', { type: blob.type }));
      await apiRequest(`/api/products/${product.id}/model-image/${slot}`, { method: 'PUT', body: { dataUrl: small } });
      setModels((m) => ({ ...m, [slot]: String(Date.now()) }));
      setPending((p) => {
        const next = { ...p };
        delete next[slot];
        return next;
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save the photo.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const discard = (slot: string) =>
    setPending((p) => {
      const next = { ...p };
      delete next[slot];
      return next;
    });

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
        Optional. Customers who choose a body shape in "My fit" see these front, back and side photos.
      </p>
      <div className="mt-2 rounded-lg bg-[#FAF7F4] border border-[#E9DFD9] p-2.5">
        <p className="text-[11px] text-[#6E5A56]">
          AI can dress a made-up model in this product, using the main photo above. AI photos only go to the shop after you
          press <Check className="inline w-3 h-3" /> on each one. Free daily limit.
        </p>
        {batch ? (
          <button
            type="button"
            onClick={() => {
              stopBatch.current = true;
            }}
            className="mt-2 w-full h-9 rounded-lg border border-[#E9DFD9] bg-white text-xs font-semibold text-[#6E5A56] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Making photos... tap to stop
          </button>
        ) : (
          <button
            type="button"
            disabled={!hasMainPhoto || busy !== null}
            onClick={() => void generateAllEmpty()}
            className="mt-2 w-full h-9 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" /> Make empty photos with AI
          </button>
        )}
        {!hasMainPhoto && <p className="text-[11px] text-[#B45309] mt-1.5">Add and save the main photo first.</p>}
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void upload(e)} />
      <div className="mt-2 grid grid-cols-[auto_repeat(3,minmax(0,1fr))] gap-x-2 gap-y-2 items-center">
        <span />
        {ANGLES.map((a) => (
          <span key={a.id} className="text-[10px] font-semibold text-[#6E5A56] text-center">
            {a.label}
          </span>
        ))}
        {BODY_TYPES.map((b) => (
          <React.Fragment key={b.id}>
            <span className="text-[11px] font-medium text-[#2B1D1B] pr-1">{b.label}</span>
            {ANGLES.map((a) => {
              const slot = a.id === 'front' ? b.id : `${b.id}-${a.id}`;
              const v = models[slot];
              const draft = pending[slot];
              if (draft) {
                return (
                  <div key={slot} className="relative">
                    <div className="w-full aspect-[4/5] rounded-lg border-2 border-[#B8975A] overflow-hidden">
                      <img src={draft} alt={`AI ${b.label} ${a.label} preview`} className="w-full h-full object-cover" />
                    </div>
                    <div className="absolute inset-x-0 bottom-1 flex justify-center gap-1">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void approve(slot)}
                        aria-label={`Use this ${b.label} ${a.label} AI photo`}
                        className="w-6 h-6 rounded-full bg-[#2E7D5B] text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                      >
                        {busy === slot ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => discard(slot)}
                        aria-label={`Discard this ${b.label} ${a.label} AI photo`}
                        className="w-6 h-6 rounded-full bg-white border border-[#E9DFD9] text-[#B91C1C] inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }
              return (
                <div key={slot} className="relative">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      target.current = slot;
                      fileRef.current?.click();
                    }}
                    aria-label={`${v ? 'Change' : 'Add'} ${b.label} ${a.label} model photo`}
                    className="w-full aspect-[4/5] rounded-lg border border-dashed border-[#C9A9A6] bg-[#FAF7F4] overflow-hidden flex items-center justify-center cursor-pointer disabled:opacity-60"
                  >
                    {busy === slot ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#6B1E33]" />
                    ) : v ? (
                      <img
                        src={buildApiUrl(`/api/shop/model-image/${product.id}/${slot}?v=${encodeURIComponent(v)}`)}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="w-4 h-4 text-[#6E5A56]" />
                    )}
                  </button>
                  {hasMainPhoto && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void generate(slot)}
                      aria-label={`Make ${b.label} ${a.label} photo with AI`}
                      title="Make with AI"
                      className="absolute bottom-1 left-1 w-5 h-5 rounded-full bg-white/90 border border-[#E9DFD9] text-[#6B1E33] inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="w-3 h-3" />
                    </button>
                  )}
                  {v && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void remove(slot)}
                      aria-label={`Remove ${b.label} ${a.label} model photo`}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white border border-[#E9DFD9] text-[#B91C1C] inline-flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </React.Fragment>
        ))}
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
