import { useCallback, useEffect, useRef, useState } from 'react';
import type { InvoiceRow, WorkspaceState } from '../types/invoice';

const INITIAL_STATE: WorkspaceState = {
  version: 0,
  rows: [],
  defaultSalesExec: '',
  spreadsheetId: '',
  spreadsheetTitle: '',
  lastSheetSyncedVersion: 0,
  logoDataUrl: '',
  logoLocked: false,
  qrDataUrl: '',
  qrLocked: false,
  loginWallpaper: '',
  updatedAt: '',
};

export function useLiveWorkspace(sessionToken: string | null, onToast: (msg: string) => void) {
  const [state, setState] = useState<WorkspaceState>(INITIAL_STATE);
  const [wsConnected, setWsConnected] = useState(false);
  const [httpReady, setHttpReady] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectedRef = useRef(false);
  const wsEverConnectedRef = useRef(false);
  const sessionTokenRef = useRef<string | null>(sessionToken);
  sessionTokenRef.current = sessionToken;

  const stateRef = useRef<WorkspaceState>(INITIAL_STATE);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const inFlightHttpRef = useRef(0);
  const debounceTimersRef = useRef<Map<string, number>>(new Map());
  const pendingPatchesRef = useRef<Map<string, Partial<InvoiceRow>>>(new Map());

  const commitLocalState = useCallback((updater: (prev: WorkspaceState) => WorkspaceState) => {
    setState((prev) => {
      const next = updater(prev);
      stateRef.current = next;
      return next;
    });
  }, []);

  const sendMutation = useCallback(
    (payload: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && wsConnectedRef.current) {
        ws.send(JSON.stringify(payload));
        return;
      }

      const token = sessionTokenRef.current;
      if (!token) return;

      inFlightHttpRef.current += 1;
      fetch('/api/mutate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })
        .then(async (res) => {
          if (res.status === 401) {
            onToast('Session expired. Please login again.');
            return;
          }
          if (!res.ok) return;
          const data = (await res.json()) as { ok?: boolean; state?: WorkspaceState };
          if (
            data.ok &&
            data.state &&
            inFlightHttpRef.current <= 1 &&
            pendingPatchesRef.current.size === 0
          ) {
            commitLocalState(() => data.state!);
          }
        })
        .catch((err) => {
          console.error('Live HTTP sync mutation error:', err);
        })
        .finally(() => {
          inFlightHttpRef.current = Math.max(0, inFlightHttpRef.current - 1);
        });
    },
    [commitLocalState, onToast]
  );

  useEffect(() => {
    if (!sessionToken) {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      wsConnectedRef.current = false;
      wsEverConnectedRef.current = false;
      setWsConnected(false);
      setHttpReady(false);
      return;
    }

    let cancelled = false;

    const fetchStateHttp = async (incremental: boolean) => {
      if (cancelled) return;
      if (
        incremental &&
        (wsConnectedRef.current ||
          inFlightHttpRef.current > 0 ||
          pendingPatchesRef.current.size > 0 ||
          debounceTimersRef.current.size > 0)
      ) {
        return;
      }
      try {
        const sinceQuery =
          incremental && stateRef.current.version > 0
            ? `?sinceVersion=${stateRef.current.version}`
            : '';
        const res = await fetch(`/api/state${sinceQuery}`, {
          headers: {
            Authorization: `Bearer ${sessionToken}`,
          },
        });
        if (res.status === 401) {
          onToast('Session expired. Please login again.');
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as WorkspaceState & { unchanged?: boolean };
        if (cancelled) return;
        setHttpReady(true);
        if (data.unchanged) {
          commitLocalState((prev) =>
            data.version === prev.version && data.sheetSyncStatus !== prev.sheetSyncStatus
              ? { ...prev, sheetSyncStatus: data.sheetSyncStatus }
              : prev
          );
          return;
        }
        if (Array.isArray(data.rows)) {
          commitLocalState((prev) => {
            if (incremental && data.version < prev.version) return prev;
            return data;
          });
        }
      } catch {
        // ignore transient network glitches during background polling
      }
    };

    // Immediately hydrate state via HTTP so both Node and Netlify load immediately
    fetchStateHttp(false);

    const pollIntervalId = window.setInterval(() => {
      fetchStateHttp(true);
    }, 2500);

    const connectWs = () => {
      if (cancelled || !sessionToken) return;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        ws.send(JSON.stringify({ type: 'auth', idToken: sessionToken }));
        reconnectAttemptRef.current = 0;
        wsConnectedRef.current = true;
        wsEverConnectedRef.current = true;
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          const type = String(msg.type || '');

          if (type === 'state:sync' && msg.state) {
            const nextState = msg.state as WorkspaceState;
            commitLocalState(() => nextState);
            setHttpReady(true);
          } else if (type === 'row:inserted' && msg.row) {
            const newRow = msg.row as InvoiceRow;
            const insertAt = typeof msg.index === 'number' ? msg.index : undefined;
            const version = Number(msg.version) || stateRef.current.version;
            const updatedAt = String(msg.updatedAt || '');
            commitLocalState((prev) => {
              if (prev.rows.some((r) => r.id === newRow.id)) {
                return { ...prev, version: Math.max(prev.version, version), updatedAt };
              }
              const nextRows = [...prev.rows];
              const idx =
                insertAt !== undefined
                  ? Math.max(0, Math.min(insertAt, nextRows.length))
                  : nextRows.length;
              nextRows.splice(idx, 0, newRow);
              return {
                ...prev,
                rows: nextRows,
                version: Math.max(prev.version, version),
                updatedAt,
              };
            });
          } else if (type === 'row:updated' && msg.row) {
            const updatedRow = msg.row as InvoiceRow;
            const version = Number(msg.version) || stateRef.current.version;
            const updatedAt = String(msg.updatedAt || '');
            commitLocalState((prev) => ({
              ...prev,
              rows: prev.rows.map((r) => (r.id === updatedRow.id ? updatedRow : r)),
              version: Math.max(prev.version, version),
              updatedAt,
            }));
          } else if (type === 'rows:patched' && Array.isArray(msg.rows)) {
            const patchedList = msg.rows as InvoiceRow[];
            const patchMap = new Map(patchedList.map((r) => [r.id, r]));
            const version = Number(msg.version) || stateRef.current.version;
            const updatedAt = String(msg.updatedAt || '');
            commitLocalState((prev) => ({
              ...prev,
              rows: prev.rows.map((r) => patchMap.get(r.id) || r),
              version: Math.max(prev.version, version),
              updatedAt,
            }));
          } else if (type === 'row:deleted' && msg.rowId) {
            const rowId = String(msg.rowId);
            const version = Number(msg.version) || stateRef.current.version;
            const updatedAt = String(msg.updatedAt || '');
            commitLocalState((prev) => ({
              ...prev,
              rows: prev.rows.filter((r) => r.id !== rowId),
              version: Math.max(prev.version, version),
              updatedAt,
            }));
          } else if (type === 'config:updated') {
            commitLocalState((prev) => ({
              ...prev,
              defaultSalesExec:
                typeof msg.defaultSalesExec === 'string'
                  ? msg.defaultSalesExec
                  : prev.defaultSalesExec,
              spreadsheetId:
                typeof msg.spreadsheetId === 'string' ? msg.spreadsheetId : prev.spreadsheetId,
              spreadsheetTitle:
                typeof msg.spreadsheetTitle === 'string'
                  ? msg.spreadsheetTitle
                  : prev.spreadsheetTitle,
              lastSheetSyncedVersion:
                typeof msg.lastSheetSyncedVersion === 'number'
                  ? msg.lastSheetSyncedVersion
                  : prev.lastSheetSyncedVersion,
              logoDataUrl:
                typeof msg.logoDataUrl === 'string' ? msg.logoDataUrl : prev.logoDataUrl,
              logoLocked:
                typeof msg.logoLocked === 'boolean' ? msg.logoLocked : prev.logoLocked,
              qrDataUrl: typeof msg.qrDataUrl === 'string' ? msg.qrDataUrl : prev.qrDataUrl,
              qrLocked: typeof msg.qrLocked === 'boolean' ? msg.qrLocked : prev.qrLocked,
              loginWallpaper:
                typeof msg.loginWallpaper === 'string'
                  ? msg.loginWallpaper
                  : prev.loginWallpaper,
              version:
                typeof msg.version === 'number'
                  ? Math.max(prev.version, msg.version)
                  : prev.version,
              updatedAt: String(msg.updatedAt || prev.updatedAt),
            }));
          } else if (type === 'ack') {
            const version = Number(msg.version) || 0;
            if (version > stateRef.current.version) {
              commitLocalState((prev) => ({
                ...prev,
                version: Math.max(prev.version, version),
              }));
            }
          } else if (type === 'auth:error') {
            onToast('Session expired. Please login again.');
          }
        } catch (err) {
          console.error('Failed to handle WS message:', err);
        }
      };

      ws.onclose = () => {
        wsConnectedRef.current = false;
        setWsConnected(false);
        if (cancelled) return;
        // On serverless hosts (e.g. Netlify) without WebSockets, fall back cleanly to HTTP polling
        if (!wsEverConnectedRef.current && reconnectAttemptRef.current >= 1) {
          return;
        }
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current = Math.min(attempt + 1, 5);
        const delay = Math.min(1000 * Math.pow(2, attempt), 15000);
        reconnectTimerRef.current = window.setTimeout(connectWs, delay);
      };
    };

    connectWs();

    return () => {
      cancelled = true;
      window.clearInterval(pollIntervalId);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [sessionToken, commitLocalState, onToast]);

  const insertRow = useCallback(
    (row: InvoiceRow, index?: number) => {
      commitLocalState((prev) => {
        const nextRows = [...prev.rows];
        const idx =
          index !== undefined ? Math.max(0, Math.min(index, nextRows.length)) : nextRows.length;
        nextRows.splice(idx, 0, row);
        return { ...prev, rows: nextRows, version: prev.version + 1 };
      });
      sendMutation({ type: 'row:insert', row, index });
    },
    [commitLocalState, sendMutation]
  );

  const insertManyRows = useCallback(
    (rows: InvoiceRow[], index: number, replaceIndex = -1) => {
      commitLocalState((prev) => {
        const nextRows = [...prev.rows];
        if (replaceIndex >= 0 && replaceIndex < nextRows.length) {
          nextRows.splice(replaceIndex, 1, ...rows);
        } else {
          const clampedIdx = Math.max(0, Math.min(index, nextRows.length));
          nextRows.splice(clampedIdx, 0, ...rows);
        }
        return { ...prev, rows: nextRows, version: prev.version + 1 };
      });
      sendMutation({ type: 'rows:insert-many', rows, index, replaceIndex });
    },
    [commitLocalState, sendMutation]
  );

  const updateRow = useCallback(
    (rowId: string, patch: Partial<InvoiceRow>, immediate = false) => {
      commitLocalState((prev) => ({
        ...prev,
        rows: prev.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
        version: prev.version + 1,
      }));

      const prevPatch = pendingPatchesRef.current.get(rowId) || {};
      const mergedPatch = { ...prevPatch, ...patch };
      pendingPatchesRef.current.set(rowId, mergedPatch);

      const existingTimer = debounceTimersRef.current.get(rowId);
      if (existingTimer) window.clearTimeout(existingTimer);

      const flush = () => {
        debounceTimersRef.current.delete(rowId);
        const toSend = pendingPatchesRef.current.get(rowId);
        pendingPatchesRef.current.delete(rowId);
        if (toSend) {
          sendMutation({ type: 'row:update', rowId, patch: toSend });
        }
      };

      if (immediate) {
        flush();
      } else {
        const t = window.setTimeout(flush, 180);
        debounceTimersRef.current.set(rowId, t);
      }
    },
    [commitLocalState, sendMutation]
  );

  const batchPatchRows = useCallback(
    (patches: Array<{ rowId: string; patch: Partial<InvoiceRow> }>) => {
      if (patches.length === 0) return;
      const map = new Map(patches.map((p) => [p.rowId, p.patch]));
      commitLocalState((prev) => ({
        ...prev,
        rows: prev.rows.map((r) => {
          const p = map.get(r.id);
          return p ? { ...r, ...p } : r;
        }),
        version: prev.version + 1,
      }));
      sendMutation({ type: 'rows:batch-patch', patches });
    },
    [commitLocalState, sendMutation]
  );

  const deleteRow = useCallback(
    (rowId: string) => {
      commitLocalState((prev) => ({
        ...prev,
        rows: prev.rows.filter((r) => r.id !== rowId),
        version: prev.version + 1,
      }));
      sendMutation({ type: 'row:delete', rowId });
    },
    [commitLocalState, sendMutation]
  );

  const replaceAllRows = useCallback(
    (rows: InvoiceRow[]) => {
      commitLocalState((prev) => ({
        ...prev,
        rows,
        version: prev.version + 1,
      }));
      sendMutation({ type: 'rows:replace', rows });
    },
    [commitLocalState, sendMutation]
  );

  const updateConfig = useCallback(
    (cfg: {
      defaultSalesExec?: string;
      spreadsheetId?: string;
      spreadsheetTitle?: string;
      lastSheetSyncedVersion?: number;
      logoDataUrl?: string;
      logoLocked?: boolean;
      qrDataUrl?: string;
      qrLocked?: boolean;
      loginWallpaper?: string;
    }) => {
      commitLocalState((prev) => ({
        ...prev,
        ...cfg,
      }));
      sendMutation({ type: 'config:update', ...cfg });
    },
    [commitLocalState, sendMutation]
  );

  const markSheetSynced = useCallback(
    (version: number) => {
      commitLocalState((prev) => ({
        ...prev,
        lastSheetSyncedVersion: Math.max(prev.lastSheetSyncedVersion, version),
      }));
      sendMutation({ type: 'sheet:synced', version });
    },
    [commitLocalState, sendMutation]
  );

  return {
    state,
    wsConnected,
    syncReady: wsConnected || httpReady,
    insertRow,
    insertManyRows,
    updateRow,
    batchPatchRows,
    deleteRow,
    replaceAllRows,
    updateConfig,
    markSheetSynced,
  };
}
