import React, { useMemo, useRef, useState } from 'react';
import { Plus, Search, Pencil, Trash2, Download, Upload, SlidersHorizontal, History } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { deleteWithSync, executeStockAdjustment, putWithSync } from '../db/database';
import { PRODUCT_UNITS } from '../db/seedData';
import type { Product } from '../types';
import {
  downloadCSV,
  formatDateDDMMYYYY,
  formatMoney,
  generateId,
  parseCSVLine,
  readImageAsDataURL,
  safeNumber,
} from '../utils/format';
import { Button, ConfirmDialog, EmptyState, Field, inputCls, Modal, SectionHeader } from '../components/UI';

type SortBy = 'name' | 'stock_asc' | 'stock_desc' | 'price_asc' | 'price_desc';

export const Products: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  onLoadSample: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, onLoadSample, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    categoryId: '',
    subcategoryId: '',
    purchasePrice: '',
    sellingPrice: '',
    stock: '',
    minStock: String(data.settings.defaultLowStock || 5),
    unit: 'পিস',
    supplierId: '',
    image: '',
  });

  const [adjTarget, setAdjTarget] = useState<Product | null>(null);
  const [adjDelta, setAdjDelta] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [historyTarget, setHistoryTarget] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const csvRef = useRef<HTMLInputElement>(null);

  const catMap = useMemo(() => Object.fromEntries(data.categories.map((c) => [c.id, c])), [data.categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data.products.filter((p) => {
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (onlyLowStock && p.stock > (p.minStock || data.settings.defaultLowStock)) return false;
      if (q) {
        const hay = `${p.name} ${p.sku} ${p.barcode || ''} ${p.supplierName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'stock_asc') return a.stock - b.stock;
      if (sortBy === 'stock_desc') return b.stock - a.stock;
      if (sortBy === 'price_asc') return a.sellingPrice - b.sellingPrice;
      if (sortBy === 'price_desc') return b.sellingPrice - a.sellingPrice;
      return a.name.localeCompare(b.name, 'bn');
    });
  }, [data.products, search, catFilter, sortBy, onlyLowStock, data.settings.defaultLowStock]);

  const openAdd = () => {
    const firstCat = data.categories.find((c) => !c.isService) ?? data.categories[0];
    setEditing(null);
    setForm({
      name: '',
      sku: `P-${String(data.products.length + 101).padStart(3, '0')}`,
      barcode: '',
      categoryId: firstCat?.id || '',
      subcategoryId: '',
      purchasePrice: '',
      sellingPrice: '',
      stock: '0',
      minStock: String(data.settings.defaultLowStock || 5),
      unit: 'পিস',
      supplierId: '',
      image: '',
    });
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      categoryId: p.categoryId,
      subcategoryId: p.subcategoryId || '',
      purchasePrice: String(p.purchasePrice),
      sellingPrice: String(p.sellingPrice),
      stock: String(p.stock),
      minStock: String(p.minStock),
      unit: p.unit,
      supplierId: p.supplierId || '',
      image: p.image || '',
    });
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataURL(file, 360);
      setForm((f) => ({ ...f, image: dataUrl }));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'ছবি আপলোড ব্যর্থ হয়েছে।');
    }
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    const cleanSku = form.sku.trim();
    if (!cleanName || !cleanSku || !form.categoryId) {
      notify('error', 'পণ্যের নাম, আইডি এবং ক্যাটাগরি পূরণ করুন।');
      return;
    }
    const purchasePrice = safeNumber(form.purchasePrice, -1);
    const sellingPrice = safeNumber(form.sellingPrice, -1);
    const stock = safeNumber(form.stock, 0);
    const minStock = safeNumber(form.minStock, 5);
    if (purchasePrice < 0 || sellingPrice < 0) {
      notify('error', 'ক্রয়মূল্য ও বিক্রয়মূল্য সঠিক সংখ্যায় লিখুন।');
      return;
    }
    const duplicate = data.products.some(
      (p) => p.sku.toLowerCase() === cleanSku.toLowerCase() && p.id !== editing?.id
    );
    if (duplicate) {
      notify('error', 'এই পণ্য আইডি (SKU) ইতোমধ্যে ব্যবহৃত হয়েছে।');
      return;
    }
    const sup = data.suppliers.find((s) => s.id === form.supplierId);
    const ts = new Date().toISOString();
    const record: Product = {
      id: editing?.id ?? generateId('prd'),
      sku: cleanSku,
      name: cleanName,
      barcode: form.barcode.trim() || undefined,
      categoryId: form.categoryId,
      subcategoryId: form.subcategoryId || undefined,
      purchasePrice,
      sellingPrice,
      openingStock: editing ? (editing.openingStock ?? editing.stock) : Math.max(0, stock),
      stock: editing ? editing.stock : Math.max(0, stock),
      minStock: Math.max(0, minStock),
      unit: form.unit || 'পিস',
      supplierId: sup?.id,
      supplierName: sup?.name,
      image: form.image || undefined,
      createdAt: editing?.createdAt ?? ts,
      updatedAt: ts,
    };
    await putWithSync(
      'products',
      record,
      editing ? 'update' : 'create',
      editing ? `পণ্য সম্পাদনা: ${cleanName}` : `নতুন পণ্য যোগ: ${cleanName} (স্টক: ${record.stock})`
    );
    notify('success', editing ? 'পণ্য আপডেট হয়েছে (পুরোনো বিক্রির মূল্য অপরিবর্তিত থাকবে)।' : 'নতুন পণ্য যোগ হয়েছে।');
    setModalOpen(false);
    await onRefresh();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await deleteWithSync('products', deleteTarget.id, `পণ্য মুছে ফেলা হয়েছে: ${deleteTarget.name}`);
    notify('success', 'পণ্যটি মুছে ফেলা হয়েছে।');
    setDeleteTarget(null);
    await onRefresh();
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjTarget) return;
    const delta = safeNumber(adjDelta, 0);
    if (delta === 0) {
      notify('error', 'স্টক পরিবর্তনের সংখ্যা লিখুন (যেমন +5 বা -2)।');
      return;
    }
    if (!adjReason.trim()) {
      notify('error', 'স্টক সমন্বয়ের কারণ লিখুন।');
      return;
    }
    await executeStockAdjustment(adjTarget.id, delta, adjReason.trim());
    notify('success', 'স্টক সমন্বয় সফল হয়েছে এবং অডিট লগে সংরক্ষিত হয়েছে।');
    setAdjTarget(null);
    setAdjDelta('');
    setAdjReason('');
    await onRefresh();
  };

  const handleExportCSV = () => {
    const headers = ['ID', 'নাম', 'বারকোড', 'ক্যাটাগরি', 'ক্রয়মূল্য', 'বিক্রয়মূল্য', 'স্টক', 'সতর্কতা সীমা', 'একক', 'সরবরাহকারী', 'তারিখ'];
    const rows = filtered.map((p) => [
      p.sku,
      p.name,
      p.barcode || '',
      catMap[p.categoryId]?.name || '',
      p.purchasePrice,
      p.sellingPrice,
      p.stock,
      p.minStock,
      p.unit,
      p.supplierName || '',
      formatDateDDMMYYYY(p.createdAt),
    ]);
    downloadCSV('al-khayer-products.csv', headers, rows);
    notify('success', 'পণ্য তালিকা CSV (Excel) ফাইল হিসেবে ডাউনলোড হয়েছে।');
  };

  const handleImportCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        notify('error', 'CSV ফাইলে কোনো পণ্যের ডেটা নেই।');
        return;
      }
      let added = 0;
      const defaultCatId = data.categories.find((c) => !c.isService)?.id ?? data.categories[0]?.id;
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i]);
        const [sku, name, barcode, catName, pPrice, sPrice, stock, minStock, unit] = cols;
        if (!name) continue;
        const matchedCat = data.categories.find((c) => c.name === catName)?.id ?? defaultCatId;
        const ts = new Date().toISOString();
        const prod: Product = {
          id: generateId('prd'),
          sku: sku || `IMP-${Date.now().toString(36).slice(-4)}-${i}`,
          name,
          barcode: barcode || undefined,
          categoryId: matchedCat,
          purchasePrice: Math.max(0, safeNumber(pPrice, 0)),
          sellingPrice: Math.max(0, safeNumber(sPrice, 0)),
          openingStock: Math.max(0, safeNumber(stock, 0)),
          stock: Math.max(0, safeNumber(stock, 0)),
          minStock: Math.max(0, safeNumber(minStock, 5)),
          unit: unit || 'পিস',
          createdAt: ts,
          updatedAt: ts,
        };
        await putWithSync('products', prod, 'create', `CSV ইমপোর্ট পণ্য: ${name}`);
        added++;
      }
      notify('success', `${added}টি পণ্য সফলভাবে ইমপোর্ট হয়েছে।`);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'CSV ইমপোর্ট ব্যর্থ হয়েছে।');
    } finally {
      if (csvRef.current) csvRef.current.value = '';
    }
  };

  const selectedCat = catMap[form.categoryId];

  const stockHistory = useMemo(() => {
    if (!historyTarget) return { entries: [], calcBalance: 0, purchased: 0, sold: 0, returned: 0, adjusted: 0 };
    const entries: Array<{ id: string; date: string; type: string; ref: string; delta: number; ts: string }> = [];
    const opening = historyTarget.openingStock ?? 0;
    let purchased = 0;
    let sold = 0;
    let returned = 0;
    let adjusted = 0;

    for (const p of data.purchases) {
      for (const it of p.items) {
        if (it.productId === historyTarget.id) {
          purchased += it.quantity;
          entries.push({ id: `${p.id}_${it.productId}`, date: p.date, type: 'ক্রয় (+)', ref: p.invoiceNo, delta: it.quantity, ts: p.createdAt });
        }
      }
    }
    for (const s of data.sales) {
      for (const it of s.items) {
        if (it.productId === historyTarget.id) {
          sold += it.quantity;
          entries.push({ id: `${s.id}_${it.productId}`, date: s.date, type: 'বিক্রি (-)', ref: s.receiptNo, delta: -it.quantity, ts: s.createdAt });
        }
      }
    }
    for (const r of data.returns) {
      for (const it of r.items) {
        if (it.productId === historyTarget.id) {
          returned += it.quantity;
          entries.push({ id: `${r.id}_${it.productId}`, date: r.date, type: 'রিটার্ন (+)', ref: r.receiptNo, delta: it.quantity, ts: r.createdAt });
        }
      }
    }
    for (const a of data.stockAdjustments) {
      if (a.productId === historyTarget.id) {
        adjusted += a.change;
        entries.push({ id: a.id, date: a.date, type: 'সমন্বয়', ref: a.reason, delta: a.change, ts: a.createdAt });
      }
    }
    entries.sort((a, b) => b.ts.localeCompare(a.ts));
    const calcBalance = opening + purchased - sold + returned + adjusted;
    return { entries, opening, calcBalance, purchased, sold, returned, adjusted };
  }, [historyTarget, data.purchases, data.sales, data.returns, data.stockAdjustments]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="পণ্য ব্যবস্থাপনা"
        subtitle={`মোট পণ্য: ${data.products.length} টি · দেখানো হচ্ছে: ${filtered.length} টি`}
        actions={
          <>
            <input ref={csvRef} type="file" accept=".csv" className="hidden" onChange={handleImportCSV} />
            <Button variant="secondary" size="sm" onClick={() => csvRef.current?.click()}>
              <Upload className="w-4 h-4" />
              <span>CSV ইমপোর্ট</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportCSV} disabled={filtered.length === 0}>
              <Download className="w-4 h-4" />
              <span>CSV / Excel</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openAdd}>
              <Plus className="w-4 h-4" />
              <span>নতুন পণ্য</span>
            </Button>
          </>
        }
      />

      {/* Filter Toolbar */}
      <div className="bg-white border border-[#E0E8E3] rounded-xl p-3.5 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5C6F64] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="নাম, আইডি বা বারকোড দিয়ে খুঁজুন..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className={`${inputCls} md:w-52`}>
          <option value="all">সব ক্যাটাগরি</option>
          {data.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)} className={`${inputCls} md:w-44`}>
          <option value="name">সাজান: নাম</option>
          <option value="stock_asc">স্টক: কম → বেশি</option>
          <option value="stock_desc">স্টক: বেশি → কম</option>
          <option value="price_asc">দাম: কম → বেশি</option>
          <option value="price_desc">দাম: বেশি → কম</option>
        </select>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1D3126] whitespace-nowrap cursor-pointer">
          <input
            type="checkbox"
            checked={onlyLowStock}
            onChange={(e) => setOnlyLowStock(e.target.checked)}
            className="w-4 h-4 accent-[#0F5132]"
          />
          <span>শুধু কম স্টক</span>
        </label>
      </div>

      {/* Product Table */}
      {data.products.length === 0 ? (
        <EmptyState
          title="এখনও কোনো পণ্য যোগ করা হয়নি"
          description="আপনার দোকানের প্রথম পণ্য যোগ করুন, অথবা দ্রুত দেখার জন্য নমুনা পণ্য লোড করুন।"
          action={
            <>
              <Button variant="secondary" onClick={onLoadSample}>
                নমুনা পণ্য লোড করুন
              </Button>
              <Button variant="primary" onClick={openAdd}>
                <Plus className="w-4 h-4" />
                <span>পণ্য যোগ করুন</span>
              </Button>
            </>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="কোনো পণ্য খুঁজে পাওয়া যায়নি" description="খোঁজার শব্দ বা ক্যাটাগরি ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন।" />
      ) : (
        <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3]">
                <tr className="text-left text-xs font-semibold text-[#3C5044]">
                  <th className="py-3 px-4">পণ্য</th>
                  <th className="py-3 px-3">আইডি</th>
                  <th className="py-3 px-3">ক্যাটাগরি</th>
                  <th className="py-3 px-3 text-right">ক্রয়মূল্য</th>
                  <th className="py-3 px-3 text-right">বিক্রয়মূল্য</th>
                  <th className="py-3 px-3 text-right">স্টক</th>
                  <th className="py-3 px-4 text-right">ব্যবস্থা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0]">
                {filtered.map((p) => {
                  const cat = catMap[p.categoryId];
                  const sub = cat?.subcategories.find((s) => s.id === p.subcategoryId);
                  const isLow = p.stock <= (p.minStock || data.settings.defaultLowStock);
                  return (
                    <tr key={p.id} className="hover:bg-[#F8FAF9]">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {p.image ? (
                            <img src={p.image} alt={p.name} className="w-9 h-9 rounded-lg object-cover border border-[#E0E8E3] shrink-0" />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-[#E8F3EC] text-[#0F5132] font-bold text-xs flex items-center justify-center shrink-0">
                              {p.name.slice(0, 1)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0F1F17] truncate max-w-[240px]">{p.name}</p>
                            <p className="text-xs text-[#5C6F64]">
                              {p.unit}
                              {p.barcode ? ` · বারকোড: ${p.barcode}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-[#4B5E53] whitespace-nowrap">{p.sku}</td>
                      <td className="py-3 px-3 text-xs text-[#3C5044] whitespace-nowrap">
                        {cat?.name || '—'}
                        {sub ? ` / ${sub.name}` : ''}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#4B5E53] whitespace-nowrap">
                        {formatMoney(p.purchasePrice, sym)}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums text-[#0F1F17] whitespace-nowrap">
                        {formatMoney(p.sellingPrice, sym)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        <span className={`font-semibold ${isLow ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}>
                          {p.stock} {p.unit}
                        </span>
                        {isLow && <span className="block text-[10px] text-[#B91C1C]">কম স্টক</span>}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setHistoryTarget(p)}
                            title="স্টক ইতিহাস"
                            className="p-1.5 rounded-lg text-[#0F5132] hover:bg-[#E8F3EC] cursor-pointer"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjTarget(p);
                              setAdjDelta('');
                              setAdjReason('');
                            }}
                            title="স্টক সমন্বয়"
                            className="p-1.5 rounded-lg text-[#0F5132] hover:bg-[#E8F3EC] cursor-pointer"
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            title="সম্পাদনা"
                            className="p-1.5 rounded-lg text-[#4B5E53] hover:bg-[#EEF3F0] cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            title="মুছে ফেলুন"
                            className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Product Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'পণ্য সম্পাদনা করুন' : 'নতুন পণ্য যোগ করুন'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={saveProduct} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="পণ্যের নাম" required>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className={inputCls}
                placeholder="যেমন: মেশক আম্বর আতর"
              />
            </Field>
            <Field label="পণ্য আইডি (SKU)" required>
              <input
                type="text"
                value={form.sku}
                onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                className={inputCls}
                placeholder="SNT-001"
              />
            </Field>
            <Field label="বারকোড (ঐচ্ছিক)">
              <input
                type="text"
                value={form.barcode}
                onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                className={inputCls}
                placeholder="স্ক্যান বা লিখুন"
              />
            </Field>
            <Field label="ক্যাটাগরি" required>
              <select
                value={form.categoryId}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value, subcategoryId: '' }))}
                className={inputCls}
              >
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="সাবক্যাটাগরি">
              <select
                value={form.subcategoryId}
                onChange={(e) => setForm((f) => ({ ...f, subcategoryId: e.target.value }))}
                className={inputCls}
              >
                <option value="">-- কোনোটি নয় --</option>
                {(selectedCat?.subcategories || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="একক" required>
              <select
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                className={inputCls}
              >
                {PRODUCT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="ক্রয়মূল্য (৳)" required>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.purchasePrice}
                onChange={(e) => setForm((f) => ({ ...f, purchasePrice: e.target.value }))}
                className={inputCls}
                placeholder="0"
              />
            </Field>
            <Field label="বিক্রয়মূল্য (৳)" required>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.sellingPrice}
                onChange={(e) => setForm((f) => ({ ...f, sellingPrice: e.target.value }))}
                className={inputCls}
                placeholder="0"
              />
            </Field>
            {!editing && (
              <Field label="প্রারম্ভিক স্টক">
                <input
                  type="number"
                  min="0"
                  value={form.stock}
                  onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
                  className={inputCls}
                />
              </Field>
            )}
            <Field label="কম স্টক সতর্কতা সীমা">
              <input
                type="number"
                min="0"
                value={form.minStock}
                onChange={(e) => setForm((f) => ({ ...f, minStock: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="সরবরাহকারী">
              <select
                value={form.supplierId}
                onChange={(e) => setForm((f) => ({ ...f, supplierId: e.target.value }))}
                className={inputCls}
              >
                <option value="">-- নির্বাচন করুন --</option>
                {data.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="পণ্যের ছবি (ঐচ্ছিক)">
              <div className="flex items-center gap-3">
                <input type="file" accept="image/*" onChange={handleImageUpload} className="text-xs text-[#4B5E53]" />
                {form.image && (
                  <img src={form.image} alt="প্রিভিউ" className="w-10 h-10 rounded object-cover border border-[#E0E8E3]" />
                )}
              </div>
            </Field>
          </div>
          {editing && (
            <p className="text-xs text-[#5C6F64]">
              নোট: স্টক পরিবর্তন করতে স্টক সমন্বয় (স্লাইডার) বোতাম বা ক্রয় মডিউল ব্যবহার করুন। বিক্রয়মূল্য বদলালেও পুরোনো বিক্রির ইতিহাস অপরিবর্তিত থাকবে।
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              সংরক্ষণ করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Stock Adjustment Modal */}
      <Modal
        open={!!adjTarget}
        title={`স্টক সমন্বয় — ${adjTarget?.name || ''}`}
        onClose={() => setAdjTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdjustStock} className="space-y-4">
          <p className="text-sm text-[#3C5044]">
            বর্তমান স্টক: <strong className="tabular-nums">{adjTarget?.stock} {adjTarget?.unit}</strong>
          </p>
          <Field label="পরিবর্তনের পরিমাণ" required hint="বাড়াতে ধনাত্মক সংখ্যা (যেমন 10), কমাতে ঋণাত্মক সংখ্যা (যেমন -2) লিখুন">
            <input
              type="number"
              value={adjDelta}
              onChange={(e) => setAdjDelta(e.target.value)}
              className={inputCls}
              placeholder="যেমন: 5 বা -2"
            />
          </Field>
          <Field label="সমন্বয়ের কারণ" required>
            <input
              type="text"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              className={inputCls}
              placeholder="যেমন: নষ্ট পণ্য, গণনা সংশোধন, উপহার"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAdjTarget(null)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              সমন্বয় নিশ্চিত করুন
            </Button>
          </div>
        </form>
      </Modal>

      {/* Stock History Modal */}
      <Modal
        open={!!historyTarget}
        title={`স্টক ইতিহাস — ${historyTarget?.name || ''}`}
        onClose={() => setHistoryTarget(null)}
        maxWidth="max-w-2xl"
      >
        {historyTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="bg-[#F6F9F7] border border-[#E6ECE8] rounded-lg p-2.5">
                <span className="text-[#5C6F64] block">প্রাথমিক স্টক</span>
                <span className="font-bold text-[#0F1F17] tabular-nums">{stockHistory.opening} {historyTarget.unit}</span>
              </div>
              <div className="bg-[#F6F9F7] border border-[#E6ECE8] rounded-lg p-2.5">
                <span className="text-[#5C6F64] block">মোট ক্রয় (+)</span>
                <span className="font-bold text-[#15803D] tabular-nums">+{stockHistory.purchased}</span>
              </div>
              <div className="bg-[#F6F9F7] border border-[#E6ECE8] rounded-lg p-2.5">
                <span className="text-[#5C6F64] block">মোট বিক্রি (-)</span>
                <span className="font-bold text-[#B91C1C] tabular-nums">-{stockHistory.sold}</span>
              </div>
              <div className="bg-[#F6F9F7] border border-[#E6ECE8] rounded-lg p-2.5">
                <span className="text-[#5C6F64] block">রিটার্ন (+)</span>
                <span className="font-bold text-[#0F5132] tabular-nums">+{stockHistory.returned}</span>
              </div>
              <div className="bg-[#F6F9F7] border border-[#E6ECE8] rounded-lg p-2.5">
                <span className="text-[#5C6F64] block">সমন্বয়</span>
                <span className="font-bold text-[#0F1F17] tabular-nums">{stockHistory.adjusted >= 0 ? `+${stockHistory.adjusted}` : stockHistory.adjusted}</span>
              </div>
              <div className="bg-[#0F5132] text-white rounded-lg p-2.5">
                <span className="text-white/80 block">বর্তমান স্টক</span>
                <span className="font-bold tabular-nums">{historyTarget.stock} {historyTarget.unit}</span>
              </div>
            </div>

            {stockHistory.entries.length === 0 ? (
              <p className="text-sm text-[#5C6F64] text-center py-6">এই পণ্যের কোনো স্টক মুভমেন্ট রেকর্ড নেই।</p>
            ) : (
              <div className="border border-[#E0E8E3] rounded-lg overflow-hidden max-h-[300px] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-[#3C5044] sticky top-0">
                    <tr className="text-left">
                      <th className="py-2 px-3">তারিখ</th>
                      <th className="py-2 px-3">ধরন</th>
                      <th className="py-2 px-3">রসিদ / কারণ</th>
                      <th className="py-2 px-3 text-right">পরিবর্তন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F0]">
                    {stockHistory.entries.map((en) => (
                      <tr key={en.id}>
                        <td className="py-2 px-3 tabular-nums text-[#5C6F64] whitespace-nowrap">{formatDateDDMMYYYY(en.date)}</td>
                        <td className="py-2 px-3 font-medium text-[#0F1F17] whitespace-nowrap">{en.type}</td>
                        <td className="py-2 px-3 text-[#4B5E53]">{en.ref}</td>
                        <td className={`py-2 px-3 text-right font-bold tabular-nums ${en.delta >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                          {en.delta >= 0 ? `+${en.delta}` : en.delta}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="পণ্য মুছে ফেলুন"
        message={`আপনি কি "${deleteTarget?.name}" পণ্যটি তালিকা থেকে মুছে ফেলতে নিশ্চিত? পুরোনো বিক্রির রসিদে এর তথ্য অক্ষুণ্ণ থাকবে।`}
        confirmLabel="হ্যাঁ, মুছে ফেলুন"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
