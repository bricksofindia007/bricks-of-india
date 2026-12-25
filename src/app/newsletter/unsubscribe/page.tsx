// The unsubscribe page. Opening the link shows a button and deletes nothing: mail scanners open links. The button posts
// to the route, which removes the one row. Not indexed.
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Unsubscribe | Bricks of India',
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage(props: {
  searchParams: Promise<{ t?: string; done?: string }>;
}) {
  const sp = await props.searchParams;
  if (sp.done === '1') {
    return (
      <main style={{ maxWidth: 560, margin: '64px auto', padding: 24, fontFamily: 'Arial, sans-serif', color: '#1a1a1a' }}>
        <h1 style={{ fontSize: 24 }}>Done.</h1>
        <p>If that address was on our list, it is off now. No questions, no guilt trips.</p>
        <p><a href="https://bricksofindia.com">Back to Bricks of India</a></p>
      </main>
    );
  }
  const t = sp.t ?? '';
  return (
    <main style={{ maxWidth: 560, margin: '64px auto', padding: 24, fontFamily: 'Arial, sans-serif', color: '#1a1a1a' }}>
      <h1 style={{ fontSize: 24 }}>Leave the newsletter?</h1>
      <p>One press and you are off the list. Nothing else changes.</p>
      <form method="post" action="/api/newsletter/unsubscribe">
        <input type="hidden" name="t" value={t} />
        <button
          type="submit"
          style={{ background: '#f59e0b', color: '#1a1a1a', fontWeight: 'bold', padding: '12px 24px', borderRadius: 8, border: 0, cursor: 'pointer' }}
        >
          Unsubscribe
        </button>
      </form>
    </main>
  );
}
