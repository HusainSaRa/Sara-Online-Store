const SARA_SYNC_PROTOCOL = 'sara-sheet-v1';
const SARA_SYNC_TABS = [
  'Invoice Data', 'Customer Invoices', '1_Customer_Wise_Report', '2_Year_Wise_Report',
  '3_Country_Wise_Report', '4_HDPOS_Invoice_Report', '5_Year_Comparison_Report',
  '6_Source_Report', '7_Customer_Type_Report', '8_Shipping_Type_Report',
];

function saraSyncJson(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function saraSyncSign(message, key) {
  const bytes = Utilities.computeHmacSha256Signature(message, key, Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function saraSyncConfig() {
  const properties = PropertiesService.getScriptProperties();
  return {
    properties,
    key: (properties.getProperty('SARA_SHEET_SYNC_KEY') || '').trim(),
    spreadsheetId: (properties.getProperty('SARA_SYNC_SPREADSHEET_ID') || '').trim(),
  };
}

function doGet(event) {
  const challenge = event && event.parameter && event.parameter.saraSyncChallenge;
  const config = saraSyncConfig();
  if (!/^[a-f0-9-]{36}$/.test(challenge || '') || config.key.length < 32 || !config.spreadsheetId) {
    return saraSyncJson({ ok: false });
  }
  const proof = saraSyncSign(`${SARA_SYNC_PROTOCOL}|ready|${challenge}|${config.spreadsheetId}`, config.key);
  return saraSyncJson({ protocol: SARA_SYNC_PROTOCOL, proof });
}

function saraSyncValidSignature(signature, expected) {
  if (typeof signature !== 'string' || signature.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= signature.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function saraSyncValidTabs(tabs) {
  return Array.isArray(tabs) && tabs.length === SARA_SYNC_TABS.length && tabs.every((tab, index) =>
    tab && tab.title === SARA_SYNC_TABS[index] && Array.isArray(tab.values) && tab.values.length > 0 &&
    tab.values.every(row => Array.isArray(row) && row.length <= 26 &&
      row.every(cell => typeof cell === 'string' || typeof cell === 'number'))
  );
}

function saraSyncWriteTab(spreadsheet, tab) {
  const sheet = spreadsheet.getSheetByName(tab.title) || spreadsheet.insertSheet(tab.title);
  const rowCount = tab.values.length;
  const width = tab.values.reduce((max, row) => Math.max(max, row.length), 1);
  const previousRowCount = sheet.getLastRow();
  const previousWidth = Math.min(26, sheet.getLastColumn());

  if (rowCount > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), rowCount - sheet.getMaxRows());
  if (width > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());

  const values = tab.values.map(row => Array.from({ length: width }, (_, index) => {
    const cell = row[index] ?? '';
    return typeof cell === 'string' && cell.startsWith('=') ? `'${cell}` : cell;
  }));
  sheet.getRange(1, 1, rowCount, width).setValues(values);

  if (previousRowCount > rowCount && previousWidth > 0) {
    sheet.getRange(rowCount + 1, 1, previousRowCount - rowCount, previousWidth).clearContent();
  }
  if (previousWidth > width && previousRowCount > 0) {
    sheet.getRange(1, width + 1, Math.min(previousRowCount, rowCount), previousWidth - width).clearContent();
  }
}

function doPost(event) {
  try {
    const config = saraSyncConfig();
    const envelope = JSON.parse(event.postData.contents);
    if (config.key.length < 32 || !config.spreadsheetId || typeof envelope.payload !== 'string' ||
        !saraSyncValidSignature(envelope.signature, saraSyncSign(envelope.payload, config.key))) {
      return saraSyncJson({ ok: false });
    }

    const payload = JSON.parse(envelope.payload);
    if (payload.protocol !== SARA_SYNC_PROTOCOL || payload.spreadsheetId !== config.spreadsheetId ||
        !Number.isSafeInteger(payload.version) || payload.version < 1 ||
        !Number.isSafeInteger(payload.issuedAt) || Math.abs(Date.now() - payload.issuedAt) > 300000 ||
        !saraSyncValidTabs(payload.tabs)) {
      return saraSyncJson({ ok: false });
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) return saraSyncJson({ ok: false });
    try {
      const versionKey = `SARA_LAST_SYNCED_VERSION_${config.spreadsheetId}`;
      const lastVersion = Number(config.properties.getProperty(versionKey)) || 0;
      if (payload.version > lastVersion) {
        const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
        payload.tabs.forEach(tab => saraSyncWriteTab(spreadsheet, tab));
        SpreadsheetApp.flush();
        config.properties.setProperty(versionKey, String(payload.version));
      }
      return saraSyncJson({ ok: true, version: payload.version });
    } finally {
      lock.releaseLock();
    }
  } catch {
    return saraSyncJson({ ok: false });
  }
}
