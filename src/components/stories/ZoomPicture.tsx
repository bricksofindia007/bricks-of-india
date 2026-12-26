'use client';

import Image from 'next/image';
import { useRef } from 'react';
import type { StoryPicture } from '@/lib/brick-stories';

/** A picture that opens larger on tap. Escape, the button or a tap on the picture closes it. */
export function ZoomPicture({ picture }: { picture: StoryPicture }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-label={`Open larger: ${picture.alt}`}
        className="block w-full max-w-xl mx-auto my-8 rounded-2xl overflow-hidden border border-border cursor-zoom-in"
      >
        <Image src={picture.src} alt={picture.alt} width={picture.width} height={picture.height} className="w-full h-auto" loading="lazy" unoptimized />
      </button>
      <dialog ref={dialog} aria-label={picture.alt} className="m-0 p-0 w-screen h-[100dvh] max-w-none max-h-none overflow-auto bg-dark">
        <button
          type="button"
          onClick={() => dialog.current?.close()}
          className="fixed top-3 right-3 z-10 bg-white text-dark font-bold px-4 py-2 rounded-full shadow-lg"
        >
          Close
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={picture.src}
          alt={picture.alt}
          width={picture.width}
          height={picture.height}
          loading="lazy"
          onClick={() => dialog.current?.close()}
          className="block mx-auto h-auto max-w-none w-[max(100vw,720px)] md:w-[1080px] cursor-zoom-out"
        />
      </dialog>
    </>
  );
}
