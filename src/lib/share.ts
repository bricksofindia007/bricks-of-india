// Share registry and channel links. Pure: no browser, no network, no AI.
// Every Lab tool in lab-tools.ts carries share settings; Minifig HQ is registered here.
// Shared content is the page title and its link only. No name, email, account detail, browser data or rupee value.

import { LAB_TOOLS } from '@/lib/lab-tools';

export const SHARE_CHANNELS = ['whatsapp', 'facebook', 'instagram', 'email', 'copy'] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

// Channels shown to the visitor. Instagram (decision 21e) saves the browser-drawn card on the visitor's device; it never posts.
export const VISIBLE_CHANNELS: readonly ShareChannel[] = ['whatsapp', 'facebook', 'instagram', 'email', 'copy'];

export type ShareTarget = {
  id: string;        // closed list: the analytics 'tool' parameter takes only these ids
  title: string;     // shared as the line of text
  path: string;      // page-link fallback: the page's own path
  pageType: string;  // the analytics 'page_type' value (must be in PAGE_TYPES)
};

// Approved visible text (owner, 23 Oct 2026). Use exactly these strings.
export const SHARE_TEXT = {
  button: 'Time to blow your trumpet',
  sheetTitle: 'Pick where to send it.',
  previewCaption: 'Can you feel it',
  copied: 'Awesomeness is loading',
  collectionShared: 'Your list, shared. Take a bow',
  instagramFallback: 'Save the card, add it to your story. Time to make the world jealous',
  failureGeneral: 'That didn’t go through. Nothing’s lost. Try again, or copy the link.',
  failureNoApp: 'Nothing opened. Copy the link and send it yourself.',
  // Shared wishlist page (owner-approved 8 Nov, 14:38 IST). The metadata description reuses previewCaption.
  wishlistHeading: 'Somebody has plans for your wallet.',
  wishlistNoPrice: 'See the set page for prices',
  wishlistStart: 'Start your own wishlist',
  wishlistMetaTitle: 'A LEGO wishlist, shared with you',
  // Guest wishlist view at /wishlist (owner-approved 8 Nov, 15:07 IST). The count line uses setCountLabel() in wishlist-share.ts.
  guestWishlistHeading: 'My Wishlist',
  guestWishlistNote: 'Saved on this device only. Clear your browser and it vanishes, like your willpower in a LEGO store.',
  guestWishlistDescription: 'Your LEGO wishlist. Saved on this device, judged by nobody.',
} as const;

/**
 * Pure: on phones the phone's own share sheet comes first. A phone-first press needs a browser
 * share sheet and a touch-type pointer; anything else opens the channel list.
 */
export function shouldUseNativeShare(env: { canShare: boolean; coarsePointer: boolean }): boolean {
  return env.canShare === true && env.coarsePointer === true;
}

/** Pure: the control shows only when the share flag is explicitly true. */
export function shareEnabled(flags: { shareEnabled: boolean }): boolean {
  return flags.shareEnabled === true;
}

const MINIFIG_HQ: ShareTarget = { id: 'minifig-hq', title: 'Minifig HQ', path: '/minifig-hq', pageType: 'minifig_hq' };
// The guest wishlist view: registered so its share taps reach analytics. ShareMount is not mounted on /wishlist.
const GUEST_WISHLIST: ShareTarget = { id: 'guest-wishlist', title: SHARE_TEXT.guestWishlistHeading, path: '/wishlist', pageType: 'sets_list' };

/** Every shareable page: live Lab tools with a page, and Minifig HQ. Community and coming-soon tools have no tool page here. */
// The set page's share control. Its own path is set by the page; this entry only registers the analytics id.
// ShareMount mounts only under the Lab and Minifig layouts, so this entry is never mounted by path.
const SET_PAGE: ShareTarget = { id: 'set-page', title: 'LEGO set', path: '/sets', pageType: 'set' };

/** Every shareable page: live Lab tools with a page, and Minifig HQ. Community and coming-soon tools have no tool page here. */
export const SHARE_TARGETS: ShareTarget[] = [
  ...LAB_TOOLS.filter((t) => t.href !== null && t.id !== 'community').map((t) => ({
    id: t.id,
    title: t.name,
    path: t.href as string,
    pageType: 'lab',
  })),
  MINIFIG_HQ,
  GUEST_WISHLIST,
  SET_PAGE,
];

export const SET_PAGE_TARGET: ShareTarget = SET_PAGE;

export const SHARE_TARGET_IDS: readonly string[] = SHARE_TARGETS.map((t) => t.id);

/** Pure: the target for a path, or null. /lab/cmf-tracker redirects to /minifig-hq and is not registered. */
export function targetForPath(pathname: string): ShareTarget | null {
  const clean = pathname.replace(/\/$/, '') || '/';
  return SHARE_TARGETS.find((t) => t.path === clean) ?? null;
}

/**
 * Pure: the link a channel opens, or null where the channel has no link form.
 * whatsapp and facebook open a web page. email opens the visitor's own mail app; the site sends nothing.
 * instagram and copy have no link form (copy uses the clipboard; instagram uses the phone's share sheet with an image).
 */
export function channelLink(channel: ShareChannel, title: string, url: string): string | null {
  const text = `${title} ${url}`;
  switch (channel) {
    case 'whatsapp':
      return `https://wa.me/?text=${encodeURIComponent(text)}`;
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
    case 'email':
      return `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`;
    case 'instagram':
    case 'copy':
      return null;
  }
}
