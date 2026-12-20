import React, { useMemo, useRef, useState } from 'react';
import { Search, Plus, Minus, Trash2, Printer, RotateCcw, UserPlus } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { executeSaleReturnTransaction, executeSaleTransaction, putWithSync } from '../db/database';
import type { Customer, PaymentMethod, Product, ReceiptData, Sale, SaleItem } from '../types';
import {
  formatDateDDMMYYYY,
  formatDateTimeDhaka,
  formatMoney,
  generateId,
  generateReceiptNo,
  getDhakaDateKey,
  safeNumber,
} from '../utils/format';
import { Button, EmptyState, Field, inputCls, Modal, SectionHeader } from '../components/UI';

type Tab = 'pos' | 'history';

export const POS: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  onOpenReceipt: (receipt: ReceiptData) => void;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, onOpenReceipt, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const [tab, setTab] = useState<Tab>('pos');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  const [cart, setCart] = useState<Array<{ product: Product; qty: number }>>([]);
  const [discount, setDiscount] = useState('0');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'partial' | 'due'>('cash');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('নগদ');
  const [paidInput, setPaidInput] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);

  // Quick customer add modal
  const [custModal, setCustModal] = useState(false);
  const [custForm, setCustForm] = useState({ name: '', mobile: '', address: '' });

  // Return modal
  const [returnSale, setReturnSale] = useState<Sale | null>(null);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState('');

  const productCategories = useMemo(
    () => data.categories.filter((c) => !c.isService),
    [data.categories]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.products.filter((p) => {
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.sku} ${p.barcode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.products, search, catFilter]);

  const addToCart = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      const nextQty = (existing?.qty ?? 0) + 1;
      if (!data.settings.allowStockOverride && nextQty > product.stock) {
        notify('warning', `পর্যাপ্ত স্টক নেই: ${product.name} (সর্বোচ্চ ${product.stock} ${product.unit})`);
        return prev;
      }
      if (existing) {
        return prev.map((i) => (i.product.id === product.id ? { ...i, qty: nextQty } : i));
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => {
          if (i.product.id !== productId) return i;
          const next = i.qty + delta;
          if (next <= 0) return null;
          if (!data.settings.allowStockOverride && next > i.product.stock) {
            notify('warning', `স্টক সীমা অতিক্রম করা যাবে না (সর্বোচ্চ ${i.product.stock})।`);
            return i;
          }
          return { ...i, qty: next };
        })
        .filter((x): x is { product: Product; qty: number } => x !== null)
    );
  };

  const subtotal = useMemo(
    () => cart.reduce((acc, i) => acc + i.product.sellingPrice * i.qty, 0),
    [cart]
  );
  const discountNum = Math.min(subtotal, Math.max(0, safeNumber(discount, 0)));
  const total = Math.max(0, subtotal - discountNum);
  const paidAmount =
    paymentMode === 'cash'
      ? total
      : paymentMode === 'due'
        ? 0
        : Math.min(total, Math.max(0, safeNumber(paidInput, 0)));
  const dueAmount = Math.max(0, total - paidAmount);

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custForm.name.trim()) {
      notify('error', 'কাস্টমারের নাম লিখুন।');
      return;
    }
    const ts = new Date().toISOString();
    const record: Customer = {
      id: generateId('cus'),
      name: custForm.name.trim(),
      mobile: custForm.mobile.trim(),
      address: custForm.address.trim(),
      totalPurchases: 0,
      totalPaid: 0,
      totalDue: 0,
      createdAt: ts,
      updatedAt: ts,
    };
    await putWithSync('customers', record, 'create', `নতুন কাস্টমার: ${record.name}`);
    setSelectedCustomerId(record.id);
    setCustModal(false);
    setCustForm({ name: '', mobile: '', address: '' });
    notify('success', 'নতুন কাস্টমার যোগ হয়েছে।');
    await onRefresh();
  };

  const handleCompleteSale = async () => {
    if (submittingRef.current) return;
    if (cart.length === 0) {
      notify('error', 'বিক্রির জন্য কার্টে অন্তত একটি পণ্য যোগ করুন।');
      return;
    }
    if (dueAmount > 0 && !selectedCustomerId) {
      notify('error', 'বাকি বা আংশিক পরিশোধের ক্ষেত্রে অবশ্যই কাস্টমার নির্বাচন করুন।');
      return;
    }
    submittingRef.current = true;
    const customer = data.customers.find((c) => c.id === selectedCustomerId);
    const ts = new Date().toISOString();
    const items: SaleItem[] = cart.map((c) => ({
      productId: c.product.id,
      productName: c.product.name,
      categoryId: c.product.categoryId,
      unit: c.product.unit,
      quantity: c.qty,
      returnedQuantity: 0,
      purchasePriceSnapshot: c.product.purchasePrice,
      sellingPriceSnapshot: c.product.sellingPrice,
      total: c.product.sellingPrice * c.qty,
    }));
    const totalCost = items.reduce((a, it) => a + it.purchasePriceSnapshot * it.quantity, 0);
    const sale: Sale = {
      id: generateId('sal'),
      receiptNo: generateReceiptNo('INV'),
      customerId: customer?.id,
      customerName: customer?.name || 'সাধারণ কাস্টমার (ওয়াক-ইন)',
      customerMobile: customer?.mobile,
      items,
      subtotal,
      discount: discountNum,
      total,
      totalCost,
      estimatedProfit: total - totalCost,
      paidAmount,
      dueAmount,
      paymentMethod: paymentMode === 'due' ? 'বাকি' : paymentMethod,
      status: 'completed',
      note: note.trim() || undefined,
      date: getDhakaDateKey(),
      createdAt: ts,
      updatedAt: ts,
    };

    setBusy(true);
    try {
      await executeSaleTransaction(sale, data.settings.allowStockOverride);
      notify('success', `বিক্রি সম্পন্ন! রসিদ নং: ${sale.receiptNo}`);
      setCart([]);
      setDiscount('0');
      setPaidInput('');
      setNote('');
      setPaymentMode('cash');
      await onRefresh();
      onOpenReceipt(saleToReceipt(sale));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'বিক্রি সম্পন্ন করা যায়নি।');
    } finally {
      setBusy(false);
      submittingRef.current = false;
    }
  };

  const openReturn = (sale: Sale) => {
    setReturnSale(sale);
    const init: Record<string, string> = {};
    for (const it of sale.items) {
      init[it.productId] = '0';
    }
    setReturnQtyMap(init);
    setReturnReason('');
  };

  const handleConfirmReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnSale) return;
    const retItems = returnSale.items
      .map((it) => {
        const remaining = it.quantity - (it.returnedQuantity ?? 0);
        const qty = Math.min(remaining, Math.max(0, Math.floor(safeNumber(returnQtyMap[it.productId], 0))));
        if (qty <= 0) return null;
        return {
          productId: it.productId,
          productName: it.productName,
          quantity: qty,
          refundUnitPrice: it.sellingPriceSnapshot,
          costUnitPrice: it.purchasePriceSnapshot,
          total: qty * it.sellingPriceSnapshot,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (retItems.length === 0) {
      notify('error', 'ফেরত দেওয়ার জন্য অন্তত ১টি পণ্যের পরিমাণ লিখুন।');
      return;
    }
    if (!returnReason.trim()) {
      notify('error', 'রিটার্নের কারণ লিখুন।');
      return;
    }

    const totalRefund = Math.min(
      returnSale.total,
      retItems.reduce((a, b) => a + b.total, 0)
    );
    const dueReduced = Math.min(returnSale.dueAmount, totalRefund);
    const cashRefund = Math.max(0, totalRefund - dueReduced);

    await executeSaleReturnTransaction({
      id: generateId('ret'),
      saleId: returnSale.id,
      receiptNo: returnSale.receiptNo,
      customerId: returnSale.customerId,
      customerName: returnSale.customerName,
      items: retItems,
      totalRefund,
      cashRefund,
      dueReduced,
      reason: returnReason.trim(),
      date: getDhakaDateKey(),
      createdAt: new Date().toISOString(),
    });
    notify('success', 'পণ্য রিটার্ন সম্পন্ন হয়েছে। স্টক ও হিসাব আপডেট হয়েছে।');
    setReturnSale(null);
    await onRefresh();
  };

  const sortedSales = useMemo(
    () => [...data.sales].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data.sales]
  );

  return (
    <div className="space-y-4">
      <SectionHeader
        title="বিক্রি ও POS কাউন্টার"
        subtitle="দ্রুত পণ্য নির্বাচন করুন, বিল তৈরি করুন এবং থার্মাল বা A4 রসিদ প্রিন্ট করুন"
        actions={
          <div className="flex items-center gap-1 p-1 bg-[#EBF1ED] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('pos')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'pos' ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53]'
              }`}
            >
              POS কাউন্টার
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'history' ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53]'
              }`}
            >
              বিক্রির ইতিহাস ({data.sales.length})
            </button>
          </div>
        }
      />

      {tab === 'pos' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Product Picker */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-3">
            <div className="bg-white border border-[#E0E8E3] rounded-xl p-3 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#5C6F64] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="পণ্যের নাম, আইডি বা বারকোড স্ক্যান করুন..."
                  className={`${inputCls} pl-9`}
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setCatFilter('all')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                    catFilter === 'all' ? 'bg-[#0F5132] text-white' : 'bg-[#F1F5F2] text-[#3C5044] hover:bg-[#E2ECE5]'
                  }`}
                >
                  সব পণ্য
                </button>
                {productCategories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCatFilter(c.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                      catFilter === c.id ? 'bg-[#0F5132] text-white' : 'bg-[#F1F5F2] text-[#3C5044] hover:bg-[#E2ECE5]'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <EmptyState
                title="কোনো পণ্য পাওয়া যায়নি"
                description="পণ্য ব্যবস্থাপনা পাতা থেকে নতুন পণ্য যোগ করুন বা খুঁজতে ভিন্ন শব্দ ব্যবহার করুন।"
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                {filteredProducts.map((p) => {
                  const outOfStock = p.stock <= 0;
                  const inCart = cart.find((i) => i.product.id === p.id)?.qty ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addToCart(p)}
                      disabled={outOfStock && !data.settings.allowStockOverride}
                      className={`text-left bg-white border rounded-xl p-3 transition-colors flex flex-col justify-between gap-2 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                        inCart > 0 ? 'border-[#0F5132] ring-1 ring-[#0F5132]/20' : 'border-[#E0E8E3] hover:border-[#0F5132]/60'
                      }`}
                    >
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[#0F1F17] line-clamp-2 leading-snug">{p.name}</p>
                        <p className="text-xs text-[#5C6F64] font-mono">{p.sku}</p>
                      </div>
                      <div className="pt-2 border-t border-[#EEF3F0] flex items-end justify-between gap-1">
                        <span className="text-base font-bold text-[#0F5132] tabular-nums">
                          {formatMoney(p.sellingPrice, sym)}
                        </span>
                        <span className={`text-[11px] font-medium tabular-nums ${outOfStock ? 'text-[#B91C1C]' : 'text-[#4B5E53]'}`}>
                          {outOfStock ? 'স্টক শেষ' : `স্টক ${p.stock}`}
                        </span>
                      </div>
                      {inCart > 0 && (
                        <span className="text-[11px] font-semibold text-[#0F5132]">কার্টে আছে: {inCart} {p.unit}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cart & Checkout */}
          <div className="lg:col-span-5 xl:col-span-4 bg-white border border-[#E0E8E3] rounded-xl p-4 space-y-4 lg:sticky lg:top-20">
            <div className="flex items-center justify-between border-b border-[#EEF3F0] pb-2.5">
              <h3 className="text-base font-bold text-[#0F1F17]">বিল ও কার্ট ({cart.length})</h3>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                >
                  কার্ট খালি করুন
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="text-sm text-[#5C6F64] text-center py-8">
                বাম পাশের তালিকা থেকে পণ্য ট্যাপ করে কার্টে যোগ করুন।
              </p>
            ) : (
              <div className="divide-y divide-[#EEF3F0] max-h-[260px] overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div key={item.product.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#0F1F17] truncate">{item.product.name}</p>
                      <p className="text-xs text-[#5C6F64] tabular-nums">
                        {formatMoney(item.product.sellingPrice, sym)} × {item.qty}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product.id, -1)}
                        className="w-7 h-7 rounded-md bg-[#F1F5F2] hover:bg-[#DFE8E2] flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center text-sm font-semibold tabular-nums">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product.id, 1)}
                        className="w-7 h-7 rounded-md bg-[#F1F5F2] hover:bg-[#DFE8E2] flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-16 text-right text-sm font-semibold tabular-nums">
                        {formatMoney(item.product.sellingPrice * item.qty, sym)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCart((p) => p.filter((x) => x.product.id !== item.product.id))}
                        className="p-1 text-[#B91C1C] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 pt-2 border-t border-[#E6ECE8]">
              <Field label="কাস্টমার">
                <div className="flex gap-2">
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">সাধারণ কাস্টমার (ওয়াক-ইন)</option>
                    {data.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.mobile ? `(${c.mobile})` : ''}
                      </option>
                    ))}
                  </select>
                  <Button type="button" variant="secondary" onClick={() => setCustModal(true)} title="নতুন কাস্টমার">
                    <UserPlus className="w-4 h-4" />
                  </Button>
                </div>
              </Field>

              <div className="flex justify-between text-sm">
                <span className="text-[#4B5E53]">উপমোট</span>
                <span className="font-semibold tabular-nums">{formatMoney(subtotal, sym)}</span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-[#4B5E53]">ডিসকাউন্ট (৳)</span>
                <input
                  type="number"
                  min="0"
                  max={subtotal}
                  step="0.01"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className={`${inputCls} !w-28 text-right tabular-nums !min-h-[36px]`}
                />
              </div>

              <div className="flex justify-between text-lg font-bold pt-2 border-t border-[#E6ECE8]">
                <span>সর্বমোট</span>
                <span className="text-[#0F5132] tabular-nums">{formatMoney(total, sym)}</span>
              </div>

              {/* Payment Mode */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F5F2] rounded-lg">
                {(
                  [
                    { id: 'cash', label: 'সম্পূর্ণ নগদ' },
                    { id: 'partial', label: 'আংশিক' },
                    { id: 'due', label: 'সম্পূর্ণ বাকি' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMode(m.id)}
                    className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      paymentMode === m.id ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {paymentMode === 'partial' && (
                <Field label="এখন পরিশোধ (৳)">
                  <input
                    type="number"
                    min="0"
                    max={total}
                    step="0.01"
                    value={paidInput}
                    onChange={(e) => setPaidInput(e.target.value)}
                    className={`${inputCls} tabular-nums`}
                    placeholder="পরিমাণ লিখুন"
                  />
                </Field>
              )}

              {paymentMode !== 'due' && (
                <Field label="পেমেন্ট মাধ্যম">
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className={inputCls}
                  >
                    <option value="নগদ">নগদ</option>
                    <option value="বিকাশ">বিকাশ</option>
                    <option value="নগদ (মোবাইল)">নগদ (মোবাইল)</option>
                    <option value="রকেট">রকেট</option>
                    <option value="ব্যাংক">ব্যাংক</option>
                  </select>
                </Field>
              )}

              <div className="flex justify-between text-sm font-semibold">
                <span>পরিশোধিত / বাকি</span>
                <span className="tabular-nums">
                  <span className="text-[#15803D]">{formatMoney(paidAmount, sym)}</span>
                  {' / '}
                  <span className={dueAmount > 0 ? 'text-[#B45309]' : 'text-[#5C6F64]'}>
                    {formatMoney(dueAmount, sym)}
                  </span>
                </span>
              </div>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={inputCls}
                placeholder="রসিদে নোট (ঐচ্ছিক)"
              />

              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={handleCompleteSale}
                disabled={busy || cart.length === 0}
              >
                {busy ? 'সম্পন্ন হচ্ছে...' : 'বিক্রি সম্পন্ন ও রসিদ প্রিন্ট'}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        /* Sales History Tab */
        sortedSales.length === 0 ? (
          <EmptyState title="কোনো বিক্রির রেকর্ড নেই" description="POS কাউন্টার থেকে বিক্রি সম্পন্ন করলে এখানে দেখা যাবে।" />
        ) : (
          <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                  <tr className="text-left">
                    <th className="py-3 px-4">রসিদ নং</th>
                    <th className="py-3 px-3">তারিখ</th>
                    <th className="py-3 px-3">কাস্টমার</th>
                    <th className="py-3 px-3 text-right">মোট</th>
                    <th className="py-3 px-3 text-right">পরিশোধ</th>
                    <th className="py-3 px-3 text-right">বাকি</th>
                    <th className="py-3 px-3 text-right">আনুমানিক লাভ</th>
                    <th className="py-3 px-3">অবস্থা</th>
                    <th className="py-3 px-4 text-right">ব্যবস্থা</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {sortedSales.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-4 font-mono text-xs font-semibold whitespace-nowrap">{s.receiptNo}</td>
                      <td className="py-3 px-3 text-xs text-[#4B5E53] tabular-nums whitespace-nowrap">{formatDateDDMMYYYY(s.date)}</td>
                      <td className="py-3 px-3">{s.customerName}</td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(s.total, sym)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#15803D] whitespace-nowrap">{formatMoney(s.paidAmount, sym)}</td>
                      <td className={`py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${s.dueAmount > 0 ? 'text-[#B45309]' : 'text-[#5C6F64]'}`}>
                        {formatMoney(s.dueAmount, sym)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#0F5132] whitespace-nowrap">{formatMoney(s.estimatedProfit, sym)}</td>
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        {s.status === 'returned' ? (
                          <span className="text-[#B91C1C] font-medium">রিটার্নকৃত</span>
                        ) : s.status === 'partial_return' ? (
                          <span className="text-[#B45309] font-medium">আংশিক রিটার্ন</span>
                        ) : (
                          <span className="text-[#15803D] font-medium">সম্পন্ন</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(saleToReceipt(s))}
                            title="রসিদ প্রিন্ট"
                            className="p-1.5 rounded-lg text-[#0F5132] hover:bg-[#E8F3EC] cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {s.status !== 'returned' && (
                            <button
                              type="button"
                              onClick={() => openReturn(s)}
                              title="পণ্য রিটার্ন"
                              className="p-1.5 rounded-lg text-[#B45309] hover:bg-[#FFFBEB] cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Quick Add Customer Modal */}
      <Modal open={custModal} title="নতুন কাস্টমার যোগ করুন" onClose={() => setCustModal(false)} maxWidth="max-w-md">
        <form onSubmit={handleQuickAddCustomer} className="space-y-4">
          <Field label="কাস্টমারের নাম" required>
            <input
              type="text"
              value={custForm.name}
              onChange={(e) => setCustForm((f) => ({ ...f, name: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="মোবাইল নম্বর">
            <input
              type="text"
              value={custForm.mobile}
              onChange={(e) => setCustForm((f) => ({ ...f, mobile: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="ঠিকানা">
            <input
              type="text"
              value={custForm.address}
              onChange={(e) => setCustForm((f) => ({ ...f, address: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCustModal(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              যোগ করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Sale Return Modal */}
      <Modal
        open={!!returnSale}
        title={`পণ্য রিটার্ন — ${returnSale?.receiptNo || ''}`}
        onClose={() => setReturnSale(null)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleConfirmReturn} className="space-y-4">
          <p className="text-xs text-[#4B5E53]">
            ফেরত দেওয়া পণ্যের স্টক স্বয়ংক্রিয়ভাবে বাড়বে এবং বিক্রির হিসাব ও বকেয়া সমন্বয় করা হবে।
          </p>
          <div className="divide-y divide-[#EEF3F0] border border-[#E0E8E3] rounded-lg">
            {returnSale?.items.map((it) => {
              const available = it.quantity - (it.returnedQuantity ?? 0);
              return (
                <div key={it.productId} className="p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#0F1F17]">{it.productName}</p>
                    <p className="text-xs text-[#5C6F64] tabular-nums">
                      বিক্রীত: {it.quantity} · ফেরতযোগ্য: {available} · দর: {formatMoney(it.sellingPriceSnapshot, sym)}
                    </p>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max={available}
                    disabled={available <= 0}
                    value={returnQtyMap[it.productId] || '0'}
                    onChange={(e) => setReturnQtyMap((m) => ({ ...m, [it.productId]: e.target.value }))}
                    className={`${inputCls} !w-20 text-center tabular-nums`}
                  />
                </div>
              );
            })}
          </div>
          <Field label="রিটার্নের কারণ" required>
            <input
              type="text"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              className={inputCls}
              placeholder="যেমন: ত্রুটিপূর্ণ পণ্য বা পরিবর্তন"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setReturnSale(null)}>
              বাতিল
            </Button>
            <Button type="submit" variant="danger">
              রিটার্ন নিশ্চিত করুন
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

function saleToReceipt(sale: Sale): ReceiptData {
  return {
    type: 'sale',
    receiptNo: sale.receiptNo,
    dateTime: formatDateTimeDhaka(sale.createdAt),
    customerName: sale.customerName,
    customerMobile: sale.customerMobile,
    items: sale.items.map((it) => ({
      name: it.productName,
      quantity: it.quantity,
      unit: it.unit,
      unitPrice: it.sellingPriceSnapshot,
      total: it.total,
    })),
    subtotal: sale.subtotal,
    discount: sale.discount,
    total: sale.total,
    paidAmount: sale.paidAmount,
    dueAmount: sale.dueAmount,
    paymentMethod: sale.paymentMethod,
    note: sale.note,
  };
}
