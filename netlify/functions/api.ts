import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  applyWorkspaceMutation,
  authenticateRequestToken,
  createInitialWorkspaceState,
  createSessionToken,
  hashPasswordScrypt,
  normalizeStoredPayload,
  safeCompareStrings,
} from '../../shared/workspaceEngine.ts';
import type {
  AdminAuthRecord,
  StoredWorkspacePayload,
  WorkspaceState,
} from '../../shared/workspaceEngine.ts';

const STORE_NAME = 'sara-online-store';
const BLOB_KEY = 'workspace-v1';
const FIREBASE_API_KEY = String(firebaseConfig.apiKey || '');

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function getRoutePath(rawUrl: string): string {
  const url = new URL(rawUrl);
  let route = url.pathname;
  if (route.startsWith('/.netlify/functions/api')) {
    route = route.slice('/.netlify/functions/api'.length) || '/';
  } else if (route.startsWith('/api')) {
    route = route.slice('/api'.length) || '/';
  }
  return route;
}

interface LoadedStoreRecord {
  state: WorkspaceState;
  adminAuth: AdminAuthRecord | null;
  sessionSecret: string;
  etag?: string;
}

async function loadBlobStore(): Promise<LoadedStoreRecord> {
  const store = getStore({ name: STORE_NAME, consistency: 'strong' });
  const existing = await store.getWithMetadata(BLOB_KEY, {
    type: 'json',
    consistency: 'strong',
  });

  if (existing && existing.data) {
    const normalized = normalizeStoredPayload(existing.data);
    const secret =
      String(process.env.SESSION_SECRET || '').trim() ||
      normalized.sessionSecret ||
      crypto.randomBytes(32).toString('hex');

    if (!normalized.sessionSecret && !process.env.SESSION_SECRET) {
      const toSave: StoredWorkspacePayload = {
        ...normalized.state,
        adminAuth: normalized.adminAuth,
        sessionSecret: secret,
      };
      await store.setJSON(BLOB_KEY, toSave, existing.etag ? { onlyIfMatch: existing.etag } : undefined);
    }

    return {
      state: normalized.state,
      adminAuth: normalized.adminAuth,
      sessionSecret: secret,
      etag: existing.etag,
    };
  }

  const initialState = createInitialWorkspaceState();
  const secret =
    String(process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
  const initialPayload: StoredWorkspacePayload = {
    ...initialState,
    adminAuth: null,
    sessionSecret: secret,
  };
  const writeResult = await store.setJSON(BLOB_KEY, initialPayload, { onlyIfNew: true });
  if (!writeResult.modified) {
    return loadBlobStore();
  }
  return {
    state: initialState,
    adminAuth: null,
    sessionSecret: secret,
    etag: writeResult.etag,
  };
}

async function updateBlobStore(
  mutator: (record: LoadedStoreRecord) => Promise<{
    changed: boolean;
    errorStatus?: number;
    errorMessage?: string;
  }> | {
    changed: boolean;
    errorStatus?: number;
    errorMessage?: string;
  }
): Promise<{
  ok: boolean;
  record: LoadedStoreRecord;
  errorStatus?: number;
  errorMessage?: string;
}> {
  const store = getStore({ name: STORE_NAME, consistency: 'strong' });

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const record = await loadBlobStore();
    const res = await mutator(record);
    if (res.errorStatus) {
      return { ok: false, record, errorStatus: res.errorStatus, errorMessage: res.errorMessage };
    }
    if (!res.changed) {
      return { ok: true, record };
    }

    const payload: StoredWorkspacePayload = {
      ...record.state,
      adminAuth: record.adminAuth,
      sessionSecret: record.sessionSecret,
    };

    const writeRes = await store.setJSON(
      BLOB_KEY,
      payload,
      record.etag ? { onlyIfMatch: record.etag } : undefined
    );
    if (writeRes.modified) {
      return { ok: true, record };
    }
  }

  const latest = await loadBlobStore();
  return {
    ok: false,
    record: latest,
    errorStatus: 409,
    errorMessage: 'Concurrent update conflict, please retry.',
  };
}

export default async function handler(req: Request): Promise<Response> {
  try {
    const route = getRoutePath(req.url);
    const method = req.method.toUpperCase();

    if (method === 'GET' && route === '/health') {
      const record = await loadBlobStore();
      return jsonResponse({
        ok: true,
        version: record.state.version,
        rowsCount: record.state.rows.length,
        mode: 'netlify-blobs',
      });
    }

    if (method === 'GET' && route === '/auth/status') {
      const record = await loadBlobStore();
      const envPass = String(process.env.PORTAL_PASSCODE || '').trim();
      const configured = Boolean(envPass || record.adminAuth);
      return jsonResponse({
        configured,
        envOverride: Boolean(envPass),
        loginWallpaper: record.state.loginWallpaper,
        logoDataUrl: record.state.logoDataUrl,
      });
    }

    if (method === 'POST' && route === '/auth/setup') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const envPass = String(process.env.PORTAL_PASSCODE || '').trim();
      const userId = String(body.userId || '').trim();
      const password = String(body.password || '');

      if (!userId || password.length < 4) {
        return jsonResponse(
          { error: 'Enter a User ID and password (minimum 4 characters).' },
          400
        );
      }

      const result = await updateBlobStore((record) => {
        if (envPass || record.adminAuth) {
          return {
            changed: false,
            errorStatus: 409,
            errorMessage: 'Login credentials are already configured.',
          };
        }
        const salt = crypto.randomBytes(16).toString('hex');
        const passwordHash = hashPasswordScrypt(password, salt);
        record.adminAuth = { userId, salt, passwordHash };
        return { changed: true };
      });

      if (!result.ok) {
        return jsonResponse(
          { error: result.errorMessage || 'Setup failed.' },
          result.errorStatus || 400
        );
      }

      const token = createSessionToken(userId, result.record.sessionSecret);
      return jsonResponse({ token, userId });
    }

    if (method === 'POST' && route === '/auth/login') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const userId = String(body.userId || '').trim();
      const password = String(body.password || '');
      const envPass = String(process.env.PORTAL_PASSCODE || '').trim();
      const envUser = String(process.env.PORTAL_USER_ID || 'admin').trim();

      const record = await loadBlobStore();

      if (envPass) {
        if (safeCompareStrings(userId, envUser) && safeCompareStrings(password, envPass)) {
          const token = createSessionToken(userId, record.sessionSecret);
          return jsonResponse({ token, userId });
        }
        return jsonResponse({ error: 'Invalid User ID or Password.' }, 401);
      }

      if (!record.adminAuth) {
        return jsonResponse({ error: 'Credentials not set up yet.' }, 400);
      }

      const candidateHash = hashPasswordScrypt(password, record.adminAuth.salt);
      if (
        safeCompareStrings(userId, record.adminAuth.userId) &&
        safeCompareStrings(candidateHash, record.adminAuth.passwordHash)
      ) {
        const token = createSessionToken(userId, record.sessionSecret);
        return jsonResponse({ token, userId });
      }
      return jsonResponse({ error: 'Invalid User ID or Password.' }, 401);
    }

    if (method === 'GET' && route === '/state') {
      const record = await loadBlobStore();
      const authHeader = String(req.headers.get('authorization') || '');
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const user = await authenticateRequestToken(token, record.sessionSecret, FIREBASE_API_KEY);
      if (!user) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const url = new URL(req.url);
      const sinceVersion = Number(url.searchParams.get('sinceVersion'));
      if (!Number.isNaN(sinceVersion) && sinceVersion > 0 && sinceVersion === record.state.version) {
        return jsonResponse({ unchanged: true, version: record.state.version });
      }
      return jsonResponse(record.state);
    }

    if (method === 'POST' && route === '/mutate') {
      const authHeader = String(req.headers.get('authorization') || '');
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const payload = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!payload || typeof payload !== 'object') {
        return jsonResponse({ error: 'Invalid mutation payload' }, 400);
      }

      const preRecord = await loadBlobStore();
      const user = await authenticateRequestToken(
        token,
        preRecord.sessionSecret,
        FIREBASE_API_KEY
      );
      if (!user) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }

      const result = await updateBlobStore((record) => {
        const mutationRes = applyWorkspaceMutation(record.state, payload);
        return { changed: mutationRes.changed };
      });

      if (!result.ok) {
        return jsonResponse(
          { error: result.errorMessage || 'Mutation failed' },
          result.errorStatus || 500
        );
      }

      return jsonResponse({ ok: true, state: result.record.state });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  } catch (err) {
    console.error('Netlify API error:', err);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
}
