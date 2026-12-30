import { useState } from 'react';
import { api } from '../api';
import { ErrorNotice, Loading, Notice, useAction, useAsync } from '../ui';

interface Counts { shops: number; listings: number; products: number; products_in_use_by_real_shops: number; customer_contacts: number }
interface Removed { removed: { shops: number; listings: number; products: number }; kept_products: number }

// The fictional shops, prices and products from the demo seed. One button takes them out.
export function DemoData() {
  const counts = useAsync(() => api<Counts>('GET', '/admin/demo'), []);
  const [asking, setAsking] = useState(false);
  const [deleteProducts, setDeleteProducts] = useState(false);
  const [done, setDone] = useState<Removed | null>(null);
  const action = useAction();
  const c = counts.data?.data;
  const none = !!c && c.shops === 0 && c.products === 0;

  async function remove() {
    const res = await action.run(() => api<Removed>('POST', '/admin/demo/remove', { confirm: true, delete_products: deleteProducts }));
    if (res) {
      setDone(res.data);
      setAsking(false);
      setDeleteProducts(false);
      counts.reload();
    }
  }
  return (
    <section className="card" aria-label="Demo data">
      <h2>Demo data</h2>
      <ErrorNotice error={counts.error} />
      {counts.loading && !c && <Loading />}
      {done && (
        <Notice kind="success">
          Removed {done.removed.shops} demo shops and {done.removed.listings} demo prices.{' '}
          {done.removed.products > 0 ? `${done.removed.products} demo products deleted. ` : ''}
          {done.kept_products} products kept in your catalogue.
        </Notice>
      )}
      {none && !done && <p className="muted">No demo data in the system. Nothing to remove.</p>}
      {c && !none && (
        <>
          <p>
            <strong>{c.shops}</strong> demo shops, <strong>{c.listings}</strong> demo prices and <strong>{c.products}</strong> demo products are in the system.
            They are fictional, and customers can see them.
          </p>
          {!asking ? (
            <button className="btn btn-danger" onClick={() => setAsking(true)}>Remove demo data</button>
          ) : (
            <div className="subcard" role="alertdialog" aria-label="Confirm removing demo data">
              <p>
                This removes the demo shops and their prices for good. <strong>Real shops and their prices are not touched.</strong>
              </p>
              <label className="check">
                <input type="checkbox" checked={deleteProducts} onChange={(e) => setDeleteProducts(e.target.checked)} />
                <span>Also delete the demo products. Otherwise they stay as your starter catalogue.</span>
              </label>
              {deleteProducts && c.products_in_use_by_real_shops > 0 && <p className="muted small">{c.products_in_use_by_real_shops} stay, because a real shop already sells them.</p>}
              <div className="row">
                <button className="btn btn-danger" disabled={action.busy} onClick={remove}>{action.busy ? 'Removing…' : 'Yes, remove demo data'}</button>
                <button className="btn" disabled={action.busy} onClick={() => setAsking(false)}>Cancel</button>
              </div>
              <ErrorNotice error={action.error} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
