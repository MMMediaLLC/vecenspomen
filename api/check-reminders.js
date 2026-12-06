// api/check-reminders.js
// Cron job - се извршува секој ден во 09:00 UTC
// Проверува дали има потсетници за праќање (40 дена, 6 месеци, 1 година)

import admin from 'firebase-admin';

let _db = null;

function getDb() {
  if (_db) return _db;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const serviceAccount = JSON.parse(raw.replace(/\\n/g, '\n'));
    if (!admin.apps.length) {
      admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    }
    _db = admin.firestore();
    return _db;
  } catch (err) {
    console.error('[Reminders] Firebase init failed:', err.message);
    return null;
  }
}

async function sendReminderEmail(post, reminderType) {
  const appUrl = (process.env.VITE_APP_URL || 'https://vecenspomen.mk').replace(/\/$/, '');
  const response = await fetch(`${appUrl}/api/send-email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-secret': process.env.INTERNAL_API_SECRET || '',
    },
    body: JSON.stringify({
      type: 'reminder',
      post: { ...post, reminderType },
    }),
  });
  if (!response.ok) {
    throw new Error(`send-email failed: ${await response.text()}`);
  }
}

// Проверува дали денешниот датум е во прозорецот за праќање на потсетникот
// Праќаме 7 дена пред точниот датум за да се стигне навреме
function isDue(scheduledDate) {
  const target = new Date(scheduledDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));
  // Прати на денот (diffDays === 0) или 1 ден по (diffDays === -1) за сигурност
  return diffDays >= -1 && diffDays <= 1;
}

function addDays(dateStr, days) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

export default async function handler(req, res) {
  // Верификација - само Vercel Cron може да го повика ова
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers['authorization'];
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!process.env.RESEND_API_KEY) {
    console.log('[Reminders] RESEND_API_KEY not set - skipping');
    return res.status(200).json({ skipped: true, reason: 'email_not_configured' });
  }

  const db = getDb();
  if (!db) {
    return res.status(500).json({ error: 'Database unavailable' });
  }

  try {
    // Само ТАЖНА ВЕСТ, Объавено, со dateOfDeath
    const snapshot = await db.collection('posts')
      .where('type', '==', 'ТАЖНА ВЕСТ')
      .where('status', '==', 'Објавено')
      .get();

    const results = [];

    for (const docSnap of snapshot.docs) {
      const post = { id: docSnap.id, ...docSnap.data() };
      if (!post.dateOfDeath) continue;
      // Е-поштата е во заштитената колекција contacts (или во старото поле)
      const contactSnap = await db.collection('contacts').doc(post.id).get();
      const email = (contactSnap.exists && contactSnap.data().email) || post.email;
      if (!email) continue;

      // Веќе пратени потсетници
      const remindersSent = post.remindersSent || [];

      const checks = [
        { type: '40_days',  scheduledDate: addDays(post.dateOfDeath, 33) },  // 7 дена пред 40-иот ден
        { type: '6_months', scheduledDate: addDays(post.dateOfDeath, 173) }, // 7 дена пред 6 месеци
        { type: '1_year',   scheduledDate: addDays(post.dateOfDeath, 358) }, // 7 дена пред 1 година
      ];

      for (const check of checks) {
        if (remindersSent.includes(check.type)) continue;
        if (!isDue(check.scheduledDate)) continue;

        try {
          await sendReminderEmail({
            id: post.id,
            slug: post.slug,
            fullName: post.fullName,
            email,
            dateOfDeath: post.dateOfDeath,
          }, check.type);

          // Означи го како пратен
          await docSnap.ref.update({
            remindersSent: admin.firestore.FieldValue.arrayUnion(check.type),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          results.push({ postId: post.id, fullName: post.fullName, reminderType: check.type, sent: true });
          console.log(`[Reminders] Sent ${check.type} for ${post.fullName} (${post.id})`);
        } catch (err) {
          console.error(`[Reminders] Failed for ${post.id} ${check.type}:`, err.message);
          results.push({ postId: post.id, reminderType: check.type, sent: false, error: err.message });
        }
      }
    }

    // ─── Потсетници од помени ───────────────────────────────────────────────
    // За починати без тажна вест кај нас (на пр. пред да постои сајтот):
    // од типот и датумот на објавениот помен се пресметува следниот помен.
    //   7 дена   → потсетник за 40 дена
    //   40 дена  → потсетник за 6 месеци
    //   6 месеци → потсетник за 1 година
    //   1 година → потсетник за 2 години
    // Секогаш 7 дена пред следниот помен.
    const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const withTaznaVest = new Set(snapshot.docs.map(d => norm(d.data().fullName)));

    const NEXT_FROM_POMEN = {
      '7 дена':   { type: '40_days',  days: 26 },   // смрт ≈ помен - 7;   40-ти ден ≈ помен + 33
      '40 дена':  { type: '6_months', days: 133 },  // смрт ≈ помен - 40;  6 месеци ≈ помен + 140
      '6 месеци': { type: '1_year',   days: 178 },  // смрт ≈ помен - 180; 1 година ≈ помен + 185
      '1 година': { type: '2_years',  days: 358 },  // 2 години ≈ помен + 365
    };

    const pomenSnap = await db.collection('posts')
      .where('type', '==', 'ПОМЕН')
      .where('status', '==', 'Објавено')
      .get();

    // Најнов помен по лице: потсетник се праќа само од последниот објавен помен
    const latestPomen = new Map();
    for (const d of pomenSnap.docs) {
      const data = d.data();
      if (!data.pomenDate) continue;
      const key = norm(data.fullName);
      const prev = latestPomen.get(key);
      if (!prev || String(data.pomenDate) > String(prev.data().pomenDate)) latestPomen.set(key, d);
    }

    for (const [key, docSnap] of latestPomen) {
      // Ако има тажна вест за истото лице, потсетниците веќе одат од неа
      if (withTaznaVest.has(key)) continue;

      const post = { id: docSnap.id, ...docSnap.data() };
      const next = NEXT_FROM_POMEN[post.pomenSubtype];
      if (!next) continue;

      const remindersSent = post.remindersSent || [];
      if (remindersSent.includes(next.type)) continue;
      if (!isDue(addDays(post.pomenDate, next.days))) continue;

      const contactSnap = await db.collection('contacts').doc(post.id).get();
      const email = (contactSnap.exists && contactSnap.data().email) || post.email;
      if (!email) continue;

      try {
        await sendReminderEmail({
          id: post.id,
          slug: post.slug,
          fullName: post.fullName,
          email,
        }, next.type);

        await docSnap.ref.update({
          remindersSent: admin.firestore.FieldValue.arrayUnion(next.type),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        results.push({ postId: post.id, fullName: post.fullName, reminderType: next.type, source: 'pomen', sent: true });
        console.log(`[Reminders] Sent ${next.type} (from pomen) for ${post.fullName} (${post.id})`);
      } catch (err) {
        console.error(`[Reminders] Failed (pomen) for ${post.id} ${next.type}:`, err.message);
        results.push({ postId: post.id, reminderType: next.type, source: 'pomen', sent: false, error: err.message });
      }
    }

    return res.status(200).json({ processed: snapshot.size + pomenSnap.size, sent: results.filter(r => r.sent).length, results });
  } catch (err) {
    console.error('[Reminders] Error:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
