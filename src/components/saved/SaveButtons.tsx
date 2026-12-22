'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { SHARE_TEXT } from '@/lib/share';
import { useAccountLists } from '@/components/account/AccountSession';
import { browserFetcher, createAccountClient, saveTarget } from '@/lib/account-client';
import {
  CHANGED_EVENT, COLLECTION_KEY, WISHLIST_KEY, VOICE, addOwned, addWish, cleanCollection, cleanWishlist, loadCollection,
  loadWishlist, removeWish, setOwnedQty, trackCollectionEvent, updateList, type SetRef,
} from '@/lib/my-collection';

/** A note shown to the visitor. The shelf-full line links "Contact us" to the contact page (D-2026-10-30-04). */
function NoteText({ text }: { text: string }) {
  const link = 'Contact us';
  const at = text.indexOf(link);
  if (text !== VOICE.limitReached || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <Link href="/contact" className="underline">{link}</Link>
      {text.slice(at + link.length)}
    </>
  );
}
// The account client talks to the lists route with the page's own cookie (same origin).
const accountClient = createAccountClient(browserFetcher);

// Re-read when any button on the page, or another tab, changes the lists.
function useLists() {
  const [, setTick] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
    const bump = () => setTick((t) => t + 1);
    window.addEventListener(CHANGED_EVENT, bump);
    window.addEventListener('storage', bump);
    return () => { window.removeEventListener(CHANGED_EVENT, bump); window.removeEventListener('storage', bump); };
  }, []);
  return { ready };
}

/**
 * Heart on a set card or set page. With accounts on and a shared read on the page: a signed-in visitor saves to the
 * account; a signed-out visitor saves to this browser; an unknown or unavailable session saves nothing and is not
 * clickable. Without a shared read (accounts off, or a page without it) it saves to this browser, as before.
 */
export function HeartButton({ size = 'sm', ...ref }: SetRef & { size?: 'sm' | 'lg' }) {
  const { set, name } = ref;
  const { ready } = useLists();
  const acct = useAccountLists();
  const [note, setNote] = useState<string | null>(null);
  const accountOn = FEATURE_FLAGS.accountsEnabled && acct !== null;
  const target = accountOn ? saveTarget(acct.status) : 'browser';
  const saved = target === 'account'
    ? (acct?.lists?.wishlist.some((w) => w.set === set) ?? false)
    : ready && loadWishlist().some((w) => w.set === set);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);

  const onAccountClick = async () => {
    const now = new Date().toISOString();
    const r = saved ? await accountClient.remove('wishlist', set) : await accountClient.add('wishlist', set);
    if (r.status === 'limit') return setNote(VOICE.limitReached);
    if (r.status !== 'ok') return; // unavailable or signed out: say nothing, claim nothing
    if (saved) {
      acct?.changeLocal('wishlist', set, null);
      trackCollectionEvent('heart_remove', { page_type: 'sets_list', set_number: set });
      setNote(VOICE.heartRemoved);
    } else {
      acct?.changeLocal('wishlist', set, { set, qty: 1, added_at: now, name });
      trackCollectionEvent('heart_add', { page_type: 'sets_list', set_number: set });
      setNote(VOICE.heartAdded);
    }
  };

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault(); // the card around it is a link
    e.stopPropagation();
    if (target === 'none') return;
    if (target === 'account') { void onAccountClick(); return; }
    // Read, change and write in one step, so another tab's change is kept.
    const now = new Date().toISOString();
    const out = updateList(WISHLIST_KEY, cleanWishlist, (list) => {
      if (list.some((w) => w.set === set)) return { list: removeWish(list, set), result: 'removed' as const, changed: true };
      const r = addWish(list, ref, now);
      if (r.status === 'added') return { list: r.list, result: 'added' as const, changed: true };
      return { list, result: r.status as 'limit' | 'present', changed: false };
    });
    if (!out.ok || out.result === null) return; // storage refused: say nothing, so the page never claims a save
    if (out.result === 'limit') return setNote(VOICE.limitReached);
    if (out.result === 'removed') {
      trackCollectionEvent('heart_remove', { page_type: 'sets_list', set_number: set });
      setNote(VOICE.heartRemoved);
    } else if (out.result === 'added') {
      trackCollectionEvent('heart_add', { page_type: 'sets_list', set_number: set });
      setNote(VOICE.heartAdded);
    }
  };

  const dim = size === 'lg' ? 'w-11 h-11 text-2xl' : 'w-8 h-8 text-lg';
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={onClick}
        disabled={target === 'none'}
        title={saved ? undefined : VOICE.heartPrompt}
        aria-label={saved ? `Remove ${name} from your wishlist` : `Save ${name} to your wishlist`}
        className={`${dim} inline-flex items-center justify-center rounded-full bg-white/90 border border-border shadow-sm hover:border-primary transition-colors ${saved ? 'text-red-600' : 'text-gray-400'} disabled:opacity-50`}
      >
        <span aria-hidden="true">{saved ? '♥' : '♡'}</span>
      </button>
      {!saved && size === 'lg' && <span className="ml-2 text-xs text-gray-600 whitespace-nowrap">{VOICE.heartPrompt}</span>}
      {note && size !== 'lg' && <span role="status" className="sr-only"><NoteText text={note} /></span>}
      {/* Order 1944 item 4: a link to the guest wishlist once the set is saved. On the set page only, not inside a card link. */}
      {saved && size === 'lg' && FEATURE_FLAGS.guestWishlistPage && (
        <Link href="/wishlist" className="ml-2 self-center text-sm text-gray-700 underline whitespace-nowrap">{SHARE_TEXT.guestWishlistHeading}</Link>
      )}
      {note && size === 'lg' && (
        <span role="status" className="absolute left-0 top-full mt-1 z-10 whitespace-nowrap text-xs text-gray-600 bg-white border border-border rounded px-2 py-1 shadow-sm">
          <NoteText text={note} /> <Link href={FEATURE_FLAGS.myCollectionPage ? '/my' : '/wishlist'} className="underline">See your list</Link>
        </span>
      )}
    </span>
  );
}

/**
 * "Add to my collection" on a set page, with copies once it is there. With accounts on: a signed-in visitor adds to the
 * account; a signed-out visitor is asked to sign up (nothing added); an unknown or unavailable session shows nothing.
 * The copy counter is for the browser list only: the account has no quantity change yet, so an account copy shows
 * "In My Collection" without a counter.
 */
export function AddToCollectionButton(ref: SetRef) {
  const { set } = ref;
  const { ready } = useLists();
  const acct = useAccountLists();
  const [note, setNote] = useState<string | null>(null);
  const accountOn = FEATURE_FLAGS.accountsEnabled && acct !== null;
  const target = accountOn ? saveTarget(acct.status) : 'browser';
  const askForAccount = target === 'browser' && accountOn; // signed out, accounts on
  const qty = target === 'account'
    ? (acct?.lists?.collection.find((o) => o.set === set)?.qty ?? 0)
    : ready ? (loadCollection().find((o) => o.set === set)?.qty ?? 0) : 0;

  const change = (q: number) => {
    updateList(COLLECTION_KEY, cleanCollection, (list) => ({ list: setOwnedQty(list, set, q), result: null, changed: true }));
  };

  const addOnAccount = async () => {
    const now = new Date().toISOString();
    const r = await accountClient.add('collection', set, 1);
    if (r.status === 'limit') return setNote(VOICE.limitReached);
    if (r.status !== 'ok') return;
    acct?.changeLocal('collection', set, { set, qty: 1, added_at: now, name: ref.name });
    trackCollectionEvent('owned_add', { page_type: 'set', set_number: set });
    setNote(VOICE.ownedAdded);
  };

  const add = () => {
    if (askForAccount || target === 'none') return;
    if (target === 'account') { void addOnAccount(); return; }
    const now = new Date().toISOString();
    const out = updateList(COLLECTION_KEY, cleanCollection, (list) => {
      const r = addOwned(list, ref, now);
      if (r.status === 'added') return { list: r.list, result: 'added' as const, changed: true };
      return { list, result: r.status as 'limit' | 'present', changed: false };
    });
    if (!out.ok || out.result === null) return;
    if (out.result === 'limit') return setNote(VOICE.limitReached);
    if (out.result === 'added') {
      trackCollectionEvent('owned_add', { page_type: 'set', set_number: set });
      setNote(VOICE.ownedAdded);
    }
  };

  if (target === 'none') return null; // unknown or unavailable: nothing clickable, nothing claimed
  if (qty === 0 && askForAccount) {
    return <span className="text-sm text-gray-600"><Link href="/auth" className="underline">{VOICE.guestAddNote}</Link></span>;
  }
  if (qty === 0) {
    return (
      <span className="inline-flex flex-col gap-1">
        <button type="button" onClick={add} className="text-sm font-semibold px-3 py-2 rounded-lg border border-border hover:border-primary">
          Add to my collection
        </button>
        {note && <span role="status" className="text-xs text-gray-600"><NoteText text={note} /></span>}
      </span>
    );
  }
  if (target === 'account') {
    return <span className="inline-flex items-center gap-2 text-sm"><span className="font-semibold">In My Collection</span></span>;
  }
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className="font-semibold">In My Collection</span>
      <button type="button" aria-label={`One fewer copy of ${ref.name}`} onClick={() => change(qty - 1)} className="w-7 h-7 rounded border border-border">−</button>
      <span aria-live="polite">{qty}</span>
      <button type="button" aria-label={`One more copy of ${ref.name}`} onClick={() => change(qty + 1)} className="w-7 h-7 rounded border border-border">+</button>
      {note && <span role="status" className="text-xs text-gray-600">{note}</span>}
    </span>
  );
}
