import type { Metadata } from 'next';
import Link from 'next/link';
import { buildMetadata } from '@/lib/metadata';
import { LEGAL_LINKS } from '@/lib/legal-links';

export const metadata: Metadata = buildMetadata({
  title: 'Legal',
  description: 'The legal pages for Bricks of India: affiliate disclosure, age rule, data deletion, disclaimer, privacy, terms and review policy.',
  path: '/legal',
});

export default function LegalIndexPage() {
  return (
    <div className="bg-white min-h-screen">
      <div className="max-w-3xl mx-auto px-4 py-12">
        <h1 className="font-heading text-dark text-5xl mb-8">LEGAL</h1>
        <p className="font-body text-gray-600 leading-relaxed mb-8">{"Yes, even a LEGO site has fine print. Here's all of it, in one place."}</p>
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
