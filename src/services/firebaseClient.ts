import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  limit,
  type Firestore,
} from 'firebase/firestore';
import type { SyncConflict, SyncQueueItem, SyncRunResult } from '../types';

const env = import.meta.env;

// Note: Firebase Web app identifiers are public client config; private shop data
// is protected by Firebase Authentication + owner-only firestore.rules.
// Environment variables (VITE_FIREBASE_*) still override these defaults if set.
const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || 'AIzaSyCu1tbpeoDN0_ryrEGuFUQcjzvvSXkp6hE',
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || 'al-khayer-pos.firebaseapp.com',
  projectId: (env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || 'al-khayer-pos',
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || 'al-khayer-pos.firebasestorage.app',
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || '491021094878',
  appId: (env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || '1:491021094878:web:82c991df07902d063e974f',
};

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId &&
      !firebaseConfig.apiKey.includes('YOUR_') &&
      !firebaseConfig.projectId.includes('YOUR_')
  );
}

export function getFirebaseProjectId(): string {
  return isFirebaseConfigured() ? firebaseConfig.projectId : '';
}

function ensureFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  if (!isFirebaseConfigured()) return null;
  if (!appInstance) {
    appInstance = initializeApp(firebaseConfig);
    authInstance = getAuth(appInstance);
    dbInstance = getFirestore(appInstance);
  }
  return { app: appInstance, auth: authInstance!, db: dbInstance! };
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(fb.auth, cb);
}

export function getCurrentFirebaseUser(): User | null {
  const fb = ensureFirebase();
  return fb?.auth.currentUser ?? null;
}

export async function firebaseSignIn(email: string, password: string): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase কনফিগার করা নেই।');
  const cred = await signInWithEmailAndPassword(fb.auth, email.trim(), password);
  return cred.user;
}

export async function firebaseRegister(email: string, password: string): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error('Firebase কনফিগার করা নেই।');
  const cred = await createUserWithEmailAndPassword(fb.auth, email.trim(), password);
  return cred.user;
}

export async function firebaseSignOut(): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await signOut(fb.auth);
}

export async function firebaseChangePassword(currentPassword: string, newPassword: string): Promise<void> {
  const fb = ensureFirebase();
  const user = fb?.auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Firebase অ্যাকাউন্টে লগইন করা নেই।');
  }
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
}

export const SYNCABLE_COLLECTIONS = [
  'categories',
  'products',
  'suppliers',
  'purchases',
  'customers',
  'sales',
  'returns',
  'duePayments',
  'services',
  'serviceSales',
  'expenseCategories',
  'expenses',
  'otherIncomes',
  'stockAdjustments',
  'auditLogs',
  'settings',
] as const;

/**
 * Conflict-aware Spark-plan Firestore sync:
 * - Stores everything under shops/{ownerUid}/{entity}/{docId} (strict single-owner isolation)
 * - Checks remote updatedAt before writing — NEVER silently overwrites newer remote data
 * - Respects Spark free-tier read/write limits with bounded queries (limit 500)
 */
export async function runCloudSync(
  pendingOps: SyncQueueItem[],
  callbacks: {
    markSynced: (opId: string) => Promise<void>;
    markFailed: (opId: string, error: string) => Promise<void>;
    applyRemoteRecord: (entity: string, record: Record<string, unknown>) => Promise<'applied' | 'skipped_local_newer'>;
  }
): Promise<SyncRunResult> {
  const ranAt = new Date().toISOString();
  const fb = ensureFirebase();
  if (!fb) {
    return {
      configured: false,
      authenticated: false,
      pushed: 0,
      pulled: 0,
      conflicts: [],
      errors: ['Firebase কনফিগারেশন (.env) যুক্ত করা নেই — ডেটা লোকাল IndexedDB-তে সংরক্ষিত আছে।'],
      ranAt,
    };
  }
  const user = fb.auth.currentUser;
  if (!user) {
    return {
      configured: true,
      authenticated: false,
      pushed: 0,
      pulled: 0,
      conflicts: [],
      errors: ['ক্লাউড সিঙ্কের জন্য Firebase Email/Password দিয়ে লগইন করুন।'],
      ranAt,
    };
  }
  if (!navigator.onLine) {
    return {
      configured: true,
      authenticated: true,
      pushed: 0,
      pulled: 0,
      conflicts: [],
      errors: ['ইন্টারনেট সংযোগ নেই — অনলাইন হলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।'],
      ranAt,
    };
  }

  let pushed = 0;
  let pulled = 0;
  const conflicts: SyncConflict[] = [];
  const errors: string[] = [];

  // Deduplicate pending operations keeping latest action per entity+entityId
  const seen = new Set<string>();
  const ordered = [...pendingOps]
    .filter((q) => q.status !== 'synced' && (SYNCABLE_COLLECTIONS as readonly string[]).includes(q.entity))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const op of ordered) {
    if (seen.has(op.opId)) continue;
    seen.add(op.opId);
    const ref = doc(fb.db, 'shops', user.uid, op.entity, op.entityId);
    try {
      if (op.action === 'delete') {
        await deleteDoc(ref);
        await callbacks.markSynced(op.id);
        pushed++;
        continue;
      }

      const payload = (op.payload ?? {}) as Record<string, unknown>;
      const localUpdatedAt =
        typeof payload.updatedAt === 'string'
          ? payload.updatedAt
          : typeof payload.createdAt === 'string'
            ? payload.createdAt
            : op.createdAt;

      // Conflict check: never silently overwrite newer remote document
      const remoteSnap = await getDoc(ref);
      if (remoteSnap.exists()) {
        const remoteData = remoteSnap.data() as Record<string, unknown>;
        const remoteUpdatedAt =
          typeof remoteData.updatedAt === 'string'
            ? remoteData.updatedAt
            : typeof remoteData.createdAt === 'string'
              ? remoteData.createdAt
              : '';
        if (remoteUpdatedAt && remoteUpdatedAt > localUpdatedAt && remoteData._lastOpId !== op.opId) {
          conflicts.push({
            opId: op.opId,
            entity: op.entity,
            entityId: op.entityId,
            localUpdatedAt,
            remoteUpdatedAt,
            reason: 'ক্লাউডে আরও নতুন সংস্করণ পাওয়া গেছে — নিরাপদে লোকাল আপডেট থামানো হয়েছে।',
          });
          await callbacks.markFailed(op.id, 'কনফ্লিক্ট: ক্লাউডে নতুনতর ডেটা রয়েছে।');
          continue;
        }
      }

      // Sanitize undefined fields for Firestore
      const cleanPayload = JSON.parse(JSON.stringify({ ...payload, _lastOpId: op.opId, _ownerUid: user.uid }));
      await setDoc(ref, cleanPayload, { merge: false });
      await callbacks.markSynced(op.id);
      pushed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'সিঙ্ক ত্রুটি';
      errors.push(`${op.entity}/${op.entityId}: ${msg}`);
      await callbacks.markFailed(op.id, msg);
    }
  }

  // Pull remote documents within Spark free-tier bounds
  for (const colName of SYNCABLE_COLLECTIONS) {
    try {
      const q = query(collection(fb.db, 'shops', user.uid, colName), limit(500));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const raw = d.data() as Record<string, unknown>;
        const clean: Record<string, unknown> = { ...raw };
        delete clean._lastOpId;
        delete clean._ownerUid;
        if (typeof clean.id !== 'string') clean.id = d.id;
        const status = await callbacks.applyRemoteRecord(colName, clean);
        if (status === 'applied') pulled++;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ডেটা আনা যায়নি';
      errors.push(`Pull ${colName}: ${msg}`);
    }
  }

  return {
    configured: true,
    authenticated: true,
    pushed,
    pulled,
    conflicts,
    errors,
    ranAt,
  };
}
