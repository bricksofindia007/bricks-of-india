import Link from 'next/link';

export type BrickColor = 'red' | 'blue' | 'green' | 'yellow' | 'navy' | 'saffron';

// Each pair keeps a text contrast of 4.5 to 1 or better.
const COLORS: Record<BrickColor, { bg: string; fg: string }> = {
  red: { bg: '#d9000a', fg: '#ffffff' },
  blue: { bg: '#006cb7', fg: '#ffffff' },
  green: { bg: '#117a07', fg: '#ffffff' },
  yellow: { bg: '#ffc72c', fg: '#1a2332' },
  navy: { bg: '#1a2332', fg: '#ffffff' },
  saffron: { bg: '#f7a800', fg: '#1a2332' },
};

/** A link shaped like a brick, studs on top. */
export function Brick({ href, color, title, sub, studs = 4 }: { href: string; color: BrickColor; title: string; sub: React.ReactNode; studs?: number }) {
  const { bg, fg } = COLORS[color];
  return (
    <Link href={href} className="group flex flex-col h-full focus-visible:outline-none" style={{ color: fg }}>
      <span aria-hidden="true" className="flex justify-around px-3">
        {Array.from({ length: studs }, (_, i) => (
          <span key={i} className="w-6 xs:w-7 h-[11px] rounded-t" style={{ background: bg, boxShadow: 'inset 0 3px 0 rgba(255,255,255,0.28)' }} />
        ))}
      </span>
      <span
        className="flex-1 block rounded-lg px-4 pt-4 pb-6 sm:px-5 sm:pt-5 transition-transform motion-safe:group-hover:-translate-y-0.5 group-focus-visible:ring-4 group-focus-visible:ring-boi-sky"
        style={{ background: bg, boxShadow: 'inset 0 -5px 0 rgba(0,0,0,0.16)' }}
      >
        <strong className="block font-heading text-[21px] sm:text-2xl leading-tight">{title}</strong>
        <span className="block mt-1.5 font-inter text-[15px] sm:text-base leading-snug">{sub}</span>
      </span>
    </Link>
  );
}
