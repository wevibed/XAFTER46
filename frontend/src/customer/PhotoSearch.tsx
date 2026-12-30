import { useEffect, useState } from 'react';
import { uploadFile } from '../api';
import { prepareImage } from '../lib/resizeImage';
import { Loading } from '../ui';
import { useOffline } from './offline';
import { WhereBar, roundCoord, useWhere } from './where';
import { ListingCard } from './parts';
import { Icon } from './icons';
import { usePhotoSource, takePendingPhoto } from './PhotoSource';
import { Problem, ResultsMap, SearchBox } from './pages';
import type { Listing, Option } from './types';

interface PhotoResult {
  identified: { name: string | null; brand: string | null; category: string | null; keywords: string[] };
  match: 'likely' | 'possible' | 'none';
  suggested_query: string | null;
  results: Listing[];
}

// Photograph or choose a product -> our server asks the vision model what it is -> we show catalogue
// matches and the shops that sell them. The photo is shrunk on the phone first and never saved.
export function PhotoSearch({ areas }: { areas: Option[] }) {
  const { offline } = useOffline();
  const where = useWhere();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<'preparing' | 'searching' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<PhotoResult | null>(null);
  const [mode, setMode] = useState<'list' | 'map'>('list');

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  async function handle(file: File) {
    setError(null);
    setResult(null);
    setBusy('preparing');
    try {
      const small = await prepareImage(file);
      setBlob(small);
      setPreviewUrl(URL.createObjectURL(small));
    } catch (err) {
      setBlob(null);
      setPreviewUrl(null);
      setError(err);
    } finally {
      setBusy(null);
    }
  }
  const src = usePhotoSource(handle);
  // A photo taken on the home page arrives here.
  useEffect(() => {
    const f = takePendingPhoto();
    if (f) void handle(f);
  }, []);

  async function search() {
    if (!blob) return;
    setError(null);
    setBusy('searching');
    try {
      const query: Record<string, string> = {};
      if (where) {
        query.lat = String(roundCoord(where.lat));
        query.lng = String(roundCoord(where.lng));
      }
      const res = await uploadFile<PhotoResult>('/search/photo', blob, query);
      setResult(res.data);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  const seen = result ? [result.identified.brand, result.identified.name].filter(Boolean).join(' ') : '';
  return (
    <>
      <a className="back" href="#/"><Icon name="back" />Back</a>
      <h1>Search by photo</h1>
      {offline && <div className="notice" role="alert">Photo search needs internet. You can still type a product name below.</div>}

      {!previewUrl && busy !== 'preparing' && (
        <button className="scan scan-sm" onClick={src.open} disabled={offline} aria-label="Scan a product with your camera">
          <Icon name="cam" />
          <span>Scan</span>
        </button>
      )}
      {busy === 'preparing' && <Loading what="Preparing your photo" />}

      {previewUrl && (
        <>
          <img className={`shot ${result ? 'shot-sm' : ''}`} src={previewUrl} alt="Your photo" />
          <div className="photo-actions">
            {!result && (
              <button className="main" onClick={search} disabled={busy !== null || offline}>
                {busy === 'searching' ? 'Looking…' : 'Find it'}
              </button>
            )}
            <button className="btn" onClick={src.open} disabled={busy !== null}>{result ? 'Try another photo' : 'Retake'}</button>
          </div>
        </>
      )}
      {busy === 'searching' && <Loading what="Looking at your photo" />}
      <Problem error={error} />
      <p className="muted small">Your photo is read, not saved.</p>

      {result && (
        <section aria-live="polite">
          {result.match === 'likely' && <h2>{seen || 'Best matches'}</h2>}
          {result.match === 'possible' && (
            <>
              <h2>Possible matches</h2>
              <p className="notice">Not sure{seen ? ` (it looks like: ${seen})` : ''}. Check these are what you want.</p>
            </>
          )}
          {result.match === 'none' && (
            <div className="empty">
              <strong>No match.</strong>
              <p className="muted">{seen ? `It looks like: ${seen}. ` : ''}Try typing it below, or retake the photo closer, in good light.</p>
            </div>
          )}
          {result.results.length > 0 && (
            <>
              <WhereBar />
              <div className="seg" role="group" aria-label="Show results as">
                <button className={mode === 'list' ? 'on' : ''} aria-pressed={mode === 'list'} onClick={() => setMode('list')}>List</button>
                <button className={mode === 'map' ? 'on' : ''} aria-pressed={mode === 'map'} onClick={() => setMode('map')}>Map</button>
              </div>
              {mode === 'map' ? (
                <ResultsMap listings={result.results} />
              ) : (
                <div className="listings">
                  {result.results.map((l) => (
                    <ListingCard key={l.listing_id} l={l} />
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      <h2 style={{ marginTop: 28 }}>Or type it</h2>
      <SearchBox areas={areas} initial={result?.suggested_query ?? ''} key={result?.suggested_query ?? 'none'} />
      {src.ui}
    </>
  );
}
