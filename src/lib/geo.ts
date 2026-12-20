import type { LatLon } from '../types';

const EARTH_RADIUS_M = 6371000;
export const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversine(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Initial compass bearing a -> b, 0-360 degrees clockwise from north. */
export function bearing(a: LatLon, b: LatLon): number {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Signed shortest rotation from angle a to angle b, in (-180, 180]. */
export const shortestAngleDelta = (a: number, b: number) => ((b - a + 540) % 360) - 180;

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}

export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export const formatClock = (date: Date) =>
  date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase();

export interface RouteProgress {
  offRouteMeters: number;
  remainingMeters: number;
  alongMeters: number;
}

/**
 * Where is `point` relative to a route polyline (GeoJSON [lon, lat] coordinates)?
 * Local flat-earth projection: sub-metre accurate at city scale.
 */
export function routeProgress(coords: [number, number][], point: LatLon): RouteProgress | null {
  if (!coords || coords.length < 2) return null;
  const kx = 111320 * Math.cos(toRad(point.lat));
  const ky = 110574;
  const project = (c: [number, number]) => [(c[0] - point.lon) * kx, (c[1] - point.lat) * ky] as const;
  let best = Infinity;
  let bestIndex = 0;
  let bestT = 0;
  let a = project(coords[0]);
  const lengths: number[] = [];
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
  let along = lengths.slice(0, bestIndex).reduce((s, v) => s + v, 0) + lengths[bestIndex] * bestT;
  let remaining = lengths[bestIndex] * (1 - bestT);
  for (let i = bestIndex + 1; i < lengths.length; i += 1) remaining += lengths[i];
  along = Math.max(0, along);
  return { offRouteMeters: best, remainingMeters: remaining, alongMeters: along };
}

/** Kalman filter for GPS fixes: trusts precise fixes more than sloppy ones. */
export class GpsFilter {
  private lat = 0;
  private lon = 0;
  private variance = -1;
  private timestamp = 0;
  constructor(private minAccuracy = 3) {}

  reset() { this.lat = 0; this.lon = 0; this.variance = -1; this.timestamp = 0; }

  process(fix: { lat: number; lon: number; accuracy: number; timestamp: number }, speedHint = 0) {
    const acc = Math.max(Number.isFinite(fix.accuracy) ? fix.accuracy : 25, this.minAccuracy);
    if (this.variance < 0) {
      this.lat = fix.lat; this.lon = fix.lon; this.variance = acc * acc; this.timestamp = fix.timestamp;
    } else {
      const dt = (fix.timestamp - this.timestamp) / 1000;
      if (dt > 0) {
        const q = Math.min(20, 2 + speedHint);
        this.variance += dt * q * q;
        this.timestamp = fix.timestamp;
      }
      const gain = this.variance / (this.variance + acc * acc);
      this.lat += gain * (fix.lat - this.lat);
      this.lon += gain * (fix.lon - this.lon);
      this.variance = (1 - gain) * this.variance;
    }
    return { lat: this.lat, lon: this.lon, accuracy: Math.sqrt(this.variance), timestamp: fix.timestamp };
  }
}
