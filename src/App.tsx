/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Tags,
  PackagePlus,
  Users,
  Printer,
  Wallet,
  BarChart3,
  CloudCog,
  Settings as SettingsIcon,
  LogOut,
  Wifi,
  WifiOff,
  Menu,
  X,
} from 'lucide-react';
import type { AllAppData } from './db/database';
import {
  getAdminAuth,
  getAutoLocalBackups,
  loadAllData,
  loadSampleProducts,
  saveAutoLocalBackup,
  syncAllPendingWithCloud,
} from './db/database';
import {
  firebaseSignOut,
  getCurrentFirebaseUser,
  isFirebaseConfigured,
  subscribeFirebaseAuth,
} from './services/firebaseClient';
import type { AuthRecord, PageId, ReceiptData } from './types';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { formatDateDDMMYYYY, generateId, getDhakaDateKey } from './utils/format';
import { AuthGate } from './components/AuthGate';
import { ReceiptModal } from './components/ReceiptModal';
import { PWAInstallButton, ToastContainer, type ToastMessage } from './components/UI';
import { Dashboard } from './modules/Dashboard';
import { POS } from './modules/POS';
import { Products } from './modules/Products';
import { Categories } from './modules/Categories';
import { Purchases } from './modules/Purchases';
import { Customers } from './modules/Customers';
import { Services } from './modules/Services';
import { Expenses } from './modules/Expenses';
import { Reports } from './modules/Reports';
import { SyncBackup } from './modules/SyncBackup';
import { Settings } from './modules/Settings';

const BASE_URL = import.meta.env.BASE_URL || '/';
const LOGO_URL = `${BASE_URL}src/assets/images/al_khayer_logo_1797776637889.jpg`;
const ICON_FALLBACK_URL = `${BASE_URL}icon.svg`;
const SESSION_KEY = 'al_khayer_session_v1';

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
  { id: 'pos', label: 'বিক্রি / POS', icon: ShoppingCart },
  { id: 'products', label: 'পণ্য তালিকা', icon: Package },
  { id: 'categories', label: 'ক্যাটাগরি', icon: Tags },
  { id: 'purchases', label: 'পণ্য ক্রয়', icon: PackagePlus },
  { id: 'customers', label: 'কাস্টমার ও বকেয়া', icon: Users },
  { id: 'services', label: 'প্রিন্ট ও সার্ভিস', icon: Printer },
  { id: 'expenses', label: 'খরচ ও আয়', icon: Wallet },
  { id: 'reports', label: 'রিপোর্ট', icon: BarChart3 },
  { id: 'sync', label: 'অফলাইন ও ব্যাকআপ', icon: CloudCog },
  { id: 'settings', label: 'সেটিংস', icon: SettingsIcon },
];

export default function App() {
  const isOnline = useOnlineStatus();
  const [booting, setBooting] = useState(true);
  const [data, setData] = useState<AllAppData | null>(null);
  const [adminRecord, setAdminRecord] = useState<AuthRecord | undefined>(undefined);
  const [sessionUser, setSessionUser] = useState<{
    username: string;
    displayName: string;
    mode: 'firebase' | 'local';
  } | null>(null);
  const [fbUserEmail, setFbUserEmail] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>('dashboard');
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const prevOnlineRef = useRef<boolean>(isOnline);
  const syncingRef = useRef<boolean>(false);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = generateId('tst');
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshData = useCallback(async () => {
    const [all, adm] = await Promise.all([loadAllData(), getAdminAuth()]);
    setData(all);
    setAdminRecord(adm);
  }, []);

  const triggerCloudSync = useCallback(
    async (silentIfEmpty = true) => {
      if (syncingRef.current || !isFirebaseConfigured() || !getCurrentFirebaseUser() || !navigator.onLine) {
        return;
      }
      syncingRef.current = true;
      try {
        const res = await syncAllPendingWithCloud();
        await refreshData();
        if (res.conflicts.length > 0) {
          notify('warning', `${res.conflicts.length}টি সিঙ্ক কনফ্লিক্ট পাওয়া গেছে — নিরাপদে লোকাল ডেটা সংরক্ষিত আছে।`);
        } else if (res.pushed > 0 || res.pulled > 0) {
          notify('success', `স্বয়ংক্রিয় সিঙ্ক সম্পন্ন: পাঠানো ${res.pushed}, আনা ${res.pulled}।`);
        } else if (!silentIfEmpty && res.errors.length > 0) {
          notify('error', res.errors[0]);
        }
      } catch (err) {
        if (!silentIfEmpty) {
          notify('error', err instanceof Error ? err.message : 'সিঙ্ক ব্যর্থ হয়েছে।');
        }
      } finally {
        syncingRef.current = false;
      }
    },
    [notify, refreshData]
  );

  // Track Firebase auth state (only active if VITE_FIREBASE_* env vars are configured)
  useEffect(() => {
    return subscribeFirebaseAuth((user) => {
      setFbUserEmail(user?.email ?? null);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [all, adm] = await Promise.all([loadAllData(), getAdminAuth()]);
        if (!alive) return;
        setData(all);
        setAdminRecord(adm);

        // Restore session cleanly
        try {
          const saved = sessionStorage.getItem(SESSION_KEY);
          if (saved) {
            const parsed = JSON.parse(saved) as {
              username: string;
              displayName: string;
              mode?: 'firebase' | 'local';
            };
            const mode = parsed.mode ?? 'local';
            if (mode === 'local' && adm && parsed.username === adm.username) {
              setSessionUser({ username: parsed.username, displayName: parsed.displayName, mode: 'local' });
            } else if (mode === 'firebase' && isFirebaseConfigured()) {
              setSessionUser({ username: parsed.username, displayName: parsed.displayName, mode: 'firebase' });
            }
          }
        } catch {
          // ignore session parse errors
        }

        // Automatic rolling daily local backup (keeps latest 7 days in IndexedDB)
        try {
          const today = getDhakaDateKey();
          const backups = await getAutoLocalBackups();
          if (!backups.some((b) => b.date === today)) {
            await saveAutoLocalBackup();
            if (alive) {
              const refreshed = await loadAllData();
              setData(refreshed);
            }
          }
        } catch (err) {
          console.warn('Auto local backup skipped:', err);
        }
      } catch (err) {
        console.error('Boot error:', err);
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Automatically sync pending transactions when internet returns
  useEffect(() => {
    const cameOnline = !prevOnlineRef.current && isOnline;
    prevOnlineRef.current = isOnline;
    if (cameOnline && sessionUser && isFirebaseConfigured() && getCurrentFirebaseUser()) {
      void triggerCloudSync(true);
    }
  }, [isOnline, sessionUser, triggerCloudSync]);

  // Also check once when a Firebase session becomes active online
  useEffect(() => {
    if (sessionUser?.mode === 'firebase' && fbUserEmail && isOnline) {
      void triggerCloudSync(true);
    }
  }, [sessionUser?.mode, fbUserEmail, isOnline, triggerCloudSync]);

  const handleAuthenticated = (username: string, displayName: string, mode: 'firebase' | 'local') => {
    const user = { username, displayName, mode };
    setSessionUser(user);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } catch {
      // ignore
    }
    refreshData();
    notify('success', `স্বাগতম, ${displayName}!`);
  };

  const handleLogout = async () => {
    const wasFirebase = sessionUser?.mode === 'firebase';
    setSessionUser(null);
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    setMoreDrawerOpen(false);
    if (wasFirebase) {
      try {
        await firebaseSignOut();
      } catch {
        // ignore offline signout error
      }
    }
  };

  const handleLoadSample = async () => {
    await loadSampleProducts();
    await refreshData();
    notify('success', '৮টি নমুনা পণ্য ও ২টি সরবরাহকারী লোড করা হয়েছে।');
  };

  const navigate = (target: PageId) => {
    setPage(target);
    setMoreDrawerOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  if (booting || !data) {
    return (
      <div className="min-h-screen bg-[#F6F9F7] flex flex-col items-center justify-center p-6 text-center gap-3">
        <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#0F5132]">
          <img src={ICON_FALLBACK_URL} alt="আল খায়ের ডিজিটাল প্রিন্ট" className="w-full h-full object-cover" />
        </div>
        <h1 className="text-xl font-bold text-[#0F1F17]">আল খায়ের ডিজিটাল প্রিন্ট</h1>
        <p className="text-sm text-[#4B5E53]">লোকাল ডেটাবেস প্রস্তুত হচ্ছে...</p>
      </div>
    );
  }

  if (!sessionUser) {
    return (
      <AuthGate
        adminRecord={adminRecord}
        settings={data.settings}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const pendingSyncCount = data.syncQueue.filter((q) => q.status !== 'synced').length;
  const activeNav = NAV_ITEMS.find((n) => n.id === page) ?? NAV_ITEMS[0];

  const mobileTabs: Array<{ id: PageId | 'more'; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    { id: 'pos', label: 'বিক্রি', icon: ShoppingCart },
    { id: 'products', label: 'পণ্য', icon: Package },
    { id: 'services', label: 'সার্ভিস', icon: Printer },
    { id: 'more', label: 'আরও', icon: Menu },
  ];

  return (
    <div className="min-h-screen bg-[#F6F9F7] text-[#0F1F17] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col w-64 shrink-0 bg-white border-r border-[#E0E8E3] sticky top-0 h-screen no-print">
        <div className="px-4 py-4 border-b border-[#E6ECE8] flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[#0F5132] border border-[#0F5132]/15">
            <img
              src={data.settings.logo || LOGO_URL}
              alt={data.settings.shopName}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = ICON_FALLBACK_URL;
              }}
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-[#0F1F17] leading-tight truncate">{data.settings.shopName}</h1>
            <p className="text-[11px] text-[#5C6F64] truncate">{data.settings.subtitle}</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F5132] text-white'
                    : 'text-[#314539] hover:bg-[#EEF3F0] hover:text-[#0F1F17]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'sync' && pendingSyncCount > 0 && (
                  <span className={`text-[10px] font-semibold tabular-nums ${active ? 'text-white/90' : 'text-[#B45309]'}`}>
                    {pendingSyncCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E6ECE8] space-y-2.5">
          <div className="flex items-center justify-between text-xs px-1">
            <span className={`inline-flex items-center gap-1.5 font-medium ${isOnline ? 'text-[#15803D]' : 'text-[#B45309]'}`}>
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{isOnline ? 'অনলাইন' : 'অফলাইন'}</span>
            </span>
            <span className={fbUserEmail ? 'text-[#0F5132] font-medium' : 'text-[#5C6F64]'}>
              {fbUserEmail ? 'ক্লাউড সংযুক্ত' : isFirebaseConfigured() ? 'ক্লাউড প্রস্তুত' : 'লোকাল মোড'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs font-medium text-[#1D3126] truncate">{sessionUser.displayName}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>লগআউট</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#E0E8E3] px-4 sm:px-6 h-14 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="md:hidden w-8 h-8 rounded-lg overflow-hidden shrink-0 bg-[#0F5132]">
              <img
                src={data.settings.logo || LOGO_URL}
                alt={data.settings.shopName}
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = ICON_FALLBACK_URL;
                }}
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0F1F17] truncate md:hidden">{data.settings.shopName}</p>
              <p className="hidden md:block text-sm font-semibold text-[#0F1F17] truncate">{activeNav.label}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline text-xs text-[#5C6F64] tabular-nums">
              {formatDateDDMMYYYY(new Date())}
            </span>
            <span className={`inline-flex items-center gap-1 text-xs font-medium ${isOnline ? 'text-[#15803D]' : 'text-[#B45309]'}`}>
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'অনলাইন' : 'অফলাইন'}</span>
            </span>
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 pb-24 md:pb-8 max-w-[1440px] w-full mx-auto">
          {page === 'dashboard' && (
            <Dashboard data={data} onNavigate={navigate} onLoadSample={handleLoadSample} />
          )}
          {page === 'pos' && (
            <POS data={data} onRefresh={refreshData} onOpenReceipt={setReceipt} notify={notify} />
          )}
          {page === 'products' && (
            <Products data={data} onRefresh={refreshData} onLoadSample={handleLoadSample} notify={notify} />
          )}
          {page === 'categories' && (
            <Categories data={data} onRefresh={refreshData} notify={notify} />
          )}
          {page === 'purchases' && (
            <Purchases data={data} onRefresh={refreshData} notify={notify} />
          )}
          {page === 'customers' && (
            <Customers data={data} onRefresh={refreshData} onOpenReceipt={setReceipt} notify={notify} />
          )}
          {page === 'services' && (
            <Services data={data} onRefresh={refreshData} onOpenReceipt={setReceipt} notify={notify} />
          )}
          {page === 'expenses' && (
            <Expenses data={data} onRefresh={refreshData} notify={notify} />
          )}
          {page === 'reports' && (
            <Reports data={data} notify={notify} />
          )}
          {page === 'sync' && (
            <SyncBackup data={data} isOnline={isOnline} onRefresh={refreshData} notify={notify} />
          )}
          {page === 'settings' && (
            <Settings data={data} onRefresh={refreshData} onLoadSample={handleLoadSample} notify={notify} />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation (compact <=15% viewport height) */}
      <nav
        aria-label="মোবাইল নেভিগেশন"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E0E8E3] grid grid-cols-5 h-16 no-print"
      >
        {mobileTabs.map((t) => {
          const Icon = t.icon;
          const active = t.id === 'more' ? moreDrawerOpen : page === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => (t.id === 'more' ? setMoreDrawerOpen((v) => !v) : navigate(t.id))}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                active ? 'text-[#0F5132]' : 'text-[#5C6F64]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile More Drawer */}
      {moreDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black/45 flex flex-col justify-end no-print">
          <div className="bg-white rounded-t-2xl p-4 pb-8 space-y-3 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-[#E6ECE8]">
              <h3 className="text-base font-bold text-[#0F1F17]">আরও মেনু</h3>
              <button
                type="button"
                onClick={() => setMoreDrawerOpen(false)}
                className="p-1.5 rounded-lg text-[#4B5E53] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {NAV_ITEMS.filter((i) => !['dashboard', 'pos', 'products', 'services'].includes(i.id)).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`flex items-center gap-2.5 p-3 rounded-xl border text-sm font-medium cursor-pointer ${
                      page === item.id
                        ? 'bg-[#0F5132] text-white border-[#0F5132]'
                        : 'bg-[#F8FAF9] text-[#0F1F17] border-[#E0E8E3]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="pt-2 border-t border-[#E6ECE8] flex items-center justify-between">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#B91C1C] cursor-pointer px-3 py-2"
              >
                <LogOut className="w-4 h-4" />
                <span>লগআউট</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      <ReceiptModal
        open={!!receipt}
        receipt={receipt}
        settings={data.settings}
        onClose={() => setReceipt(null)}
      />

      {/* Toasts */}
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
