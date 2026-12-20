import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { deleteWithSync, putWithSync } from '../db/database';
import type { Expense, ExpenseCategory, OtherIncome, PaymentMethod } from '../types';
import { formatDateDDMMYYYY, formatMoney, generateId, getDhakaDateKey, safeNumber } from '../utils/format';
import { Button, ConfirmDialog, EmptyState, Field, inputCls, Modal, SectionHeader } from '../components/UI';

type Tab = 'expenses' | 'income' | 'categories';

export const Expenses: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const [tab, setTab] = useState<Tab>('expenses');

  // Expense form
  const [expModal, setExpModal] = useState(false);
  const [expForm, setExpForm] = useState({
    categoryId: data.expenseCategories[0]?.id || '',
    title: '',
    amount: '',
    paymentMethod: 'নগদ' as PaymentMethod,
    note: '',
    date: getDhakaDateKey(),
  });

  // Other income form
  const [incModal, setIncModal] = useState(false);
  const [incForm, setIncForm] = useState({
    title: '',
    source: '',
    amount: '',
    paymentMethod: 'নগদ' as PaymentMethod,
    note: '',
    date: getDhakaDateKey(),
  });

  // Custom expense category
  const [newCatName, setNewCatName] = useState('');
  const [delExp, setDelExp] = useState<Expense | null>(null);
  const [delInc, setDelInc] = useState<OtherIncome | null>(null);

  const summary = useMemo(() => {
    const prodProfit = data.sales.reduce((a, b) => a + b.estimatedProfit, 0);
    const srvProfit = data.serviceSales.reduce((a, b) => a + b.profit, 0);
    const totalOtherIncome = data.otherIncomes.reduce((a, b) => a + b.amount, 0);
    const totalExpense = data.expenses.reduce((a, b) => a + b.amount, 0);
    const netProfit = prodProfit + srvProfit + totalOtherIncome - totalExpense;
    return { prodProfit, srvProfit, totalOtherIncome, totalExpense, netProfit };
  }, [data.sales, data.serviceSales, data.otherIncomes, data.expenses]);

  const saveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = safeNumber(expForm.amount, 0);
    if (!expForm.title.trim() || amt <= 0) {
      notify('error', 'খরচের বিবরণ ও সঠিক পরিমাণ লিখুন।');
      return;
    }
    const cat = data.expenseCategories.find((c) => c.id === expForm.categoryId);
    const record: Expense = {
      id: generateId('exp'),
      categoryId: cat?.id || 'exp_other',
      categoryName: cat?.name || 'অন্যান্য খরচ',
      title: expForm.title.trim(),
      amount: amt,
      paymentMethod: expForm.paymentMethod,
      note: expForm.note.trim() || undefined,
      date: expForm.date || getDhakaDateKey(),
      createdAt: new Date().toISOString(),
    };
    await putWithSync('expenses', record, 'create', `খরচ এন্ট্রি: ${record.title} (${formatMoney(record.amount, sym)})`);
    notify('success', 'খরচ সফলভাবে রেকর্ড হয়েছে।');
    setExpModal(false);
    setExpForm({
      categoryId: data.expenseCategories[0]?.id || '',
      title: '',
      amount: '',
      paymentMethod: 'নগদ',
      note: '',
      date: getDhakaDateKey(),
    });
    await onRefresh();
  };

  const saveOtherIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = safeNumber(incForm.amount, 0);
    if (!incForm.title.trim() || amt <= 0) {
      notify('error', 'আয়ের বিবরণ ও সঠিক পরিমাণ লিখুন।');
      return;
    }
    const record: OtherIncome = {
      id: generateId('inc'),
      title: incForm.title.trim(),
      source: incForm.source.trim() || 'অন্যান্য',
      amount: amt,
      paymentMethod: incForm.paymentMethod,
      note: incForm.note.trim() || undefined,
      date: incForm.date || getDhakaDateKey(),
      createdAt: new Date().toISOString(),
    };
    await putWithSync('otherIncomes', record, 'create', `অন্যান্য আয়: ${record.title} (${formatMoney(record.amount, sym)})`);
    notify('success', 'অন্যান্য আয় রেকর্ড হয়েছে।');
    setIncModal(false);
    setIncForm({ title: '', source: '', amount: '', paymentMethod: 'নগদ', note: '', date: getDhakaDateKey() });
    await onRefresh();
  };

  const addExpenseCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCatName.trim();
    if (!clean) return;
    if (data.expenseCategories.some((c) => c.name === clean)) {
      notify('warning', 'এই খরচের ক্যাটাগরি ইতোমধ্যে আছে।');
      return;
    }
    const rec: ExpenseCategory = {
      id: generateId('expc'),
      name: clean,
      createdAt: new Date().toISOString(),
    };
    await putWithSync('expenseCategories', rec, 'create', `নতুন খরচের খাত: ${clean}`);
    setNewCatName('');
    notify('success', 'নতুন খরচের খাত যোগ হয়েছে।');
    await onRefresh();
  };

  const confirmDeleteExp = async () => {
    if (!delExp) return;
    await deleteWithSync('expenses', delExp.id, `খরচ মুছে ফেলা হয়েছে: ${delExp.title}`);
    setDelExp(null);
    notify('success', 'খরচ মুছে ফেলা হয়েছে।');
    await onRefresh();
  };

  const confirmDeleteInc = async () => {
    if (!delInc) return;
    await deleteWithSync('otherIncomes', delInc.id, `অন্যান্য আয় মুছে ফেলা হয়েছে: ${delInc.title}`);
    setDelInc(null);
    notify('success', 'আয়ের রেকর্ড মুছে ফেলা হয়েছে।');
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="খরচ ও অন্যান্য আয়"
        subtitle="দোকানের নিয়মিত খরচ ও অতিরিক্ত আয় হিসাব করুন — খরচ বাদে নিট লাভ স্বয়ংক্রিয়ভাবে হিসাব হয়"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIncModal(true)}>
              <Plus className="w-4 h-4" />
              <span>অন্যান্য আয়</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => setExpModal(true)}>
              <Plus className="w-4 h-4" />
              <span>নতুন খরচ</span>
            </Button>
          </>
        }
      />

      {/* Net Profit Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
          <p className="text-xs text-[#4B5E53]">পণ্য + সার্ভিস মোট লাভ</p>
          <p className="text-xl font-bold text-[#0F1F17] tabular-nums mt-1">
            {formatMoney(summary.prodProfit + summary.srvProfit, sym)}
          </p>
        </div>
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
          <p className="text-xs text-[#4B5E53]">মোট অন্যান্য আয়</p>
          <p className="text-xl font-bold text-[#15803D] tabular-nums mt-1">
            {formatMoney(summary.totalOtherIncome, sym)}
          </p>
        </div>
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
          <p className="text-xs text-[#4B5E53]">মোট খরচ</p>
          <p className="text-xl font-bold text-[#B91C1C] tabular-nums mt-1">
            {formatMoney(summary.totalExpense, sym)}
          </p>
        </div>
        <div className="bg-[#0F5132] text-white rounded-xl p-4">
          <p className="text-xs text-white/80">সর্বমোট নিট লাভ</p>
          <p className="text-xl font-bold tabular-nums mt-1">
            {formatMoney(summary.netProfit, sym)}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#EBF1ED] rounded-lg w-fit">
        {(
          [
            { id: 'expenses', label: `খরচের তালিকা (${data.expenses.length})` },
            { id: 'income', label: `অন্যান্য আয় (${data.otherIncomes.length})` },
            { id: 'categories', label: 'খরচের খাতসমূহ' },
          ] as Array<{ id: Tab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 text-sm font-medium rounded-md cursor-pointer whitespace-nowrap ${
              tab === t.id ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'expenses' && (
        data.expenses.length === 0 ? (
          <EmptyState
            title="কোনো খরচ এন্ট্রি করা হয়নি"
            description="দোকান ভাড়া, বিদ্যুৎ বিল, ইন্টারনেট বিল, বেতন বা অন্যান্য খরচ এখানে যুক্ত করুন।"
            action={
              <Button variant="primary" onClick={() => setExpModal(true)}>
                <Plus className="w-4 h-4" />
                <span>খরচ যোগ করুন</span>
              </Button>
            }
          />
        ) : (
          <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                  <tr className="text-left">
                    <th className="py-3 px-4">তারিখ</th>
                    <th className="py-3 px-3">খাত</th>
                    <th className="py-3 px-3">বিবরণ</th>
                    <th className="py-3 px-3">মাধ্যম</th>
                    <th className="py-3 px-3 text-right">পরিমাণ</th>
                    <th className="py-3 px-4 text-right">মুছুন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {[...data.expenses]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((ex) => (
                      <tr key={ex.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3 px-4 text-xs text-[#4B5E53] tabular-nums whitespace-nowrap">{formatDateDDMMYYYY(ex.date)}</td>
                        <td className="py-3 px-3 text-xs font-medium text-[#0F5132]">{ex.categoryName}</td>
                        <td className="py-3 px-3 text-[#0F1F17]">
                          {ex.title}
                          {ex.note && <span className="block text-xs text-[#5C6F64]">{ex.note}</span>}
                        </td>
                        <td className="py-3 px-3 text-xs text-[#4B5E53]">{ex.paymentMethod}</td>
                        <td className="py-3 px-3 text-right font-semibold text-[#B91C1C] tabular-nums whitespace-nowrap">
                          {formatMoney(ex.amount, sym)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setDelExp(ex)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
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
        )
      )}

      {tab === 'income' && (
        data.otherIncomes.length === 0 ? (
          <EmptyState
            title="কোনো অন্যান্য আয় নেই"
            description="পণ্য বা সার্ভিস বিক্রির বাইরে কোনো অতিরিক্ত আয় হলে এখানে এন্ট্রি করুন।"
            action={
              <Button variant="primary" onClick={() => setIncModal(true)}>
                <Plus className="w-4 h-4" />
                <span>অন্যান্য আয় যোগ করুন</span>
              </Button>
            }
          />
        ) : (
          <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                  <tr className="text-left">
                    <th className="py-3 px-4">তারিখ</th>
                    <th className="py-3 px-3">উৎস</th>
                    <th className="py-3 px-3">বিবরণ</th>
                    <th className="py-3 px-3 text-right">পরিমাণ</th>
                    <th className="py-3 px-4 text-right">মুছুন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {[...data.otherIncomes]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((inc) => (
                      <tr key={inc.id} className="hover:bg-[#F8FAF9]">
                        <td className="py-3 px-4 text-xs text-[#4B5E53] tabular-nums whitespace-nowrap">{formatDateDDMMYYYY(inc.date)}</td>
                        <td className="py-3 px-3 text-xs font-medium text-[#0F5132]">{inc.source}</td>
                        <td className="py-3 px-3 text-[#0F1F17]">{inc.title}</td>
                        <td className="py-3 px-3 text-right font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                          {formatMoney(inc.amount, sym)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setDelInc(inc)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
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
        )
      )}

      {tab === 'categories' && (
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4 max-w-xl">
          <form onSubmit={addExpenseCategory} className="flex gap-2">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="নতুন খরচের খাতের নাম লিখুন..."
              className={inputCls}
            />
            <Button type="submit" variant="primary">
              যোগ করুন
            </Button>
          </form>
          <ul className="divide-y divide-[#EEF3F0]">
            {data.expenseCategories.map((c) => (
              <li key={c.id} className="py-2.5 flex items-center justify-between text-sm text-[#0F1F17]">
                <span>{c.name}</span>
                <span className="text-xs text-[#5C6F64] tabular-nums">
                  মোট: {formatMoney(data.expenses.filter((e) => e.categoryId === c.id).reduce((a, b) => a + b.amount, 0), sym)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Expense Modal */}
      <Modal open={expModal} title="নতুন খরচ এন্ট্রি" onClose={() => setExpModal(false)} maxWidth="max-w-md">
        <form onSubmit={saveExpense} className="space-y-4">
          <Field label="খরচের খাত" required>
            <select
              value={expForm.categoryId}
              onChange={(e) => setExpForm((f) => ({ ...f, categoryId: e.target.value }))}
              className={inputCls}
            >
              {data.expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="বিবরণ" required>
            <input
              type="text"
              value={expForm.title}
              onChange={(e) => setExpForm((f) => ({ ...f, title: e.target.value }))}
              className={inputCls}
              placeholder="যেমন: ডিসেম্বর মাসের বিদ্যুৎ বিল"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="পরিমাণ (৳)" required>
              <input
                type="number"
                min="1"
                step="0.01"
                value={expForm.amount}
                onChange={(e) => setExpForm((f) => ({ ...f, amount: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="তারিখ">
              <input
                type="date"
                value={expForm.date}
                onChange={(e) => setExpForm((f) => ({ ...f, date: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="পেমেন্ট মাধ্যম">
            <select
              value={expForm.paymentMethod}
              onChange={(e) => setExpForm((f) => ({ ...f, paymentMethod: e.target.value as PaymentMethod }))}
              className={inputCls}
            >
              <option value="নগদ">নগদ</option>
              <option value="বিকাশ">বিকাশ</option>
              <option value="নগদ (মোবাইল)">নগদ (মোবাইল)</option>
              <option value="ব্যাংক">ব্যাংক</option>
            </select>
          </Field>
          <Field label="নোট (ঐচ্ছিক)">
            <input type="text" value={expForm.note} onChange={(e) => setExpForm((f) => ({ ...f, note: e.target.value }))} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setExpModal(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              সংরক্ষণ করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Other Income Modal */}
      <Modal open={incModal} title="অন্যান্য আয় এন্ট্রি" onClose={() => setIncModal(false)} maxWidth="max-w-md">
        <form onSubmit={saveOtherIncome} className="space-y-4">
          <Field label="আয়ের বিবরণ" required>
            <input
              type="text"
              value={incForm.title}
              onChange={(e) => setIncForm((f) => ({ ...f, title: e.target.value }))}
              className={inputCls}
              placeholder="যেমন: পুরোনো কাগজ বিক্রি"
            />
          </Field>
          <Field label="উৎস">
            <input
              type="text"
              value={incForm.source}
              onChange={(e) => setIncForm((f) => ({ ...f, source: e.target.value }))}
              className={inputCls}
              placeholder="যেমন: কমিশন / ভাড়া"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="পরিমাণ (৳)" required>
              <input
                type="number"
                min="1"
                step="0.01"
                value={incForm.amount}
                onChange={(e) => setIncForm((f) => ({ ...f, amount: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="তারিখ">
              <input
                type="date"
                value={incForm.date}
                onChange={(e) => setIncForm((f) => ({ ...f, date: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setIncModal(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              সংরক্ষণ করুন
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!delExp}
        title="খরচ মুছে ফেলুন"
        message={`আপনি কি "${delExp?.title}" খরচটি মুছে ফেলতে নিশ্চিত?`}
        confirmLabel="মুছে ফেলুন"
        onConfirm={confirmDeleteExp}
        onCancel={() => setDelExp(null)}
      />
      <ConfirmDialog
        open={!!delInc}
        title="অন্যান্য আয় মুছে ফেলুন"
        message={`আপনি কি "${delInc?.title}" আয়ের রেকর্ডটি মুছে ফেলতে নিশ্চিত?`}
        confirmLabel="মুছে ফেলুন"
        onConfirm={confirmDeleteInc}
        onCancel={() => setDelInc(null)}
      />
    </div>
  );
};
