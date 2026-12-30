import { useEffect, useState } from 'react';
import { clearSession, configure, savedApiBase, savedKey, setUnauthorizedHandler } from './api';
import { parseHash, useHash } from './ui';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { BusinessList } from './pages/BusinessList';
import { BusinessNew } from './pages/BusinessNew';
import { BusinessDetail } from './pages/BusinessDetail';
import { Products } from './pages/Products';
import { Setup } from './pages/Setup';
import { ImportPage } from './pages/Import';
import { Recheck } from './pages/Recheck';
import { Requests } from './pages/Requests';
import { Weekly } from './pages/Weekly';

const NAV = [
  { href: '#/', label: 'Overview', match: (p: string[]) => p.length === 0 },
  { href: '#/businesses', label: 'Businesses', match: (p: string[]) => p[0] === 'businesses' },
  { href: '#/recheck', label: 'Recheck', match: (p: string[]) => p[0] === 'recheck' },
  { href: '#/weekly', label: 'Weekly', match: (p: string[]) => p[0] === 'weekly' },
  { href: '#/requests', label: 'Requests', match: (p: string[]) => p[0] === 'requests' },
  { href: '#/products', label: 'Products', match: (p: string[]) => p[0] === 'products' },
  { href: '#/import', label: 'Import', match: (p: string[]) => p[0] === 'import' },
  { href: '#/setup', label: 'Setup', match: (p: string[]) => p[0] === 'setup' },
];

export function App() {
  const [signedIn, setSignedIn] = useState(() => {
    const key = savedKey();
    if (key) configure(savedApiBase(), key, false);
    return Boolean(key);
  });
  const hash = useHash();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession();
      setSignedIn(false);
    });
  }, []);

  if (!signedIn) return <Login onSignedIn={() => setSignedIn(true)} />;

  const { path, query } = parseHash(hash);

  let page;
  if (path.length === 0) page = <Overview />;
  else if (path[0] === 'businesses' && path[1] === 'new') page = <BusinessNew />;
  else if (path[0] === 'businesses' && path[1]) page = <BusinessDetail id={path[1]} key={path[1]} />;
  else if (path[0] === 'businesses') page = <BusinessList />;
  else if (path[0] === 'requests') page = <Requests tab={query.get('tab') === 'photos' ? 'photos' : 'requests'} key={query.get('tab') ?? 'requests'} />;
  else if (path[0] === 'products') page = <Products prefillName={query.get('name') ?? ''} />;
  else if (path[0] === 'import') page = <ImportPage businessId={query.get('business') ?? ''} />;
  else if (path[0] === 'recheck') page = <Recheck />;
  else if (path[0] === 'weekly') page = <Weekly />;
  else if (path[0] === 'setup') page = <Setup />;
  else page = <p>Page not found. <a href="#/">Go to overview</a></p>;

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">Harare Discovery <span>Operations</span></strong>
        <nav aria-label="Main">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className={n.match(path) ? 'active' : ''} aria-current={n.match(path) ? 'page' : undefined}>
              {n.label}
            </a>
          ))}
        </nav>
        <button
          className="btn btn-quiet"
          onClick={() => {
            clearSession();
            setSignedIn(false);
          }}
        >
          Sign out
        </button>
      </header>
      <main className="page">{page}</main>
    </div>
  );
}
