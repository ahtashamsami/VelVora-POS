// VelVora vendors (suppliers): who we buy stock from, and how much.
// Owner (admin) only. Each vendor has a ledger of entries:
//   purchase = stock/maal received from the vendor (adds to what we owe)
//   payment  = money paid to the vendor (reduces what we owe)

/* eslint-disable @typescript-eslint/no-explicit-any */
type DB = {
  prepare(query: string): any;
  batch(statements: any[]): Promise<any[]>;
};

type Respond = (data: unknown, status?: number) => Response;

export interface VendorDeps {
  user: { id: number; role: string; displayName: string };
  audit: (p: {
    action: string;
    entityType: string;
    entityId?: string | number | null;
    entityLabel: string;
    details: string;
  }) => Promise<void>;
}

function cleanStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function money(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function cleanDate(val: unknown): string {
  const s = cleanStr(val, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return new Date().toISOString().slice(0, 10);
}

let vendorSchemaChecked = false;

export async function ensureVendorSchema(db: DB): Promise<void> {
  if (vendorSchemaChecked) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS vendors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS vendor_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vendor_id INTEGER NOT NULL,
        entry_type TEXT NOT NULL CHECK (entry_type IN ('purchase', 'payment')),
        entry_date TEXT NOT NULL,
        amount REAL NOT NULL CHECK (amount >= 0),
        description TEXT NOT NULL DEFAULT '',
        ref_no TEXT NOT NULL DEFAULT '',
        created_by_name TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_vendor_entries_vendor ON vendor_entries(vendor_id)'),
  ]);
  vendorSchemaChecked = true;
}

function mapVendor(row: Record<string, unknown>) {
  const totalPurchase = Number(row.total_purchase || 0);
  const totalPaid = Number(row.total_paid || 0);
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    phone: String(row.phone || ''),
    address: String(row.address || ''),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    totalPurchase,
    totalPaid,
    balance: Math.round((totalPurchase - totalPaid) * 100) / 100,
    entryCount: Number(row.entry_count || 0),
    lastEntryDate: row.last_entry_date ? String(row.last_entry_date) : null,
  };
}

function mapEntry(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    vendorId: Number(row.vendor_id),
    type: row.entry_type === 'payment' ? 'payment' : 'purchase',
    date: String(row.entry_date || ''),
    amount: Number(row.amount || 0),
    description: String(row.description || ''),
    refNo: String(row.ref_no || ''),
    createdByName: String(row.created_by_name || ''),
    createdAt: String(row.created_at || ''),
  };
}

const VENDOR_SELECT = `
  SELECT v.*,
    COALESCE(SUM(CASE WHEN e.entry_type = 'purchase' THEN e.amount END), 0) AS total_purchase,
    COALESCE(SUM(CASE WHEN e.entry_type = 'payment' THEN e.amount END), 0) AS total_paid,
    COUNT(e.id) AS entry_count,
    MAX(e.entry_date) AS last_entry_date
  FROM vendors v
  LEFT JOIN vendor_entries e ON e.vendor_id = v.id`;

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function handleVendors(
  request: Request,
  db: DB,
  respond: Respond,
  deps: VendorDeps
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const isVendors = path === '/api/vendors' || path.startsWith('/api/vendors/');
  const isEntry = path.startsWith('/api/vendor-entries/');
  if (!isVendors && !isEntry) return null;

  if (deps.user.role !== 'admin') {
    return respond({ error: 'Only the owner (admin) can open Vendors.' }, 403);
  }
  await ensureVendorSchema(db);

  const getVendor = async (id: number) => {
    const row = await db.prepare(`${VENDOR_SELECT} WHERE v.id = ? GROUP BY v.id`).bind(id).first();
    return row ? mapVendor(row) : null;
  };

  // List all vendors with their totals
  if (path === '/api/vendors' && method === 'GET') {
    const rows = await db.prepare(`${VENDOR_SELECT} GROUP BY v.id ORDER BY v.name COLLATE NOCASE`).all();
    // ?entries=1 also sends every entry, so the app can keep a full offline copy.
    if (url.searchParams.get('entries') === '1') {
      const all = await db.prepare('SELECT * FROM vendor_entries ORDER BY entry_date DESC, id DESC').all();
      return respond({ vendors: rows.results.map(mapVendor), entries: all.results.map(mapEntry) });
    }
    return respond({ vendors: rows.results.map(mapVendor) });
  }

  // Register a vendor
  if (path === '/api/vendors' && method === 'POST') {
    const body = await readJson(request);
    const name = cleanStr(body.name, 120);
    if (!name) return respond({ error: 'Vendor name is required.' }, 400);
    const dup = await db.prepare('SELECT id FROM vendors WHERE name = ? COLLATE NOCASE').bind(name).first();
    if (dup) return respond({ error: `Vendor "${name}" is already registered.` }, 409);
    const info = await db
      .prepare('INSERT INTO vendors (name, phone, address, notes) VALUES (?, ?, ?, ?)')
      .bind(name, cleanStr(body.phone, 40), cleanStr(body.address, 200), cleanStr(body.notes, 300))
      .run();
    const vendor = await getVendor(Number(info.meta?.last_row_id));
    return respond({ vendor }, 201);
  }

  const vendorMatch = path.match(/^\/api\/vendors\/(\d+)$/);
  if (vendorMatch) {
    const id = Number(vendorMatch[1]);
    const existing = await getVendor(id);
    if (!existing) return respond({ error: 'Vendor not found.' }, 404);

    if (method === 'GET') return respond({ vendor: existing });

    if (method === 'PUT') {
      const body = await readJson(request);
      const name = cleanStr(body.name, 120);
      if (!name) return respond({ error: 'Vendor name is required.' }, 400);
      const dup = await db
        .prepare('SELECT id FROM vendors WHERE name = ? COLLATE NOCASE AND id != ?')
        .bind(name, id)
        .first();
      if (dup) return respond({ error: `Vendor "${name}" is already registered.` }, 409);
      await db
        .prepare('UPDATE vendors SET name = ?, phone = ?, address = ?, notes = ? WHERE id = ?')
        .bind(name, cleanStr(body.phone, 40), cleanStr(body.address, 200), cleanStr(body.notes, 300), id)
        .run();
      return respond({ vendor: await getVendor(id) });
    }

    if (method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM vendor_entries WHERE vendor_id = ?').bind(id),
        db.prepare('DELETE FROM vendors WHERE id = ?').bind(id),
      ]);
      await deps.audit({
        action: 'vendor_deleted',
        entityType: 'vendor',
        entityId: id,
        entityLabel: existing.name,
        details: `Vendor deleted with ${existing.entryCount} entries (purchase ${existing.totalPurchase}, paid ${existing.totalPaid}).`,
      });
      return respond({ ok: true });
    }
  }

  const entriesMatch = path.match(/^\/api\/vendors\/(\d+)\/entries$/);
  if (entriesMatch) {
    const id = Number(entriesMatch[1]);
    const vendor = await getVendor(id);
    if (!vendor) return respond({ error: 'Vendor not found.' }, 404);

    if (method === 'GET') {
      const rows = await db
        .prepare('SELECT * FROM vendor_entries WHERE vendor_id = ? ORDER BY entry_date DESC, id DESC')
        .bind(id)
        .all();
      return respond({ vendor, entries: rows.results.map(mapEntry) });
    }

    if (method === 'POST') {
      const body = await readJson(request);
      const type = body.type === 'payment' ? 'payment' : 'purchase';
      const amount = money(body.amount);
      if (amount <= 0) return respond({ error: 'Amount must be more than 0.' }, 400);
      const info = await db
        .prepare(
          `INSERT INTO vendor_entries (vendor_id, entry_type, entry_date, amount, description, ref_no, created_by_name)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          type,
          cleanDate(body.date),
          amount,
          cleanStr(body.description, 300),
          cleanStr(body.refNo, 60),
          cleanStr(deps.user.displayName, 80)
        )
        .run();
      const row = await db
        .prepare('SELECT * FROM vendor_entries WHERE id = ?')
        .bind(Number(info.meta?.last_row_id))
        .first();
      return respond({ entry: row ? mapEntry(row) : null, vendor: await getVendor(id) }, 201);
    }
  }

  const entryMatch = path.match(/^\/api\/vendor-entries\/(\d+)$/);
  if (entryMatch && method === 'DELETE') {
    const entryId = Number(entryMatch[1]);
    const row = await db.prepare('SELECT * FROM vendor_entries WHERE id = ?').bind(entryId).first();
    if (!row) return respond({ error: 'Entry not found.' }, 404);
    const entry = mapEntry(row);
    const vendor = await getVendor(entry.vendorId);
    await db.prepare('DELETE FROM vendor_entries WHERE id = ?').bind(entryId).run();
    await deps.audit({
      action: 'vendor_entry_deleted',
      entityType: 'vendor',
      entityId: entry.vendorId,
      entityLabel: vendor?.name || `Vendor #${entry.vendorId}`,
      details: `Deleted ${entry.type} of ${entry.amount} dated ${entry.date}${entry.description ? ` (${entry.description})` : ''}.`,
    });
    return respond({ ok: true, vendor: await getVendor(entry.vendorId) });
  }

  return respond({ error: 'Not found' }, 404);
}
