// api/_lib/admin.js
// Заеднички помошни функции за серверските функции.
// Датотеките во папка што почнува со „_“ Vercel не ги објавува како јавни рути.

import admin from 'firebase-admin';

let _ready = false;

function init() {
  if (_ready || admin.apps.length) {
    _ready = true;
    return true;
  }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    console.error('[Admin] FIREBASE_SERVICE_ACCOUNT is not set');
    return false;
  }
  try {
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(raw.replace(/\\n/g, '\n'));
    } catch {
      serviceAccount = JSON.parse(raw.replace(/\n/g, '\\n'));
      if (serviceAccount.private_key) {
        serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
      }
    }
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    _ready = true;
    return true;
  } catch (err) {
    console.error('[Admin] Firebase init failed:', err.message);
    return false;
  }
}

export function getDb() {
  return init() ? admin.firestore() : null;
}

/** Листа на админ UID-а од ADMIN_UIDS (одделени со запирка). */
function adminUids() {
  return (process.env.ADMIN_UIDS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Проверува дали барањето доаѓа од најавен администратор
 * (Authorization: Bearer <Firebase ID token>).
 */
export async function isAdminRequest(req) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || !init()) return false;
  const allowed = adminUids();
  if (allowed.length === 0) {
    console.error('[Admin] ADMIN_UIDS is not set - admin requests are refused');
    return false;
  }
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    return allowed.includes(decoded.uid);
  } catch {
    return false;
  }
}

/**
 * Ја враќа контакт е-поштата за објавата.
 * Прво од заштитената колекција contacts, потоа од старото поле во објавата.
 */
export async function getContactEmail(db, postId, postData) {
  try {
    const snap = await db.collection('contacts').doc(postId).get();
    if (snap.exists && snap.data().email) return snap.data().email;
  } catch (err) {
    console.warn('[Admin] contacts read failed:', err.message);
  }
  return postData?.email || null;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
