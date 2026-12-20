import React, { useState } from 'react';
import { Save, KeyRound, Trash2, Database, Cloud } from 'lucide-react';
import type { AllAppData } from '../db/database';
import { clearAllBusinessData, getAdminAuth, saveAdminAuth, saveSettings } from '../db/database';
import {
  firebaseChangePassword,
  getCurrentFirebaseUser,
  getFirebaseProjectId,
  isFirebaseConfigured,
} from '../services/firebaseClient';
import type { PaperSize, ShopSettings } from '../types';
import { generateSalt, hashPassword, verifyPassword } from '../utils/crypto';
import { formatDateTimeDhaka, readImageAsDataURL, safeNumber } from '../utils/format';
import { Button, ConfirmDialog, Field, inputCls, PWAInstallButton, SectionHeader } from '../components/UI';

export const Settings: React.FC<{
  data: AllAppData;
  onRefresh: () => Promise<void>;
  onLoadSample: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, onRefresh, onLoadSample, notify }) => {
  const [form, setForm] = useState<ShopSettings>(data.settings);
  const [saving, setSaving] = useState(false);

  // Change password state
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [resetOpen, setResetOpen] = useState(false);

  React.useEffect(() => {
    setForm(data.settings);
  }, [data.settings]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageAsDataURL(file, 240);
      setForm((f) => ({ ...f, logo: dataUrl }));
      notify('info', 'লোগো লোড হয়েছে — সংরক্ষণ বোতামে ক্লিক করুন।');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'লোগো আপলোড ব্যর্থ হয়েছে।');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.shopName.trim()) {
      notify('error', 'দোকানের নাম লিখুন।');
      return;
    }
    setSaving(true);
    try {
      await saveSettings({
        ...form,
        shopName: form.shopName.trim(),
        defaultLowStock: Math.max(0, safeNumber(form.defaultLowStock, 5)),
      });
      notify('success', 'দোকানের সেটিংস সফলভাবে সংরক্ষিত হয়েছে।');
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const fbUser = getCurrentFirebaseUser();
  const fbConfigured = isFirebaseConfigured();
  const fbProjectId = getFirebaseProjectId();

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const minLen = fbUser ? 6 : 4;
    if (newPass.length < minLen) {
      notify('error', `নতুন পাসওয়ার্ড কমপক্ষে ${minLen} অক্ষরের হতে হবে।`);
      return;
    }
    if (newPass !== confirmPass) {
      notify('error', 'নতুন পাসওয়ার্ড দুইটি এক হয়নি।');
      return;
    }

    if (fbUser) {
      try {
        await firebaseChangePassword(oldPass, newPass);
        setOldPass('');
        setNewPass('');
        setConfirmPass('');
        notify('success', 'Firebase ক্লাউড অ্যাকাউন্টের পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে।');
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Firebase পাসওয়ার্ড পরিবর্তন ব্যর্থ হয়েছে।');
      }
      return;
    }

    const admin = await getAdminAuth();
    if (!admin) {
      notify('error', 'অ্যাডমিন অ্যাকাউন্ট পাওয়া যায়নি।');
      return;
    }
    const ok = await verifyPassword(oldPass, admin.salt, admin.passwordHash);
    if (!ok) {
      notify('error', 'বর্তমান পাসওয়ার্ড সঠিক নয়।');
      return;
    }
    const salt = generateSalt();
    const passwordHash = await hashPassword(newPass, salt);
    await saveAdminAuth({
      ...admin,
      salt,
      passwordHash,
      updatedAt: new Date().toISOString(),
    });
    setOldPass('');
    setNewPass('');
    setConfirmPass('');
    notify('success', 'লোকাল অ্যাডমিন পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে।');
    await onRefresh();
  };

  const handleFactoryReset = async () => {
    await clearAllBusinessData();
    setResetOpen(false);
    notify('warning', 'সব ব্যবসায়িক ডেটা মুছে প্রাথমিক অবস্থায় ফিরিয়ে আনা হয়েছে।');
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="সেটিংস ও নিরাপত্তা"
        subtitle="দোকানের তথ্য, রসিদ পেপার সাইজ, পাসওয়ার্ড পরিবর্তন ও অডিট লগ"
        actions={<PWAInstallButton />}
      />

      {/* Shop Settings Form */}
      <form onSubmit={handleSaveSettings} className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-5">
        <h3 className="text-base font-bold text-[#0F1F17] border-b border-[#EEF3F0] pb-2.5">দোকান ও রসিদ কনফিগারেশন</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="দোকানের নাম" required>
            <input
              type="text"
              value={form.shopName}
              onChange={(e) => setForm((f) => ({ ...f, shopName: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="সাবটাইটেল">
            <input
              type="text"
              value={form.subtitle}
              onChange={(e) => setForm((f) => ({ ...f, subtitle: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="ঠিকানা">
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="মোবাইল নম্বর">
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="রসিদের নিচের বার্তা (Footer)">
            <input
              type="text"
              value={form.receiptFooter}
              onChange={(e) => setForm((f) => ({ ...f, receiptFooter: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="মুদ্রার চিহ্ন">
            <input
              type="text"
              value={form.currencySymbol}
              onChange={(e) => setForm((f) => ({ ...f, currencySymbol: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <Field label="ডিফল্ট কম স্টক সতর্কতা সীমা">
            <input
              type="number"
              min="0"
              value={form.defaultLowStock}
              onChange={(e) => setForm((f) => ({ ...f, defaultLowStock: safeNumber(e.target.value, 5) }))}
              className={inputCls}
            />
          </Field>
          <Field label="ডিফল্ট রসিদ পেপার সাইজ">
            <select
              value={form.paperSize}
              onChange={(e) => setForm((f) => ({ ...f, paperSize: e.target.value as PaperSize }))}
              className={inputCls}
            >
              <option value="58mm">58mm থার্মাল প্রিন্টার</option>
              <option value="80mm">80mm থার্মাল প্রিন্টার</option>
              <option value="A4">A4 সাধারণ প্রিন্টার</option>
            </select>
          </Field>
          <Field label="দোকানের লোগো আপলোড (ঐচ্ছিক)">
            <div className="flex items-center gap-3">
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="text-xs text-[#4B5E53]" />
              {form.logo && (
                <img src={form.logo} alt="লোগো" className="w-10 h-10 rounded object-contain border border-[#E0E8E3]" />
              )}
            </div>
          </Field>
        </div>

        <label className="flex items-start gap-2.5 text-sm text-[#1D3126] cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={form.allowStockOverride}
            onChange={(e) => setForm((f) => ({ ...f, allowStockOverride: e.target.checked }))}
            className="w-4 h-4 mt-0.5 accent-[#0F5132]"
          />
          <span>
            স্টকের চেয়ে বেশি বিক্রির অনুমোদন (Stock Override)
            <span className="block text-xs text-[#5C6F64]">
              বন্ধ রাখলে পর্যাপ্ত স্টক ছাড়া POS বিক্রি প্রতিরোধ করা হবে (প্রস্তাবিত)।
            </span>
          </span>
        </label>

        <div className="flex justify-end pt-2">
          <Button type="submit" variant="primary" disabled={saving}>
            <Save className="w-4 h-4" />
            <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সেটিংস সংরক্ষণ করুন'}</span>
          </Button>
        </div>
      </form>

      {/* Change Admin Password */}
      <form onSubmit={handleChangePassword} className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF3F0] pb-2.5">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#0F5132]" />
            <h3 className="text-base font-bold text-[#0F1F17]">অ্যাডমিন পাসওয়ার্ড পরিবর্তন</h3>
          </div>
          <span className="text-xs text-[#5C6F64]">
            {fbUser ? `Firebase অ্যাকাউন্ট: ${fbUser.email}` : 'লোকাল অফলাইন অ্যাডমিন অ্যাকাউন্ট'}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field label="বর্তমান পাসওয়ার্ড" required>
            <input type="password" value={oldPass} onChange={(e) => setOldPass(e.target.value)} className={inputCls} />
          </Field>
          <Field label="নতুন পাসওয়ার্ড" required>
            <input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} className={inputCls} />
          </Field>
          <Field label="নতুন পাসওয়ার্ড নিশ্চিত করুন" required>
            <input type="password" value={confirmPass} onChange={(e) => setConfirmPass(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="secondary">
            পাসওয়ার্ড আপডেট করুন
          </Button>
        </div>
      </form>

      {/* Firebase Spark Free Plan Status */}
      <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-2.5">
        <div className="flex items-center gap-2">
          <Cloud className={`w-5 h-5 ${fbConfigured ? 'text-[#0F5132]' : 'text-[#64748B]'}`} />
          <h3 className="text-base font-bold text-[#0F1F17]">Firebase Spark (ফ্রি প্ল্যান) ক্লাউড অবস্থা</h3>
        </div>
        {fbConfigured ? (
          <div className="text-xs text-[#2F4338] space-y-1">
            <p>
              কনফিগারেশন: <strong className="text-[#15803D]">সংযুক্ত</strong> (Project ID: <span className="font-mono">{fbProjectId}</span>)
            </p>
            <p>
              অ্যাকাউন্ট অবস্থা:{' '}
              <strong>{fbUser ? `লগইন করা আছে (${fbUser.email})` : 'লগআউট — ক্লাউড সিঙ্কের জন্য Firebase Email/Password দিয়ে লগইন করুন'}</strong>
            </p>
          </div>
        ) : (
          <p className="text-xs text-[#4B5E53]">
            বর্তমানে Firebase কনফিগারেশন (`.env` এর `VITE_FIREBASE_*`) যুক্ত করা নেই, তাই সব ডেটা নিরাপদে এই ডিভাইসের IndexedDB-তে সংরক্ষিত হচ্ছে। বিনামূল্যে Spark প্ল্যানে ক্লাউড সিঙ্ক চালু করার পূর্ণ বাংলা নির্দেশিকা প্রজেক্টের `README.md` ফাইলে রয়েছে।
          </p>
        )}
      </div>

      {/* Data Tools & Danger Zone */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-[#0F5132]" />
            <h3 className="text-base font-bold text-[#0F1F17]">নমুনা পণ্য লোড</h3>
          </div>
          <p className="text-xs text-[#4B5E53]">
            অ্যাপটি পরীক্ষা করার জন্য সুন্নতি সামগ্রী, স্টেশনারি ও কম্পিউটার সামগ্রীর ৮টি নমুনা পণ্য যুক্ত করতে পারেন।
          </p>
          <Button variant="secondary" size="sm" onClick={onLoadSample}>
            নমুনা পণ্য লোড করুন
          </Button>
        </div>

        <div className="bg-white border border-[#F2C3C3] rounded-xl p-5 space-y-3">
          <h3 className="text-base font-bold text-[#991B1B]">সব ব্যবসায়িক ডেটা মুছে ফেলুন</h3>
          <p className="text-xs text-[#7A1818]">
            এটি সব পণ্য, বিক্রি, ক্রয়, কাস্টমার ও খরচ মুছে ফেলবে। অবশ্যই আগে JSON ব্যাকআপ নিন।
          </p>
          <Button variant="danger" size="sm" onClick={() => setResetOpen(true)}>
            <Trash2 className="w-4 h-4" />
            <span>ফ্যাক্টরি রিসেট</span>
          </Button>
        </div>
      </div>

      {/* Audit Log */}
      <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6ECE8]">
          <h3 className="text-base font-bold text-[#0F1F17]">গুরুত্বপূর্ণ পরিবর্তনের অডিট লগ ({data.auditLogs.length})</h3>
        </div>
        {data.auditLogs.length === 0 ? (
          <p className="p-6 text-sm text-center text-[#5C6F64]">কোনো অডিট লগ নেই।</p>
        ) : (
          <div className="overflow-x-auto max-h-[300px]">
            <table className="w-full text-xs">
              <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-[#3C5044] sticky top-0">
                <tr className="text-left">
                  <th className="py-2.5 px-4">সময়</th>
                  <th className="py-2.5 px-3">ব্যবহারকারী</th>
                  <th className="py-2.5 px-3">বিভাগ</th>
                  <th className="py-2.5 px-4">বিবরণ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0]">
                {data.auditLogs.slice(0, 60).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-4 tabular-nums text-[#5C6F64] whitespace-nowrap">
                      {formatDateTimeDhaka(log.timestamp)}
                    </td>
                    <td className="py-2 px-3 font-medium text-[#0F1F17] whitespace-nowrap">{log.actor}</td>
                    <td className="py-2 px-3 text-[#0F5132] whitespace-nowrap">{log.entity}</td>
                    <td className="py-2 px-4 text-[#2F4338]">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="সব ডেটা মুছে ফেলার চূড়ান্ত সতর্কতা"
        message="আপনি কি নিশ্চিতভাবে সব পণ্য, বিক্রি, ক্রয়, কাস্টমার ও খরচ স্থায়ীভাবে মুছে ফেলতে চান? এটি আর ফিরিয়ে আনা যাবে না।"
        confirmLabel="হ্যাঁ, সব মুছে ফেলুন"
        onConfirm={handleFactoryReset}
        onCancel={() => setResetOpen(false)}
      />
    </div>
  );
};
