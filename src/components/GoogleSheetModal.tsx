import React, { useState } from 'react';
import {
  GoogleSheetsAuthError,
  createNewSpreadsheet,
  extractSpreadsheetId,
  fetchSpreadsheetMeta,
  readInvoiceDataFromSheet,
  syncAllDataAndReportsToSheet,
} from '../lib/googleSheets';
import type { InvoiceRow } from '../types/invoice';

interface GoogleSheetModalProps {
  open: boolean;
  onClose: () => void;
  accessToken: string | null;
  spreadsheetId: string;
  spreadsheetTitle: string;
  rows: InvoiceRow[];
  defaultSalesExec: string;
  onRequireReauth: () => Promise<string | null>;
  onConnected: (
    spreadsheetId: string,
    spreadsheetTitle: string,
    loadedRows?: InvoiceRow[],
    syncedVersion?: number
  ) => void;
  currentVersion: number;
  onDisconnect: () => void;
  onToast: (msg: string) => void;
}

interface PendingExistingSheet {
  spreadsheetId: string;
  title: string;
  sheetRowCount: number;
  sheetRows: InvoiceRow[];
}

export const GoogleSheetModal: React.FC<GoogleSheetModalProps> = ({
  open,
  onClose,
  accessToken,
  spreadsheetId,
  spreadsheetTitle,
  rows,
  defaultSalesExec,
  onRequireReauth,
  onConnected,
  currentVersion,
  onDisconnect,
  onToast,
}) => {
  const [sheetInput, setSheetInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingExistingSheet | null>(null);

  if (!open) return null;

  const ensureToken = async (): Promise<string | null> => {
    if (accessToken) return accessToken;
    return await onRequireReauth();
  };

  const handleCreateNewSheet = async () => {
    setErrorText('');
    setBusy(true);
    try {
      const token = await ensureToken();
      if (!token) {
        setErrorText('Please sign in with Google first to connect Google Sheets.');
        setBusy(false);
        return;
      }
      const created = await createNewSpreadsheet(
        token,
        'SARA Online Store - Invoice & Reporting'
      );
      await syncAllDataAndReportsToSheet(token, created.spreadsheetId, rows);
      onConnected(created.spreadsheetId, created.title, undefined, currentVersion);
      onToast(`Created & auto-connected Google Sheet: ${created.title}`);
      onClose();
    } catch (err) {
      if (err instanceof GoogleSheetsAuthError) {
        setErrorText(err.message);
      } else {
        setErrorText(err instanceof Error ? err.message : 'Failed to create Google Sheet.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleInspectExistingSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    const parsedId = extractSpreadsheetId(sheetInput);
    if (!parsedId) {
      setErrorText('Please paste a valid Google Sheet URL or Spreadsheet ID.');
      return;
    }
    setBusy(true);
    try {
      const token = await ensureToken();
      if (!token) {
        setErrorText('Please sign in with Google first.');
        setBusy(false);
        return;
      }
      const meta = await fetchSpreadsheetMeta(token, parsedId);
      const sheetRows = await readInvoiceDataFromSheet(
        token,
        meta.spreadsheetId,
        defaultSalesExec
      );
      setPendingConfirm({
        spreadsheetId: meta.spreadsheetId,
        title: meta.title,
        sheetRowCount: sheetRows.length,
        sheetRows,
      });
    } catch (err) {
      if (err instanceof GoogleSheetsAuthError) {
        setErrorText(err.message);
      } else {
        setErrorText(err instanceof Error ? err.message : 'Unable to open Google Sheet.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmUseSheetData = async () => {
    if (!pendingConfirm) return;
    setBusy(true);
    setErrorText('');
    try {
      const token = await ensureToken();
      if (!token) return;
      await syncAllDataAndReportsToSheet(token, pendingConfirm.spreadsheetId, pendingConfirm.sheetRows);
      onConnected(
        pendingConfirm.spreadsheetId,
        pendingConfirm.title,
        pendingConfirm.sheetRows,
        currentVersion + 1
      );
      onToast(
        `Loaded ${pendingConfirm.sheetRows.length} rows from "${pendingConfirm.title}" with Auto-Save enabled.`
      );
      setPendingConfirm(null);
      setSheetInput('');
      onClose();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Failed to connect Google Sheet.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPushAppData = async () => {
    if (!pendingConfirm) return;
    setBusy(true);
    setErrorText('');
    try {
      const token = await ensureToken();
      if (!token) return;
      await syncAllDataAndReportsToSheet(token, pendingConfirm.spreadsheetId, rows);
      onConnected(pendingConfirm.spreadsheetId, pendingConfirm.title, undefined, currentVersion);
      onToast(
        `Saved app data & all reports to "${pendingConfirm.title}" with Auto-Save enabled.`
      );
      setPendingConfirm(null);
      setSheetInput('');
      onClose();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Failed to update Google Sheet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-box wide-modal">
        <h3>Google Sheets Auto-Save Connection</h3>
        <p style={{ marginBottom: '12px' }}>
          All changes to the <b>Invoice Data Page</b>, <b>Customer Invoices</b>, and all{' '}
          <b>8 Reporting tabs</b> automatically save to your connected Google Sheet in real time.
        </p>

        {errorText ? (
          <div
            style={{
              background: '#fee2e2',
              color: '#b91c1c',
              padding: '8px 12px',
              borderRadius: '8px',
              fontSize: '12.5px',
              fontWeight: 600,
              marginBottom: '12px',
            }}
          >
            {errorText}
          </div>
        ) : null}

        {!accessToken ? (
          <div
            style={{
              background: '#fef3c7',
              border: '1px solid #f59e0b',
              padding: '12px',
              borderRadius: '8px',
              marginBottom: '14px',
              fontSize: '12.5px',
              color: '#78350f',
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: '8px' }}>
              Sign in with Google to authorize Google Sheets Auto-Save:
            </div>
            <button
              type="button"
              className="gsi-material-button"
              onClick={async () => {
                await onRequireReauth();
              }}
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: 'block' }}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">Sign in with Google</span>
              </div>
            </button>
          </div>
        ) : null}

        {spreadsheetId ? (
          <div
            style={{
              background: accessToken ? '#f0fdf4' : '#fffbeb',
              border: accessToken ? '1px solid #86efac' : '1px solid #fcd34d',
              borderRadius: '8px',
              padding: '12px',
              marginBottom: '14px',
              fontSize: '13px',
            }}
          >
            <div
              style={{
                fontWeight: 700,
                color: accessToken ? '#166534' : '#92400e',
                marginBottom: '4px',
              }}
            >
              {accessToken ? 'Auto-Sync Active: ' : 'Sheet Linked (Authorization Needed): '}
              {spreadsheetTitle || spreadsheetId}
            </div>
            <div style={{ fontSize: '12px', color: '#334155', marginBottom: '8px' }}>
              {accessToken
                ? 'Auto-Save is active for Invoice Data, Customer Invoices, and all 8 Reports tabs.'
                : 'Sign in with Google above to activate live Auto-Save to this Google Sheet in this browser session.'}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {accessToken ? (
                <button
                  type="button"
                  className="btn btn-info"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setErrorText('');
                    try {
                      await syncAllDataAndReportsToSheet(accessToken, spreadsheetId, rows);
                      onConnected(spreadsheetId, spreadsheetTitle, undefined, currentVersion);
                      onToast('Synced all Invoice Data & 8 Reports to Google Sheet!');
                    } catch (err) {
                      setErrorText(
                        err instanceof Error ? err.message : 'Failed to sync Google Sheet.'
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? 'Syncing...' : 'Sync Now'}
                </button>
              ) : null}
              <a
                href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-success"
                style={{ textDecoration: 'none' }}
              >
                Open in Google Sheets
              </a>
              <button
                type="button"
                className="btn btn-danger"
                style={{ padding: '8px 12px', fontSize: '12.5px' }}
                onClick={() => {
                  onDisconnect();
                  onToast('Disconnected Google Sheet.');
                }}
              >
                Disconnect Sheet
              </button>
            </div>
          </div>
        ) : null}

        {pendingConfirm ? (
          <div
            style={{
              background: '#eff6ff',
              border: '1.5px solid #3b82f6',
              borderRadius: '8px',
              padding: '14px',
              marginBottom: '12px',
            }}
          >
            <div style={{ fontWeight: 800, color: '#0c1f3f', marginBottom: '6px' }}>
              Confirm Google Sheet Connection: &ldquo;{pendingConfirm.title}&rdquo;
            </div>
            <p style={{ fontSize: '12.5px', marginBottom: '10px', color: '#1e293b' }}>
              {pendingConfirm.sheetRowCount > 0
                ? `Found ${pendingConfirm.sheetRowCount} existing row(s) in this Google Sheet and ${rows.length} row(s) currently in the app. Connecting enables automatic updates to all tabs whenever data changes.`
                : `This Google Sheet is currently empty. Connecting will write all ${rows.length} app row(s) and 8 report tabs and enable automatic updates.`}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {pendingConfirm.sheetRowCount > 0 ? (
                <button
                  type="button"
                  className="btn btn-info"
                  disabled={busy}
                  onClick={handleConfirmUseSheetData}
                >
                  Load {pendingConfirm.sheetRowCount} Sheet Row(s) &amp; Enable Auto-Save
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-success"
                disabled={busy}
                onClick={handleConfirmPushAppData}
              >
                Save App Data ({rows.length} rows) &amp; Enable Auto-Save
              </button>
              <button
                type="button"
                className="btn btn-warn"
                disabled={busy}
                onClick={() => setPendingConfirm(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ marginBottom: '14px' }}>
              <button
                type="button"
                className="btn btn-success"
                style={{ width: '100%', justifyContent: 'center', padding: '10px 14px' }}
                disabled={busy}
                onClick={handleCreateNewSheet}
              >
                {busy
                  ? 'Connecting Google Sheet...'
                  : '+ Create & Auto-Connect New Google Sheet'}
              </button>
            </div>

            <form onSubmit={handleInspectExistingSheet}>
              <div className="form-group">
                <label>Or Connect an Existing Google Sheet (Paste URL or Spreadsheet ID)</label>
                <input
                  type="text"
                  value={sheetInput}
                  onChange={(e) => setSheetInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                />
              </div>
              <div className="modal-btns">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Checking...' : 'Connect Existing Sheet'}
                </button>
                <button type="button" className="btn btn-warn" onClick={onClose}>
                  Close
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
