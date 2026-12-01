import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { MAX_ZOOM, TILE, distanceMeters, fitView, formatDistance, project, tileUrl, unproject } from '../lib/mercator';
import type { LatLng } from '../lib/mercator';

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  lines: string[];
  href?: string;
  hrefLabel?: string;
}

interface View extends LatLng {
  zoom: number;
}

// Tiles come from OpenStreetMap by default. For heavy use switch to a hosted tile service by setting
// window.HD_TILE_URL (see README): OpenStreetMap's free servers are for light use.
function tileTemplate(): string {
  const w = typeof window !== 'undefined' ? ((window as any).HD_TILE_URL as string | undefined) : undefined;
  return w || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
}

export function ShopMap({ pins, label, height = 340, locate = true }: { pins: MapPin[]; label: string; height?: number; locate?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: height });
  const [view, setView] = useState<View | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [me, setMe] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateMsg, setLocateMsg] = useState('');
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const viewRef = useRef<View | null>(null);
  viewRef.current = view;
  const template = tileTemplate();

  // Measure the box so tiles and markers are laid out for its real size.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pinKey = pins.map((p) => `${p.id}:${p.lat}:${p.lng}`).join('|');
  const fit = useCallback(
    (extra?: LatLng | null) => {
      const points: LatLng[] = pins.map((p) => ({ lat: p.lat, lng: p.lng }));
      if (extra) points.push(extra);
      setView(fitView(points, size.w, size.h));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pinKey, size.w, size.h],
  );

  // Fit once the box has a width, and again when the set of pins changes.
  useEffect(() => {
    if (size.w > 0) fit(me);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinKey, size.w > 0]);

  useEffect(() => {
    if (selected && !pins.some((p) => p.id === selected)) setSelected(null);
  }, [pinKey]);

  const zoomTo = useCallback((zoom: number, anchor?: { x: number; y: number }) => {
    setView((v) => {
      if (!v) return v;
      const z = Math.max(1, Math.min(MAX_ZOOM, zoom));
      if (z === v.zoom) return v;
      const a = anchor ?? { x: size.w / 2, y: size.h / 2 };
      const c = project(v, v.zoom);
      // The point under the anchor stays under it after zooming.
      const under = unproject(c.x - size.w / 2 + a.x, c.y - size.h / 2 + a.y, v.zoom);
      const u = project(under, z);
      const centre = unproject(u.x - a.x + size.w / 2, u.y - a.y + size.h / 2, z);
      return { ...centre, zoom: z };
    });
  }, [size.w, size.h]);

  // Mouse wheel zoom needs a non-passive listener so the page does not scroll as well.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const v = viewRef.current;
      if (v) zoomTo(v.zoom + (e.deltaY < 0 ? 1 : -1), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomTo]);

  function down(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button, a, .map-card')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!view) return;
    const c = project(view, view.zoom);
    drag.current = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, moved: false };
    if (pointers.current.size === 2) pinch.current = spread();
  }
  function spread() {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const ratio = spread() / pinch.current;
      if (ratio > 1.5 || ratio < 0.67) {
        zoomTo((view?.zoom ?? 14) + (ratio > 1 ? 1 : -1));
        pinch.current = spread();
      }
      return;
    }
    const d = drag.current;
    if (!d || !view) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (d.moved) setView({ ...unproject(d.cx - dx, d.cy - dy, view.zoom), zoom: view.zoom });
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
    if (pointers.current.size === 0) drag.current = null;
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (!view) return;
    const step = 80;
    const c = project(view, view.zoom);
    const pan = (dx: number, dy: number) => setView({ ...unproject(c.x + dx, c.y + dy, view.zoom), zoom: view.zoom });
    if (e.key === 'ArrowLeft') pan(-step, 0);
    else if (e.key === 'ArrowRight') pan(step, 0);
    else if (e.key === 'ArrowUp') pan(0, -step);
    else if (e.key === 'ArrowDown') pan(0, step);
    else if (e.key === '+' || e.key === '=') zoomTo(view.zoom + 1);
    else if (e.key === '-') zoomTo(view.zoom - 1);
    else return;
    e.preventDefault();
  }

  function findMe() {
    setLocateMsg('');
    if (!('geolocation' in navigator)) {
      setLocateMsg('This browser cannot share your location.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setMe(here);
        setLocating(false);
        fit(here);
      },
      (err) => {
        setLocating(false);
        setLocateMsg(err.code === 1 ? 'Location permission was denied. The map still works.' : 'Could not find your location. The map still works.');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }

  const tiles = useMemo(() => {
    if (!view || size.w === 0) return [];
    const z = view.zoom;
    const c = project(view, z);
    const left = c.x - size.w / 2;
    const top = c.y - size.h / 2;
    const n = 2 ** z;
    const out: { key: string; src: string; x: number; y: number }[] = [];
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + size.h) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.w) / TILE); tx++) {
        const wrapped = ((tx % n) + n) % n;
        out.push({ key: `${z}/${tx}/${ty}`, src: tileUrl(template, z, wrapped, ty), x: Math.round(tx * TILE - left), y: Math.round(ty * TILE - top) });
      }
    }
    return out;
  }, [view, size.w, size.h, template]);

  const place = (p: LatLng) => {
    if (!view) return null;
    const c = project(view, view.zoom);
    const q = project(p, view.zoom);
    return { x: Math.round(q.x - c.x + size.w / 2), y: Math.round(q.y - c.y + size.h / 2) };
  };
  const current = pins.find((p) => p.id === selected) ?? null;

  return (
    <div className="map-wrap">
      <div
        ref={box}
        className="map"
        style={{ height }}
        role="application"
        aria-label={`${label}. Drag to move, use plus and minus to zoom.`}
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button, a, .map-card')) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (view) zoomTo(view.zoom + 1, { x: e.clientX - r.left, y: e.clientY - r.top });
        }}
      >
        {tiles.map((t) => (
          <img key={t.key} className="tile" src={t.src} alt="" draggable={false} width={TILE} height={TILE} style={{ left: t.x, top: t.y }} onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')} />
        ))}
        {pins.map((p) => {
          const pos = place(p);
          if (!pos || pos.x < -40 || pos.y < -60 || pos.x > size.w + 40 || pos.y > size.h + 60) return null;
          return (
            <button
              key={p.id}
              className={`pin ${p.id === selected ? 'pin-on' : ''}`}
              style={{ left: pos.x, top: pos.y }}
              onClick={() => setSelected(p.id === selected ? null : p.id)}
              aria-label={`${p.title}${p.subtitle ? `, ${p.subtitle}` : ''}`}
              aria-pressed={p.id === selected}
            >
              <svg viewBox="0 0 30 40" width="30" height="40" aria-hidden="true">
                <path d="M15 39C15 39 2 24 2 14a13 13 0 0 1 26 0c0 10-13 25-13 25z" />
                <circle cx="15" cy="14" r="5" />
              </svg>
            </button>
          );
        })}
        {me && (() => {
          const pos = place(me);
          return pos ? <span className="me" style={{ left: pos.x, top: pos.y }} role="img" aria-label="Your location" /> : null;
        })()}
        <div className="map-ctl">
          <button onClick={() => view && zoomTo(view.zoom + 1)} aria-label="Zoom in" disabled={!view || view.zoom >= MAX_ZOOM}>+</button>
          <button onClick={() => view && zoomTo(view.zoom - 1)} aria-label="Zoom out" disabled={!view || view.zoom <= 1}>−</button>
          <button onClick={() => fit(me)} aria-label="Show all shops">⤢</button>
        </div>
        <a className="map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
      </div>
      {current && (
        <div className="map-card" role="dialog" aria-label={current.title}>
          <button className="map-close" onClick={() => setSelected(null)} aria-label="Close">×</button>
          <strong>{current.title}</strong>
          {current.subtitle && <p className="muted small">{current.subtitle}</p>}
          {me && <p className="small">{formatDistance(distanceMeters(me, current))} from you (straight line)</p>}
          {current.lines.map((l, i) => (
            <p key={i} className="small">{l}</p>
          ))}
          {current.href && <a href={current.href}>{current.hrefLabel ?? 'View shop'}</a>}
        </div>
      )}
      <div className="map-foot">
        {locate && (
          <button className="btn btn-small" onClick={findMe} disabled={locating}>
            {locating ? 'Finding you…' : me ? 'Update my location' : 'Show my location'}
          </button>
        )}
        {locateMsg && <span className="small muted" role="status">{locateMsg}</span>}
      </div>
    </div>
  );
}
