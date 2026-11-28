import type { C3Product, C3Offer } from './types.js';

/**
 * Internal product representation (spec §8). Every field is mapped from a
 * verified Channel3 response — never invented. Missing data stays null and is
 * surfaced to the user as "Not specified" by the UI layer.
 */
export interface NormalizedProduct {
  id: string;
  title: string;
  brand: string | null;
  description: string | null;
  imageUrl: string | null;
  /** Buy link of the selected best offer */
  productUrl: string | null;
  /** Retailer domain of the selected best offer */
  merchant: string | null;
  price: number | null;
  currency: string | null;
  compareAtPrice: number | null;
  availability: 'InStock' | 'OutOfStock' | 'Unknown';
  condition: string | null;
  category: string | null;
  materials: string[];
  keyFeatures: string[];
  colors: string[];
  rating: { value: number; count: number } | null;
  variants: Array<{ name: string; values: string[] }>;
  structuredAttributes: Record<string, string[]>;
  offers: Array<{
    url: string;
    domain: string;
    price: number;
    compareAtPrice: number | null;
    currency: string;
    availability: string;
    condition: string | null;
  }>;
  source: 'channel3';
  retrievedAt: string;
}

function toBoolMain(img: { is_main_image?: boolean }): boolean {
  return img.is_main_image === true;
}

/** Cheapest in-stock offer; falls back to cheapest overall if none in stock. */
export function selectBestOffer(offers: C3Offer[]): { offer: C3Offer | null; inStock: boolean } {
  if (offers.length === 0) return { offer: null, inStock: false };
  const sorted = [...offers].sort(
    (a, b) => (a.price?.price ?? Number.MAX_SAFE_INTEGER) - (b.price?.price ?? Number.MAX_SAFE_INTEGER),
  );
  const inStock = sorted.find((o) => o.availability === 'InStock');
  if (inStock) return { offer: inStock, inStock: true };
  return { offer: sorted[0] ?? null, inStock: false };
}

/** Upgrade insecure image URLs — https pages block http images (mixed content). */
function httpsUpgrade(url: string): string {
  return url.replace(/^http:\/\//i, 'https://');
}

export function normalizeProduct(product: C3Product): NormalizedProduct {
  const { offer, inStock } = selectBestOffer(product.offers ?? []);
  const images = product.images ?? [];
  const mainImage = images.find(toBoolMain) ?? images[0];
  const attrEntries = Object.entries(product.structured_attributes ?? {});

  return {
    id: product.id,
    title: product.title,
    brand: product.brands?.[0]?.name ?? null,
    description: product.description ?? null,
    imageUrl: mainImage ? httpsUpgrade(mainImage.cleaned_url ?? mainImage.url) : null,
    productUrl: offer?.url ?? null,
    merchant: offer?.domain ?? null,
    price: offer?.price.price ?? null,
    currency: offer?.price.currency ?? null,
    compareAtPrice: offer?.price.compare_at_price ?? null,
    availability: offer ? (inStock ? 'InStock' : 'OutOfStock') : 'Unknown',
    condition: offer?.condition ?? null,
    category: product.category?.title ?? null,
    materials: product.materials ?? [],
    keyFeatures: product.key_features ?? [],
    colors: (product.colors ?? []).map((c) => c.hex),
    rating: product.ratings ? { value: product.ratings.value, count: product.ratings.count } : null,
    variants: (product.variants ?? offer?.variants)?.options ?? [],
    structuredAttributes: Object.fromEntries(
      attrEntries.map(([k, v]) => [k, Array.isArray(v) ? v : [v]]),
    ),
    offers: (product.offers ?? []).map((o) => ({
      url: o.url,
      domain: o.domain,
      price: o.price.price,
      compareAtPrice: o.price.compare_at_price,
      currency: o.price.currency,
      availability: o.availability,
      condition: o.condition ?? null,
    })),
    source: 'channel3',
    retrievedAt: new Date().toISOString(),
  };
}
