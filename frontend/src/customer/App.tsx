import { api } from '../api';
import { parseHash, useAsync, useHash } from '../ui';
import { InstallHint, OfflineBanner } from './pwa';
import { Home, ProductPage, Results, ShopPage } from './pages';
import { PhotoSearch } from './PhotoSearch';
import type { Option } from './types';

export function CustomerApp() {
  const hash = useHash();
  const { path, query } = parseHash(hash);
  const areas = useAsync(() => api<{ areas: Option[] }>('GET', '/areas'), []);
  const areaList = areas.data?.data.areas ?? [];

  let page;
  if (path.length === 0) page = <Home />;
  else if (path[0] === 'search') page = <Results query={query} areas={areaList} />;
  else if (path[0] === 'photo') page = <PhotoSearch areas={areaList} />;
  else if (path[0] === 'product' && path[1]) page = <ProductPage id={path[1]} key={path[1]} />;
  else if (path[0] === 'shop' && path[1]) page = <ShopPage slug={path[1]} key={path[1]} />;
  else
    page = (
      <p className="empty">
        Page not found. <a href="#/">Go home</a>
      </p>
    );

  return (
    <div className={`site ${path.length === 0 ? 'site-home' : ''}`}>
      <header className="top">
        <a className="logo" href="#/">
          Harare <span>Discovery</span>
        </a>
        <span className="tag">Harare CBD</span>
      </header>
      <OfflineBanner />
      <InstallHint />
      <main>{page}</main>
      {path.length > 0 && (
        <footer className="foot">
          <p>Prices and stock change during the day. Call or WhatsApp the shop to confirm.</p>
        </footer>
      )}
    </div>
  );
}
