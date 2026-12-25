import { BRAND } from './brand';
import { visitorPicture, NEWS_FALLBACK_PICTURE } from '@/lib/visitor-pictures';
import { isPriceFresh } from './price-freshness';

export const organizationSchema = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Bricks of India',
  slogan: BRAND.tagline,
  url: 'https://bricksofindia.com',
  logo: 'https://bricksofindia.com/brand/hero-banner.png',
  contactPoint: {
    '@type': 'ContactPoint',
    contactType: 'customer support',
    url: 'https://bricksofindia.com/contact',
    availableLanguage: ['English', 'Hindi'],
  },
  founder: {
    '@type': 'Person',
    name: 'Abhinav Bhargav',
    jobTitle: 'Founder',
  },
  sameAs: [
    'https://www.youtube.com/@BricksofIndia',
    'https://www.instagram.com/bricksofindia/',
  ],
};

export const websiteSchema = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Bricks of India',
  url: 'https://bricksofindia.com',
  potentialAction: {
    '@type': 'SearchAction',
    target: 'https://bricksofindia.com/search?q={search_term_string}',
    'query-input': 'required name=search_term_string',
  },
};

export const personSchema = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: 'Abhinav Bhargav',
  jobTitle: 'Founder, Bricks of India',
  contactPoint: {
    '@type': 'ContactPoint',
    contactType: 'customer support',
    url: 'https://bricksofindia.com/contact',
    availableLanguage: ['English', 'Hindi'],
  },
  url: 'https://bricksofindia.com/about',
  description:
    '20+ years in enterprise sales, marketing, and account management. Cornell University. Founder of Bricks of India.',
  sameAs: [
    'https://www.youtube.com/@BricksofIndia',
    'https://www.instagram.com/bricksofindia/',
    'https://www.linkedin.com/in/abhinavbhargav/',
  ],
  alumniOf: { '@type': 'EducationalOrganization', name: 'Cornell University' },
  worksFor: { '@type': 'Organization', name: 'Bricks of India' },
};

export const publisherSchema = {
  '@type': 'Organization',
  name: 'Bricks of India',
  logo: {
    '@type': 'ImageObject',
    url: 'https://bricksofindia.com/brand/hero-banner.png',
  },
} as const;

export const authorSchema = {
  '@type': 'Person',
  name: 'Abhinav Bhargav',
  jobTitle: 'Founder, Bricks of India',
  url: 'https://bricksofindia.com/about',
  sameAs: [
    'https://www.youtube.com/@BricksofIndia',
    'https://www.instagram.com/bricksofindia/',
    'https://www.linkedin.com/in/abhinavbhargav/',
  ],
} as const;

// ── Page-level schema builders ────────────────────────────────────────────────

type SetListItem = {
  name: string;
  set_number: string;
  image_url?: string | null;
  bestPrice: { price_inr: number; buy_url?: string | null } | null;
};

export function buildItemListSchema(
  name: string,
  total: number,
  items: SetListItem[],
  startPosition = 1,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: total,
    itemListElement: items.map((item, i) => {
      const priced = !!(item.bestPrice && item.bestPrice.price_inr > 0);
      // Only a set with a shop price is a product (Google needs an offer or a review on a product); other sets are plain things.
      const product: Record<string, unknown> = priced
        ? { '@type': 'Product', name: item.name, productID: item.set_number, brand: { '@type': 'Brand', name: 'LEGO' } }
        : { '@type': 'Thing', name: item.name };
      if (item.image_url) product.image = item.image_url;
      if (priced && item.bestPrice) {
        product.offers = {
          '@type': 'Offer',
          price: item.bestPrice.price_inr,
          priceCurrency: 'INR',
          url: item.bestPrice.buy_url,
          availability: 'https://schema.org/InStock',
        };
      }
      return { '@type': 'ListItem', position: startPosition + i, item: product };
    }),
  };
}

type StorePrice = {
  price_inr: number;
  product_url?: string | null;
  store_id: string;
  in_stock: boolean;
  scraped_at?: string | null;
};

type SetData = {
  name: string;
  set_number: string;
  image_url?: string | null;
  theme?: string | null;
  pieces?: number | null;
};

type ArticleData = {
  title: string;
  excerpt?: string | null;
  published_at: string;
  updated_at?: string | null;
  hero_image?: string | null;
  url?: string | null;
};

export function buildArticleSchema(article: ArticleData, type: 'NewsArticle' | 'Article' = 'NewsArticle') {
  return {
    '@context': 'https://schema.org',
    '@type': type,
    headline: article.title,
    description: article.excerpt,
    datePublished: article.published_at,
    dateModified: article.updated_at || article.published_at,
    image: visitorPicture(article.hero_image) ?? NEWS_FALLBACK_PICTURE,
    ...(article.url && { url: article.url }),
    author: authorSchema,
    publisher: publisherSchema,
  };
}

type FAQItem = { q: string; a: string };

export function buildFAQSchema(items: FAQItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

type ReviewData = {
  published_at: string;
  rating: number | null;
};

// Distinct from ReviewData above (used by buildReviewSchema for a
// news-article-derived rating) -- this is a real reviews-table row, joined
// via sets(*, reviews(*)) on /sets/[slug], which always has slug/excerpt.
type SetReviewData = {
  rating: number | null;
  slug: string;
  excerpt: string;
};

type ReviewedSet = {
  name?: string | null;
  set_number?: string | null;
} | null;

export function buildReviewSchema(
  review: ReviewData,
  title: string,
  set: ReviewedSet,
  activePrices: StorePrice[] = [],
  storeNames: Record<string, string> = {},
  slug?: string,
) {
  // A null rating (e.g. an IMPORT ONLY verdict — an availability call, not a
  // quality score) must not emit reviewRating at all. A `null`/`0` ratingValue
  // is invalid structured data Google will flag in Search Console, and it's
  // not even a plausible fallback — there is no rating to report.
  return {
    '@context': 'https://schema.org',
    '@type': 'Review',
    datePublished: review.published_at,
    author: authorSchema,
    publisher: {
      '@type': 'Organization',
      name: 'Bricks of India',
      url: 'https://bricksofindia.com',
    },
    ...(review.rating != null
      ? {
          reviewRating: {
            '@type': 'Rating',
            ratingValue: String(review.rating),
            bestRating: '5',
          },
        }
      : {}),
    itemReviewed: {
      '@type': 'Product',
      name: set?.name || title,
      sku: set?.set_number,
      brand: { '@type': 'Brand', name: 'LEGO' },
      ...(activePrices.length > 0 && {
        offers: buildAggregateOffer(activePrices, storeNames, `https://bricksofindia.com/reviews/${slug}`),
      }),
    },
  };
}

// Maps BOI's 4-tier editorial verdict (src/lib/lint.ts VALID_VERDICTS) to a
// 1-5 star scale for Review/Product schema. BUY NOW=5, IMPORT ONLY=4, WAIT=3,
// AVOID=1. Adjust here if you disagree — it's the only place this mapping lives.
export function verdictToRating(verdict: string | null): number | null {
  const map: Record<string, number> = { 'BUY NOW': 5, 'IMPORT ONLY': 4, WAIT: 3, AVOID: 1 };
  return verdict ? (map[verdict.toUpperCase()] ?? null) : null;
}

// Shared by buildProductSchema (/sets/ pages) and buildReviewSchema
// (/reviews/ pages' itemReviewed.Product) -- both compute the identical
// activePrices/storeNames shape from store_prices already, on-page, for
// their own price display; this is just the one JSON-LD rendering of that
// same data, factored out so the two call sites can't drift.
//
// #220: only rows that are in stock AND fresh (scraped <= PRICE_STALE_HOURS,
// the freshness window) are offers anyone can act on, so lowPrice/highPrice/offerCount come
// from those alone -- the same rows the page's best in-stock price uses. A
// sold-out store's cheaper price used to become lowPrice (/sets/71043 said
// 37799 while the only buyable price was 50399). When no row qualifies there
// is no AggregateOffer at all: each store is listed as a plain Offer marked
// OutOfStock, so the markup never advertises a price that can't be paid (G14).
export function buildAggregateOffer(
  activePrices: StorePrice[],
  storeNames: Record<string, string>,
  fallbackUrl: string,
  now: number = Date.now(),
) {
  const offer = (sp: StorePrice, availability: string) => ({
    '@type': 'Offer',
    price: sp.price_inr,
    priceCurrency: 'INR',
    url: sp.product_url || fallbackUrl,
    availability,
    seller: { '@type': 'Organization', name: storeNames[sp.store_id] ?? sp.store_id },
  });
  // A price of 0 or no price is not a real price (3 Oct 2026): such rows are left out, and with no real price at
  // all there is no offer in the markup.
  const priced = activePrices.filter((sp) => sp.price_inr != null && sp.price_inr > 0);
  const buyable = priced.filter((sp) => sp.in_stock && isPriceFresh(sp.scraped_at, now));
  if (buyable.length === 0) {
    return priced.length ? priced.map((sp) => offer(sp, 'https://schema.org/OutOfStock')) : undefined;
  }
  const prices = buyable.map((sp) => sp.price_inr);
  return {
    '@type': 'AggregateOffer',
    priceCurrency: 'INR',
    lowPrice: Math.min(...prices),
    highPrice: Math.max(...prices),
    offerCount: buyable.length,
    availability: 'https://schema.org/InStock',
    offers: buyable.map((sp) => offer(sp, 'https://schema.org/InStock')),
  };
}

export function buildProductSchema(
  set: SetData,
  activePrices: StorePrice[],
  slug: string,
  storeNames: Record<string, string>,
  description: string,
  review?: SetReviewData | null,
) {
  const hasPrices = activePrices.length > 0;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: set.name,
    sku: set.set_number,
    ...(visitorPicture(set.image_url) && { image: visitorPicture(set.image_url) }),
    description,
    brand: { '@type': 'Brand', name: 'LEGO' },
    ...(review?.rating != null && {
      review: {
        '@type': 'Review',
        reviewRating: {
          '@type': 'Rating',
          ratingValue: String(review.rating),
          bestRating: '5',
        },
        author: { '@type': 'Organization', name: 'Bricks of India' },
        reviewBody: review.excerpt,
        url: `https://bricksofindia.com/reviews/${review.slug}`,
      },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: String(review.rating),
        bestRating: '5',
        worstRating: '1',
        reviewCount: '1',
      },
    }),
    ...(hasPrices && {
      offers: buildAggregateOffer(activePrices, storeNames, `https://bricksofindia.com/sets/${slug}`),
    }),
  };
}
