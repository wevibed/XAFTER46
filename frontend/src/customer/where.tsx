import { useEffect, useState } from 'react';
import { api } from '../api';
import { useDebounced } from '../ui';

// Where the customer is. Kept only on this phone (never sent anywhere except as numbers on a search).
export type Where = { lat: number; lng: number; label: string };
const KEY = 'hd_where';
const EVENT = 'hd-where-changed';

export function readWhere(): Where | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && typeof v.label === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function saveWhere(w: Where | null) {
  try {
    if (w) localStorage.setItem(KEY, JSON.stringify(w));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage can be blocked: it then only lasts until the page is closed */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useWhere(): Where | null {
  const [w, setW] = useState<Where | null>(readWhere);
  useEffect(() => {
    const on = () => setW(readWhere());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return w;
}

// About 100 m, which is plenty for ranking and keeps the exact position private.
export const roundCoord = (n: number) => Math.round(n * 1000) / 1000;

type Place = { label: string; lat: number; lng: number; shops: number };

export function WhereBar() {
  const where = useWhere();
  const [changing, setChanging] = useState(false);
  const [text, setText] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [msg, setMsg] = useState('');
  const [locating, setLocating] = useState(false);
  const typed = useDebounced(text.trim(), 250);

  useEffect(() => {
    if (typed.length < 2) return setPlaces(null);
    let live = true;
    api<{ places: Place[] }>('GET', `/places?q=${encodeURIComponent(typed)}`).then(
      (r) => live && setPlaces(r.data.places),
      () => live && setPlaces([]),
    );
    return () => {
      live = false;
    };
  }, [typed]);

  const useGps = () => {
    setMsg('');
    if (!('geolocation' in navigator)) return setMsg('This phone cannot share its location. Type where you are instead.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        saveWhere({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'your location' });
        setChanging(false);
      },
      (err) => {
        setLocating(false);
        setMsg(err.code === 1 ? 'Location is switched off for this site. Type where you are instead.' : 'Could not find your location. Type where you are instead.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const [typing, setTyping] = useState(false);
  if (where && !changing) {
    return (
      <p className="wherebar" role="status">
        Nearest first from <strong>{where.label}</strong>.{' '}
        <button className="linklike" onClick={() => setChanging(true)}>
          Change
        </button>{' '}
        <button className="linklike" onClick={() => saveWhere(null)}>
          Stop
        </button>
      </p>
    );
  }
  return (
    <section className="wherebar card" aria-label="Where are you?">
      <strong>Nearest shops first?</strong>
      <div className="row">
        <button className="btn btn-small btn-primary" onClick={useGps} disabled={locating}>
          {locating ? 'Finding you…' : 'Use my location'}
        </button>
        <button className="btn btn-small" onClick={() => setTyping((t) => !t)} aria-expanded={typing}>
          Type a place
        </button>
        {where && (
          <button className="btn btn-small btn-quiet" onClick={() => setChanging(false)}>
            Cancel
          </button>
        )}
      </div>
      {(typing || (places && places.length > 0)) && (
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. 5th Avenue" aria-label="Type a street or building" autoFocus={typing} />
      )}
      {places && places.length > 0 && (
        <ul className="placelist">
          {places.map((p) => (
            <li key={p.label}>
              <button
                onClick={() => {
                  saveWhere({ lat: p.lat, lng: p.lng, label: p.label });
                  setChanging(false);
                  setText('');
                }}
              >
                {p.label} <span className="muted small">· {p.shops} shop{p.shops === 1 ? '' : 's'} here</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {places && places.length === 0 && <p className="muted small">No shop is mapped there yet. Try a nearby building.</p>}
      {msg && <p role="alert" className="muted small">{msg}</p>}
    </section>
  );
}
