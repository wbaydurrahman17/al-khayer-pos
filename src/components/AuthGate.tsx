import React, { useState } from 'react';
import { Lock, ShieldCheck, Eye, EyeOff, Cloud } from 'lucide-react';
import type { AuthRecord, ShopSettings } from '../types';
import { generateSalt, hashPassword, verifyPassword } from '../utils/crypto';
import { saveAdminAuth } from '../db/database';
import {
  firebaseRegister,
  firebaseSignIn,
  isFirebaseConfigured,
} from '../services/firebaseClient';
import { Button, Field, inputCls } from './UI';

const BASE_URL = import.meta.env.BASE_URL || '/';
const LOGO_URL = `${BASE_URL}src/assets/images/al_khayer_logo_1797776637889.jpg`;
const ICON_FALLBACK_URL = `${BASE_URL}icon.svg`;

export const AuthGate: React.FC<{
  adminRecord: AuthRecord | undefined;
  settings: ShopSettings;
  onAuthenticated: (username: string, displayName: string, mode: 'firebase' | 'local') => void;
}> = ({ adminRecord, settings, onAuthenticated }) => {
  const fbConfigured = isFirebaseConfigured();
  const [authMode, setAuthMode] = useState<'firebase' | 'local'>(fbConfigured && navigator.onLine ? 'firebase' : 'local');
  const [fbIsRegister, setFbIsRegister] = useState(false);

  const isLocalSetup = !adminRecord;
  const [username, setUsername] = useState(adminRecord?.username ?? 'admin');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('মালিক / অ্যাডমিন');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (authMode === 'firebase') {
      if (!email.trim() || !email.includes('@')) {
        setError('সঠিক ইমেইল ঠিকানা লিখুন।');
        return;
      }
      if (password.length < 6) {
        setError('Firebase পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
        return;
      }
      if (fbIsRegister && password !== confirmPassword) {
        setError('দুইটি পাসওয়ার্ড এক হয়নি।');
        return;
      }
      setBusy(true);
      try {
        const user = fbIsRegister
          ? await firebaseRegister(email, password)
          : await firebaseSignIn(email, password);
        onAuthenticated(user.email || email.trim(), 'দোকান মালিক', 'firebase');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'লগইন ব্যর্থ হয়েছে।';
        setError(`Firebase ত্রুটি: ${msg}`);
      } finally {
        setBusy(false);
      }
      return;
    }

    // Local Offline PBKDF2 Auth
    const cleanUser = username.trim();
    if (!cleanUser) {
      setError('ব্যবহারকারীর নাম লিখুন।');
      return;
    }
    if (password.length < 4) {
      setError('পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
      return;
    }

    setBusy(true);
    try {
      if (isLocalSetup) {
        if (password !== confirmPassword) {
          setError('দুইটি পাসওয়ার্ড এক হয়নি।');
          setBusy(false);
          return;
        }
        const salt = generateSalt();
        const passwordHash = await hashPassword(password, salt);
        const rec: AuthRecord = {
          id: 'admin',
          username: cleanUser,
          displayName: displayName.trim() || 'অ্যাডমিন',
          passwordHash,
          salt,
          updatedAt: new Date().toISOString(),
        };
        await saveAdminAuth(rec);
        onAuthenticated(rec.username, rec.displayName, 'local');
      } else {
        if (cleanUser.toLowerCase() !== adminRecord.username.toLowerCase()) {
          setError('ব্যবহারকারীর নাম সঠিক নয়।');
          setBusy(false);
          return;
        }
        const ok = await verifyPassword(password, adminRecord.salt, adminRecord.passwordHash);
        if (!ok) {
          setError('পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে আবার চেষ্টা করুন।');
          setBusy(false);
          return;
        }
        onAuthenticated(adminRecord.username, adminRecord.displayName, 'local');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'লগইনে সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F5] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#DCE4DF] shadow-sm overflow-hidden">
        <div className="bg-[#0F5132] text-white px-6 py-7 text-center">
          <div className="w-16 h-16 mx-auto mb-3 rounded-xl overflow-hidden bg-white/10 border border-white/20">
            <img
              src={settings.logo || LOGO_URL}
              alt={settings.shopName}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = ICON_FALLBACK_URL;
              }}
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{settings.shopName}</h1>
          <p className="text-sm text-white/85 mt-1">{settings.subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {fbConfigured && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F2] rounded-lg">
              <button
                type="button"
                onClick={() => { setAuthMode('firebase'); setError(''); }}
                className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  authMode === 'firebase' ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53]'
                }`}
              >
                Firebase ক্লাউড লগইন
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode('local'); setError(''); }}
                className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  authMode === 'local' ? 'bg-white text-[#0F1F17] shadow-sm' : 'text-[#4B5E53]'
                }`}
              >
                অফলাইন লোকাল লগইন
              </button>
            </div>
          )}

          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F1F17]">
            {authMode === 'firebase' ? (
              <>
                <Cloud className="w-5 h-5 text-[#0F5132]" />
                <span>{fbIsRegister ? 'মালিকের Firebase অ্যাকাউন্ট তৈরি' : 'Firebase ইমেইল লগইন'}</span>
              </>
            ) : isLocalSetup ? (
              <>
                <ShieldCheck className="w-5 h-5 text-[#0F5132]" />
                <span>অফলাইন অ্যাডমিন অ্যাকাউন্ট সেটআপ</span>
              </>
            ) : (
              <>
                <Lock className="w-5 h-5 text-[#0F5132]" />
                <span>অ্যাডমিন লগইন (লোকাল)</span>
              </>
            )}
          </div>

          {authMode === 'firebase' ? (
            <>
              <Field label="ইমেইল ঠিকানা" required>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                  placeholder="owner@example.com"
                  autoComplete="email"
                />
              </Field>
            </>
          ) : (
            <>
              {isLocalSetup && (
                <p className="text-xs text-[#4B5E53] leading-relaxed">
                  প্রথমবার আপনার নিজের অফলাইন অ্যাডমিন পাসওয়ার্ড তৈরি করুন। এটি PBKDF2 এনক্রিপশনসহ এই ডিভাইসে সংরক্ষিত থাকবে।
                </p>
              )}
              <Field label="ইউজারনেম" required>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={inputCls}
                  placeholder="admin"
                  autoComplete="username"
                />
              </Field>
              {isLocalSetup && (
                <Field label="প্রদর্শিত নাম" required>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className={inputCls}
                    placeholder="মালিক / অ্যাডমিন"
                  />
                </Field>
              )}
            </>
          )}

          <Field label="পাসওয়ার্ড" required>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputCls} pr-10`}
                placeholder={authMode === 'firebase' ? 'কমপক্ষে ৬ অক্ষর' : 'কমপক্ষে ৪ অক্ষর'}
                autoComplete={isLocalSetup || fbIsRegister ? 'new-password' : 'current-password'}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label="পাসওয়ার্ড দেখুন"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C6F64] hover:text-[#0F1F17] cursor-pointer"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </Field>

          {((authMode === 'local' && isLocalSetup) || (authMode === 'firebase' && fbIsRegister)) && (
            <Field label="পাসওয়ার্ড পুনরায় লিখুন" required>
              <input
                type={showPass ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputCls}
                placeholder="একই পাসওয়ার্ড আবার লিখুন"
                autoComplete="new-password"
              />
            </Field>
          )}

          {error && (
            <div className="px-3 py-2 rounded-lg bg-[#FEF4F4] border border-[#F2C3C3] text-xs font-medium text-[#991B1B]">
              {error}
            </div>
          )}

          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
            {busy
              ? 'যাচাই হচ্ছে...'
              : authMode === 'firebase'
                ? fbIsRegister
                  ? 'অ্যাকাউন্ট তৈরি করুন'
                  : 'লগইন করুন'
                : isLocalSetup
                  ? 'অ্যাকাউন্ট তৈরি ও প্রবেশ করুন'
                  : 'লগইন করুন'}
          </Button>

          {authMode === 'firebase' && (
            <button
              type="button"
              onClick={() => { setFbIsRegister((v) => !v); setError(''); }}
              className="w-full text-xs text-[#0F5132] font-medium hover:underline cursor-pointer"
            >
              {fbIsRegister ? 'ইতিমধ্যে অ্যাকাউন্ট আছে? লগইন করুন' : 'নতুন মালিক অ্যাকাউন্ট তৈরি করতে এখানে ক্লিক করুন'}
            </button>
          )}

          <p className="text-[11px] text-center text-[#5C6F64] pt-1">
            {fbConfigured
              ? 'Firebase Spark (FREE) কনফিগারেশন সক্রিয় · অফলাইনেও কাজ করবে।'
              : 'Firebase .env কনফিগার করা নেই · সম্পূর্ণ অফলাইন লোকাল IndexedDB মোড সক্রিয়।'}
          </p>
        </form>
      </div>
    </div>
  );
};
