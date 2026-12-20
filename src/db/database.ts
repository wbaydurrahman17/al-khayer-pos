import type {
  AuditLog,
  AuthRecord,
  AutoBackupRecord,
  BackupSnapshot,
  Category,
  Customer,
  DuePayment,
  Expense,
  ExpenseCategory,
  OtherIncome,
  Product,
  Purchase,
  Sale,
  SaleReturn,
  ServiceItem,
  ServiceSale,
  ShopSettings,
  StockAdjustment,
  Supplier,
  SyncQueueItem,
  SyncRunResult,
} from '../types';
import { runCloudSync } from '../services/firebaseClient';
import { computeChecksum } from '../utils/crypto';
import { generateId, getDhakaDateKey } from '../utils/format';
import {
  INITIAL_SETTINGS,
  createInitialCategories,
  createInitialExpenseCategories,
  createInitialServices,
  createOptionalSampleProducts,
  createOptionalSampleSuppliers,
} from './seedData';

const DB_NAME = 'al_khayer_digital_print_db';
const DB_VERSION = 2;

export const STORE_NAMES = [
  'categories',
  'products',
  'suppliers',
  'purchases',
  'customers',
  'sales',
  'returns',
  'duePayments',
  'services',
  'serviceSales',
  'expenseCategories',
  'expenses',
  'otherIncomes',
  'stockAdjustments',
  'auditLogs',
  'syncQueue',
  'autoBackups',
  'settings',
  'auth',
] as const;

export type StoreName = (typeof STORE_NAMES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      for (const name of STORE_NAMES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };

    request.onsuccess = async () => {
      const db = request.result;
      try {
        await ensureInitialSeed(db);
        resolve(db);
      } catch (err) {
        reject(err);
      }
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('IndexedDB খোলা যায়নি।'));
    };
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('ডেটাবেস ট্রানজেকশন ব্যর্থ হয়েছে।'));
    tx.onabort = () => reject(tx.error ?? new Error('ডেটাবেস ট্রানজেকশন বাতিল হয়েছে।'));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('ডেটাবেস অপারেশন ব্যর্থ হয়েছে।'));
  });
}

async function ensureInitialSeed(db: IDBDatabase): Promise<void> {
  const tx = db.transaction(['settings', 'categories', 'services', 'expenseCategories'], 'readwrite');
  const existingSettings = await reqPromise<ShopSettings | undefined>(tx.objectStore('settings').get('default'));
  if (!existingSettings) {
    tx.objectStore('settings').put(INITIAL_SETTINGS);
  }
  const catCount = await reqPromise<number>(tx.objectStore('categories').count());
  if (catCount === 0) {
    for (const c of createInitialCategories()) {
      tx.objectStore('categories').put(c);
    }
  } else {
    // Migration: ensure মধু subcategory exists under সুন্নতি সামগ্রী
    const sunnati = await reqPromise<Category | undefined>(tx.objectStore('categories').get('cat_sunnati'));
    if (sunnati && !sunnati.subcategories.some((s) => s.name === 'মধু')) {
      const updatedSubs = [...sunnati.subcategories];
      const otherIdx = updatedSubs.findIndex((s) => s.name === 'অন্যান্য');
      const honey = { id: 'sub_honey', name: 'মধু' };
      if (otherIdx >= 0) updatedSubs.splice(otherIdx, 0, honey);
      else updatedSubs.push(honey);
      tx.objectStore('categories').put({ ...sunnati, subcategories: updatedSubs, updatedAt: new Date().toISOString() });
    }
  }
  const srvCount = await reqPromise<number>(tx.objectStore('services').count());
  if (srvCount === 0) {
    for (const s of createInitialServices()) {
      tx.objectStore('services').put(s);
    }
  }
  const expCount = await reqPromise<number>(tx.objectStore('expenseCategories').count());
  if (expCount === 0) {
    for (const e of createInitialExpenseCategories()) {
      tx.objectStore('expenseCategories').put(e);
    }
  }
  await txDone(tx);
}

function makeAudit(action: string, entity: string, entityId: string, summary: string, actor = 'অ্যাডমিন'): AuditLog {
  return {
    id: generateId('aud'),
    action,
    entity,
    entityId,
    summary,
    actor,
    timestamp: new Date().toISOString(),
  };
}

function makeSyncOp(
  entity: string,
  entityId: string,
  action: 'create' | 'update' | 'delete',
  payload: unknown
): SyncQueueItem {
  const ts = new Date().toISOString();
  return {
    id: generateId('syn'),
    opId: generateId('op'),
    entity,
    entityId,
    action,
    payload,
    status: 'pending',
    attempts: 0,
    createdAt: ts,
    updatedAt: ts,
  };
}

// Generic CRUD helpers
export async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const res = await reqPromise<T[]>(tx.objectStore(storeName).getAll());
  return res ?? [];
}

export async function getById<T>(storeName: StoreName, id: string): Promise<T | undefined> {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqPromise<T | undefined>(tx.objectStore(storeName).get(id));
}

export async function putWithSync<T extends { id: string }>(
  storeName: StoreName,
  record: T,
  action: 'create' | 'update',
  auditSummary?: string
): Promise<T> {
  const db = await openDB();
  const stores: StoreName[] = [storeName];
  if (storeName !== 'auditLogs' && storeName !== 'syncQueue' && storeName !== 'auth') {
    stores.push('auditLogs', 'syncQueue');
  }
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore(storeName).put(record);
  if (stores.includes('auditLogs') && auditSummary) {
    tx.objectStore('auditLogs').put(makeAudit(action, storeName, record.id, auditSummary));
  }
  if (stores.includes('syncQueue')) {
    tx.objectStore('syncQueue').put(makeSyncOp(storeName, record.id, action, record));
  }
  await txDone(tx);
  return record;
}

export async function deleteWithSync(
  storeName: StoreName,
  id: string,
  auditSummary?: string
): Promise<void> {
  const db = await openDB();
  const stores: StoreName[] = [storeName];
  if (storeName !== 'auditLogs' && storeName !== 'syncQueue' && storeName !== 'auth') {
    stores.push('auditLogs', 'syncQueue');
  }
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore(storeName).delete(id);
  if (stores.includes('auditLogs') && auditSummary) {
    tx.objectStore('auditLogs').put(makeAudit('delete', storeName, id, auditSummary));
  }
  if (stores.includes('syncQueue')) {
    tx.objectStore('syncQueue').put(makeSyncOp(storeName, id, 'delete', { id }));
  }
  await txDone(tx);
}

// Auth
export async function getAdminAuth(): Promise<AuthRecord | undefined> {
  return getById<AuthRecord>('auth', 'admin');
}

export async function saveAdminAuth(record: AuthRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(['auth', 'auditLogs'], 'readwrite');
  tx.objectStore('auth').put(record);
  tx.objectStore('auditLogs').put(
    makeAudit('update', 'auth', 'admin', 'অ্যাডমিন অ্যাকাউন্ট তথ্য আপডেট করা হয়েছে', record.displayName)
  );
  await txDone(tx);
}

// Settings
export async function getSettings(): Promise<ShopSettings> {
  const s = await getById<ShopSettings>('settings', 'default');
  return s ?? INITIAL_SETTINGS;
}

export async function saveSettings(settings: ShopSettings): Promise<ShopSettings> {
  const updated = { ...settings, id: 'default' as const, updatedAt: new Date().toISOString() };
  return putWithSync('settings', updated, 'update', 'দোকানের সেটিংস আপডেট করা হয়েছে');
}

// Atomic Sale Transaction (prevents negative stock unless override allowed, records historical price snapshots)
export async function executeSaleTransaction(
  sale: Sale,
  allowStockOverride: boolean
): Promise<Sale> {
  const db = await openDB();
  const tx = db.transaction(['sales', 'products', 'customers', 'auditLogs', 'syncQueue'], 'readwrite');
  const productStore = tx.objectStore('products');

  // Verify stock atomically before committing
  for (const item of sale.items) {
    const prod = await reqPromise<Product | undefined>(productStore.get(item.productId));
    if (!prod) {
      tx.abort();
      throw new Error(`পণ্য পাওয়া যায়নি: ${item.productName}`);
    }
    if (!allowStockOverride && prod.stock < item.quantity) {
      tx.abort();
      throw new Error(`পর্যাপ্ত স্টক নেই: ${prod.name} (বর্তমান স্টক: ${prod.stock})`);
    }
    const nextProd: Product = {
      ...prod,
      stock: prod.stock - item.quantity,
      updatedAt: sale.createdAt,
    };
    productStore.put(nextProd);
    tx.objectStore('syncQueue').put(makeSyncOp('products', nextProd.id, 'update', nextProd));
  }

  tx.objectStore('sales').put(sale);
  tx.objectStore('syncQueue').put(makeSyncOp('sales', sale.id, 'create', sale));

  if (sale.customerId) {
    const custStore = tx.objectStore('customers');
    const cust = await reqPromise<Customer | undefined>(custStore.get(sale.customerId));
    if (cust) {
      const nextCust: Customer = {
        ...cust,
        totalPurchases: cust.totalPurchases + sale.total,
        totalPaid: cust.totalPaid + sale.paidAmount,
        totalDue: cust.totalDue + sale.dueAmount,
        updatedAt: sale.createdAt,
      };
      custStore.put(nextCust);
      tx.objectStore('syncQueue').put(makeSyncOp('customers', nextCust.id, 'update', nextCust));
    }
  }

  tx.objectStore('auditLogs').put(
    makeAudit(
      'create',
      'sales',
      sale.id,
      `নতুন বিক্রি সম্পন্ন: রসিদ ${sale.receiptNo}, মোট ৳${sale.total}, পরিশোধ ৳${sale.paidAmount}, বাকি ৳${sale.dueAmount}`
    )
  );

  await txDone(tx);
  return sale;
}

// Atomic Sale Return Transaction
export async function executeSaleReturnTransaction(ret: SaleReturn): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(['sales', 'returns', 'products', 'customers', 'auditLogs', 'syncQueue'], 'readwrite');
  const saleStore = tx.objectStore('sales');
  const sale = await reqPromise<Sale | undefined>(saleStore.get(ret.saleId));
  if (!sale) {
    tx.abort();
    throw new Error('মূল বিক্রির রেকর্ড পাওয়া যায়নি।');
  }

  const productStore = tx.objectStore('products');
  const updatedItems = sale.items.map((si) => {
    const matched = ret.items.find((ri) => ri.productId === si.productId);
    if (!matched) return si;
    return {
      ...si,
      returnedQuantity: (si.returnedQuantity ?? 0) + matched.quantity,
    };
  });

  // Restore stock for returned items
  for (const ri of ret.items) {
    const prod = await reqPromise<Product | undefined>(productStore.get(ri.productId));
    if (prod) {
      const nextProd: Product = {
        ...prod,
        stock: prod.stock + ri.quantity,
        updatedAt: ret.createdAt,
      };
      productStore.put(nextProd);
      tx.objectStore('syncQueue').put(makeSyncOp('products', nextProd.id, 'update', nextProd));
    }
  }

  const allReturned = updatedItems.every((it) => (it.returnedQuantity ?? 0) >= it.quantity);
  const newPaid = Math.max(0, sale.paidAmount - ret.cashRefund);
  const newDue = Math.max(0, sale.dueAmount - ret.dueReduced);
  const newTotal = Math.max(0, sale.total - ret.totalRefund);
  const returnedCost = ret.items.reduce((acc, it) => acc + it.quantity * it.costUnitPrice, 0);
  const newTotalCost = Math.max(0, sale.totalCost - returnedCost);

  const nextSale: Sale = {
    ...sale,
    items: updatedItems,
    total: newTotal,
    totalCost: newTotalCost,
    estimatedProfit: newTotal - newTotalCost,
    paidAmount: newPaid,
    dueAmount: newDue,
    status: allReturned ? 'returned' : 'partial_return',
    updatedAt: ret.createdAt,
  };

  saleStore.put(nextSale);
  tx.objectStore('returns').put(ret);
  tx.objectStore('syncQueue').put(makeSyncOp('sales', nextSale.id, 'update', nextSale));
  tx.objectStore('syncQueue').put(makeSyncOp('returns', ret.id, 'create', ret));

  if (sale.customerId) {
    const custStore = tx.objectStore('customers');
    const cust = await reqPromise<Customer | undefined>(custStore.get(sale.customerId));
    if (cust) {
      const nextCust: Customer = {
        ...cust,
        totalPurchases: Math.max(0, cust.totalPurchases - ret.totalRefund),
        totalPaid: Math.max(0, cust.totalPaid - ret.cashRefund),
        totalDue: Math.max(0, cust.totalDue - ret.dueReduced),
        updatedAt: ret.createdAt,
      };
      custStore.put(nextCust);
      tx.objectStore('syncQueue').put(makeSyncOp('customers', nextCust.id, 'update', nextCust));
    }
  }

  tx.objectStore('auditLogs').put(
    makeAudit(
      'return',
      'sales',
      sale.id,
      `পণ্য রিটার্ন: রসিদ ${sale.receiptNo}, ফেরত মূল্য ৳${ret.totalRefund}, কারণ: ${ret.reason}`
    )
  );

  await txDone(tx);
}

// Atomic Purchase Transaction
export async function executePurchaseTransaction(purchase: Purchase): Promise<Purchase> {
  const db = await openDB();
  const tx = db.transaction(['purchases', 'products', 'suppliers', 'auditLogs', 'syncQueue'], 'readwrite');
  const productStore = tx.objectStore('products');

  for (const item of purchase.items) {
    const prod = await reqPromise<Product | undefined>(productStore.get(item.productId));
    if (!prod) {
      tx.abort();
      throw new Error(`পণ্য পাওয়া যায়নি: ${item.productName}`);
    }
    const nextProd: Product = {
      ...prod,
      stock: prod.stock + item.quantity,
      purchasePrice: item.purchasePrice, // update latest purchase price reference; old sales keep snapshots!
      supplierId: purchase.supplierId,
      supplierName: purchase.supplierName,
      updatedAt: purchase.createdAt,
    };
    productStore.put(nextProd);
    tx.objectStore('syncQueue').put(makeSyncOp('products', nextProd.id, 'update', nextProd));
  }

  tx.objectStore('purchases').put(purchase);
  tx.objectStore('syncQueue').put(makeSyncOp('purchases', purchase.id, 'create', purchase));

  const supStore = tx.objectStore('suppliers');
  const sup = await reqPromise<Supplier | undefined>(supStore.get(purchase.supplierId));
  if (sup) {
    const nextSup: Supplier = {
      ...sup,
      totalPurchases: sup.totalPurchases + purchase.total,
      totalPaid: sup.totalPaid + purchase.paidAmount,
      totalDue: sup.totalDue + purchase.dueAmount,
      updatedAt: purchase.createdAt,
    };
    supStore.put(nextSup);
    tx.objectStore('syncQueue').put(makeSyncOp('suppliers', nextSup.id, 'update', nextSup));
  }

  tx.objectStore('auditLogs').put(
    makeAudit(
      'create',
      'purchases',
      purchase.id,
      `নতুন ক্রয় সম্পন্ন: চালান ${purchase.invoiceNo}, মোট ৳${purchase.total}, বাকি ৳${purchase.dueAmount}`
    )
  );

  await txDone(tx);
  return purchase;
}

// Atomic Stock Adjustment
export async function executeStockAdjustment(
  productId: string,
  delta: number,
  reason: string
): Promise<StockAdjustment> {
  const db = await openDB();
  const tx = db.transaction(['products', 'stockAdjustments', 'auditLogs', 'syncQueue'], 'readwrite');
  const productStore = tx.objectStore('products');
  const prod = await reqPromise<Product | undefined>(productStore.get(productId));
  if (!prod) {
    tx.abort();
    throw new Error('পণ্য পাওয়া যায়নি।');
  }
  const newStock = Math.max(0, prod.stock + delta);
  const ts = new Date().toISOString();
  const adj: StockAdjustment = {
    id: generateId('adj'),
    productId: prod.id,
    productName: prod.name,
    previousStock: prod.stock,
    change: newStock - prod.stock,
    newStock,
    reason,
    date: getDhakaDateKey(),
    createdAt: ts,
  };
  const nextProd: Product = { ...prod, stock: newStock, updatedAt: ts };
  productStore.put(nextProd);
  tx.objectStore('stockAdjustments').put(adj);
  tx.objectStore('syncQueue').put(makeSyncOp('products', nextProd.id, 'update', nextProd));
  tx.objectStore('syncQueue').put(makeSyncOp('stockAdjustments', adj.id, 'create', adj));
  tx.objectStore('auditLogs').put(
    makeAudit(
      'update',
      'products',
      prod.id,
      `স্টক সমন্বয় (${prod.name}): ${prod.stock} → ${newStock} (${reason})`
    )
  );
  await txDone(tx);
  return adj;
}

// Atomic Due Payment (Customer or Supplier)
export async function executeDuePayment(payment: DuePayment): Promise<DuePayment> {
  const db = await openDB();
  const partyStoreName = payment.partyType === 'customer' ? 'customers' : 'suppliers';
  const tx = db.transaction([partyStoreName, 'duePayments', 'auditLogs', 'syncQueue'], 'readwrite');
  const partyStore = tx.objectStore(partyStoreName);
  const party = await reqPromise<Customer | Supplier | undefined>(partyStore.get(payment.partyId));
  if (!party) {
    tx.abort();
    throw new Error('সংশ্লিষ্ট ব্যক্তি বা সরবরাহকারী পাওয়া যায়নি।');
  }
  const nextParty = {
    ...party,
    totalPaid: party.totalPaid + payment.amount,
    totalDue: Math.max(0, party.totalDue - payment.amount),
    updatedAt: payment.createdAt,
  };
  partyStore.put(nextParty);
  tx.objectStore('duePayments').put(payment);
  tx.objectStore('syncQueue').put(makeSyncOp(partyStoreName, party.id, 'update', nextParty));
  tx.objectStore('syncQueue').put(makeSyncOp('duePayments', payment.id, 'create', payment));
  tx.objectStore('auditLogs').put(
    makeAudit(
      'payment',
      partyStoreName,
      party.id,
      `${payment.partyType === 'customer' ? 'কাস্টমার বকেয়া আদায়' : 'সরবরাহকারী পরিশোধ'}: ${party.name}, ৳${payment.amount} (রসিদ ${payment.receiptNo})`
    )
  );
  await txDone(tx);
  return payment;
}

// Load all business data in one parallel batch
export interface AllAppData {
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
  syncQueue: SyncQueueItem[];
  settings: ShopSettings;
}

export async function loadAllData(): Promise<AllAppData> {
  const [
    categories,
    products,
    suppliers,
    purchases,
    customers,
    sales,
    returns,
    duePayments,
    services,
    serviceSales,
    expenseCategories,
    expenses,
    otherIncomes,
    stockAdjustments,
    auditLogs,
    syncQueue,
    settings,
  ] = await Promise.all([
    getAll<Category>('categories'),
    getAll<Product>('products'),
    getAll<Supplier>('suppliers'),
    getAll<Purchase>('purchases'),
    getAll<Customer>('customers'),
    getAll<Sale>('sales'),
    getAll<SaleReturn>('returns'),
    getAll<DuePayment>('duePayments'),
    getAll<ServiceItem>('services'),
    getAll<ServiceSale>('serviceSales'),
    getAll<ExpenseCategory>('expenseCategories'),
    getAll<Expense>('expenses'),
    getAll<OtherIncome>('otherIncomes'),
    getAll<StockAdjustment>('stockAdjustments'),
    getAll<AuditLog>('auditLogs'),
    getAll<SyncQueueItem>('syncQueue'),
    getSettings(),
  ]);

  return {
    categories,
    products: products.map((p) => ({
      ...p,
      openingStock: typeof p.openingStock === 'number' ? p.openingStock : p.stock,
    })),
    suppliers,
    purchases,
    customers,
    sales,
    returns,
    duePayments,
    services,
    serviceSales,
    expenseCategories,
    expenses,
    otherIncomes,
    stockAdjustments,
    auditLogs: auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    syncQueue: syncQueue.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    settings,
  };
}

// Optional Sample Products Loader (triggered explicitly by user)
export async function loadSampleProducts(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(['suppliers', 'products', 'auditLogs', 'syncQueue'], 'readwrite');
  for (const s of createOptionalSampleSuppliers()) {
    tx.objectStore('suppliers').put(s);
    tx.objectStore('syncQueue').put(makeSyncOp('suppliers', s.id, 'create', s));
  }
  for (const p of createOptionalSampleProducts()) {
    tx.objectStore('products').put(p);
    tx.objectStore('syncQueue').put(makeSyncOp('products', p.id, 'create', p));
  }
  tx.objectStore('auditLogs').put(
    makeAudit('seed', 'products', 'sample', 'নমুনা পণ্য ও সরবরাহকারী লোড করা হয়েছে')
  );
  await txDone(tx);
}

// Full JSON Backup Snapshot
export async function createBackupSnapshot(): Promise<BackupSnapshot> {
  const all = await loadAllData();
  const data: BackupSnapshot['data'] = {
    categories: all.categories,
    products: all.products,
    suppliers: all.suppliers,
    purchases: all.purchases,
    customers: all.customers,
    sales: all.sales,
    returns: all.returns,
    duePayments: all.duePayments,
    services: all.services,
    serviceSales: all.serviceSales,
    expenseCategories: all.expenseCategories,
    expenses: all.expenses,
    otherIncomes: all.otherIncomes,
    stockAdjustments: all.stockAdjustments,
    auditLogs: all.auditLogs,
    settings: [all.settings],
  };
  const checksum = await computeChecksum(JSON.stringify(data));
  const exportedAt = new Date().toISOString();
  await saveSettings({ ...all.settings, lastBackupAt: exportedAt });
  return {
    version: '1.0',
    appName: 'আল খায়ের ডিজিটাল প্রিন্ট',
    exportedAt,
    checksum,
    data,
  };
}

export async function restoreBackupSnapshot(
  snapshot: BackupSnapshot,
  mode: 'merge' | 'replace'
): Promise<{ importedCount: number }> {
  if (!snapshot || !snapshot.data || typeof snapshot.data !== 'object') {
    throw new Error('অবৈধ ব্যাকআপ ফাইল ফরম্যাট।');
  }
  const db = await openDB();
  const targetStores = Object.keys(snapshot.data).filter((k) =>
    (STORE_NAMES as readonly string[]).includes(k) && k !== 'auth'
  ) as StoreName[];

  if (targetStores.length === 0) {
    throw new Error('ব্যাকআপ ফাইলে কোনো পুনরুদ্ধারযোগ্য ডেটা পাওয়া যায়নি।');
  }

  const tx = db.transaction([...targetStores, 'auditLogs'], 'readwrite');
  let importedCount = 0;

  for (const storeName of targetStores) {
    const store = tx.objectStore(storeName);
    const items = snapshot.data[storeName as keyof BackupSnapshot['data']];
    if (!Array.isArray(items)) continue;
    if (mode === 'replace') {
      store.clear();
    }
    for (const item of items) {
      if (item && typeof item === 'object' && 'id' in item) {
        if (mode === 'merge') {
          const existing = await reqPromise<Record<string, unknown> | undefined>(
            store.get((item as { id: string }).id)
          );
          // Conflict-aware: never silently overwrite newer local record during merge
          if (existing && typeof existing.updatedAt === 'string' && typeof (item as { updatedAt?: string }).updatedAt === 'string') {
            if (existing.updatedAt > ((item as { updatedAt?: string }).updatedAt ?? '')) {
              continue;
            }
          }
        }
        store.put(item);
        importedCount++;
      }
    }
  }

  tx.objectStore('auditLogs').put(
    makeAudit(
      'restore',
      'backup',
      snapshot.checksum || 'backup',
      `ব্যাকআপ পুনরুদ্ধার সম্পন্ন (${mode === 'replace' ? 'সম্পূর্ণ প্রতিস্থাপন' : 'মার্জ মোড'}), মোট রেকর্ড: ${importedCount}`
    )
  );
  await txDone(tx);
  return { importedCount };
}

export async function clearAllBusinessData(): Promise<void> {
  const db = await openDB();
  const clearStores = STORE_NAMES.filter((s) => s !== 'auth' && s !== 'settings');
  const tx = db.transaction(clearStores, 'readwrite');
  for (const s of clearStores) {
    tx.objectStore(s).clear();
  }
  await txDone(tx);
  await ensureInitialSeed(db);
}

export async function retrySyncQueueItem(id: string): Promise<void> {
  const item = await getById<SyncQueueItem>('syncQueue', id);
  if (!item) return;
  const db = await openDB();
  const tx = db.transaction('syncQueue', 'readwrite');
  tx.objectStore('syncQueue').put({
    ...item,
    attempts: item.attempts + 1,
    status: 'failed',
    error: 'Firebase ক্লাউড কনফিগারেশন যুক্ত করা নেই — ডেটা লোকাল IndexedDB-তে সুরক্ষিত আছে।',
    updatedAt: new Date().toISOString(),
  });
  await txDone(tx);
}

export async function deleteSyncQueueItem(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction('syncQueue', 'readwrite');
  tx.objectStore('syncQueue').delete(id);
  await txDone(tx);
}

// Move product between categories
export async function moveProductCategory(
  productId: string,
  newCategoryId: string,
  newSubcategoryId?: string
): Promise<void> {
  const prod = await getById<Product>('products', productId);
  if (!prod) throw new Error('পণ্য পাওয়া যায়নি।');
  await putWithSync(
    'products',
    {
      ...prod,
      categoryId: newCategoryId,
      subcategoryId: newSubcategoryId,
      updatedAt: new Date().toISOString(),
    },
    'update',
    `পণ্য ক্যাটাগরি পরিবর্তন: ${prod.name}`
  );
}

export async function recordServiceSaleTransaction(ss: ServiceSale): Promise<ServiceSale> {
  const db = await openDB();
  const tx = db.transaction(['serviceSales', 'customers', 'auditLogs', 'syncQueue'], 'readwrite');
  tx.objectStore('serviceSales').put(ss);
  tx.objectStore('syncQueue').put(makeSyncOp('serviceSales', ss.id, 'create', ss));
  if (ss.customerId && ss.dueAmount > 0) {
    const custStore = tx.objectStore('customers');
    const cust = await reqPromise<Customer | undefined>(custStore.get(ss.customerId));
    if (cust) {
      const nextCust: Customer = {
        ...cust,
        totalPurchases: cust.totalPurchases + ss.total,
        totalPaid: cust.totalPaid + ss.paidAmount,
        totalDue: cust.totalDue + ss.dueAmount,
        updatedAt: ss.createdAt,
      };
      custStore.put(nextCust);
      tx.objectStore('syncQueue').put(makeSyncOp('customers', nextCust.id, 'update', nextCust));
    }
  }
  tx.objectStore('auditLogs').put(
    makeAudit('create', 'serviceSales', ss.id, `সার্ভিস বিক্রি: ${ss.serviceName}, মোট ৳${ss.total}, লাভ ৳${ss.profit}`)
  );
  await txDone(tx);
  return ss;
}

// Automatic rolling daily local backup (keeps latest 7 snapshots inside IndexedDB)
export async function saveAutoLocalBackup(): Promise<AutoBackupRecord> {
  const today = getDhakaDateKey();
  const id = `auto_${today}`;
  const snapshot = await createBackupSnapshot();
  const recordCount = Object.values(snapshot.data).reduce(
    (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
    0
  );
  const record: AutoBackupRecord = {
    id,
    date: today,
    createdAt: new Date().toISOString(),
    recordCount,
    snapshot,
  };
  const db = await openDB();
  const tx = db.transaction('autoBackups', 'readwrite');
  const store = tx.objectStore('autoBackups');
  store.put(record);
  const all = await reqPromise<AutoBackupRecord[]>(store.getAll());
  if (all.length > 7) {
    const sorted = all.sort((a, b) => b.date.localeCompare(a.date));
    for (const old of sorted.slice(7)) {
      store.delete(old.id);
    }
  }
  await txDone(tx);
  return record;
}

export async function getAutoLocalBackups(): Promise<AutoBackupRecord[]> {
  const list = await getAll<AutoBackupRecord>('autoBackups');
  return list.sort((a, b) => b.date.localeCompare(a.date));
}

export async function markSyncOpStatus(
  id: string,
  status: 'synced' | 'failed',
  error?: string
): Promise<void> {
  const item = await getById<SyncQueueItem>('syncQueue', id);
  if (!item) return;
  const db = await openDB();
  const tx = db.transaction('syncQueue', 'readwrite');
  tx.objectStore('syncQueue').put({
    ...item,
    status,
    error,
    attempts: status === 'failed' ? item.attempts + 1 : item.attempts,
    updatedAt: new Date().toISOString(),
  });
  await txDone(tx);
}

export async function applyRemoteSyncRecord(
  entity: string,
  remote: Record<string, unknown>
): Promise<'applied' | 'skipped_local_newer'> {
  if (!(STORE_NAMES as readonly string[]).includes(entity) || entity === 'auth' || entity === 'syncQueue' || entity === 'autoBackups') {
    return 'skipped_local_newer';
  }
  const id = typeof remote.id === 'string' ? remote.id : '';
  if (!id) return 'skipped_local_newer';
  const db = await openDB();
  const tx = db.transaction(entity as StoreName, 'readwrite');
  const store = tx.objectStore(entity as StoreName);
  const existing = await reqPromise<Record<string, unknown> | undefined>(store.get(id));
  if (existing) {
    const localTs =
      typeof existing.updatedAt === 'string'
        ? existing.updatedAt
        : typeof existing.createdAt === 'string'
          ? existing.createdAt
          : '';
    const remoteTs =
      typeof remote.updatedAt === 'string'
        ? remote.updatedAt
        : typeof remote.createdAt === 'string'
          ? remote.createdAt
          : '';
    if (localTs && remoteTs && localTs >= remoteTs) {
      await txDone(tx);
      return 'skipped_local_newer';
    }
  }
  store.put(remote);
  await txDone(tx);
  return 'applied';
}

export async function syncAllPendingWithCloud(): Promise<SyncRunResult> {
  const pending = await getAll<SyncQueueItem>('syncQueue');
  return runCloudSync(pending, {
    markSynced: (id) => markSyncOpStatus(id, 'synced'),
    markFailed: (id, err) => markSyncOpStatus(id, 'failed', err),
    applyRemoteRecord: applyRemoteSyncRecord,
  });
}

