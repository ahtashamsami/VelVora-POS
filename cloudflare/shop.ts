// VelVora online shop: public catalog + order API, and the POS-side admin routes
// for online orders, product photos and shop settings. Shares the POS D1 database,
// so the shop sells from the same stock as the counter.

/* eslint-disable @typescript-eslint/no-explicit-any */
type DB = {
  prepare(query: string): any;
  batch(statements: any[]): Promise<any[]>;
};

export type ShopOrderStatus = 'new' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
const ORDER_STATUSES: ShopOrderStatus[] = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'];

export const BODY_TYPES = ['slim', 'medium', 'curvy', 'plus'] as const;
export type BodyType = (typeof BODY_TYPES)[number];
/** Model photo slot: "<body type>" is the front view, "<body type>-back" / "<body type>-side" the other angles. */
export const MODEL_ANGLES = ['front', 'back', 'side'] as const;
export function isModelSlot(slot: string): boolean {
  const [type, angle, extra] = slot.split('-');
  return !extra && BODY_TYPES.includes(type as BodyType) && (angle === undefined || angle === 'back' || angle === 'side');
}
const MAX_IMAGE_CHARS = 900_000; // ~650 KB of JPEG after base64
const MAX_ITEMS_PER_ORDER = 20;
const MAX_QTY_PER_ITEM = 10;
const MAX_ORDERS_PER_PHONE_PER_HOUR = 4;

export interface ShopSettings {
  open: boolean;
  whatsapp: string;
  deliveryFee: number;
  freeDeliveryOver: number;
  announcement: string;
}

const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  open: true,
  whatsapp: '03269669432',
  deliveryFee: 250,
  freeDeliveryOver: 5000,
  announcement: '',
};

function cleanStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function money(n: number): number {
  return Math.round(n * 100) / 100;
}

const AI_MODEL = '@cf/black-forest-labs/flux-2-klein-9b';
const AI_DAILY_CAP = 30;

const BODY_PROMPT: Record<BodyType, string> = {
  slim: 'a slim, petite build with a narrow frame',
  medium: 'an average, medium build',
  curvy: 'a curvy hourglass figure with a fuller bust and hips',
  plus: 'a plus-size, full figure',
};
const ANGLE_PROMPT: Record<'front' | 'back' | 'side', string> = {
  front: 'Front view, facing the camera.',
  back: 'Back view, photographed from behind, showing the back band, straps and hooks.',
  side: 'Side profile view, turned 90 degrees.',
};

/** Prompt for an AI-generated (fictional) adult model wearing the reference product. */
export function buildModelPrompt(p: {
  bodyType: BodyType;
  angle: 'front' | 'back' | 'side';
  productName: string;
  category: string;
  color: string;
}): string {
  return [
    'Professional e-commerce catalog photo for an intimate apparel shop.',
    `A fictional adult woman with ${BODY_PROMPT[p.bodyType]} wears exactly the ${p.color} ${p.productName} (${p.category}) shown in the reference image, keeping its colour, fabric, straps and design unchanged.`,
    ANGLE_PROMPT[p.angle],
    'Standing upright in a natural, modest pose. Framed from the shoulders to mid-thigh, head out of frame.',
    'Plain light warm-grey studio background, soft even lighting, sharp product detail, tasteful and non-explicit.',
  ].join(' ');
}

let shopSchemaReady = false;

export async function ensureShopSchema(db: DB): Promise<void> {
  if (shopSchemaReady) return;
  try {
    const info = await db.prepare('PRAGMA table_info(products)').all();
    const cols = new Set((info.results as Array<{ name: string }>).map((c) => c.name));
    const stmts: any[] = [];
    if (!cols.has('online_visible')) {
      stmts.push(db.prepare('ALTER TABLE products ADD COLUMN online_visible INTEGER NOT NULL DEFAULT 1'));
    }
    stmts.push(
      db.prepare(
        `CREATE TABLE IF NOT EXISTS product_images (
          product_id INTEGER PRIMARY KEY,
          mime TEXT NOT NULL,
          data TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS product_model_images (
          product_id INTEGER NOT NULL,
          body_type TEXT NOT NULL,
          mime TEXT NOT NULL,
          data TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (product_id, body_type)
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS shop_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS online_orders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_number TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'new',
          customer_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          city TEXT NOT NULL,
          address TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          sub_total REAL NOT NULL DEFAULT 0,
          delivery_fee REAL NOT NULL DEFAULT 0,
          grand_total REAL NOT NULL DEFAULT 0,
          payment_method TEXT NOT NULL DEFAULT 'cod',
          bill_id INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS online_order_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id INTEGER NOT NULL,
          product_id INTEGER,
          product_name TEXT NOT NULL,
          sku TEXT NOT NULL,
          size TEXT NOT NULL,
          color TEXT NOT NULL,
          unit_price REAL NOT NULL,
          cost_price REAL NOT NULL DEFAULT 0,
          qty INTEGER NOT NULL,
          line_total REAL NOT NULL
        )`
      ),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_online_orders_status ON online_orders(status, created_at)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_online_orders_phone ON online_orders(phone, created_at)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_online_order_items_order ON online_order_items(order_id)')
    );
    await db.batch(stmts);
    shopSchemaReady = true;
  } catch (err) {
    console.error('Shop schema setup failed:', err);
  }
}

export async function getShopSettings(db: DB): Promise<ShopSettings> {
  const rows = await db.prepare('SELECT key, value FROM shop_settings').all();
  const map = new Map<string, string>(
    (rows.results as Array<{ key: string; value: string }>).map((r) => [r.key, r.value])
  );
  const num = (k: string, d: number) => {
    const v = Number(map.get(k));
    return Number.isFinite(v) && map.has(k) ? v : d;
  };
  return {
    open: map.has('open') ? map.get('open') === '1' : DEFAULT_SHOP_SETTINGS.open,
    whatsapp: map.get('whatsapp') ?? DEFAULT_SHOP_SETTINGS.whatsapp,
    deliveryFee: num('deliveryFee', DEFAULT_SHOP_SETTINGS.deliveryFee),
    freeDeliveryOver: num('freeDeliveryOver', DEFAULT_SHOP_SETTINGS.freeDeliveryOver),
    announcement: map.get('announcement') ?? DEFAULT_SHOP_SETTINGS.announcement,
  };
}

function deliveryFeeFor(subTotal: number, s: ShopSettings): number {
  if (s.freeDeliveryOver > 0 && subTotal >= s.freeDeliveryOver) return 0;
  return s.deliveryFee;
}

/** Pakistani mobile numbers: 03XXXXXXXXX or +923XXXXXXXXX → 03XXXXXXXXX. */
export function normalizePkPhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, '');
  let d = digits.replace(/^\+/, '');
  if (d.startsWith('0092')) d = d.slice(2);
  if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2);
  if (/^3\d{9}$/.test(d)) d = '0' + d;
  return /^03\d{9}$/.test(d) ? d : null;
}

async function generateOrderNumber(db: DB): Promise<string> {
  const now = new Date();
  const ymd = `${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
    now.getUTCDate()
  ).padStart(2, '0')}`;
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(3)))
    .map((b) => (b % 36).toString(36))
    .join('')
    .toUpperCase();
  const row = await db.prepare('SELECT COUNT(*) AS c FROM online_orders WHERE order_number LIKE ?').bind(`VW-${ymd}-%`).first();
  const seq = String(Number(row?.c || 0) + 1).padStart(3, '0');
  return `VW-${ymd}-${seq}${rand}`;
}

interface CatalogVariant {
  id: number;
  size: string;
  color: string;
  price: number;
  inStock: boolean;
  imageVersion: string | null;
  /** Model photo versions by body type, e.g. { curvy: '2026-11-30 22:00:00' } */
  models: Record<string, string>;
}

interface CatalogProduct {
  key: string;
  name: string;
  category: string;
  price: number;
  variants: CatalogVariant[];
}

function slugKey(name: string, category: string): string {
  return `${category}-${name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function loadCatalog(db: DB): Promise<CatalogProduct[]> {
  const rows = await db
    .prepare(
      `SELECT p.id, p.name, p.category, p.size, p.color, p.retail_price, p.stock,
              i.updated_at AS image_updated_at
         FROM products p
         LEFT JOIN product_images i ON i.product_id = p.id
        WHERE p.online_visible = 1 AND p.retail_price > 0
        ORDER BY p.category ASC, p.name ASC, p.id ASC`
    )
    .all();
  const modelRows = await db.prepare('SELECT product_id, body_type, updated_at FROM product_model_images').all();
  const modelsById = new Map<number, Record<string, string>>();
  for (const m of modelRows.results as Array<Record<string, unknown>>) {
    const id = Number(m.product_id);
    const map = modelsById.get(id) ?? {};
    map[String(m.body_type)] = String(m.updated_at);
    modelsById.set(id, map);
  }
  const groups = new Map<string, CatalogProduct>();
  for (const r of rows.results as Array<Record<string, unknown>>) {
    const name = String(r.name);
    const category = String(r.category);
    const key = slugKey(name, category);
    let g = groups.get(key);
    if (!g) {
      g = { key, name, category, price: Number(r.retail_price), variants: [] };
      groups.set(key, g);
    }
    g.price = Math.min(g.price, Number(r.retail_price));
    g.variants.push({
      id: Number(r.id),
      size: String(r.size),
      color: String(r.color),
      price: Number(r.retail_price),
      inStock: Number(r.stock) > 0,
      imageVersion: r.image_updated_at ? String(r.image_updated_at) : null,
      models: modelsById.get(Number(r.id)) ?? {},
    });
  }
  return [...groups.values()];
}

function mapOrder(row: Record<string, unknown>, items: Array<Record<string, unknown>>) {
  return {
    id: Number(row.id),
    orderNumber: String(row.order_number),
    status: String(row.status) as ShopOrderStatus,
    customerName: String(row.customer_name),
    phone: String(row.phone),
    city: String(row.city),
    address: String(row.address),
    notes: String(row.notes ?? ''),
    subTotal: Number(row.sub_total),
    deliveryFee: Number(row.delivery_fee),
    grandTotal: Number(row.grand_total),
    paymentMethod: String(row.payment_method),
    billId: row.bill_id != null ? Number(row.bill_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    items: items.map((it) => ({
      productId: it.product_id != null ? Number(it.product_id) : null,
      productName: String(it.product_name),
      sku: String(it.sku),
      size: String(it.size),
      color: String(it.color),
      unitPrice: Number(it.unit_price),
      qty: Number(it.qty),
      lineTotal: Number(it.line_total),
    })),
  };
}

type Respond = (data: unknown, status?: number) => Response;

/** Public routes: no login. Returns null when the path is not a shop route. */
export async function handleShopPublic(
  request: Request,
  db: DB,
  respond: Respond
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  if (!path.startsWith('/api/shop/')) return null;
  await ensureShopSchema(db);

  if (method === 'GET' && path === '/api/shop/catalog') {
    const [settings, products, storeRow] = await Promise.all([
      getShopSettings(db),
      loadCatalog(db),
      db.prepare('SELECT * FROM settings LIMIT 1').first().catch(() => null),
    ]);
    const res = respond({
      store: {
        name: storeRow?.store_name ? String(storeRow.store_name) : 'VelVora',
        phone: storeRow?.phone ? String(storeRow.phone) : '',
        address: storeRow?.address ? String(storeRow.address) : '',
      },
      settings,
      products,
    });
    res.headers.set('Cache-Control', 'public, max-age=30');
    return res;
  }

  const imgMatch = path.match(/^\/api\/shop\/image\/(\d+)$/);
  if (method === 'GET' && imgMatch) {
    const row = await db
      .prepare('SELECT mime, data FROM product_images WHERE product_id = ?')
      .bind(Number(imgMatch[1]))
      .first();
    if (!row) return new Response('Not found', { status: 404 });
    const bin = Uint8Array.from(atob(String(row.data)), (c) => c.charCodeAt(0));
    return new Response(bin, {
      headers: {
        'Content-Type': String(row.mime),
        // URLs carry ?v=<updated_at>, so a new photo gets a new URL.
        'Cache-Control': 'public, max-age=604800, immutable',
      },
    });
  }

  const modelImgMatch = path.match(/^\/api\/shop\/model-image\/(\d+)\/([a-z]+(?:-back|-side)?)$/);
  if (method === 'GET' && modelImgMatch) {
    const row = await db
      .prepare('SELECT mime, data FROM product_model_images WHERE product_id = ? AND body_type = ?')
      .bind(Number(modelImgMatch[1]), modelImgMatch[2])
      .first();
    if (!row) return new Response('Not found', { status: 404 });
    const bin = Uint8Array.from(atob(String(row.data)), (c) => c.charCodeAt(0));
    return new Response(bin, {
      headers: { 'Content-Type': String(row.mime), 'Cache-Control': 'public, max-age=604800, immutable' },
    });
  }

  if (method === 'POST' && path === '/api/shop/orders') {
    const settings = await getShopSettings(db);
    if (!settings.open) {
      return respond({ error: 'The shop is not taking orders right now. Please message us on WhatsApp.' }, 403);
    }
    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return respond({ error: 'Invalid order.' }, 400);
    }
    // Honeypot field: real customers never fill it.
    if (cleanStr(body.website, 100)) return respond({ error: 'Invalid order.' }, 400);

    const customerName = cleanStr(body.name, 80);
    const phone = normalizePkPhone(cleanStr(body.phone, 20));
    const city = cleanStr(body.city, 60);
    const address = cleanStr(body.address, 300);
    const notes = cleanStr(body.notes, 300);
    if (customerName.length < 2) return respond({ error: 'Please enter your name.' }, 400);
    if (!phone) return respond({ error: 'Please enter a valid mobile number, like 03001234567.' }, 400);
    if (city.length < 2) return respond({ error: 'Please enter your city.' }, 400);
    if (address.length < 8) return respond({ error: 'Please enter your full delivery address.' }, 400);

    const recent = await db
      .prepare("SELECT COUNT(*) AS c FROM online_orders WHERE phone = ? AND created_at >= datetime('now', '-1 hour')")
      .bind(phone)
      .first();
    if (Number(recent?.c || 0) >= MAX_ORDERS_PER_PHONE_PER_HOUR) {
      return respond({ error: 'Too many orders from this number. Please message us on WhatsApp.' }, 429);
    }

    const rawItems = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS_PER_ORDER + 1) : [];
    if (rawItems.length === 0) return respond({ error: 'Your bag is empty.' }, 400);
    if (rawItems.length > MAX_ITEMS_PER_ORDER) return respond({ error: 'Too many items in one order.' }, 400);

    // Merge duplicate lines
    const wanted = new Map<number, number>();
    for (const raw of rawItems as Array<Record<string, unknown>>) {
      const id = Number(raw?.productId);
      const qty = Math.floor(Number(raw?.qty));
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(qty) || qty <= 0) {
        return respond({ error: 'Invalid item in bag.' }, 400);
      }
      wanted.set(id, Math.min(MAX_QTY_PER_ITEM, (wanted.get(id) || 0) + qty));
    }

    const lines: Array<{
      productId: number;
      name: string;
      sku: string;
      size: string;
      color: string;
      unitPrice: number;
      costPrice: number;
      qty: number;
      lineTotal: number;
    }> = [];
    let subTotal = 0;
    for (const [productId, qty] of wanted) {
      const p = await db
        .prepare('SELECT * FROM products WHERE id = ? AND online_visible = 1')
        .bind(productId)
        .first();
      if (!p) return respond({ error: 'An item in your bag is no longer available.' }, 409);
      if (Number(p.stock) < qty) {
        const left = Math.max(0, Number(p.stock));
        return respond(
          {
            error:
              left === 0
                ? `${p.name} (${p.size}, ${p.color}) just sold out.`
                : `Only ${left} left of ${p.name} (${p.size}, ${p.color}).`,
            productId,
            available: left,
          },
          409
        );
      }
      const unitPrice = Number(p.retail_price);
      const lineTotal = money(unitPrice * qty);
      subTotal += lineTotal;
      lines.push({
        productId,
        name: String(p.name),
        sku: String(p.sku),
        size: String(p.size),
        color: String(p.color),
        unitPrice,
        costPrice: Number(p.cost_price || 0),
        qty,
        lineTotal,
      });
    }
    subTotal = money(subTotal);
    const deliveryFee = deliveryFeeFor(subTotal, settings);
    const grandTotal = money(subTotal + deliveryFee);

    // Reserve stock. Each UPDATE only applies when enough stock is left, so two
    // shoppers (or the counter) can't both take the last piece.
    const reserveResults = await db.batch(
      lines.map((l) =>
        db
          .prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?")
          .bind(l.qty, l.productId, l.qty)
      )
    );
    const failed = reserveResults.findIndex((r) => Number(r?.meta?.changes || 0) === 0);
    if (failed !== -1) {
      const undo = lines
        .filter((_, i) => Number(reserveResults[i]?.meta?.changes || 0) > 0)
        .map((l) => db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').bind(l.qty, l.productId));
      if (undo.length) await db.batch(undo);
      const l = lines[failed];
      return respond({ error: `${l.name} (${l.size}, ${l.color}) just sold out.`, productId: l.productId }, 409);
    }

    const orderNumber = await generateOrderNumber(db);
    const ins = await db
      .prepare(
        `INSERT INTO online_orders (order_number, customer_name, phone, city, address, notes,
           sub_total, delivery_fee, grand_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(orderNumber, customerName, phone, city, address, notes, subTotal, deliveryFee, grandTotal)
      .run();
    const orderId = Number(ins.meta.last_row_id);
    await db.batch(
      lines.map((l) =>
        db
          .prepare(
            `INSERT INTO online_order_items (order_id, product_id, product_name, sku, size, color,
               unit_price, cost_price, qty, line_total)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(orderId, l.productId, l.name, l.sku, l.size, l.color, l.unitPrice, l.costPrice, l.qty, l.lineTotal)
      )
    );

    return respond(
      {
        order: {
          orderNumber,
          subTotal,
          deliveryFee,
          grandTotal,
          items: lines.map((l) => ({ name: l.name, size: l.size, color: l.color, qty: l.qty, lineTotal: l.lineTotal })),
        },
        whatsapp: settings.whatsapp,
      },
      201
    );
  }

  const trackMatch = path.match(/^\/api\/shop\/orders\/([A-Z0-9-]{6,40})$/i);
  if (method === 'GET' && trackMatch) {
    const phone = normalizePkPhone(cleanStr(url.searchParams.get('phone'), 20));
    const row = phone
      ? await db
          .prepare('SELECT * FROM online_orders WHERE order_number = ? AND phone = ?')
          .bind(trackMatch[1].toUpperCase(), phone)
          .first()
      : null;
    if (!row) return respond({ error: 'No order found with that number and phone.' }, 404);
    const items = await db.prepare('SELECT * FROM online_order_items WHERE order_id = ?').bind(row.id).all();
    const o = mapOrder(row, items.results);
    return respond({
      order: {
        orderNumber: o.orderNumber,
        status: o.status,
        createdAt: o.createdAt,
        grandTotal: o.grandTotal,
        items: o.items.map((i) => ({ name: i.productName, size: i.size, color: i.color, qty: i.qty })),
      },
    });
  }

  return respond({ error: 'Not found' }, 404);
}

export interface ShopAdminDeps {
  user: { id: number; displayName: string; role: string; permissions?: string[] };
  can: (perm: string) => boolean;
  generateBillNumber: (db: any) => Promise<string>;
  ai?: { run(model: string, input: unknown): Promise<unknown> };
  audit: (p: { action: string; entityType: string; entityId?: number; entityLabel: string; details: string }) => Promise<void>;
}

/** Logged-in POS routes for the shop. Returns null when not a shop admin route. */
export async function handleShopAdmin(
  request: Request,
  db: DB,
  respond: Respond,
  deps: ShopAdminDeps
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const isOrders = path === '/api/online-orders' || path.startsWith('/api/online-orders/');
  const isSettings = path === '/api/shop-admin/settings';
  const imageMatch = path.match(/^\/api\/products\/(\d+)\/image$/);
  const modelMatch = path.match(/^\/api\/products\/(\d+)\/model-image\/([a-z]+(?:-back|-side)?)$/);
  const mediaMatch = path.match(/^\/api\/products\/(\d+)\/shop-media$/);
  const generateMatch = path.match(/^\/api\/products\/(\d+)\/model-image\/([a-z]+(?:-back|-side)?)\/generate$/);
  const onlineMatch = path.match(/^\/api\/products\/(\d+)\/online$/);
  if (!isOrders && !isSettings && !imageMatch && !onlineMatch && !modelMatch && !mediaMatch && !generateMatch) return null;
  await ensureShopSchema(db);

  const canOrders = deps.can('manage-bills') || deps.can('new-sale');
  const deny = () => respond({ error: 'You do not have permission for this action.' }, 403);

  if (path === '/api/online-orders' && method === 'GET') {
    if (!canOrders) return deny();
    const status = cleanStr(url.searchParams.get('status'), 20);
    const where = ORDER_STATUSES.includes(status as ShopOrderStatus) ? 'WHERE status = ?' : '';
    const stmt = db.prepare(`SELECT * FROM online_orders ${where} ORDER BY id DESC LIMIT 200`);
    const rows = where ? await stmt.bind(status).all() : await stmt.all();
    const orders = rows.results as Array<Record<string, unknown>>;
    let items: Array<Record<string, unknown>> = [];
    if (orders.length) {
      const ids = orders.map((o) => Number(o.id));
      const res = await db
        .prepare(`SELECT * FROM online_order_items WHERE order_id IN (${ids.map(() => '?').join(',')})`)
        .bind(...ids)
        .all();
      items = res.results;
    }
    const counts = await db.prepare('SELECT status, COUNT(*) AS c FROM online_orders GROUP BY status').all();
    return respond({
      orders: orders.map((o) => mapOrder(o, items.filter((i) => Number(i.order_id) === Number(o.id)))),
      counts: Object.fromEntries(
        (counts.results as Array<{ status: string; c: number }>).map((r) => [r.status, Number(r.c)])
      ),
    });
  }

  const statusMatch = path.match(/^\/api\/online-orders\/(\d+)\/status$/);
  if (statusMatch && method === 'PATCH') {
    if (!canOrders) return deny();
    const id = Number(statusMatch[1]);
    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      /* empty */
    }
    const next = cleanStr(body.status, 20) as ShopOrderStatus;
    if (!ORDER_STATUSES.includes(next)) return respond({ error: 'Invalid status.' }, 400);
    const row = await db.prepare('SELECT * FROM online_orders WHERE id = ?').bind(id).first();
    if (!row) return respond({ error: 'Order not found.' }, 404);
    const current = String(row.status) as ShopOrderStatus;
    if (current === next) return respond({ ok: true });
    if (current === 'cancelled' || current === 'delivered') {
      return respond({ error: `This order is already ${current}.` }, 409);
    }
    const items = (await db.prepare('SELECT * FROM online_order_items WHERE order_id = ?').bind(id).all()).results as Array<
      Record<string, unknown>
    >;

    if (next === 'cancelled') {
      // Put the reserved pieces back on the shelf.
      const stmts = items
        .filter((it) => it.product_id != null)
        .map((it) =>
          db
            .prepare("UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?")
            .bind(Number(it.qty), Number(it.product_id))
        );
      stmts.push(
        db.prepare("UPDATE online_orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").bind(id)
      );
      await db.batch(stmts);
      await deps.audit({
        action: 'online_order_cancelled',
        entityType: 'online_order',
        entityId: id,
        entityLabel: String(row.order_number),
        details: `Online order cancelled; ${items.reduce((s, i) => s + Number(i.qty), 0)} piece(s) returned to stock.`,
      });
    } else if (next === 'delivered') {
      // Record the sale as a completed POS bill so it shows in sales reports.
      // Stock was already taken when the order was placed, so no stock change here.
      const billNumber = await deps.generateBillNumber(db);
      const billRes = await db
        .prepare(
          `INSERT INTO bills (
            bill_number, status, customer_id, customer_name,
            sub_total, discount, labour, tax, grand_total,
            payment_method, paid_amount, credit_amount, notes,
            created_by_id, created_by_name
          ) VALUES (?, 'completed', NULL, ?, ?, 0, ?, 0, ?, 'cash', ?, 0, ?, ?, ?)`
        )
        .bind(
          billNumber,
          String(row.customer_name),
          Number(row.sub_total),
          Number(row.delivery_fee),
          Number(row.grand_total),
          Number(row.grand_total),
          `Online order ${row.order_number} (COD${Number(row.delivery_fee) > 0 ? `, delivery Rs ${row.delivery_fee}` : ''})`,
          deps.user.id,
          deps.user.displayName
        )
        .run();
      const billId = Number(billRes.meta.last_row_id);
      const stmts = items.map((it) =>
        db
          .prepare(
            `INSERT INTO bill_items (
              bill_id, product_id, product_name, sku, size, color, rack,
              price_tier, unit_price, cost_price, qty, packed, line_total
            ) VALUES (?, ?, ?, ?, ?, ?, '', 'retail', ?, ?, ?, 1, ?)`
          )
          .bind(
            billId,
            it.product_id,
            it.product_name,
            it.sku,
            it.size,
            it.color,
            it.unit_price,
            it.cost_price,
            it.qty,
            it.line_total
          )
      );
      stmts.push(
        db
          .prepare("UPDATE online_orders SET status = 'delivered', bill_id = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(billId, id)
      );
      await db.batch(stmts);
    } else {
      await db
        .prepare("UPDATE online_orders SET status = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(next, id)
        .run();
    }
    return respond({ ok: true });
  }

  if (isSettings) {
    if (method === 'GET') {
      if (!canOrders) return deny();
      return respond({ settings: await getShopSettings(db) });
    }
    if (method === 'PUT') {
      if (deps.user.role !== 'admin' && !deps.can('manage-bills')) return deny();
      let body: Record<string, unknown> = {};
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        /* empty */
      }
      const whatsappRaw = cleanStr(body.whatsapp, 20);
      const whatsapp = whatsappRaw ? normalizePkPhone(whatsappRaw) : '';
      if (whatsapp === null) return respond({ error: 'WhatsApp number should look like 03001234567.' }, 400);
      const fee = Math.max(0, Math.round(Number(body.deliveryFee) || 0));
      const freeOver = Math.max(0, Math.round(Number(body.freeDeliveryOver) || 0));
      const entries: Array<[string, string]> = [
        ['open', body.open === false ? '0' : '1'],
        ['whatsapp', whatsapp],
        ['deliveryFee', String(fee)],
        ['freeDeliveryOver', String(freeOver)],
        ['announcement', cleanStr(body.announcement, 140)],
      ];
      await db.batch(
        entries.map(([k, v]) =>
          db
            .prepare('INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
            .bind(k, v)
        )
      );
      return respond({ settings: await getShopSettings(db) });
    }
  }

  if (generateMatch && method === 'POST') {
    if (!deps.can('manage-products')) return deny();
    const productId = Number(generateMatch[1]);
    const slot = generateMatch[2];
    if (!isModelSlot(slot)) return respond({ error: 'Unknown body type.' }, 400);
    if (!deps.ai) return respond({ error: 'AI is not set up on this server.' }, 503);
    const product = await db.prepare('SELECT name, category, color FROM products WHERE id = ?').bind(productId).first();
    if (!product) return respond({ error: 'Product not found.' }, 404);
    const photo = await db.prepare('SELECT mime, data FROM product_images WHERE product_id = ?').bind(productId).first();
    if (!photo) return respond({ error: 'Add the main product photo first. The AI uses it to dress the model.' }, 400);

    // Daily safety cap so the free AI allowance (and any overage) stays small.
    const dayKey = `ai_count_${new Date().toISOString().slice(0, 10)}`;
    const usedRow = await db.prepare('SELECT value FROM shop_settings WHERE key = ?').bind(dayKey).first();
    if (Number(usedRow?.value || 0) >= AI_DAILY_CAP) {
      return respond({ error: `Today's AI limit (${AI_DAILY_CAP} photos) is used up. Please try again tomorrow.` }, 429);
    }
    await db
      .prepare(
        "INSERT INTO shop_settings (key, value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1"
      )
      .bind(dayKey)
      .run();

    const [bodyType, angle = 'front'] = slot.split('-') as [BodyType, string?];
    const prompt = buildModelPrompt({
      bodyType,
      angle: angle as 'front' | 'back' | 'side',
      productName: String(product.name),
      category: String(product.category),
      color: String(product.color),
    });
    try {
      const form = new FormData();
      form.append('prompt', prompt);
      form.append('width', '768');
      form.append('height', '960');
      const bin = Uint8Array.from(atob(String(photo.data)), (c) => c.charCodeAt(0));
      form.append('input_image_0', new Blob([bin], { type: String(photo.mime) }), 'product');
      const formResponse = new Response(form);
      const out = (await deps.ai.run(AI_MODEL, {
        multipart: { body: formResponse.body, contentType: formResponse.headers.get('content-type') },
      })) as { image?: string };
      if (!out?.image) return respond({ error: 'The AI did not return a photo. Please try again.' }, 502);
      const mime = out.image.startsWith('iVBOR') ? 'image/png' : out.image.startsWith('UklG') ? 'image/webp' : 'image/jpeg';
      return respond({ dataUrl: `data:${mime};base64,${out.image}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('AI model photo failed:', msg);
      if (/limit|quota|neuron|429|capacity/i.test(msg)) {
        return respond({ error: "Today's free AI limit is used up. Please try again tomorrow." }, 429);
      }
      if (/nsfw|safety|flagged|moderation|blocked/i.test(msg)) {
        return respond({ error: 'The AI refused this photo. Try again, or upload a model photo yourself.' }, 422);
      }
      return respond({ error: 'The AI could not make this photo. Please try again.' }, 502);
    }
  }

  if (mediaMatch && method === 'GET') {
    if (!deps.can('manage-products')) return deny();
    const productId = Number(mediaMatch[1]);
    const main = await db.prepare('SELECT updated_at FROM product_images WHERE product_id = ?').bind(productId).first();
    const models = await db
      .prepare('SELECT body_type, updated_at FROM product_model_images WHERE product_id = ?')
      .bind(productId)
      .all();
    return respond({
      imageVersion: main ? String(main.updated_at) : null,
      models: Object.fromEntries(
        (models.results as Array<{ body_type: string; updated_at: string }>).map((r) => [r.body_type, r.updated_at])
      ),
    });
  }

  if (imageMatch || modelMatch) {
    if (!deps.can('manage-products')) return deny();
    const productId = Number((imageMatch ?? modelMatch)![1]);
    const bodyType = modelMatch ? modelMatch[2] : null;
    if (bodyType && !isModelSlot(bodyType)) return respond({ error: 'Unknown body type.' }, 400);

    // A photo belongs to every size of this product + colour, so the owner uploads once.
    const siblings = await db
      .prepare(
        'SELECT id FROM products WHERE name = (SELECT name FROM products WHERE id = ?) AND color = (SELECT color FROM products WHERE id = ?)'
      )
      .bind(productId, productId)
      .all();
    const ids = (siblings.results as Array<{ id: number }>).map((r) => Number(r.id));
    if (ids.length === 0) return respond({ error: 'Product not found.' }, 404);

    if (method === 'DELETE') {
      await db.batch(
        ids.map((pid) =>
          bodyType
            ? db.prepare('DELETE FROM product_model_images WHERE product_id = ? AND body_type = ?').bind(pid, bodyType)
            : db.prepare('DELETE FROM product_images WHERE product_id = ?').bind(pid)
        )
      );
      return respond({ ok: true });
    }
    if (method === 'PUT') {
      let body: Record<string, unknown> = {};
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        /* empty */
      }
      const dataUrl = String(body.dataUrl ?? '');
      const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return respond({ error: 'Please choose a JPG, PNG or WEBP photo.' }, 400);
      if (m[2].length > MAX_IMAGE_CHARS) return respond({ error: 'Photo is too large.' }, 413);
      await db.batch(
        ids.map((pid) =>
          bodyType
            ? db
                .prepare(
                  `INSERT INTO product_model_images (product_id, body_type, mime, data, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
                   ON CONFLICT(product_id, body_type) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`
                )
                .bind(pid, bodyType, m[1], m[2])
            : db
                .prepare(
                  `INSERT INTO product_images (product_id, mime, data, updated_at) VALUES (?, ?, ?, datetime('now'))
                   ON CONFLICT(product_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`
                )
                .bind(pid, m[1], m[2])
        )
      );
      return respond({ ok: true, appliedTo: ids });
    }
  }

  if (onlineMatch && method === 'PATCH') {
    if (!deps.can('manage-products')) return deny();
    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      /* empty */
    }
    await db
      .prepare('UPDATE products SET online_visible = ? WHERE id = ?')
      .bind(body.visible === false ? 0 : 1, Number(onlineMatch[1]))
      .run();
    return respond({ ok: true });
  }

  return null;
}
