import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { api } from '../api';
import type { BusinessRow } from '../types';
import { Chip, ErrorNotice, Field, Loading, Notice, useAction, useAsync, useDebounced } from '../ui';
import { CatalogueImport } from './CatalogueImport';

interface Row {
  row: number;
  name: string;
  brand: string | null;
  category: string | null;
  price: number | null;
  currency: string | null;
  stock: string;
  status: 'new_product' | 'existing_product' | 'already_listed' | 'duplicate_in_file' | 'error';
  matched_product?: string;
  errors: string[];
  warnings: string[];
}
interface Report {
  committed: boolean;
  columns: { found: Record<string, string>; ignored: string[] };
  summary: { rows: number; new_products: number; existing_products: number; skipped: number; errors: number; imported: number };
  rows: Row[];
}

const TEMPLATE = 'Product,Brand,Category,Price,Currency,Stock,Code\nSamsung 256GB SSD,Samsung,Electronics,45,USD,,\nThree-seater sofa,,Furniture,320,USD,,\n';

const STATUS: Record<Row['status'], { tone: 'ok' | 'warn' | 'bad' | 'mute'; label: string }> = {
  new_product: { tone: 'ok', label: 'New product' },
  existing_product: { tone: 'ok', label: 'Matches existing product' },
  already_listed: { tone: 'mute', label: 'Already listed, skipped' },
  duplicate_in_file: { tone: 'mute', label: 'Repeated in file, skipped' },
  error: { tone: 'bad', label: 'Problem, will not import' },
};

function ShopImport({ businessId = '' }: { businessId?: string }) {
  const [shop, setShop] = useState(businessId);
  const [find, setFind] = useState('');
  const dfind = useDebounced(find, 250);
  const shops = useAsync(() => api<{ businesses: BusinessRow[] }>('GET', `/admin/businesses?limit=20${dfind ? `&q=${encodeURIComponent(dfind)}` : ''}`), [dfind]);
  // The chosen shop stays selectable even when a later search no longer lists it.
  const chosen = useAsync(() => (shop ? api<BusinessRow>('GET', `/admin/businesses/${shop}`) : Promise.resolve(null)), [shop]);
  const options = [...(shops.data?.data.businesses ?? [])];
  const chosenShop = chosen.data?.data;
  if (chosenShop && !options.some((b) => b.id === chosenShop.id)) options.unshift(chosenShop);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [confirmed, setConfirmed] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [readError, setReadError] = useState('');
  const check = useAction();
  const commit = useAction();

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    setReport(null);
    setReadError('');
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      setCsv('');
      setFileName('');
      setReadError('This is an Excel file. In Excel choose File, Save As, then "CSV UTF-8 (Comma delimited)", and pick that file.');
      return;
    }
    if (file.size > 300_000) {
      setReadError('That file is too large. Split it into files of up to 200 products.');
      return;
    }
    setCsv(await file.text());
    setFileName(file.name);
  }

  const body = (doCommit: boolean) => ({ business_id: shop, csv, default_currency: currency, stock_confirmed_today: confirmed, commit: doCommit });
  async function doCheck() {
    const res = await check.run(() => api<Report>('POST', '/admin/imports/products', body(false)));
    if (res) setReport(res.data);
  }
  async function doImport() {
    const res = await commit.run(() => api<Report>('POST', '/admin/imports/products', body(true)));
    if (res) setReport(res.data);
  }
  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const ready = report && !report.committed ? report.summary.new_products + report.summary.existing_products : 0;
  return (
    <>
      <p className="muted">
        Add many products to one shop at once. Imported products are added as <strong>pending</strong>: nothing is shown to customers until you review and
        publish it. Stock stays <strong>unknown</strong> unless you say it was confirmed today.
      </p>
      <p>
        Columns: <strong>Product</strong> (required), Brand, Category, Price, Currency, Stock, Code. Up to 200 products per file.{' '}
        <button className="btn btn-small" onClick={downloadTemplate}>
          Download a template
        </button>
      </p>

      <div className="card form-grid">
        <Field label="Find a shop" htmlFor="imp-find" hint="Type part of the name to narrow the list">
          <input id="imp-find" value={find} onChange={(e) => setFind(e.target.value)} maxLength={100} />
        </Field>
        <Field label="Shop" htmlFor="imp-shop">
          {shops.loading && !shops.data ? (
            <Loading />
          ) : (
            <select id="imp-shop" value={shop} onChange={(e) => { setShop(e.target.value); setReport(null); }}>
              <option value="">Choose a shop…</option>
              {options.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Spreadsheet file (CSV)" htmlFor="imp-file" hint={fileName ? `Chosen: ${fileName}` : 'In Excel: File, Save As, CSV UTF-8'}>
          <input id="imp-file" type="file" accept=".csv,text/csv,text/plain,.xlsx,.xls" onChange={pick} />
        </Field>
        <Field label="Currency when the file does not say" htmlFor="imp-cur">
          <select id="imp-cur" value={currency} onChange={(e) => { setCurrency(e.target.value); setReport(null); }}>
            <option value="USD">USD</option>
            <option value="ZWG">ZWG</option>
          </select>
        </Field>
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => { setConfirmed(e.target.checked); setReport(null); }} /> Stock values in this file were confirmed today
        </label>
        {readError && <Notice kind="warn">{readError}</Notice>}
        <div>
          <button className="btn btn-primary" disabled={!shop || !csv || check.busy} onClick={doCheck}>
            {check.busy ? 'Checking…' : 'Check file'}
          </button>
        </div>
        <ErrorNotice error={check.error} />
      </div>

      {report && (
        <>
          {report.committed ? (
            <Notice kind="success">
              Imported {report.summary.imported} {report.summary.imported === 1 ? 'product' : 'products'} as pending.{' '}
              {report.summary.skipped + report.summary.errors > 0 && `${report.summary.skipped + report.summary.errors} rows were not imported (see below). `}
              Review them on the shop page, then publish.
            </Notice>
          ) : (
            <Notice kind={report.summary.errors ? 'warn' : 'info'}>
              Checked {report.summary.rows} rows: {report.summary.new_products} new, {report.summary.existing_products} matching existing products,{' '}
              {report.summary.skipped} skipped, {report.summary.errors} with problems. Nothing has been saved yet.
            </Notice>
          )}
          {report.columns.ignored.length > 0 && <p className="muted small">Columns not used: {report.columns.ignored.join(', ')}</p>}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Line</th>
                  <th>Product</th>
                  <th>Price</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>
                      {r.name || <em>(empty)</em>}
                      {r.brand && <span className="muted"> · {r.brand}</span>}
                      {r.matched_product && r.matched_product !== r.name && <div className="muted small">Same as: {r.matched_product}</div>}
                    </td>
                    <td>{r.price === null ? '—' : `${r.currency} ${r.price}`}</td>
                    <td>
                      <Chip tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Chip>
                      {[...r.errors, ...r.warnings].map((m, i) => (
                        <div key={i} className="small">{m}</div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!report.committed && (
            <p>
              <button className="btn btn-primary" disabled={ready === 0 || commit.busy} onClick={doImport}>
                {commit.busy ? 'Importing…' : `Import ${ready} ${ready === 1 ? 'product' : 'products'}`}
              </button>
              {report.summary.errors > 0 && <span className="muted"> Rows with problems are left out. Fix them in the file and import again; products already added are skipped.</span>}
            </p>
          )}
          <ErrorNotice error={commit.error} />
        </>
      )}
    </>
  );
}

export function ImportPage({ businessId = '' }: { businessId?: string }) {
  const [mode, setMode] = useState<'catalogue' | 'shop'>(businessId ? 'shop' : 'catalogue');
  return (
    <>
      <h1>Import from a spreadsheet</h1>
      <div className="row" role="tablist">
        <button className={`btn btn-small ${mode === 'catalogue' ? 'btn-primary' : ''}`} role="tab" aria-selected={mode === 'catalogue'} onClick={() => setMode('catalogue')}>
          Catalogue (no shop)
        </button>
        <button className={`btn btn-small ${mode === 'shop' ? 'btn-primary' : ''}`} role="tab" aria-selected={mode === 'shop'} onClick={() => setMode('shop')}>
          One shop's price list
        </button>
      </div>
      {mode === 'catalogue' ? <CatalogueImport /> : <ShopImport businessId={businessId} />}
    </>
  );
}
