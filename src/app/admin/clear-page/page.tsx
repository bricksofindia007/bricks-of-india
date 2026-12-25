import type { Metadata } from 'next';
import { cookies, type UnsafeUnwrappedCookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ADMIN_COOKIE, isValidAdminSession } from '@/lib/admin-session';
import { CsrfField } from '@/app/admin/csrf-field';
import { clearPageAction } from './actions';
import { otherPlacesNotice } from '@/lib/clear-page';

// Staff only. Not linked, not in the sitemap, not indexed.
export const metadata: Metadata = { title: 'Clear a page', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

type Result = { result?: string; store?: string; edge?: string; edgeok?: string; path?: string };

export default async function ClearPagePage(props: { searchParams: Promise<Result> }) {
  const sp = await props.searchParams;
  const session = (cookies() as unknown as UnsafeUnwrappedCookies).get(ADMIN_COOKIE)?.value;
  if (!(await isValidAdminSession(session))) redirect('/admin/pending');
  return (
    <div className="max-w-xl mx-auto px-4 py-10">
      <h1 className="font-heading text-2xl mb-4">Clear a page</h1>
      {sp.result === 'refused' && <p className="mb-4 text-sm">Not a page of our own site. Nothing was cleared.</p>}
      {sp.result === 'cleared' && (
        <p className="mb-4 text-sm">
          Cleared {sp.store} stored copies and {sp.edge} edge copies for {sp.path}
          {sp.edgeok === '0' ? ' (the edge copy could not be cleared here: the deploy version or the cache is not known in this runtime)' : ''}.
        </p>
      )}
      <form action={clearPageAction} className="flex flex-col gap-3">
        <CsrfField action="clear-page" />
        <label className="text-sm font-semibold">
          Address of a page on our site (a path such as /news/slug, or the full address)
          <input name="address" required className="mt-1 w-full border rounded px-3 py-2 font-normal" />
        </label>
        <p className="text-sm text-gray-600">{otherPlacesNotice()}</p>
        <button type="submit" className="self-start rounded bg-dark text-white px-4 py-2 font-semibold">Clear this page</button>
      </form>
    </div>
  );
}
