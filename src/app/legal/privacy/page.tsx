import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { PrivacyAdditions } from '@/components/legal/LegalAdditions';

export const metadata: Metadata = buildMetadata({
  title: 'Privacy Policy',
  description: 'What Bricks of India collects (visit statistics, newsletter email), where it is stored, and how to access or delete your data.',
  path: '/legal/privacy',
});

export default function PrivacyPage() {
  return (
    <div className="bg-white min-h-screen">
      <div className="max-w-3xl mx-auto px-4 py-12">
        <h1 className="font-heading text-dark text-5xl mb-2">Privacy policy</h1>
        <p className="text-gray-400 text-sm mb-8">Last updated: December 2026</p>
        <div className="font-body space-y-6 text-gray-600 leading-relaxed">
          <section><h2 className="font-heading text-dark text-2xl mb-3">Analytics</h2><p>We use Google Analytics to collect visit statistics, such as pages viewed, session duration, device and browser type, and approximate location from your IP address. This data is used solely to improve the website.</p></section>
          <section><h2 className="font-heading text-dark text-2xl mb-3">Cookies</h2><p>This website uses cookies for analytics and site functionality. You can disable cookies in your browser settings, though some site features may not function correctly.</p></section>
          <section><h2 className="font-heading text-dark text-2xl mb-3">Email newsletter</h2><p>If you subscribe to our newsletter, we collect your email address. This is used only to send Bricks of India updates, deals, and LEGO® news. We do not sell, rent, or share your email address with third parties. You can unsubscribe at any time using the link in any email we send. We keep your email address until you unsubscribe. No clingy goodbyes.</p></section>
          <section><h2 className="font-heading text-dark text-2xl mb-3">Data storage</h2><p>Newsletter subscriber data is stored securely with trusted cloud service providers, which may store it outside India. We implement appropriate security measures to protect your data from unauthorized access.</p></section>
          <section><h2 className="font-heading text-dark text-2xl mb-3">Third parties</h2><p>We do not sell personal data to third parties. Period. We barely have time to look after our own data, let alone someone else&apos;s.</p></section>
          <section><h2 className="font-heading text-dark text-2xl mb-3">Your rights</h2><p>You have the right to access, correct, or delete your personal data held by us. To exercise these rights, contact us via the contact page. We comply with applicable data protection laws including GDPR and the Indian Information Technology Act.</p></section>
          <section><h2 className="font-heading text-dark text-2xl mb-3">Contact</h2><p>For privacy-related queries, use our <a href="/contact" className="text-accent-blue hover:underline">contact form</a>. Write to us and your message lands in our inbox. We keep it for up to 12 months in case the conversation has a sequel, then we delete it.</p></section>
          {FEATURE_FLAGS.accountsEnabled ? <PrivacyAdditions /> : null}
        </div>
      </div>
    </div>
  );
}
