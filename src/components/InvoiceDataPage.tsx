import React, { useMemo, useRef, useState } from 'react';
import {
  exportRowsToCsv,
  getOrderTotalShipping,
  normalizePhone,
  normalizeRow,
  parseImportedFile,
} from '../lib/invoiceUtils';
import type { InvoiceRow } from '../types/invoice';
import { ConfirmModal } from './ConfirmModal';

interface InvoiceDataPageProps {
  rows: InvoiceRow[];
  defaultSalesExec: string;
  onInsertRow: (row: InvoiceRow, index?: number) => void;
  onInsertManyRows: (rows: InvoiceRow[], index: number, replaceIndex?: number) => void;
  onUpdateRow: (rowId: string, patch: Partial<InvoiceRow>, immediate?: boolean) => void;
  onBatchPatchRows: (patches: Array<{ rowId: string; patch: Partial<InvoiceRow> }>) => void;
  onDeleteRow: (rowId: string) => void;
  onReplaceAllRows: (rows: InvoiceRow[]) => void;
  onUpdateDefaultExec: (execName: string) => void;
  onSelectOrderForInvoice: (orderId: string) => void;
  onToast: (msg: string) => void;
}

interface OrderModalItemDraft {
  key: string;
  modelNumber: string;
  size: string;
  hdposSize: string;
  colour: string;
  qty: number;
  price: number;
  discount: number;
  newPrice: number;
}

export const InvoiceDataPage: React.FC<InvoiceDataPageProps> = ({
  rows,
  defaultSalesExec,
  onInsertRow,
  onInsertManyRows,
  onUpdateRow,
  onBatchPatchRows,
  onDeleteRow,
  onReplaceAllRows,
  onUpdateDefaultExec,
  onToast,
}) => {
  // Filters
  const [fMobile, setFMobile] = useState('');
  const [fOrder, setFOrder] = useState('');
  const [fModel, setFModel] = useState('');
  const [fSource, setFSource] = useState('');
  const [fCustType, setFCustType] = useState('');
  const [fStatus, setFStatus] = useState('');

  // Quick HDPOS Status
  const [quickHdposInv, setQuickHdposInv] = useState('');
  const [quickHdposStatus, setQuickHdposStatus] = useState<'YES' | 'NO'>('YES');

  // Pagination
  const [rowsPerPageMode, setRowsPerPageMode] = useState<string>('ALL');
  const [currentDataPage, setCurrentDataPage] = useState<number>(1);

  // Import file input ref
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Confirmations
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [pendingImportRows, setPendingImportRows] = useState<InvoiceRow[] | null>(null);

  // Permanent Sales Executive Modal
  const [pendingExecName, setPendingExecName] = useState('');

  // New Customer Modal
  const [newCustModal, setNewCustModal] = useState<{
    rowId: string;
    mobile: string;
    name: string;
    address: string;
    country: string;
    email: string;
    type: 'NEW' | 'OLD';
    source: string;
  } | null>(null);

  // Order ID Multi-Item Modal
  const [orderModal, setOrderModal] = useState<{
    rowId: string;
    rowIndex: number;
    customerBadge: string;
    nextSno: number;
    orderId: string;
    dateOfInvoice: string;
    hdposInvoiceNumber: string;
    source: string;
    customerType: 'NEW' | 'OLD';
    shippingType: string;
    shippingCharges: number;
    paymentMode: string;
    delivery: string;
    items: OrderModalItemDraft[];
  } | null>(null);

  const suppressOrderModalRef = useRef(false);

  // Stats
  const stats = useMemo(() => {
    let yesCount = 0;
    const newCustomers = new Set<string>();
    const oldCustomers = new Set<string>();
    rows.forEach((r) => {
      if ((r.hdposSaleStatus || '').trim().toUpperCase() === 'YES') yesCount++;
      const custKey = (r.customerName || '').trim().toLowerCase();
      if (!custKey) return;
      if ((r.customerType || '').trim().toUpperCase() === 'OLD') oldCustomers.add(custKey);
      else newCustomers.add(custKey);
    });
    return {
      total: rows.length,
      yes: yesCount,
      no: rows.length - yesCount,
      newCust: newCustomers.size,
      oldCust: oldCustomers.size,
    };
  }, [rows]);

  // Filtered indices
  const filteredEntries = useMemo(() => {
    const fm = fMobile.trim().toLowerCase();
    const fo = fOrder.trim().toLowerCase();
    const fmo = fModel.trim().toLowerCase();
    const fs = fSource.trim().toLowerCase();

    const list: Array<{ row: InvoiceRow; idx: number }> = [];
    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const st = (row.hdposSaleStatus || '').trim().toUpperCase();
      const ct = (row.customerType || 'NEW').trim().toUpperCase();
      if (fm && !(row.mobileNumber || '').toLowerCase().includes(fm)) continue;
      if (fo && !(row.orderId || '').toLowerCase().includes(fo)) continue;
      if (fmo && !(row.modelNumber || '').toLowerCase().includes(fmo)) continue;
      if (fs && !(row.source || '').toLowerCase().includes(fs)) continue;
      if (fCustType && ct !== fCustType) continue;
      if (fStatus === 'YES' && st !== 'YES') continue;
      if (fStatus === 'NO' && st === 'YES') continue;
      list.push({ row, idx });
    }
    return list;
  }, [rows, fMobile, fOrder, fModel, fSource, fCustType, fStatus]);

  const totalFiltered = filteredEntries.length;
  const pageSize = rowsPerPageMode === 'ALL' ? totalFiltered || 1 : parseInt(rowsPerPageMode, 10) || 250;
  const totalDataPages = rowsPerPageMode === 'ALL' ? 1 : Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(currentDataPage, totalDataPages);
  const startPos = rowsPerPageMode === 'ALL' ? 0 : (safePage - 1) * pageSize;
  const endPos = rowsPerPageMode === 'ALL' ? totalFiltered : Math.min(totalFiltered, startPos + pageSize);
  const visibleEntries = filteredEntries.slice(startPos, endPos);

  const getNextSerialNumber = () => {
    if (rows.length === 0) return '1';
    const lastSNo = parseInt(rows[rows.length - 1].sNo, 10);
    if (!Number.isNaN(lastSNo)) return String(lastSNo + 1);
    return String(rows.length + 1);
  };

  const getSequentialStartSNo = (rowIndex: number) => {
    const numericSnos = rows.map((r) => parseInt(r.sNo, 10)).filter((n) => !Number.isNaN(n) && n > 0);
    if (rowIndex > 0 && rows[rowIndex - 1]) {
      const prevNum = parseInt(rows[rowIndex - 1].sNo, 10);
      if (!Number.isNaN(prevNum) && prevNum > 0) return prevNum + 1;
    }
    if (numericSnos.length > 0) return Math.max(...numericSnos) + 1;
    return rowIndex + 1;
  };

  const focusCell = (rowId: string, className: string) => {
    window.setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>(`#row-${rowId} .${className}`);
      if (el) {
        el.focus();
        el.select?.();
      }
    }, 35);
  };

  const handleAddNewRow = () => {
    const newRow = normalizeRow(
      {
        id: crypto.randomUUID(),
        sNo: getNextSerialNumber(),
        qty: 1,
        price: 0,
        discount: 0,
        newPrice: 0,
        salesExecutive: defaultSalesExec || '',
        source: 'Website',
        customerType: 'NEW',
        shippingCharges: 0,
        shippingType: 'via Flat rate',
      },
      rows.length
    );
    onInsertRow(newRow);
    focusCell(newRow.id, 'inp-mobile');
  };

  const handleResetFilters = () => {
    setFMobile('');
    setFOrder('');
    setFModel('');
    setFSource('');
    setFCustType('');
    setFStatus('');
    setCurrentDataPage(1);
  };

  const applyQuickHdposStatus = (invVal = quickHdposInv, nextStatus = quickHdposStatus) => {
    const rawInv = invVal.trim();
    if (!rawInv) return;
    const targetLower = rawInv.toLowerCase();
    const patches = rows
      .filter((r) => (r.hdposInvoiceNumber || '').trim().toLowerCase() === targetLower)
      .map((r) => ({ rowId: r.id, patch: { hdposSaleStatus: nextStatus } }));
    if (patches.length === 0) {
      onToast(`No rows matched HDPOS Invoice "${rawInv}".`);
      return;
    }
    onBatchPatchRows(patches);
    onToast(
      `Updated ${patches.length} row(s) for "${rawInv}" to ${nextStatus} (${nextStatus === 'YES' ? 'Green' : 'Red'}).`
    );
  };

  const handleMobileLookup = (row: InvoiceRow, rawMobile: string, moveFocusToOrder = false) => {
    const trimmed = String(rawMobile || '').trim();
    const normQuery = normalizePhone(trimmed);
    if (!normQuery) {
      onUpdateRow(row.id, { mobileNumber: trimmed }, true);
      if (moveFocusToOrder) focusCell(row.id, 'inp-order-id');
      return;
    }

    const matchedCustomer = rows.find(
      (r) =>
        r.id !== row.id &&
        normalizePhone(r.mobileNumber) === normQuery &&
        (r.customerName || '').trim() !== ''
    );

    if (matchedCustomer) {
      onUpdateRow(
        row.id,
        {
          mobileNumber: trimmed,
          customerName: matchedCustomer.customerName || '',
          customerAddress: matchedCustomer.customerAddress || '',
          customerCountry: matchedCustomer.customerCountry || '',
          customerEmailId: matchedCustomer.customerEmailId || '',
          source: matchedCustomer.source || row.source || 'Website',
          customerType: 'OLD',
        },
        true
      );
      onToast(`Matched saved customer: ${matchedCustomer.customerName} (OLD)`);
      focusCell(row.id, 'inp-order-id');
    } else {
      onUpdateRow(row.id, { mobileNumber: trimmed }, true);
      setNewCustModal({
        rowId: row.id,
        mobile: trimmed,
        name: row.customerName || '',
        address: row.customerAddress || '',
        country: row.customerCountry || '',
        email: row.customerEmailId || '',
        type: 'NEW',
        source: row.source || 'Website',
      });
    }
  };

  const handleSaveNewCustomerModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustModal) return;
    const { rowId, mobile, name, address, country, email, type, source } = newCustModal;
    onUpdateRow(
      rowId,
      {
        mobileNumber: mobile.trim(),
        customerName: name.trim(),
        customerAddress: address.trim(),
        customerCountry: country.trim(),
        customerEmailId: email.trim(),
        customerType: type,
        source: source.trim() || 'Website',
      },
      true
    );
    onToast(`Saved new customer: ${name.trim()}`);
    setNewCustModal(null);
    focusCell(rowId, 'inp-order-id');
  };

  const openOrderIdModal = (row: InvoiceRow, rowIndex: number, orderIdText: string) => {
    const finalOrderId = (orderIdText || row.orderId || '').trim();
    if (!finalOrderId || suppressOrderModalRef.current) return;

    const existingOrderRows = rows.filter(
      (r) => r.id !== row.id && (r.orderId || '').trim().toLowerCase() === finalOrderId.toLowerCase()
    );
    const seed = existingOrderRows[0] || row;
    const nextSno = getSequentialStartSNo(rowIndex);

    const custDisplay = row.customerName || seed.customerName || 'Walk-in';
    const mobDisplay = row.mobileNumber || seed.mobileNumber || '-';

    const existingGroupRows = rows.filter(
      (r) => (r.orderId || '').trim().toLowerCase() === finalOrderId.toLowerCase()
    );
    const totalShipping = getOrderTotalShipping(
      existingGroupRows.length > 0 ? existingGroupRows : [row]
    );

    const currentHasItem = !!(
      row.modelNumber ||
      row.size ||
      row.hdposSize ||
      row.colour ||
      row.price > 0 ||
      row.discount > 0
    );

    let items: OrderModalItemDraft[];
    if (currentHasItem) {
      items = [
        {
          key: crypto.randomUUID(),
          modelNumber: row.modelNumber || '',
          size: row.size || '',
          hdposSize: row.hdposSize || '',
          colour: row.colour || '',
          qty: row.qty || 1,
          price: row.price || 0,
          discount: row.discount || 0,
          newPrice: row.newPrice,
        },
      ];
    } else if (existingOrderRows.length > 0) {
      items = existingOrderRows.map((item) => ({
        key: crypto.randomUUID(),
        modelNumber: item.modelNumber || '',
        size: item.size || '',
        hdposSize: item.hdposSize || '',
        colour: item.colour || '',
        qty: item.qty || 1,
        price: item.price || 0,
        discount: item.discount || 0,
        newPrice: item.newPrice,
      }));
    } else {
      items = [
        {
          key: crypto.randomUUID(),
          modelNumber: '',
          size: '',
          hdposSize: '',
          colour: '',
          qty: 1,
          price: 0,
          discount: 0,
          newPrice: 0,
        },
      ];
    }

    setOrderModal({
      rowId: row.id,
      rowIndex,
      customerBadge: `${custDisplay} (${mobDisplay})`,
      nextSno,
      orderId: finalOrderId,
      dateOfInvoice: seed.dateOfInvoice || '',
      hdposInvoiceNumber: seed.hdposInvoiceNumber || '',
      source: seed.source || 'Website',
      customerType: seed.customerType === 'OLD' ? 'OLD' : 'NEW',
      shippingType: seed.shippingType || 'via Flat rate',
      shippingCharges: totalShipping,
      paymentMode: seed.paymentMode || '',
      delivery: seed.delivery || '',
      items,
    });
  };

  const handleOrderIdChange = (
    row: InvoiceRow,
    rowIndex: number,
    newOrderId: string,
    shouldOpenModal: boolean
  ) => {
    const trimmed = newOrderId.trim();
    const patch: Partial<InvoiceRow> = { orderId: newOrderId };

    if (trimmed !== '') {
      const existingMatch = rows.find(
        (r) =>
          r.id !== row.id && (r.orderId || '').trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (existingMatch) {
        if (!row.mobileNumber.trim()) patch.mobileNumber = existingMatch.mobileNumber;
        patch.customerName = existingMatch.customerName;
        patch.customerAddress = existingMatch.customerAddress;
        patch.customerCountry = existingMatch.customerCountry;
        patch.dateOfInvoice = existingMatch.dateOfInvoice;
        patch.hdposInvoiceNumber = existingMatch.hdposInvoiceNumber;
        patch.source = existingMatch.source;
        patch.customerType = existingMatch.customerType;
        patch.customerEmailId = existingMatch.customerEmailId;
        patch.shippingType = existingMatch.shippingType;
        patch.paymentMode = existingMatch.paymentMode;
        patch.delivery = existingMatch.delivery;
      }
    }

    onUpdateRow(row.id, patch, true);
    if (shouldOpenModal && trimmed !== '' && !suppressOrderModalRef.current) {
      openOrderIdModal({ ...row, ...patch }, rowIndex, trimmed);
    }
  };

  const handleSaveOrderModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderModal) return;
    const baseRow = rows.find((r) => r.id === orderModal.rowId);
    if (!baseRow) {
      setOrderModal(null);
      return;
    }

    const orderIdClean = orderModal.orderId.trim();
    const existingOrderRows = rows.filter(
      (r) => r.id !== baseRow.id && (r.orderId || '').trim().toLowerCase() === orderIdClean.toLowerCase()
    );
    const seed = existingOrderRows[0] || baseRow;
    const startSno = orderModal.nextSno;

    const builtRows: InvoiceRow[] = orderModal.items.map((it, idx) =>
      normalizeRow(
        {
          id: idx === 0 ? baseRow.id : crypto.randomUUID(),
          mobileNumber: baseRow.mobileNumber || seed.mobileNumber || '',
          orderId: orderIdClean,
          sNo: String(startSno + idx),
          modelNumber: it.modelNumber.trim(),
          size: it.size.trim(),
          hdposSize: it.hdposSize.trim(),
          colour: it.colour.trim(),
          qty: Number(it.qty) || 1,
          price: Number(it.price) || 0,
          discount: Number(it.discount) || 0,
          newPrice: Number(it.newPrice) || 0,
          customerName: baseRow.customerName || seed.customerName || '',
          customerAddress: baseRow.customerAddress || seed.customerAddress || '',
          customerCountry: baseRow.customerCountry || seed.customerCountry || '',
          customerEmailId: baseRow.customerEmailId || seed.customerEmailId || '',
          dateOfInvoice: orderModal.dateOfInvoice,
          hdposInvoiceNumber: orderModal.hdposInvoiceNumber.trim(),
          salesExecutive: baseRow.salesExecutive || defaultSalesExec || '',
          hdposSaleStatus: baseRow.hdposSaleStatus || '',
          source: orderModal.source.trim() || 'Website',
          customerType: orderModal.customerType,
          shippingCharges: idx === 0 ? Number(orderModal.shippingCharges) || 0 : 0,
          shippingType: orderModal.shippingType.trim() || 'via Flat rate',
          paymentMode: orderModal.paymentMode.trim(),
          delivery: orderModal.delivery.trim(),
        },
        orderModal.rowIndex + idx
      )
    );

    onInsertManyRows(builtRows, orderModal.rowIndex, orderModal.rowIndex);
    onToast(
      `Added ${builtRows.length} row(s) for Order ID ${orderIdClean} (Shipping ${(
        Number(orderModal.shippingCharges) || 0
      ).toFixed(2)} on first row).`
    );
    setOrderModal(null);
  };

  const handleDeliveryKeydown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    row: InvoiceRow,
    rowIndex: number
  ) => {
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const prevSNo = parseInt(row.sNo, 10);
      const nextSNo = !Number.isNaN(prevSNo) ? String(prevSNo + 1) : getNextSerialNumber();
      const clonedRow: InvoiceRow = {
        ...row,
        id: crypto.randomUUID(),
        sNo: nextSNo,
        shippingCharges: 0,
      };
      onInsertRow(clonedRow, rowIndex + 1);
      onToast(`New row added (S No ${nextSNo}) with upper row fields copied.`);
      focusCell(clonedRow.id, 'inp-mobile');
    }
  };

  const handleSalesExecBlur = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (trimmed !== defaultSalesExec) {
      setPendingExecName(trimmed);
    }
  };

  const handleConfirmPermanentExec = (makePermanent: boolean) => {
    const execName = pendingExecName;
    setPendingExecName('');
    if (makePermanent && execName) {
      onUpdateDefaultExec(execName);
      if (rows.length > 0) {
        onBatchPatchRows(rows.map((r) => ({ rowId: r.id, patch: { salesExecutive: execName } })));
      }
      onToast(`Set "${execName}" as permanent default Sales Executive.`);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseImportedFile(file, defaultSalesExec);
      if (parsed.length === 0) {
        onToast('No valid rows found in file. Use .xlsx, .xls, .csv, or .json format.');
      } else {
        setPendingImportRows(parsed);
      }
    } catch (err) {
      console.error('Import error:', err);
      onToast('Error reading file. Please verify file format.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="page-container">
      <div className="toolbar">
        <div className="filters">
          <input
            type="text"
            placeholder="Filter by Mobile Number..."
            value={fMobile}
            onChange={(e) => {
              setFMobile(e.target.value);
              setCurrentDataPage(1);
            }}
          />
          <input
            type="text"
            placeholder="Filter by Order ID..."
            value={fOrder}
            onChange={(e) => {
              setFOrder(e.target.value);
              setCurrentDataPage(1);
            }}
          />
          <input
            type="text"
            placeholder="Filter by Model Number..."
            value={fModel}
            onChange={(e) => {
              setFModel(e.target.value);
              setCurrentDataPage(1);
            }}
          />
          <input
            type="text"
            placeholder="Filter by Source..."
            value={fSource}
            onChange={(e) => {
              setFSource(e.target.value);
              setCurrentDataPage(1);
            }}
          />
          <select
            value={fCustType}
            onChange={(e) => {
              setFCustType(e.target.value);
              setCurrentDataPage(1);
            }}
          >
            <option value="">All Customer Types</option>
            <option value="NEW">NEW</option>
            <option value="OLD">OLD</option>
          </select>
          <select
            value={fStatus}
            onChange={(e) => {
              setFStatus(e.target.value);
              setCurrentDataPage(1);
            }}
          >
            <option value="">All HDPOS Status</option>
            <option value="YES">YES (Green)</option>
            <option value="NO">NO / Blank (Red)</option>
          </select>

          <div
            className="quick-hdpos-box"
            title="Enter HDPOS Invoice Number and press Enter or select YES/NO to update all matching rows"
          >
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--navy)' }}>
              HDPOS Status:
            </span>
            <input
              type="text"
              placeholder="HDPOS Invoice No..."
              value={quickHdposInv}
              onChange={(e) => setQuickHdposInv(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && quickHdposInv.trim()) {
                  e.preventDefault();
                  applyQuickHdposStatus(quickHdposInv, quickHdposStatus);
                }
              }}
              onBlur={() => {
                if (quickHdposInv.trim()) applyQuickHdposStatus(quickHdposInv, quickHdposStatus);
              }}
            />
            <select
              value={quickHdposStatus}
              onChange={(e) => {
                const next = e.target.value === 'NO' ? 'NO' : 'YES';
                setQuickHdposStatus(next);
                if (quickHdposInv.trim()) applyQuickHdposStatus(quickHdposInv, next);
              }}
            >
              <option value="YES">YES</option>
              <option value="NO">NO</option>
            </select>
          </div>

          <button type="button" className="btn btn-primary" onClick={handleResetFilters}>
            Reset Filter
          </button>
        </div>

        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={handleAddNewRow}>
            + Add New Row
          </button>
          <button
            type="button"
            className="btn btn-success"
            onClick={() => {
              exportRowsToCsv(rows);
              onToast('CSV exported cleanly for Excel.');
            }}
          >
            Export CSV (.csv)
          </button>
          <button
            type="button"
            className="btn btn-info"
            onClick={() => fileInputRef.current?.click()}
          >
            Import Excel/CSV (Replace)
          </button>
          <button
            type="button"
            className="btn btn-danger"
            style={{ padding: '8px 14px', fontSize: '13px' }}
            onClick={() => {
              if (rows.length === 0) {
                onToast('Invoice Data Page is already empty.');
                return;
              }
              setConfirmDeleteAll(true);
            }}
          >
            Delete All Data
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xls,.xlsx,.csv,.json"
            style={{ display: 'none' }}
            onChange={handleFileImport}
          />
        </div>
      </div>

      <div className="stats-bar">
        <div className="stat-pill">Total Rows: {stats.total}</div>
        <div className="stat-pill" style={{ color: '#15803d' }}>
          HDPOS YES: {stats.yes}
        </div>
        <div className="stat-pill" style={{ color: '#dc2626' }}>
          HDPOS NO / Pending: {stats.no}
        </div>
        <div className="stat-pill" style={{ color: '#0369a1' }}>
          NEW Customers: {stats.newCust}
        </div>
        <div className="stat-pill" style={{ color: '#6d28d9' }}>
          OLD Customers: {stats.oldCust}
        </div>
        <div className="stat-pill" style={{ color: '#0c1f3f' }}>
          Default Sales Executive: {defaultSalesExec || 'None'}
          {defaultSalesExec ? (
            <button
              type="button"
              style={{
                marginLeft: '6px',
                border: 'none',
                background: '#dc2626',
                color: '#fff',
                borderRadius: '4px',
                padding: '1px 6px',
                fontSize: '11px',
                cursor: 'pointer',
              }}
              onClick={() => onUpdateDefaultExec('')}
            >
              Clear
            </button>
          ) : null}
        </div>
        <div className="stat-pill" style={{ color: '#0f766e', fontSize: '12px' }}>
          Tip: Enter Mobile No first &bull; Press Tab on Delivery to clone row
        </div>
      </div>

      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>Action</th>
              <th className="extra-col-th">MOBILE NUMBER</th>
              <th>ORDER ID</th>
              <th>S NO</th>
              <th>MODEL NUMBER</th>
              <th>SIZE</th>
              <th>HDPOS SIZE</th>
              <th>COLOUR</th>
              <th>QTY</th>
              <th>PRICE</th>
              <th>DISCOUNT</th>
              <th>NEW PRICE</th>
              <th>CUSTOMER NAME</th>
              <th>CUSTOMER ADDRESS</th>
              <th>CUSTOMER COUNTRY</th>
              <th>DATE OF INVOICE</th>
              <th>HDPOS INVOICE NUMBER</th>
              <th>SALES EXECUTIVE</th>
              <th>HDPOS SALE STATUS</th>
              <th className="extra-col-th">SOURCE</th>
              <th className="extra-col-th">CUSTOMER TYPE</th>
              <th className="extra-col-th">CUSTOMER EMAIL ID</th>
              <th className="extra-col-th">SHIPPING CHARGES</th>
              <th className="extra-col-th">SHIPPING TYPE</th>
              <th className="extra-col-th">PAYMENT MODE</th>
              <th className="extra-col-th">DELIVERY</th>
            </tr>
          </thead>
          <tbody>
            {visibleEntries.map(({ row, idx }) => {
              const st = (row.hdposSaleStatus || '').trim().toUpperCase();
              const ct = (row.customerType || 'NEW').trim().toUpperCase() === 'OLD' ? 'OLD' : 'NEW';
              return (
                <tr key={row.id} id={`row-${row.id}`} className={st === 'YES' ? 'row-yes' : 'row-no'}>
                  <td style={{ textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => setDeleteTargetId(row.id)}
                    >
                      X
                    </button>
                  </td>
                  <td>
                    <input
                      type="text"
                      className="inp-mobile"
                      style={{ width: '130px', fontWeight: 600 }}
                      placeholder="Enter Mobile"
                      value={row.mobileNumber}
                      onChange={(e) => onUpdateRow(row.id, { mobileNumber: e.target.value })}
                      onBlur={(e) => {
                        if (e.target.value.trim()) handleMobileLookup(row, e.target.value, false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                          e.preventDefault();
                          handleMobileLookup(row, e.currentTarget.value, true);
                        }
                      }}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      className="inp-order-id"
                      style={{ width: '85px', fontWeight: 700 }}
                      value={row.orderId}
                      onChange={(e) => onUpdateRow(row.id, { orderId: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                          const val = e.currentTarget.value.trim();
                          if (val && !suppressOrderModalRef.current) {
                            e.preventDefault();
                            handleOrderIdChange(row, idx, val, true);
                          }
                        }
                      }}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '45px' }}
                      value={row.sNo}
                      onChange={(e) => onUpdateRow(row.id, { sNo: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      value={row.modelNumber}
                      onChange={(e) => onUpdateRow(row.id, { modelNumber: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '60px' }}
                      value={row.size}
                      onChange={(e) => onUpdateRow(row.id, { size: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '75px' }}
                      value={row.hdposSize}
                      onChange={(e) => onUpdateRow(row.id, { hdposSize: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '80px' }}
                      value={row.colour}
                      onChange={(e) => onUpdateRow(row.id, { colour: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      style={{ width: '55px' }}
                      value={row.qty}
                      onChange={(e) =>
                        onUpdateRow(row.id, { qty: parseFloat(e.target.value) || 0 })
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.01"
                      style={{ width: '75px' }}
                      value={row.price}
                      onChange={(e) => {
                        const p = parseFloat(e.target.value) || 0;
                        const d = parseFloat(String(row.discount)) || 0;
                        onUpdateRow(row.id, {
                          price: p,
                          newPrice: Math.max(0, +(p - d).toFixed(2)),
                        });
                      }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.01"
                      style={{ width: '75px' }}
                      value={row.discount}
                      onChange={(e) => {
                        const d = parseFloat(e.target.value) || 0;
                        const p = parseFloat(String(row.price)) || 0;
                        onUpdateRow(row.id, {
                          discount: d,
                          newPrice: Math.max(0, +(p - d).toFixed(2)),
                        });
                      }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.01"
                      style={{ width: '80px', fontWeight: 700 }}
                      value={row.newPrice}
                      onChange={(e) =>
                        onUpdateRow(row.id, { newPrice: parseFloat(e.target.value) || 0 })
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '140px' }}
                      value={row.customerName}
                      onChange={(e) => onUpdateRow(row.id, { customerName: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '180px' }}
                      value={row.customerAddress}
                      onChange={(e) => onUpdateRow(row.id, { customerAddress: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '95px' }}
                      value={row.customerCountry}
                      onChange={(e) => onUpdateRow(row.id, { customerCountry: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      style={{ width: '120px' }}
                      value={row.dateOfInvoice}
                      onChange={(e) => onUpdateRow(row.id, { dateOfInvoice: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '115px' }}
                      value={row.hdposInvoiceNumber}
                      onChange={(e) => onUpdateRow(row.id, { hdposInvoiceNumber: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '105px' }}
                      value={row.salesExecutive}
                      onChange={(e) => onUpdateRow(row.id, { salesExecutive: e.target.value })}
                      onBlur={(e) => handleSalesExecBlur(e.target.value)}
                    />
                  </td>
                  <td>
                    <select
                      style={{ width: '90px', fontWeight: 700 }}
                      value={st === 'YES' || st === 'NO' ? st : ''}
                      onChange={(e) =>
                        onUpdateRow(row.id, { hdposSaleStatus: e.target.value }, true)
                      }
                    >
                      <option value="">-- Blank --</option>
                      <option value="YES">YES</option>
                      <option value="NO">NO</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '115px' }}
                      value={row.source}
                      placeholder="Website / IG / WA"
                      onChange={(e) => onUpdateRow(row.id, { source: e.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      style={{ width: '95px', fontWeight: 700 }}
                      value={ct}
                      onChange={(e) =>
                        onUpdateRow(
                          row.id,
                          { customerType: e.target.value === 'OLD' ? 'OLD' : 'NEW' },
                          true
                        )
                      }
                    >
                      <option value="NEW">NEW</option>
                      <option value="OLD">OLD</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="email"
                      style={{ width: '165px' }}
                      value={row.customerEmailId}
                      placeholder="customer@email.com"
                      onChange={(e) => onUpdateRow(row.id, { customerEmailId: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.01"
                      style={{ width: '95px' }}
                      value={row.shippingCharges}
                      onChange={(e) =>
                        onUpdateRow(row.id, { shippingCharges: parseFloat(e.target.value) || 0 })
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '125px' }}
                      value={row.shippingType}
                      placeholder="via Flat rate"
                      onChange={(e) => onUpdateRow(row.id, { shippingType: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '120px' }}
                      value={row.paymentMode}
                      placeholder="COD / Card"
                      onChange={(e) => onUpdateRow(row.id, { paymentMode: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      style={{ width: '140px' }}
                      value={row.delivery}
                      placeholder="Tab for new row"
                      onChange={(e) => onUpdateRow(row.id, { delivery: e.target.value })}
                      onKeyDown={(e) => handleDeliveryKeydown(e, row, idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="pagination-bar">
        <div>
          Showing {totalFiltered === 0 ? '0 - 0' : `${startPos + 1} - ${endPos}`} of{' '}
          {totalFiltered.toLocaleString()} matching rows (Total Uploaded:{' '}
          {rows.length.toLocaleString()} rows)
        </div>
        <div className="pagination-controls">
          <label style={{ fontSize: '12px', color: '#334155' }}>Rows Display:</label>
          <select
            value={rowsPerPageMode}
            onChange={(e) => {
              setRowsPerPageMode(e.target.value);
              setCurrentDataPage(1);
            }}
            style={{
              padding: '4px 8px',
              border: '1px solid #cbd5e1',
              borderRadius: '5px',
              fontSize: '12px',
              fontWeight: 700,
              background: '#fff',
            }}
          >
            <option value="ALL">Show All Rows (100%)</option>
            <option value="100">100 per page</option>
            <option value="250">250 per page</option>
            <option value="500">500 per page</option>
            <option value="1000">1000 per page</option>
          </select>
          <button
            type="button"
            className="page-btn"
            disabled={rowsPerPageMode === 'ALL' || safePage <= 1}
            onClick={() => setCurrentDataPage(1)}
          >
            First
          </button>
          <button
            type="button"
            className="page-btn"
            disabled={rowsPerPageMode === 'ALL' || safePage <= 1}
            onClick={() => setCurrentDataPage((p) => Math.max(1, p - 1))}
          >
            Prev
          </button>
          <span style={{ padding: '0 6px', color: 'var(--navy)' }}>
            {rowsPerPageMode === 'ALL'
              ? 'All Rows Shown (Page 1 / 1)'
              : `Page ${safePage} / ${totalDataPages}`}
          </span>
          <button
            type="button"
            className="page-btn"
            disabled={rowsPerPageMode === 'ALL' || safePage >= totalDataPages}
            onClick={() => setCurrentDataPage((p) => Math.min(totalDataPages, p + 1))}
          >
            Next
          </button>
          <button
            type="button"
            className="page-btn"
            disabled={rowsPerPageMode === 'ALL' || safePage >= totalDataPages}
            onClick={() => setCurrentDataPage(totalDataPages)}
          >
            Last
          </button>
        </div>
      </div>

      {/* SET PERMANENT SALES EXECUTIVE MODAL */}
      <ConfirmModal
        open={Boolean(pendingExecName)}
        title="Set Permanent Sales Executive"
        message={`Do you want to set "${pendingExecName}" as the permanent default Sales Executive for all current and future rows?`}
        confirmLabel="Yes, Set Permanent"
        cancelLabel="No, Only This Row"
        onConfirm={() => handleConfirmPermanentExec(true)}
        onCancel={() => handleConfirmPermanentExec(false)}
      />

      {/* DELETE SINGLE ROW CONFIRM */}
      <ConfirmModal
        open={Boolean(deleteTargetId)}
        title="Permanent Delete Row"
        message="Are you sure you want to permanently delete this row? This will also live-sync and update the connected Google Sheet."
        onConfirm={() => {
          if (deleteTargetId) {
            onDeleteRow(deleteTargetId);
            onToast('Row permanently deleted.');
          }
          setDeleteTargetId(null);
        }}
        onCancel={() => setDeleteTargetId(null)}
      />

      {/* DELETE ALL DATA CONFIRM */}
      <ConfirmModal
        open={confirmDeleteAll}
        title="Permanent Delete All Data"
        message={`Are you sure you want to permanently delete all ${rows.length.toLocaleString()} row(s)? This will update all connected users and the connected Google Sheet.`}
        onConfirm={() => {
          onReplaceAllRows([]);
          handleResetFilters();
          setConfirmDeleteAll(false);
          onToast('All invoice data permanently deleted.');
        }}
        onCancel={() => setConfirmDeleteAll(false)}
      />

      {/* IMPORT REPLACE CONFIRM */}
      <ConfirmModal
        open={pendingImportRows !== null}
        title="Confirm Import & Replace"
        message={`Replace current ${rows.length.toLocaleString()} row(s) with ${pendingImportRows?.length.toLocaleString() || 0} imported row(s)? This will live-sync across all users and auto-save to Google Sheets.`}
        confirmLabel="Yes, Import & Replace"
        onConfirm={() => {
          if (pendingImportRows) {
            onReplaceAllRows(pendingImportRows);
            setRowsPerPageMode('ALL');
            handleResetFilters();
            onToast(`${pendingImportRows.length.toLocaleString()} rows imported & live synced!`);
          }
          setPendingImportRows(null);
        }}
        onCancel={() => setPendingImportRows(null)}
      />

      {/* NEW CUSTOMER MODAL */}
      {newCustModal ? (
        <div className="modal-backdrop">
          <div className="modal-box wide-modal">
            <h3>New Customer Details</h3>
            <p style={{ marginBottom: '14px' }}>
              Mobile number <b style={{ color: '#0c1f3f' }}>{newCustModal.mobile}</b> was not found
              in saved records. Please enter first-time customer details:
            </p>
            <form onSubmit={handleSaveNewCustomerModal}>
              <div className="modal-grid-2">
                <div className="form-group">
                  <label>Mobile Number</label>
                  <input
                    type="text"
                    readOnly
                    value={newCustModal.mobile}
                    style={{ background: '#f1f5f9', fontWeight: 700 }}
                  />
                </div>
                <div className="form-group">
                  <label>Customer Name *</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="Enter Customer Name"
                    value={newCustModal.name}
                    onChange={(e) => setNewCustModal({ ...newCustModal, name: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Customer Address *</label>
                <input
                  type="text"
                  required
                  placeholder="Enter Full Address"
                  value={newCustModal.address}
                  onChange={(e) => setNewCustModal({ ...newCustModal, address: e.target.value })}
                />
              </div>
              <div className="modal-grid-2">
                <div className="form-group">
                  <label>Customer Country *</label>
                  <input
                    type="text"
                    list="nc-country-list"
                    required
                    placeholder="e.g. UAE, Oman, Saudi Arabia"
                    value={newCustModal.country}
                    onChange={(e) => setNewCustModal({ ...newCustModal, country: e.target.value })}
                  />
                  <datalist id="nc-country-list">
                    <option value="UAE" />
                    <option value="Oman" />
                    <option value="Saudi Arabia" />
                    <option value="Kuwait" />
                    <option value="Qatar" />
                    <option value="Bahrain" />
                  </datalist>
                </div>
                <div className="form-group">
                  <label>Customer Email ID</label>
                  <input
                    type="email"
                    placeholder="customer@example.com"
                    value={newCustModal.email}
                    onChange={(e) => setNewCustModal({ ...newCustModal, email: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-grid-2">
                <div className="form-group">
                  <label>Customer Type</label>
                  <select
                    value={newCustModal.type}
                    onChange={(e) =>
                      setNewCustModal({
                        ...newCustModal,
                        type: e.target.value === 'OLD' ? 'OLD' : 'NEW',
                      })
                    }
                  >
                    <option value="NEW">NEW</option>
                    <option value="OLD">OLD</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Source</label>
                  <input
                    type="text"
                    list="nc-source-list"
                    value={newCustModal.source}
                    onChange={(e) => setNewCustModal({ ...newCustModal, source: e.target.value })}
                  />
                  <datalist id="nc-source-list">
                    <option value="Website" />
                    <option value="Instagram" />
                    <option value="WhatsApp" />
                    <option value="TikTok" />
                    <option value="Facebook" />
                    <option value="Walk-in" />
                  </datalist>
                </div>
              </div>
              <div className="modal-btns">
                <button
                  type="button"
                  className="btn btn-warn"
                  onClick={() => {
                    const rowId = newCustModal.rowId;
                    setNewCustModal(null);
                    focusCell(rowId, 'inp-order-id');
                  }}
                >
                  Skip &amp; Continue
                </button>
                <button type="submit" className="btn btn-success">
                  OK &amp; Go to Order ID
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* ORDER ID MULTI-ITEM MODAL */}
      {orderModal ? (
        <div className="modal-backdrop">
          <div className="modal-box order-modal">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                marginBottom: '8px',
              }}
            >
              <h3>Order ID Details &amp; Multi-Item Entry</h3>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#0c1f3f',
                  background: '#e2e8f0',
                  padding: '4px 10px',
                  borderRadius: '999px',
                }}
              >
                {orderModal.customerBadge}
              </span>
            </div>
            <p style={{ marginBottom: '10px' }}>
              Shipping charge applies once to the invoice (shown on the first item row; 0 on
              remaining rows of this Order ID). Use the table below to add multiple models cleanly.
            </p>

            <form onSubmit={handleSaveOrderModal}>
              <div className="order-section-title">
                <span>Order &amp; Shipping Details</span>
                <span style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
                  Starting S No: <b>{orderModal.nextSno}</b>
                </span>
              </div>

              <div className="modal-grid-3">
                <div className="form-group">
                  <label>Order ID *</label>
                  <input
                    type="text"
                    required
                    style={{ fontWeight: 700 }}
                    value={orderModal.orderId}
                    onChange={(e) => setOrderModal({ ...orderModal, orderId: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Date of Invoice</label>
                  <input
                    type="date"
                    value={orderModal.dateOfInvoice}
                    onChange={(e) =>
                      setOrderModal({ ...orderModal, dateOfInvoice: e.target.value })
                    }
                  />
                </div>
                <div className="form-group">
                  <label>HDPOS Invoice Number</label>
                  <input
                    type="text"
                    placeholder="e.g. SO-102001"
                    value={orderModal.hdposInvoiceNumber}
                    onChange={(e) =>
                      setOrderModal({ ...orderModal, hdposInvoiceNumber: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="modal-grid-3">
                <div className="form-group">
                  <label>Source</label>
                  <input
                    type="text"
                    list="nc-source-list"
                    value={orderModal.source}
                    onChange={(e) => setOrderModal({ ...orderModal, source: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Customer Type</label>
                  <select
                    value={orderModal.customerType}
                    onChange={(e) =>
                      setOrderModal({
                        ...orderModal,
                        customerType: e.target.value === 'OLD' ? 'OLD' : 'NEW',
                      })
                    }
                  >
                    <option value="NEW">NEW</option>
                    <option value="OLD">OLD</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Shipping Type</label>
                  <input
                    type="text"
                    list="oid-shipping-type-list"
                    value={orderModal.shippingType}
                    onChange={(e) =>
                      setOrderModal({ ...orderModal, shippingType: e.target.value })
                    }
                  />
                  <datalist id="oid-shipping-type-list">
                    <option value="via Flat rate" />
                    <option value="via Express" />
                    <option value="via Free Shipping" />
                    <option value="via International" />
                  </datalist>
                </div>
              </div>

              <div className="modal-grid-3">
                <div className="form-group">
                  <label>Shipping Charges (Single Invoice Charge)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={orderModal.shippingCharges}
                    onChange={(e) =>
                      setOrderModal({
                        ...orderModal,
                        shippingCharges: parseFloat(e.target.value) || 0,
                      })
                    }
                  />
                </div>
                <div className="form-group">
                  <label>Payment Mode</label>
                  <input
                    type="text"
                    placeholder="Card Online / COD"
                    value={orderModal.paymentMode}
                    onChange={(e) => setOrderModal({ ...orderModal, paymentMode: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Delivery</label>
                  <input
                    type="text"
                    placeholder="Deira Warehouse / Dubai Gold Souq"
                    value={orderModal.delivery}
                    onChange={(e) => setOrderModal({ ...orderModal, delivery: e.target.value })}
                  />
                </div>
              </div>

              <div className="order-section-title">
                <span>Item Rows Table (Multiple Models Supported)</span>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '5px 11px', fontSize: '12px' }}
                  onClick={() =>
                    setOrderModal({
                      ...orderModal,
                      items: [
                        ...orderModal.items,
                        {
                          key: crypto.randomUUID(),
                          modelNumber: '',
                          size: '',
                          hdposSize: '',
                          colour: '',
                          qty: 1,
                          price: 0,
                          discount: 0,
                          newPrice: 0,
                        },
                      ],
                    })
                  }
                >
                  + Add Another Item
                </button>
              </div>

              <div className="oid-items-table-wrap">
                <table className="oid-items-table">
                  <thead>
                    <tr>
                      <th style={{ width: '42px' }}>#</th>
                      <th style={{ minWidth: '130px' }}>Model Number *</th>
                      <th style={{ width: '75px' }}>Size</th>
                      <th style={{ width: '90px' }}>HDPOS Size</th>
                      <th style={{ width: '95px' }}>Colour</th>
                      <th style={{ width: '65px' }}>Qty</th>
                      <th style={{ width: '90px' }}>Price</th>
                      <th style={{ width: '90px' }}>Discount</th>
                      <th style={{ width: '95px' }}>New Price</th>
                      <th style={{ width: '70px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderModal.items.map((item, idx) => (
                      <tr key={item.key} className="order-item-row">
                        <td style={{ fontWeight: 700, color: 'var(--navy)' }}>{idx + 1}</td>
                        <td>
                          <input
                            type="text"
                            required
                            autoFocus={idx === 0}
                            placeholder="e.g. IT-26337"
                            value={item.modelNumber}
                            onChange={(e) => {
                              const next = [...orderModal.items];
                              next[idx] = { ...item, modelNumber: e.target.value };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            placeholder="Size"
                            value={item.size}
                            onChange={(e) => {
                              const next = [...orderModal.items];
                              next[idx] = { ...item, size: e.target.value };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            placeholder="HDPOS"
                            value={item.hdposSize}
                            onChange={(e) => {
                              const next = [...orderModal.items];
                              next[idx] = { ...item, hdposSize: e.target.value };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            placeholder="Colour"
                            value={item.colour}
                            onChange={(e) => {
                              const next = [...orderModal.items];
                              next[idx] = { ...item, colour: e.target.value };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={item.qty}
                            onChange={(e) => {
                              const next = [...orderModal.items];
                              next[idx] = { ...item, qty: parseFloat(e.target.value) || 1 };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.01"
                            value={item.price}
                            onChange={(e) => {
                              const p = parseFloat(e.target.value) || 0;
                              const next = [...orderModal.items];
                              next[idx] = {
                                ...item,
                                price: p,
                                newPrice: Math.max(0, +(p - item.discount).toFixed(2)),
                              };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.01"
                            value={item.discount}
                            onChange={(e) => {
                              const d = parseFloat(e.target.value) || 0;
                              const next = [...orderModal.items];
                              next[idx] = {
                                ...item,
                                discount: d,
                                newPrice: Math.max(0, +(item.price - d).toFixed(2)),
                              };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.01"
                            style={{ fontWeight: 700 }}
                            value={item.newPrice}
                            onChange={(e) => {
                              const next = [...orderModal.items];
                              next[idx] = { ...item, newPrice: parseFloat(e.target.value) || 0 };
                              setOrderModal({ ...orderModal, items: next });
                            }}
                          />
                        </td>
                        <td>
                          {orderModal.items.length > 1 ? (
                            <button
                              type="button"
                              className="btn btn-danger"
                              onClick={() => {
                                setOrderModal({
                                  ...orderModal,
                                  items: orderModal.items.filter((x) => x.key !== item.key),
                                });
                              }}
                            >
                              X
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="modal-btns">
                <button
                  type="button"
                  className="btn btn-warn"
                  onClick={() => {
                    const rowId = orderModal.rowId;
                    setOrderModal(null);
                    suppressOrderModalRef.current = true;
                    focusCell(rowId, 'inp-order-id');
                    window.setTimeout(() => {
                      suppressOrderModalRef.current = false;
                    }, 150);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-success">
                  Save &amp; Add Rows
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
};
