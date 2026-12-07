import type { InvoiceRow } from '../types/invoice';
import {
  INVOICE_CSV_HEADERS,
  formatExcelDateValue,
  mapCellsToObj,
  rowToSheetValues,
} from './invoiceUtils';
import {
  MONTH_NAMES,
  ORDERED_MONTH_KEYS,
  buildCountryWiseRows,
  buildCustomerInvoicesSummary,
  buildCustomerTypeAnalytics,
  buildCustomerWiseRows,
  buildHdposInvoiceWiseRows,
  buildShippingTypeRows,
  buildSourceReportRows,
  buildYearComparisonData,
  buildYearWiseRows,
  getAllAvailableYears,
} from './reportUtils';

export const SHEET_TAB_NAMES = {
  INVOICE_DATA: 'Invoice Data',
  CUSTOMER_INVOICES: 'Customer Invoices',
  REP_CUSTOMER: '1_Customer_Wise_Report',
  REP_YEAR: '2_Year_Wise_Report',
  REP_COUNTRY: '3_Country_Wise_Report',
  REP_HDPOS: '4_HDPOS_Invoice_Report',
  REP_COMPARE: '5_Year_Comparison_Report',
  REP_SOURCE: '6_Source_Report',
  REP_CUST_TYPE: '7_Customer_Type_Report',
  REP_SHIPPING: '8_Shipping_Type_Report',
} as const;

export const ALL_SHEET_TABS = Object.values(SHEET_TAB_NAMES);

export class GoogleSheetsAuthError extends Error {
  constructor(message = 'Google Sheets session expired. Please sign in with Google again.') {
    super(message);
    this.name = 'GoogleSheetsAuthError';
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) return urlMatch[1];
  return trimmed;
}

async function sheetsFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    throw new GoogleSheetsAuthError();
  }
  return res;
}

export async function fetchSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string
): Promise<{ spreadsheetId: string; title: string; sheetTitles: string[] }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const res = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}?fields=spreadsheetId,properties.title,sheets.properties.title`,
    accessToken
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Unable to access Google Sheet (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Google Sheet',
    sheetTitles: (data.sheets || [])
      .map((s) => s.properties?.title || '')
      .filter(Boolean),
  };
}

export async function createNewSpreadsheet(
  accessToken: string,
  title = 'SARA Online Store - Invoice & Reporting'
): Promise<{ spreadsheetId: string; title: string }> {
  const res = await sheetsFetch('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: ALL_SHEET_TABS.map((t) => ({ properties: { title: t } })),
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to create Google Sheet (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
  };
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || title,
  };
}

async function ensureAllTabsExist(
  accessToken: string,
  spreadsheetId: string
): Promise<string[]> {
  const meta = await fetchSpreadsheetMeta(accessToken, spreadsheetId);
  const existing = new Set(meta.sheetTitles);
  const missing = ALL_SHEET_TABS.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    const res = await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missing.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      }
    );
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Failed to add sheet tabs (${res.status}): ${errText}`);
    }
  }
  return [...meta.sheetTitles, ...missing];
}

export async function readInvoiceDataFromSheet(
  accessToken: string,
  spreadsheetId: string,
  defaultSalesExec = ''
): Promise<InvoiceRow[]> {
  const meta = await fetchSpreadsheetMeta(accessToken, spreadsheetId);
  const targetTab = meta.sheetTitles.includes(SHEET_TAB_NAMES.INVOICE_DATA)
    ? SHEET_TAB_NAMES.INVOICE_DATA
    : meta.sheetTitles[0];
  if (!targetTab) return [];

  const range = `'${targetTab.replace(/'/g, "''")}'!A1:Y`;
  const res = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    accessToken
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to read Google Sheet (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as { values?: unknown[][] };
  const aoa = data.values || [];
  if (aoa.length <= 1) return [];

  const headerCells = (aoa[0] || []).map((h) => String(h ?? '').trim().toUpperCase());
  const isMobileFirst = headerCells[0] !== 'ORDER ID';
  const detectedDateIdx = headerCells.findIndex(
    (h) => h.includes('DATE OF INVOICE') || h === 'DATE' || h.includes('INVOICE DATE')
  );
  const dateColIdx = detectedDateIdx >= 0 ? detectedDateIdx : 14;

  const parsedRows: InvoiceRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const rawRow = aoa[i];
    if (!rawRow || rawRow.every((v) => String(v ?? '').trim() === '')) continue;
    const cells = rawRow.map((v) => String(v ?? '').trim());
    if (cells.length >= 4) {
      const obj = mapCellsToObj(cells, isMobileFirst, parsedRows.length, defaultSalesExec);
      obj.dateOfInvoice = formatExcelDateValue(rawRow[dateColIdx]);
      parsedRows.push(obj);
    }
  }
  return parsedRows;
}

export function buildAllTabPayloads(rows: InvoiceRow[]): Array<{ range: string; values: Array<Array<string | number>> }> {
  // 1. Invoice Data
  const invoiceDataValues: Array<Array<string | number>> = [
    INVOICE_CSV_HEADERS,
    ...rows.map((r) => rowToSheetValues(r)),
  ];

  // 2. Customer Invoices Summary
  const invSummaries = buildCustomerInvoicesSummary(rows);
  const customerInvoicesValues: Array<Array<string | number>> = [
    [
      'ORDER ID',
      'DATE OF INVOICE',
      'HDPOS INVOICE NO',
      'CUSTOMER NAME',
      'MOBILE NUMBER',
      'COUNTRY',
      'PAYMENT MODE',
      'DELIVERY FROM',
      'SALES EXECUTIVE',
      'TOTAL QTY',
      'SUBTOTAL (EXCL VAT)',
      'DISCOUNT',
      'VAT 5%',
      'SHIPPING CHARGES',
      'GRAND TOTAL (AED)',
    ],
    ...invSummaries.map((s) => [
      s.orderId,
      s.dateOfInvoice,
      s.hdposInvoiceNumber,
      s.customerName,
      s.mobileNumber,
      s.customerCountry,
      s.paymentMode,
      s.delivery,
      s.salesExecutive,
      s.totalQty,
      s.subtotalExclVat,
      s.totalDiscount,
      s.totalVat,
      s.shippingCharges,
      s.grandTotal,
    ]),
  ];

  // 3. Report 1: Customer Wise
  const custRows = buildCustomerWiseRows(rows);
  let cQty = 0;
  let cBefore = 0;
  let cAmt = 0;
  let cInv = 0;
  custRows.forEach((r) => {
    cQty += r.qty;
    cBefore += r.beforeDiscPrice;
    cAmt += r.totalAmount;
    cInv += r.invCount;
  });
  const repCustValues: Array<Array<string | number>> = [
    [
      'Customer Name',
      'Month',
      'Year',
      'Total Qty Sold',
      'Price (Before Disc)',
      'Total Amount',
      'ASP',
      'Total Count of Invoice',
    ],
    ...custRows.map((r) => [
      r.customerName,
      r.monthLabel,
      r.year,
      r.qty,
      +r.beforeDiscPrice.toFixed(2),
      +r.totalAmount.toFixed(2),
      +r.asp.toFixed(2),
      r.invCount,
    ]),
    [
      'TOTAL',
      '',
      '',
      cQty,
      +cBefore.toFixed(2),
      +cAmt.toFixed(2),
      cQty > 0 ? +(cAmt / cQty).toFixed(2) : 0,
      cInv,
    ],
  ];

  // 4. Report 2: Year Wise (Monthly) across all available years
  const allYears = getAllAvailableYears(rows).reverse();
  const repYearValues: Array<Array<string | number>> = [
    [
      'Year',
      'Month',
      'Total Invoices',
      'Total Qty Sold',
      'Total Amount Before Shipping',
      'Shipping Charges',
      'Total Amount After Shipping',
      'ASP',
    ],
  ];
  allYears.forEach((yr) => {
    const mRows = buildYearWiseRows(rows, yr);
    let yInv = 0;
    let yQty = 0;
    let yBefore = 0;
    let yShip = 0;
    let yAfter = 0;
    mRows.forEach((m) => {
      yInv += m.invCount;
      yQty += m.qty;
      yBefore += m.beforeShip;
      yShip += m.shipChg;
      yAfter += m.afterShip;
      repYearValues.push([
        m.year,
        m.monthLabel,
        m.invCount,
        m.qty,
        +m.beforeShip.toFixed(2),
        +m.shipChg.toFixed(2),
        +m.afterShip.toFixed(2),
        +m.asp.toFixed(2),
      ]);
    });
    repYearValues.push([
      yr,
      'YEAR TOTAL',
      yInv,
      yQty,
      +yBefore.toFixed(2),
      +yShip.toFixed(2),
      +yAfter.toFixed(2),
      yQty > 0 ? +(yBefore / yQty).toFixed(2) : 0,
    ]);
  });

  // 5. Report 3: Country Wise
  const countryRows = buildCountryWiseRows(rows);
  let coInv = 0;
  let coQty = 0;
  let coAmt = 0;
  let coPct = 0;
  countryRows.forEach((c) => {
    coInv += c.invCount;
    coQty += c.qty;
    coAmt += c.amount;
    coPct += c.pct;
  });
  const repCountryValues: Array<Array<string | number>> = [
    ['Country', 'Total Invoices', 'Total Qty Sold', 'Total Amount', 'ASP', 'Amount Share (%)'],
    ...countryRows.map((c) => [
      c.country,
      c.invCount,
      c.qty,
      +c.amount.toFixed(2),
      +c.asp.toFixed(2),
      `${c.pct.toFixed(2)}%`,
    ]),
    [
      'TOTAL',
      coInv,
      coQty,
      +coAmt.toFixed(2),
      coQty > 0 ? +(coAmt / coQty).toFixed(2) : 0,
      `${coPct.toFixed(2)}%`,
    ],
  ];

  // 6. Report 4: HDPOS Invoice Wise
  const hdposRows = buildHdposInvoiceWiseRows(rows);
  let hQty = 0;
  let hAmt = 0;
  hdposRows.forEach((h) => {
    hQty += h.qty;
    hAmt += h.totalAmount;
  });
  const repHdposValues: Array<Array<string | number>> = [
    [
      'HDPOS Invoice Number',
      'Month',
      'Year',
      'Customer Name',
      'Total Qty Sold',
      'Total Amount',
      'ASP',
    ],
    ...hdposRows.map((h) => [
      h.invoiceNumber,
      h.monthLabel,
      h.year,
      h.customerName,
      h.qty,
      +h.totalAmount.toFixed(2),
      +h.asp.toFixed(2),
    ]),
    ['TOTAL', '', '', '', hQty, +hAmt.toFixed(2), hQty > 0 ? +(hAmt / hQty).toFixed(2) : 0],
  ];

  // 7. Report 5: Year Comparison
  const ascYears = getAllAvailableYears(rows);
  const compData = buildYearComparisonData(rows, ascYears);
  const compHeader: Array<string | number> = ['Month'];
  compData.years.forEach((yr) => {
    compHeader.push(`${yr} Qty Sold`, `${yr} Sales Amount`);
  });
  const hasDiff = compData.years.length >= 2;
  const baseYr = compData.years[0];
  const latestYr = compData.years[compData.years.length - 1];
  if (hasDiff) {
    compHeader.push(`Qty Diff (${latestYr} vs ${baseYr})`, `Amount Diff (${latestYr} vs ${baseYr})`);
  }
  const repCompareValues: Array<Array<string | number>> = [compHeader];
  ORDERED_MONTH_KEYS.forEach((mm) => {
    const rowArr: Array<string | number> = [MONTH_NAMES[mm]];
    compData.years.forEach((yr) => {
      rowArr.push(
        compData.yearMonthData[yr][mm].qty,
        +compData.yearMonthData[yr][mm].amount.toFixed(2)
      );
    });
    if (hasDiff) {
      const qDiff = compData.yearMonthData[latestYr][mm].qty - compData.yearMonthData[baseYr][mm].qty;
      const aDiff =
        compData.yearMonthData[latestYr][mm].amount - compData.yearMonthData[baseYr][mm].amount;
      rowArr.push(qDiff, +aDiff.toFixed(2));
    }
    repCompareValues.push(rowArr);
  });
  if (compData.years.length > 0) {
    const totRow: Array<string | number> = [`TOTAL (${compData.years.join(' VS ')})`];
    compData.years.forEach((yr) => {
      totRow.push(compData.yearTotals[yr].qty, +compData.yearTotals[yr].amount.toFixed(2));
    });
    if (hasDiff) {
      totRow.push(
        compData.yearTotals[latestYr].qty - compData.yearTotals[baseYr].qty,
        +(compData.yearTotals[latestYr].amount - compData.yearTotals[baseYr].amount).toFixed(2)
      );
    }
    repCompareValues.push(totRow);
  }

  // 8. Report 6: Source Report
  const srcRows = buildSourceReportRows(rows);
  let sInv = 0;
  let sQty = 0;
  let sAmt = 0;
  srcRows.forEach((s) => {
    sInv += s.invCount;
    sQty += s.qty;
    sAmt += s.totalAmount;
  });
  const repSourceValues: Array<Array<string | number>> = [
    [
      'SOURCE',
      'TOTAL INVOICE',
      'TOTAL QTY',
      'TOTAL AMOUNT',
      'AVERAGE INVOICE AMOUNT',
      'AVERAGE PRICE PER PIECE',
      'AVERAGE QTY PER INVOICE',
    ],
    ...srcRows.map((s) => [
      s.source,
      s.invCount,
      s.qty,
      +s.totalAmount.toFixed(2),
      +s.avgInvAmt.toFixed(2),
      +s.avgPricePerPiece.toFixed(2),
      +s.avgQtyPerInv.toFixed(2),
    ]),
    [
      'TOTAL',
      sInv,
      sQty,
      +sAmt.toFixed(2),
      sInv > 0 ? +(sAmt / sInv).toFixed(2) : 0,
      sQty > 0 ? +(sAmt / sQty).toFixed(2) : 0,
      sInv > 0 ? +(sQty / sInv).toFixed(2) : 0,
    ],
  ];

  // 9. Report 7: Customer Type Report (Old vs New + Sales Person Comparison)
  const ct = buildCustomerTypeAnalytics(rows);
  const totCustAll = ct.newCount + ct.oldCount;
  const totOrdAll = ct.newOrders + ct.oldOrders;
  const totQtyAll = ct.newQty + ct.oldQty;
  const totAmtAll = ct.newAmt + ct.oldAmt;
  const newShare = totCustAll > 0 ? (ct.newCount / totCustAll) * 100 : 0;
  const oldShare = totCustAll > 0 ? (ct.oldCount / totCustAll) * 100 : 0;
  const repCustTypeValues: Array<Array<string | number>> = [
    [
      'Customer Type',
      'Customers Count',
      'Orders Count',
      'Total Sold Qty',
      'Total Amount',
      'ASP',
      'Customer Share (%)',
    ],
    [
      'NEW',
      ct.newCount,
      ct.newOrders,
      ct.newQty,
      +ct.newAmt.toFixed(2),
      +ct.newAsp.toFixed(2),
      `${newShare.toFixed(1)}%`,
    ],
    [
      'OLD',
      ct.oldCount,
      ct.oldOrders,
      ct.oldQty,
      +ct.oldAmt.toFixed(2),
      +ct.oldAsp.toFixed(2),
      `${oldShare.toFixed(1)}%`,
    ],
    [
      'TOTAL (NEW + OLD)',
      totCustAll,
      totOrdAll,
      totQtyAll,
      +totAmtAll.toFixed(2),
      totQtyAll > 0 ? +(totAmtAll / totQtyAll).toFixed(2) : 0,
      `${(newShare + oldShare).toFixed(1)}%`,
    ],
    [],
    ['Sales Person Comparison (NEW vs OLD)'],
    [
      'Sales Person',
      'NEW Customers',
      'NEW Orders',
      'OLD Customers',
      'OLD Orders',
      'Total Qty',
      'Total Amount',
      'ASP',
    ],
    ...ct.salesPersons.map((sp) => [
      sp.name,
      sp.newCustCount,
      sp.newOrderCount,
      sp.oldCustCount,
      sp.oldOrderCount,
      sp.qty,
      +sp.amount.toFixed(2),
      +sp.asp.toFixed(2),
    ]),
  ];

  // 10. Report 8: Shipping Type Report
  const shipRows = buildShippingTypeRows(rows);
  let shInv = 0;
  let shQty = 0;
  let shBefore = 0;
  let shChg = 0;
  let shAfter = 0;
  shipRows.forEach((sh) => {
    shInv += sh.invCount;
    shQty += sh.qty;
    shBefore += sh.beforeShipping;
    shChg += sh.shippingCharges;
    shAfter += sh.afterShipping;
  });
  const repShippingValues: Array<Array<string | number>> = [
    [
      'SHIPPING TYPE',
      'TOTAL INVOICE',
      'TOTAL QTY',
      'TOTAL BEFORE SHIPPING CHARGES',
      'SHIPPING CHARGES',
      'TOTAL AFTER SHIPPING CHARGES',
    ],
    ...shipRows.map((sh) => [
      sh.shippingType,
      sh.invCount,
      sh.qty,
      +sh.beforeShipping.toFixed(2),
      +sh.shippingCharges.toFixed(2),
      +sh.afterShipping.toFixed(2),
    ]),
    [
      'TOTAL',
      shInv,
      shQty,
      +shBefore.toFixed(2),
      +shChg.toFixed(2),
      +shAfter.toFixed(2),
    ],
  ];

  const q = (tab: string) => `'${tab}'!A1`;
  return [
    { range: q(SHEET_TAB_NAMES.INVOICE_DATA), values: invoiceDataValues },
    { range: q(SHEET_TAB_NAMES.CUSTOMER_INVOICES), values: customerInvoicesValues },
    { range: q(SHEET_TAB_NAMES.REP_CUSTOMER), values: repCustValues },
    { range: q(SHEET_TAB_NAMES.REP_YEAR), values: repYearValues },
    { range: q(SHEET_TAB_NAMES.REP_COUNTRY), values: repCountryValues },
    { range: q(SHEET_TAB_NAMES.REP_HDPOS), values: repHdposValues },
    { range: q(SHEET_TAB_NAMES.REP_COMPARE), values: repCompareValues },
    { range: q(SHEET_TAB_NAMES.REP_SOURCE), values: repSourceValues },
    { range: q(SHEET_TAB_NAMES.REP_CUST_TYPE), values: repCustTypeValues },
    { range: q(SHEET_TAB_NAMES.REP_SHIPPING), values: repShippingValues },
  ];
}

export async function syncAllDataAndReportsToSheet(
  accessToken: string,
  spreadsheetId: string,
  rows: InvoiceRow[]
): Promise<void> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  if (!cleanId) return;

  await ensureAllTabsExist(accessToken, cleanId);

  const clearRanges = ALL_SHEET_TABS.map((t) => `'${t}'!A:Z`);
  const clearRes = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ ranges: clearRanges }),
    }
  );
  if (!clearRes.ok) {
    const errText = await clearRes.text();
    throw new Error(`Failed to clear Google Sheet tabs (${clearRes.status}): ${errText}`);
  }

  const dataPayloads = buildAllTabPayloads(rows);
  const updateRes = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataPayloads,
      }),
    }
  );
  if (!updateRes.ok) {
    const errText = await updateRes.text();
    throw new Error(`Failed to save data to Google Sheet (${updateRes.status}): ${errText}`);
  }
}
