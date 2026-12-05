import type { InvoiceRow } from '../types/invoice';
import { formatExcelDateValue, getOrderTotalShipping } from './invoiceUtils';

export const MONTH_NAMES: Record<string, string> = {
  '01': 'January',
  '02': 'February',
  '03': 'March',
  '04': 'April',
  '05': 'May',
  '06': 'June',
  '07': 'July',
  '08': 'August',
  '09': 'September',
  '10': 'October',
  '11': 'November',
  '12': 'December',
};

export const ORDERED_MONTH_KEYS = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
  '11',
  '12',
];

export function extractYearMonth(dateStr: string): { year: string; month: string } {
  if (!dateStr) return { year: 'N/A', month: 'N/A' };
  const normalized = formatExcelDateValue(dateStr);
  const parts = String(normalized).split('-');
  if (parts.length >= 2 && /^\d{4}$/.test(parts[0])) {
    return { year: parts[0], month: parts[1].padStart(2, '0') };
  }
  const d = new Date(dateStr);
  if (!Number.isNaN(d.getTime())) {
    return {
      year: String(d.getFullYear()),
      month: String(d.getMonth() + 1).padStart(2, '0'),
    };
  }
  return { year: 'N/A', month: 'N/A' };
}

export function isWithinDateRange(dateStr: string, fromStr: string, toStr: string): boolean {
  if (!fromStr && !toStr) return true;
  if (!dateStr) return false;
  const cleanDate = formatExcelDateValue(dateStr).slice(0, 10);
  if (!cleanDate) return false;
  if (fromStr && cleanDate < fromStr) return false;
  if (toStr && cleanDate > toStr) return false;
  return true;
}

export function getAllAvailableYears(rows: InvoiceRow[]): string[] {
  const yearsSet = new Set<string>();
  rows.forEach((r) => {
    const ym = extractYearMonth(r.dateOfInvoice);
    if (ym.year && ym.year !== 'N/A' && /^\d{4}$/.test(ym.year)) {
      yearsSet.add(ym.year);
    }
  });
  return Array.from(yearsSet).sort();
}

export function getLineAmount(r: InvoiceRow): {
  q: number;
  unitBefore: number;
  unitAfter: number;
  amount: number;
} {
  const q = parseFloat(String(r.qty)) || 0;
  const unitBefore = parseFloat(String(r.price)) || 0;
  const parsedNew = parseFloat(String(r.newPrice));
  const unitAfter =
    r.newPrice !== undefined && String(r.newPrice) !== '' && !Number.isNaN(parsedNew)
      ? parsedNew
      : Math.max(0, unitBefore - (parseFloat(String(r.discount)) || 0));
  return { q, unitBefore, unitAfter, amount: unitAfter * q };
}

export function getOrderShippingKey(r: InvoiceRow, fallbackIdx: number): string {
  const oid = (r.orderId || '').trim().toLowerCase();
  if (oid) return `ord:${oid}`;
  const hinv = (r.hdposInvoiceNumber || '').trim().toLowerCase();
  if (hinv) return `inv:${hinv}`;
  return `row:${fallbackIdx}`;
}

export function buildCustomerWiseRows(
  rows: InvoiceRow[],
  nameFilter = '',
  monthFilter = '',
  yearFilter = ''
) {
  const nf = nameFilter.trim().toLowerCase();
  const map = new Map<
    string,
    {
      customerName: string;
      month: string;
      year: string;
      qty: number;
      beforeDiscPrice: number;
      totalAmount: number;
      invoices: Set<string>;
    }
  >();

  rows.forEach((r, idx) => {
    const cust = (r.customerName || 'Unknown Customer').trim() || 'Unknown Customer';
    const ym = extractYearMonth(r.dateOfInvoice);
    if (nf && !cust.toLowerCase().includes(nf)) return;
    if (monthFilter && ym.month !== monthFilter) return;
    if (yearFilter && ym.year !== yearFilter) return;

    const key = `${cust.toLowerCase()}__${ym.year}__${ym.month}`;
    if (!map.has(key)) {
      map.set(key, {
        customerName: cust,
        month: ym.month,
        year: ym.year,
        qty: 0,
        beforeDiscPrice: 0,
        totalAmount: 0,
        invoices: new Set(),
      });
    }
    const entry = map.get(key)!;
    const { q, unitBefore, amount } = getLineAmount(r);
    entry.qty += q;
    entry.beforeDiscPrice += unitBefore * q;
    entry.totalAmount += amount;
    entry.invoices.add(getOrderShippingKey(r, idx));
  });

  return Array.from(map.values())
    .map((item) => {
      const invCount = item.invoices.size || 1;
      const asp = item.qty > 0 ? item.totalAmount / item.qty : 0;
      return {
        customerName: item.customerName,
        month: item.month,
        monthLabel: MONTH_NAMES[item.month] || item.month,
        year: item.year,
        qty: item.qty,
        beforeDiscPrice: item.beforeDiscPrice,
        totalAmount: item.totalAmount,
        asp,
        invCount,
      };
    })
    .sort((a, b) => {
      if (a.year !== b.year) return String(a.year).localeCompare(String(b.year));
      if (a.month !== b.month) return String(a.month).localeCompare(String(b.month));
      return a.customerName.localeCompare(b.customerName);
    });
}

export function buildYearWiseRows(rows: InvoiceRow[], selectedYear: string) {
  const monthBuckets: Record<
    string,
    {
      qty: number;
      amountBeforeShipping: number;
      shippingCharges: number;
      invoices: Set<string>;
      billedShippingOrders: Set<string>;
    }
  > = {};

  ORDERED_MONTH_KEYS.forEach((mm) => {
    monthBuckets[mm] = {
      qty: 0,
      amountBeforeShipping: 0,
      shippingCharges: 0,
      invoices: new Set(),
      billedShippingOrders: new Set(),
    };
  });

  rows.forEach((r, idx) => {
    const ym = extractYearMonth(r.dateOfInvoice);
    if (ym.year !== selectedYear || !monthBuckets[ym.month]) return;
    const b = monthBuckets[ym.month];
    const { q, amount } = getLineAmount(r);
    b.qty += q;
    b.amountBeforeShipping += amount;
    const invKey = getOrderShippingKey(r, idx);
    if ((r.orderId || r.hdposInvoiceNumber || '').trim()) {
      b.invoices.add(invKey);
    }
    if (!b.billedShippingOrders.has(invKey)) {
      b.billedShippingOrders.add(invKey);
      b.shippingCharges += parseFloat(String(r.shippingCharges)) || 0;
    }
  });

  return ORDERED_MONTH_KEYS.map((mm) => {
    const b = monthBuckets[mm];
    const invCount = b.invoices.size;
    const beforeShip = b.amountBeforeShipping;
    const shipChg = b.shippingCharges;
    const afterShip = beforeShip + shipChg;
    const asp = b.qty > 0 ? beforeShip / b.qty : 0;
    return {
      year: selectedYear,
      month: mm,
      monthLabel: MONTH_NAMES[mm],
      invCount,
      qty: b.qty,
      beforeShip,
      shipChg,
      afterShip,
      asp,
    };
  });
}

export function buildCountryWiseRows(rows: InvoiceRow[], countryFilter = '') {
  const cf = countryFilter.trim().toLowerCase();
  const cMap = new Map<
    string,
    { country: string; qty: number; amount: number; invoices: Set<string> }
  >();
  let grandAllCountriesAmount = 0;

  rows.forEach((r, idx) => {
    const country = (r.customerCountry || 'Unspecified').trim() || 'Unspecified';
    const { q, amount } = getLineAmount(r);
    grandAllCountriesAmount += amount;
    const key = country.toLowerCase();
    if (!cMap.has(key)) {
      cMap.set(key, { country, qty: 0, amount: 0, invoices: new Set() });
    }
    const entry = cMap.get(key)!;
    entry.qty += q;
    entry.amount += amount;
    entry.invoices.add(getOrderShippingKey(r, idx));
  });

  return Array.from(cMap.values())
    .filter((c) => !cf || c.country.toLowerCase().includes(cf))
    .sort((a, b) => b.amount - a.amount)
    .map((c) => {
      const invCount = c.invoices.size || 1;
      const asp = c.qty > 0 ? c.amount / c.qty : 0;
      const pct = grandAllCountriesAmount > 0 ? (c.amount / grandAllCountriesAmount) * 100 : 0;
      return {
        country: c.country,
        invCount,
        qty: c.qty,
        amount: c.amount,
        asp,
        pct,
      };
    });
}

export function buildHdposInvoiceWiseRows(
  rows: InvoiceRow[],
  searchVal = '',
  monthVal = '',
  yearVal = ''
) {
  const sv = searchVal.trim().toLowerCase();
  const invMap = new Map<
    string,
    {
      invoiceNumber: string;
      month: string;
      year: string;
      customerName: string;
      qty: number;
      totalAmount: number;
    }
  >();

  rows.forEach((r) => {
    const invNo = (r.hdposInvoiceNumber || r.orderId || 'Unassigned').trim() || 'Unassigned';
    const cust = (r.customerName || 'Unknown Customer').trim() || 'Unknown Customer';
    const ym = extractYearMonth(r.dateOfInvoice);
    if (monthVal && ym.month !== monthVal) return;
    if (yearVal && ym.year !== yearVal) return;
    if (sv && !invNo.toLowerCase().includes(sv) && !cust.toLowerCase().includes(sv)) return;

    const key = `${invNo.toLowerCase()}__${ym.year}__${ym.month}__${cust.toLowerCase()}`;
    if (!invMap.has(key)) {
      invMap.set(key, {
        invoiceNumber: invNo,
        month: ym.month,
        year: ym.year,
        customerName: cust,
        qty: 0,
        totalAmount: 0,
      });
    }
    const entry = invMap.get(key)!;
    const { q, amount } = getLineAmount(r);
    entry.qty += q;
    entry.totalAmount += amount;
  });

  return Array.from(invMap.values())
    .map((item) => ({
      ...item,
      monthLabel: MONTH_NAMES[item.month] || item.month,
      asp: item.qty > 0 ? item.totalAmount / item.qty : 0,
    }))
    .sort((a, b) => {
      if (a.year !== b.year) return String(a.year).localeCompare(String(b.year));
      if (a.month !== b.month) return String(a.month).localeCompare(String(b.month));
      return a.invoiceNumber.localeCompare(b.invoiceNumber);
    });
}

export function buildYearComparisonData(rows: InvoiceRow[], compareYears: string[]) {
  const years = [...compareYears].sort();
  const yearMonthData: Record<string, Record<string, { qty: number; amount: number }>> = {};
  years.forEach((yr) => {
    yearMonthData[yr] = {};
    ORDERED_MONTH_KEYS.forEach((mm) => {
      yearMonthData[yr][mm] = { qty: 0, amount: 0 };
    });
  });

  rows.forEach((r) => {
    const ym = extractYearMonth(r.dateOfInvoice);
    if (!yearMonthData[ym.year] || !yearMonthData[ym.year][ym.month]) return;
    const { q, amount } = getLineAmount(r);
    yearMonthData[ym.year][ym.month].qty += q;
    yearMonthData[ym.year][ym.month].amount += amount;
  });

  const yearTotals: Record<string, { qty: number; amount: number }> = {};
  years.forEach((yr) => {
    yearTotals[yr] = { qty: 0, amount: 0 };
    ORDERED_MONTH_KEYS.forEach((mm) => {
      yearTotals[yr].qty += yearMonthData[yr][mm].qty;
      yearTotals[yr].amount += yearMonthData[yr][mm].amount;
    });
  });

  return { years, yearMonthData, yearTotals };
}

export function buildSourceReportRows(rows: InvoiceRow[], fromStr = '', toStr = '') {
  const srcMap = new Map<
    string,
    {
      source: string;
      qty: number;
      totalAmount: number;
      priceSumWeighted: number;
      invoices: Set<string>;
    }
  >();

  rows.forEach((r, idx) => {
    if (!isWithinDateRange(r.dateOfInvoice, fromStr, toStr)) return;
    const src = (r.source || 'Unspecified').trim() || 'Unspecified';
    const key = src.toLowerCase();
    if (!srcMap.has(key)) {
      srcMap.set(key, {
        source: src,
        qty: 0,
        totalAmount: 0,
        priceSumWeighted: 0,
        invoices: new Set(),
      });
    }
    const entry = srcMap.get(key)!;
    const { q, unitAfter, amount } = getLineAmount(r);
    entry.qty += q;
    entry.totalAmount += amount;
    entry.priceSumWeighted += unitAfter * q;
    entry.invoices.add(getOrderShippingKey(r, idx));
  });

  return Array.from(srcMap.values())
    .sort((a, b) => b.totalAmount - a.totalAmount)
    .map((item) => {
      const invCount = Math.max(1, item.invoices.size);
      return {
        source: item.source,
        invCount,
        qty: item.qty,
        totalAmount: item.totalAmount,
        avgInvAmt: item.totalAmount / invCount,
        avgPricePerPiece: item.qty > 0 ? item.priceSumWeighted / item.qty : 0,
        avgQtyPerInv: item.qty / invCount,
      };
    });
}

export function buildCustomerTypeAnalytics(rows: InvoiceRow[], fromStr = '', toStr = '') {
  const statsByType = {
    NEW: { customers: new Set<string>(), orders: new Set<string>(), qty: 0, amount: 0 },
    OLD: { customers: new Set<string>(), orders: new Set<string>(), qty: 0, amount: 0 },
  };
  const salesPersonMap = new Map<
    string,
    {
      name: string;
      newCust: Set<string>;
      oldCust: Set<string>;
      newOrders: Set<string>;
      oldOrders: Set<string>;
      qty: number;
      amount: number;
    }
  >();

  rows.forEach((r) => {
    if (!isWithinDateRange(r.dateOfInvoice, fromStr, toStr)) return;
    const rawType = (r.customerType || 'NEW').trim().toUpperCase();
    const cType = rawType === 'OLD' ? 'OLD' : 'NEW';
    const bucket = statsByType[cType];

    const custKey = (r.customerName || '').trim().toLowerCase();
    if (custKey) bucket.customers.add(custKey);

    const orderKey = (r.orderId || r.hdposInvoiceNumber || '').trim();
    if (orderKey) bucket.orders.add(orderKey);

    const { q, amount } = getLineAmount(r);
    bucket.qty += q;
    bucket.amount += amount;

    const spName = (r.salesExecutive || 'Unassigned').trim() || 'Unassigned';
    const spKey = spName.toLowerCase();
    if (!salesPersonMap.has(spKey)) {
      salesPersonMap.set(spKey, {
        name: spName,
        newCust: new Set(),
        oldCust: new Set(),
        newOrders: new Set(),
        oldOrders: new Set(),
        qty: 0,
        amount: 0,
      });
    }
    const sp = salesPersonMap.get(spKey)!;
    if (cType === 'NEW') {
      if (custKey) sp.newCust.add(custKey);
      if (orderKey) sp.newOrders.add(orderKey);
    } else {
      if (custKey) sp.oldCust.add(custKey);
      if (orderKey) sp.oldOrders.add(orderKey);
    }
    sp.qty += q;
    sp.amount += amount;
  });

  const newCount = statsByType.NEW.customers.size;
  const oldCount = statsByType.OLD.customers.size;
  const newOrders = statsByType.NEW.orders.size;
  const oldOrders = statsByType.OLD.orders.size;
  const newQty = statsByType.NEW.qty;
  const oldQty = statsByType.OLD.qty;
  const newAmt = statsByType.NEW.amount;
  const oldAmt = statsByType.OLD.amount;
  const newAsp = newQty > 0 ? newAmt / newQty : 0;
  const oldAsp = oldQty > 0 ? oldAmt / oldQty : 0;

  const salesPersons = Array.from(salesPersonMap.values())
    .sort((a, b) => b.amount - a.amount)
    .map((sp) => ({
      name: sp.name,
      newCustCount: sp.newCust.size,
      newOrderCount: sp.newOrders.size,
      oldCustCount: sp.oldCust.size,
      oldOrderCount: sp.oldOrders.size,
      qty: sp.qty,
      amount: sp.amount,
      asp: sp.qty > 0 ? sp.amount / sp.qty : 0,
    }));

  return {
    newCount,
    oldCount,
    newOrders,
    oldOrders,
    newQty,
    oldQty,
    newAmt,
    oldAmt,
    newAsp,
    oldAsp,
    salesPersons,
  };
}

export function buildShippingTypeRows(
  rows: InvoiceRow[],
  fromDate = '',
  toDate = '',
  fromYear = '',
  toYear = ''
) {
  const shipMap = new Map<
    string,
    {
      shippingType: string;
      invoices: Set<string>;
      billedOrders: Set<string>;
      qty: number;
      beforeShipping: number;
      shippingCharges: number;
    }
  >();

  rows.forEach((r, idx) => {
    if (!isWithinDateRange(r.dateOfInvoice, fromDate, toDate)) return;
    const ym = extractYearMonth(r.dateOfInvoice);
    if (fromYear && (ym.year === 'N/A' || ym.year < fromYear)) return;
    if (toYear && (ym.year === 'N/A' || ym.year > toYear)) return;

    const rawShipType = (r.shippingType || 'Unspecified').trim() || 'Unspecified';
    const key = rawShipType.toLowerCase();
    if (!shipMap.has(key)) {
      shipMap.set(key, {
        shippingType: rawShipType,
        invoices: new Set(),
        billedOrders: new Set(),
        qty: 0,
        beforeShipping: 0,
        shippingCharges: 0,
      });
    }
    const entry = shipMap.get(key)!;
    const { q, amount } = getLineAmount(r);
    entry.qty += q;
    entry.beforeShipping += amount;
    const invKey = getOrderShippingKey(r, idx);
    entry.invoices.add(invKey);
    if (!entry.billedOrders.has(invKey)) {
      entry.billedOrders.add(invKey);
      entry.shippingCharges += parseFloat(String(r.shippingCharges)) || 0;
    }
  });

  return Array.from(shipMap.values())
    .sort((a, b) => b.beforeShipping - a.beforeShipping)
    .map((item) => ({
      shippingType: item.shippingType,
      invCount: item.invoices.size,
      qty: item.qty,
      beforeShipping: item.beforeShipping,
      shippingCharges: item.shippingCharges,
      afterShipping: item.beforeShipping + item.shippingCharges,
    }));
}

export function buildCustomerInvoicesSummary(rows: InvoiceRow[]) {
  const orderMap = new Map<string, InvoiceRow[]>();
  rows.forEach((r) => {
    const oid = (r.orderId || '').trim();
    if (!oid) return;
    const key = oid.toLowerCase();
    if (!orderMap.has(key)) orderMap.set(key, []);
    orderMap.get(key)!.push(r);
  });

  const summaryRows: Array<{
    orderId: string;
    dateOfInvoice: string;
    hdposInvoiceNumber: string;
    customerName: string;
    mobileNumber: string;
    customerCountry: string;
    paymentMode: string;
    delivery: string;
    salesExecutive: string;
    totalQty: number;
    subtotalExclVat: number;
    totalDiscount: number;
    totalVat: number;
    shippingCharges: number;
    grandTotal: number;
  }> = [];

  orderMap.forEach((orderRows) => {
    const first = orderRows[0];
    let totalQty = 0;
    let totalTaxable = 0;
    let totalDiscount = 0;
    let totalVat = 0;
    let itemsGrandTotal = 0;

    orderRows.forEach((item) => {
      const qty = parseFloat(String(item.qty)) || 1;
      const unitBefore = parseFloat(String(item.price)) || 0;
      const discAmt = parseFloat(String(item.discount)) || 0;
      const parsedNew = parseFloat(String(item.newPrice));
      const unitAfter =
        item.newPrice !== undefined && String(item.newPrice) !== '' && !Number.isNaN(parsedNew)
          ? parsedNew
          : Math.max(0, unitBefore - discAmt);
      const lineTotalIncVat = unitAfter * qty;
      const lineTaxable = lineTotalIncVat / 1.05;
      const lineVat = lineTotalIncVat - lineTaxable;

      totalQty += qty;
      totalTaxable += lineTaxable;
      totalDiscount += discAmt * qty;
      totalVat += lineVat;
      itemsGrandTotal += lineTotalIncVat;
    });

    const shippingCharges = getOrderTotalShipping(orderRows);
    summaryRows.push({
      orderId: first.orderId,
      dateOfInvoice: first.dateOfInvoice,
      hdposInvoiceNumber: first.hdposInvoiceNumber,
      customerName: first.customerName,
      mobileNumber: first.mobileNumber,
      customerCountry: first.customerCountry,
      paymentMode: first.paymentMode,
      delivery: first.delivery,
      salesExecutive: first.salesExecutive,
      totalQty,
      subtotalExclVat: +totalTaxable.toFixed(2),
      totalDiscount: +totalDiscount.toFixed(2),
      totalVat: +totalVat.toFixed(2),
      shippingCharges: +shippingCharges.toFixed(2),
      grandTotal: +(itemsGrandTotal + shippingCharges).toFixed(2),
    });
  });

  return summaryRows;
}
