import type { SheetSyncStatus } from '../../shared/sheetSyncStatus';

export interface InvoiceRow {
  id: string;
  mobileNumber: string;
  orderId: string;
  sNo: string;
  modelNumber: string;
  size: string;
  hdposSize: string;
  colour: string;
  qty: number;
  price: number;
  discount: number;
  newPrice: number;
  customerName: string;
  customerAddress: string;
  customerCountry: string;
  dateOfInvoice: string;
  hdposInvoiceNumber: string;
  salesExecutive: string;
  hdposSaleStatus: string;
  source: string;
  customerType: 'NEW' | 'OLD';
  customerEmailId: string;
  shippingCharges: number;
  shippingType: string;
  paymentMode: string;
  delivery: string;
}

export interface WorkspaceState {
  version: number;
  rows: InvoiceRow[];
  defaultSalesExec: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  lastSheetSyncedVersion: number;
  sheetSyncStatus?: SheetSyncStatus;
  logoDataUrl: string;
  logoLocked: boolean;
  qrDataUrl: string;
  qrLocked: boolean;
  loginWallpaper: string;
  updatedAt: string;
}

export type ReportTabKey =
  | 'customer'
  | 'year'
  | 'country'
  | 'hdpos'
  | 'compare'
  | 'source'
  | 'custtype'
  | 'shipping';

export type MainTabKey = 'data' | 'invoice' | 'reporting';
