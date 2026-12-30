import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { api } from '../api';
import { Chip, ErrorNotice, Notice, useAction } from '../ui';

interface Row {
  row: number;
  name: string;
  brand: string | null;
  category: string | null;
  status: 'new_product' | 'existing_product' | 'duplicate_in_file' | 'error';
  matched_product?: string;
  aliases: string[];
  photo: boolean;
  errors: string[];
  warnings: string[];
}
interface Report {
  committed: boolean;
  new_categories: string[];
  columns: { found: Record<string, string>; ignored: string[] };
  summary: { rows: number; new_products: number; existing_products: number; skipped: number; errors: number; imported: number; photos: number };
  rows: Row[];
}

const TEMPLATE = 'Product,Brand,Category,Description,Other names,Photo link,Photo source page\nNike Air Max 90,Nike,Shoes,Classic sneaker,takkies; sneakers,,\nSamsung 256GB SSD,Samsung,Electronics,,solid state drive,,\n';
const STATUS: Record<Row['status'], { tone: 'ok' | 'warn' | 'bad' | 'mute'; label: string }> = {
  new_product: { tone: 'ok', label: 'New product' },
  existing_product: { tone: 'mute', label: 'Already in catalogue' },
  duplicate_in_file: { tone: 'mute', label: 'Repeated in file, skipped' },
  error: { tone: 'bad', label: 'Problem, will not import' },
};

// Preload the shared catalogue. No shop is involved: shops pick from it afterwards.
export function CatalogueImport() {
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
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
    if (/\.xlsx?$/i.test(file.name)) return setReadError('This is an Excel file. In Excel choose File, Save As, then "CSV UTF-8 (Comma delimited)", and pick that file.');
    if (file.size > 300_000) return setReadError('That file is too large. Split it into files of up to 200 products.');
    setCsv(await file.text());
    setFileName(file.name);
  }
  const run = async (doCommit: boolean, a: typeof check) => {
    const res = await a.run(() => api<Report>('POST', '/admin/imports/catalogue', { csv, commit: doCommit }));
    if (res) setReport(res.data);
  };
  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'catalogue-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
  const ready = report && !report.committed ? report.summary.new_products + report.summary.existing_products : 0;
  return (
    <>
      <p className="muted">
        Add products to the shared catalogue, with no shop attached. They are <strong>active</strong> straight away: shops pick them and set their own price, and customers see a
        product once a shop lists it. Running the same file again is safe: products already there are skipped, and only missing other names or a missing photo are added.
      </p>
      <p>
        Columns: <strong>Product</strong> (required), Brand, Category, Description, Other names (separate with ;), Photo link (https), Photo source page. New categories in the file are created. Up to 200 products per file.{' '}
        <button className="btn btn-small" onClick={downloadTemplate}>Download a template</button>
      </p>
      <div className="card form-grid">
        <label>
          <span>Spreadsheet file (CSV)</span>
          <input type="file" accept=".csv,text/csv,text/plain,.xlsx,.xls" onChange={pick} />
          <span className="muted small">{fileName ? `Chosen: ${fileName}` : 'The starter catalogue files are in worker/seed (starter-catalogue-1.csv and 2).'}</span>
        </label>
        {readError && <Notice kind="warn">{readError}</Notice>}
        <div>
          <button className="btn btn-primary" disabled={!csv || check.busy} onClick={() => run(false, check)}>
            {check.busy ? 'Checking…' : 'Check file'}
          </button>
        </div>
        <ErrorNotice error={check.error} />
      </div>
      {report && (
        <>
          {report.committed ? (
            <Notice kind="success">
              Done: {report.summary.imported} {report.summary.imported === 1 ? 'product' : 'products'} processed
              {report.summary.photos ? `, ${report.summary.photos} photo links added` : ''}. {report.summary.errors > 0 && `${report.summary.errors} rows had problems and were left out.`}
            </Notice>
          ) : (
            <Notice kind={report.summary.errors ? 'warn' : 'info'}>
              Checked {report.summary.rows} rows: {report.summary.new_products} new, {report.summary.existing_products} already in the catalogue, {report.summary.skipped} repeated, {report.summary.errors} with problems.
              {report.new_categories.length > 0 && ` New categories: ${report.new_categories.join(', ')}.`} Nothing has been saved yet.
            </Notice>
          )}
          {report.columns.ignored.length > 0 && <p className="muted small">Columns not used: {report.columns.ignored.join(', ')}</p>}
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Line</th><th>Product</th><th>Result</th></tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>
                      {r.name || <em>(empty)</em>}
                      {r.brand && <span className="muted"> · {r.brand}</span>}
                      {r.category && <span className="muted"> · {r.category}</span>}
                      {(r.aliases.length > 0 || r.photo) && <div className="muted small">{[r.aliases.length ? `${r.aliases.length} other names` : '', r.photo ? 'photo link' : ''].filter(Boolean).join(', ')}</div>}
                    </td>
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
              <button className="btn btn-primary" disabled={ready === 0 || commit.busy} onClick={() => run(true, commit)}>
                {commit.busy ? 'Importing…' : `Import ${ready} ${ready === 1 ? 'product' : 'products'}`}
              </button>
              {report.summary.errors > 0 && <span className="muted"> Rows with problems are left out. Fix them and import again.</span>}
            </p>
          )}
          <ErrorNotice error={commit.error} />
        </>
      )}
    </>
  );
}
