import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, ArrowRightLeft } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { deleteWithSync, moveProductCategory, putWithSync } from '../db/database';
import type { Category } from '../types';
import { formatMoney, generateId } from '../utils/format';
import { Button, ConfirmDialog, EmptyState, Field, inputCls, Modal, SectionHeader } from '../components/UI';

export const Categories: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, notify }) => {
  const sym = data.settings.currencySymbol || '৳';
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isService, setIsService] = useState(false);
  const [subNameMap, setSubNameMap] = useState<Record<string, string>>({});
  const [editingSub, setEditingSub] = useState<{ catId: string; subId: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);

  // Move product state
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveProductId, setMoveProductId] = useState('');
  const [moveCatId, setMoveCatId] = useState('');
  const [moveSubId, setMoveSubId] = useState('');

  const categoryStats = useMemo(() => {
    const map: Record<string, { productCount: number; sales: number; profit: number }> = {};
    for (const c of data.categories) {
      map[c.id] = { productCount: 0, sales: 0, profit: 0 };
    }
    for (const p of data.products) {
      if (map[p.categoryId]) map[p.categoryId].productCount++;
    }
    for (const s of data.sales) {
      for (const it of s.items) {
        const ret = it.returnedQuantity ?? 0;
        const netQty = Math.max(0, it.quantity - ret);
        if (!map[it.categoryId]) {
          map[it.categoryId] = { productCount: 0, sales: 0, profit: 0 };
        }
        const netSale = netQty * it.sellingPriceSnapshot;
        const netCost = netQty * it.purchasePriceSnapshot;
        map[it.categoryId].sales += netSale;
        map[it.categoryId].profit += netSale - netCost;
      }
    }
    return map;
  }, [data.categories, data.products, data.sales]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setIsService(false);
    setModalOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description || '');
    setIsService(!!cat.isService);
    setModalOpen(true);
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) {
      notify('error', 'ক্যাটাগরির নাম লিখুন।');
      return;
    }
    const ts = new Date().toISOString();
    const record: Category = editing
      ? { ...editing, name: clean, description: description.trim(), isService, updatedAt: ts }
      : {
          id: generateId('cat'),
          name: clean,
          description: description.trim(),
          isService,
          subcategories: [],
          createdAt: ts,
          updatedAt: ts,
        };
    await putWithSync('categories', record, editing ? 'update' : 'create', `ক্যাটাগরি সংরক্ষণ: ${clean}`);
    notify('success', editing ? 'ক্যাটাগরি আপডেট হয়েছে।' : 'নতুন ক্যাটাগরি যোগ হয়েছে।');
    setModalOpen(false);
    await onRefresh();
  };

  const addSubcategory = async (cat: Category) => {
    const subName = (subNameMap[cat.id] || '').trim();
    if (!subName) return;
    if (cat.subcategories.some((s) => s.name === subName)) {
      notify('warning', 'এই সাবক্যাটাগরি ইতোমধ্যে রয়েছে।');
      return;
    }
    const updated: Category = {
      ...cat,
      subcategories: [...cat.subcategories, { id: generateId('sub'), name: subName }],
      updatedAt: new Date().toISOString(),
    };
    await putWithSync('categories', updated, 'update', `সাবক্যাটাগরি যোগ: ${cat.name} → ${subName}`);
    setSubNameMap((prev) => ({ ...prev, [cat.id]: '' }));
    notify('success', 'সাবক্যাটাগরি যুক্ত হয়েছে।');
    await onRefresh();
  };

  const removeSubcategory = async (cat: Category, subId: string) => {
    const used = data.products.some((p) => p.subcategoryId === subId);
    if (used) {
      notify('error', 'এই সাবক্যাটাগরিতে পণ্য থাকায় মুছে ফেলা যাবে না।');
      return;
    }
    const updated: Category = {
      ...cat,
      subcategories: cat.subcategories.filter((s) => s.id !== subId),
      updatedAt: new Date().toISOString(),
    };
    await putWithSync('categories', updated, 'update', `সাবক্যাটাগরি অপসারণ: ${cat.name}`);
    notify('success', 'সাবক্যাটাগরি মুছে ফেলা হয়েছে।');
    await onRefresh();
  };

  const saveEditSubcategory = async (cat: Category) => {
    if (!editingSub || editingSub.catId !== cat.id) return;
    const clean = editingSub.name.trim();
    if (!clean) {
      notify('error', 'সাবক্যাটাগরির নাম লিখুন।');
      return;
    }
    const updated: Category = {
      ...cat,
      subcategories: cat.subcategories.map((s) =>
        s.id === editingSub.subId ? { ...s, name: clean } : s
      ),
      updatedAt: new Date().toISOString(),
    };
    await putWithSync('categories', updated, 'update', `সাবক্যাটাগরি সম্পাদনা: ${cat.name} → ${clean}`);
    setEditingSub(null);
    notify('success', 'সাবক্যাটাগরির নাম আপডেট হয়েছে।');
    await onRefresh();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const count = data.products.filter((p) => p.categoryId === deleteTarget.id).length;
    if (count > 0) {
      notify('error', `এই ক্যাটাগরিতে ${count}টি পণ্য আছে। আগে পণ্যগুলো অন্য ক্যাটাগরিতে সরান।`);
      setDeleteTarget(null);
      return;
    }
    await deleteWithSync('categories', deleteTarget.id, `ক্যাটাগরি মুছে ফেলা হয়েছে: ${deleteTarget.name}`);
    notify('success', 'ক্যাটাগরি নিরাপদে মুছে ফেলা হয়েছে।');
    setDeleteTarget(null);
    await onRefresh();
  };

  const handleMoveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveProductId || !moveCatId) {
      notify('error', 'পণ্য ও নতুন ক্যাটাগরি নির্বাচন করুন।');
      return;
    }
    await moveProductCategory(moveProductId, moveCatId, moveSubId || undefined);
    notify('success', 'পণ্যটি নতুন ক্যাটাগরিতে স্থানান্তর করা হয়েছে।');
    setMoveOpen(false);
    setMoveProductId('');
    setMoveSubId('');
    await onRefresh();
  };

  const targetMoveCategory = data.categories.find((c) => c.id === moveCatId);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="ক্যাটাগরি ও সাবক্যাটাগরি"
        subtitle="পণ্যের ধরন সাজান এবং ক্যাটাগরি ভিত্তিক বিক্রি ও লাভ দেখুন"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setMoveCatId(data.categories[0]?.id || '');
                setMoveOpen(true);
              }}
              disabled={data.products.length === 0}
            >
              <ArrowRightLeft className="w-4 h-4" />
              <span>পণ্য স্থানান্তর</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="w-4 h-4" />
              <span>নতুন ক্যাটাগরি</span>
            </Button>
          </>
        }
      />

      {data.categories.length === 0 ? (
        <EmptyState
          title="কোনো ক্যাটাগরি নেই"
          description="প্রথমে আপনার দোকানের জন্য একটি ক্যাটাগরি তৈরি করুন।"
          action={
            <Button variant="primary" onClick={openCreate}>
              নতুন ক্যাটাগরি তৈরি করুন
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.categories.map((cat) => {
            const st = categoryStats[cat.id] ?? { productCount: 0, sales: 0, profit: 0 };
            return (
              <div key={cat.id} className="bg-white border border-[#E0E8E3] rounded-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[#0F1F17]">{cat.name}</h3>
                      <p className="text-xs text-[#5C6F64] mt-0.5">
                        {cat.isService ? 'সার্ভিস ক্যাটাগরি' : 'পণ্য ক্যাটাগরি'}
                        {cat.description ? ` · ${cat.description}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(cat)}
                        aria-label="সম্পাদনা"
                        className="p-1.5 rounded-lg text-[#4B5E53] hover:bg-[#EEF3F0] cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(cat)}
                        aria-label="মুছে ফেলুন"
                        className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Category Stats */}
                  <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#EEF3F0] text-xs">
                    <div>
                      <span className="text-[#5C6F64] block">মোট পণ্য</span>
                      <span className="font-semibold text-[#0F1F17] tabular-nums">{st.productCount} টি</span>
                    </div>
                    <div>
                      <span className="text-[#5C6F64] block">মোট বিক্রি</span>
                      <span className="font-semibold text-[#0F1F17] tabular-nums">{formatMoney(st.sales, sym)}</span>
                    </div>
                    <div>
                      <span className="text-[#5C6F64] block">মোট লাভ</span>
                      <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(st.profit, sym)}</span>
                    </div>
                  </div>

                  {/* Subcategories */}
                  <div className="mt-4 pt-3 border-t border-[#EEF3F0]">
                    <p className="text-xs font-medium text-[#4B5E53] mb-2">
                      সাবক্যাটাগরি ({cat.subcategories.length} টি)
                    </p>
                    {cat.subcategories.length === 0 ? (
                      <p className="text-xs text-[#7E9085]">কোনো সাবক্যাটাগরি যুক্ত করা হয়নি।</p>
                    ) : (
                      <div className="flex flex-wrap gap-x-3 gap-y-2 text-xs text-[#1D3126]">
                        {cat.subcategories.map((sub) =>
                          editingSub && editingSub.catId === cat.id && editingSub.subId === sub.id ? (
                            <span key={sub.id} className="inline-flex items-center gap-1">
                              <input
                                type="text"
                                value={editingSub.name}
                                onChange={(e) => setEditingSub({ ...editingSub, name: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    saveEditSubcategory(cat);
                                  } else if (e.key === 'Escape') {
                                    setEditingSub(null);
                                  }
                                }}
                                className="border border-[#0F5132] rounded px-1.5 py-0.5 text-xs w-28"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => saveEditSubcategory(cat)}
                                className="text-[#15803D] font-semibold cursor-pointer"
                              >
                                ঠিক
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingSub(null)}
                                className="text-[#5C6F64] cursor-pointer"
                              >
                                বাতিল
                              </button>
                            </span>
                          ) : (
                            <span key={sub.id} className="inline-flex items-center gap-1 border-b border-dotted border-[#B8C7BD] pb-0.5">
                              <span>{sub.name}</span>
                              <button
                                type="button"
                                onClick={() => setEditingSub({ catId: cat.id, subId: sub.id, name: sub.name })}
                                aria-label={`${sub.name} সম্পাদনা`}
                                title="নাম পরিবর্তন"
                                className="text-[#6B8073] hover:text-[#0F5132] cursor-pointer ml-0.5"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSubcategory(cat, sub.id)}
                                aria-label={`${sub.name} মুছুন`}
                                className="text-[#9CAEA3] hover:text-[#B91C1C] cursor-pointer"
                              >
                                ×
                              </button>
                            </span>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Add Subcategory inline */}
                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="text"
                    value={subNameMap[cat.id] || ''}
                    onChange={(e) => setSubNameMap((p) => ({ ...p, [cat.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addSubcategory(cat);
                      }
                    }}
                    placeholder="নতুন সাবক্যাটাগরির নাম"
                    className={`${inputCls} !min-h-[36px] text-xs`}
                  />
                  <Button variant="secondary" size="sm" onClick={() => addSubcategory(cat)}>
                    যোগ করুন
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add/Edit Category Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'ক্যাটাগরি সম্পাদনা' : 'নতুন ক্যাটাগরি যোগ করুন'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={saveCategory} className="space-y-4">
          <Field label="ক্যাটাগরির নাম" required>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
              placeholder="যেমন: ইসলামিক বই"
              autoFocus
            />
          </Field>
          <Field label="সংক্ষিপ্ত বিবরণ">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputCls}
              placeholder="ঐচ্ছিক বিবরণ"
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-[#1D3126] cursor-pointer">
            <input
              type="checkbox"
              checked={isService}
              onChange={(e) => setIsService(e.target.checked)}
              className="w-4 h-4 accent-[#0F5132]"
            />
            <span>এটি একটি সার্ভিস ক্যাটাগরি</span>
          </label>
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

      {/* Move Product Modal */}
      <Modal open={moveOpen} title="পণ্য অন্য ক্যাটাগরিতে স্থানান্তর" onClose={() => setMoveOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleMoveProduct} className="space-y-4">
          <Field label="পণ্য নির্বাচন করুন" required>
            <select value={moveProductId} onChange={(e) => setMoveProductId(e.target.value)} className={inputCls}>
              <option value="">-- পণ্য বাছাই করুন --</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </Field>
          <Field label="নতুন ক্যাটাগরি" required>
            <select
              value={moveCatId}
              onChange={(e) => {
                setMoveCatId(e.target.value);
                setMoveSubId('');
              }}
              className={inputCls}
            >
              {data.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          {targetMoveCategory && targetMoveCategory.subcategories.length > 0 && (
            <Field label="সাবক্যাটাগরি">
              <select value={moveSubId} onChange={(e) => setMoveSubId(e.target.value)} className={inputCls}>
                <option value="">-- কোনোটি নয় --</option>
                {targetMoveCategory.subcategories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMoveOpen(false)}>
              বাতিল
            </Button>
            <Button type="submit" variant="primary">
              স্থানান্তর করুন
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="ক্যাটাগরি মুছে ফেলুন"
        message={`আপনি কি "${deleteTarget?.name}" ক্যাটাগরিটি মুছে ফেলতে নিশ্চিত? কোনো পণ্য যুক্ত থাকলে মুছে ফেলা হবে না।`}
        confirmLabel="হ্যাঁ, মুছে ফেলুন"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
