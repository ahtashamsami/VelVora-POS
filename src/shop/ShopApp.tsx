import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  formatRs,
  imageUrl,
  modelImageUrl,
  shopApi,
  ShopApiError,
  whatsappLink,
  type Catalog,
  type PlacedOrder,
  type ShopProduct,
  type ShopVariant,
  type TrackedOrder,
} from './api.ts';
import {
  BODY_TYPES,
  BODY_TYPE_INFO,
  braSizeFrom,
  briefSizeFrom,
  fitSummary,
  isMySize,
  loadFit,
  saveFit,
  type BodyType,
  type FitProfile,
} from './fit.ts';

// ---------------------------------------------------------------------------
// Bag (kept in localStorage so it survives a refresh)
// ---------------------------------------------------------------------------
interface BagLine {
  variantId: number;
  qty: number;
}
const BAG_KEY = 'velvora-shop-bag-v1';
const CUSTOMER_KEY = 'velvora-shop-customer-v1';

function loadBag(): BagLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(BAG_KEY) || '[]');
    return Array.isArray(raw)
      ? raw.filter((l) => Number.isInteger(l?.variantId) && Number.isInteger(l?.qty) && l.qty > 0)
      : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Colour names from the POS → swatch colours
// ---------------------------------------------------------------------------
const COLOR_MAP: Array<[RegExp, string]> = [
  [/burgundy|maroon|wine/i, '#6B1E33'],
  [/black/i, '#1E1A1B'],
  [/white|ivory/i, '#F7F3EF'],
  [/skin|nude|beige|tan/i, '#D9B39A'],
  [/cream/i, '#EFE3CF'],
  [/peach/i, '#F2B9A0'],
  [/baby pink|light pink/i, '#F3C6CF'],
  [/pink|rose/i, '#E48AA4'],
  [/red/i, '#B3243A'],
  [/navy/i, '#1F2A4A'],
  [/sky|light blue/i, '#9CC3E6'],
  [/blue/i, '#3559A8'],
  [/green|mint/i, '#5E8C6A'],
  [/purple|lavender|lilac/i, '#9A7BB8'],
  [/grey|gray|silver/i, '#9A9497'],
  [/brown|coffee|choco/i, '#6A4636'],
  [/yellow|mustard/i, '#E1B84A'],
  [/orange/i, '#E07B3C'],
];
function swatch(color: string): string {
  for (const [re, hex] of COLOR_MAP) if (re.test(color)) return hex;
  return '#C98A97';
}
function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return r * 0.299 + g * 0.587 + b * 0.114 > 170;
}

// ---------------------------------------------------------------------------
// Brand mark: two petals and a gold bud. Also used as the photo stand-in,
// filled with the product's own colour.
// ---------------------------------------------------------------------------
function PetalMark({ fill = '#5E1A2E', inner = '#C98A97', bud = '#B8975A', className }: {
  fill?: string;
  inner?: string;
  bud?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path fill={fill} d="M32 57 C 23 46 9 31 11 9 C 22 13 30.5 29 32 57 Z" />
      <path fill={fill} d="M32 57 C 41 46 55 31 53 9 C 42 13 33.5 29 32 57 Z" />
      <path fill={inner} opacity="0.55" d="M32 50 C 27 40 20 27 21 15 C 27 20 31 33 32 50 Z" />
      <path fill={inner} opacity="0.55" d="M32 50 C 37 40 44 27 43 15 C 37 20 33 33 32 50 Z" />
      <circle fill={bud} cx="32" cy="11" r="3.5" />
    </svg>
  );
}

type Angle = 'front' | 'back' | 'side';
const ANGLES: Angle[] = ['front', 'back', 'side'];
const ANGLE_LABEL: Record<Angle, string> = { front: 'Front', back: 'Back', side: 'Side' };
function slotOf(bodyType: BodyType, angle: Angle = 'front'): string {
  return angle === 'front' ? bodyType : `${bodyType}-${angle}`;
}
function hasShape(v: ShopVariant, b: BodyType): boolean {
  return ANGLES.some((a) => !!v.models?.[slotOf(b, a)]);
}

function ProductImage({ variant, name, eager, bodyType, angle = 'front' }: {
  variant: ShopVariant;
  name: string;
  eager?: boolean;
  bodyType?: BodyType;
  angle?: Angle;
}) {
  const modelUrl = bodyType
    ? modelImageUrl(variant, slotOf(bodyType, angle)) ??
      ANGLES.map((a) => modelImageUrl(variant, slotOf(bodyType, a))).find(Boolean) ??
      null
    : null;
  const url = modelUrl ?? imageUrl(variant);
  const [failed, setFailed] = useState<string | null>(null);
  if (url && failed !== url) {
    return (
      <img
        key={url}
        src={url}
        alt={modelUrl ? `${name}, ${variant.color}, on a ${BODY_TYPE_INFO[bodyType!].label.toLowerCase()} model, ${angle} view` : `${name}, ${variant.color}`}
        loading={eager ? 'eager' : 'lazy'}
        onError={() => setFailed(url)}
      />
    );
  }
  const c = swatch(variant.color);
  return (
    <div className="ph" style={{ ['--ph' as string]: c }} role="img" aria-label={`${name}, ${variant.color}`}>
      <PetalMark fill={c} inner={isLight(c) ? '#C98A97' : '#F3E4E6'} className="ph-mark" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------------------
function Sheet({ open, onClose, label, children, side = 'bottom' }: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  side?: 'bottom' | 'right';
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        className={`sheet sheet-${side}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
      >
        <button type="button" className="sheet-close" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        {children}
      </div>
    </div>
  );
}

function BagIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
      <path d="M5 8h14l-1 12H6L5 8z" />
      <path d="M9 8V6a3 3 0 016 0v2" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="icon wa">
      <path d="M12 3a9 9 0 00-7.8 13.5L3 21l4.6-1.2A9 9 0 1012 3z" />
      <path d="M9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.6-2-1-1 1c-1.2-.5-2.4-1.7-2.9-2.9l1-1-1-2-1.6 1z" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
type View = 'shop' | 'checkout' | 'done';

export function ShopApp() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState('All');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [bag, setBag] = useState<BagLine[]>(loadBag);
  const [bagOpen, setBagOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState(false);
  const [fit, setFit] = useState<FitProfile>(loadFit);
  const [fitOpen, setFitOpen] = useState(false);
  const [view, setView] = useState<View>('shop');
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setCatalog(await shopApi.catalog());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the shop.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    localStorage.setItem(BAG_KEY, JSON.stringify(bag));
  }, [bag]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Deep link: /shop#p=<product-key>
  useEffect(() => {
    const fromHash = () => {
      const m = location.hash.match(/^#p=(.+)$/);
      setOpenKey(m ? decodeURIComponent(m[1]) : null);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);
  const openProduct = (key: string | null) => {
    if (key) {
      location.hash = `p=${encodeURIComponent(key)}`;
    } else {
      history.replaceState(null, '', location.pathname + location.search);
      setOpenKey(null);
    }
  };

  const variantIndex = useMemo(() => {
    const map = new Map<number, { product: ShopProduct; variant: ShopVariant }>();
    catalog?.products.forEach((product) => product.variants.forEach((variant) => map.set(variant.id, { product, variant })));
    return map;
  }, [catalog]);

  const bagLines = useMemo(
    () =>
      bag
        .map((l) => ({ ...l, ...variantIndex.get(l.variantId)! }))
        .filter((l) => l.product && l.variant),
    [bag, variantIndex]
  );
  const bagCount = bagLines.reduce((s, l) => s + l.qty, 0);
  const subTotal = bagLines.reduce((s, l) => s + l.qty * l.variant.price, 0);
  const settings = catalog?.settings;
  const deliveryFee =
    settings && !(settings.freeDeliveryOver > 0 && subTotal >= settings.freeDeliveryOver) ? settings.deliveryFee : 0;

  const categories = useMemo(() => {
    const set = new Set(catalog?.products.map((p) => p.category) ?? []);
    return ['All', ...[...set].sort()];
  }, [catalog]);

  const shown = useMemo(() => {
    const list = catalog?.products ?? [];
    const filtered = category === 'All' ? list : list.filter((p) => p.category === category);
    // In-stock first, sold-out last
    return [...filtered].sort(
      (a, b) => Number(b.variants.some((v) => v.inStock)) - Number(a.variants.some((v) => v.inStock))
    );
  }, [catalog, category]);

  const addToBag = (variant: ShopVariant, qty: number) => {
    setBag((prev) => {
      const existing = prev.find((l) => l.variantId === variant.id);
      if (existing) {
        return prev.map((l) => (l.variantId === variant.id ? { ...l, qty: Math.min(10, l.qty + qty) } : l));
      }
      return [...prev, { variantId: variant.id, qty }];
    });
    setToast('Added to your bag');
  };

  const setQty = (variantId: number, qty: number) =>
    setBag((prev) =>
      qty <= 0 ? prev.filter((l) => l.variantId !== variantId) : prev.map((l) => (l.variantId === variantId ? { ...l, qty } : l))
    );

  const openProductData = openKey ? catalog?.products.find((p) => p.key === openKey) ?? null : null;
  const wa = settings?.whatsapp || '';

  return (
    <div className="shop">
      <a className="skip" href="#main">
        Skip to products
      </a>
      <header className="topbar">
        <button type="button" className="brand" onClick={() => { setView('shop'); window.scrollTo({ top: 0 }); }}>
          <PetalMark className="brand-mark" />
          <span className="brand-word">VelVora</span>
        </button>
        <nav className="top-actions" aria-label="Shop">
          <button type="button" className="fit-btn" onClick={() => setFitOpen(true)}>
            {fitSummary(fit) ? 'My fit' : 'Find my fit'}
          </button>
          <button type="button" className="link-btn hide-sm" onClick={() => setTrackOpen(true)}>
            Track order
          </button>
          {wa && (
            <a className="icon-btn" href={whatsappLink(wa, 'Hi VelVora, I have a question.')} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp">
              <WhatsAppIcon />
            </a>
          )}
          <button type="button" className="bag-btn" onClick={() => setBagOpen(true)} aria-label={`Bag, ${bagCount} item${bagCount === 1 ? '' : 's'}`}>
            <BagIcon />
            {bagCount > 0 && <span className="bag-count">{bagCount}</span>}
          </button>
        </nav>
      </header>

      {view === 'shop' && (
        <>
          <section className="hero">
            <div className="hero-copy">
              <h1>
                Made to fit.
                <br />
                Delivered to your door.
              </h1>
              <p>
                Bras and intimates from our shop in Mailsi. Choose your size, order here, and pay cash when it
                arrives.
              </p>
              <a href="#main" className="btn btn-light">
                Shop the collection
              </a>
            </div>
            <PetalMark className="hero-mark" fill="#7A2840" inner="#E9B9C3" bud="#D8B878" />
          </section>

          <ul className="promises" aria-label="How ordering works">
            <li>
              <strong>Cash on delivery</strong>
              <span>Pay when your parcel arrives</span>
            </li>
            <li>
              <strong>
                {settings && settings.freeDeliveryOver > 0
                  ? `Free delivery over ${formatRs(settings.freeDeliveryOver)}`
                  : settings
                    ? `Delivery ${formatRs(settings.deliveryFee)}`
                    : 'Delivery'}
              </strong>
              <span>
                {settings && settings.freeDeliveryOver > 0
                  ? `Otherwise ${formatRs(settings.deliveryFee)}`
                  : 'Anywhere we deliver'}
              </span>
            </li>
            <li>
              <strong>Size help on WhatsApp</strong>
              <span>Not sure of your size? Ask us</span>
            </li>
          </ul>

          <section className="fit-band" aria-label="Your fit">
            {fitSummary(fit) ? (
              <p>
                Showing your fit: <strong>{fitSummary(fit)}</strong>. Your size is marked on each product, and model
                photos match your body shape where we have them.
              </p>
            ) : (
              <p>
                Tell us your body shape and measurements. We will mark your size on every product and show photos on a
                model with a shape like yours.
              </p>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => setFitOpen(true)}>
              {fitSummary(fit) ? 'Change my fit' : 'Find my fit'}
            </button>
          </section>

          {settings?.announcement && <p className="announce">{settings.announcement}</p>}
          {settings && !settings.open && (
            <p className="announce closed">Online orders are paused right now. You can still message us on WhatsApp.</p>
          )}

          <main id="main" className="catalog">
            <div className="catalog-head">
              <h2>The collection</h2>
              {categories.length > 2 && (
                <div className="chips" role="tablist" aria-label="Categories">
                  {categories.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="tab"
                      aria-selected={category === c}
                      className={`chip ${category === c ? 'on' : ''}`}
                      onClick={() => setCategory(c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!catalog && !loadError && (
              <div className="grid" aria-busy="true">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="card skeleton" />
                ))}
              </div>
            )}
            {loadError && (
              <div className="empty">
                <p>{loadError}</p>
                <button type="button" className="btn" onClick={() => void load()}>
                  Try again
                </button>
              </div>
            )}
            {catalog && shown.length === 0 && (
              <div className="empty">
                <p>New pieces are on their way. Message us on WhatsApp to ask what is in the shop today.</p>
              </div>
            )}
            {catalog && shown.length > 0 && (
              <div className="grid">
                {shown.map((p) => (
                  <ProductCard key={p.key} product={p} bodyType={fit.bodyType} onOpen={() => openProduct(p.key)} />
                ))}
              </div>
            )}
          </main>
        </>
      )}

      {view === 'checkout' && catalog && (
        <Checkout
          lines={bagLines}
          subTotal={subTotal}
          deliveryFee={deliveryFee}
          open={catalog.settings.open}
          onBack={() => setView('shop')}
          onSoldOut={(variantId, available) => {
            setQty(variantId, available);
            void load();
          }}
          onPlaced={(order) => {
            setPlaced(order);
            setBag([]);
            setView('done');
            window.scrollTo({ top: 0 });
            void load();
          }}
        />
      )}

      {view === 'done' && placed && (
        <Confirmation order={placed} whatsapp={wa} onContinue={() => setView('shop')} />
      )}

      <footer className="foot">
        <div>
          <PetalMark className="foot-mark" fill="#F3E4E6" inner="#C98A97" />
          <p className="foot-name">VelVora Intimates</p>
          {catalog?.store.address && <p>{catalog.store.address}</p>}
        </div>
        <div className="foot-links">
          <button type="button" className="link-btn" onClick={() => setTrackOpen(true)}>
            Track your order
          </button>
          {wa && (
            <a href={whatsappLink(wa, 'Hi VelVora, I have a question.')} target="_blank" rel="noreferrer">
              WhatsApp {wa}
            </a>
          )}
        </div>
      </footer>

      <Sheet open={!!openProductData} onClose={() => openProduct(null)} label={openProductData?.name ?? 'Product'}>
        {openProductData && (
          <ProductDetail
            key={openProductData.key}
            product={openProductData}
            bagQtyOf={(id) => bag.find((l) => l.variantId === id)?.qty ?? 0}
            whatsapp={wa}
            fit={fit}
            onOpenFit={() => {
              openProduct(null);
              setFitOpen(true);
            }}
            onAdd={(v, q) => {
              addToBag(v, q);
              openProduct(null);
              setBagOpen(true);
            }}
          />
        )}
      </Sheet>

      <Sheet open={bagOpen} onClose={() => setBagOpen(false)} label="Your bag" side="right">
        <BagPanel
          lines={bagLines}
          subTotal={subTotal}
          deliveryFee={deliveryFee}
          freeOver={settings?.freeDeliveryOver ?? 0}
          onQty={setQty}
          onCheckout={() => {
            setBagOpen(false);
            setView('checkout');
            window.scrollTo({ top: 0 });
          }}
        />
      </Sheet>

      <Sheet open={fitOpen} onClose={() => setFitOpen(false)} label="Find my fit">
        <FitPanel
          fit={fit}
          onSave={(next) => {
            setFit(next);
            saveFit(next);
            setFitOpen(false);
            setToast('Your fit is saved');
          }}
        />
      </Sheet>

      <Sheet open={trackOpen} onClose={() => setTrackOpen(false)} label="Track your order">
        <TrackPanel />
      </Sheet>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function ProductCard({ product, onOpen, bodyType }: { product: ShopProduct; onOpen: () => void; bodyType?: BodyType }) {
  const cover =
    (bodyType ? product.variants.find((v) => hasShape(v, bodyType) && v.inStock) ?? product.variants.find((v) => hasShape(v, bodyType)) : undefined) ??
    product.variants.find((v) => v.imageVersion && v.inStock) ?? product.variants.find((v) => v.imageVersion) ?? product.variants.find((v) => v.inStock) ?? product.variants[0];
  const inStock = product.variants.some((v) => v.inStock);
  const colors = [...new Set(product.variants.map((v) => v.color))];
  const samePrice = product.variants.every((v) => v.price === product.price);
  return (
    <button type="button" className={`card ${inStock ? '' : 'sold'}`} onClick={onOpen}>
      <div className="card-img">
        <ProductImage variant={cover} name={product.name} bodyType={bodyType} />
        {!inStock && <span className="badge">Sold out</span>}
      </div>
      <div className="card-body">
        <h3>{product.name}</h3>
        <p className="price">
          {samePrice ? '' : 'From '}
          {formatRs(product.price)}
        </p>
        <div className="dots" aria-label={`Colours: ${colors.join(', ')}`}>
          {colors.slice(0, 5).map((c) => (
            <span key={c} className="dot" style={{ background: swatch(c) }} title={c} />
          ))}
        </div>
      </div>
    </button>
  );
}

function ProductDetail({ product, onAdd, bagQtyOf, whatsapp, fit, onOpenFit }: {
  product: ShopProduct;
  onAdd: (v: ShopVariant, qty: number) => void;
  bagQtyOf: (variantId: number) => number;
  whatsapp: string;
  fit: FitProfile;
  onOpenFit: () => void;
}) {
  const colors = [...new Set(product.variants.map((v) => v.color))];
  const mine = product.variants.find((v) => v.inStock && isMySize(v.size, fit));
  const firstAvailable = mine ?? product.variants.find((v) => v.inStock) ?? product.variants[0];
  const [color, setColor] = useState(firstAvailable.color);
  const sizes = product.variants.filter((v) => v.color === color);
  const [variantId, setVariantId] = useState<number | null>(
    (sizes.find((v) => v.inStock && isMySize(v.size, fit)) ?? sizes.find((v) => v.inStock))?.id ?? null
  );
  // Body shapes that have a model photo for this colour
  const shapes = BODY_TYPES.filter((b) => sizes.some((v) => hasShape(v, b)));
  const [angle, setAngle] = useState<Angle>('front');
  const [shape, setShape] = useState<BodyType | undefined>(
    fit.bodyType && shapes.includes(fit.bodyType) ? fit.bodyType : undefined
  );
  const activeShape = shape && shapes.includes(shape) ? shape : undefined;
  const hasMySizeHere = sizes.some((v) => isMySize(v.size, fit));
  const [qty, setQty] = useState(1);
  const selected = product.variants.find((v) => v.id === variantId) ?? null;
  const shownVariant =
    (activeShape ? (selected && hasShape(selected, activeShape) ? selected : sizes.find((v) => hasShape(v, activeShape))) : undefined) ??
    selected ??
    sizes.find((v) => v.imageVersion) ??
    sizes[0];
  const inBag = selected ? bagQtyOf(selected.id) : 0;
  const anglesHere = activeShape ? ANGLES.filter((a) => !!shownVariant.models?.[slotOf(activeShape, a)]) : [];
  const activeAngle: Angle = anglesHere.includes(angle) ? angle : anglesHere[0] ?? 'front';

  const pickColor = (c: string) => {
    setColor(c);
    const next = product.variants.filter((v) => v.color === c);
    setVariantId((next.find((v) => v.inStock && isMySize(v.size, fit)) ?? next.find((v) => v.inStock))?.id ?? null);
    setQty(1);
  };

  return (
    <div className="detail">
      <div className="detail-media">
        <div className="detail-img">
          <ProductImage variant={shownVariant} name={product.name} eager bodyType={activeShape} angle={activeAngle} />
          {anglesHere.length > 1 && (
            <div className="angle-tabs" role="group" aria-label="View angle">
              {anglesHere.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`angle ${activeAngle === a ? 'on' : ''}`}
                  aria-pressed={activeAngle === a}
                  onClick={() => setAngle(a)}
                >
                  {ANGLE_LABEL[a]}
                </button>
              ))}
            </div>
          )}
        </div>
        {fit.bodyType && !shapes.includes(fit.bodyType) && (
          <p className="shape-note">
            A {BODY_TYPE_INFO[fit.bodyType].label.toLowerCase()} model photo for this colour is not added yet, so you
            are seeing the product photo. Your size is still marked below.
          </p>
        )}
        {shapes.length > 0 && (
          <div className="shape-row" role="group" aria-label="See it on a model">
            <span className="shape-label">See it on</span>
            <button
              type="button"
              className={`shape ${!activeShape ? 'on' : ''}`}
              aria-pressed={!activeShape}
              onClick={() => setShape(undefined)}
            >
              Product
            </button>
            {shapes.map((b) => (
              <button
                key={b}
                type="button"
                className={`shape ${activeShape === b ? 'on' : ''}`}
                aria-pressed={activeShape === b}
                onClick={() => setShape(b)}
              >
                {BODY_TYPE_INFO[b].label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="detail-info">
        <p className="detail-cat">{product.category}</p>
        <h2>{product.name}</h2>
        <p className="detail-price">{formatRs(selected?.price ?? product.price)}</p>

        <fieldset className="opt">
          <legend>
            Colour <span>{color}</span>
          </legend>
          <div className="swatches">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch ${c === color ? 'on' : ''}`}
                style={{ background: swatch(c) }}
                onClick={() => pickColor(c)}
                aria-label={c}
                aria-pressed={c === color}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="opt">
          <legend>
            Size
            {fit.braSize || fit.briefSize ? (
              <span>{hasMySizeHere ? 'Your size is marked' : `Your size (${[fit.braSize, fit.briefSize].filter(Boolean).join(' / ')}) is not in this colour`}</span>
            ) : null}
          </legend>
          <div className="sizes">
            {sizes.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`size ${v.id === variantId ? 'on' : ''} ${isMySize(v.size, fit) ? 'mine' : ''}`}
                disabled={!v.inStock}
                aria-pressed={v.id === variantId}
                onClick={() => {
                  setVariantId(v.id);
                  setQty(1);
                }}
              >
                {v.size}
                {isMySize(v.size, fit) && <span className="sr"> (your size)</span>}
                {!v.inStock && <span className="sr"> (sold out)</span>}
              </button>
            ))}
          </div>
          {sizes.every((v) => !v.inStock) && <p className="hint">This colour is sold out.</p>}
        </fieldset>

        <div className="add-row">
          <div className="stepper" aria-label="Quantity">
            <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="One less" disabled={qty <= 1}>
              −
            </button>
            <output aria-live="polite">{qty}</output>
            <button type="button" onClick={() => setQty((q) => Math.min(10 - inBag, q + 1))} aria-label="One more" disabled={qty >= 10 - inBag}>
              +
            </button>
          </div>
          <button type="button" className="btn grow" disabled={!selected || !selected.inStock || inBag >= 10} onClick={() => selected && onAdd(selected, qty)}>
            {selected ? 'Add to bag' : 'Choose a size'}
          </button>
        </div>
        <div className="help-row">
          <button type="button" className="size-help" onClick={onOpenFit}>
            {fit.braSize || fit.briefSize ? 'Change my size' : 'Find my size'}
          </button>
          {whatsapp && (
            <a
              className="size-help"
              href={whatsappLink(whatsapp, `Hi VelVora, I need help choosing a size for ${product.name}.`)}
              target="_blank"
              rel="noreferrer"
            >
              Ask on WhatsApp
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

type Line = BagLine & { product: ShopProduct; variant: ShopVariant };

function BagPanel({ lines, subTotal, deliveryFee, freeOver, onQty, onCheckout }: {
  lines: Line[];
  subTotal: number;
  deliveryFee: number;
  freeOver: number;
  onQty: (variantId: number, qty: number) => void;
  onCheckout: () => void;
}) {
  if (lines.length === 0) {
    return (
      <div className="bag empty-bag">
        <h2>Your bag</h2>
        <p>Your bag is empty. Pick a piece from the collection to add it here.</p>
      </div>
    );
  }
  const toFree = freeOver > 0 ? freeOver - subTotal : 0;
  return (
    <div className="bag">
      <h2>Your bag</h2>
      <ul className="lines">
        {lines.map((l) => (
          <li key={l.variantId} className="line">
            <div className="line-img">
              <ProductImage variant={l.variant} name={l.product.name} />
            </div>
            <div className="line-info">
              <p className="line-name">{l.product.name}</p>
              <p className="line-meta">
                {l.variant.color}, size {l.variant.size}
              </p>
              {!l.variant.inStock && <p className="warn">Sold out. Please remove it.</p>}
              <div className="stepper small">
                <button type="button" onClick={() => onQty(l.variantId, l.qty - 1)} aria-label={l.qty === 1 ? 'Remove' : 'One less'}>
                  −
                </button>
                <output>{l.qty}</output>
                <button type="button" onClick={() => onQty(l.variantId, Math.min(10, l.qty + 1))} aria-label="One more" disabled={l.qty >= 10}>
                  +
                </button>
              </div>
            </div>
            <p className="line-total">{formatRs(l.qty * l.variant.price)}</p>
          </li>
        ))}
      </ul>
      <dl className="sums">
        <div>
          <dt>Subtotal</dt>
          <dd>{formatRs(subTotal)}</dd>
        </div>
        <div>
          <dt>Delivery</dt>
          <dd>{deliveryFee === 0 ? 'Free' : formatRs(deliveryFee)}</dd>
        </div>
        <div className="total">
          <dt>Total</dt>
          <dd>{formatRs(subTotal + deliveryFee)}</dd>
        </div>
      </dl>
      {toFree > 0 && <p className="hint">Add {formatRs(toFree)} more for free delivery.</p>}
      <button type="button" className="btn wide" onClick={onCheckout} disabled={lines.some((l) => !l.variant.inStock)}>
        Checkout
      </button>
    </div>
  );
}

function Checkout({ lines, subTotal, deliveryFee, open, onBack, onPlaced, onSoldOut }: {
  lines: Line[];
  subTotal: number;
  deliveryFee: number;
  open: boolean;
  onBack: () => void;
  onPlaced: (o: PlacedOrder) => void;
  onSoldOut: (variantId: number, available: number) => void;
}) {
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(CUSTOMER_KEY) || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  })();
  const [form, setForm] = useState({
    name: saved.name || '',
    phone: saved.phone || '',
    city: saved.city || '',
    address: saved.address || '',
    notes: '',
    website: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (lines.length === 0) {
    return (
      <main className="checkout">
        <p>Your bag is empty.</p>
        <button type="button" className="btn" onClick={onBack}>
          Back to the collection
        </button>
      </main>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { order } = await shopApi.placeOrder({
        ...form,
        items: lines.map((l) => ({ productId: l.variantId, qty: l.qty })),
      });
      localStorage.setItem(
        CUSTOMER_KEY,
        JSON.stringify({ name: form.name, phone: form.phone, city: form.city, address: form.address })
      );
      onPlaced(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not place the order.');
      if (err instanceof ShopApiError && err.productId) onSoldOut(err.productId, err.available ?? 0);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="checkout">
      <button type="button" className="link-btn back" onClick={onBack}>
        ← Keep shopping
      </button>
      <h1>Delivery details</h1>
      <div className="checkout-cols">
        <form onSubmit={submit} className="form" noValidate={false}>
          <label>
            Full name
            <input required minLength={2} maxLength={80} autoComplete="name" value={form.name} onChange={set('name')} />
          </label>
          <label>
            Mobile number
            <input
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="03001234567"
              value={form.phone}
              onChange={set('phone')}
            />
            <small>We will call this number to confirm your order.</small>
          </label>
          <label>
            City
            <input required minLength={2} maxLength={60} autoComplete="address-level2" value={form.city} onChange={set('city')} />
          </label>
          <label>
            Full address
            <textarea
              required
              minLength={8}
              maxLength={300}
              rows={3}
              autoComplete="street-address"
              placeholder="House, street, area, nearby landmark"
              value={form.address}
              onChange={set('address')}
            />
          </label>
          <label>
            <span>
              Note for us <span className="opt-tag">(optional)</span>
            </span>
            <textarea maxLength={300} rows={2} value={form.notes} onChange={set('notes')} />
          </label>
          <label className="hp" aria-hidden="true">
            Website
            <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
          </label>

          <div className="pay">
            <p className="pay-title">Payment</p>
            <p>Cash on delivery. Pay {formatRs(subTotal + deliveryFee)} when your parcel arrives.</p>
          </div>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn wide" disabled={busy || !open}>
            {busy ? 'Placing order…' : open ? `Place order (${formatRs(subTotal + deliveryFee)})` : 'Online orders are paused'}
          </button>
        </form>

        <aside className="summary" aria-label="Order summary">
          <h2>Your order</h2>
          <ul className="lines compact">
            {lines.map((l) => (
              <li key={l.variantId} className="line">
                <div className="line-img">
                  <ProductImage variant={l.variant} name={l.product.name} />
                </div>
                <div className="line-info">
                  <p className="line-name">{l.product.name}</p>
                  <p className="line-meta">
                    {l.variant.color}, size {l.variant.size}, qty {l.qty}
                  </p>
                </div>
                <p className="line-total">{formatRs(l.qty * l.variant.price)}</p>
              </li>
            ))}
          </ul>
          <dl className="sums">
            <div>
              <dt>Subtotal</dt>
              <dd>{formatRs(subTotal)}</dd>
            </div>
            <div>
              <dt>Delivery</dt>
              <dd>{deliveryFee === 0 ? 'Free' : formatRs(deliveryFee)}</dd>
            </div>
            <div className="total">
              <dt>Total</dt>
              <dd>{formatRs(subTotal + deliveryFee)}</dd>
            </div>
          </dl>
        </aside>
      </div>
    </main>
  );
}

function Confirmation({ order, whatsapp, onContinue }: { order: PlacedOrder; whatsapp: string; onContinue: () => void }) {
  const msg = [
    `Hi VelVora, I just placed order ${order.orderNumber}.`,
    ...order.items.map((i) => `${i.qty} x ${i.name} (${i.color}, ${i.size})`),
    `Total: ${formatRs(order.grandTotal)} (cash on delivery)`,
  ].join('\n');
  return (
    <main className="done">
      <PetalMark className="done-mark" />
      <h1>Thank you. Your order is placed.</h1>
      <p className="order-no">
        Order number <strong>{order.orderNumber}</strong>
      </p>
      <p>
        We will call you to confirm, then send your parcel. Pay {formatRs(order.grandTotal)} in cash when it
        arrives. Keep your order number to track it.
      </p>
      <div className="done-actions">
        {whatsapp && (
          <a className="btn" href={whatsappLink(whatsapp, msg)} target="_blank" rel="noreferrer">
            Send order on WhatsApp
          </a>
        )}
        <button type="button" className="btn btn-ghost" onClick={onContinue}>
          Keep shopping
        </button>
      </div>
    </main>
  );
}

function FitPanel({ fit, onSave }: { fit: FitProfile; onSave: (f: FitProfile) => void }) {
  const [bodyType, setBodyType] = useState<BodyType | undefined>(fit.bodyType);
  const [underbust, setUnderbust] = useState('');
  const [bust, setBust] = useState('');
  const [hip, setHip] = useState('');
  const [braSize, setBraSize] = useState(fit.braSize ?? '');
  const [briefSize, setBriefSize] = useState(fit.briefSize ?? '');

  const calcBra = underbust && bust ? braSizeFrom(Number(underbust), Number(bust)) : null;
  const calcBrief = hip ? briefSizeFrom(Number(hip)) : null;
  const braInvalid = !!underbust && !!bust && !calcBra;
  const briefInvalid = !!hip && !calcBrief;

  useEffect(() => {
    if (calcBra) setBraSize(calcBra);
  }, [calcBra]);
  useEffect(() => {
    if (calcBrief) setBriefSize(calcBrief);
  }, [calcBrief]);

  return (
    <div className="fit">
      <h2>Find my fit</h2>
      <p className="fit-lead">Saved only on this phone. We never ask for photos of you.</p>

      <fieldset className="opt">
        <legend>Your body shape</legend>
        <div className="shape-grid">
          {BODY_TYPES.map((b) => (
            <button
              key={b}
              type="button"
              className={`shape-card ${bodyType === b ? 'on' : ''}`}
              aria-pressed={bodyType === b}
              onClick={() => setBodyType(bodyType === b ? undefined : b)}
            >
              <strong>{BODY_TYPE_INFO[b].label}</strong>
              <span>{BODY_TYPE_INFO[b].hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="opt">
        <legend>Size finder</legend>
        <p className="hint first">
          Use a soft measuring tape, in inches, over a light top or no bra. Keep the tape level and snug, not tight.
        </p>
        <div className="measure-grid">
          <label>
            Under your bust
            <input inputMode="decimal" value={underbust} onChange={(e) => setUnderbust(e.target.value)} placeholder="e.g. 31" />
            <small>Around your ribcage, just below the bust</small>
          </label>
          <label>
            Around your bust
            <input inputMode="decimal" value={bust} onChange={(e) => setBust(e.target.value)} placeholder="e.g. 35" />
            <small>Around the fullest part</small>
          </label>
          <label>
            Around your hips
            <input inputMode="decimal" value={hip} onChange={(e) => setHip(e.target.value)} placeholder="e.g. 38" />
            <small>Around the widest part, for briefs</small>
          </label>
        </div>
        {braInvalid && <p className="error">Check the bust numbers. Around your bust should be bigger than under your bust.</p>}
        {briefInvalid && <p className="error">Check the hip number. It should be between 28 and 60 inches.</p>}
      </fieldset>

      <div className="fit-result">
        <label>
          Bra size
          <input value={braSize} onChange={(e) => setBraSize(e.target.value.toUpperCase())} placeholder="e.g. 34C" maxLength={6} />
        </label>
        <label>
          Brief size
          <select value={briefSize} onChange={(e) => setBriefSize(e.target.value)}>
            <option value="">Not set</option>
            {['S', 'M', 'L', 'XL', 'XXL'].map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint">Sizes differ between brands. If a size feels unsure, ask us on WhatsApp before ordering.</p>

      <div className="fit-actions">
        <button
          type="button"
          className="btn wide"
          onClick={() =>
            onSave({
              bodyType,
              braSize: braSize.replace(/\s+/g, '') || undefined,
              briefSize: briefSize || undefined,
            })
          }
        >
          Save my fit
        </button>
        {(fit.bodyType || fit.braSize || fit.briefSize) && (
          <button type="button" className="btn btn-ghost wide" onClick={() => onSave({})}>
            Clear my fit
          </button>
        )}
      </div>
    </div>
  );
}

const STATUS_TEXT: Record<TrackedOrder['status'], string> = {
  new: 'Received. We will call you to confirm.',
  confirmed: 'Confirmed. We are packing your parcel.',
  shipped: 'On its way to you.',
  delivered: 'Delivered. Thank you for shopping with us.',
  cancelled: 'Cancelled.',
};

function TrackPanel() {
  const [no, setNo] = useState('');
  const [phone, setPhone] = useState(() => {
    try {
      return (JSON.parse(localStorage.getItem(CUSTOMER_KEY) || '{}') as Record<string, string>).phone || '';
    } catch {
      return '';
    }
  });
  const [result, setResult] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult((await shopApi.track(no, phone)).order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not find the order.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="track">
      <h2>Track your order</h2>
      <form onSubmit={submit} className="form">
        <label>
          Order number
          <input required value={no} onChange={(e) => setNo(e.target.value)} placeholder="VW-261130-001ABC" />
        </label>
        <label>
          Mobile number used for the order
          <input required type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn wide" disabled={busy}>
          {busy ? 'Checking…' : 'Check status'}
        </button>
      </form>
      {result && (
        <div className="track-result" role="status">
          <p className="order-no">
            <strong>{result.orderNumber}</strong>
          </p>
          <p className={`status s-${result.status}`}>{STATUS_TEXT[result.status]}</p>
          <ul>
            {result.items.map((i, idx) => (
              <li key={idx}>
                {i.qty} × {i.name} ({i.color}, {i.size})
              </li>
            ))}
          </ul>
          <p>Total {formatRs(result.grandTotal)}</p>
        </div>
      )}
    </div>
  );
}
