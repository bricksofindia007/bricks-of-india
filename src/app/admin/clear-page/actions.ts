'use server';

import { redirect } from 'next/navigation';
import { requireAdminForm } from '@/app/admin/require-admin';
import { ownPagePath, clearThisPage } from '@/lib/clear-page';

// Same sign-in and signed form field as the other admin actions. Refuses any address that is not our own site.
// The result comes back to the page as a query value (a form action returns nothing).
export async function clearPageAction(formData: FormData): Promise<void> {
  await requireAdminForm(formData, 'clear-page');
  const path = ownPagePath(String(formData.get('address') ?? ''));
  if (!path) redirect('/admin/clear-page?result=refused');
  const r = await clearThisPage(path);
  const q = new URLSearchParams({ result: 'cleared', store: String(r.storeCopies), edge: String(r.edgeCopies), edgeok: r.edgeOk ? '1' : '0', path });
  redirect(`/admin/clear-page?${q.toString()}`);
}
