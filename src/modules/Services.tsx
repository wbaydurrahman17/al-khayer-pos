import React, { useMemo, useState } from 'react';
import { Plus, Printer, Pencil, Trash2 } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { deleteWithSync, putWithSync, recordServiceSaleTransaction } from '../db/database';
import type { PaymentMethod, ReceiptData, ServiceItem, ServiceSale } from '../types';
import {
  formatDateDDMMYYYY,
  formatDateTimeDhaka,
  formatMoney,
  generateId,
  generateReceiptNo,
  getDhakaDateKey,
  safeNumber,
} from '../utils/format';
import { Button, ConfirmDialog, EmptyState, Field, inputCls, Modal, SectionHeader } from '../components/UI';

type Tab = 'sell' | 'history' | 'catalog';

export const Services: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  onOpenReceipt: (receipt: ReceiptData) => void;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, onOpenReceipt, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const [tab, setTab] = useState<Tab>('sell');

  // Service sale form
  const [selectedServiceId, setSelectedServiceId] = useState(data.services[0]?.id || '');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [discount, setDiscount] = useState('0');
  const [paidInput, setPaidInput] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('নগদ');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Service catalog modal
  const [catModal, setCatModal] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [srvForm, setSrvForm] = useState({
    name: '',
    category: 'প্রিন্ট ও ফটোকপি সার্ভিস',
    sellingPrice: '',
    costPrice: '',
    isPerPage: true,
    unitLabel: 'পৃষ্ঠা',
  });
  const [deleteTarget, setDeleteTarget] = useState<ServiceItem | null>(null);

  const selectedService = data.services.find((s) => s.id === selectedServiceId) ?? data.services[0];

  const effectiveUnitPrice = unitPrice !== '' ? safeNumber(unitPrice, 0) : (selectedService?.sellingPrice ?? 0);
  const effectiveUnitCost = unitCost !== '' ? safeNumber(unitCost, 0) : (selectedService?.costPrice ?? 0);
  const qtyNum = Math.max(1, safeNumber(qty, 1));
  const subtotal = qtyNum * effectiveUnitPrice;
  const discountNum = Math.min(subtotal, Math.max(0, safeNumber(discount, 0)));
  const total = Math.max(0, subtotal - discountNum);
  const operatingCost = qtyNum * effectiveUnitCost;
  const profit = total - operatingCost;
  const paidNum = paidInput === '' ? total : Math.min(total, Math.max(0, safeNumber(paidInput, 0)));
  const dueNum = Math.max(0, total - paidNum);

  const selectService = (srv: ServiceItem) => {
    setSelectedServiceId(srv.id);
    setUnitPrice(String(srv.sellingPrice));
    setUnitCost(String(srv.costPrice));
    setQty('1');
    setDiscount('0');
    setPaidInput('');
  };

  const handleRecordSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService) {
      notify('error', 'একটি সার্ভিস নির্বাচন করুন।');
      return;
    }
    if (dueNum > 0 && !customerId) {
      notify('error', 'বাকি থাকলে কাস্টমার নির্বাচন করুন।');
      return;
    }
    const cust = data.customers.find((c) => c.id === customerId);
    setSaving(true);
    try {
      const ss: ServiceSale = {
        id: generateId('srvs'),
        receiptNo: generateReceiptNo('SRV'),
        serviceId: selectedService.id,
        serviceName: selectedService.name,
        customerId: cust?.id,
        customerName: cust?.name || 'সাধারণ কাস্টমার',
        quantity: qtyNum,
        unitLabel: selectedService.unitLabel,
        unitPrice: effectiveUnitPrice,
        unitCost: effectiveUnitCost,
        subtotal,
        discount: discountNum,
        total,
        operatingCost,
        profit,
        paidAmount: paidNum,
        dueAmount: dueNum,
        paymentMethod: dueNum === total ? 'বাকি' : paymentMethod,
        note: note.trim() || undefined,
        date: getDhakaDateKey(),
        createdAt: new Date().toISOString(),
      };
      await recordServiceSaleTransaction(ss);
      notify('success', `সার্ভিস বিক্রি সম্পন্ন! (স্টক পরিবর্তিত হয়নি) রসিদ: ${ss.receiptNo}`);
      setQty('1');
      setDiscount('0');
      setPaidInput('');
      setNote('');
      await onRefresh();
      onOpenReceipt(serviceSaleToReceipt(ss, cust?.mobile));
    } finally {
      setSaving(false);
    }
  };

  const openAddCatalog = () => {
    setEditing(null);
    setSrvForm({
      name: '',
      category: 'প্রিন্ট ও ফটোকপি সার্ভিস',
      sellingPrice: '',
      costPrice: '',
      isPerPage: true,
      unitLabel: 'পৃষ্ঠা',
    });
    setCatModal(true);
  };

  const openEditCatalog = (srv: ServiceItem) => {
    setEditing(srv);
    setSrvForm({
      name: srv.name,
      category: srv.category,
      sellingPrice: String(srv.sellingPrice),
      costPrice: String(srv.costPrice),
      isPerPage: srv.isPerPage,
      unitLabel: srv.unitLabel,
    });
    setCatModal(true);
  };

  const saveServiceCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvForm.name.trim()) {
      notify('error', 'সার্ভিসের নাম লিখুন।');
      return;
    }
    const ts = new Date().toISOString();
    const record: ServiceItem = {
      id: editing?.id ?? generateId('srv'),
      name: srvForm.name.trim(),
      category: srvForm.category,
      sellingPrice: Math.max(0, safeNumber(srvForm.sellingPrice, 0)),
      costPrice: Math.max(0, safeNumber(srvForm.costPrice, 0)),
      isPerPage: srvForm.isPerPage,
      unitLabel: srvForm.unitLabel.trim() || 'কাজ',
      createdAt: editing?.createdAt ?? ts,
      updatedAt: ts,
    };
    await putWithSync('services', record, editing ? 'update' : 'create', `সার্ভিস আপডেট: ${record.name}`);
    notify('success', editing ? 'সার্ভিস আপডেট হয়েছে।' : 'নতুন সার্ভিস যোগ হয়েছে।');
    setCatModal(false);
    await onRefresh();
  };

  const confirmDeleteService = async () => {
    if (!deleteTarget) return;
    await deleteWithSync('services', deleteTarget.id, `সার্ভিস মুছে ফেলা হয়েছে: ${deleteTarget.name}`);
    notify('success', 'সার্ভিসটি মুছে ফেলা হয়েছে।');
    setDeleteTarget(null);
    await onRefresh();
  };

  const sortedHistory = useMemo(
    () => [...data.serviceSales].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data.serviceSales]
  );

  const todayKey = getDhakaDateKey();
  const todayServiceTotal = useMemo(
    () => data.serviceSales.filter((s) => s.date === todayKey).reduce((a, b) => a + b.total, 0),
    [data.serviceSales, todayKey]
  );
  const todayServiceProfit = useMemo(
    () => data.serviceSales.filter((s) => s.date === todayKey).reduce((a, b) => a + b.profit, 0),
    [data.serviceSales, todayKey]
  );

  return (
    <div className="space-y-5">
      <SectionHeader
        title="কম্পিউটার ও প্রিন্টিং সার্ভিস"
        subtitle={`আজকের সার্ভিস আয়: ${formatMoney(todayServiceTotal, sym)} · আনুমানিক লাভ: ${formatMoney(todayServiceProfit, sym)}`}
        actions={
          <Button variant="secondary" size="sm" onClick={openAddCatalog}>
            <Plus className="w-4 h-4" />
            <span>নতুন সার্ভিস</span>
          </Button>
        }
      />

      <div className="flex items-center gap-1 p-1 bg-[#EBF1ED] rounded-lg w-fit">
        {(
          [
            { id: 'sell', label: 'সার্ভিস বিক্রি' },
            { id: 'history', label: `সার্ভিস ইতিহাস (${data.serviceSales.length})` },
            { id: 'catalog', label: `সার্ভিস তালিকা (${data.services.length})` },
          ] as Array<{ id: Tab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              tab === t.id ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'sell' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Quick Service Picker */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3">
            {data.services.map((srv) => {
              const active = selectedService?.id === srv.id;
              return (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => selectService(srv)}
                  className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                    active
                      ? 'bg-[#0F5132] text-white border-[#0F5132]'
                      : 'bg-white text-[#0F1F17] border-[#E0E8E3] hover:border-[#0F5132]/60'
                  }`}
                >
                  <div>
                    <p className="font-semibold text-sm leading-snug">{srv.name}</p>
                    <p className={`text-[11px] mt-0.5 ${active ? 'text-white/75' : 'text-[#5C6F64]'}`}>
                      {srv.isPerPage ? `প্রতি ${srv.unitLabel}` : `নির্দিষ্ট কাজ (${srv.unitLabel})`}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-current/15 tabular-nums">
                    <span className="font-bold text-sm">{formatMoney(srv.sellingPrice, sym)}</span>
                    <span className={active ? 'text-white/80' : 'text-[#5C6F64]'}>
                      খরচ {formatMoney(srv.costPrice, sym)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Entry Form */}
          <form onSubmit={handleRecordSale} className="lg:col-span-5 bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4">
            <div className="border-b border-[#EEF3F0] pb-2.5">
              <h3 className="text-base font-bold text-[#0F1F17]">
                {selectedService?.name || 'সার্ভিস নির্বাচন করুন'}
              </h3>
              <p className="text-xs text-[#5C6F64]">
                সার্ভিস বিক্রি পণ্যের খুচরা স্টক কমাবে না।
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label={`পরিমাণ / পৃষ্ঠা সংখ্যা (${selectedService?.unitLabel || 'টি'})`} required>
                <input
                  type="number"
                  min="1"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className={`${inputCls} tabular-nums font-semibold`}
                />
              </Field>
              <Field label={`প্রতি ${selectedService?.unitLabel || 'টি'} দর (৳)`} required>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={unitPrice !== '' ? unitPrice : String(selectedService?.sellingPrice ?? 0)}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  className={`${inputCls} tabular-nums`}
                />
              </Field>
              <Field label={`পরিচালন খরচ / ${selectedService?.unitLabel || 'টি'} (৳)`}>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={unitCost !== '' ? unitCost : String(selectedService?.costPrice ?? 0)}
                  onChange={(e) => setUnitCost(e.target.value)}
                  className={`${inputCls} tabular-nums`}
                />
              </Field>
              <Field label="ডিসকাউন্ট (৳)">
                <input
                  type="number"
                  min="0"
                  max={subtotal}
                  step="0.01"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className={`${inputCls} tabular-nums`}
                />
              </Field>
            </div>

            <div className="bg-[#F6F9F7] rounded-lg p-3 space-y-1.5 text-sm border border-[#E6ECE8]">
              <div className="flex justify-between">
                <span className="text-[#4B5E53]">মোট বিল</span>
                <span className="font-bold text-[#0F1F17] tabular-nums">{formatMoney(total, sym)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-[#5C6F64]">মোট পরিচালন খরচ</span>
                <span className="tabular-nums text-[#4B5E53]">{formatMoney(operatingCost, sym)}</span>
              </div>
              <div className="flex justify-between text-xs font-semibold pt-1 border-t border-[#E0E8E3]">
                <span className="text-[#0F5132]">আনুমানিক সার্ভিস লাভ</span>
                <span className="tabular-nums text-[#15803D]">{formatMoney(profit, sym)}</span>
              </div>
            </div>

            <Field label="কাস্টমার (বাকি হলে আবশ্যক)">
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputCls}>
                <option value="">সাধারণ কাস্টমার</option>
                {data.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.mobile ? `(${c.mobile})` : ''}
                  </option>
                ))}
              </select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="পরিশোধিত টাকা (৳)">
                <input
                  type="number"
                  min="0"
                  max={total}
                  step="0.01"
                  value={paidInput}
                  onChange={(e) => setPaidInput(e.target.value)}
                  className={`${inputCls} tabular-nums`}
                  placeholder={String(total)}
                />
              </Field>
              <Field label="পেমেন্ট মাধ্যম">
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)} className={inputCls}>
                  <option value="নগদ">নগদ</option>
                  <option value="বিকাশ">বিকাশ</option>
                  <option value="নগদ (মোবাইল)">নগদ (মোবাইল)</option>
                  <option value="রকেট">রকেট</option>
                  <option value="ব্যাংক">ব্যাংক</option>
                  <option value="বাকি">বাকি</option>
                </select>
              </Field>
            </div>

            <Field label="নোট (ঐচ্ছিক)">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={inputCls}
                placeholder="যেমন: পাসপোর্ট সাইজ ৪ কপি / A4 উভয় পৃষ্ঠা"
              />
            </Field>

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={saving || !selectedService}>
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'সার্ভিস রেকর্ড ও রসিদ প্রিন্ট'}
            </Button>
          </form>
        </div>
      )}

      {tab === 'history' && (
        sortedHistory.length === 0 ? (
          <EmptyState title="কোনো সার্ভিস বিক্রির রেকর্ড নেই" description="ফটোকপি, প্রিন্ট বা অনলাইন সার্ভিস বিক্রি করলে এখানে দেখা যাবে।" />
        ) : (
          <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                  <tr className="text-left">
                    <th className="py-3 px-4">রসিদ</th>
                    <th className="py-3 px-3">তারিখ</th>
                    <th className="py-3 px-3">সার্ভিস</th>
                    <th className="py-3 px-3 text-center">পরিমাণ</th>
                    <th className="py-3 px-3 text-right">মোট আয়</th>
                    <th className="py-3 px-3 text-right">খরচ</th>
                    <th className="py-3 px-3 text-right">লাভ</th>
                    <th className="py-3 px-4 text-right">রসিদ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {sortedHistory.map((ss) => (
                    <tr key={ss.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-4 font-mono text-xs font-semibold whitespace-nowrap">{ss.receiptNo}</td>
                      <td className="py-3 px-3 text-xs text-[#4B5E53] tabular-nums whitespace-nowrap">{formatDateDDMMYYYY(ss.date)}</td>
                      <td className="py-3 px-3 font-medium text-[#0F1F17]">
                        {ss.serviceName}
                        <span className="block text-xs text-[#5C6F64]">{ss.customerName}</span>
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums whitespace-nowrap">
                        {ss.quantity} {ss.unitLabel}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(ss.total, sym)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#5C6F64] whitespace-nowrap">{formatMoney(ss.operatingCost, sym)}</td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums text-[#15803D] whitespace-nowrap">{formatMoney(ss.profit, sym)}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenReceipt(serviceSaleToReceipt(ss))}
                          className="p-1.5 rounded-lg text-[#0F5132] hover:bg-[#E8F3EC] cursor-pointer"
                          title="রসিদ প্রিন্ট"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'catalog' && (
        <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                <tr className="text-left">
                  <th className="py-3 px-4">সার্ভিসের নাম</th>
                  <th className="py-3 px-3">ক্যাটাগরি</th>
                  <th className="py-3 px-3">একক</th>
                  <th className="py-3 px-3 text-right">বিক্রয়মূল্য</th>
                  <th className="py-3 px-3 text-right">খরচ</th>
                  <th className="py-3 px-3 text-right">একক লাভ</th>
                  <th className="py-3 px-4 text-right">ব্যবস্থা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0]">
                {data.services.map((srv) => (
                  <tr key={srv.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-3 px-4 font-semibold text-[#0F1F17]">{srv.name}</td>
                    <td className="py-3 px-3 text-xs text-[#4B5E53]">{srv.category}</td>
                    <td className="py-3 px-3 text-xs text-[#4B5E53]">{srv.unitLabel}</td>
                    <td className="py-3 px-3 text-right tabular-nums font-semibold">{formatMoney(srv.sellingPrice, sym)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#5C6F64]">{formatMoney(srv.costPrice, sym)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#15803D] font-semibold">
                      {formatMoney(srv.sellingPrice - srv.costPrice, sym)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditCatalog(srv)}
                        className="p-1.5 rounded-lg text-[#4B5E53] hover:bg-[#EEF3F0] cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(srv)}
                        className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Service Modal */}
      <Modal
        open={catModal}
        title={editing ? 'সার্ভিস সম্পাদনা' : 'নতুন সার্ভিস যোগ করুন'}
        onClose={() => setCatModal(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={saveServiceCatalog} className="space-y-4">
          <Field label="সার্ভিসের নাম" required>
            <input
              type="text"
              value={srvForm.name}
              onChange={(e) => setSrvForm((f) => ({ ...f, name: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="ক্যাটাগরি">
            <select
              value={srvForm.category}
              onChange={(e) => setSrvForm((f) => ({ ...f, category: e.target.value }))}
              className={inputCls}
            >
              <option value="প্রিন্ট ও ফটোকপি সার্ভিস">প্রিন্ট ও ফটোকপি সার্ভিস</option>
              <option value="অনলাইন ও কম্পিউটার সার্ভিস">অনলাইন ও কম্পিউটার সার্ভিস</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="বিক্রয়মূল্য (৳)" required>
              <input
                type="number"
                min="0"
                step="0.01"
                value={srvForm.sellingPrice}
                onChange={(e) => setSrvForm((f) => ({ ...f, sellingPrice: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="পরিচালন খরচ (৳)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={srvForm.costPrice}
                onChange={(e) => setSrvForm((f) => ({ ...f, costPrice: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="একক (যেমন: পৃষ্ঠা, কপি, আবেদন, কাজ)">
            <input
              type="text"
              value={srvForm.unitLabel}
              onChange={(e) => setSrvForm((f) => ({ ...f, unitLabel: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-[#1D3126] cursor-pointer">
            <input
              type="checkbox"
              checked={srvForm.isPerPage}
              onChange={(e) => setSrvForm((f) => ({ ...f, isPerPage: e.target.checked }))}
              className="w-4 h-4 accent-[#0F5132]"
            />
            <span>প্রতি পৃষ্ঠা / পরিমাণ ভিত্তিক হিসাব</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCatModal(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              সংরক্ষণ করুন
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="সার্ভিস মুছে ফেলুন"
        message={`আপনি কি "${deleteTarget?.name}" সার্ভিসটি মুছে ফেলতে নিশ্চিত?`}
        confirmLabel="হ্যাঁ, মুছে ফেলুন"
        onConfirm={confirmDeleteService}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

function serviceSaleToReceipt(ss: ServiceSale, mobile?: string): ReceiptData {
  return {
    type: 'service',
    receiptNo: ss.receiptNo,
    dateTime: formatDateTimeDhaka(ss.createdAt),
    customerName: ss.customerName,
    customerMobile: mobile,
    items: [
      {
        name: ss.serviceName,
        quantity: ss.quantity,
        unit: ss.unitLabel,
        unitPrice: ss.unitPrice,
        total: ss.subtotal,
      },
    ],
    subtotal: ss.subtotal,
    discount: ss.discount,
    total: ss.total,
    paidAmount: ss.paidAmount,
    dueAmount: ss.dueAmount,
    paymentMethod: ss.paymentMethod,
    note: ss.note,
  };
}
