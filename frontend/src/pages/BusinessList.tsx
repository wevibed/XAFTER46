import { useState } from 'react';
import { api } from '../api';
import type { BusinessRow } from '../types';
import { ErrorNotice, Loading, businessStatusChip, useAsync, useDebounced, verificationChip } from '../ui';

export function BusinessList() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [verification, setVerification] = useState('');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q, 250);

  const list = useAsync(() => {
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (dq) params.set('q', dq);
    if (status) params.set('status', status);
    if (verification) params.set('verification_status', verification);
    return api<{ businesses: BusinessRow[] }>('GET', `/admin/businesses?${params}`);
  }, [dq, status, verification, page]);

  const rows = list.data?.data.businesses ?? [];
  const total = list.data?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 20));

  return (
    <>
      <div className="row row-between">
        <h1>Businesses</h1>
        <a className="btn btn-primary" href="#/businesses/new">
          Register a business
        </a>
      </div>

      <div className="card filters">
        <div className="field">
          <label htmlFor="biz-q">Search by name</label>
          <input
            id="biz-q"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="biz-status">Status</label>
          <select
            id="biz-status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="pending">Pending</option>
            <option value="published">Published</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="biz-ver">Verification</label>
          <select
            id="biz-ver"
            value={verification}
            onChange={(e) => {
              setVerification(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="unverified">Unverified</option>
            <option value="pending">Pending</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      <ErrorNotice error={list.error} />
      {list.loading && !list.data && <Loading />}
      {list.data && rows.length === 0 && <p className="muted">No businesses match. Try clearing the filters.</p>}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Business</th>
                <th>Contact</th>
                <th>Status</th>
                <th>Verification</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td>
                    <a href={`#/businesses/${b.id}`}>{b.name}</a>
                  </td>
                  <td>{b.whatsapp || b.phone || <span className="muted">none</span>}</td>
                  <td>{businessStatusChip(b.status)}</td>
                  <td>{verificationChip(b.verification_status)}</td>
                  <td className="muted">{b.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > 20 && (
        <div className="row">
          <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span className="muted">
            Page {page} of {pages} ({total} businesses)
          </span>
          <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
