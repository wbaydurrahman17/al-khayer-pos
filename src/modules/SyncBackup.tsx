import React, { useEffect, useRef, useState } from 'react';
import {
  Wifi,
  WifiOff,
  Cloud,
  CloudOff,
  Download,
  Upload,
  RefreshCw,
  Trash2,
  Database,
  AlertCircle,
  CheckCircle2,
  History,
} from 'lucide-react';
import type { AllAppData } from '../db/database';
import {
  createBackupSnapshot,
  deleteSyncQueueItem,
  getAutoLocalBackups,
  restoreBackupSnapshot,
  retrySyncQueueItem,
  saveAutoLocalBackup,
  syncAllPendingWithCloud,
} from '../db/database';
import {
  getCurrentFirebaseUser,
  getFirebaseProjectId,
  isFirebaseConfigured,
} from '../services/firebaseClient';
import type { AutoBackupRecord, BackupSnapshot, SyncRunResult } from '../types';
import { downloadCSV, formatDateDDMMYYYY, formatDateTimeDhaka } from '../utils/format';
import { Button, ConfirmDialog, SectionHeader } from '../components/UI';

export const SyncBackup: React.FC<{
  data: AllAppData;
  isOnline: boolean;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'warning' | 'info', text: string) => void;
}> = ({ data, isOnline, onRefresh, notify }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [pendingSnapshot, setPendingSnapshot] = useState<BackupSnapshot | null>(null);
  const [autoBackups, setAutoBackups] = useState<AutoBackupRecord[]>([]);
  const [lastSyncResult, setLastSyncResult] = useState<SyncRunResult | null>(null);
  const [busy, setBusy] = useState(false);

  const fbConfigured = isFirebaseConfigured();
  const fbUser = getCurrentFirebaseUser();
  const projectId = getFirebaseProjectId();
  const pendingOps = data.syncQueue.filter((q) => q.status !== 'synced');

  useEffect(() => {
    getAutoLocalBackups().then(setAutoBackups).catch(() => {});
  }, [data.settings.lastBackupAt]);

  const downloadSnapshotJson = (snap: BackupSnapshot, label = 'al-khayer-backup') => {
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${label}-${snap.exportedAt.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadBackup = async () => {
    setBusy(true);
    try {
      const snap = await createBackupSnapshot();
      downloadSnapshotJson(snap);
      notify('success', 'সম্পূর্ণ ডেটাবেসের JSON ব্যাকআপ ডাউনলোড হয়েছে।');
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'ব্যাকআপ তৈরিতে সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleRunAutoBackupNow = async () => {
    setBusy(true);
    try {
      await saveAutoLocalBackup();
      const list = await getAutoLocalBackups();
      setAutoBackups(list);
      notify('success', 'আজকের অটো লোকাল ব্যাকআপ স্ন্যাপশট সংরক্ষিত হয়েছে।');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupSnapshot;
      if (!parsed.data || typeof parsed.data !== 'object') {
        throw new Error('ফাইলটি সঠিক ব্যাকআপ ফরম্যাটে নেই।');
      }
      setPendingSnapshot(parsed);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'ব্যাকআপ ফাইল পড়া যায়নি।');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirmRestore = async () => {
    if (!pendingSnapshot) return;
    setBusy(true);
    try {
      const res = await restoreBackupSnapshot(pendingSnapshot, restoreMode);
      notify('success', `সফলভাবে ${res.importedCount}টি রেকর্ড পুনরুদ্ধার করা হয়েছে।`);
      setPendingSnapshot(null);
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'পুনরুদ্ধার ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleManualSync = async () => {
    setBusy(true);
    try {
      const result = await syncAllPendingWithCloud();
      setLastSyncResult(result);
      await onRefresh();
      if (!result.configured) {
        notify('warning', 'Firebase কনফিগার করা নেই (.env)। সব ডেটা লোকাল IndexedDB-তে সুরক্ষিত আছে।');
      } else if (!result.authenticated) {
        notify('warning', 'ক্লাউড সিঙ্কের জন্য Firebase Email/Password দিয়ে লগইন করুন।');
      } else if (result.conflicts.length > 0) {
        notify('warning', `${result.pushed}টি সিঙ্ক হয়েছে, কিন্তু ${result.conflicts.length}টি কনফ্লিক্ট পাওয়া গেছে।`);
      } else if (result.errors.length > 0) {
        notify('error', result.errors[0]);
      } else {
        notify('success', `সিঙ্ক সম্পন্ন! আপলোড: ${result.pushed}, ডাউনলোড: ${result.pulled}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRetryOp = async (id: string) => {
    if (fbConfigured && fbUser && isOnline) {
      await handleManualSync();
      return;
    }
    await retrySyncQueueItem(id);
    notify('info', 'ক্লাউড সংযোগ প্রস্তুত না থাকায় কিউতে পুনরায় চেষ্টা হিসেবে চিহ্নিত হয়েছে।');
    await onRefresh();
  };

  const handleDeleteOp = async (id: string) => {
    await deleteSyncQueueItem(id);
    await onRefresh();
  };

  const exportSalesCSV = () => {
    downloadCSV(
      'al-khayer-sales-export.csv',
      ['রসিদ', 'তারিখ', 'কাস্টমার', 'মোট', 'পরিশোধ', 'বাকি', 'লাভ', 'অবস্থা'],
      data.sales.map((s) => [s.receiptNo, s.date, s.customerName, s.total, s.paidAmount, s.dueAmount, s.estimatedProfit, s.status])
    );
    notify('success', 'বিক্রির তালিকা CSV ডাউনলোড হয়েছে।');
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="অফলাইন স্টোরেজ, সিঙ্ক ও ব্যাকআপ"
        subtitle="সঠিক সংযোগ অবস্থা, Firebase Spark (FREE) সিঙ্ক কিউ এবং স্বয়ংক্রিয় লোকাল ব্যাকআপ"
        actions={
          <Button variant="primary" size="sm" onClick={handleManualSync} disabled={busy}>
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            <span>এখন সিঙ্ক করুন</span>
          </Button>
        }
      />

      {/* Honest Connection Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-4 flex items-start gap-3">
          {isOnline ? (
            <Wifi className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
          ) : (
            <WifiOff className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
          )}
          <div>
            <p className="text-xs text-[#5C6F64]">ইন্টারনেট অবস্থা</p>
            <p className={`text-base font-bold mt-0.5 ${isOnline ? 'text-[#15803D]' : 'text-[#B45309]'}`}>
              {isOnline ? 'অনলাইন' : 'অফলাইন'}
            </p>
            <p className="text-xs text-[#4B5E53] mt-1">অফলাইনেও বিক্রি, ক্রয় ও সার্ভিস চালু থাকে।</p>
          </div>
        </div>

        <div className="bg-white border border-[#E0E8E3] rounded-xl p-4 flex items-start gap-3">
          {fbConfigured && fbUser ? (
            <Cloud className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
          ) : (
            <CloudOff className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
          )}
          <div>
            <p className="text-xs text-[#5C6F64]">Firebase Spark (FREE) ক্লাউড সিঙ্ক</p>
            <p className={`text-base font-bold mt-0.5 ${fbConfigured && fbUser ? 'text-[#15803D]' : 'text-[#B45309]'}`}>
              {!fbConfigured ? 'কনফিগার করা নেই' : fbUser ? 'সংযুক্ত ও প্রস্তুত' : 'লগইন প্রয়োজন'}
            </p>
            <p className="text-xs text-[#4B5E53] mt-1 truncate">
              {!fbConfigured
                ? '.env ফাইলে VITE_FIREBASE_* যোগ করুন'
                : fbUser
                  ? `প্রজেক্ট: ${projectId} (${fbUser.email})`
                  : 'Firebase Email/Password দিয়ে লগইন করুন'}
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#E0E8E3] rounded-xl p-4 flex items-start gap-3">
          <Database className="w-5 h-5 text-[#0F5132] shrink-0 mt-0.5" />
          <div>
            <p className="text-xs text-[#5C6F64]">লোকাল IndexedDB ও কিউ</p>
            <p className="text-base font-bold text-[#0F1F17] tabular-nums mt-0.5">
              পেন্ডিং: {pendingOps.length} টি
            </p>
            <p className="text-xs text-[#4B5E53] mt-1">
              শেষ ব্যাকআপ: {data.settings.lastBackupAt ? formatDateTimeDhaka(data.settings.lastBackupAt) : 'এখনও হয়নি'}
            </p>
          </div>
        </div>
      </div>

      {/* Sync Result / Conflicts */}
      {lastSyncResult && (
        <div className={`rounded-xl p-4 border text-xs space-y-1.5 ${
          lastSyncResult.errors.length > 0 || lastSyncResult.conflicts.length > 0
            ? 'bg-[#FFFBEB] border-[#F3DFB3] text-[#7B4308]'
            : 'bg-[#F4FBF6] border-[#BBDFC7] text-[#114223]'
        }`}>
          <div className="flex items-center gap-2 font-semibold text-sm">
            {lastSyncResult.errors.length === 0 && lastSyncResult.conflicts.length === 0 ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )}
            <span>সর্বশেষ সিঙ্ক ফলাফল ({formatDateTimeDhaka(lastSyncResult.ranAt)})</span>
          </div>
          <p className="tabular-nums">আপলোড: {lastSyncResult.pushed} টি · ডাউনলোড: {lastSyncResult.pulled} টি · কনফ্লিক্ট: {lastSyncResult.conflicts.length} টি</p>
          {lastSyncResult.conflicts.map((c) => (
            <p key={c.opId}>কনফ্লিক্ট: {c.entity}/{c.entityId} — {c.reason}</p>
          ))}
          {lastSyncResult.errors.map((err, i) => (
            <p key={i}>{err}</p>
          ))}
        </div>
      )}

      {/* Honest Notice */}
      {!fbConfigured && (
        <div className="bg-[#FFFBEB] border border-[#F3DFB3] rounded-xl p-4 flex items-start gap-3 text-sm text-[#7B4308]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">ফ্রি Firebase Spark প্ল্যান সংযুক্ত করতে করণীয়</p>
            <p className="text-xs leading-relaxed">
              এই অ্যাপটি কোনো পেইড Blaze প্ল্যান বা ক্রেডিট কার্ড চায় না। আপনার নিজের ফ্রি Firebase প্রজেক্টের Web App কনফিগারেশন `.env` ফাইলে `VITE_FIREBASE_*` হিসেবে বসালে এবং `firestore.rules` ডেপ্লয় করলেই স্বয়ংক্রিয় রিয়েলটাইম সিঙ্ক ও Email/Password লগইন সক্রিয় হয়ে যাবে। বিস্তারিত নির্দেশিকা `README.md`-তে দেওয়া আছে।
            </p>
          </div>
        </div>
      )}

      {/* Backup & Restore */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4">
          <h3 className="text-base font-bold text-[#0F1F17]">ম্যানুয়াল ব্যাকআপ ডাউনলোড</h3>
          <p className="text-xs text-[#4B5E53] leading-relaxed">
            সব পণ্য, ক্যাটাগরি, বিক্রি, ক্রয়, কাস্টমার, বকেয়া, সার্ভিস, খরচ ও অডিট লগ একসাথে SHA-256 চেকসামসহ নিরাপদ JSON ফাইলে সংরক্ষণ করুন।
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={handleDownloadBackup} disabled={busy}>
              <Download className="w-4 h-4" />
              <span>সম্পূর্ণ JSON ব্যাকআপ নিন</span>
            </Button>
            <Button variant="secondary" onClick={exportSalesCSV} disabled={data.sales.length === 0}>
              <Download className="w-4 h-4" />
              <span>বিক্রির CSV</span>
            </Button>
          </div>
        </div>

        <div className="bg-white border border-[#E0E8E3] rounded-xl p-5 space-y-4">
          <h3 className="text-base font-bold text-[#0F1F17]">ব্যাকআপ পুনরুদ্ধার (Restore)</h3>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#1D3126]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="restoreMode"
                checked={restoreMode === 'merge'}
                onChange={() => setRestoreMode('merge')}
                className="accent-[#0F5132]"
              />
              <span>নিরাপদ মার্জ (নতুন ডেটা ওভাররাইট হবে না)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="restoreMode"
                checked={restoreMode === 'replace'}
                onChange={() => setRestoreMode('replace')}
                className="accent-[#B91C1C]"
              />
              <span>সম্পূর্ণ প্রতিস্থাপন</span>
            </label>
          </div>
          <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleSelectRestoreFile} />
          <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Upload className="w-4 h-4" />
            <span>JSON ব্যাকআপ ফাইল নির্বাচন করুন</span>
          </Button>
        </div>
      </div>

      {/* Automatic Rolling Local Backups */}
      <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6ECE8] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#0F5132]" />
            <h3 className="text-base font-bold text-[#0F1F17]">স্বয়ংক্রিয় লোকাল ব্যাকআপ (শেষ ৭ দিন)</h3>
          </div>
          <Button variant="secondary" size="sm" onClick={handleRunAutoBackupNow} disabled={busy}>
            এখনই স্ন্যাপশট নিন
          </Button>
        </div>
        {autoBackups.length === 0 ? (
          <p className="p-6 text-sm text-center text-[#5C6F64]">কোনো অটো ব্যাকআপ নেই। প্রতিদিন অ্যাপ খুললে স্বয়ংক্রিয়ভাবে একটি ব্যাকআপ তৈরি হবে।</p>
        ) : (
          <div className="divide-y divide-[#EEF3F0]">
            {autoBackups.map((ab) => (
              <div key={ab.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                <div>
                  <span className="font-semibold text-[#0F1F17] tabular-nums">{formatDateDDMMYYYY(ab.date)}</span>
                  <span className="text-xs text-[#5C6F64] ml-2 tabular-nums">
                    ({ab.recordCount}টি রেকর্ড · {formatDateTimeDhaka(ab.createdAt)})
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => downloadSnapshotJson(ab.snapshot, `al-khayer-auto-${ab.date}`)}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ডাউনলোড</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPendingSnapshot(ab.snapshot)}
                  >
                    পুনরুদ্ধার
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sync Queue Table */}
      <div className="bg-white border border-[#E0E8E3] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6ECE8] flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0F1F17]">পেন্ডিং সিঙ্ক কিউ ({pendingOps.length})</h3>
          <span className="text-xs text-[#5C6F64]">প্রতিটি লেনদেনের ইউনিক ট্রানজেকশন আইডি সংরক্ষিত থাকে</span>
        </div>
        {pendingOps.length === 0 ? (
          <p className="p-8 text-sm text-center text-[#5C6F64]">এই মুহূর্তে সিঙ্ক কিউতে কোনো পরিবর্তন অপেক্ষমাণ নেই।</p>
        ) : (
          <div className="overflow-x-auto max-h-[340px]">
            <table className="w-full text-xs">
              <thead className="bg-[#F4F8F5] border-b border-[#E0E8E3] text-[#3C5044] sticky top-0">
                <tr className="text-left">
                  <th className="py-2.5 px-4">অপারেশন আইডি</th>
                  <th className="py-2.5 px-3">মডিউল</th>
                  <th className="py-2.5 px-3">কাজ</th>
                  <th className="py-2.5 px-3">সময়</th>
                  <th className="py-2.5 px-3">অবস্থা</th>
                  <th className="py-2.5 px-4 text-right">ব্যবস্থা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0]">
                {pendingOps.slice(0, 50).map((op) => (
                  <tr key={op.id} className="hover:bg-[#F8FAF9]">
                    <td className="py-2.5 px-4 font-mono text-[#4B5E53]">{op.opId}</td>
                    <td className="py-2.5 px-3 font-medium text-[#0F1F17]">{op.entity}</td>
                    <td className="py-2.5 px-3">{op.action}</td>
                    <td className="py-2.5 px-3 tabular-nums text-[#5C6F64] whitespace-nowrap">
                      {formatDateTimeDhaka(op.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 text-[#B45309] font-medium">
                      {op.status === 'failed' ? op.error || 'ব্যর্থ' : 'অপেক্ষমাণ'}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleRetryOp(op.id)}
                        title="পুনরায় চেষ্টা"
                        className="p-1 text-[#0F5132] hover:bg-[#E8F3EC] rounded cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOp(op.id)}
                        title="কিউ থেকে সরান"
                        className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer ml-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!pendingSnapshot}
        title="ব্যাকআপ পুনরুদ্ধার নিশ্চিত করুন"
        message={
          restoreMode === 'replace'
            ? `সতর্কতা! বর্তমান সব ডেটা মুছে ব্যাকআপ (${pendingSnapshot?.exportedAt ? formatDateTimeDhaka(pendingSnapshot.exportedAt) : ''}) দ্বারা প্রতিস্থাপিত হবে। এগিয়ে যেতে চান?`
            : `ব্যাকআপ (${pendingSnapshot?.exportedAt ? formatDateTimeDhaka(pendingSnapshot.exportedAt) : ''}) থেকে নতুন/অনুপস্থিত রেকর্ডগুলো নিরাপদভাবে মার্জ করা হবে।`
        }
        confirmLabel="পুনরুদ্ধার করুন"
        danger={restoreMode === 'replace'}
        onConfirm={confirmRestore}
        onCancel={() => setPendingSnapshot(null)}
      />
    </div>
  );
};
