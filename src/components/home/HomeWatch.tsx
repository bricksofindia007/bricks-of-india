'use client';

import { useEffect, useRef, useState } from 'react';
import { BRAND } from '@/lib/brand';
import { TrackedLink } from '@/components/analytics/TrackedLink';
import { YouTubeIcon, InstagramIcon } from '@/components/ui/SocialIcons';

type Video = { id: string; title: string };

function Player({ video, onClose }: { video: Video; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4" role="dialog" aria-modal="true" aria-label={video.title} onClick={onClose}>
      <div className="relative w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
        <button ref={close} type="button" onClick={onClose} className="absolute -top-12 right-0 min-h-[44px] px-3 text-white font-bold">x Close</button>
        <div className="relative rounded-xl overflow-hidden" style={{ aspectRatio: '16/9' }}>
          <iframe
            src={`https://www.youtube.com/embed/${video.id}?autoplay=1`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 w-full h-full"
          />
        </div>
      </div>
    </div>
  );
}

/** BOI's newest video, three picks, and the two channels. Nothing is loaded from YouTube's player before a click. */
export function HomeWatch({ newest, picks }: { newest: Video | null; picks: Video[] }) {
  const [playing, setPlaying] = useState<Video | null>(null);
  const play = (v: Video) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab opens YouTube, as any link does
    e.preventDefault();
    setPlaying(v);
  };
  const watch = (v: Video) => `https://www.youtube.com/watch?v=${v.id}`;

  return (
    <section id="watch" className="bg-boi-yellow px-4 py-10 sm:py-16">
      <div className="max-w-site mx-auto min-[1100px]:px-5">
        <div className="grid grid-cols-1 min-[800px]:grid-cols-2 gap-6 min-[800px]:gap-12 items-center">
          <a
            href={newest ? watch(newest) : BRAND.youtube}
            onClick={newest ? play(newest) : undefined}
            className="relative block rounded-2xl overflow-hidden bg-boi-navy focus-visible:outline focus-visible:outline-4 focus-visible:outline-primary"
            style={{ aspectRatio: '16/9' }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- already at the shown size */}
            <img
              src={newest ? `https://img.youtube.com/vi/${newest.id}/hqdefault.jpg` : '/home/banner-800.webp'}
              alt={newest ? newest.title : 'Bricks of India on YouTube'}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <span aria-hidden="true" className="absolute inset-0 grid place-items-center">
              <span className="grid place-items-center w-20 h-14 rounded-2xl" style={{ background: 'var(--boi-red)' }}>
                <svg className="w-8 h-8 text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
              </span>
            </span>
          </a>
          <div>
            <h2 className="font-heading text-boi-navy text-[31px] sm:text-[44px] leading-[1.08]">Watch before you buy</h2>
            <p className="font-inter text-boi-navy text-lg sm:text-xl mt-2">
              Set reviews, unboxings, and honest opinions on LEGO in India. No fluff. Just bricks.
            </p>
            <p className="font-inter text-boi-navy text-base mt-2 mb-6">
              On Instagram: set photos, building updates, and unhinged LEGO opinions at 2am.
            </p>
            <div className="flex flex-wrap gap-3.5">
              <TrackedLink
                event="click_youtube"
                params={{ location: 'home_video_section' }}
                href={BRAND.youtube}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 min-h-[52px] px-5 rounded-xl text-white font-heading text-lg"
                style={{ background: 'var(--boi-red)', boxShadow: '0 3px 0 var(--boi-red-dark)' }}
              >
                <YouTubeIcon className="w-6 h-6" /> Subscribe on YouTube
              </TrackedLink>
              <TrackedLink
                event="click_instagram"
                params={{ location: 'home_instagram_block' }}
                href={BRAND.instagram}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 min-h-[52px] px-5 rounded-xl text-white font-heading text-lg bg-boi-navy"
                style={{ boxShadow: '0 3px 0 #000' }}
              >
                <InstagramIcon className="w-5 h-5" /> Follow on Instagram
              </TrackedLink>
            </div>
          </div>
        </div>
        {picks.length > 0 && (
          <ul className="grid grid-cols-1 min-[800px]:grid-cols-3 gap-3.5 mt-6">
            {picks.map((v) => (
              <li key={v.id}>
                <a href={watch(v)} onClick={play(v)} className="flex items-center gap-3.5 h-full min-h-[64px] bg-white rounded-xl px-4 py-3.5 font-inter font-semibold text-base leading-snug text-boi-navy hover:underline">
                  <YouTubeIcon className="w-9 h-9 shrink-0 text-boi-red" />
                  <span className="flex-1">{v.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      {playing && <Player video={playing} onClose={() => setPlaying(null)} />}
    </section>
  );
}
