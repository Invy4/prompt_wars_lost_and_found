const EARTH_RADIUS_KM = 6371;

/**
 * Computes great-circle distance in kilometers between two coordinates.
 * @param {number} lat1
 * @param {number} lng1
 * @param {number} lat2
 * @param {number} lng2
 * @returns {number}
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Converts distance into a normalized [0, 1] proximity score.
 * Within 0.25 km => ~1.0; decays smoothly over campus/city scale (10 km).
 * @param {number} distanceKm
 * @returns {number}
 */
export function computeLocationScore(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return 0;
  if (distanceKm <= 0.15) return 1;
  return Number(Math.exp(-distanceKm / 3.5).toFixed(4));
}

/**
 * Scores temporal plausibility between a lost timestamp and a found timestamp.
 * Found after lost within 0-72h scores highest; found significantly BEFORE lost is penalized.
 * @param {string} lostIso
 * @param {string} foundIso
 * @returns {{ score: number, deltaHours: number, plausible: boolean }}
 */
export function computeTimeScore(lostIso, foundIso) {
  const lostMs = new Date(lostIso).getTime();
  const foundMs = new Date(foundIso).getTime();
  if (!Number.isFinite(lostMs) || !Number.isFinite(foundMs)) {
    return { score: 0.5, deltaHours: 0, plausible: true };
  }

  const deltaHours = (foundMs - lostMs) / (1000 * 60 * 60);

  // Small 2-hour clock/reporting tolerance if user mistyped time slightly
  if (deltaHours < -2) {
    const earlyHours = Math.abs(deltaHours);
    const penaltyScore = Math.max(0.05, Math.exp(-earlyHours / 6) * 0.35);
    return { score: Number(penaltyScore.toFixed(4)), deltaHours: Number(deltaHours.toFixed(2)), plausible: false };
  }

  if (deltaHours <= 24) {
    return { score: 1, deltaHours: Number(deltaHours.toFixed(2)), plausible: true };
  }

  const decay = Math.max(0.2, Math.exp(-(deltaHours - 24) / 168));
  return { score: Number(decay.toFixed(4)), deltaHours: Number(deltaHours.toFixed(2)), plausible: true };
}

/**
 * Builds a zero-key Google Maps URL for handoff navigation.
 * @param {number} lat
 * @param {number} lng
 * @returns {string}
 */
export function buildGoogleMapsLink(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}
