// Small geodesy helpers + the GPS smoothing filter used for the live blue dot.

const EARTH_RADIUS_M = 6371000;
export const toRad = (deg) => (deg * Math.PI) / 180;

export function haversine(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Initial compass bearing a -> b, 0-360 degrees clockwise from north. */
export function bearing(a, b) {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Signed shortest rotation from angle a to angle b, in (-180, 180]. */
export const shortestAngleDelta = (a, b) => ((b - a + 540) % 360) - 180;

export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters / 10) * 10 || Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}

export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * Where is `point` relative to a route polyline (GeoJSON [lon, lat] coordinates)?
 * Returns how far off the line it is and how much of the line is still ahead.
 * Uses a local flat-earth projection, which is accurate to well under a metre at city scale.
 */
export function routeProgress(coords, point) {
  if (!coords || coords.length < 2) return null;
  const kx = 111320 * Math.cos(toRad(point.lat));
  const ky = 110574;
  const project = (c) => [(c[0] - point.lon) * kx, (c[1] - point.lat) * ky];
  let best = Infinity;
  let bestIndex = 0;
  let bestT = 0;
  let a = project(coords[0]);
  const lengths = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const b = project(coords[i + 1]);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    lengths.push(Math.sqrt(len2));
    const t = len2 ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / len2)) : 0;
    const d = Math.hypot(a[0] + t * dx, a[1] + t * dy);
    if (d < best) { best = d; bestIndex = i; bestT = t; }
    a = b;
  }
  let remaining = lengths[bestIndex] * (1 - bestT);
  for (let i = bestIndex + 1; i < lengths.length; i += 1) remaining += lengths[i];
  return { offRouteMeters: best, remainingMeters: remaining };
}

/**
 * 1-D-per-axis Kalman filter for GPS fixes.
 *
 * Every fix arrives with an accuracy radius (metres). We track our own position
 * uncertainty ("variance"), grow it with time (the user could have moved), then blend
 * the new fix in with a gain that trusts precise fixes more than sloppy ones.
 * `speedHint` (m/s) raises the process noise while moving fast so the dot doesn't lag.
 */
export class GpsFilter {
  constructor({ minAccuracy = 3 } = {}) {
    this.minAccuracy = minAccuracy;
    this.reset();
  }

  reset() {
    this.lat = 0;
    this.lon = 0;
    this.variance = -1;
    this.timestamp = 0;
  }

  process({ lat, lon, accuracy, timestamp }, speedHint = 0) {
    const acc = Math.max(Number.isFinite(accuracy) ? accuracy : 25, this.minAccuracy);
    if (this.variance < 0) {
      this.lat = lat;
      this.lon = lon;
      this.variance = acc * acc;
      this.timestamp = timestamp;
    } else {
      const dtSeconds = (timestamp - this.timestamp) / 1000;
      if (dtSeconds > 0) {
        const q = Math.min(20, 2 + speedHint); // m/s of "allowed" movement uncertainty
        this.variance += dtSeconds * q * q;
        this.timestamp = timestamp;
      }
      const gain = this.variance / (this.variance + acc * acc);
      this.lat += gain * (lat - this.lat);
      this.lon += gain * (lon - this.lon);
      this.variance = (1 - gain) * this.variance;
    }
    return { lat: this.lat, lon: this.lon, accuracy: Math.sqrt(this.variance) };
  }
}
