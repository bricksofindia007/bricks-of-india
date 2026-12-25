'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu, X, Search, ChevronDown } from 'lucide-react';
import { TricolourStripe } from '@/components/ui/TricolourStripe';
import { YouTubeIcon, InstagramIcon } from '@/components/ui/SocialIcons';
import { WishlistButton } from '@/components/layout/WishlistButton';
import { LAB_TOOLS } from '@/lib/lab-tools';
import { BRAND } from '@/lib/brand';
import { FEATURE_FLAGS } from '@/lib/feature-flags';

type NavLink = { href: string; label: string };

const NAV_LINKS: NavLink[] = [
  { href: '/deals', label: 'Deals' },
  { href: '/sets', label: 'Sets' },
  { href: '/themes', label: 'Themes' },
  { href: '/upcoming-sets', label: 'Upcoming' },
  { href: '/minifig-hq', label: 'Minifig HQ' },
  // '/shareables' temporarily removed (2026-08-08) -- page content isn't
  // ready yet (see src/app/shareables/page.tsx's SHAREABLES_LIVE flag).
  // Re-add this entry when that flag flips back to true.
];

const READ_LINKS: (NavLink & { sub: string })[] = [
  { href: '/reviews', label: 'Reviews', sub: 'Honest. Opinionated. Wallet-aware.' },
  ...(FEATURE_FLAGS.brickStories ? [{ href: '/brick-stories', label: 'Brick Stories' }] : []).map((l) => ({ ...l, sub: 'Where every brick tells a story.' })),
  { href: '/guides', label: 'Guides', sub: 'Buying guides, how-tos, and LEGO wisdom.' },
  { href: '/news', label: 'News', sub: 'Everything happening in the LEGO world.' },
  { href: '/news?category=Opinion', label: 'Opinion', sub: 'No PR fluff. Just straight talk.' },
];

const LAB_LINKS = LAB_TOOLS.flatMap((t) => (t.status === 'live' && t.href ? [{ href: t.href, label: t.name, emoji: t.emoji }] : []));

const SIGN_IN = FEATURE_FLAGS.accountsEnabled && FEATURE_FLAGS.signInByEmail;

const isAt = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** Wordmark with the tagline under it, at every width. */
function Wordmark() {
  const outline = '2px 2px 0 var(--boi-navy), -1px -1px 0 var(--boi-navy), 1px -1px 0 var(--boi-navy), -1px 1px 0 var(--boi-navy)';
  const line = { fontFamily: 'var(--font-fredoka)', fontWeight: 700, textShadow: outline, lineHeight: 1 } as const;
  return (
    <Link href="/" className="shrink-0 block" aria-label={`Bricks of India. ${BRAND.tagline}`}>
      <span className="block" style={{ ...line, fontSize: '23px', color: 'var(--boi-yellow)' }}>BRICKS</span>
      <span className="block" style={{ ...line, fontSize: '16.5px', color: '#fff' }}>OF INDIA</span>
      <span className="block whitespace-nowrap" style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 500, fontSize: '11.5px', color: '#005a99', lineHeight: 1, marginTop: '4px' }}>
        {BRAND.tagline}
      </span>
    </Link>
  );
}

const ITEM = 'inline-flex items-center gap-1 min-h-[44px] px-[clamp(6px,0.85vw,13px)] whitespace-nowrap font-inter font-semibold text-boi-navy text-[clamp(15px,1.25vw,17px)] hover:underline decoration-2 underline-offset-4 decoration-[var(--boi-red)]';

/** A menu entry that opens a list. The list is always in the page, closed; it opens by pointer, click, touch or keyboard. */
function Drop({ label, active, children, wide }: { label: string; active: boolean; children: React.ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const pathname = usePathname();

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpen(true); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpen(false); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && e.relatedTarget) setOpen(false); }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        // With a mouse the list is already open when the click comes; the click keeps it open. Touch and keyboard toggle.
        onClick={(e) => setOpen((v) => ((e.nativeEvent as PointerEvent).pointerType === 'mouse' ? true : !v))}
        className={`${ITEM} ${active ? 'underline' : ''}`}
      >
        {label}
        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} onClick={() => setOpen(false)} className="absolute top-full left-0 z-50 pt-1.5">
        <div className={`bg-white rounded-2xl p-2 ${wide ? 'w-[330px]' : 'w-[270px]'}`} style={{ boxShadow: '0 14px 40px rgba(26,35,50,0.22)' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

const CHANNELS = [
  { href: BRAND.youtube, label: 'Bricks of India on YouTube', short: 'YouTube', Icon: YouTubeIcon, color: 'var(--boi-red)' },
  { href: BRAND.instagram, label: 'Bricks of India on Instagram', short: 'Instagram', Icon: InstagramIcon, color: 'var(--boi-navy)' },
];

export function Navbar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const home = pathname === '/';

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open]);

  // Every page but the home page also has the search button, so the full menu and the written-out heart start a little later there.
  const bar = home ? 'hidden min-[1170px]:flex' : 'hidden min-[1260px]:flex';
  const burger = home ? 'min-[1170px]:hidden' : 'min-[1260px]:hidden';
  const wide = home ? 'hidden min-[1320px]:inline' : 'hidden min-[1420px]:inline';
  const icon = 'w-11 h-11 items-center justify-center';
  const drawerLink = 'flex items-center min-h-[44px] font-heading text-xl text-boi-navy hover:underline';

  return (
    <header className="sticky top-0 z-50 bg-white">
      <div className="max-w-[1360px] mx-auto pl-[max(16px,env(safe-area-inset-left))] pr-[max(16px,env(safe-area-inset-right))] min-[1170px]:px-7">
        <div className="flex items-center gap-3.5 h-[72px]">
          <Wordmark />

          <nav aria-label="Main" className={`${bar} mx-auto`}>
            {NAV_LINKS.map(({ href, label }) => (
              <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} className={`${ITEM} ${isAt(pathname, href) ? 'underline' : ''}`}>{label}</Link>
            ))}
            <Drop label="Reviews &amp; Stories" active={READ_LINKS.some((l) => isAt(pathname, l.href))} wide>
              {READ_LINKS.map(({ href, label, sub }) => (
                <Link key={href} href={href} className="block rounded-[10px] px-4 py-2.5 hover:bg-[#eaf3fa] text-boi-navy">
                  <span className="block font-heading text-lg leading-tight">{label}</span>
                  <span className="block font-inter text-[15px] text-[#4a5568]">{sub}</span>
                </Link>
              ))}
            </Drop>
            <Drop label="The Lab" active={isAt(pathname, '/lab')}>
              {LAB_LINKS.map(({ href, label, emoji }) => (
                <Link key={href} href={href} className="flex items-center gap-2.5 rounded-[10px] px-4 min-h-[44px] hover:bg-[#eaf3fa] font-inter font-medium text-base text-boi-navy">
                  <span aria-hidden="true">{emoji}</span>{label}
                </Link>
              ))}
              <Link href="/lab" className="flex items-center rounded-[10px] px-4 min-h-[44px] hover:bg-[#eaf3fa] font-inter font-semibold text-base text-[#005a99]">See all Lab tools →</Link>
            </Drop>
            <Link href="/about" aria-current={pathname === '/about' ? 'page' : undefined} className={`${ITEM} ${pathname === '/about' ? 'underline' : ''}`}>About</Link>
            {/* My Collection: shown only while the page is live (decision D-2026-10-30-01). */}
            {FEATURE_FLAGS.myCollectionPage && <Link href="/my" aria-current={pathname === '/my' ? 'page' : undefined} className={`${ITEM} ${pathname === '/my' ? 'underline' : ''}`}>My Collection</Link>}
          </nav>

          <div className={`ml-auto ${home ? 'min-[1170px]:ml-0' : 'min-[1260px]:ml-0'} shrink-0 flex items-center gap-1`}>
            {!home && (
              <Link href="/search" aria-label="Search sets" className={`inline-flex ${icon} text-boi-navy`}><Search className="w-[23px] h-[23px]" strokeWidth={2.3} /></Link>
            )}
            {CHANNELS.map(({ href, label, Icon, color }) => (
              <a key={href} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className={`hidden min-[481px]:inline-flex ${icon}`} style={{ color }}><Icon className="w-[25px] h-[25px]" /></a>
            ))}
            <WishlistButton wideClass={wide} />
            {SIGN_IN && (
              <Link href="/auth" className="hidden min-[481px]:inline-flex items-center min-h-[44px] pl-3 font-inter font-semibold text-base text-boi-navy whitespace-nowrap hover:underline">Sign in</Link>
            )}
            <button
              type="button"
              className={`inline-flex ${burger} ${icon} text-boi-navy`}
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-controls="site-menu"
              aria-label={open ? 'Close menu' : 'Open menu'}
            >
              {open ? <X className="w-[26px] h-[26px]" /> : <Menu className="w-[26px] h-[26px]" />}
            </button>
          </div>
        </div>
      </div>

      <TricolourStripe height={5} />

      <nav id="site-menu" aria-label="Menu" hidden={!open} className={`${burger} absolute inset-x-0 top-full bg-white border-b border-border shadow-lg max-h-[calc(100dvh-77px)] overflow-y-auto`}>
        <div className="max-w-site mx-auto px-4 pt-3 pb-6 grid grid-cols-2 min-[700px]:grid-cols-4 gap-x-5 gap-y-4">
          <div>
            {NAV_LINKS.map(({ href, label }) => <Link key={href} href={href} className={drawerLink}>{label}</Link>)}
          </div>
          <div>
            {READ_LINKS.map(({ href, label }) => <Link key={href} href={href} className={drawerLink}>{label}</Link>)}
          </div>
          <div>
            <Link href="/lab" className={drawerLink}>The Lab</Link>
            {LAB_LINKS.map(({ href, label }) => (
              <Link key={href} href={href} className="flex items-center min-h-[44px] font-inter font-medium text-base text-boi-navy hover:underline">{label}</Link>
            ))}
          </div>
          <div>
            <Link href="/wishlist" className={drawerLink}>My Wishlist</Link>
            {FEATURE_FLAGS.myCollectionPage && <Link href="/my" className={drawerLink}>My Collection</Link>}
            {SIGN_IN && <Link href="/auth" className={drawerLink}>Sign in</Link>}
            <Link href="/about" className={drawerLink}>About</Link>
            <Link href="/contact" className={drawerLink}>Contact</Link>
            {CHANNELS.map(({ href, short, Icon }) => (
              <a key={href} href={href} target="_blank" rel="noopener noreferrer" className={`${drawerLink} gap-2.5`}><Icon className="w-5 h-5" />{short}</a>
            ))}
          </div>
        </div>
      </nav>
    </header>
  );
}
