import { api } from '../api';
import { parseHash, useAsync, useHash } from '../ui';
import { InstallHint, OfflineBanner } from './pwa';
import { Home, ProductPage, Results, ShopPage } from './pages';
import type { Option } from './types';

export function CustomerApp() {
  const hash = useHash();
  const { path, query } = parseHash(hash);
  const areas = useAsync(() => api<{ areas: Option[] }>('GET', '/areas'), []);
  const cats = useAsync(() => api<{ categories: Option[] }>('GET', '/categories'), []);
  const areaList = areas.data?.data.areas ?? [];
  const catList = cats.data?.data.categories ?? [];

  let page;
  if (path.length === 0) page = <Home areas={areaList} categories={catList} />;
  else if (path[0] === 'search') page = <Results query={query} areas={areaList} />;
  else if (path[0] === 'product' && path[1]) page = <ProductPage id={path[1]} key={path[1]} />;
  else if (path[0] === 'shop' && path[1]) page = <ShopPage slug={path[1]} key={path[1]} />;
  else
    page = (
      <p>
        Page not found. <a href="#/">Go to the home page</a>
      </p>
    );

  return (
    <div className="site">
      <header className="top">
        <a className="logo" href="#/">
          Harare <span>Discovery</span>
        </a>
        <span className="tag">Harare CBD</span>
      </header>
      <OfflineBanner />
      <InstallHint />
      <main>{page}</main>
      <footer className="foot">
        <p>
          Prices and stock come from shops and are checked by our team. They can change during the day, so call or WhatsApp the shop to
          confirm before you travel.
        </p>
      </footer>
    </div>
  );
}
