import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { distanceMeters, fitView, formatDistance, project, tileUrl, unproject } from '../src/lib/mercator.ts';

const harare = { lat: -17.8292, lng: 31.0522 };

describe('map maths', () => {
  it('puts the equator and prime meridian in the middle of the world', () => {
    assert.deepEqual(project({ lat: 0, lng: 0 }, 0), { x: 128, y: 128 });
    assert.deepEqual(project({ lat: 0, lng: 0 }, 1), { x: 256, y: 256 });
  });
  it('round-trips a position at any zoom', () => {
    for (const z of [3, 12, 17]) {
      const p = project(harare, z);
      const back = unproject(p.x, p.y, z);
      assert.ok(Math.abs(back.lat - harare.lat) < 1e-6 && Math.abs(back.lng - harare.lng) < 1e-6, `zoom ${z}`);
    }
  });
  it('finds the right OpenStreetMap tile for Harare', () => {
    // Zoom 10 tile of Harare (cross-checked with the standard OSM tile formula): x = 600, y = 563.
    const p = project(harare, 10);
    assert.equal(Math.floor(p.x / 256), 600);
    assert.equal(Math.floor(p.y / 256), 563);
  });
  it('fits points in the box, zooming out for far apart points', () => {
    const near = fitView([harare, { lat: -17.8302, lng: 31.0532 }], 360, 300);
    const far = fitView([harare, { lat: -20.1325, lng: 28.6265 }], 360, 300);
    assert.ok(near.zoom > far.zoom);
    assert.equal(fitView([harare], 360, 300).zoom, 17);
    for (const [pts, v] of [[[harare, { lat: -20.1325, lng: 28.6265 }], far]] as const) {
      const c = project(v, v.zoom);
      for (const p of pts) {
        const q = project(p, v.zoom);
        assert.ok(Math.abs(q.x - c.x) <= 180 && Math.abs(q.y - c.y) <= 150, 'point inside box');
      }
    }
    assert.equal(fitView([], 300, 300).zoom, 14); // nothing to show: Harare CBD
  });
  it('measures distance and formats it for people', () => {
    const km = distanceMeters(harare, { lat: -20.1325, lng: 28.6265 }) / 1000; // Harare to Bulawayo
    assert.ok(km > 355 && km < 380, String(km));
    assert.equal(distanceMeters(harare, harare), 0);
    assert.equal(formatDistance(4), '10 m');
    assert.equal(formatDistance(420), '420 m');
    assert.equal(formatDistance(1530), '1.5 km');
    assert.equal(formatDistance(23400), '23 km');
  });
  it('fills in tile addresses', () => {
    assert.equal(tileUrl('https://t.example/{z}/{x}/{y}.png', 5, 17, 9), 'https://t.example/5/17/9.png');
  });
});
