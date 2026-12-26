import { FreshOnly } from '@/components/ui/FreshOnly';
import { formatPrice } from '@/lib/utils';
import { priceLineOne, priceLineTwo, priceMayShow, type PriceKind } from '@/lib/price-lines';

/** The two price lines on a card. Nothing is shown for a price past the freshness limit (checked on the server and in the browser). */
export function PriceLines({ price, mrp, pct, kind, names, scrapedAt, codeLine, big }: {
  price: number | null | undefined;
  mrp: number | null | undefined;
  pct?: number | null;
  kind: PriceKind;
  names: readonly string[];
  scrapedAt: string | null | undefined;
  /** The Toycra price with ABHINAV12, when it applies (toycraCodeLine). A third small line. */
  codeLine?: string | null;
  /** The big cards on the home page: the price in the heading font, at its former size. */
  big?: boolean;
}) {
  if (!priceMayShow(scrapedAt, names.length > 0)) return null;
  const one = priceLineOne({ price, mrp, pct });
  if (!one) return null;
  const two = priceLineTwo(kind, names);
  return (
    <FreshOnly scrapedAt={scrapedAt}>
      <div className="flex flex-col gap-0.5 min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <strong className={big ? 'font-heading text-boi-navy text-2xl sm:text-3xl leading-none' : 'font-price font-bold text-base text-deal-green'}>{formatPrice(one.price)}</strong>
          {one.strikeMrp != null && <s className="text-xs text-gray-500">{formatPrice(one.strikeMrp)}</s>}
          {one.off != null && <span className="text-xs font-bold text-deal-green">{one.off}% off</span>}
          {one.atMrp && <span className="text-xs text-gray-500">At MRP</span>}
          {one.mrpAbove != null && <span className="text-xs text-gray-500">MRP {formatPrice(one.mrpAbove)}</span>}
        </div>
        {two && <p className="text-xs text-gray-600 break-words">{two}</p>}
        {codeLine && <p className="text-xs text-gray-600 break-words">{codeLine}</p>}
      </div>
    </FreshOnly>
  );
}
