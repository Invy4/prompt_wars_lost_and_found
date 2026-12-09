import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGoogleMapsLink, computeLocationScore, computeTimeScore, haversineKm } from '../src/utils/geoTime.js';

test('haversineKm returns ~0 for identical points and reasonable distance between two points', () => {
  assert.equal(haversineKm(17.4435, 78.3772, 17.4435, 78.3772), 0);
  const dist = haversineKm(17.4435, 78.3772, 17.4535, 78.3872);
  assert.ok(dist > 1.2 && dist < 1.8, `Expected ~1.5 km, got ${dist}`);
});

test('computeLocationScore rewards close proximity and decays with distance', () => {
  assert.equal(computeLocationScore(0.05), 1);
  const near = computeLocationScore(0.5);
  const far = computeLocationScore(10);
  assert.ok(near > far && far > 0);
});

test('computeTimeScore scores found-after-lost high and penalizes found-long-before-lost', () => {
  const lost = '2026-12-09T06:00:00.000Z';
  const foundLater = '2026-12-09T09:00:00.000Z';
  const foundMuchEarlier = '2026-12-08T18:00:00.000Z';

  const ok = computeTimeScore(lost, foundLater);
  assert.equal(ok.plausible, true);
  assert.equal(ok.score, 1);

  const bad = computeTimeScore(lost, foundMuchEarlier);
  assert.equal(bad.plausible, false);
  assert.ok(bad.score < 0.2);
});

test('buildGoogleMapsLink encodes coordinates safely', () => {
  const link = buildGoogleMapsLink(17.4435, 78.3772);
  assert.equal(link, 'https://www.google.com/maps/search/?api=1&query=17.4435%2C78.3772');
});
