import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  applyWorkspaceMutation,
  authenticateRequestToken,
  createInitialWorkspaceState,
  createSessionToken,
  hashPasswordScrypt,
  normalizeStoredPayload,
  safeCompareStrings,
} from './shared/workspaceEngine.ts';
import type { AdminAuthRecord, VerifiedUser, WorkspaceState } from './shared/workspaceEngine.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'store.json');
const FIREBASE_CONFIG_PATH = path.resolve(__dirname, 'firebase-applet-config.json');

interface AuthedWebSocket extends WebSocket {
  user?: VerifiedUser;
  isAlive?: boolean;
}

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

let firebaseApiKey = '';
try {
  const cfg = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf-8'));
  firebaseApiKey = String(cfg.apiKey || '');
} catch {
  console.warn('firebase-applet-config.json not found or unreadable');
}

function loadStoreFromDisk(): { state: WorkspaceState; adminAuth: AdminAuthRecord | null } {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'));
      const normalized = normalizeStoredPayload(parsed);
      return { state: normalized.state, adminAuth: normalized.adminAuth };
    }
  } catch (err) {
    console.error('Failed to read store.json, initializing fresh state:', err);
  }
  return {
    state: createInitialWorkspaceState(),
    adminAuth: null,
  };
}

function persistStoreToDisk(state: WorkspaceState, admin: AdminAuthRecord | null): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify({ ...state, adminAuth: admin }), 'utf-8');
    fs.renameSync(tmpFile, STORE_FILE);
  } catch (err) {
    console.error('Failed to persist store.json:', err);
  }
}

const loadedStore = loadStoreFromDisk();
const workspaceState: WorkspaceState = loadedStore.state;
let adminAuthRecord: AdminAuthRecord | null = loadedStore.adminAuth;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastToAuthed(payload: Record<string, unknown>, excludeSocket?: WebSocket) {
    const msg = JSON.stringify(payload);
    wss.clients.forEach((client) => {
      const authedClient = client as AuthedWebSocket;
      if (
        authedClient.readyState === WebSocket.OPEN &&
        authedClient.user &&
        authedClient !== excludeSocket
      ) {
        authedClient.send(msg);
      }
    });
  }

  function runMutation(msg: Record<string, unknown>, sender?: WebSocket): boolean {
    const result = applyWorkspaceMutation(workspaceState, msg);
    if (result.changed) {
      persistStoreToDisk(workspaceState, adminAuthRecord);
      if (result.broadcastPayload) {
        broadcastToAuthed(result.broadcastPayload, sender);
      }
      if (result.ackVersion !== undefined && sender && sender.readyState === WebSocket.OPEN) {
        sender.send(JSON.stringify({ type: 'ack', version: result.ackVersion }));
      }
    }
    return result.changed;
  }

  wss.on('connection', (ws: AuthedWebSocket) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        if (msg.type === 'auth') {
          const user = await authenticateRequestToken(
            String(msg.idToken || ''),
            SESSION_SECRET,
            firebaseApiKey
          );
          if (!user) {
            ws.send(JSON.stringify({ type: 'auth:error', error: 'Invalid authentication token' }));
            ws.close(4001, 'Unauthorized');
            return;
          }
          ws.user = user;
          ws.send(JSON.stringify({ type: 'state:sync', state: workspaceState }));
          return;
        }

        if (!ws.user) {
          ws.send(JSON.stringify({ type: 'auth:error', error: 'Authenticate first' }));
          return;
        }

        if (msg.type === 'state:request') {
          ws.send(JSON.stringify({ type: 'state:sync', state: workspaceState }));
          return;
        }

        runMutation(msg, ws);
      } catch (err) {
        console.error('WebSocket message error:', err);
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((client) => {
      const c = client as AuthedWebSocket;
      if (c.isAlive === false) {
        c.terminate();
        return;
      }
      c.isAlive = false;
      c.ping();
    });
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, version: workspaceState.version, rowsCount: workspaceState.rows.length });
  });

  app.get('/api/auth/status', (_req, res) => {
    const envPass = String(process.env.PORTAL_PASSCODE || '').trim();
    const configured = Boolean(envPass || adminAuthRecord);
    res.json({
      configured,
      envOverride: Boolean(envPass),
      loginWallpaper: workspaceState.loginWallpaper,
      logoDataUrl: workspaceState.logoDataUrl,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const envPass = String(process.env.PORTAL_PASSCODE || '').trim();
    if (envPass || adminAuthRecord) {
      res.status(409).json({ error: 'Login credentials are already configured.' });
      return;
    }
    const userId = String(req.body?.userId || '').trim();
    const password = String(req.body?.password || '');
    if (!userId || password.length < 4) {
      res.status(400).json({ error: 'Enter a User ID and password (minimum 4 characters).' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPasswordScrypt(password, salt);
    adminAuthRecord = { userId, salt, passwordHash };
    persistStoreToDisk(workspaceState, adminAuthRecord);
    const token = createSessionToken(userId, SESSION_SECRET);
    res.json({ token, userId });
  });

  app.post('/api/auth/login', (req, res) => {
    const userId = String(req.body?.userId || '').trim();
    const password = String(req.body?.password || '');
    const envPass = String(process.env.PORTAL_PASSCODE || '').trim();
    const envUser = String(process.env.PORTAL_USER_ID || 'admin').trim();

    if (envPass) {
      if (safeCompareStrings(userId, envUser) && safeCompareStrings(password, envPass)) {
        const token = createSessionToken(userId, SESSION_SECRET);
        res.json({ token, userId });
        return;
      }
      res.status(401).json({ error: 'Invalid User ID or Password.' });
      return;
    }

    if (!adminAuthRecord) {
      res.status(400).json({ error: 'Credentials not set up yet.' });
      return;
    }

    const candidateHash = hashPasswordScrypt(password, adminAuthRecord.salt);
    if (
      safeCompareStrings(userId, adminAuthRecord.userId) &&
      safeCompareStrings(candidateHash, adminAuthRecord.passwordHash)
    ) {
      const token = createSessionToken(userId, SESSION_SECRET);
      res.json({ token, userId });
      return;
    }
    res.status(401).json({ error: 'Invalid User ID or Password.' });
  });

  app.get('/api/state', async (req, res) => {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = await authenticateRequestToken(token, SESSION_SECRET, firebaseApiKey);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const sinceVersion = Number(req.query.sinceVersion);
    if (!Number.isNaN(sinceVersion) && sinceVersion > 0 && sinceVersion === workspaceState.version) {
      res.json({ unchanged: true, version: workspaceState.version });
      return;
    }
    res.json(workspaceState);
  });

  app.post('/api/mutate', async (req, res) => {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = await authenticateRequestToken(token, SESSION_SECRET, firebaseApiKey);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const payload = req.body as Record<string, unknown>;
    if (!payload || typeof payload !== 'object') {
      res.status(400).json({ error: 'Invalid mutation payload' });
      return;
    }
    runMutation(payload);
    res.json({ ok: true, state: workspaceState });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SARA Online Store server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
