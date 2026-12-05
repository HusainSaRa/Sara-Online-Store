import * as XLSX from 'xlsx';
import type { InvoiceRow } from '../types/invoice';

export const INVOICE_CSV_HEADERS = [
  'MOBILE NUMBER',
  'ORDER ID',
  'S NO',
  'MODEL NUMBER',
  'SIZE',
  'HDPOS SIZE',
  'COLOUR',
  'QTY',
  'PRICE',
  'DISCOUNT',
  'NEW PRICE',
  'CUSTOMER NAME',
  'CUSTOMER ADDRESS',
  'CUSTOMER COUNTRY',
  'DATE OF INVOICE',
  'HDPOS INVOICE NUMBER',
  'SALES EXECUTIVE',
  'HDPOS SALE STATUS',
  'SOURCE',
  'CUSTOMER TYPE',
  'CUSTOMER EMAIL ID',
  'SHIPPING CHARGES',
  'SHIPPING TYPE',
  'PAYMENT MODE',
  'DELIVERY',
];

export function formatExcelDateValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';

  const pad2 = (n: number | string) => String(n).padStart(2, '0');
  const buildIso = (y: number | string, m: number | string, d: number | string) => {
    const yr = parseInt(String(y), 10);
    const mo = parseInt(String(m), 10);
    const dy = parseInt(String(d), 10);
    if (Number.isNaN(yr) || Number.isNaN(mo) || Number.isNaN(dy)) return '';
    if (yr < 1900 || yr > 2199 || mo < 1 || mo > 12 || dy < 1 || dy > 31) return '';
    return `${yr}-${pad2(mo)}-${pad2(dy)}`;
  };

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return buildIso(val.getFullYear(), val.getMonth() + 1, val.getDate());
  }

  const strTrimmed = String(val).trim();
  const numVal =
    typeof val === 'number'
      ? val
      : /^\d+(\.\d+)?$/.test(strTrimmed)
        ? parseFloat(strTrimmed)
        : Number.NaN;

  if (!Number.isNaN(numVal) && numVal > 20000 && numVal < 90000) {
    const utcDays = Math.floor(numVal - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      return buildIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
  }

  let s = strTrimmed;
  if (!s) return '';

  s = s
    .replace(
      /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[,\s]+/i,
      ''
    )
    .trim();

  const ymd = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?:[T\s].*)?$/);
  if (ymd) {
    const iso = buildIso(ymd[1], ymd[2], ymd[3]);
    if (iso) return iso;
  }

  const dmyOrMdy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:[T\s].*)?$/);
  if (dmyOrMdy) {
    const p1 = parseInt(dmyOrMdy[1], 10);
    const p2 = parseInt(dmyOrMdy[2], 10);
    let yr = parseInt(dmyOrMdy[3], 10);
    if (dmyOrMdy[3].length === 2) yr = yr < 50 ? 2000 + yr : 1900 + yr;
    let day: number;
    let month: number;
    if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2;
    } else if (p2 > 12 && p1 <= 12) {
      month = p1;
      day = p2;
    } else {
      day = p1;
      month = p2;
    }
    const iso = buildIso(yr, month, day);
    if (iso) return iso;
  }

  const monthLookup: Record<string, number> = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
  };

  const sClean = s
    .replace(/(\d{1,2})(st|nd|rd|th)\b/gi, '$1')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const dMonY = sClean.match(/^(\d{1,2})[\s\-/.]+([a-zA-Z]+)[\s\-/.]+(\d{2,4})(?:\s.*)?$/);
  if (dMonY) {
    const mNum = monthLookup[dMonY[2].toLowerCase()];
    if (mNum) {
      let yr = parseInt(dMonY[3], 10);
      if (dMonY[3].length === 2) yr = yr < 50 ? 2000 + yr : 1900 + yr;
      const iso = buildIso(yr, mNum, dMonY[1]);
      if (iso) return iso;
    }
  }

  const monDY = sClean.match(/^([a-zA-Z]+)[\s\-/.]+(\d{1,2})[\s\-/.]+(\d{2,4})(?:\s.*)?$/);
  if (monDY) {
    const mNum = monthLookup[monDY[1].toLowerCase()];
    if (mNum) {
      let yr = parseInt(monDY[3], 10);
      if (monDY[3].length === 2) yr = yr < 50 ? 2000 + yr : 1900 + yr;
      const iso = buildIso(yr, mNum, monDY[2]);
      if (iso) return iso;
    }
  }

  const yMonD = sClean.match(/^(\d{4})[\s\-/.]+([a-zA-Z]+)[\s\-/.]+(\d{1,2})(?:\s.*)?$/);
  if (yMonD) {
    const mNum = monthLookup[yMonD[2].toLowerCase()];
    if (mNum) {
      const iso = buildIso(yMonD[1], mNum, yMonD[3]);
      if (iso) return iso;
    }
  }

  const parsed = new Date(sClean);
  if (!Number.isNaN(parsed.getTime())) {
    const iso = buildIso(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
    if (iso) return iso;
  }

  return s;
}

export function normalizeRow(r: Partial<InvoiceRow>, idx: number): InvoiceRow {
  const price = parseFloat(String(r.price ?? 0)) || 0;
  const discount = parseFloat(String(r.discount ?? 0)) || 0;
  const parsedNewPrice = parseFloat(String(r.newPrice ?? ''));
  const newPrice =
    r.newPrice !== undefined && String(r.newPrice) !== '' && !Number.isNaN(parsedNewPrice)
      ? parsedNewPrice
      : Math.max(0, +(price - discount).toFixed(2));
  const rawType = String(r.customerType || '').trim().toUpperCase();
  const customerType: 'NEW' | 'OLD' = rawType === 'OLD' ? 'OLD' : 'NEW';

  return {
    id: r.id && String(r.id).trim() ? String(r.id).trim() : crypto.randomUUID(),
    mobileNumber: r.mobileNumber || '',
    orderId: r.orderId || '',
    sNo: r.sNo || String(idx + 1),
    modelNumber: r.modelNumber || '',
    size: r.size || '',
    hdposSize: r.hdposSize || '',
    colour: r.colour || '',
    qty: parseFloat(String(r.qty ?? 1)) || 1,
    price,
    discount,
    newPrice,
    customerName: r.customerName || '',
    customerAddress: r.customerAddress || '',
    customerCountry: r.customerCountry || '',
    dateOfInvoice: formatExcelDateValue(r.dateOfInvoice || ''),
    hdposInvoiceNumber: r.hdposInvoiceNumber || '',
    salesExecutive: r.salesExecutive || '',
    hdposSaleStatus: r.hdposSaleStatus || '',
    source: r.source || 'Website',
    customerType,
    customerEmailId: r.customerEmailId || '',
    shippingCharges: parseFloat(String(r.shippingCharges ?? 0)) || 0,
    shippingType: r.shippingType || 'via Flat rate',
    paymentMode: r.paymentMode || '',
    delivery: r.delivery || '',
  };
}

export function normalizePhone(num: string): string {
  return String(num || '').replace(/[\s\-().]/g, '').trim();
}

export function getOrderTotalShipping(orderRows: InvoiceRow[]): number {
  if (!Array.isArray(orderRows) || orderRows.length === 0) return 0;
  const firstNonZero = orderRows.find((r) => (parseFloat(String(r.shippingCharges)) || 0) !== 0);
  if (firstNonZero) return parseFloat(String(firstNonZero.shippingCharges)) || 0;
  return parseFloat(String(orderRows[0].shippingCharges)) || 0;
}

export function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function rowToSheetValues(r: InvoiceRow): Array<string | number> {
  return [
    r.mobileNumber,
    r.orderId,
    r.sNo,
    r.modelNumber,
    r.size,
    r.hdposSize,
    r.colour,
    r.qty || 0,
    r.price || 0,
    r.discount || 0,
    r.newPrice || 0,
    r.customerName,
    r.customerAddress,
    r.customerCountry,
    r.dateOfInvoice,
    r.hdposInvoiceNumber,
    r.salesExecutive,
    r.hdposSaleStatus,
    r.source,
    r.customerType,
    r.customerEmailId,
    r.shippingCharges || 0,
    r.shippingType,
    r.paymentMode,
    r.delivery,
  ];
}

export function exportRowsToCsv(rowsToExport: InvoiceRow[], filterOrderId?: string | null): void {
  const lines = [INVOICE_CSV_HEADERS.map(csvCell).join(',')];
  rowsToExport.forEach((r) => {
    lines.push(rowToSheetValues(r).map(csvCell).join(','));
  });
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeOrderTag = filterOrderId
    ? `_${String(filterOrderId).trim().replace(/[^a-zA-Z0-9_-]/g, '_')}`
    : '';
  a.download = `Sara_Online_Invoice_Data${safeOrderTag}_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseCSVLine(text: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export function mapCellsToObj(
  c: string[],
  isMobileFirst = true,
  rowIndex = 0,
  defaultSalesExec = ''
): InvoiceRow {
  const p = parseFloat(c[7]) || 0;
  const d = parseFloat(c[8]) || 0;
  if (isMobileFirst) {
    const price = parseFloat(c[8]) || 0;
    const disc = parseFloat(c[9]) || 0;
    return normalizeRow(
      {
        mobileNumber: c[0] || '',
        orderId: c[1] || '',
        sNo: c[2] || String(rowIndex + 1),
        modelNumber: c[3] || '',
        size: c[4] || '',
        hdposSize: c[5] || '',
        colour: c[6] || '',
        qty: parseFloat(c[7]) || 1,
        price,
        discount: disc,
        newPrice:
          c[10] !== '' && c[10] !== undefined && !Number.isNaN(parseFloat(c[10]))
            ? parseFloat(c[10])
            : Math.max(0, +(price - disc).toFixed(2)),
        customerName: c[11] || '',
        customerAddress: c[12] || '',
        customerCountry: c[13] || '',
        dateOfInvoice: c[14] || '',
        hdposInvoiceNumber: c[15] || '',
        salesExecutive: c[16] || defaultSalesExec || '',
        hdposSaleStatus: c[17] || '',
        source: c[18] || 'Website',
        customerType: c[19] && c[19].trim().toUpperCase() === 'OLD' ? 'OLD' : 'NEW',
        customerEmailId: c[20] || '',
        shippingCharges: parseFloat(c[21]) || 0,
        shippingType: c[22] || 'via Flat rate',
        paymentMode: c[23] || '',
        delivery: c[24] || '',
      },
      rowIndex
    );
  }
  return normalizeRow(
    {
      orderId: c[0] || '',
      sNo: c[1] || String(rowIndex + 1),
      modelNumber: c[2] || '',
      size: c[3] || '',
      hdposSize: c[4] || '',
      colour: c[5] || '',
      qty: parseFloat(c[6]) || 1,
      price: p,
      discount: d,
      newPrice:
        c[9] !== '' && c[9] !== undefined && !Number.isNaN(parseFloat(c[9]))
          ? parseFloat(c[9])
          : Math.max(0, +(p - d).toFixed(2)),
      customerName: c[10] || '',
      customerAddress: c[11] || '',
      customerCountry: c[12] || '',
      mobileNumber: c[13] || '',
      dateOfInvoice: c[14] || '',
      hdposInvoiceNumber: c[15] || '',
      salesExecutive: c[16] || defaultSalesExec || '',
      hdposSaleStatus: c[17] || '',
      source: c[18] || 'Website',
      customerType: c[19] && c[19].trim().toUpperCase() === 'OLD' ? 'OLD' : 'NEW',
      customerEmailId: c[20] || '',
      shippingCharges: parseFloat(c[21]) || 0,
      shippingType: c[22] || 'via Flat rate',
      paymentMode: c[23] || '',
      delivery: c[24] || '',
    },
    rowIndex
  );
}

export async function parseImportedFile(
  file: File,
  defaultSalesExec = ''
): Promise<InvoiceRow[]> {
  const fileName = file.name.toLowerCase();
  const isBinaryExcel = fileName.endsWith('.xlsx') || fileName.endsWith('.xls');

  if (isBinaryExcel) {
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const workbook = XLSX.read(data, { type: 'array', cellDates: false });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      defval: '',
      raw: true,
    });
    const parsedRows: InvoiceRow[] = [];
    let isMobileFirst = true;
    let dateColIdx = 14;
    if (aoa.length > 0) {
      const headerCells = aoa[0].map((h) => String(h ?? '').trim().toUpperCase());
      if (headerCells[0] === 'ORDER ID') isMobileFirst = false;
      const detectedDateIdx = headerCells.findIndex(
        (h) => h.includes('DATE OF INVOICE') || h === 'DATE' || h.includes('INVOICE DATE')
      );
      if (detectedDateIdx >= 0) dateColIdx = detectedDateIdx;
    }
    for (let i = 1; i < aoa.length; i++) {
      const rawRow = aoa[i];
      if (!rawRow || rawRow.every((v) => String(v ?? '').trim() === '')) continue;
      const cells = rawRow.map((v) =>
        v instanceof Date ? formatExcelDateValue(v) : String(v ?? '').trim()
      );
      if (cells.length >= 4) {
        const obj = mapCellsToObj(cells, isMobileFirst, parsedRows.length, defaultSalesExec);
        obj.dateOfInvoice = formatExcelDateValue(rawRow[dateColIdx]);
        parsedRows.push(obj);
      }
    }
    return parsedRows;
  }

  const content = await file.text();
  if (fileName.endsWith('.json')) {
    const jsonParsed = JSON.parse(content);
    const arr = Array.isArray(jsonParsed)
      ? jsonParsed
      : Array.isArray(jsonParsed?.rows)
        ? jsonParsed.rows
        : [];
    return arr.map((r: Partial<InvoiceRow>, idx: number) => normalizeRow(r, idx));
  }

  const parsedRows: InvoiceRow[] = [];
  let isMobileFirst = true;

  if (content.includes('<tr')) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(content, 'text/html');
    const ths = Array.from(doc.querySelectorAll('thead th')).map((th) =>
      th.textContent?.trim().toUpperCase() || ''
    );
    if (ths.length > 0 && ths[0] === 'ORDER ID') isMobileFirst = false;
    const trs = Array.from(doc.querySelectorAll('tbody tr'));
    trs.forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll('td')).map((td) => td.textContent?.trim() || '');
      if (cells.length >= 10) {
        const obj = mapCellsToObj(cells, isMobileFirst, parsedRows.length, defaultSalesExec);
        obj.dateOfInvoice = formatExcelDateValue(obj.dateOfInvoice);
        parsedRows.push(obj);
      }
    });
  } else {
    const lines = content.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length > 0) {
      const headerCells = parseCSVLine(lines[0]).map((h) => h.toUpperCase());
      if (headerCells[0] === 'ORDER ID') isMobileFirst = false;
    }
    for (let i = 1; i < lines.length; i++) {
      const cells = parseCSVLine(lines[i]);
      if (cells.length >= 4) {
        const obj = mapCellsToObj(cells, isMobileFirst, parsedRows.length, defaultSalesExec);
        obj.dateOfInvoice = formatExcelDateValue(obj.dateOfInvoice);
        parsedRows.push(obj);
      }
    }
  }

  return parsedRows;
}
