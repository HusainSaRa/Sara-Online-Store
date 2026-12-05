import Chart from 'chart.js/auto';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { csvCell } from '../lib/invoiceUtils';
import {
  MONTH_NAMES,
  ORDERED_MONTH_KEYS,
  buildCountryWiseRows,
  buildCustomerTypeAnalytics,
  buildCustomerWiseRows,
  buildHdposInvoiceWiseRows,
  buildShippingTypeRows,
  buildSourceReportRows,
  buildYearComparisonData,
  buildYearWiseRows,
  getAllAvailableYears,
} from '../lib/reportUtils';
import type { InvoiceRow, ReportTabKey } from '../types/invoice';

interface ReportingPageProps {
  rows: InvoiceRow[];
  onToast: (msg: string) => void;
}

export const ReportingPage: React.FC<ReportingPageProps> = ({ rows, onToast }) => {
  const [activeRepTab, setActiveRepTab] = useState<ReportTabKey>('customer');

  const ascYears = useMemo(() => getAllAvailableYears(rows), [rows]);
  const descYears = useMemo(() => [...ascYears].reverse(), [ascYears]);

  // Report 1 filters
  const [custSearch, setCustSearch] = useState('');
  const [custMonth, setCustMonth] = useState('');
  const [custYear, setCustYear] = useState('');

  // Report 2 filters
  const [yearSelect, setYearSelect] = useState('');
  useEffect(() => {
    if (descYears.length === 0) {
      setYearSelect('');
    } else if (!descYears.includes(yearSelect)) {
      setYearSelect(descYears[0]);
    }
  }, [descYears, yearSelect]);

  // Report 3 filters
  const [countrySearch, setCountrySearch] = useState('');

  // Report 4 filters
  const [hdposSearch, setHdposSearch] = useState('');
  const [hdposMonth, setHdposMonth] = useState('');
  const [hdposYear, setHdposYear] = useState('');

  // Report 5 filters
  const [selectedCompareYears, setSelectedCompareYears] = useState<string[]>([]);
  useEffect(() => {
    setSelectedCompareYears((prev) => {
      const valid = prev.filter((y) => ascYears.includes(y));
      if (valid.length > 0) return valid;
      if (ascYears.length >= 2) return ascYears.slice(-2);
      return [...ascYears];
    });
  }, [ascYears]);

  // Report 6 filters
  const [srcFrom, setSrcFrom] = useState('');
  const [srcTo, setSrcTo] = useState('');

  // Report 7 filters & chart
  const [ctFrom, setCtFrom] = useState('');
  const [ctTo, setCtTo] = useState('');
  const [chartMetric, setChartMetric] = useState<'customers' | 'orders' | 'amount'>('customers');
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartInstanceRef = useRef<Chart | null>(null);

  // Report 8 filters
  const [shipFrom, setShipFrom] = useState('');
  const [shipTo, setShipTo] = useState('');
  const [shipYearFrom, setShipYearFrom] = useState('');
  const [shipYearTo, setShipYearTo] = useState('');

  // Computed report datasets
  const customerRows = useMemo(
    () => buildCustomerWiseRows(rows, custSearch, custMonth, custYear),
    [rows, custSearch, custMonth, custYear]
  );
  const yearWiseRows = useMemo(
    () => (yearSelect ? buildYearWiseRows(rows, yearSelect) : []),
    [rows, yearSelect]
  );
  const countryRows = useMemo(
    () => buildCountryWiseRows(rows, countrySearch),
    [rows, countrySearch]
  );
  const hdposRows = useMemo(
    () => buildHdposInvoiceWiseRows(rows, hdposSearch, hdposMonth, hdposYear),
    [rows, hdposSearch, hdposMonth, hdposYear]
  );
  const compareData = useMemo(
    () => buildYearComparisonData(rows, selectedCompareYears),
    [rows, selectedCompareYears]
  );
  const sourceRows = useMemo(
    () => buildSourceReportRows(rows, srcFrom, srcTo),
    [rows, srcFrom, srcTo]
  );
  const custTypeStats = useMemo(
    () => buildCustomerTypeAnalytics(rows, ctFrom, ctTo),
    [rows, ctFrom, ctTo]
  );
  const shippingRows = useMemo(
    () => buildShippingTypeRows(rows, shipFrom, shipTo, shipYearFrom, shipYearTo),
    [rows, shipFrom, shipTo, shipYearFrom, shipYearTo]
  );

  // Chart.js update for Report 7
  useEffect(() => {
    if (activeRepTab !== 'custtype' || !chartCanvasRef.current) return;
    const ctx = chartCanvasRef.current.getContext('2d');
    if (!ctx) return;

    let values: number[] = [custTypeStats.newCount, custTypeStats.oldCount];
    let chartTitle = 'Customer Count Comparison (NEW vs OLD)';
    if (chartMetric === 'orders') {
      values = [custTypeStats.newOrders, custTypeStats.oldOrders];
      chartTitle = 'Orders Count Comparison (NEW vs OLD)';
    } else if (chartMetric === 'amount') {
      values = [+custTypeStats.newAmt.toFixed(2), +custTypeStats.oldAmt.toFixed(2)];
      chartTitle = 'Sales Amount Comparison (NEW vs OLD)';
    }

    if (chartInstanceRef.current) {
      chartInstanceRef.current.destroy();
    }

    chartInstanceRef.current = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['NEW Customers', 'OLD Customers'],
        datasets: [
          {
            label: chartTitle,
            data: values,
            backgroundColor: ['#16a34a', '#2563eb'],
            borderColor: ['#14532d', '#1e3a8a'],
            borderWidth: 1.5,
            borderRadius: 6,
            maxBarThickness: 90,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: true, position: 'top' },
          title: { display: false },
        },
        scales: {
          y: { beginAtZero: true },
        },
      },
    });

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
        chartInstanceRef.current = null;
      }
    };
  }, [activeRepTab, chartMetric, custTypeStats]);

  const toggleCompareYear = (yearStr: string, checked: boolean) => {
    if (checked) {
      setSelectedCompareYears((prev) =>
        prev.includes(yearStr) ? prev : [...prev, yearStr].sort()
      );
    } else {
      if (selectedCompareYears.length <= 1) {
        onToast('Select at least 1 year for comparison.');
        return;
      }
      setSelectedCompareYears((prev) => prev.filter((y) => y !== yearStr));
    }
  };

  const exportCurrentReportCsv = (repKey: ReportTabKey) => {
    const titleMap: Record<ReportTabKey, string> = {
      customer: 'Customer_Wise_Sales_Report',
      year: 'Year_Wise_Monthly_Sales_Report',
      country: 'Country_Wise_Sales_Report',
      hdpos: 'HDPOS_Invoice_Wise_Sales_Report',
      compare: `Year_Comparison_${selectedCompareYears.join('_vs_')}_Report`,
      source: 'Source_Wise_Sales_Report',
      custtype: 'Customer_Type_Old_vs_New_Report',
      shipping: 'Shipping_Type_Report',
    };
    const sec = document.getElementById(`rep-section-${repKey}`);
    const tables = sec ? Array.from(sec.querySelectorAll('table.rep-table')) : [];
    if (tables.length === 0) return;

    const lines: string[] = [];
    tables.forEach((tbl, idx) => {
      if (tables.length > 1) {
        lines.push(
          csvCell(
            idx === 0
              ? 'Sales Person Comparison (NEW vs OLD)'
              : 'Customer Type Summary (NEW vs OLD)'
          )
        );
      }
      tbl.querySelectorAll('tr').forEach((tr) => {
        const cols = Array.from(tr.querySelectorAll('th, td')).map(
          (cell) => cell.textContent?.trim() || ''
        );
        lines.push(cols.map(csvCell).join(','));
      });
      lines.push('');
    });

    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${titleMap[repKey]}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Report CSV exported cleanly for Excel.');
  };

  // Totals helpers
  const custTotals = useMemo(() => {
    let qty = 0;
    let before = 0;
    let amt = 0;
    let inv = 0;
    customerRows.forEach((r) => {
      qty += r.qty;
      before += r.beforeDiscPrice;
      amt += r.totalAmount;
      inv += r.invCount;
    });
    return { qty, before, amt, inv, asp: qty > 0 ? amt / qty : 0 };
  }, [customerRows]);

  const yearTotals = useMemo(() => {
    let inv = 0;
    let qty = 0;
    let before = 0;
    let ship = 0;
    let after = 0;
    yearWiseRows.forEach((r) => {
      inv += r.invCount;
      qty += r.qty;
      before += r.beforeShip;
      ship += r.shipChg;
      after += r.afterShip;
    });
    return { inv, qty, before, ship, after, asp: qty > 0 ? before / qty : 0 };
  }, [yearWiseRows]);

  const countryTotals = useMemo(() => {
    let inv = 0;
    let qty = 0;
    let amt = 0;
    let pct = 0;
    countryRows.forEach((r) => {
      inv += r.invCount;
      qty += r.qty;
      amt += r.amount;
      pct += r.pct;
    });
    return { inv, qty, amt, pct, asp: qty > 0 ? amt / qty : 0 };
  }, [countryRows]);

  const hdposTotals = useMemo(() => {
    let qty = 0;
    let amt = 0;
    hdposRows.forEach((r) => {
      qty += r.qty;
      amt += r.totalAmount;
    });
    return { qty, amt, asp: qty > 0 ? amt / qty : 0 };
  }, [hdposRows]);

  const sourceTotals = useMemo(() => {
    let inv = 0;
    let qty = 0;
    let amt = 0;
    sourceRows.forEach((r) => {
      inv += r.invCount;
      qty += r.qty;
      amt += r.totalAmount;
    });
    return {
      inv,
      qty,
      amt,
      avgInv: inv > 0 ? amt / inv : 0,
      avgPiece: qty > 0 ? amt / qty : 0,
      avgQtyInv: inv > 0 ? qty / inv : 0,
    };
  }, [sourceRows]);

  const shippingTotals = useMemo(() => {
    let inv = 0;
    let qty = 0;
    let before = 0;
    let ship = 0;
    let after = 0;
    shippingRows.forEach((r) => {
      inv += r.invCount;
      qty += r.qty;
      before += r.beforeShipping;
      ship += r.shippingCharges;
      after += r.afterShipping;
    });
    return { inv, qty, before, ship, after };
  }, [shippingRows]);

  const hasCompDiff = compareData.years.length >= 2;
  const baseCompYear = compareData.years[0];
  const latestCompYear = compareData.years[compareData.years.length - 1];

  const totCustAll = custTypeStats.newCount + custTypeStats.oldCount;
  const totOrdersAll = custTypeStats.newOrders + custTypeStats.oldOrders;
  const totQtyAll = custTypeStats.newQty + custTypeStats.oldQty;
  const totAmtAll = custTypeStats.newAmt + custTypeStats.oldAmt;
  const overallCustAsp = totQtyAll > 0 ? totAmtAll / totQtyAll : 0;
  const newShare = totCustAll > 0 ? (custTypeStats.newCount / totCustAll) * 100 : 0;
  const oldShare = totCustAll > 0 ? (custTypeStats.oldCount / totCustAll) * 100 : 0;
  const rangeLabel = ctFrom || ctTo ? `(${ctFrom || 'Start'} to ${ctTo || 'End'})` : '(All Dates)';

  let winnerText = `NEW CUSTOMERS and OLD CUSTOMERS are EQUAL ${rangeLabel} (${custTypeStats.newCount} NEW vs ${custTypeStats.oldCount} OLD).`;
  let winnerBadgeClass = 'winner-badge winner-tie';
  let winnerBadgeText = 'EQUAL COUNT';
  if (
    custTypeStats.newCount === 0 &&
    custTypeStats.oldCount === 0 &&
    custTypeStats.newOrders === 0 &&
    custTypeStats.oldOrders === 0
  ) {
    winnerText = `No invoice data available ${rangeLabel}.`;
    winnerBadgeText = 'NO DATA';
  } else if (custTypeStats.newCount > custTypeStats.oldCount) {
    const diff = custTypeStats.newCount - custTypeStats.oldCount;
    winnerText = `NEW CUSTOMERS are HIGHER than OLD CUSTOMERS ${rangeLabel} by +${diff} customer(s) (${custTypeStats.newCount} NEW vs ${custTypeStats.oldCount} OLD).`;
    winnerBadgeClass = 'winner-badge winner-new';
    winnerBadgeText = `NEW HIGHER (+${diff})`;
  } else if (custTypeStats.oldCount > custTypeStats.newCount) {
    const diff = custTypeStats.oldCount - custTypeStats.newCount;
    winnerText = `OLD CUSTOMERS are HIGHER than NEW CUSTOMERS ${rangeLabel} by +${diff} customer(s) (${custTypeStats.oldCount} OLD vs ${custTypeStats.newCount} NEW).`;
    winnerBadgeClass = 'winner-badge winner-old';
    winnerBadgeText = `OLD HIGHER (+${diff})`;
  }

  return (
    <div className="page-container">
      <div className="report-subtabs">
        {(
          [
            ['customer', '1. Customer Wise Report'],
            ['year', '2. Year Wise (Monthly) Report'],
            ['country', '3. Country Wise Report'],
            ['hdpos', '4. HDPOS Invoice Wise Report'],
            ['compare', '5. Year Comparison Report'],
            ['source', '6. Source Report'],
            ['custtype', '7. Customer Type Report (Old vs New)'],
            ['shipping', '8. Shipping Type Report'],
          ] as Array<[ReportTabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`rep-tab-btn ${activeRepTab === key ? 'active' : ''}`}
            onClick={() => setActiveRepTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. CUSTOMER WISE */}
      {activeRepTab === 'customer' ? (
        <div className="report-card" id="rep-section-customer">
          <div className="report-card-header">
            <h3>Customer Wise Sales Report (Sorted Jan to Dec)</h3>
            <div className="report-filters">
              <input
                type="text"
                placeholder="Search Customer Name..."
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
              />
              <select value={custMonth} onChange={(e) => setCustMonth(e.target.value)}>
                <option value="">All Months</option>
                {ORDERED_MONTH_KEYS.map((mm) => (
                  <option key={mm} value={mm}>
                    {MONTH_NAMES[mm]}
                  </option>
                ))}
              </select>
              <select value={custYear} onChange={(e) => setCustYear(e.target.value)}>
                <option value="">All Years</option>
                {descYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCustSearch('');
                  setCustMonth('');
                  setCustYear('');
                }}
              >
                Reset
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('customer')}
              >
                Export CSV
              </button>
            </div>
          </div>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                <tr>
                  <th>Customer Name</th>
                  <th>Month</th>
                  <th>Year</th>
                  <th>Total Qty Sold</th>
                  <th>Price (Before Disc)</th>
                  <th>Total Amount</th>
                  <th>ASP</th>
                  <th>Total Count of Invoice</th>
                </tr>
              </thead>
              <tbody>
                {customerRows.length === 0 ? (
                  <tr>
                    <td colSpan={8}>No matching customer sales records found.</td>
                  </tr>
                ) : (
                  <>
                    {customerRows.map((item, idx) => (
                      <tr key={`${item.customerName}-${item.year}-${item.month}-${idx}`}>
                        <td style={{ textAlign: 'left' }}>{item.customerName}</td>
                        <td>{item.monthLabel}</td>
                        <td>{item.year}</td>
                        <td>{item.qty}</td>
                        <td>{item.beforeDiscPrice.toFixed(2)}</td>
                        <td>{item.totalAmount.toFixed(2)}</td>
                        <td>{item.asp.toFixed(2)}</td>
                        <td>{item.invCount}</td>
                      </tr>
                    ))}
                    <tr className="rep-total-row">
                      <td colSpan={3}>TOTAL</td>
                      <td>{custTotals.qty}</td>
                      <td>{custTotals.before.toFixed(2)}</td>
                      <td>{custTotals.amt.toFixed(2)}</td>
                      <td>{custTotals.asp.toFixed(2)}</td>
                      <td>{custTotals.inv}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 2. YEAR WISE */}
      {activeRepTab === 'year' ? (
        <div className="report-card" id="rep-section-year">
          <div className="report-card-header">
            <h3>Year Wise (Month Wise) Sales Report (Sorted Jan to Dec)</h3>
            <div className="report-filters">
              <label style={{ fontWeight: 700, fontSize: '13px', color: 'var(--navy)' }}>
                Select Year:
              </label>
              <select value={yearSelect} onChange={(e) => setYearSelect(e.target.value)}>
                {descYears.length === 0 ? (
                  <option value="">No Data</option>
                ) : (
                  descYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('year')}
              >
                Export CSV
              </button>
            </div>
          </div>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Month</th>
                  <th>Total Invoices</th>
                  <th>Total Qty Sold</th>
                  <th>Total Amount Before Shipping</th>
                  <th>Shipping Charges</th>
                  <th>Total Amount After Shipping</th>
                  <th>ASP</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 || !yearSelect ? (
                  <tr>
                    <td colSpan={8}>No data available in Invoice Data Page.</td>
                  </tr>
                ) : (
                  <>
                    {yearWiseRows.map((m) => (
                      <tr key={m.month}>
                        <td>{m.year}</td>
                        <td style={{ textAlign: 'left' }}>
                          <b>{m.monthLabel}</b>
                        </td>
                        <td>{m.invCount}</td>
                        <td>{m.qty}</td>
                        <td>{m.beforeShip.toFixed(2)}</td>
                        <td>{m.shipChg.toFixed(2)}</td>
                        <td>
                          <b>{m.afterShip.toFixed(2)}</b>
                        </td>
                        <td>{m.asp.toFixed(2)}</td>
                      </tr>
                    ))}
                    <tr className="rep-total-row">
                      <td>{yearSelect}</td>
                      <td>YEAR TOTAL</td>
                      <td>{yearTotals.inv}</td>
                      <td>{yearTotals.qty}</td>
                      <td>{yearTotals.before.toFixed(2)}</td>
                      <td>{yearTotals.ship.toFixed(2)}</td>
                      <td>{yearTotals.after.toFixed(2)}</td>
                      <td>{yearTotals.asp.toFixed(2)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 3. COUNTRY WISE */}
      {activeRepTab === 'country' ? (
        <div className="report-card" id="rep-section-country">
          <div className="report-card-header">
            <h3>Country Wise Sales Report</h3>
            <div className="report-filters">
              <input
                type="text"
                placeholder="Filter by Country..."
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCountrySearch('')}
              >
                Reset
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('country')}
              >
                Export CSV
              </button>
            </div>
          </div>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                <tr>
                  <th>Country</th>
                  <th>Total Invoices</th>
                  <th>Total Qty Sold</th>
                  <th>Total Amount</th>
                  <th>ASP</th>
                  <th>Amount Share (%)</th>
                </tr>
              </thead>
              <tbody>
                {countryRows.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No country sales records found.</td>
                  </tr>
                ) : (
                  <>
                    {countryRows.map((c) => (
                      <tr key={c.country}>
                        <td style={{ textAlign: 'left' }}>{c.country}</td>
                        <td>{c.invCount}</td>
                        <td>{c.qty}</td>
                        <td>{c.amount.toFixed(2)}</td>
                        <td>{c.asp.toFixed(2)}</td>
                        <td>{c.pct.toFixed(2)}%</td>
                      </tr>
                    ))}
                    <tr className="rep-total-row">
                      <td>TOTAL</td>
                      <td>{countryTotals.inv}</td>
                      <td>{countryTotals.qty}</td>
                      <td>{countryTotals.amt.toFixed(2)}</td>
                      <td>{countryTotals.asp.toFixed(2)}</td>
                      <td>{countryTotals.pct.toFixed(2)}%</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 4. HDPOS INVOICE WISE */}
      {activeRepTab === 'hdpos' ? (
        <div className="report-card" id="rep-section-hdpos">
          <div className="report-card-header">
            <h3>HDPOS Invoice Wise Sales Report (Sorted Jan to Dec)</h3>
            <div className="report-filters">
              <input
                type="text"
                placeholder="Search HDPOS Invoice or Customer..."
                value={hdposSearch}
                onChange={(e) => setHdposSearch(e.target.value)}
              />
              <select value={hdposMonth} onChange={(e) => setHdposMonth(e.target.value)}>
                <option value="">All Months</option>
                {ORDERED_MONTH_KEYS.map((mm) => (
                  <option key={mm} value={mm}>
                    {MONTH_NAMES[mm]}
                  </option>
                ))}
              </select>
              <select value={hdposYear} onChange={(e) => setHdposYear(e.target.value)}>
                <option value="">All Years</option>
                {descYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setHdposSearch('');
                  setHdposMonth('');
                  setHdposYear('');
                }}
              >
                Reset
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('hdpos')}
              >
                Export CSV
              </button>
            </div>
          </div>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                <tr>
                  <th>HDPOS Invoice Number</th>
                  <th>Month</th>
                  <th>Year</th>
                  <th>Customer Name</th>
                  <th>Total Qty Sold</th>
                  <th>Total Amount</th>
                  <th>ASP</th>
                </tr>
              </thead>
              <tbody>
                {hdposRows.length === 0 ? (
                  <tr>
                    <td colSpan={7}>No HDPOS invoice records found.</td>
                  </tr>
                ) : (
                  <>
                    {hdposRows.map((item, idx) => (
                      <tr key={`${item.invoiceNumber}-${item.year}-${item.month}-${idx}`}>
                        <td>
                          <b>{item.invoiceNumber}</b>
                        </td>
                        <td>{item.monthLabel}</td>
                        <td>{item.year}</td>
                        <td style={{ textAlign: 'left' }}>{item.customerName}</td>
                        <td>{item.qty}</td>
                        <td>{item.totalAmount.toFixed(2)}</td>
                        <td>{item.asp.toFixed(2)}</td>
                      </tr>
                    ))}
                    <tr className="rep-total-row">
                      <td colSpan={4}>TOTAL</td>
                      <td>{hdposTotals.qty}</td>
                      <td>{hdposTotals.amt.toFixed(2)}</td>
                      <td>{hdposTotals.asp.toFixed(2)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 5. YEAR COMPARISON */}
      {activeRepTab === 'compare' ? (
        <div className="report-card" id="rep-section-compare">
          <div className="report-card-header">
            <h3>
              {rows.length === 0 || compareData.years.length === 0
                ? 'Year Comparison Report (No Data)'
                : `Year Comparison Report: ${compareData.years.join(' vs ')} (Sorted Jan to Dec)`}
            </h3>
            <div className="report-filters">
              <span className="filter-lbl">Quick Presets:</span>
              <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '6px' }}>
                {ascYears.length === 1 ? (
                  <button
                    type="button"
                    className="preset-btn"
                    onClick={() => setSelectedCompareYears([ascYears[0]])}
                  >
                    {ascYears[0]}
                  </button>
                ) : null}
                {ascYears.length >= 2
                  ? ascYears.slice(0, -1).map((y1, idx) => {
                      const y2 = ascYears[idx + 1];
                      return (
                        <button
                          key={`${y1}-${y2}`}
                          type="button"
                          className="preset-btn"
                          onClick={() => setSelectedCompareYears([y1, y2])}
                        >
                          {y1} vs {y2}
                        </button>
                      );
                    })
                  : null}
                {ascYears.length >= 3 ? (
                  <button
                    type="button"
                    className="preset-btn"
                    onClick={() => setSelectedCompareYears([...ascYears])}
                  >
                    All ({ascYears.join(' vs ')})
                  </button>
                ) : null}
              </div>
              <div className="year-checkbox-group">
                {ascYears.length === 0 ? (
                  <span style={{ fontSize: '12px', color: '#64748b' }}>No years in data</span>
                ) : (
                  ascYears.map((y) => (
                    <label key={y} className="year-checkbox-pill">
                      <input
                        type="checkbox"
                        checked={selectedCompareYears.includes(y)}
                        onChange={(e) => toggleCompareYear(y, e.target.checked)}
                      />{' '}
                      {y}
                    </label>
                  ))
                )}
              </div>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('compare')}
              >
                Export CSV
              </button>
            </div>
          </div>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                {rows.length === 0 || compareData.years.length === 0 ? (
                  <tr>
                    <th>Month</th>
                    <th>Status</th>
                  </tr>
                ) : (
                  <>
                    <tr>
                      <th rowSpan={2}>Month</th>
                      {compareData.years.map((yr, idx) => {
                        const palette = ['#1e3a8a', '#0f766e', '#6d28d9', '#be123c', '#0369a1'];
                        return (
                          <th
                            key={yr}
                            colSpan={2}
                            style={{ background: palette[idx % palette.length] }}
                          >
                            {yr}
                          </th>
                        );
                      })}
                      {hasCompDiff ? (
                        <th colSpan={2} style={{ background: '#92400e' }}>
                          Difference ({latestCompYear} vs {baseCompYear})
                        </th>
                      ) : null}
                    </tr>
                    <tr>
                      {compareData.years.map((yr, idx) => {
                        const subPalette = ['#1d4ed8', '#0d9488', '#7c3aed', '#e11d48', '#0284c7'];
                        const bg = subPalette[idx % subPalette.length];
                        return (
                          <React.Fragment key={`${yr}-sub`}>
                            <th style={{ background: bg }}>Qty Sold</th>
                            <th style={{ background: bg }}>Sales Amount</th>
                          </React.Fragment>
                        );
                      })}
                      {hasCompDiff ? (
                        <>
                          <th style={{ background: '#b45309' }}>Qty Diff</th>
                          <th style={{ background: '#b45309' }}>Amount Diff</th>
                        </>
                      ) : null}
                    </tr>
                  </>
                )}
              </thead>
              <tbody>
                {rows.length === 0 || compareData.years.length === 0 ? (
                  <tr>
                    <td colSpan={2}>No data available in Invoice Data Page.</td>
                  </tr>
                ) : (
                  <>
                    {ORDERED_MONTH_KEYS.map((mm) => {
                      const qDiff = hasCompDiff
                        ? compareData.yearMonthData[latestCompYear][mm].qty -
                          compareData.yearMonthData[baseCompYear][mm].qty
                        : 0;
                      const aDiff = hasCompDiff
                        ? compareData.yearMonthData[latestCompYear][mm].amount -
                          compareData.yearMonthData[baseCompYear][mm].amount
                        : 0;
                      return (
                        <tr key={mm}>
                          <td style={{ textAlign: 'left' }}>
                            <b>{MONTH_NAMES[mm]}</b>
                          </td>
                          {compareData.years.map((yr) => (
                            <React.Fragment key={`${mm}-${yr}`}>
                              <td>{compareData.yearMonthData[yr][mm].qty}</td>
                              <td>{compareData.yearMonthData[yr][mm].amount.toFixed(2)}</td>
                            </React.Fragment>
                          ))}
                          {hasCompDiff ? (
                            <>
                              <td className={qDiff > 0 ? 'badge-up' : qDiff < 0 ? 'badge-down' : ''}>
                                {qDiff > 0 ? '+' : ''}
                                {qDiff}
                              </td>
                              <td className={aDiff > 0 ? 'badge-up' : aDiff < 0 ? 'badge-down' : ''}>
                                {aDiff > 0 ? '+' : ''}
                                {aDiff.toFixed(2)}
                              </td>
                            </>
                          ) : null}
                        </tr>
                      );
                    })}
                    <tr className="rep-total-row">
                      <td>TOTAL ({compareData.years.join(' VS ')})</td>
                      {compareData.years.map((yr) => (
                        <React.Fragment key={`tot-${yr}`}>
                          <td>{compareData.yearTotals[yr].qty}</td>
                          <td>{compareData.yearTotals[yr].amount.toFixed(2)}</td>
                        </React.Fragment>
                      ))}
                      {hasCompDiff ? (
                        (() => {
                          const totQ =
                            compareData.yearTotals[latestCompYear].qty -
                            compareData.yearTotals[baseCompYear].qty;
                          const totA =
                            compareData.yearTotals[latestCompYear].amount -
                            compareData.yearTotals[baseCompYear].amount;
                          return (
                            <>
                              <td className={totQ >= 0 ? 'badge-up' : 'badge-down'}>
                                {totQ > 0 ? '+' : ''}
                                {totQ}
                              </td>
                              <td className={totA >= 0 ? 'badge-up' : 'badge-down'}>
                                {totA > 0 ? '+' : ''}
                                {totA.toFixed(2)}
                              </td>
                            </>
                          );
                        })()
                      ) : null}
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 6. SOURCE REPORT */}
      {activeRepTab === 'source' ? (
        <div className="report-card" id="rep-section-source">
          <div className="report-card-header">
            <h3>Source Wise Performance Report</h3>
            <div className="report-filters">
              <span className="filter-lbl">From Date:</span>
              <input type="date" value={srcFrom} onChange={(e) => setSrcFrom(e.target.value)} />
              <span className="filter-lbl">To Date:</span>
              <input type="date" value={srcTo} onChange={(e) => setSrcTo(e.target.value)} />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setSrcFrom('');
                  setSrcTo('');
                }}
              >
                Reset
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('source')}
              >
                Export CSV
              </button>
            </div>
          </div>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                <tr>
                  <th>SOURCE</th>
                  <th>TOTAL INVOICE</th>
                  <th>TOTAL QTY</th>
                  <th>TOTAL AMOUNT</th>
                  <th>AVERAGE INVOICE AMOUNT</th>
                  <th>AVERAGE PRICE PER PIECE</th>
                  <th>AVERAGE QTY PER INVOICE</th>
                </tr>
              </thead>
              <tbody>
                {sourceRows.length === 0 ? (
                  <tr>
                    <td colSpan={7}>No source records found for the selected date range.</td>
                  </tr>
                ) : (
                  <>
                    {sourceRows.map((item) => (
                      <tr key={item.source}>
                        <td style={{ textAlign: 'left' }}>
                          <b>{item.source}</b>
                        </td>
                        <td>{item.invCount}</td>
                        <td>{item.qty}</td>
                        <td>{item.totalAmount.toFixed(2)}</td>
                        <td>{item.avgInvAmt.toFixed(2)}</td>
                        <td>{item.avgPricePerPiece.toFixed(2)}</td>
                        <td>{item.avgQtyPerInv.toFixed(2)}</td>
                      </tr>
                    ))}
                    <tr className="rep-total-row">
                      <td>TOTAL</td>
                      <td>{sourceTotals.inv}</td>
                      <td>{sourceTotals.qty}</td>
                      <td>{sourceTotals.amt.toFixed(2)}</td>
                      <td>{sourceTotals.avgInv.toFixed(2)}</td>
                      <td>{sourceTotals.avgPiece.toFixed(2)}</td>
                      <td>{sourceTotals.avgQtyInv.toFixed(2)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 7. CUSTOMER TYPE REPORT */}
      {activeRepTab === 'custtype' ? (
        <div className="report-card" id="rep-section-custtype">
          <div className="report-card-header">
            <h3>Customer Type Report: OLD vs NEW Customers &amp; Sales Person Comparison</h3>
            <div className="report-filters">
              <span className="filter-lbl">From Date:</span>
              <input type="date" value={ctFrom} onChange={(e) => setCtFrom(e.target.value)} />
              <span className="filter-lbl">To Date:</span>
              <input type="date" value={ctTo} onChange={(e) => setCtTo(e.target.value)} />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCtFrom('');
                  setCtTo('');
                }}
              >
                Reset
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('custtype')}
              >
                Export CSV
              </button>
            </div>
          </div>

          <div className="cust-type-winner-banner">
            <div>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#475569',
                  textTransform: 'uppercase',
                }}
              >
                Date Range Dominance Indicator
              </div>
              <div
                style={{
                  fontSize: '15px',
                  fontWeight: 800,
                  color: 'var(--navy)',
                  marginTop: '2px',
                }}
              >
                {winnerText}
              </div>
            </div>
            <div className={winnerBadgeClass}>{winnerBadgeText}</div>
          </div>

          <div className="kpi-grid">
            <div className="kpi-box">
              <div className="kpi-title">NEW Customers vs OLD</div>
              <div className="kpi-val" style={{ color: '#15803d' }}>
                {custTypeStats.newCount} NEW / {custTypeStats.oldCount} OLD
              </div>
              <div className="kpi-sub">Total Unique Customers: {totCustAll}</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-title">Orders (NEW vs OLD)</div>
              <div className="kpi-val">{totOrdersAll}</div>
              <div className="kpi-sub">
                NEW: {custTypeStats.newOrders} | OLD: {custTypeStats.oldOrders}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-title">Total Sold Qty</div>
              <div className="kpi-val">{totQtyAll}</div>
              <div className="kpi-sub">
                NEW: {custTypeStats.newQty} | OLD: {custTypeStats.oldQty}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-title">Total Sales Amount</div>
              <div className="kpi-val">{totAmtAll.toFixed(2)}</div>
              <div className="kpi-sub">
                NEW: {custTypeStats.newAmt.toFixed(2)} | OLD: {custTypeStats.oldAmt.toFixed(2)}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-title">ASP (Avg Selling Price)</div>
              <div className="kpi-val">{overallCustAsp.toFixed(2)}</div>
              <div className="kpi-sub">
                NEW ASP: {custTypeStats.newAsp.toFixed(2)} | OLD ASP:{' '}
                {custTypeStats.oldAsp.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="cust-type-analytics-grid">
            <div className="chart-panel">
              <div className="chart-panel-top">
                <h4>NEW vs OLD Customers Graph (Date Range)</h4>
                <div className="metric-toggle-btns">
                  <button
                    type="button"
                    className={`metric-btn ${chartMetric === 'customers' ? 'active' : ''}`}
                    onClick={() => setChartMetric('customers')}
                  >
                    Customers
                  </button>
                  <button
                    type="button"
                    className={`metric-btn ${chartMetric === 'orders' ? 'active' : ''}`}
                    onClick={() => setChartMetric('orders')}
                  >
                    Orders
                  </button>
                  <button
                    type="button"
                    className={`metric-btn ${chartMetric === 'amount' ? 'active' : ''}`}
                    onClick={() => setChartMetric('amount')}
                  >
                    Amount
                  </button>
                </div>
              </div>
              <div className="chart-canvas-wrap">
                <canvas ref={chartCanvasRef} />
              </div>
            </div>

            <div className="chart-panel">
              <div className="chart-panel-top">
                <h4>Sales Person Comparison (NEW vs OLD)</h4>
              </div>
              <div className="rep-table-wrap">
                <table className="rep-table">
                  <thead>
                    <tr>
                      <th>Sales Person</th>
                      <th>NEW Cust / Orders</th>
                      <th>OLD Cust / Orders</th>
                      <th>Total Qty</th>
                      <th>Total Amount</th>
                      <th>ASP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {custTypeStats.salesPersons.length === 0 ? (
                      <tr>
                        <td colSpan={6}>No sales person data in range.</td>
                      </tr>
                    ) : (
                      <>
                        {custTypeStats.salesPersons.map((sp) => (
                          <tr key={sp.name}>
                            <td style={{ textAlign: 'left' }}>
                              <b>{sp.name}</b>
                            </td>
                            <td>
                              {sp.newCustCount} / {sp.newOrderCount}
                            </td>
                            <td>
                              {sp.oldCustCount} / {sp.oldOrderCount}
                            </td>
                            <td>{sp.qty}</td>
                            <td>{sp.amount.toFixed(2)}</td>
                            <td>{sp.asp.toFixed(2)}</td>
                          </tr>
                        ))}
                        <tr className="rep-total-row">
                          <td colSpan={3}>TOTAL SALES TEAM</td>
                          <td>{totQtyAll}</td>
                          <td>{totAmtAll.toFixed(2)}</td>
                          <td>{overallCustAsp.toFixed(2)}</td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="rep-table-wrap" style={{ marginBottom: '14px' }}>
            <table className="rep-table">
              <thead>
                <tr>
                  <th>Customer Type</th>
                  <th>Customers Count</th>
                  <th>Orders Count</th>
                  <th>Total Sold Qty</th>
                  <th>Total Amount</th>
                  <th>ASP (Avg Selling Price)</th>
                  <th>Customer Share (%)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ textAlign: 'left' }}>
                    <span style={{ color: '#15803d', fontWeight: 800 }}>NEW</span>
                  </td>
                  <td>
                    <b>{custTypeStats.newCount}</b>
                  </td>
                  <td>{custTypeStats.newOrders}</td>
                  <td>{custTypeStats.newQty}</td>
                  <td>{custTypeStats.newAmt.toFixed(2)}</td>
                  <td>{custTypeStats.newAsp.toFixed(2)}</td>
                  <td>{newShare.toFixed(1)}%</td>
                </tr>
                <tr>
                  <td style={{ textAlign: 'left' }}>
                    <span style={{ color: '#1e40af', fontWeight: 800 }}>OLD</span>
                  </td>
                  <td>
                    <b>{custTypeStats.oldCount}</b>
                  </td>
                  <td>{custTypeStats.oldOrders}</td>
                  <td>{custTypeStats.oldQty}</td>
                  <td>{custTypeStats.oldAmt.toFixed(2)}</td>
                  <td>{custTypeStats.oldAsp.toFixed(2)}</td>
                  <td>{oldShare.toFixed(1)}%</td>
                </tr>
                <tr className="rep-total-row">
                  <td>TOTAL (NEW + OLD)</td>
                  <td>{totCustAll}</td>
                  <td>{totOrdersAll}</td>
                  <td>{totQtyAll}</td>
                  <td>{totAmtAll.toFixed(2)}</td>
                  <td>{overallCustAsp.toFixed(2)}</td>
                  <td>{(newShare + oldShare).toFixed(1)}%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 8. SHIPPING TYPE REPORT */}
      {activeRepTab === 'shipping' ? (
        <div className="report-card" id="rep-section-shipping">
          <div className="report-card-header">
            <h3>Shipping Type Report</h3>
            <div className="report-filters">
              <span className="filter-lbl">From Date:</span>
              <input type="date" value={shipFrom} onChange={(e) => setShipFrom(e.target.value)} />
              <span className="filter-lbl">To Date:</span>
              <input type="date" value={shipTo} onChange={(e) => setShipTo(e.target.value)} />
              <span className="filter-lbl">From Year:</span>
              <select value={shipYearFrom} onChange={(e) => setShipYearFrom(e.target.value)}>
                <option value="">All</option>
                {ascYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <span className="filter-lbl">To Year:</span>
              <select value={shipYearTo} onChange={(e) => setShipYearTo(e.target.value)}>
                <option value="">All</option>
                {ascYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setShipFrom('');
                  setShipTo('');
                  setShipYearFrom('');
                  setShipYearTo('');
                }}
              >
                Reset
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => exportCurrentReportCsv('shipping')}
              >
                Export CSV
              </button>
            </div>
          </div>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                <tr>
                  <th>SHIPPING TYPE</th>
                  <th>TOTAL INVOICE</th>
                  <th>TOTAL QTY</th>
                  <th>TOTAL BEFORE SHIPPING CHARGES</th>
                  <th>SHIPPING CHARGES</th>
                  <th>TOTAL AFTER SHIPPING CHARGES</th>
                </tr>
              </thead>
              <tbody>
                {shippingRows.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      No shipping type records found for the selected date / year range.
                    </td>
                  </tr>
                ) : (
                  <>
                    {shippingRows.map((item) => (
                      <tr key={item.shippingType}>
                        <td style={{ textAlign: 'left' }}>
                          <b>{item.shippingType}</b>
                        </td>
                        <td>{item.invCount}</td>
                        <td>{item.qty}</td>
                        <td>{item.beforeShipping.toFixed(2)}</td>
                        <td>{item.shippingCharges.toFixed(2)}</td>
                        <td>
                          <b>{item.afterShipping.toFixed(2)}</b>
                        </td>
                      </tr>
                    ))}
                    <tr className="rep-total-row">
                      <td>TOTAL</td>
                      <td>{shippingTotals.inv}</td>
                      <td>{shippingTotals.qty}</td>
                      <td>{shippingTotals.before.toFixed(2)}</td>
                      <td>{shippingTotals.ship.toFixed(2)}</td>
                      <td>{shippingTotals.after.toFixed(2)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
};
