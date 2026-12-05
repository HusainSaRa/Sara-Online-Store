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

export default function App() {
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTabKey>('data');
  const [toastMsg, setToastMsg] = useState('');
  const [sheetModalOpen, setSheetModalOpen] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const sheetSyncTimerRef = useRef<number | null>(null);
  const isSyncingSheetRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 3200);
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

  const handleGoogleAuthorizeForSheets = useCallback(async (): Promise<string | null> => {
    try {
      const result = await googleSignIn();
      if (result) {
        setGoogleAccessToken(result.accessToken);
        return result.accessToken;
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google authorization failed.');
    }
    return null;
  }, [showToast]);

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

  // Automatic background Google Sheets save whenever workspace state changes
  useEffect(() => {
    if (!sessionToken) return;
    if (!state.spreadsheetId) return;
    const token = googleAccessToken || getAccessToken();
    if (!token) return;
    if (state.version === 0 || state.version <= state.lastSheetSyncedVersion) return;

    if (sheetSyncTimerRef.current) {
      window.clearTimeout(sheetSyncTimerRef.current);
    }

    const targetVersion = state.version;
    const targetSheetId = state.spreadsheetId;
    const snapshotRows = state.rows;

    sheetSyncTimerRef.current = window.setTimeout(async () => {
      if (isSyncingSheetRef.current) return;
      isSyncingSheetRef.current = true;
      try {
        await syncAllDataAndReportsToSheet(token, targetSheetId, snapshotRows);
        markSheetSynced(targetVersion);
      } catch (err) {
        if (err instanceof GoogleSheetsAuthError) {
          clearAccessToken();
          setGoogleAccessToken(null);
          showToast('Google Sheets session expired. Click Google Sheet to re-authorize.');
        } else {
          console.error('Google Sheets auto-save error:', err);
        }
      } finally {
        isSyncingSheetRef.current = false;
      }
    }, 1200);

    return () => {
      if (sheetSyncTimerRef.current) {
        window.clearTimeout(sheetSyncTimerRef.current);
      }
    };
  }, [
    sessionToken,
    googleAccessToken,
    state.spreadsheetId,
    state.version,
    state.lastSheetSyncedVersion,
    state.rows,
    markSheetSynced,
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
          <button
            type="button"
            className={`nav-btn sheets-btn ${state.spreadsheetId ? '' : 'needs-setup'}`}
            onClick={() => setSheetModalOpen(true)}
          >
            {state.spreadsheetId ? 'Google Sheet' : 'Connect Google Sheet'}
          </button>
          <button type="button" className="nav-btn logout" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </div>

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
        open={sheetModalOpen}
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
