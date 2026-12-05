import crypto from 'node:crypto';

export interface InvoiceRow {
  id: string;
  mobileNumber: string;
  orderId: string;
  sNo: string;
  modelNumber: string;
  size: string;
  hdposSize: string;
  colour: string;
  qty: number;
  price: number;
  discount: number;
  newPrice: number;
  customerName: string;
  customerAddress: string;
  customerCountry: string;
  dateOfInvoice: string;
  hdposInvoiceNumber: string;
  salesExecutive: string;
  hdposSaleStatus: string;
  source: string;
  customerType: 'NEW' | 'OLD';
  customerEmailId: string;
  shippingCharges: number;
  shippingType: string;
  paymentMode: string;
  delivery: string;
}

export interface WorkspaceState {
  version: number;
  rows: InvoiceRow[];
  defaultSalesExec: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  lastSheetSyncedVersion: number;
  logoDataUrl: string;
  logoLocked: boolean;
  qrDataUrl: string;
  qrLocked: boolean;
  loginWallpaper: string;
  updatedAt: string;
}

export interface AdminAuthRecord {
  userId: string;
  salt: string;
  passwordHash: string;
}

export interface StoredWorkspacePayload extends WorkspaceState {
  adminAuth: AdminAuthRecord | null;
  sessionSecret?: string;
}

export interface VerifiedUser {
  uid: string;
  email: string;
  name: string;
  cachedAt: number;
}

export interface MutationResult {
  changed: boolean;
  broadcastPayload?: Record<string, unknown>;
  ackVersion?: number;
}

export const DEFAULT_SAMPLE_ROWS: InvoiceRow[] = [
  {
    id: 'row-sample-1',
    mobileNumber: '+971501234567',
    orderId: 'U4239',
    sNo: '1',
    modelNumber: 'IT-26337',
    size: '3XL',
    hdposSize: '3XL',
    colour: 'Navy',
    qty: 1,
    price: 349.0,
    discount: 0,
    newPrice: 349.0,
    customerName: 'Amina Al Mansoori',
    customerAddress: 'Al Barsha 1, Villa 14, Dubai',
    customerCountry: 'UAE',
    dateOfInvoice: '2026-11-18',
    hdposInvoiceNumber: 'SO-101989',
    salesExecutive: 'Shabbir',
    hdposSaleStatus: 'YES',
    source: 'Website',
    customerType: 'NEW',
    customerEmailId: 'amina.mansoori@example.com',
    shippingCharges: 20.0,
    shippingType: 'via Flat rate',
    paymentMode: 'Card Online',
    delivery: 'Deira Warehouse',
  },
  {
    id: 'row-sample-2',
    mobileNumber: '+971529876543',
    orderId: 'U4240',
    sNo: '2',
    modelNumber: 'AB-10842',
    size: 'L',
    hdposSize: 'L',
    colour: 'Black',
    qty: 2,
    price: 220.0,
    discount: 20.0,
    newPrice: 200.0,
    customerName: 'Fatima Zahra',
    customerAddress: 'Al Nahda 2, Bldg 9, Sharjah',
    customerCountry: 'UAE',
    dateOfInvoice: '2026-11-19',
    hdposInvoiceNumber: 'SO-101990',
    salesExecutive: 'Shabbir',
    hdposSaleStatus: 'YES',
    source: 'Instagram',
    customerType: 'NEW',
    customerEmailId: 'fatima.zahra@example.com',
    shippingCharges: 15.0,
    shippingType: 'via Express',
    paymentMode: 'COD',
    delivery: 'Dubai Gold Souq',
  },
  {
    id: 'row-sample-3',
    mobileNumber: '+971501234567',
    orderId: 'U4241',
    sNo: '3',
    modelNumber: 'KA-55410',
    size: 'M',
    hdposSize: 'M',
    colour: 'Emerald',
    qty: 1,
    price: 290.0,
    discount: 0,
    newPrice: 290.0,
    customerName: 'Amina Al Mansoori',
    customerAddress: 'Al Barsha 1, Villa 14, Dubai',
    customerCountry: 'UAE',
    dateOfInvoice: '2026-11-21',
    hdposInvoiceNumber: 'SO-101991',
    salesExecutive: 'Husain',
    hdposSaleStatus: 'YES',
    source: 'WhatsApp',
    customerType: 'OLD',
    customerEmailId: 'amina.mansoori@example.com',
    shippingCharges: 0,
    shippingType: 'via Free Shipping',
    paymentMode: 'Bank Transfer',
    delivery: 'Deira Warehouse',
  },
  {
    id: 'row-sample-4',
    mobileNumber: '+96891234567',
    orderId: 'U4242',
    sNo: '4',
    modelNumber: 'TR-88219',
    size: 'XL',
    hdposSize: 'XL',
    colour: 'Beige',
    qty: 3,
    price: 180.0,
    discount: 15.0,
    newPrice: 165.0,
    customerName: 'Salim Al Harthi',
    customerAddress: 'Al Khuwair, Street 6, Muscat',
    customerCountry: 'Oman',
    dateOfInvoice: '2025-11-22',
    hdposInvoiceNumber: 'SO-101992',
    salesExecutive: 'Husain',
    hdposSaleStatus: 'NO',
    source: 'TikTok',
    customerType: 'NEW',
    customerEmailId: 'salim.harthi@example.com',
    shippingCharges: 35.0,
    shippingType: 'via International',
    paymentMode: 'Card Online',
    delivery: 'Dubai Gold Souq',
  },
  {
    id: 'row-sample-5',
    mobileNumber: '+966505551122',
    orderId: 'U4243',
    sNo: '5',
    modelNumber: 'IT-26337',
    size: '2XL',
    hdposSize: '2XL',
    colour: 'Maroon',
    qty: 2,
    price: 349.0,
    discount: 29.0,
    newPrice: 320.0,
    customerName: 'Noura Al Qahtani',
    customerAddress: 'Olaya District, Riyadh',
    customerCountry: 'Saudi Arabia',
    dateOfInvoice: '2027-01-15',
    hdposInvoiceNumber: 'SO-101993',
    salesExecutive: 'Shabbir',
    hdposSaleStatus: 'YES',
    source: 'Website',
    customerType: 'OLD',
    customerEmailId: 'noura.q@example.com',
    shippingCharges: 40.0,
    shippingType: 'via Flat rate',
    paymentMode: 'Apple Pay',
    delivery: 'Deira Warehouse',
  },
];

export function sanitizeRow(raw: Partial<InvoiceRow>, idx: number): InvoiceRow {
  const price = Number(raw.price) || 0;
  const discount = Number(raw.discount) || 0;
  const parsedNewPrice = Number(raw.newPrice);
  const newPrice =
    raw.newPrice !== undefined && !Number.isNaN(parsedNewPrice)
      ? parsedNewPrice
      : Math.max(0, +(price - discount).toFixed(2));
  const rawType = String(raw.customerType || '').trim().toUpperCase();

  return {
    id: String(raw.id || '').trim() || crypto.randomUUID(),
    mobileNumber: String(raw.mobileNumber || ''),
    orderId: String(raw.orderId || ''),
    sNo: String(raw.sNo || String(idx + 1)),
    modelNumber: String(raw.modelNumber || ''),
    size: String(raw.size || ''),
    hdposSize: String(raw.hdposSize || ''),
    colour: String(raw.colour || ''),
    qty: Number(raw.qty) || 1,
    price,
    discount,
    newPrice,
    customerName: String(raw.customerName || ''),
    customerAddress: String(raw.customerAddress || ''),
    customerCountry: String(raw.customerCountry || ''),
    dateOfInvoice: String(raw.dateOfInvoice || ''),
    hdposInvoiceNumber: String(raw.hdposInvoiceNumber || ''),
    salesExecutive: String(raw.salesExecutive || ''),
    hdposSaleStatus: String(raw.hdposSaleStatus || ''),
    source: String(raw.source || 'Website'),
    customerType: rawType === 'OLD' ? 'OLD' : 'NEW',
    customerEmailId: String(raw.customerEmailId || ''),
    shippingCharges: Number(raw.shippingCharges) || 0,
    shippingType: String(raw.shippingType || 'via Flat rate'),
    paymentMode: String(raw.paymentMode || ''),
    delivery: String(raw.delivery || ''),
  };
}

export function isSafeImageDataUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.length > 4 * 1024 * 1024) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function createInitialWorkspaceState(): WorkspaceState {
  return {
    version: 1,
    rows: DEFAULT_SAMPLE_ROWS,
    defaultSalesExec: '',
    spreadsheetId: '1hQ5FE994VTyviuvDkTXlt4N9JbSAW3WLtYf1fzJkAOc',
    spreadsheetTitle: 'SARA Online Store - Invoice & Reporting',
    lastSheetSyncedVersion: 0,
    logoDataUrl: '',
    logoLocked: false,
    qrDataUrl: '',
    qrLocked: false,
    loginWallpaper: '',
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeStoredPayload(parsed: unknown): {
  state: WorkspaceState;
  adminAuth: AdminAuthRecord | null;
  sessionSecret?: string;
} {
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as StoredWorkspacePayload).rows)) {
    const p = parsed as StoredWorkspacePayload;
    const adminAuth =
      p.adminAuth &&
      typeof p.adminAuth.userId === 'string' &&
      typeof p.adminAuth.salt === 'string' &&
      typeof p.adminAuth.passwordHash === 'string'
        ? p.adminAuth
        : null;

    return {
      state: {
        version: Number(p.version) || 1,
        rows: p.rows.map((r, i) => sanitizeRow(r, i)),
        defaultSalesExec: String(p.defaultSalesExec || ''),
        spreadsheetId: String(p.spreadsheetId || ''),
        spreadsheetTitle: String(p.spreadsheetTitle || ''),
        lastSheetSyncedVersion: Number(p.lastSheetSyncedVersion) || 0,
        logoDataUrl: isSafeImageDataUrl(p.logoDataUrl),
        logoLocked: Boolean(p.logoLocked),
        qrDataUrl: isSafeImageDataUrl(p.qrDataUrl),
        qrLocked: Boolean(p.qrLocked),
        loginWallpaper: isSafeImageDataUrl(p.loginWallpaper),
        updatedAt: String(p.updatedAt || new Date().toISOString()),
      },
      adminAuth,
      sessionSecret: typeof p.sessionSecret === 'string' ? p.sessionSecret : undefined,
    };
  }

  return {
    state: createInitialWorkspaceState(),
    adminAuth: null,
    sessionSecret: undefined,
  };
}

export function hashPasswordScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createSessionToken(userId: string, secret: string): string {
  const payload = {
    uid: userId,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `sara.${encoded}.${sig}`;
}

export function verifyPortalSessionToken(token: string, secret: string): VerifiedUser | null {
  if (!token || !token.startsWith('sara.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  if (!safeCompareStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return {
      uid: parsed.uid,
      email: '',
      name: parsed.uid,
      cachedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

const tokenCache = new Map<string, VerifiedUser>();

export async function verifyFirebaseIdToken(
  idToken: string,
  firebaseApiKey: string
): Promise<VerifiedUser | null> {
  if (!idToken || typeof idToken !== 'string' || !firebaseApiKey) return null;
  const cached = tokenCache.get(idToken);
  if (cached && Date.now() - cached.cachedAt < 5 * 60 * 1000) {
    return cached;
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; displayName?: string }>;
    };
    const u = data?.users?.[0];
    if (!u || !u.localId) return null;
    const verified: VerifiedUser = {
      uid: u.localId,
      email: u.email || '',
      name: u.displayName || u.email || 'User',
      cachedAt: Date.now(),
    };
    tokenCache.set(idToken, verified);
    if (tokenCache.size > 500) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey) tokenCache.delete(oldestKey);
    }
    return verified;
  } catch {
    return null;
  }
}

export async function authenticateRequestToken(
  token: string,
  sessionSecret: string,
  firebaseApiKey: string
): Promise<VerifiedUser | null> {
  const portalUser = verifyPortalSessionToken(token, sessionSecret);
  if (portalUser) return portalUser;
  return await verifyFirebaseIdToken(token, firebaseApiKey);
}

export function applyWorkspaceMutation(
  workspaceState: WorkspaceState,
  msg: Record<string, unknown>
): MutationResult {
  const type = String(msg.type || '');

  if (type === 'row:insert') {
    const rawRow = msg.row as Partial<InvoiceRow> | undefined;
    const insertAt = typeof msg.index === 'number' ? msg.index : workspaceState.rows.length;
    if (rawRow) {
      const cleanRow = sanitizeRow(rawRow, workspaceState.rows.length);
      const alreadyExists = workspaceState.rows.some((r) => r.id === cleanRow.id);
      if (!alreadyExists) {
        const clampedIdx = Math.max(0, Math.min(insertAt, workspaceState.rows.length));
        workspaceState.rows.splice(clampedIdx, 0, cleanRow);
        workspaceState.version += 1;
        workspaceState.updatedAt = new Date().toISOString();
        return {
          changed: true,
          broadcastPayload: {
            type: 'row:inserted',
            row: cleanRow,
            index: clampedIdx,
            version: workspaceState.version,
            updatedAt: workspaceState.updatedAt,
          },
          ackVersion: workspaceState.version,
        };
      }
    }
  } else if (type === 'rows:insert-many') {
    const rawRows = Array.isArray(msg.rows) ? (msg.rows as Partial<InvoiceRow>[]) : [];
    const insertAt = typeof msg.index === 'number' ? msg.index : workspaceState.rows.length;
    const replaceAt = typeof msg.replaceIndex === 'number' ? msg.replaceIndex : -1;
    if (rawRows.length > 0) {
      const cleanRows = rawRows.map((r, i) => sanitizeRow(r, workspaceState.rows.length + i));
      const clampedIdx = Math.max(0, Math.min(insertAt, workspaceState.rows.length));
      if (replaceAt >= 0 && replaceAt < workspaceState.rows.length) {
        workspaceState.rows.splice(replaceAt, 1, ...cleanRows);
      } else {
        const existingIds = new Set(workspaceState.rows.map((r) => r.id));
        const uniqueToAdd = cleanRows.filter((r) => !existingIds.has(r.id));
        if (uniqueToAdd.length === 0) return { changed: false };
        workspaceState.rows.splice(clampedIdx, 0, ...uniqueToAdd);
      }
      workspaceState.version += 1;
      workspaceState.updatedAt = new Date().toISOString();
      return {
        changed: true,
        broadcastPayload: { type: 'state:sync', state: workspaceState },
        ackVersion: workspaceState.version,
      };
    }
  } else if (type === 'row:update') {
    const rowId = String(msg.rowId || '');
    const patch = msg.patch as Partial<InvoiceRow> | undefined;
    if (rowId && patch && typeof patch === 'object') {
      const idx = workspaceState.rows.findIndex((r) => r.id === rowId);
      if (idx !== -1) {
        const merged = sanitizeRow({ ...workspaceState.rows[idx], ...patch, id: rowId }, idx);
        workspaceState.rows[idx] = merged;
        workspaceState.version += 1;
        workspaceState.updatedAt = new Date().toISOString();
        return {
          changed: true,
          broadcastPayload: {
            type: 'row:updated',
            row: merged,
            version: workspaceState.version,
            updatedAt: workspaceState.updatedAt,
          },
          ackVersion: workspaceState.version,
        };
      }
    }
  } else if (type === 'rows:batch-patch') {
    const patches = Array.isArray(msg.patches)
      ? (msg.patches as Array<{ rowId: string; patch: Partial<InvoiceRow> }>)
      : [];
    if (patches.length > 0) {
      const updatedRows: InvoiceRow[] = [];
      const rowIndexById = new Map<string, number>();
      workspaceState.rows.forEach((r, i) => rowIndexById.set(r.id, i));
      for (const p of patches) {
        const idx = rowIndexById.get(String(p.rowId || ''));
        if (idx !== undefined && p.patch && typeof p.patch === 'object') {
          const merged = sanitizeRow(
            { ...workspaceState.rows[idx], ...p.patch, id: workspaceState.rows[idx].id },
            idx
          );
          workspaceState.rows[idx] = merged;
          updatedRows.push(merged);
        }
      }
      if (updatedRows.length > 0) {
        workspaceState.version += 1;
        workspaceState.updatedAt = new Date().toISOString();
        return {
          changed: true,
          broadcastPayload: {
            type: 'rows:patched',
            rows: updatedRows,
            version: workspaceState.version,
            updatedAt: workspaceState.updatedAt,
          },
          ackVersion: workspaceState.version,
        };
      }
    }
  } else if (type === 'row:delete') {
    const rowId = String(msg.rowId || '');
    const idx = workspaceState.rows.findIndex((r) => r.id === rowId);
    if (idx !== -1) {
      workspaceState.rows.splice(idx, 1);
      workspaceState.version += 1;
      workspaceState.updatedAt = new Date().toISOString();
      return {
        changed: true,
        broadcastPayload: {
          type: 'row:deleted',
          rowId,
          version: workspaceState.version,
          updatedAt: workspaceState.updatedAt,
        },
        ackVersion: workspaceState.version,
      };
    }
  } else if (type === 'rows:replace') {
    const rawRows = Array.isArray(msg.rows) ? (msg.rows as Partial<InvoiceRow>[]) : [];
    workspaceState.rows = rawRows.map((r, i) => sanitizeRow(r, i));
    workspaceState.version += 1;
    workspaceState.updatedAt = new Date().toISOString();
    return {
      changed: true,
      broadcastPayload: { type: 'state:sync', state: workspaceState },
      ackVersion: workspaceState.version,
    };
  } else if (type === 'config:update') {
    if (typeof msg.defaultSalesExec === 'string') {
      workspaceState.defaultSalesExec = msg.defaultSalesExec;
    }
    if (typeof msg.spreadsheetId === 'string') {
      workspaceState.spreadsheetId = msg.spreadsheetId;
    }
    if (typeof msg.spreadsheetTitle === 'string') {
      workspaceState.spreadsheetTitle = msg.spreadsheetTitle;
    }
    if (typeof msg.lastSheetSyncedVersion === 'number') {
      workspaceState.lastSheetSyncedVersion = Math.max(
        workspaceState.lastSheetSyncedVersion,
        msg.lastSheetSyncedVersion
      );
    }
    if (typeof msg.loginWallpaper === 'string') {
      const cleanWallpaper = isSafeImageDataUrl(msg.loginWallpaper);
      if (cleanWallpaper) {
        workspaceState.loginWallpaper = cleanWallpaper;
      }
    }
    if (!workspaceState.logoLocked && typeof msg.logoDataUrl === 'string') {
      const cleanLogo = isSafeImageDataUrl(msg.logoDataUrl);
      if (cleanLogo) {
        workspaceState.logoDataUrl = cleanLogo;
        workspaceState.logoLocked = true;
      }
    }
    if (!workspaceState.qrLocked && typeof msg.qrDataUrl === 'string') {
      const cleanQr = isSafeImageDataUrl(msg.qrDataUrl);
      if (cleanQr) {
        workspaceState.qrDataUrl = cleanQr;
        workspaceState.qrLocked = true;
      }
    }
    workspaceState.version += 1;
    workspaceState.updatedAt = new Date().toISOString();
    return {
      changed: true,
      broadcastPayload: {
        type: 'config:updated',
        defaultSalesExec: workspaceState.defaultSalesExec,
        spreadsheetId: workspaceState.spreadsheetId,
        spreadsheetTitle: workspaceState.spreadsheetTitle,
        lastSheetSyncedVersion: workspaceState.lastSheetSyncedVersion,
        logoDataUrl: workspaceState.logoDataUrl,
        logoLocked: workspaceState.logoLocked,
        qrDataUrl: workspaceState.qrDataUrl,
        qrLocked: workspaceState.qrLocked,
        loginWallpaper: workspaceState.loginWallpaper,
        version: workspaceState.version,
        updatedAt: workspaceState.updatedAt,
      },
      ackVersion: workspaceState.version,
    };
  } else if (type === 'sheet:synced') {
    const syncedVersion = Number(msg.version) || 0;
    if (syncedVersion > workspaceState.lastSheetSyncedVersion) {
      workspaceState.lastSheetSyncedVersion = syncedVersion;
      return {
        changed: true,
        broadcastPayload: {
          type: 'config:updated',
          defaultSalesExec: workspaceState.defaultSalesExec,
          spreadsheetId: workspaceState.spreadsheetId,
          spreadsheetTitle: workspaceState.spreadsheetTitle,
          lastSheetSyncedVersion: workspaceState.lastSheetSyncedVersion,
          logoDataUrl: workspaceState.logoDataUrl,
          logoLocked: workspaceState.logoLocked,
          qrDataUrl: workspaceState.qrDataUrl,
          qrLocked: workspaceState.qrLocked,
          loginWallpaper: workspaceState.loginWallpaper,
          updatedAt: workspaceState.updatedAt,
        },
      };
    }
  }

  return { changed: false };
}
