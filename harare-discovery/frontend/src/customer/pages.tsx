import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import { ageLabel, Loading, useAsync } from '../ui';
import { useOffline } from './offline';
import { WhereBar, roundCoord, useWhere } from './where';
import { ShopMap } from './ShopMap';
import { pinsFromListings, pinsFromLocations } from './mapPins';
import { ContactButtons, DirectionsLink, ListingCard, Photo, Section, Price, Availability, whereText } from './parts';
import type { Option, ProductCardData, ProductPageData, ShopPageData } from './types';
import type { Listing } from './types';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function Problem({ error }: { error: unknown }) {
  const { offline } = useOffline();
  if (!error) return null;
  return (
    <div className="notice" role="alert">
      {offline
        ? 'You are offline and this page was not saved on your phone. Connect to the internet and try again.'
        : `${error instanceof Error ? error.message : 'Something went wrong.'} Please try again.`}
    </div>
  );
}

export function SearchBox({ initial = '', area = '', areas, large = false }: { initial?: string; area?: string; areas: Option[]; large?: boolean }) {
  const [q, setQ] = useState(initial);
  const [a, setA] = useState(area);
  function go(e: FormEvent) {
    e.preventDefault();
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (a) p.set('area', a);
    window.location.hash = `#/search?${p}`;
  }
  return (
    <form className={`searchbox ${large ? 'searchbox-large' : ''}`} onSubmit={go} role="search">
      <label className="sr-only" htmlFor="q">
        What are you looking for?
      </label>
      <input id="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a product, e.g. SSD, sofa, charger" maxLength={100} />
      {areas.length > 1 && (
        <>
          <label className="sr-only" htmlFor="area">
            Area
          </label>
          <select id="area" value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">All areas</option>
            {areas.map((x) => (
              <option key={x.id} value={x.slug}>
                {x.name}
              </option>
            ))}
          </select>
        </>
      )}
      <button className="btn btn-primary">Search</button>
    </form>
  );
}

function ProductCard({ p }: { p: ProductCardData }) {
  return (
    <a className="pcard" href={`#/product/${p.id}`}>
      <Photo src={p.image_url} name={p.name} />
      <div className="pcard-body">
        <strong>{p.name}</strong>
        <span className="muted small">{[p.brand, p.category].filter(Boolean).join(' · ') || ' '}</span>
        <span className="small">
          {p.shop_count} {p.shop_count === 1 ? 'shop' : 'shops'}
        </span>
      </div>
    </a>
  );
}

export function Home({ areas, categories }: { areas: Option[]; categories: Option[] }) {
  const products = useAsync(() => api<{ products: ProductCardData[] }>('GET', '/products?limit=24'), []);
  const list = products.data?.data.products ?? [];
  return (
    <>
      <section className="hero">
        <h1>Find it in Harare CBD before you walk there.</h1>
        <p>See which shops sell a product, the price, and when stock was last confirmed. Then call or WhatsApp the shop.</p>
        <SearchBox areas={areas} large />
        {categories.length > 0 && (
          <div className="chips" aria-label="Browse by category">
            {categories.map((c) => (
              <a key={c.id} className="cat" href={`#/search?category=${c.id}&cname=${encodeURIComponent(c.name)}`}>
                {c.name}
              </a>
            ))}
          </div>
        )}
      </section>
      <Section title="Products in shops now">
        <Problem error={products.error} />
        {products.loading && !products.data && <Loading />}
        {products.data && list.length === 0 && <p className="muted">No shops are listed yet. Check back soon.</p>}
        <div className="pgrid">
          {list.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      </Section>
    </>
  );
}

export function Results({ query, areas }: { query: URLSearchParams; areas: Option[] }) {
  const q = query.get('q') ?? '';
  const area = query.get('area') ?? '';
  const category = query.get('category') ?? '';
  const cname = query.get('cname') ?? '';
  const where = useWhere();
  const [picked, setPicked] = useState('auto'); // 'auto' = nearest when the customer's place is known
  const sort = picked === 'auto' ? (where ? 'nearest' : 'relevance') : picked === 'nearest' && !where ? 'relevance' : picked;
  const setSort = setPicked;
  const [inStockOnly, setInStockOnly] = useState(false);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  const key = `${q}|${area}|${category}|${sort}|${inStockOnly}|${where?.lat}|${where?.lng}`;
  const res = useAsync(() => {
    const p = new URLSearchParams({ limit: '50' });
    if (q) p.set('q', q);
    if (area) p.set('area', area);
    if (category) p.set('category_id', category);
    if (inStockOnly) p.set('availability', 'in_stock');
    if (sort === 'price_asc') {
      p.set('sort', 'price_asc');
      p.set('currency', 'USD');
    } else if (sort === 'freshness') p.set('sort', 'freshness');
    else if (sort === 'nearest') p.set('sort', 'nearest');
    if (where) {
      p.set('lat', String(roundCoord(where.lat)));
      p.set('lng', String(roundCoord(where.lng)));
    }
    return api<{ results: Listing[] }>('GET', `/search?${p}`);
  }, [key]);
  const results = res.data?.data.results ?? [];
  const total = res.data?.meta.total ?? 0;
  const title = q ? `“${q}”` : cname || 'All products';
  return (
    <>
      <SearchBox initial={q} area={area} areas={areas} />
      <div className="row-between results-head">
        <h1>
          {title}
          {res.data && <span className="muted count"> {total} {total === 1 ? 'result' : 'results'}</span>}
        </h1>
      </div>
      <WhereBar />
      <div className="toolbar">
        <label>
          Sort{' '}
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            {where && <option value="nearest">Nearest to me</option>}
            <option value="relevance">Best match</option>
            <option value="freshness">Recently confirmed</option>
            <option value="price_asc">Price, low to high (USD)</option>
          </select>
        </label>
        <div className="seg" role="group" aria-label="Show results as">
          <button className={mode === 'list' ? 'on' : ''} aria-pressed={mode === 'list'} onClick={() => setMode('list')}>List</button>
          <button className={mode === 'map' ? 'on' : ''} aria-pressed={mode === 'map'} onClick={() => setMode('map')}>Map</button>
        </div>
        <label className="check">
          <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} /> In stock only
        </label>
      </div>
      <Problem error={res.error} />
      {!res.loading && res.data?.meta.spelling && (
        <p className="spelling" role="status">
          Showing results for <strong>{res.data.meta.spelling.searched}</strong>. Nothing matched “{q}”.
        </p>
      )}
      {res.loading && !res.data && <Loading what="Searching" />}
      {res.data && results.length === 0 && (
        <div className="empty">
          <strong>Nothing found{q ? ` for “${q}”` : ''}.</strong>
          <p className="muted">Try a shorter word (for example “ssd” instead of the full name), or check the spelling. Not every shop is listed yet.</p>
        </div>
      )}
      {mode === 'map' && results.length > 0 && <ResultsMap listings={results} />}
      {mode === 'list' && (
        <div className="listings">
          {results.map((l) => (
            <ListingCard key={l.listing_id} l={l} />
          ))}
        </div>
      )}
    </>
  );
}

function ResultsMap({ listings, showProduct = true }: { listings: Listing[]; showProduct?: boolean }) {
  const { pins, missing } = pinsFromListings(listings, showProduct);
  return (
    <>
      {pins.length > 0 ? <ShopMap pins={pins} label="Map of shops with these results" /> : <p className="muted">None of these shops has a map position yet.</p>}
      {missing > 0 && pins.length > 0 && (
        <p className="muted small">
          {missing} {missing === 1 ? 'shop is' : 'shops are'} not shown because {missing === 1 ? 'its' : 'their'} position is not on the map yet. Use the list to see {missing === 1 ? 'it' : 'them'}.
        </p>
      )}
    </>
  );
}

export function ProductPage({ id }: { id: string }) {
  const res = useAsync(() => api<ProductPageData>('GET', `/products/${id}`), [id]);
  const [shown, setShown] = useState(0);
  const p = res.data?.data;
  if (res.loading && !p) return <Loading />;
  if (res.error || !p)
    return (
      <div className="empty">
        <strong>This product is not available.</strong>
        <p>
          <a href="#/">Back to search</a>
        </p>
      </div>
    );
  const main = p.images[shown] ?? p.images[0];
  const specs = p.specifications ? Object.entries(p.specifications) : [];
  const prices = p.listings.filter((l) => l.price).map((l) => l.price!);
  const sameCurrency = prices.length > 0 && prices.every((x) => x.currency === prices[0].currency);
  return (
    <>
      <p>
        <a href="#/">← Back to search</a>
      </p>
      <div className="product">
        <div className="gallery">
          <Photo src={main?.url ?? null} name={p.name} className="photo-large" />
          {p.images.length > 1 && (
            <div className="thumbs">
              {p.images.map((im, i) => (
                <button key={im.id} className={i === shown ? 'on' : ''} onClick={() => setShown(i)} aria-label={`Photo ${i + 1}`} aria-pressed={i === shown}>
                  <Photo src={im.url} name={p.name} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <h1>{p.name}</h1>
          <p className="muted">{[p.brand, p.category].filter(Boolean).join(' · ')}</p>
          {sameCurrency && (
            <p className="range">
              {prices.length === 1 ? (
                <>From one shop: <strong>{prices[0].currency} {prices[0].amount}</strong></>
              ) : (
                <>
                  Prices from <strong>{prices[0].currency} {Math.min(...prices.map((x) => x.amount))}</strong> to{' '}
                  <strong>{Math.max(...prices.map((x) => x.amount))}</strong>
                </>
              )}
            </p>
          )}
          {p.description && <p>{p.description}</p>}
          {specs.length > 0 && (
            <dl className="specs">
              {specs.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
      {pinsFromListings(p.listings, false).pins.length > 0 && (
        <Section title="Where to find it">
          <ResultsMap listings={p.listings} showProduct={false} />
        </Section>
      )}
      <Section title={`Shops that sell this (${p.listings.length})`}>
        {p.listings.length === 0 && <p className="muted">No shop lists this right now.</p>}
        <div className="shoprows">
          {p.listings.map((l) => (
            <article className="shoprow" key={l.listing_id}>
              <div>
                <a className="shopname" href={`#/shop/${l.business.slug}`}>
                  {l.business.name}
                </a>
                <p className="muted small">{whereText(l.location)}</p>
                <DirectionsLink business={l.business} loc={l.location} />
              </div>
              <div className="shoprow-mid">
                <Price price={l.price} />
                <Availability a={l.availability} />
              </div>
              <ContactButtons business={l.business} productName={p.name} listingId={l.listing_id} />
            </article>
          ))}
        </div>
      </Section>
    </>
  );
}

export function ShopPage({ slug }: { slug: string }) {
  const res = useAsync(() => api<ShopPageData>('GET', `/businesses/${slug}`), [slug]);
  const s = res.data?.data;
  if (res.loading && !s) return <Loading />;
  if (res.error || !s)
    return (
      <div className="empty">
        <strong>This shop is not available.</strong>
        <p>
          <a href="#/">Back to search</a>
        </p>
      </div>
    );
  return (
    <>
      <p>
        <a href="#/">← Back to search</a>
      </p>
      <header className="shophead">
        <h1>{s.name}</h1>
        <p className="verified">✓ Checked by Harare Discovery{s.verified_at ? ` on ${s.verified_at.slice(0, 10)}` : ''}</p>
        {s.categories.length > 0 && <p className="muted">{s.categories.map((c) => c.name).join(' · ')}</p>}
        {s.description && <p>{s.description}</p>}
        <ContactButtons business={s} productName="your products" />
        {s.catalogue_last_updated && <p className="muted small">Product list last updated {ageLabel(s.catalogue_last_updated)}.</p>}
      </header>
      {pinsFromLocations(s.name, s.slug, s.locations).length > 0 && (
        <Section title="Map">
          <ShopMap pins={pinsFromLocations(s.name, s.slug, s.locations)} label={`Map of ${s.name}`} height={280} />
        </Section>
      )}
      {s.locations.map((loc) => (
        <Section key={loc.id} title={loc.is_primary ? 'Where to find us' : 'Another branch'}>
          <p>{whereText(loc)}</p>
          {loc.street_address && <p className="muted">{loc.street_address}</p>}
          {loc.directions_note && <p className="muted">{loc.directions_note}</p>}
          <DirectionsLink business={s} loc={loc} />
          {loc.hours.length > 0 && (
            <table className="hours">
              <tbody>
                {[...loc.hours]
                  .sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7))
                  .map((h) => (
                    <tr key={h.weekday}>
                      <th scope="row">{DAYS[h.weekday]}</th>
                      <td>{h.is_closed ? 'Closed' : `${h.opens_at ?? '?'} – ${h.closes_at ?? '?'}`}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </Section>
      ))}
      <Section title={`Products (${s.product_count})`}>
        <div className="listings">
          {s.products.map((l) => (
            <ListingCard key={l.listing_id} l={l} />
          ))}
        </div>
      </Section>
    </>
  );
}
