// Sample data for trying the API. Every shop, address, phone number and price here is
// made up. Run it only against a development database, never against production.

export type Call = (method: string, path: string, body?: unknown) => Promise<{ status: number; json: any }>;

const PHONE = '+263 77 000 0000'; // placeholder, not a real number

// Optional: attaches an illustrative picture to a product. Given the product name,
// returns nothing; failures should throw.
export type AttachImage = (productId: string, productName: string) => Promise<void>;

export async function seed(
  call: Call,
  attachImage?: AttachImage,
): Promise<{ businesses: number; products: number; listings: number }> {
  const must = async (method: string, path: string, body?: unknown) => {
    const res = await call(method, path, body);
    if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.json)}`);
    return res.json.data;
  };

  for (const name of ['Electronics', 'Furniture', 'Hardware']) {
    await must('POST', '/v1/admin/categories', { name });
  }

  const shops = [
    { name: 'Example Electronics', cats: ['electronics'], building: 'Example Building', floor: 'Ground Floor', shop: '24', lat: -17.8296, lng: 31.0529 },
    { name: 'Sample Tech Hub', cats: ['electronics'], building: 'Demo Arcade', floor: '1st Floor', shop: '7', lat: -17.8318, lng: 31.0489 },
    { name: 'Demo Furniture Mart', cats: ['furniture'], building: 'Sample House', floor: 'Ground Floor', shop: '12', lat: -17.8279, lng: 31.0547 },
  ];
  const businessIds: Record<string, string> = {};
  for (const s of shops) {
    const biz = await must('POST', '/v1/admin/businesses', {
      name: s.name,
      phone: PHONE,
      whatsapp: PHONE,
      description: 'Sample business for development',
      categories: s.cats,
      location: { area: 'harare-cbd', building_name: s.building, floor: s.floor, shop_number: s.shop, latitude: s.lat, longitude: s.lng, verification_status: 'confirmed_by_collector' },
    });
    await must('POST', `/v1/admin/businesses/${biz.id}/verify`, { decision: 'verified' });
    await must('PATCH', `/v1/admin/businesses/${biz.id}`, { status: 'published' });
    businessIds[s.name] = biz.id;
  }

  const products = [
    { name: 'Samsung 256GB SSD', brand: 'Samsung', category: 'electronics', aliases: ['solid state drive 256', 'samsung hard drive 256gb'] },
    { name: 'Samsung 500GB SSD', brand: 'Samsung', category: 'electronics', aliases: [] },
    { name: 'Laptop charger 65W', brand: 'Generic', category: 'electronics', aliases: ['laptop adapter'] },
    { name: 'Three-seater sofa', category: 'furniture', aliases: ['couch'] },
    { name: 'Wooden dining table', category: 'furniture', aliases: [] },
  ];
  const productIds: Record<string, string> = {};
  for (const p of products) {
    const created = await must('POST', '/v1/admin/products', p);
    productIds[p.name] = created.id;
    if (attachImage) await attachImage(created.id, p.name);
  }

  const listings: Array<[string, string, number, string, 'in_stock' | 'out_of_stock' | null]> = [
    ['Example Electronics', 'Samsung 256GB SSD', 45, 'USD', 'in_stock'],
    ['Sample Tech Hub', 'Samsung 256GB SSD', 48, 'USD', 'out_of_stock'],
    ['Example Electronics', 'Samsung 500GB SSD', 68, 'USD', null],
    ['Sample Tech Hub', 'Laptop charger 65W', 18, 'USD', 'in_stock'],
    ['Demo Furniture Mart', 'Three-seater sofa', 320, 'USD', 'in_stock'],
    ['Demo Furniture Mart', 'Wooden dining table', 210, 'USD', null],
  ];
  for (const [shop, product, price, currency, stock] of listings) {
    const listing = await must('POST', '/v1/admin/business-products', {
      business_id: businessIds[shop],
      product_id: productIds[product],
      price,
      currency,
      listing_status: 'published',
      source: 'seed',
    });
    if (stock) await must('POST', `/v1/admin/business-products/${listing.id}/availability`, { status: stock, source: 'seed' });
  }
  return { businesses: shops.length, products: products.length, listings: listings.length };
}
