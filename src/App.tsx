import { useCallback, useEffect, useRef, useState } from 'react';
import { CustomerInvoicePage } from './components/CustomerInvoicePage';
import { GoogleSheetModal } from './components/GoogleSheetModal';
import { InvoiceDataPage } from './components/InvoiceDataPage';
import { LoginScreen } from './components/LoginScreen';
import { ReportingPage } from './components/ReportingPage';
import { useLiveWorkspace } from './hooks/useLiveWorkspace';
import {
  clearAccessToken,
  firebaseLogout,
  getAccessToken,
  googleSignIn,
  initAuth,
} from './lib/firebaseAuth';
import { GoogleSheetsAuthError, syncAllDataAndReportsToSheet } from './lib/googleSheets';
import type { InvoiceRow, MainTabKey } from './types/invoice';
import type { SheetSyncStatus } from '../shared/sheetSyncStatus';

const SHEET_STATUS_LABELS: Record<SheetSyncStatus, string> = {
  preview: 'Google Sheet · Preview only',
  'setup-required': 'Google Sheet · Setup required',
  'waiting-for-entry': 'Google Sheet · Waiting for an entry',
  pending: 'Google Sheet · Sync pending',
  retrying: 'Google Sheet · Retrying',
  synced: 'Google Sheet · Synced',
};

export default function App() {
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTabKey>('data');
  const [toastMsg, setToastMsg] = useState('');
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [authorizingSheets, setAuthorizingSheets] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const sheetSyncTimerRef = useRef<number | null>(null);
  const isSyncingSheetRef = useRef(false);
  const resyncQueuedRef = useRef(false);
  const lastAuthNoticeRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 3500);
  }, []);

  useEffect(() => {
    const unsub = initAuth(
      (_user, token) => {
        setGoogleAccessToken(token);
      },
      () => {
        setGoogleAccessToken(null);
      }
    );
    return () => unsub();
  }, []);

  const {
    state,
    insertRow,
    insertManyRows,
    updateRow,
    batchPatchRows,
    deleteRow,
    replaceAllRows,
    updateConfig,
    markSheetSynced,
  } = useLiveWorkspace(sessionToken, showToast);
  const { sheetSyncStatus } = state;

  const latestSyncRef = useRef({
    sessionToken,
    googleAccessToken,
    sheetSyncStatus,
    spreadsheetId: state.spreadsheetId,
    version: state.version,
    lastSheetSyncedVersion: state.lastSheetSyncedVersion,
    rows: state.rows,
  });
  latestSyncRef.current = {
    sessionToken,
    googleAccessToken,
    sheetSyncStatus,
    spreadsheetId: state.spreadsheetId,
    version: state.version,
    lastSheetSyncedVersion: state.lastSheetSyncedVersion,
    rows: state.rows,
  };

  const executeSheetSync = useCallback(
    async (overrideToken?: string, force = false) => {
      const snap = latestSyncRef.current;
      const token = overrideToken || snap.googleAccessToken || getAccessToken();
      if (snap.sheetSyncStatus || !snap.sessionToken || !snap.spreadsheetId || !token) return;
      if (!force && (snap.version === 0 || snap.version <= snap.lastSheetSyncedVersion)) return;

      if (isSyncingSheetRef.current) {
        resyncQueuedRef.current = true;
        return;
      }

      isSyncingSheetRef.current = true;
      resyncQueuedRef.current = false;
      const targetVersion = snap.version;
      const targetSheetId = snap.spreadsheetId;
      const snapshotRows = snap.rows;

      try {
        await syncAllDataAndReportsToSheet(token, targetSheetId, snapshotRows);
        markSheetSynced(targetVersion);
      } catch (err) {
        if (err instanceof GoogleSheetsAuthError) {
          clearAccessToken();
          setGoogleAccessToken(null);
          showToast('Google Sheets session expired. Click Authorize Google Sheet to reconnect.');
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to sync to Google Sheets.';
          console.error('Google Sheets auto-save error:', err);
          showToast(`Google Sheet sync error: ${msg}`);
        }
      } finally {
        isSyncingSheetRef.current = false;
        const latest = latestSyncRef.current;
        if (
          resyncQueuedRef.current ||
          (latest.spreadsheetId &&
            (overrideToken || latest.googleAccessToken || getAccessToken()) &&
            latest.version > Math.max(latest.lastSheetSyncedVersion, targetVersion))
        ) {
          resyncQueuedRef.current = false;
          if (sheetSyncTimerRef.current) window.clearTimeout(sheetSyncTimerRef.current);
          sheetSyncTimerRef.current = window.setTimeout(() => {
            void executeSheetSync();
          }, 700);
        }
      }
    },
    [markSheetSynced, showToast]
  );

  const handleGoogleAuthorizeForSheets = useCallback(
    async (syncNow = false): Promise<string | null> => {
      setAuthorizingSheets(true);
      try {
        const result = await googleSignIn();
        if (result) {
          setGoogleAccessToken(result.accessToken);
          if (syncNow && latestSyncRef.current.spreadsheetId) {
            showToast('Google Sheet authorized! Syncing latest data...');
            void executeSheetSync(result.accessToken, true);
          }
          return result.accessToken;
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Google authorization failed.');
      } finally {
        setAuthorizingSheets(false);
      }
      return null;
    },
    [executeSheetSync, showToast]
  );

  // Automatic background Google Sheets save whenever workspace state changes
  useEffect(() => {
    if (sheetSyncStatus || !sessionToken || !state.spreadsheetId) return;
    if (state.version === 0 || state.version <= state.lastSheetSyncedVersion) return;

    const token = googleAccessToken || getAccessToken();
    if (!token) {
      const now = Date.now();
      if (now - lastAuthNoticeRef.current > 8000) {
        lastAuthNoticeRef.current = now;
        showToast(
          'Saved in app. Click "Authorize & Sync Now" to push changes to your Google Sheet.'
        );
      }
      return;
    }

    if (sheetSyncTimerRef.current) {
      window.clearTimeout(sheetSyncTimerRef.current);
    }

    sheetSyncTimerRef.current = window.setTimeout(() => {
      void executeSheetSync();
    }, 900);

    return () => {
      if (sheetSyncTimerRef.current) {
        window.clearTimeout(sheetSyncTimerRef.current);
      }
    };
  }, [
    sessionToken,
    sheetSyncStatus,
    googleAccessToken,
    state.spreadsheetId,
    state.version,
    state.lastSheetSyncedVersion,
    executeSheetSync,
    showToast,
  ]);

  const handleLogout = async () => {
    setSessionToken(null);
    setGoogleAccessToken(null);
    await firebaseLogout().catch(() => {});
  };

  if (!sessionToken) {
    return (
      <LoginScreen
        onLoginSuccess={(token) => {
          setSessionToken(token);
        }}
      />
    );
  }

  const sheetNeedsAuth = !sheetSyncStatus && Boolean(state.spreadsheetId && !googleAccessToken);

  return (
    <div className="app-shell">
      {toastMsg ? <div className="toast-notice">{toastMsg}</div> : null}

      <div className="top-banner">
        <div className="welcome-title">
          WELCOME TO <span>SARA ONLINE STORE</span> INVOICE AND REPORTING DEVELOPED BY{' '}
          <span>HUSAIN</span>
        </div>
        <div className="nav-tabs">
          <button
            type="button"
            className={`nav-btn ${activeTab === 'data' ? 'active' : ''}`}
            onClick={() => setActiveTab('data')}
          >
            1. INVOICE DATA PAGE
          </button>
          <button
            type="button"
            className={`nav-btn ${activeTab === 'invoice' ? 'active' : ''}`}
            onClick={() => setActiveTab('invoice')}
          >
            2. CUSTOMER INVOICE
          </button>
          <button
            type="button"
            className={`nav-btn ${activeTab === 'reporting' ? 'active' : ''}`}
            onClick={() => setActiveTab('reporting')}
          >
            3. REPORTING
          </button>
          {sheetSyncStatus ? (
            <span
              role="status"
              className={`nav-btn sheets-btn sheet-sync-status ${
                sheetSyncStatus === 'setup-required' || sheetSyncStatus === 'retrying' ? 'needs-setup' : ''
              }`}
            >
              {SHEET_STATUS_LABELS[sheetSyncStatus]}
            </span>
          ) : state.version > 0 ? (
            <button
              type="button"
              className={`nav-btn sheets-btn ${!state.spreadsheetId || sheetNeedsAuth ? 'needs-setup' : ''}`}
              onClick={() => setSheetModalOpen(true)}
            >
              {!state.spreadsheetId
                ? 'Connect Google Sheet'
                : sheetNeedsAuth
                  ? 'Authorize Google Sheet'
                  : 'Google Sheet (Auto-Sync ON)'}
            </button>
          ) : null}
          <button type="button" className="nav-btn logout" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

      {sheetSyncStatus === 'setup-required' || sheetSyncStatus === 'retrying' ? (
        <div className="sheet-sync-notice no-print">
          {sheetSyncStatus === 'setup-required'
            ? 'Invoices are saved in the store. Google Sheet sync needs a one-time Apps Script setup.'
            : 'Invoices are saved in the store. Google Sheet sync is pending and retries automatically.'}
        </div>
      ) : null}

      {sheetNeedsAuth ? (
        <div
          className="no-print"
          style={{
            background: '#fffbeb',
            borderBottom: '1px solid #fcd34d',
            color: '#92400e',
            padding: '7px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '12.5px',
            fontWeight: 600,
            flexWrap: 'wrap',
          }}
        >
          <span>
            Google Sheet &ldquo;{state.spreadsheetTitle || state.spreadsheetId}&rdquo; linked hai —
            auto-save chalu karne ke liye ek baar Google authorize karein.
          </span>
          <button
            type="button"
            className="btn btn-success"
            disabled={authorizingSheets}
            style={{ padding: '5px 12px', fontSize: '12px' }}
            onClick={() => {
              void handleGoogleAuthorizeForSheets(true);
            }}
          >
            {authorizingSheets ? 'Authorizing...' : 'Authorize & Sync Now'}
          </button>
        </div>
      ) : null}

      {activeTab === 'data' ? (
        <InvoiceDataPage
          rows={state.rows}
          defaultSalesExec={state.defaultSalesExec}
          onInsertRow={insertRow}
          onInsertManyRows={insertManyRows}
          onUpdateRow={updateRow}
          onBatchPatchRows={batchPatchRows}
          onDeleteRow={deleteRow}
          onReplaceAllRows={replaceAllRows}
          onUpdateDefaultExec={(execName) => updateConfig({ defaultSalesExec: execName })}
          onSelectOrderForInvoice={() => setActiveTab('invoice')}
          onToast={showToast}
        />
      ) : null}

      {activeTab === 'invoice' ? (
        <CustomerInvoicePage
          rows={state.rows}
          logoDataUrl={state.logoDataUrl}
          logoLocked={state.logoLocked}
          qrDataUrl={state.qrDataUrl}
          qrLocked={state.qrLocked}
          onLockLogo={(logoDataUrl) => updateConfig({ logoDataUrl, logoLocked: true })}
          onLockQr={(qrDataUrl) => updateConfig({ qrDataUrl, qrLocked: true })}
          onBatchPatchRows={batchPatchRows}
          onToast={showToast}
        />
      ) : null}

      {activeTab === 'reporting' ? (
        <ReportingPage rows={state.rows} onToast={showToast} />
      ) : null}

      <GoogleSheetModal
        open={!sheetSyncStatus && sheetModalOpen}
        onClose={() => setSheetModalOpen(false)}
        accessToken={googleAccessToken}
        spreadsheetId={state.spreadsheetId}
        spreadsheetTitle={state.spreadsheetTitle}
        rows={state.rows}
        defaultSalesExec={state.defaultSalesExec}
        currentVersion={state.version}
        onRequireReauth={handleGoogleAuthorizeForSheets}
        onConnected={(
          spreadsheetId: string,
          spreadsheetTitle: string,
          loadedRows?: InvoiceRow[],
          syncedVersion?: number
        ) => {
          if (loadedRows) {
            replaceAllRows(loadedRows);
          }
          updateConfig({
            spreadsheetId,
            spreadsheetTitle,
            lastSheetSyncedVersion: syncedVersion ?? state.version,
          });
        }}
        onDisconnect={() => {
          updateConfig({
            spreadsheetId: '',
            spreadsheetTitle: '',
            lastSheetSyncedVersion: 0,
          });
        }}
        onToast={showToast}
      />
    </div>
  );
}
