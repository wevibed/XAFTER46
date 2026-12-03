export type Freshness = 'recent' | 'aging' | 'stale' | 'unknown';

export interface Listing {
  listing_id: string;
  product_id: string;
  product_name: string;
  image_url: string | null;
  brand: string | null;
  category: string | null;
  business: { id: string; name: string; slug: string; phone: string | null; whatsapp: string | null };
  location: null | {
    id: string;
    area: string | null;
    area_slug: string | null;
    building: string | null;
    street_address: string | null;
    floor: string | null;
    shop_number: string | null;
    latitude: number | null;
    longitude: number | null;
    verification_status: string;
  };
  price: { amount: number; currency: string } | null;
  distance_m?: number | null;
  disputed?: boolean;
  availability: { status: string; freshness: Freshness; label: string; last_confirmed_at: string | null };
}

export interface ProductCardData {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  image_url: string | null;
  shop_count: number;
}

export interface ProductImage {
  id: string;
  url: string;
  alt_text: string | null;
  is_primary: boolean;
}

export interface ProductPageData {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  specifications: Record<string, unknown> | null;
  images: ProductImage[];
  listings: Listing[];
}

export interface ShopHours {
  weekday: number;
  opens_at: string | null;
  closes_at: string | null;
  is_closed: boolean;
}

export interface ShopLocation {
  id: string;
  area: { name: string; slug: string } | null;
  building_name: string | null;
  street_address: string | null;
  floor: string | null;
  shop_number: string | null;
  latitude: number | null;
  longitude: number | null;
  directions_note: string | null;
  is_primary: boolean;
  hours: ShopHours[];
}

export interface ShopPageData {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  phone: string | null;
  whatsapp: string | null;
  website: string | null;
  verified_at: string | null;
  locations: ShopLocation[];
  categories: { name: string; slug: string }[];
  products: Listing[];
  product_count: number;
  catalogue_last_updated: string | null;
}

export interface Option {
  id: string;
  name: string;
  slug: string;
}
