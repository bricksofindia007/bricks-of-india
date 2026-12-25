'use client';

// Share card for My Collection and the wishlist. Renders nothing while shareEnabled is off.
// The card image is drawn in this browser from the set count only. Nothing is sent anywhere: the visitor saves the
// image or passes it to their own share sheet. The preview shows the card's own words and no rupee value.
// Failure behaviour: a failed draw or share shows a line and never blocks the page; it never claims a share was sent.

import { useRef, useState } from 'react';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { SHARE_TEXT, shareEnabled } from '@/lib/share';
import { cardCopy, cardFileName, drawShareCard, CARD_SIZES, type CardFormat, type ListKind } from '@/lib/share-card';
import { loadCardAssets, loadSetImages } from '@/lib/share-card-assets';

// imageUrls: the set pictures the page already holds, in list order. Up to four are drawn; any that fail to load are left out.
export function CollectionShare({ kind, count, imageUrls = [] }: { kind: ListKind; count: number; imageUrls?: (string | null)[] }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The set pictures are loaded when the visitor opens the share box, not on the page. The request itself is kept, so the box
  // and the button share one load, however fast they are used.
  const picturesRef = useRef<Promise<HTMLImageElement[]> | null>(null);

  function setPictures(): Promise<HTMLImageElement[]> {
    if (picturesRef.current === null) picturesRef.current = loadSetImages(imageUrls.filter((u): u is string => !!u));
    return picturesRef.current;
  }

  async function openBox() {
    setOpen(true);
    void setPictures();
  }

  if (!shareEnabled(FEATURE_FLAGS) || !FEATURE_FLAGS.shareCardImage) return null;

  async function buildCard(format: CardFormat): Promise<Blob | null> {
    const canvas = document.createElement('canvas');
    const { width, height } = CARD_SIZES[format];
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const copy = cardCopy(kind, count);
    const assets = await loadCardAssets(copy.mascot);
    const pictures = await setPictures();
    drawShareCard(ctx, format, copy, { ...assets, setImages: pictures });
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  }

  function download(blob: Blob, format: CardFormat) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cardFileName(kind, format);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function onSave() {
    setNote(null);
    try {
      const blob = await buildCard('square');
      if (!blob) throw new Error('no canvas');
      download(blob, 'square');
    } catch {
      setNote(SHARE_TEXT.failureGeneral);
    }
  }

  // Instagram has no link form, so the card goes out as an image: the story-format card through the phone's share sheet.
  // Where files cannot be shared, the story image is saved and the approved line tells the visitor what to do with it.
  async function onInstagram() {
    setNote(null);
    try {
      const blob = await buildCard('story');
      if (!blob) throw new Error('no canvas');
      const file = new File([blob], cardFileName(kind, 'story'), { type: 'image/png' });
      if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: SHARE_TEXT.collectionShared });
        return;
      }
      download(blob, 'story');
      setNote(SHARE_TEXT.instagramFallback);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setNote(SHARE_TEXT.failureGeneral);
    }
  }

  async function onShare() {
    setNote(null);
    try {
      const blob = await buildCard('square');
      if (!blob) throw new Error('no canvas');
      const file = new File([blob], cardFileName(kind, 'square'), { type: 'image/png' });
      if (typeof navigator.share !== 'function' || !navigator.canShare?.({ files: [file] })) {
        setNote(SHARE_TEXT.failureNoApp);
        return;
      }
      await navigator.share({ files: [file], title: SHARE_TEXT.collectionShared });
    } catch (err) {
      // The visitor closing the share sheet is not a failure worth a message.
      if ((err as Error).name !== 'AbortError') setNote(SHARE_TEXT.failureGeneral);
    }
  }

  return (
    <div className="mt-6 mb-6">
      <button
        type="button"
        onClick={openBox}
        className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-semibold"
      >
        {SHARE_TEXT.button}
      </button>

      {open && (
        <div role="dialog" aria-label={SHARE_TEXT.sheetTitle} className="mt-4 rounded-xl border border-neutral-200 p-4">
          <p className="font-semibold">{SHARE_TEXT.sheetTitle}</p>
          <p className="mt-2 text-sm">{cardCopy(kind, count).line}</p>
          <p className="mt-2 text-xs italic text-neutral-500">{SHARE_TEXT.previewCaption}</p>

          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={onShare} className="rounded-full border px-3 py-1 text-sm">Share the card</button>
            <button type="button" onClick={onInstagram} className="rounded-full border px-3 py-1 text-sm">Instagram</button>
            <button type="button" onClick={onSave} className="rounded-full border px-3 py-1 text-sm">Save the card</button>
          </div>

          {note && <p role="status" className="mt-3 text-sm">{note}</p>}

          <button type="button" onClick={() => { setOpen(false); setNote(null); }} className="mt-3 text-sm underline">
            Close
          </button>
        </div>
      )}
    </div>
  );
}
