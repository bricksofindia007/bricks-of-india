import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { TrackedLink } from '@/components/analytics/TrackedLink';
import { TaglineWink } from '@/components/ui/Taglines';
import { YouTubeIcon, InstagramIcon } from '@/components/ui/SocialIcons';

const SIGN_IN = FEATURE_FLAGS.accountsEnabled && FEATURE_FLAGS.signInByEmail;

const GROUPS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: 'Shop',
    links: [
      { href: '/deals', label: 'Deals' },
      { href: '/sets', label: 'Sets' },
      { href: '/themes', label: 'Themes' },
      { href: '/upcoming-sets', label: 'Upcoming' },
      { href: '/compare', label: 'Compare prices' },
    ],
  },
  {
    title: 'Reviews & Stories',
    links: [
      { href: '/reviews', label: 'Reviews' },
      ...(FEATURE_FLAGS.brickStories ? [{ href: '/brick-stories', label: 'Brick Stories' }] : []),
      { href: '/guides', label: 'Guides' },
      { href: '/news', label: 'News' },
      { href: '/news?category=Opinion', label: 'Opinion' },
    ],
  },
  {
    title: 'Yours',
    links: [
      ...(FEATURE_FLAGS.guestWishlistPage ? [{ href: '/wishlist', label: 'My Wishlist' }] : []),
      ...(FEATURE_FLAGS.myCollectionPage ? [{ href: '/my', label: 'My Collection' }] : []),
      ...(SIGN_IN ? [{ href: '/auth', label: 'Sign in' }] : []),
      { href: '/lab', label: 'The Lab' },
      { href: '/minifig-hq', label: 'Minifig HQ' },
      { href: '/community', label: 'Community' },
    ],
  },
  {
    title: 'Bricks of India',
    links: [
      { href: '/about', label: 'About' },
      { href: '/contact', label: 'Contact' },
      ...(FEATURE_FLAGS.reviewPolicyPage ? [{ href: '/review-policy', label: 'Review policy' }] : []),
      { href: '/corrections', label: 'Corrections' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { href: '/legal/privacy', label: 'Privacy' },
      { href: '/legal/terms', label: 'Terms' },
      { href: '/legal/affiliate-disclosure', label: 'Affiliate disclosure' },
      { href: '/legal/disclaimer', label: 'Disclaimer' },
      ...(FEATURE_FLAGS.ageRulePage ? [{ href: '/legal/age-rule', label: 'Age rule' }] : []),
      ...(FEATURE_FLAGS.dataDeletionPage ? [{ href: '/legal/data-deletion', label: 'Delete your BOI account' }] : []),
    ],
  },
];

const HEAD = 'font-heading text-lg text-boi-yellow mb-1';
const LINK = 'inline-flex items-center gap-2 min-h-[44px] min-[1024px]:min-h-[36px] font-inter text-base text-white hover:underline';

export function Footer() {
  return (
    <footer className="px-4 text-white" style={{ background: 'var(--boi-footer)' }}>
      <div className="max-w-site mx-auto min-[1100px]:px-5 pt-10 pb-10">
        <div className="grid grid-cols-2 min-[700px]:grid-cols-3 min-[1024px]:grid-cols-[1.250fr_repeat(6,1fr)] gap-x-5 gap-y-7 border-t border-white/30 pt-9">
          <div className="col-span-2 min-[700px]:col-span-3 min-[1024px]:col-span-1">
            <Link href="/" className="inline-block font-heading leading-none">
              <span className="block text-[26px] text-boi-yellow">BRICKS</span>
              <span className="block text-[18px] text-white">OF INDIA</span>
            </Link>
            <p className="font-fredoka font-medium text-sm text-white mt-2">{BRAND.tagline}</p>
            <p className="font-inter text-[15px] text-white mt-2">India&apos;s first LEGO® price comparison</p>
          </div>

          {GROUPS.map(({ title, links }) => (
            <div key={title}>
              <h3 className={HEAD}>{title}</h3>
              <ul>
                {links.map(({ href, label }) => (
                  <li key={href}><Link href={href} className={LINK}>{label}</Link></li>
                ))}
              </ul>
            </div>
          ))}

          <div>
            <h3 className={HEAD}>Follow us</h3>
            <ul>
              <li>
                <TrackedLink
                  event="click_youtube"
                  params={{ location: 'footer_connect' }}
                  href={BRAND.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={LINK}
                >
                  <YouTubeIcon className="w-[18px] h-[18px] shrink-0" /> YouTube
                </TrackedLink>
              </li>
              <li>
                <TrackedLink
                  event="click_instagram"
                  params={{ location: 'footer_connect' }}
                  href={BRAND.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={LINK}
                >
                  <InstagramIcon className="w-[18px] h-[18px] shrink-0" /> Instagram
                </TrackedLink>
              </li>
            </ul>
          </div>
        </div>

        <p className="mt-9"><TaglineWink /></p>
        <p className="font-inter text-sm text-white mt-5">© 2026 Bricks of India. Built with LEGO® passion in Mumbai.</p>
        <p className="font-inter text-sm text-white mt-1">
          LEGO® is a trademark of the LEGO Group. This site is not affiliated with or endorsed by the LEGO Group.
        </p>
      </div>
    </footer>
  );
}
