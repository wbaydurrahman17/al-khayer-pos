import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Banknote } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { executeDuePayment, executePurchaseTransaction, putWithSync } from '../db/database';
import type { PaymentMethod, Purchase, PurchaseItem, Supplier } from '../types';
import {
  formatDateDDMMYYYY,
  formatMoney,
  generateId,
  generateReceiptNo,
  getDhakaDateKey,
  safeNumber,
} from '../utils/format';
import { Button, EmptyState, Field, inputCls, Modal, SectionHeader } from '../components/UI';

type Tab = 'new' | 'history' | 'suppliers';

export const Purchases: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const [tab, setTab] = useState<Tab>('new');

  // New purchase state
  const [supplierId, setSupplierId] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [discount, setDiscount] = useState('0');
  const [additionalCost, setAdditionalCost] = useState('0');
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('নগদ');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Supplier modal
  const [supModal, setSupModal] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', phone: '', address: '' });

  // Supplier due payment modal
  const [payTarget, setPayTarget] = useState<Supplier | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('নগদ');
  const [payNote, setPayNote] = useState('');

  const subtotal = useMemo(() => items.reduce((a, b) => a + b.total, 0), [items]);
  const total = Math.max(0, subtotal - safeNumber(discount, 0) + safeNumber(additionalCost, 0));
  const paidNum = paidAmount === '' ? total : Math.min(total, Math.max(0, safeNumber(paidAmount, 0)));
  const dueNum = Math.max(0, total - paidNum);

  const addProductRow = () => {
    const prod = data.products.find((p) => p.id === selectedProdId);
    if (!prod) return;
    if (items.some((i) => i.productId === prod.id)) {
      setItems((prev) =>
        prev.map((i) =>
          i.productId === prod.id
            ? { ...i, quantity: i.quantity + 1, total: (i.quantity + 1) * i.purchasePrice }
            : i
        )
      );
    } else {
      setItems((prev) => [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          unit: prod.unit,
          quantity: 1,
          purchasePrice: prod.purchasePrice,
          total: prod.purchasePrice,
        },
      ]);
    }
    setSelectedProdId('');
  };

  const updateRow = (productId: string, field: 'quantity' | 'purchasePrice', raw: string) => {
    const val = Math.max(0, safeNumber(raw, 0));
    setItems((prev) =>
      prev.map((i) => {
        if (i.productId !== productId) return i;
        const next = { ...i, [field]: val };
        next.total = next.quantity * next.purchasePrice;
        return next;
      })
    );
  };

  const removeRow = (productId: string) => {
    setItems((prev) => prev.filter((i) => i.productId !== productId));
  };

  const saveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supForm.name.trim()) {
      notify('error', 'সরবরাহকারীর নাম লিখুন।');
      return;
    }
    const ts = new Date().toISOString();
    const record: Supplier = {
      id: generateId('sup'),
      name: supForm.name.trim(),
      phone: supForm.phone.trim(),
      address: supForm.address.trim(),
      totalPurchases: 0,
      totalPaid: 0,
      totalDue: 0,
      createdAt: ts,
      updatedAt: ts,
    };
    await putWithSync('suppliers', record, 'create', `নতুন সরবরাহকারী: ${record.name}`);
    setSupplierId(record.id);
    setSupModal(false);
    setSupForm({ name: '', phone: '', address: '' });
    notify('success', 'নতুন সরবরাহকারী যুক্ত হয়েছে।');
    await onRefresh();
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) {
      notify('error', 'সরবরাহকারী নির্বাচন করুন।');
      return;
    }
    if (items.length === 0) {
      notify('error', 'কমপক্ষে একটি পণ্য যোগ করুন।');
      return;
    }
    if (items.some((i) => i.quantity <= 0)) {
      notify('error', 'সব পণ্যের পরিমাণ ০ এর বেশি হতে হবে।');
      return;
    }
    const sup = data.suppliers.find((s) => s.id === supplierId);
    if (!sup) return;
    setSaving(true);
    try {
      const ts = new Date().toISOString();
      const purchase: Purchase = {
        id: generateId('pur'),
        invoiceNo: generateReceiptNo('PUR'),
        supplierId: sup.id,
        supplierName: sup.name,
        items,
        subtotal,
        discount: safeNumber(discount, 0),
        additionalCost: safeNumber(additionalCost, 0),
        total,
        paidAmount: paidNum,
        dueAmount: dueNum,
        paymentMethod: dueNum === total ? 'বাকি' : paymentMethod,
        note: note.trim() || undefined,
        date: getDhakaDateKey(),
        createdAt: ts,
        updatedAt: ts,
      };
      await executePurchaseTransaction(purchase);
      notify('success', `ক্রয় সম্পন্ন হয়েছে (চালান ${purchase.invoiceNo})। স্টক স্বয়ংক্রিয়ভাবে আপডেট হয়েছে।`);
      setItems([]);
      setDiscount('0');
      setAdditionalCost('0');
      setPaidAmount('');
      setNote('');
      setTab('history');
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'ক্রয় সংরক্ষণে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = safeNumber(payAmt, 0);
    if (amt <= 0 || amt > payTarget.totalDue) {
      notify('error', `১ থেকে ${formatMoney(payTarget.totalDue, sym)} এর মধ্যে সঠিক পরিমাণ লিখুন।`);
      return;
    }
    const ts = new Date().toISOString();
    await executeDuePayment({
      id: generateId('pay'),
      receiptNo: generateReceiptNo('SPAY'),
      partyType: 'supplier',
      partyId: payTarget.id,
      partyName: payTarget.name,
      amount: amt,
      paymentMethod: payMethod,
      previousDue: payTarget.totalDue,
      remainingDue: Math.max(0, payTarget.totalDue - amt),
      note: payNote.trim() || undefined,
      date: getDhakaDateKey(),
      createdAt: ts,
    });
    notify('success', `${payTarget.name}-কে ${formatMoney(amt, sym)} পরিশোধ রেকর্ড হয়েছে।`);
    setPayTarget(null);
    setPayAmt('');
    setPayNote('');
    await onRefresh();
  };

  const sortedPurchases = useMemo(
    () => [...data.purchases].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data.purchases]
  );

  return (
    <div className="space-y-5">
      <SectionHeader
        title="পণ্য ক্রয় ও সরবরাহকারী"
        subtitle="ক্রয় সম্পন্ন হলে স্টক স্বয়ংক্রিয়ভাবে বাড়বে এবং পুরোনো ক্রয় ইতিহাস সংরক্ষিত থাকবে"
        actions={
          <Button variant="secondary" size="sm" onClick={() => setSupModal(true)}>
            <Plus className="w-4 h-4" />
            <span>নতুন সরবরাহকারী</span>
          </Button>
        }
      />

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#EBF1ED] rounded-lg w-fit">
        {(
          [
            { id: 'new', label: 'নতুন ক্রয় এন্ট্রি' },
            { id: 'history', label: `ক্রয়ের ইতিহাস (${data.purchases.length})` },
            { id: 'suppliers', label: `সরবরাহকারী (${data.suppliers.length})` },
          ] as Array<{ id: Tab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              tab === t.id ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53] hover:text-[#0F1F17]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'new' && (
        <form onSubmit={handleSavePurchase} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="সরবরাহকারী নির্বাচন করুন" required>
                <div className="flex gap-2">
                  <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputCls}>
                    <option value="">-- সরবরাহকারী বাছাই করুন --</option>
                    {data.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <Button type="button" variant="secondary" onClick={() => setSupModal(true)} aria-label="নতুন সরবরাহকারী">
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </Field>

              <Field label="পণ্য যোগ করুন">
                <div className="flex gap-2">
                  <select
                    value={selectedProdId}
                    onChange={(e) => setSelectedProdId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">-- পণ্য বাছাই করুন --</option>
                    {data.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (স্টক: {p.stock})
                      </option>
                    ))}
                  </select>
                  <Button type="button" variant="secondary" onClick={addProductRow} disabled={!selectedProdId}>
                    যোগ
                  </Button>
                </div>
              </Field>
            </div>

            {items.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-[#CFD9D2] rounded-lg text-sm text-[#5C6F64]">
                উপর থেকে পণ্য নির্বাচন করে &quot;যোগ&quot; বোতামে ক্লিক করুন।
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#E6ECE8] rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-[#F4F8F5] text-xs text-[#3C5044]">
                    <tr>
                      <th className="py-2.5 px-3 text-left">পণ্য</th>
                      <th className="py-2.5 px-2 text-center w-24">পরিমাণ</th>
                      <th className="py-2.5 px-2 text-right w-28">ক্রয়মূল্য</th>
                      <th className="py-2.5 px-3 text-right">মোট</th>
                      <th className="py-2.5 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F0]">
                    {items.map((it) => (
                      <tr key={it.productId}>
                        <td className="py-2 px-3">
                          <span className="font-medium text-[#0F1F17]">{it.productName}</span>
                          <span className="block text-xs text-[#5C6F64]">{it.unit}</span>
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="1"
                            value={it.quantity}
                            onChange={(e) => updateRow(it.productId, 'quantity', e.target.value)}
                            className={`${inputCls} !min-h-[34px] text-center tabular-nums`}
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={it.purchasePrice}
                            onChange={(e) => updateRow(it.productId, 'purchasePrice', e.target.value)}
                            className={`${inputCls} !min-h-[34px] text-right tabular-nums`}
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                          {formatMoney(it.total, sym)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(it.productId)}
                            className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Calculation Panel */}
          <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4 h-fit">
            <h3 className="text-base font-semibold text-[#0F1F17] border-b border-[#EEF3F0] pb-2">ক্রয়ের হিসাব</h3>
            <div className="flex justify-between text-sm">
              <span className="text-[#4B5E53]">উপমোট</span>
              <span className="font-semibold tabular-nums">{formatMoney(subtotal, sym)}</span>
            </div>
            <Field label="ডিসকাউন্ট (৳)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
            </Field>
            <Field label="অতিরিক্ত খরচ (ভাড়া/কুলি ৳)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={additionalCost}
                onChange={(e) => setAdditionalCost(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
            </Field>
            <div className="flex justify-between text-base font-bold pt-2 border-t border-[#E6ECE8]">
              <span>সর্বমোট ক্রয়</span>
              <span className="text-[#0F5132] tabular-nums">{formatMoney(total, sym)}</span>
            </div>
            <Field label="পরিশোধিত টাকা (৳)" hint="ফাঁকা রাখলে সম্পূর্ণ পরিশোধ ধরা হবে">
              <input
                type="number"
                min="0"
                max={total}
                step="0.01"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className={`${inputCls} tabular-nums`}
                placeholder={String(total)}
              />
            </Field>
            <div className="flex justify-between text-sm font-semibold">
              <span className="text-[#4B5E53]">সরবরাহকারী বকেয়া</span>
              <span className={`tabular-nums ${dueNum > 0 ? 'text-[#B45309]' : 'text-[#15803D]'}`}>
                {formatMoney(dueNum, sym)}
              </span>
            </div>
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
                <option value="বাকি">বাকি</option>
              </select>
            </Field>
            <Field label="নোট (ঐচ্ছিক)">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={inputCls}
                placeholder="চালান মন্তব্য"
              />
            </Field>
            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={saving}>
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'ক্রয় সম্পন্ন করুন'}
            </Button>
          </div>
        </form>
      )}

      {tab === 'history' && (
        sortedPurchases.length === 0 ? (
          <EmptyState title="কোনো ক্রয়ের ইতিহাস নেই" description="নতুন ক্রয় সম্পন্ন করলে এখানে স্থায়ীভাবে সংরক্ষিত থাকবে।" />
        ) : (
          <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                  <tr className="text-left">
                    <th className="py-3 px-4">চালান নং</th>
                    <th className="py-3 px-3">তারিখ</th>
                    <th className="py-3 px-3">সরবরাহকারী</th>
                    <th className="py-3 px-3">আইটেম</th>
                    <th className="py-3 px-3 text-right">মোট</th>
                    <th className="py-3 px-3 text-right">পরিশোধ</th>
                    <th className="py-3 px-4 text-right">বকেয়া</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {sortedPurchases.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0F1F17] whitespace-nowrap">{p.invoiceNo}</td>
                      <td className="py-3 px-3 text-xs text-[#4B5E53] tabular-nums whitespace-nowrap">{formatDateDDMMYYYY(p.date)}</td>
                      <td className="py-3 px-3 font-medium text-[#0F1F17]">{p.supplierName}</td>
                      <td className="py-3 px-3 text-xs text-[#4B5E53]">
                        {p.items.map((it) => `${it.productName} (${it.quantity})`).join(', ')}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(p.total, sym)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#15803D] whitespace-nowrap">{formatMoney(p.paidAmount, sym)}</td>
                      <td className={`py-3 px-4 text-right font-semibold tabular-nums whitespace-nowrap ${p.dueAmount > 0 ? 'text-[#B45309]' : 'text-[#5C6F64]'}`}>
                        {formatMoney(p.dueAmount, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'suppliers' && (
        data.suppliers.length === 0 ? (
          <EmptyState
            title="কোনো সরবরাহকারী যুক্ত নেই"
            description="পণ্য ক্রয় করার আগে সরবরাহকারীর নাম ও মোবাইল নম্বর যোগ করুন।"
            action={
              <Button variant="primary" onClick={() => setSupModal(true)}>
                <Plus className="w-4 h-4" />
                <span>সরবরাহকারী যোগ করুন</span>
              </Button>
            }
          />
        ) : (
          <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                  <tr className="text-left">
                    <th className="py-3 px-4">নাম</th>
                    <th className="py-3 px-3">মোবাইল</th>
                    <th className="py-3 px-3">ঠিকানা</th>
                    <th className="py-3 px-3 text-right">মোট ক্রয়</th>
                    <th className="py-3 px-3 text-right">পরিশোধিত</th>
                    <th className="py-3 px-3 text-right">বকেয়া</th>
                    <th className="py-3 px-4 text-right">ব্যবস্থা</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {data.suppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-4 font-semibold text-[#0F1F17]">{s.name}</td>
                      <td className="py-3 px-3 tabular-nums text-[#4B5E53]">{s.phone || '—'}</td>
                      <td className="py-3 px-3 text-xs text-[#4B5E53]">{s.address || '—'}</td>
                      <td className="py-3 px-3 text-right tabular-nums">{formatMoney(s.totalPurchases, sym)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#15803D]">{formatMoney(s.totalPaid, sym)}</td>
                      <td className={`py-3 px-3 text-right font-semibold tabular-nums ${s.totalDue > 0 ? 'text-[#B45309]' : 'text-[#5C6F64]'}`}>
                        {formatMoney(s.totalDue, sym)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {s.totalDue > 0 && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setPayTarget(s);
                              setPayAmt(String(s.totalDue));
                            }}
                          >
                            <Banknote className="w-4 h-4" />
                            <span>পরিশোধ</span>
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Add Supplier Modal */}
      <Modal open={supModal} title="নতুন সরবরাহকারী যোগ করুন" onClose={() => setSupModal(false)} maxWidth="max-w-md">
        <form onSubmit={saveSupplier} className="space-y-4">
          <Field label="সরবরাহকারীর নাম" required>
            <input
              type="text"
              value={supForm.name}
              onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))}
              className={inputCls}
              placeholder="প্রতিষ্ঠান বা ব্যক্তির নাম"
            />
          </Field>
          <Field label="মোবাইল নম্বর">
            <input
              type="text"
              value={supForm.phone}
              onChange={(e) => setSupForm((f) => ({ ...f, phone: e.target.value }))}
              className={inputCls}
              placeholder="01XXXXXXXXX"
            />
          </Field>
          <Field label="ঠিকানা">
            <input
              type="text"
              value={supForm.address}
              onChange={(e) => setSupForm((f) => ({ ...f, address: e.target.value }))}
              className={inputCls}
              placeholder="বাজার / এলাকা"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSupModal(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              সংরক্ষণ করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Supplier Due Payment Modal */}
      <Modal
        open={!!payTarget}
        title={`সরবরাহকারী বকেয়া পরিশোধ — ${payTarget?.name || ''}`}
        onClose={() => setPayTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSupplierPayment} className="space-y-4">
          <p className="text-sm text-[#3C5044]">
            বর্তমান বকেয়া: <strong className="text-[#B45309] tabular-nums">{formatMoney(payTarget?.totalDue ?? 0, sym)}</strong>
          </p>
          <Field label="পরিশোধের পরিমাণ (৳)" required>
            <input
              type="number"
              min="1"
              step="0.01"
              max={payTarget?.totalDue}
              value={payAmt}
              onChange={(e) => setPayAmt(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </Field>
          <Field label="পেমেন্ট মাধ্যম">
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className={inputCls}>
              <option value="নগদ">নগদ</option>
              <option value="বিকাশ">বিকাশ</option>
              <option value="নগদ (মোবাইল)">নগদ (মোবাইল)</option>
              <option value="রকেট">রকেট</option>
              <option value="ব্যাংক">ব্যাংক</option>
            </select>
          </Field>
          <Field label="মন্তব্য">
            <input type="text" value={payNote} onChange={(e) => setPayNote(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPayTarget(null)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              পরিশোধ নিশ্চিত করুন
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
