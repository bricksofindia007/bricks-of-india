import type { Metadata } from 'next';
import Link from 'next/link';
import { buildMetadata } from '@/lib/metadata';

export const metadata: Metadata = buildMetadata({
  title: 'Legal',
  description: 'The legal pages for Bricks of India: affiliate disclosure, age rule, data deletion, disclaimer, privacy, terms and review policy.',
  path: '/legal',
});

// Link list only. The intro line is held in the PR description until Chat approves it.
export const LEGAL_LINKS: { href: string; label: string }[] = [
  { href: '/legal/affiliate-disclosure', label: 'Affiliate Disclosure' },
  { href: '/legal/age-rule', label: 'Age rule' },
  { href: '/legal/data-deletion', label: 'Delete your BOI account' },
  { href: '/legal/disclaimer', label: 'Disclaimer' },
  { href: '/legal/privacy', label: 'Privacy Policy' },
  { href: '/legal/terms', label: 'Terms of Use' },
  { href: '/review-policy', label: 'Review policy' },
];

export default function LegalIndexPage() {
  return (
    <div className="bg-white min-h-screen">
      <div className="max-w-3xl mx-auto px-4 py-12">
        <h1 className="font-heading text-dark text-5xl mb-8">LEGAL</h1>
        <ul className="font-body space-y-3 text-lg">
          {LEGAL_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="text-accent-blue underline">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
