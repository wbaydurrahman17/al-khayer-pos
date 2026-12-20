export type PageId =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'categories'
  | 'purchases'
  | 'customers'
  | 'services'
  | 'expenses'
  | 'reports'
  | 'sync'
  | 'settings';

export type PaperSize = '58mm' | '80mm' | 'A4';

export type PaymentMethod = 'নগদ' | 'বিকাশ' | 'নগদ (মোবাইল)' | 'রকেট' | 'ব্যাংক' | 'বাকি';

export interface Subcategory {
  id: string;
  name: string;
}

export interface Category {
  id: string;
  name: string;
  description?: string;
  isService?: boolean;
  subcategories: Subcategory[];
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  barcode?: string;
  categoryId: string;
  subcategoryId?: string;
  purchasePrice: number;
  sellingPrice: number;
  openingStock: number;
  stock: number;
  minStock: number;
  unit: string;
  supplierId?: string;
  supplierName?: string;
  image?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address?: string;
  totalPurchases: number;
  totalPaid: number;
  totalDue: number;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItem {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  purchasePrice: number;
  total: number;
}

export interface Purchase {
  id: string;
  invoiceNo: string;
  supplierId: string;
  supplierName: string;
  items: PurchaseItem[];
  subtotal: number;
  discount: number;
  additionalCost: number;
  total: number;
  paidAmount: number;
  dueAmount: number;
  paymentMethod: PaymentMethod;
  note?: string;
  date: string; // YYYY-MM-DD in Asia/Dhaka
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  mobile: string;
  address?: string;
  totalPurchases: number;
  totalPaid: number;
  totalDue: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaleItem {
  productId: string;
  productName: string;
  categoryId: string;
  unit: string;
  quantity: number;
  returnedQuantity?: number;
  purchasePriceSnapshot: number; // Historical cost at time of sale
  sellingPriceSnapshot: number;  // Historical selling price at time of sale
  total: number;
}

export interface Sale {
  id: string;
  receiptNo: string;
  customerId?: string;
  customerName: string;
  customerMobile?: string;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  total: number;
  totalCost: number;
  estimatedProfit: number;
  paidAmount: number;
  dueAmount: number;
  paymentMethod: PaymentMethod;
  status: 'completed' | 'partial_return' | 'returned';
  note?: string;
  date: string; // YYYY-MM-DD in Asia/Dhaka
  createdAt: string;
  updatedAt: string;
}

export interface SaleReturnItem {
  productId: string;
  productName: string;
  quantity: number;
  refundUnitPrice: number;
  costUnitPrice: number;
  total: number;
}

export interface SaleReturn {
  id: string;
  saleId: string;
  receiptNo: string;
  customerId?: string;
  customerName: string;
  items: SaleReturnItem[];
  totalRefund: number;
  cashRefund: number;
  dueReduced: number;
  reason: string;
  date: string;
  createdAt: string;
}

export interface DuePayment {
  id: string;
  receiptNo: string;
  partyType: 'customer' | 'supplier';
  partyId: string;
  partyName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  previousDue: number;
  remainingDue: number;
  note?: string;
  date: string;
  createdAt: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  category: string;
  sellingPrice: number;
  costPrice: number;
  isPerPage: boolean;
  unitLabel: string; // যেমন: পৃষ্ঠা, কপি, কাজ, ফাইল
  createdAt: string;
  updatedAt: string;
}

export interface ServiceSale {
  id: string;
  receiptNo: string;
  serviceId: string;
  serviceName: string;
  customerId?: string;
  customerName: string;
  quantity: number; // page count or job count
  unitLabel: string;
  unitPrice: number;
  unitCost: number;
  subtotal: number;
  discount: number;
  total: number;
  operatingCost: number;
  profit: number;
  paidAmount: number;
  dueAmount: number;
  paymentMethod: PaymentMethod;
  note?: string;
  date: string;
  createdAt: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  categoryId: string;
  categoryName: string;
  title: string;
  amount: number;
  paymentMethod: PaymentMethod;
  note?: string;
  date: string;
  createdAt: string;
}

export interface OtherIncome {
  id: string;
  title: string;
  source: string;
  amount: number;
  paymentMethod: PaymentMethod;
  note?: string;
  date: string;
  createdAt: string;
}

export interface StockAdjustment {
  id: string;
  productId: string;
  productName: string;
  previousStock: number;
  change: number; // positive or negative
  newStock: number;
  reason: string;
  date: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  actor: string;
  timestamp: string;
}

export interface SyncQueueItem {
  id: string;
  opId: string;
  entity: string;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  payload: unknown;
  status: 'pending' | 'failed' | 'synced';
  error?: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShopSettings {
  id: 'default';
  shopName: string;
  subtitle: string;
  logo?: string;
  address: string;
  phone: string;
  email?: string;
  receiptFooter: string;
  currencySymbol: string;
  defaultLowStock: number;
  paperSize: PaperSize;
  allowStockOverride: boolean;
  lastBackupAt?: string;
  updatedAt: string;
}

export interface AuthRecord {
  id: 'admin';
  username: string;
  displayName: string;
  passwordHash: string;
  salt: string;
  updatedAt: string;
}

export interface ReceiptData {
  type: 'sale' | 'service' | 'due_collection';
  receiptNo: string;
  dateTime: string;
  customerName: string;
  customerMobile?: string;
  items: Array<{
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    total: number;
  }>;
  subtotal: number;
  discount: number;
  total: number;
  paidAmount: number;
  dueAmount: number;
  previousDue?: number;
  paymentMethod: string;
  note?: string;
}

export interface BackupSnapshot {
  version: string;
  appName: string;
  exportedAt: string;
  checksum: string;
  data: {
    categories: Category[];
    products: Product[];
    suppliers: Supplier[];
    purchases: Purchase[];
    customers: Customer[];
    sales: Sale[];
    returns: SaleReturn[];
    duePayments: DuePayment[];
    services: ServiceItem[];
    serviceSales: ServiceSale[];
    expenseCategories: ExpenseCategory[];
    expenses: Expense[];
    otherIncomes: OtherIncome[];
    stockAdjustments: StockAdjustment[];
    auditLogs: AuditLog[];
    settings: ShopSettings[];
  };
}

export interface AutoBackupRecord {
  id: string; // e.g., auto_2026-12-20
  date: string;
  createdAt: string;
  recordCount: number;
  snapshot: BackupSnapshot;
}

export interface SyncConflict {
  opId: string;
  entity: string;
  entityId: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  reason: string;
}

export interface SyncRunResult {
  configured: boolean;
  authenticated: boolean;
  pushed: number;
  pulled: number;
  conflicts: SyncConflict[];
  errors: string[];
  ranAt: string;
}
