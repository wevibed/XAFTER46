export interface Category {
  id: string;
  name: string;
  slug: string;
}

export interface Area {
  id: string;
  name: string;
  slug: string;
  city: string;
}

export interface Hours {
  weekday: number; // 0 = Sunday ... 6 = Saturday
  opens_at: string | null;
  closes_at: string | null;
  is_closed: boolean;
}

export interface Location {
  id: string;
  city: string;
  area: { name: string; slug: string } | null;
  building_name: string | null;
  street_address: string | null;
  floor: string | null;
  shop_number: string | null;
  latitude: number | null;
  longitude: number | null;
  directions_note: string | null;
  verification_status: string;
  is_primary: boolean;
  hours: Hours[];
}

export interface BusinessRow {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  whatsapp: string | null;
  status: string;
  verification_status: string;
  source: string;
  created_at: string;
  updated_at?: string;
}

export interface Business extends BusinessRow {
  description: string | null;
  email: string | null;
  website: string | null;
  verified_at: string | null;
  locations: Location[];
  categories: Category[];
  listing_counts: Record<string, number>;
}

export interface ListingRow {
  id: string;
  business_id: string;
  business_name: string;
  product_id: string;
  product_name: string;
  price: number | null;
  currency: string | null;
  availability_status: string;
  last_confirmed_at: string | null;
  freshness: 'recent' | 'aging' | 'stale' | 'unknown';
  listing_status: string;
  source: string;
  image_url: string | null;
}

export interface ProductRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  brand: string | null;
  category: string | null;
  listing_count: number;
  image_url: string | null;
}

export interface ProductImage {
  id: string;
  url: string;
  alt_text: string | null;
  is_primary: boolean;
  bytes: number;
}

export interface ProductDetail {
  id: string;
  name: string;
  status: string;
  brand: string | null;
  category: string | null;
  aliases: string[];
  images: ProductImage[];
}

export interface Dashboard {
  businesses: { total: number; published: number; unverified: number };
  products: number;
  listings: { total: number; published: number; awaiting_review: number; availability_unknown: number };
  requests_waiting: number;
  products_without_photo: number;
  pending_imports: number;
  searches_last_7_days: number;
}

export interface Meta {
  total?: number;
  page?: number;
  limit?: number;
  spelling?: { searched: string; original: string }; // set when the search was corrected for spelling
}
