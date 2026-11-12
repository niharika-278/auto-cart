/**
 * Channel3 API types — verified against the official docs (channel3.ai/docs, v1 API):
 *   POST /v1/search  https://channel3.ai/docs/api-reference/v1/search
 *   POST /v1/lookup  https://channel3.ai/docs/api-reference/v1/lookup-product
 * Only fields documented there are modelled; unknown fields are not invented.
 */

export interface C3Price {
  price: number;
  compare_at_price: number | null;
  currency: string;
}

export interface C3OfferVariants {
  options: Array<{ name: string; values: string[] }>;
  selected: Array<{ name: string; label: string }>;
}

export interface C3Offer {
  /** Buy link / product page at that retailer */
  url: string;
  /** Store domain, e.g. "retailer.com" */
  domain: string;
  price: C3Price;
  availability: 'InStock' | 'OutOfStock';
  condition?: 'new' | 'used' | 'refurbished' | null;
  max_commission_rate?: number;
  dimensions?: unknown;
  variants?: C3OfferVariants | null;
  structured_attributes?: Record<string, string | string[]>;
}

export interface C3Image {
  url: string;
  cleaned_url?: string | null;
  is_main_image?: boolean;
  shot_type?: string | null;
  alt_text?: string | null;
}

export interface C3Brand {
  id: string;
  name: string;
}

export interface C3Category {
  slug: string;
  title: string;
  path?: string;
  has_children?: boolean;
}

export interface C3Ratings {
  value: number;
  count: number;
  source_count?: number;
}

export interface C3Product {
  id: string;
  title: string;
  description?: string | null;
  brands?: C3Brand[];
  images?: C3Image[];
  category?: C3Category | null;
  gender?: 'male' | 'female' | 'unisex' | null;
  age?: string | null;
  materials?: string[] | null;
  key_features?: string[] | null;
  colors?: Array<{ hex: string; percentage: number }>;
  /** Price and buy links live on offers — not on the product. */
  offers: C3Offer[];
  variants?: C3OfferVariants | null;
  structured_attributes?: Record<string, string | string[]>;
  ratings?: C3Ratings | null;
}

export interface C3SearchFilters {
  price?: { min_price?: number; max_price?: number };
  availability?: Array<'InStock' | 'OutOfStock'>;
  conditions?: Array<'new' | 'used'>;
  brand_ids?: string[];
  exclude_brand_ids?: string[];
  website_ids?: string[];
  exclude_website_ids?: string[];
  category_ids?: string[];
  exclude_category_ids?: string[];
  attributes?: Record<string, string[]>;
  sale?: Array<'on_sale'>;
}

export interface C3SearchConfig {
  mode?: 'default' | 'keyword' | 'agentic';
  language?: string;
  country?: string;
  currency?: string;
  offer_refresh_timeout_ms?: number;
}

export interface C3SearchRequest {
  query?: string | null;
  /** Default 20, max 30 per official docs. */
  limit?: number;
  filters?: C3SearchFilters;
  config?: C3SearchConfig;
  page_token?: string | null;
}

export interface C3SearchResponse {
  products: C3Product[];
  next_page_token: string | null;
}

export interface C3LookupRequest {
  url: string;
  max_staleness_hours?: number;
  realtime_fetch?: boolean;
}

export interface C3LookupResponse {
  product: C3Product;
}
