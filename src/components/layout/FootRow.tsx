import Link from 'next/link';

// One plain row of links at the foot of a page's content. The labels are the site's own words (the menu's or the page's own).
export type FootLink = { href: string; label: string };

export function FootRow({ links }: { links: FootLink[] }) {
  return (
    <div className="max-w-site mx-auto px-4 pb-10 flex flex-wrap gap-x-5 gap-y-2 font-inter text-sm font-semibold text-boi-navy">
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="underline underline-offset-4">
          {l.label}
        </Link>
      ))}
    </div>
  );
}
