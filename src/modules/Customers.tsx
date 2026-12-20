import React, { useMemo, useState } from 'react';
import { Plus, Search, Banknote, History, Printer, Pencil } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { executeDuePayment, putWithSync } from '../db/database';
import type { Customer, DuePayment, PaymentMethod, ReceiptData } from '../types';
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

export const Customers: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  onOpenReceipt: (receipt: ReceiptData) => void;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, onOpenReceipt, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const [search, setSearch] = useState('');
  const [onlyDue, setOnlyDue] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({ name: '', mobile: '', address: '' });

  const [payTarget, setPayTarget] = useState<Customer | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('নগদ');
  const [payNote, setPayNote] = useState('');

  const [historyTarget, setHistoryTarget] = useState<Customer | null>(null);

  const totalDueAll = useMemo(
    () => data.customers.reduce((acc, c) => acc + Math.max(0, c.totalDue), 0),
    [data.customers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.customers
      .filter((c) => {
        if (onlyDue && c.totalDue <= 0) return false;
        if (q) {
          const hay = `${c.name} ${c.mobile} ${c.address || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.totalDue - a.totalDue);
  }, [data.customers, search, onlyDue]);

  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', mobile: '', address: '' });
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({ name: c.name, mobile: c.mobile, address: c.address || '' });
    setFormOpen(true);
  };

  const saveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      notify('error', 'কাস্টমারের নাম লিখুন।');
      return;
    }
    const ts = new Date().toISOString();
    const record: Customer = editing
      ? { ...editing, name: form.name.trim(), mobile: form.mobile.trim(), address: form.address.trim(), updatedAt: ts }
      : {
          id: generateId('cus'),
          name: form.name.trim(),
          mobile: form.mobile.trim(),
          address: form.address.trim(),
          totalPurchases: 0,
          totalPaid: 0,
          totalDue: 0,
          createdAt: ts,
          updatedAt: ts,
        };
    await putWithSync('customers', record, editing ? 'update' : 'create', `কাস্টমার সংরক্ষণ: ${record.name}`);
    notify('success', editing ? 'কাস্টমারের তথ্য আপডেট হয়েছে।' : 'নতুন কাস্টমার যোগ হয়েছে।');
    setFormOpen(false);
    await onRefresh();
  };

  const handleCollectDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = safeNumber(payAmt, 0);
    if (amt <= 0 || amt > payTarget.totalDue) {
      notify('error', `১ থেকে ${formatMoney(payTarget.totalDue, sym)} এর মধ্যে সঠিক পরিমাণ লিখুন।`);
      return;
    }
    const payment: DuePayment = {
      id: generateId('pay'),
      receiptNo: generateReceiptNo('DUE'),
      partyType: 'customer',
      partyId: payTarget.id,
      partyName: payTarget.name,
      amount: amt,
      paymentMethod: payMethod,
      previousDue: payTarget.totalDue,
      remainingDue: Math.max(0, payTarget.totalDue - amt),
      note: payNote.trim() || undefined,
      date: getDhakaDateKey(),
      createdAt: new Date().toISOString(),
    };
    await executeDuePayment(payment);
    notify('success', `${payTarget.name} থেকে ${formatMoney(amt, sym)} বকেয়া আদায় হয়েছে।`);
    setPayTarget(null);
    setPayAmt('');
    setPayNote('');
    await onRefresh();
    onOpenReceipt(duePaymentToReceipt(payment, payTarget.mobile));
  };

  const customerSales = useMemo(
    () =>
      historyTarget
        ? data.sales.filter((s) => s.customerId === historyTarget.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [data.sales, historyTarget]
  );

  const customerPayments = useMemo(
    () =>
      historyTarget
        ? data.duePayments
            .filter((p) => p.partyType === 'customer' && p.partyId === historyTarget.id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [],
    [data.duePayments, historyTarget]
  );

  return (
    <div className="space-y-5">
      <SectionHeader
        title="কাস্টমার ও বকেয়া ব্যবস্থাপনা"
        subtitle={`মোট কাস্টমার: ${data.customers.length} জন · সর্বমোট বকেয়া: ${formatMoney(totalDueAll, sym)}`}
        actions={
          <Button variant="primary" size="sm" onClick={openAdd}>
            <Plus className="w-4 h-4" />
            <span>নতুন কাস্টমার</span>
          </Button>
        }
      />

      <div className="bg-white border border-[#E0E8E3] rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5C6F64] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="কাস্টমারের নাম বা মোবাইল নম্বর দিয়ে খুঁজুন..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-[#1D3126] whitespace-nowrap cursor-pointer">
          <input
            type="checkbox"
            checked={onlyDue}
            onChange={(e) => setOnlyDue(e.target.checked)}
            className="w-4 h-4 accent-[#0F5132]"
          />
          <span>শুধু বকেয়া কাস্টমার</span>
        </label>
      </div>

      {data.customers.length === 0 ? (
        <EmptyState
          title="কোনো কাস্টমার যুক্ত নেই"
          description="বাকি বিক্রি ও বকেয়া হিসাব রাখতে কাস্টমারদের নাম ও মোবাইল নম্বর যোগ করুন।"
          action={
            <Button variant="primary" onClick={openAdd}>
              <Plus className="w-4 h-4" />
              <span>কাস্টমার যোগ করুন</span>
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="কোনো কাস্টমার পাওয়া যায়নি" description="অনুসন্ধানের শব্দ বা ফিল্টার পরিবর্তন করে চেষ্টা করুন।" />
      ) : (
        <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                <tr className="text-left">
                  <th className="py-3 px-4">কাস্টমার</th>
                  <th className="py-3 px-3">মোবাইল</th>
                  <th className="py-3 px-3 text-right">মোট ক্রয়</th>
                  <th className="py-3 px-3 text-right">মোট পরিশোধ</th>
                  <th className="py-3 px-3 text-right">মোট বকেয়া</th>
                  <th className="py-3 px-4 text-right">ব্যবস্থা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0]">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#0F1F17]">{c.name}</p>
                      {c.address && <p className="text-xs text-[#5C6F64]">{c.address}</p>}
                    </td>
                    <td className="py-3 px-3 tabular-nums text-[#4B5E53]">{c.mobile || '—'}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{formatMoney(c.totalPurchases, sym)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#15803D]">{formatMoney(c.totalPaid, sym)}</td>
                    <td className={`py-3 px-3 text-right font-bold tabular-nums ${c.totalDue > 0 ? 'text-[#B45309]' : 'text-[#5C6F64]'}`}>
                      {formatMoney(c.totalDue, sym)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {c.totalDue > 0 && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setPayTarget(c);
                              setPayAmt(String(c.totalDue));
                              setPayNote('');
                            }}
                          >
                            <Banknote className="w-4 h-4" />
                            <span>আদায়</span>
                          </Button>
                        )}
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(c)}
                          title="ইতিহাস দেখুন"
                          className="p-1.5 rounded-lg text-[#0F5132] hover:bg-[#E8F3EC] cursor-pointer"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          title="সম্পাদনা"
                          className="p-1.5 rounded-lg text-[#4B5E53] hover:bg-[#EEF3F0] cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Customer Modal */}
      <Modal
        open={formOpen}
        title={editing ? 'কাস্টমার সম্পাদনা' : 'নতুন কাস্টমার যোগ করুন'}
        onClose={() => setFormOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={saveCustomer} className="space-y-4">
          <Field label="কাস্টমারের নাম" required>
            <input type="text" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={inputCls} />
          </Field>
          <Field label="মোবাইল নম্বর">
            <input type="text" value={form.mobile} onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))} className={inputCls} />
          </Field>
          <Field label="ঠিকানা">
            <input type="text" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              সংরক্ষণ করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Collect Due Modal */}
      <Modal
        open={!!payTarget}
        title={`বকেয়া আদায় — ${payTarget?.name || ''}`}
        onClose={() => setPayTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCollectDue} className="space-y-4">
          <p className="text-sm text-[#3C5044]">
            বর্তমান বকেয়া: <strong className="text-[#B45309] tabular-nums">{formatMoney(payTarget?.totalDue ?? 0, sym)}</strong>
          </p>
          <Field label="আদায়ের পরিমাণ (৳)" required>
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
              আদায় ও রসিদ প্রিন্ট
            </Button>
          </div>
        </form>
      </Modal>

      {/* Customer History Modal */}
      <Modal
        open={!!historyTarget}
        title={`লেনদেনের ইতিহাস — ${historyTarget?.name || ''}`}
        onClose={() => setHistoryTarget(null)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          <div>
            <h4 className="text-sm font-semibold text-[#0F1F17] mb-2">ক্রয় ইতিহাস ({customerSales.length})</h4>
            {customerSales.length === 0 ? (
              <p className="text-xs text-[#5C6F64]">কোনো ক্রয় রেকর্ড পাওয়া যায়নি।</p>
            ) : (
              <div className="border border-[#E0E8E3] rounded-lg divide-y divide-[#EEF3F0]">
                {customerSales.map((s) => (
                  <div key={s.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-[#0F1F17]">{s.receiptNo}</span>
                      <span className="text-[#5C6F64] ml-2">{formatDateDDMMYYYY(s.date)}</span>
                    </div>
                    <div className="tabular-nums text-right">
                      <span>মোট {formatMoney(s.total, sym)}</span>
                      <span className="text-[#15803D] ml-2">জমা {formatMoney(s.paidAmount, sym)}</span>
                      {s.dueAmount > 0 && <span className="text-[#B45309] ml-2">বাকি {formatMoney(s.dueAmount, sym)}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h4 className="text-sm font-semibold text-[#0F1F17] mb-2">বকেয়া আদায়ের ইতিহাস ({customerPayments.length})</h4>
            {customerPayments.length === 0 ? (
              <p className="text-xs text-[#5C6F64]">কোনো বকেয়া আদায়ের রেকর্ড নেই।</p>
            ) : (
              <div className="border border-[#E0E8E3] rounded-lg divide-y divide-[#EEF3F0]">
                {customerPayments.map((p) => (
                  <div key={p.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-[#0F1F17]">{p.receiptNo}</span>
                      <span className="text-[#5C6F64] ml-2">{formatDateDDMMYYYY(p.date)} · {p.paymentMethod}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(p.amount, sym)}</span>
                      <button
                        type="button"
                        onClick={() => onOpenReceipt(duePaymentToReceipt(p, historyTarget?.mobile))}
                        className="p-1 text-[#0F5132] hover:bg-[#E8F3EC] rounded cursor-pointer"
                        title="রসিদ প্রিন্ট"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};

function duePaymentToReceipt(payment: DuePayment, mobile?: string): ReceiptData {
  return {
    type: 'due_collection',
    receiptNo: payment.receiptNo,
    dateTime: formatDateTimeDhaka(payment.createdAt),
    customerName: payment.partyName,
    customerMobile: mobile,
    items: [],
    subtotal: payment.previousDue,
    discount: 0,
    total: payment.previousDue,
    paidAmount: payment.amount,
    dueAmount: payment.remainingDue,
    previousDue: payment.previousDue,
    paymentMethod: payment.paymentMethod,
    note: payment.note,
  };
}
