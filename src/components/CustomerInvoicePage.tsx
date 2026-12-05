import React, { useEffect, useMemo, useState } from 'react';
import { exportRowsToCsv, getOrderTotalShipping } from '../lib/invoiceUtils';
import type { InvoiceRow } from '../types/invoice';
import { ConfirmModal } from './ConfirmModal';

interface CustomerInvoicePageProps {
  rows: InvoiceRow[];
  logoDataUrl: string;
  logoLocked: boolean;
  qrDataUrl: string;
  qrLocked: boolean;
  onLockLogo: (dataUrl: string) => void;
  onLockQr: (dataUrl: string) => void;
  onBatchPatchRows: (patches: Array<{ rowId: string; patch: Partial<InvoiceRow> }>) => void;
  onToast: (msg: string) => void;
}

function formatFullDate(dateStr: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export const CustomerInvoicePage: React.FC<CustomerInvoicePageProps> = ({
  rows,
  logoDataUrl,
  logoLocked,
  qrDataUrl,
  qrLocked,
  onLockLogo,
  onLockQr,
  onBatchPatchRows,
  onToast,
}) => {
  const uniqueOrderIds = useMemo(
    () => Array.from(new Set(rows.map((r) => r.orderId).filter(Boolean))),
    [rows]
  );

  const [orderInput, setOrderInput] = useState<string>(() => uniqueOrderIds[0] || '');
  const [localShippingFee, setLocalShippingFee] = useState<number>(0);
  const [confirmType, setConfirmType] = useState<'print' | 'export' | null>(null);
  const [pendingLogoUpload, setPendingLogoUpload] = useState<string | null>(null);
  const [pendingQrUpload, setPendingQrUpload] = useState<string | null>(null);

  useEffect(() => {
    if (!orderInput && uniqueOrderIds.length > 0) {
      setOrderInput(uniqueOrderIds[0]);
    }
  }, [orderInput, uniqueOrderIds]);

  const matched = useMemo(() => {
    const q = orderInput.trim().toLowerCase();
    if (!q) return [];
    return rows.filter((r) => (r.orderId || '').trim().toLowerCase() === q);
  }, [rows, orderInput]);

  const first = matched[0] || null;
  const fetchedShipping = useMemo(() => getOrderTotalShipping(matched), [matched]);

  const calculation = useMemo(() => {
    let totalQty = 0;
    let totalTaxable = 0;
    let totalDiscount = 0;
    let totalVat = 0;
    let itemsGrandTotal = 0;

    const lineItems = matched.map((item, idx) => {
      const qty = parseFloat(String(item.qty)) || 1;
      const unitBefore = parseFloat(String(item.price)) || 0;
      const discAmt = parseFloat(String(item.discount)) || 0;
      const discPct = unitBefore > 0 ? `${((discAmt / unitBefore) * 100).toFixed(0)}%` : '';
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

      return {
        idx: idx + 1,
        modelNumber: item.modelNumber,
        size: item.size || item.hdposSize,
        colour: item.colour,
        qty,
        unitBefore,
        discAmt,
        discPct,
        unitAfter,
        lineTaxable,
        lineVat,
        lineTotalIncVat,
      };
    });

    const grandTotal = itemsGrandTotal + localShippingFee + fetchedShipping;
    return {
      lineItems,
      totalQty,
      totalTaxable,
      totalDiscount,
      totalVat,
      grandTotal,
    };
  }, [matched, localShippingFee, fetchedShipping]);

  const syncOrderField = (field: keyof InvoiceRow, val: string) => {
    if (matched.length === 0) return;
    onBatchPatchRows(matched.map((r) => ({ rowId: r.id, patch: { [field]: val } })));
  };

  const handleExtraShippingChange = (val: string) => {
    if (matched.length === 0) return;
    const num = parseFloat(val) || 0;
    onBatchPatchRows(
      matched.map((r, idx) => ({
        rowId: r.id,
        patch: { shippingCharges: idx === 0 ? num : 0 },
      }))
    );
  };

  const handleConfirmAction = () => {
    const action = confirmType;
    setConfirmType(null);
    if (action === 'print') {
      const origTitle = document.title;
      document.title = ' ';
      window.print();
      window.setTimeout(() => {
        document.title = origTitle;
      }, 500);
    } else if (action === 'export') {
      const targetId = orderInput.trim();
      const rowsToExport = targetId
        ? rows.filter((r) => (r.orderId || '').trim().toLowerCase() === targetId.toLowerCase())
        : rows;
      if (rowsToExport.length === 0) {
        onToast(`No records found for Order ID: ${targetId}`);
        return;
      }
      exportRowsToCsv(rowsToExport, targetId);
      onToast('CSV exported cleanly for Excel.');
    }
  };

  const handleOneTimeImageSelect = (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'logo' | 'qr'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('Please select a valid PNG, JPG, WEBP, or GIF image.');
      return;
    }
    if (file.size > 2.5 * 1024 * 1024) {
      onToast('Image file must be under 2.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (evt) => {
      const result = evt.target?.result;
      if (typeof result === 'string') {
        if (kind === 'logo') setPendingLogoUpload(result);
        else setPendingQrUpload(result);
      }
    };
    reader.readAsDataURL(file);
  };

  const emptyPads = Math.max(0, 14 - calculation.lineItems.length);

  return (
    <div className="invoice-view-page">
      <div className="invoice-controls">
        <div className="search-box">
          <label style={{ fontWeight: 700, fontSize: '14px', color: 'var(--navy)' }}>
            Select / Enter Order ID:
          </label>
          <input
            type="text"
            list="order-id-list"
            placeholder="e.g. U4239"
            value={orderInput}
            onChange={(e) => setOrderInput(e.target.value)}
          />
          <datalist id="order-id-list">
            {uniqueOrderIds.map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
          <span className="fetched-badge">
            {matched.length > 0
              ? `Live Synced Order ${first?.orderId}`
              : orderInput.trim()
                ? `Order "${orderInput}" Not Found`
                : 'Select an Order ID'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {!logoLocked ? (
            <label className="btn btn-warn hide-in-pdf" style={{ cursor: 'pointer' }}>
              Change SARA Logo (1-Time)
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                style={{ display: 'none' }}
                onChange={(e) => handleOneTimeImageSelect(e, 'logo')}
              />
            </label>
          ) : null}
          {!qrLocked ? (
            <label className="btn btn-warn hide-in-pdf" style={{ cursor: 'pointer' }}>
              Change QR Code (1-Time)
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                style={{ display: 'none' }}
                onChange={(e) => handleOneTimeImageSelect(e, 'qr')}
              />
            </label>
          ) : null}
          <button type="button" className="btn btn-success" onClick={() => setConfirmType('print')}>
            Print / Save PDF
          </button>
          <button type="button" className="btn btn-info" onClick={() => setConfirmType('export')}>
            Save &amp; Export CSV
          </button>
        </div>
      </div>

      <div className="invoice-sheet" id="invoice-sheet-print">
        <div className="inv-sidebar">
          <div className="sara-logo-circle">
            {logoDataUrl ? (
              <img src={logoDataUrl} alt="SARA Logo" />
            ) : (
              <>
                <div className="sara-logo-s">S</div>
                <div className="sara-logo-txt">sara</div>
              </>
            )}
          </div>
          <div className="inv-company-name">SARA PLAZA</div>
          <div className="inv-company-sub">TRADING CO LLC</div>
          <div className="inv-trn">TRN : 100225373800003</div>

          <div className="inv-flags">
            <div className="flag-row">
              <span>🇦🇪</span>
              <span>🇴🇲</span>
              <span>🇸🇦</span>
              <span>🇰🇼</span>
            </div>
            <div className="country-row">UAE | OMAN | SAUDIA | KUWAIT</div>
          </div>

          <div className="inv-address">
            207, Al Zaarouni Building,
            <br />
            Opp Police Parking, Gold
            <br />
            Souq Gate No. 2, Deira, Dubai
          </div>

          <div className="inv-contact">
            <div className="inv-contact-item">
              <span className="inv-icon">🌐</span>
              <span>www.saraarabia.com</span>
            </div>
            <div className="inv-contact-item">
              <span className="inv-icon">M</span>
              <span>saraarabia.ecommerce@gmail.com</span>
            </div>
            <div className="inv-contact-item">
              <span className="inv-icon">📞</span>
              <span>+971554426610</span>
            </div>
          </div>

          <div className="inv-qr-section">
            <div className="social-col">
              <span className="inv-icon">📷</span>
              <span className="inv-icon">f</span>
              <span className="inv-icon">▶</span>
            </div>
            <div className="qr-box">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="QR Code" />
              ) : (
                <svg viewBox="0 0 100 100" width="98" height="98">
                  <rect width="100" height="100" fill="#fff" />
                  <rect x="6" y="6" width="26" height="26" fill="none" stroke="#16a34a" strokeWidth="5" />
                  <rect x="13" y="13" width="12" height="12" fill="#16a34a" />
                  <rect x="68" y="6" width="26" height="26" fill="none" stroke="#16a34a" strokeWidth="5" />
                  <rect x="75" y="13" width="12" height="12" fill="#16a34a" />
                  <rect x="6" y="68" width="26" height="26" fill="none" stroke="#16a34a" strokeWidth="5" />
                  <rect x="13" y="75" width="12" height="12" fill="#16a34a" />
                  <rect x="40" y="8" width="6" height="14" fill="#16a34a" />
                  <rect x="52" y="12" width="8" height="8" fill="#16a34a" />
                  <rect x="8" y="42" width="14" height="6" fill="#16a34a" />
                  <rect x="28" y="40" width="8" height="16" fill="#16a34a" />
                  <rect x="64" y="42" width="12" height="6" fill="#16a34a" />
                  <rect x="82" y="40" width="10" height="14" fill="#16a34a" />
                  <rect x="42" y="66" width="12" height="10" fill="#16a34a" />
                  <rect x="62" y="64" width="8" height="24" fill="#16a34a" />
                  <rect x="76" y="74" width="16" height="8" fill="#16a34a" />
                  <rect x="40" y="84" width="16" height="8" fill="#16a34a" />
                  <circle cx="50" cy="50" r="11" fill="#fff" stroke="#16a34a" strokeWidth="2" />
                  <rect
                    x="45"
                    y="45"
                    width="10"
                    height="10"
                    rx="2"
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth="1.8"
                  />
                  <circle cx="50" cy="50" r="2" fill="#16a34a" />
                </svg>
              )}
            </div>
          </div>

          <div className="thank-you-box">
            <div className="ty-script">Thank You</div>
            <div className="ty-sub">FOR YOUR PURCHASE</div>
            <div className="ty-italic">
              We know the world is full of choices,
              <br />
              thank you for choosing us!
            </div>
          </div>
        </div>

        <div className="inv-main">
          <div>
            <div className="inv-top-header">
              <div className="customer-bill-box">
                <div>
                  <b>Customer Name:</b> <span>{first?.customerName || '-'}</span>
                </div>
                <div>
                  <b>Address:</b> <span>{first?.customerAddress || '-'}</span>
                </div>
                <div>
                  <b>Country:</b> <span>{first?.customerCountry || '-'}</span>
                </div>
                <div>
                  <b>Mobile Number:</b> <span>{first?.mobileNumber || '-'}</span>
                </div>
              </div>
              <div className="inv-title-center">TAX INVOICE</div>
              <div className="inv-meta-tables">
                <table className="meta-tbl">
                  <tbody>
                    <tr>
                      <td className="lbl">ORDER ID :</td>
                      <td className="val">{first?.orderId || orderInput || '-'}</td>
                    </tr>
                  </tbody>
                </table>
                <table className="meta-tbl">
                  <tbody>
                    <tr>
                      <td className="lbl">DATE :</td>
                      <td className="val">
                        {first ? formatFullDate(first.dateOfInvoice) : '-'}
                      </td>
                    </tr>
                    <tr>
                      <td className="lbl">INVOICE NO :</td>
                      <td className="val">{first?.hdposInvoiceNumber || '-'}</td>
                    </tr>
                    <tr>
                      <td className="lbl">Payment Mode :</td>
                      <td className="val">
                        <input
                          type="text"
                          className="inv-inline-input"
                          placeholder="Fetched from Data"
                          value={first?.paymentMode || ''}
                          onChange={(e) => syncOrderField('paymentMode', e.target.value)}
                        />
                      </td>
                    </tr>
                    <tr>
                      <td className="lbl">Delivery From :</td>
                      <td className="val">
                        <input
                          type="text"
                          className="inv-inline-input"
                          placeholder="Fetched from Data"
                          value={first?.delivery || ''}
                          onChange={(e) => syncOrderField('delivery', e.target.value)}
                        />
                      </td>
                    </tr>
                    <tr className="highlight-yellow">
                      <td className="lbl">Sales Executive :</td>
                      <td className="val">{first?.salesExecutive || '-'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <table className="inv-items-tbl">
              <thead>
                <tr>
                  <th style={{ width: '42px' }}>SR No</th>
                  <th style={{ width: '130px' }}>Description</th>
                  <th style={{ width: '55px' }}>Size</th>
                  <th style={{ width: '70px' }}>Colour</th>
                  <th style={{ width: '42px' }}>QTY</th>
                  <th style={{ width: '75px' }}>
                    UNIT PRICE
                    <br />
                    <span style={{ fontSize: '8px', fontWeight: 400 }}>(Before Disc)</span>
                  </th>
                  <th style={{ width: '65px' }}>DISCOUNT</th>
                  <th style={{ width: '65px' }}>
                    DISCOUNT
                    <br />%
                  </th>
                  <th style={{ width: '75px' }}>
                    UNIT PRICE
                    <br />
                    <span style={{ fontSize: '8px', fontWeight: 400 }}>(After Disc)</span>
                  </th>
                  <th style={{ width: '70px' }}>
                    Taxable
                    <br />
                    Value
                  </th>
                  <th style={{ width: '42px' }}>
                    Vat
                    <br />%
                  </th>
                  <th style={{ width: '65px' }}>
                    VAT
                    <br />
                    Amount
                  </th>
                  <th style={{ width: '95px' }}>
                    TOTAL AMOUNT
                    <br />
                    <span style={{ fontSize: '8px', fontWeight: 400 }}>(Inc VAT)</span>
                  </th>
                </tr>
                <tr className="ar-sub">
                  <th>رقم س</th>
                  <th>التفاصيل</th>
                  <th>مقاس</th>
                  <th>لون</th>
                  <th>الكمية</th>
                  <th>السعر قبل خصم</th>
                  <th>تخفيض</th>
                  <th>تخفيض %</th>
                  <th>السعر بعد الخصم</th>
                  <th>السعر بعد الخصم</th>
                  <th>ضريبة</th>
                  <th>ضريبة</th>
                  <th>المبلغ الإجمالية</th>
                </tr>
              </thead>
              <tbody>
                {calculation.lineItems.map((item) => (
                  <tr key={item.idx}>
                    <td>{item.idx}</td>
                    <td>{item.modelNumber}</td>
                    <td>{item.size}</td>
                    <td>{item.colour}</td>
                    <td>{item.qty}</td>
                    <td>{item.unitBefore.toFixed(2)}</td>
                    <td>{item.discAmt > 0 ? item.discAmt.toFixed(2) : ''}</td>
                    <td>{item.discAmt > 0 ? item.discPct : ''}</td>
                    <td>{item.unitAfter.toFixed(1)}</td>
                    <td>{item.lineTaxable.toFixed(2)}</td>
                    <td>5%</td>
                    <td>{item.lineVat.toFixed(2)}</td>
                    <td>{item.lineTotalIncVat.toFixed(2)} د.إ</td>
                  </tr>
                ))}
                {Array.from({ length: emptyPads }).map((_, i) => (
                  <tr key={`pad-${i}`}>
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td>-</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="shipping-bar">
              <div className="ship-lbl">Shipping charge / رسوم الشحن :</div>
              <div className="ship-val">
                <input
                  type="number"
                  step="0.01"
                  className="ship-charge-input"
                  value={localShippingFee}
                  onChange={(e) => setLocalShippingFee(parseFloat(e.target.value) || 0)}
                />{' '}
                <span>AED via Flat rate</span>
              </div>
            </div>

            <div
              className={`extra-charges-bar ${fetchedShipping === 0 ? 'is-zero-charge' : ''}`}
            >
              <span className="hide-in-pdf" style={{ color: '#0c1f3f' }}>
                Add Shipping Charges:
              </span>
              <input
                type="text"
                className="extra-charge-label-inp"
                placeholder="Charge Name (e.g. Shipping Charges)"
                value={fetchedShipping > 0 ? first?.shippingType || 'Shipping Charges' : first?.shippingType || ''}
                onChange={(e) => syncOrderField('shippingType', e.target.value)}
              />
              <input
                type="number"
                step="0.01"
                className="extra-charge-amt-inp"
                value={fetchedShipping}
                onChange={(e) => handleExtraShippingChange(e.target.value)}
              />
              <span>AED</span>
            </div>
          </div>

          <div>
            <div className="inv-bottom-grid">
              <div className="vat-summary-box">
                <div className="vat-header-title">VAT Details -100225373800003</div>
                <table className="vat-tbl">
                  <thead>
                    <tr>
                      <th>VAT</th>
                      <th>Amount</th>
                      <th>Vat Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>5%</td>
                      <td>{calculation.totalTaxable.toFixed(2)}</td>
                      <td>{calculation.totalVat.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td style={{ fontSize: '8.5px' }}>
                        Net
                        <br />
                        Amount
                      </td>
                      <td>{calculation.totalTaxable.toFixed(2)}</td>
                      <td>{calculation.totalVat.toFixed(2)}</td>
                    </tr>
                  </tbody>
                </table>
                <div className="terms-list">
                  * We offer return or exchange within the first 15 days of your purchase.
                  <br />
                  * Item must be unused and in the same condition that you received it.
                  <br />* The item must be in the original packaging.
                </div>
              </div>

              <div className="totals-right-box">
                <table className="totals-tbl">
                  <tbody>
                    <tr>
                      <td className="t-lbl">QTY / إجمالي الكمية :</td>
                      <td className="t-val">{calculation.totalQty}</td>
                    </tr>
                    <tr>
                      <td className="t-lbl">SUBTOTAL / المجموع الفرعي :</td>
                      <td className="t-val">{calculation.totalTaxable.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td className="t-lbl">DISCOUNT / تخفيض :</td>
                      <td className="t-val">
                        {calculation.totalDiscount > 0 ? calculation.totalDiscount.toFixed(2) : ''}
                      </td>
                    </tr>
                    <tr>
                      <td className="t-lbl">VAT / ضريبة :</td>
                      <td className="t-val">{calculation.totalVat.toFixed(2)}</td>
                    </tr>
                  </tbody>
                </table>

                <div className="grand-total-bar">
                  <span>GRAND TOTAL</span>
                  <span>{calculation.grandTotal.toFixed(2)} د.إ</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmType !== null}
        title={confirmType === 'print' ? 'Print / Save PDF' : 'Save & Export Order'}
        message={
          confirmType === 'print'
            ? 'Do you want to print or save this invoice as PDF?'
            : 'Export this Order ID invoice data to CSV (.csv)?'
        }
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmType(null)}
      />

      <ConfirmModal
        open={pendingLogoUpload !== null}
        title="Set SARA Logo Permanently (One-Time Only)"
        message="You can only change the SARA Logo once. Once confirmed, this logo will sync to all users and cannot be changed again. Continue?"
        confirmLabel="Yes, Set Logo Permanently"
        onConfirm={() => {
          if (pendingLogoUpload) {
            onLockLogo(pendingLogoUpload);
            onToast('SARA Logo saved permanently and locked.');
          }
          setPendingLogoUpload(null);
        }}
        onCancel={() => setPendingLogoUpload(null)}
      />

      <ConfirmModal
        open={pendingQrUpload !== null}
        title="Set QR Code Permanently (One-Time Only)"
        message="You can only change the QR Code once. Once confirmed, this QR code will sync to all users and cannot be changed again. Continue?"
        confirmLabel="Yes, Set QR Code Permanently"
        onConfirm={() => {
          if (pendingQrUpload) {
            onLockQr(pendingQrUpload);
            onToast('QR Code saved permanently and locked.');
          }
          setPendingQrUpload(null);
        }}
        onCancel={() => setPendingQrUpload(null)}
      />
    </div>
  );
};
