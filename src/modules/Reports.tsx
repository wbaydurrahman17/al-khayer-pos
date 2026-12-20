import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { AllAppData } from '../db/database';
import {
  downloadCSV,
  formatDateDDMMYYYY,
  formatMoney,
  getDhakaDateKey,
  getPastDateKeys,
} from '../utils/format';
import { Button, inputCls, SectionHeader } from '../components/UI';

type ReportType =
  | 'daily_sales'
  | 'weekly_sales'
  | 'monthly_sales'
  | 'yearly_sales'
  | 'category_sales'
  | 'product_sales'
  | 'purchases'
  | 'stock'
  | 'profit_loss'
  | 'customer_due'
  | 'supplier_due'
  | 'service_income'
  | 'expenses';

const REPORT_LIST: Array<{ id: ReportType; label: string }> = [
  { id: 'daily_sales', label: 'দৈনিক বিক্রি' },
  { id: 'weekly_sales', label: 'সাপ্তাহিক বিক্রি' },
  { id: 'monthly_sales', label: 'মাসিক বিক্রি' },
  { id: 'yearly_sales', label: 'বার্ষিক বিক্রি' },
  { id: 'category_sales', label: 'ক্যাটাগরি ভিত্তিক' },
  { id: 'product_sales', label: 'পণ্য ভিত্তিক' },
  { id: 'purchases', label: 'ক্রয় রিপোর্ট' },
  { id: 'stock', label: 'স্টক রিপোর্ট' },
  { id: 'profit_loss', label: 'লাভ-ক্ষতি' },
  { id: 'customer_due', label: 'কাস্টমার বকেয়া' },
  { id: 'supplier_due', label: 'সরবরাহকারী বকেয়া' },
  { id: 'service_income', label: 'সার্ভিস আয়' },
  { id: 'expenses', label: 'খরচ রিপোর্ট' },
];

export const Reports: React.FC<{
  data: AllAppData;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const todayKey = getDhakaDateKey();
  const [report, setReport] = useState<ReportType>('daily_sales');
  const [fromDate, setFromDate] = useState(getPastDateKeys(30)[0]);
  const [toDate, setToDate] = useState(todayKey);

  const inRange = (d: string) => d >= fromDate && d <= toDate;

  const built = useMemo(() => {
    const catMap = Object.fromEntries(data.categories.map((c) => [c.id, c.name]));

    const buildSalesTable = (list: typeof data.sales, title: string) => ({
      title,
      headers: ['রসিদ নং', 'তারিখ', 'কাস্টমার', 'মোট বিল', 'পরিশোধ', 'বাকি', 'আনুমানিক লাভ'],
      rows: list.map((s) => [
        s.receiptNo,
        formatDateDDMMYYYY(s.date),
        s.customerName,
        s.total,
        s.paidAmount,
        s.dueAmount,
        s.estimatedProfit,
      ]),
      moneyCols: [3, 4, 5, 6],
      summary: [
        { label: 'মোট বিক্রি', value: formatMoney(list.reduce((a, b) => a + b.total, 0), sym) },
        { label: 'নগদ আদায়', value: formatMoney(list.reduce((a, b) => a + b.paidAmount, 0), sym) },
        { label: 'বাকি', value: formatMoney(list.reduce((a, b) => a + b.dueAmount, 0), sym) },
        { label: 'আনুমানিক লাভ', value: formatMoney(list.reduce((a, b) => a + b.estimatedProfit, 0), sym) },
      ],
    });

    if (report === 'daily_sales') {
      return buildSalesTable(
        data.sales.filter((s) => s.date === todayKey),
        `দৈনিক বিক্রি রিপোর্ট (${formatDateDDMMYYYY(todayKey)})`
      );
    }
    if (report === 'weekly_sales') {
      const weekKeys = new Set(getPastDateKeys(7));
      return buildSalesTable(
        data.sales.filter((s) => weekKeys.has(s.date)),
        'সাপ্তাহিক বিক্রি রিপোর্ট (গত ৭ দিন)'
      );
    }
    if (report === 'monthly_sales') {
      const ym = todayKey.slice(0, 7);
      return buildSalesTable(
        data.sales.filter((s) => s.date.startsWith(ym)),
        `মাসিক বিক্রি রিপোর্ট (${ym})`
      );
    }
    if (report === 'yearly_sales') {
      const y = todayKey.slice(0, 4);
      return buildSalesTable(
        data.sales.filter((s) => s.date.startsWith(y)),
        `বার্ষিক বিক্রি রিপোর্ট (${y})`
      );
    }
    if (report === 'category_sales') {
      const agg: Record<string, { qty: number; sale: number; profit: number }> = {};
      for (const s of data.sales.filter((x) => inRange(x.date))) {
        for (const it of s.items) {
          const nq = Math.max(0, it.quantity - (it.returnedQuantity ?? 0));
          const rev = nq * it.sellingPriceSnapshot;
          const cost = nq * it.purchasePriceSnapshot;
          if (!agg[it.categoryId]) agg[it.categoryId] = { qty: 0, sale: 0, profit: 0 };
          agg[it.categoryId].qty += nq;
          agg[it.categoryId].sale += rev;
          agg[it.categoryId].profit += rev - cost;
        }
      }
      const rows = Object.entries(agg).map(([cid, v]) => [catMap[cid] || 'অন্যান্য', v.qty, v.sale, v.profit]);
      return {
        title: 'ক্যাটাগরি ভিত্তিক বিক্রি রিপোর্ট',
        headers: ['ক্যাটাগরি', 'বিক্রীত সংখ্যা', 'মোট বিক্রি', 'লাভ'],
        rows,
        moneyCols: [2, 3],
        summary: [
          { label: 'মোট বিক্রি', value: formatMoney(rows.reduce((a, r) => a + Number(r[2]), 0), sym) },
          { label: 'মোট লাভ', value: formatMoney(rows.reduce((a, r) => a + Number(r[3]), 0), sym) },
        ],
      };
    }
    if (report === 'product_sales') {
      const agg: Record<string, { name: string; qty: number; sale: number; profit: number }> = {};
      for (const s of data.sales.filter((x) => inRange(x.date))) {
        for (const it of s.items) {
          const nq = Math.max(0, it.quantity - (it.returnedQuantity ?? 0));
          const rev = nq * it.sellingPriceSnapshot;
          const cost = nq * it.purchasePriceSnapshot;
          if (!agg[it.productId]) agg[it.productId] = { name: it.productName, qty: 0, sale: 0, profit: 0 };
          agg[it.productId].qty += nq;
          agg[it.productId].sale += rev;
          agg[it.productId].profit += rev - cost;
        }
      }
      const rows = Object.values(agg)
        .sort((a, b) => b.sale - a.sale)
        .map((v) => [v.name, v.qty, v.sale, v.profit]);
      return {
        title: 'পণ্য ভিত্তিক বিক্রি রিপোর্ট',
        headers: ['পণ্যের নাম', 'বিক্রীত পরিমাণ', 'মোট বিক্রি', 'লাভ'],
        rows,
        moneyCols: [2, 3],
        summary: [
          { label: 'মোট আইটেম', value: `${rows.length} টি` },
          { label: 'মোট বিক্রি', value: formatMoney(rows.reduce((a, r) => a + Number(r[2]), 0), sym) },
        ],
      };
    }
    if (report === 'purchases') {
      const list = data.purchases.filter((p) => inRange(p.date));
      return {
        title: 'ক্রয় রিপোর্ট',
        headers: ['চালান নং', 'তারিখ', 'সরবরাহকারী', 'মোট ক্রয়', 'পরিশোধ', 'বকেয়া'],
        rows: list.map((p) => [p.invoiceNo, formatDateDDMMYYYY(p.date), p.supplierName, p.total, p.paidAmount, p.dueAmount]),
        moneyCols: [3, 4, 5],
        summary: [
          { label: 'মোট ক্রয়', value: formatMoney(list.reduce((a, b) => a + b.total, 0), sym) },
          { label: 'মোট পরিশোধ', value: formatMoney(list.reduce((a, b) => a + b.paidAmount, 0), sym) },
          { label: 'মোট বকেয়া', value: formatMoney(list.reduce((a, b) => a + b.dueAmount, 0), sym) },
        ],
      };
    }
    if (report === 'stock') {
      const rows = data.products.map((p) => [
        p.sku,
        p.name,
        catMap[p.categoryId] || '—',
        p.stock,
        p.purchasePrice,
        p.stock * p.purchasePrice,
        p.stock <= p.minStock ? 'কম স্টক' : 'স্বাভাবিক',
      ]);
      return {
        title: 'বর্তমান স্টক রিপোর্ট',
        headers: ['আইডি', 'পণ্যের নাম', 'ক্যাটাগরি', 'স্টক', 'ক্রয়মূল্য', 'স্টক মূল্য', 'অবস্থা'],
        rows,
        moneyCols: [4, 5],
        summary: [
          { label: 'মোট পণ্য', value: `${rows.length} টি` },
          { label: 'মোট স্টক মূল্য', value: formatMoney(rows.reduce((a, r) => a + Number(r[5]), 0), sym) },
          { label: 'কম স্টক পণ্য', value: `${data.products.filter((p) => p.stock <= p.minStock).length} টি` },
        ],
      };
    }
    if (report === 'profit_loss') {
      const salesList = data.sales.filter((x) => inRange(x.date));
      const srvList = data.serviceSales.filter((x) => inRange(x.date));
      const incList = data.otherIncomes.filter((x) => inRange(x.date));
      const expList = data.expenses.filter((x) => inRange(x.date));

      const pSale = salesList.reduce((a, b) => a + b.total, 0);
      const pCost = salesList.reduce((a, b) => a + b.totalCost, 0);
      const pProfit = pSale - pCost;
      const sIncome = srvList.reduce((a, b) => a + b.total, 0);
      const sCost = srvList.reduce((a, b) => a + b.operatingCost, 0);
      const sProfit = sIncome - sCost;
      const oIncome = incList.reduce((a, b) => a + b.amount, 0);
      const totalExp = expList.reduce((a, b) => a + b.amount, 0);
      const net = pProfit + sProfit + oIncome - totalExp;

      return {
        title: 'লাভ-ক্ষতি (Profit & Loss) বিবরণী',
        headers: ['খাত', 'পরিমাণ'],
        rows: [
          ['পণ্য বিক্রি থেকে মোট আয়', pSale],
          ['বিক্রীত পণ্যের ক্রয়মূল্য', pCost],
          ['পণ্য থেকে মোট লাভ', pProfit],
          ['সার্ভিস থেকে মোট আয়', sIncome],
          ['সার্ভিস পরিচালন খরচ', sCost],
          ['সার্ভিস থেকে লাভ', sProfit],
          ['অন্যান্য অতিরিক্ত আয়', oIncome],
          ['দোকানের মোট খরচ', totalExp],
          ['নিট লাভ / (ক্ষতি)', net],
        ],
        moneyCols: [1],
        summary: [
          { label: 'মোট আয় (লাভ+সার্ভিস+অন্যান্য)', value: formatMoney(pProfit + sProfit + oIncome, sym) },
          { label: 'মোট খরচ', value: formatMoney(totalExp, sym) },
          { label: 'নিট লাভ', value: formatMoney(net, sym) },
        ],
      };
    }
    if (report === 'customer_due') {
      const list = data.customers.filter((c) => c.totalDue > 0);
      return {
        title: 'কাস্টমার বকেয়া রিপোর্ট',
        headers: ['কাস্টমার', 'মোবাইল', 'মোট ক্রয়', 'মোট পরিশোধ', 'মোট বকেয়া'],
        rows: list.map((c) => [c.name, c.mobile || '—', c.totalPurchases, c.totalPaid, c.totalDue]),
        moneyCols: [2, 3, 4],
        summary: [
          { label: 'বকেয়া কাস্টমার', value: `${list.length} জন` },
          { label: 'সর্বমোট বকেয়া', value: formatMoney(list.reduce((a, b) => a + b.totalDue, 0), sym) },
        ],
      };
    }
    if (report === 'supplier_due') {
      const list = data.suppliers.filter((s) => s.totalDue > 0);
      return {
        title: 'সরবরাহকারী বকেয়া রিপোর্ট',
        headers: ['সরবরাহকারী', 'মোবাইল', 'মোট ক্রয়', 'মোট পরিশোধ', 'মোট বকেয়া'],
        rows: list.map((s) => [s.name, s.phone || '—', s.totalPurchases, s.totalPaid, s.totalDue]),
        moneyCols: [2, 3, 4],
        summary: [
          { label: 'সরবরাহকারী সংখ্যা', value: `${list.length} জন` },
          { label: 'সর্বমোট দেয় বকেয়া', value: formatMoney(list.reduce((a, b) => a + b.totalDue, 0), sym) },
        ],
      };
    }
    if (report === 'service_income') {
      const list = data.serviceSales.filter((s) => inRange(s.date));
      return {
        title: 'সার্ভিস আয় রিপোর্ট',
        headers: ['রসিদ', 'তারিখ', 'সার্ভিস', 'পরিমাণ', 'আয়', 'পরিচালন খরচ', 'লাভ'],
        rows: list.map((s) => [
          s.receiptNo,
          formatDateDDMMYYYY(s.date),
          s.serviceName,
          `${s.quantity} ${s.unitLabel}`,
          s.total,
          s.operatingCost,
          s.profit,
        ]),
        moneyCols: [4, 5, 6],
        summary: [
          { label: 'মোট সার্ভিস আয়', value: formatMoney(list.reduce((a, b) => a + b.total, 0), sym) },
          { label: 'মোট পরিচালন খরচ', value: formatMoney(list.reduce((a, b) => a + b.operatingCost, 0), sym) },
          { label: 'মোট লাভ', value: formatMoney(list.reduce((a, b) => a + b.profit, 0), sym) },
        ],
      };
    }
    const list = data.expenses.filter((e) => inRange(e.date));
    return {
      title: 'খরচ রিপোর্ট',
      headers: ['তারিখ', 'খাত', 'বিবরণ', 'মাধ্যম', 'পরিমাণ'],
      rows: list.map((e) => [formatDateDDMMYYYY(e.date), e.categoryName, e.title, e.paymentMethod, e.amount]),
      moneyCols: [4],
      summary: [
        { label: 'মোট এন্ট্রি', value: `${list.length} টি` },
        { label: 'সর্বমোট খরচ', value: formatMoney(list.reduce((a, b) => a + b.amount, 0), sym) },
      ],
    };
  }, [data, report, fromDate, toDate, todayKey, sym]);

  const handleExport = () => {
    downloadCSV(`al-khayer-${report}.csv`, built.headers, built.rows);
    notify('success', 'রিপোর্ট CSV (Excel) হিসেবে ডাউনলোড হয়েছে।');
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="রিপোর্ট ও বিশ্লেষণ"
        subtitle="তারিখ ফিল্টার করে যেকোনো রিপোর্ট দেখুন, প্রিন্ট করুন অথবা Excel (CSV) ডাউনলোড করুন"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExport} disabled={built.rows.length === 0}>
              <Download className="w-4 h-4" />
              <span>CSV এক্সপোর্ট</span>
            </Button>
            <Button variant="primary" size="sm" onClick={handlePrint}>
              <Printer className="w-4 h-4" />
              <span>রিপোর্ট প্রিন্ট</span>
            </Button>
          </>
        }
      />

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-white border border-[#E0E8E3] rounded-xl p-3 no-print">
        {REPORT_LIST.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setReport(r.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              report === r.id ? 'bg-[#0F5132] text-white' : 'bg-[#F1F5F2] text-[#3C5044] hover:bg-[#E1EAE4]'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Date Range Filter */}
      <div className="bg-white border border-[#E0E8E3] rounded-xl p-3.5 flex flex-wrap items-center gap-3 no-print">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-[#4B5E53]">শুরু:</span>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={`${inputCls} !w-44`} />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-[#4B5E53]">শেষ:</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={`${inputCls} !w-44`} />
        </div>
        <span className="text-xs text-[#5C6F64] ml-auto tabular-nums">
          নির্বাচিত: {formatDateDDMMYYYY(fromDate)} থেকে {formatDateDDMMYYYY(toDate)}
        </span>
      </div>

      {/* Printable Report Body */}
      <div id="print-root" className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4">
        <div className="border-b border-[#E6ECE8] pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-[#0F1F17]">{data.settings.shopName}</h3>
            <p className="text-sm font-medium text-[#0F5132]">{built.title}</p>
          </div>
          <p className="text-xs text-[#5C6F64] tabular-nums">
            প্রস্তুতের তারিখ: {formatDateDDMMYYYY(todayKey)}
          </p>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {built.summary.map((s) => (
            <div key={s.label} className="bg-[#F6F9F7] border border-[#E6ECE8] rounded-lg px-3.5 py-2.5">
              <p className="text-[11px] text-[#5C6F64]">{s.label}</p>
              <p className="text-base font-bold text-[#0F1F17] tabular-nums mt-0.5">{s.value}</p>
            </div>
          ))}
        </div>

        {/* Table */}
        {built.rows.length === 0 ? (
          <p className="text-sm text-[#5C6F64] text-center py-8">নির্বাচিত সময়সীমায় কোনো তথ্য পাওয়া যায়নি।</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-[#F4F8F5] border-y border-[#E0E8E3] text-xs font-semibold text-[#3C5044]">
                  {built.headers.map((h, i) => (
                    <th key={h} className={`py-2.5 px-3 ${built.moneyCols.includes(i) ? 'text-right' : 'text-left'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0]">
                {built.rows.map((row, ri) => (
                  <tr key={ri} className="hover:bg-[#F8FAF9]">
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`py-2.5 px-3 tabular-nums ${built.moneyCols.includes(ci) ? 'text-right font-medium whitespace-nowrap' : 'text-left'}`}
                      >
                        {built.moneyCols.includes(ci) ? formatMoney(Number(cell), sym) : String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
