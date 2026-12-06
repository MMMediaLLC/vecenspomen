import { MemorialPost } from '../types';
import { auth } from './firebase';

type EmailType = 'approved' | 'rejected';

// Се повикува само од админ панелот. Серверот бара Firebase токен од администратор
// и сам ја чита адресата на семејството од базата.
export async function sendStatusEmail(type: EmailType, post: MemorialPost): Promise<void> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      console.warn('[Email] Not signed in - status email skipped');
      return;
    }
    await fetch('/api/send-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        type,
        post: {
          id: post.id,
          slug: post.slug,
          fullName: post.fullName,
          type: post.type,
          package: post.package,
          city: post.city,
        },
      }),
    });
  } catch (err) {
    // Email failure is non-critical - log and continue
    console.warn('[Email] Failed to send status email:', err);
  }
}
