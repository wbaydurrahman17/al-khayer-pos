import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ArrowUpRight, Plus, ShoppingCart, Printer, PackagePlus, AlertTriangle } from 'lucide-react';
import type { AllAppData } from '../db/database';
import type { PageId } from '../types';
import { formatDateDDMMYYYY, formatMoney, getDhakaDateKey, getPastDateKeys } from '../utils/format';
import { Button, SectionHeader } from '../components/UI';

type ChartPeriod = 'daily' | 'weekly' | 'monthly';

export const Dashboard: React.FC<{
  data: AllAppData;
  onNavigate: (page: PageId) => void;
  onLoadSample: () => Promise<void>;
}> = ({ data, onNavigate, onLoadSample }) => {
  const [period, setPeriod] = useState<ChartPeriod>('daily');
  const [loadingSample, setLoadingSample] = useState(false);

  const sym = data.settings.currencySymbol || '৳';
  const todayKey = getDhakaDateKey();

  const kpis = useMemo(() => {
    const todaySales = data.sales.filter((s) => s.date === todayKey);
    const todayPurchases = data.purchases.filter((p) => p.date === todayKey);
    const todayExpenses = data.expenses.filter((e) => e.date === todayKey);
    const todayServiceSales = data.serviceSales.filter((s) => s.date === todayKey);
    const todayOtherIncome = data.otherIncomes.filter((i) => i.date === todayKey);
    const todayDueCollections = data.duePayments.filter(
      (p) => p.partyType === 'customer' && p.date === todayKey
    );

    const totalSaleToday = todaySales.reduce((acc, s) => acc + s.total, 0);
    // Cash received strictly counts paid amount (never counts due sale as full cash!)
    const cashSaleToday = todaySales.reduce((acc, s) => acc + s.paidAmount, 0);
    const dueSaleToday = todaySales.reduce((acc, s) => acc + s.dueAmount, 0);
    const collectedDuesToday = todayDueCollections.reduce((acc, p) => acc + p.amount, 0);
    const purchaseToday = todayPurchases.reduce((acc, p) => acc + p.total, 0);
    const expenseToday = todayExpenses.reduce((acc, e) => acc + e.amount, 0);
    const serviceIncomeToday = todayServiceSales.reduce((acc, s) => acc + s.total, 0);
    const serviceProfitToday = todayServiceSales.reduce((acc, s) => acc + s.profit, 0);
    const productProfitToday = todaySales.reduce((acc, s) => acc + s.estimatedProfit, 0);
    const otherIncomeToday = todayOtherIncome.reduce((acc, i) => acc + i.amount, 0);
    // Net estimated profit after expenses
    const estimatedProfitToday = productProfitToday + serviceProfitToday + otherIncomeToday - expenseToday;

    const totalProducts = data.products.length;
    const totalStockUnits = data.products.reduce((acc, p) => acc + Math.max(0, p.stock), 0);
    const totalStockValue = data.products.reduce((acc, p) => acc + Math.max(0, p.stock) * p.purchasePrice, 0);
    const totalCustomerDue = data.customers.reduce((acc, c) => acc + Math.max(0, c.totalDue), 0);
    const totalSupplierDue = data.suppliers.reduce((acc, s) => acc + Math.max(0, s.totalDue), 0);
    const lowStockProducts = data.products.filter(
      (p) => p.stock <= (p.minStock || data.settings.defaultLowStock || 5)
    );

    return {
      totalSaleToday,
      cashSaleToday,
      dueSaleToday,
      collectedDuesToday,
      purchaseToday,
      expenseToday,
      estimatedProfitToday,
      totalProducts,
      totalStockUnits,
      totalStockValue,
      totalCustomerDue,
      totalSupplierDue,
      lowStockProducts,
      serviceIncomeToday,
    };
  }, [data, todayKey]);

  const chartData = useMemo(() => {
    if (period === 'daily') {
      return getPastDateKeys(7).map((key) => {
        const salesSum = data.sales.filter((s) => s.date === key).reduce((a, b) => a + b.total, 0);
        const srvSum = data.serviceSales.filter((s) => s.date === key).reduce((a, b) => a + b.total, 0);
        const expSum = data.expenses.filter((e) => e.date === key).reduce((a, b) => a + b.amount, 0);
        const [y, m, d] = key.split('-');
        void y;
        return { label: `${d}-${m}`, বিক্রি: salesSum, সার্ভিস: srvSum, খরচ: expSum };
      });
    }
    if (period === 'weekly') {
      const keys = getPastDateKeys(28);
      const weeks: Array<{ label: string; বিক্রি: number; সার্ভিস: number; খরচ: number }> = [];
      for (let i = 0; i < 4; i++) {
        const slice = keys.slice(i * 7, (i + 1) * 7);
        const set = new Set(slice);
        const sSum = data.sales.filter((s) => set.has(s.date)).reduce((a, b) => a + b.total, 0);
        const srvSum = data.serviceSales.filter((s) => set.has(s.date)).reduce((a, b) => a + b.total, 0);
        const eSum = data.expenses.filter((e) => set.has(e.date)).reduce((a, b) => a + b.amount, 0);
        weeks.push({
          label: `সপ্তাহ ${i + 1}`,
          বিক্রি: sSum,
          সার্ভিস: srvSum,
          খরচ: eSum,
        });
      }
      return weeks;
    }
    // Monthly (last 6 months)
    const now = new Date();
    const out: Array<{ label: string; বিক্রি: number; সার্ভিস: number; খরচ: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const sSum = data.sales.filter((s) => s.date.startsWith(ym)).reduce((a, b) => a + b.total, 0);
      const srvSum = data.serviceSales.filter((s) => s.date.startsWith(ym)).reduce((a, b) => a + b.total, 0);
      const eSum = data.expenses.filter((e) => e.date.startsWith(ym)).reduce((a, b) => a + b.amount, 0);
      out.push({
        label: `${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getFullYear()).slice(2)}`,
        বিক্রি: sSum,
        সার্ভিস: srvSum,
        খরচ: eSum,
      });
    }
    return out;
  }, [data.sales, data.serviceSales, data.expenses, period]);

  const recentActivity = useMemo(() => {
    const items: Array<{ id: string; type: string; title: string; date: string; amount: number; note: string; ts: string }> = [];
    for (const s of data.sales.slice(-5)) {
      items.push({
        id: s.id,
        type: 'পণ্য বিক্রি',
        title: `রসিদ ${s.receiptNo}`,
        date: formatDateDDMMYYYY(s.date),
        amount: s.total,
        note: s.dueAmount > 0 ? `বাকি ${formatMoney(s.dueAmount, sym)}` : 'নগদ পরিশোধ',
        ts: s.createdAt,
      });
    }
    for (const srv of data.serviceSales.slice(-5)) {
      items.push({
        id: srv.id,
        type: 'সার্ভিস',
        title: `${srv.serviceName} (${srv.quantity} ${srv.unitLabel})`,
        date: formatDateDDMMYYYY(srv.date),
        amount: srv.total,
        note: `লাভ ${formatMoney(srv.profit, sym)}`,
        ts: srv.createdAt,
      });
    }
    for (const e of data.expenses.slice(-3)) {
      items.push({
        id: e.id,
        type: 'খরচ',
        title: e.title,
        date: formatDateDDMMYYYY(e.date),
        amount: -e.amount,
        note: e.categoryName,
        ts: e.createdAt,
      });
    }
    return items.sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 7);
  }, [data.sales, data.serviceSales, data.expenses, sym]);

  const handleSeed = async () => {
    setLoadingSample(true);
    try {
      await onLoadSample();
    } finally {
      setLoadingSample(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="ড্যাশবোর্ড"
        subtitle={`আজকের তারিখ: ${formatDateDDMMYYYY(todayKey)} · সময় অঞ্চল: Asia/Dhaka`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('services')}>
              <Printer className="w-4 h-4" />
              <span>সার্ভিস বিক্রি</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('pos')}>
              <ShoppingCart className="w-4 h-4" />
              <span>নতুন বিক্রি (POS)</span>
            </Button>
          </>
        }
      />

      {/* Helpful first-run onboarding strip only when no products exist yet */}
      {data.products.length === 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-white border border-[#CFE0D6]">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#0F1F17]">শুরু করতে আপনার দোকানের পণ্য যুক্ত করুন</p>
            <p className="text-xs text-[#4B5E53]">
              ক্যাটাগরি ও প্রিন্টিং সার্ভিস আগে থেকেই প্রস্তুত আছে। চাইলে দ্রুত দেখার জন্য ৮টি নমুনা পণ্য লোড করতে পারেন অথবা নিজে পণ্য যোগ করুন।
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="secondary" size="sm" onClick={handleSeed} disabled={loadingSample}>
              {loadingSample ? 'লোড হচ্ছে...' : 'নমুনা পণ্য লোড করুন'}
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('products')}>
              <Plus className="w-4 h-4" />
              <span>পণ্য যোগ করুন</span>
            </Button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid — Today's Financial Summary */}
      <section aria-label="আজকের আর্থিক সারসংক্ষেপ">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
            <p className="text-xs text-[#4B5E53] font-medium">আজকের মোট বিক্রি</p>
            <p className="text-2xl font-bold text-[#0F1F17] tabular-nums mt-1.5">
              {formatMoney(kpis.totalSaleToday, sym)}
            </p>
            <p className="text-[11px] text-[#5C6F64] mt-1">পণ্য বিক্রি (নগদ + বাকি)</p>
          </div>

          <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
            <p className="text-xs text-[#4B5E53] font-medium">আজকের নগদ বিক্রি</p>
            <p className="text-2xl font-bold text-[#15803D] tabular-nums mt-1.5">
              {formatMoney(kpis.cashSaleToday, sym)}
            </p>
            <p className="text-[11px] text-[#5C6F64] mt-1">প্রাপ্ত নগদ ও মোবাইল পেমেন্ট</p>
          </div>

          <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
            <p className="text-xs text-[#4B5E53] font-medium">আজকের বাকিতে বিক্রি</p>
            <p className="text-2xl font-bold text-[#B45309] tabular-nums mt-1.5">
              {formatMoney(kpis.dueSaleToday, sym)}
            </p>
            <p className="text-[11px] text-[#5C6F64] mt-1">নগদ হিসেবে গণ্য হয়নি</p>
          </div>

          <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
            <p className="text-xs text-[#4B5E53] font-medium">আজকের সার্ভিস আয়</p>
            <p className="text-2xl font-bold text-[#0F5132] tabular-nums mt-1.5">
              {formatMoney(kpis.serviceIncomeToday, sym)}
            </p>
            <p className="text-[11px] text-[#5C6F64] mt-1">ফটোকপি, প্রিন্ট ও অনলাইন সেবা</p>
          </div>

          <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
            <p className="text-xs text-[#4B5E53] font-medium">আজকের পণ্য ক্রয়</p>
            <p className="text-xl font-bold text-[#0F1F17] tabular-nums mt-1.5">
              {formatMoney(kpis.purchaseToday, sym)}
            </p>
          </div>

          <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
            <p className="text-xs text-[#4B5E53] font-medium">আজকের মোট খরচ</p>
            <p className="text-xl font-bold text-[#B91C1C] tabular-nums mt-1.5">
              {formatMoney(kpis.expenseToday, sym)}
            </p>
          </div>

          <div className="bg-[#0F5132] text-white rounded-xl p-4">
            <p className="text-xs text-white/80 font-medium">আজকের আনুমানিক লাভ</p>
            <p className="text-2xl font-bold tabular-nums mt-1.5">
              {formatMoney(kpis.estimatedProfitToday, sym)}
            </p>
            <p className="text-[11px] text-white/75 mt-1">খরচ বাদে নিট আনুমানিক লাভ</p>
          </div>

          <div className="bg-white border border-[#E0E8E3] rounded-xl p-4">
            <p className="text-xs text-[#4B5E53] font-medium">মোট কাস্টমার বকেয়া</p>
            <p className="text-xl font-bold text-[#B45309] tabular-nums mt-1.5">
              {formatMoney(kpis.totalCustomerDue, sym)}
            </p>
            <p className="text-[11px] text-[#5C6F64] mt-1 tabular-nums">
              আজ বকেয়া আদায়: {formatMoney(kpis.collectedDuesToday, sym)}
            </p>
          </div>
        </div>
      </section>

      {/* Secondary Inventory & Supplier Due Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="text-left bg-white border border-[#E0E8E3] rounded-xl px-4 py-3.5 hover:border-[#0F5132]/40 transition-colors flex items-center justify-between cursor-pointer"
        >
          <div>
            <p className="text-xs text-[#4B5E53]">মোট পণ্য</p>
            <p className="text-xl font-bold text-[#0F1F17] tabular-nums mt-0.5">{kpis.totalProducts} টি</p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#4B5E53]" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="text-left bg-white border border-[#E0E8E3] rounded-xl px-4 py-3.5 hover:border-[#0F5132]/40 transition-colors flex items-center justify-between cursor-pointer"
        >
          <div>
            <p className="text-xs text-[#4B5E53]">মোট স্টক</p>
            <p className="text-xl font-bold text-[#0F1F17] tabular-nums mt-0.5">{kpis.totalStockUnits} একক</p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#4B5E53]" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left bg-white border border-[#E0E8E3] rounded-xl px-4 py-3.5 hover:border-[#0F5132]/40 transition-colors flex items-center justify-between cursor-pointer"
        >
          <div>
            <p className="text-xs text-[#4B5E53]">স্টকের ক্রয়মূল্য</p>
            <p className="text-xl font-bold text-[#0F1F17] tabular-nums mt-0.5">
              {formatMoney(kpis.totalStockValue, sym)}
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#4B5E53]" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('purchases')}
          className="text-left bg-white border border-[#E0E8E3] rounded-xl px-4 py-3.5 hover:border-[#B45309]/50 transition-colors flex items-center justify-between cursor-pointer"
        >
          <div>
            <p className="text-xs text-[#4B5E53]">সরবরাহকারী বকেয়া</p>
            <p className={`text-xl font-bold tabular-nums mt-0.5 ${kpis.totalSupplierDue > 0 ? 'text-[#B45309]' : 'text-[#0F1F17]'}`}>
              {formatMoney(kpis.totalSupplierDue, sym)}
            </p>
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#4B5E53]" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="text-left bg-white border border-[#E0E8E3] rounded-xl px-4 py-3.5 hover:border-[#B45309]/50 transition-colors flex items-center justify-between cursor-pointer col-span-2 lg:col-span-1"
        >
          <div>
            <p className="text-xs text-[#4B5E53]">কম স্টক সতর্কতা</p>
            <p className={`text-xl font-bold tabular-nums mt-0.5 ${kpis.lowStockProducts.length > 0 ? 'text-[#B45309]' : 'text-[#15803D]'}`}>
              {kpis.lowStockProducts.length} টি
            </p>
          </div>
          {kpis.lowStockProducts.length > 0 ? (
            <AlertTriangle className="w-4 h-4 text-[#B45309]" />
          ) : (
            <ArrowUpRight className="w-4 h-4 text-[#4B5E53]" />
          )}
        </button>
      </section>

      {/* Chart + Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-[#E0E8E3] rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-[#0F1F17]">বিক্রি, সার্ভিস ও খরচের চার্ট</h3>
              <p className="text-xs text-[#5C6F64]">আসল ডেটাবেস রেকর্ড থেকে গণনাকৃত</p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F2] rounded-lg">
              {(
                [
                  { id: 'daily', label: 'দৈনিক' },
                  { id: 'weekly', label: 'সাপ্তাহিক' },
                  { id: 'monthly', label: 'মাসিক' },
                ] as Array<{ id: ChartPeriod; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPeriod(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    period === t.id ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53] hover:text-[#0F1F17]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E6ECE8" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#4B5E53' }} axisLine={{ stroke: '#DCE4DF' }} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#4B5E53' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(value: unknown) => formatMoney(Number(value), sym)}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #DCE4DF',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="বিক্রি" fill="#0F5132" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="সার্ভিস" fill="#2E8B57" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="খরচ" fill="#C2410C" radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Low Stock Alert List */}
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-base font-semibold text-[#0F1F17]">কম স্টক সতর্কতা</h3>
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="text-xs font-medium text-[#0F5132] hover:underline cursor-pointer"
            >
              ক্রয় করুন
            </button>
          </div>
          {kpis.lowStockProducts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
              <p className="text-sm font-medium text-[#15803D]">সব পণ্যের স্টক স্বাভাবিক আছে</p>
              <p className="text-xs text-[#5C6F64] mt-1">কোনো পণ্য ন্যূনতম সীমার নিচে নেই।</p>
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F0] flex-1 overflow-y-auto max-h-[250px]">
              {kpis.lowStockProducts.slice(0, 8).map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F1F17] truncate">{p.name}</p>
                    <p className="text-xs text-[#5C6F64] tabular-nums">
                      আইডি: {p.sku} · সতর্কতা সীমা: {p.minStock}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-[#B91C1C] tabular-nums whitespace-nowrap">
                    {p.stock} {p.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-[#E0E8E3] rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-base font-semibold text-[#0F1F17]">সাম্প্রতিক লেনদেন</h3>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-[#0F5132] hover:underline cursor-pointer"
            >
              সব রিপোর্ট দেখুন
            </button>
          </div>
          {recentActivity.length === 0 ? (
            <p className="text-sm text-[#5C6F64] py-8 text-center">
              এখনও কোনো লেনদেন রেকর্ড হয়নি। বিক্রি বা সার্ভিস এন্ট্রি করলে এখানে দেখা যাবে।
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E6ECE8] text-left text-xs text-[#4B5E53]">
                    <th className="py-2 pr-3 font-medium">ধরন</th>
                    <th className="py-2 pr-3 font-medium">বিবরণ</th>
                    <th className="py-2 pr-3 font-medium">তারিখ</th>
                    <th className="py-2 pr-3 font-medium">মন্তব্য</th>
                    <th className="py-2 text-right font-medium">পরিমাণ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {recentActivity.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-2.5 pr-3 text-xs font-medium text-[#0F5132] whitespace-nowrap">{item.type}</td>
                      <td className="py-2.5 pr-3 text-[#0F1F17]">{item.title}</td>
                      <td className="py-2.5 pr-3 text-xs text-[#5C6F64] tabular-nums whitespace-nowrap">{item.date}</td>
                      <td className="py-2.5 pr-3 text-xs text-[#4B5E53]">{item.note}</td>
                      <td className={`py-2.5 text-right font-semibold tabular-nums whitespace-nowrap ${item.amount < 0 ? 'text-[#B91C1C]' : 'text-[#0F1F17]'}`}>
                        {item.amount < 0 ? `- ${formatMoney(Math.abs(item.amount), sym)}` : formatMoney(item.amount, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-[#0F1F17]">দ্রুত কাজ</h3>
          <div className="grid grid-cols-1 gap-2">
            <Button variant="primary" className="w-full justify-start" onClick={() => onNavigate('pos')}>
              <ShoppingCart className="w-4 h-4" />
              <span>নতুন পণ্য বিক্রি (POS)</span>
            </Button>
            <Button variant="secondary" className="w-full justify-start" onClick={() => onNavigate('services')}>
              <Printer className="w-4 h-4" />
              <span>ফটোকপি / প্রিন্ট সার্ভিস</span>
            </Button>
            <Button variant="secondary" className="w-full justify-start" onClick={() => onNavigate('purchases')}>
              <PackagePlus className="w-4 h-4" />
              <span>পণ্য ক্রয় ও স্টক যোগ</span>
            </Button>
            <Button variant="secondary" className="w-full justify-start" onClick={() => onNavigate('customers')}>
              <Plus className="w-4 h-4" />
              <span>কাস্টমার বকেয়া আদায়</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
