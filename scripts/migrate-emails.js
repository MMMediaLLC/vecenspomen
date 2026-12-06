// scripts/migrate-emails.js
// Еднократно: ја преместува е-поштата на семејствата од јавните објави
// во заштитената колекција contacts/{postId}, па го брише полето од објавата.
//
// Стартување (локално, со сервисната сметка на Firebase):
//   node scripts/migrate-emails.js ./pateka/do/serviceAccount.json          (само преглед)
//   node scripts/migrate-emails.js ./pateka/do/serviceAccount.json --apply  (вистински пренос)

import admin from 'firebase-admin';
import { readFileSync } from 'fs';

const [, , keyPath, flag] = process.argv;
if (!keyPath) {
  console.error('Употреба: node scripts/migrate-emails.js <serviceAccount.json> [--apply]');
  process.exit(1);
}
const apply = flag === '--apply';

admin.initializeApp({
  credential: admin.credential.cert(JSON.parse(readFileSync(keyPath, 'utf8'))),
});
const db = admin.firestore();

const snap = await db.collection('posts').get();
let moved = 0;

for (const docSnap of snap.docs) {
  const email = docSnap.data().email;
  if (!email) continue;
  moved++;
  console.log(`${apply ? 'Пренесувам' : 'Би пренел'}: ${docSnap.id} (${docSnap.data().fullName || ''})`);
  if (apply) {
    await db.collection('contacts').doc(docSnap.id).set({ email, migratedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    await docSnap.ref.update({ email: admin.firestore.FieldValue.delete() });
  }
}

console.log(`\nВкупно објави: ${snap.size}, со е-пошта: ${moved}${apply ? ' (пренесени)' : ' (ништо не е сменето, додадете --apply)'}`);
process.exit(0);
