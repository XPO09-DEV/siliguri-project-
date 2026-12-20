import { useMemo } from 'react';
import { haversine, routeProgress } from './geo';
import type { LivePosition, RouteResult, RouteStep } from '../types';

export interface NavState {
  stepIndex: number;          // index of the next maneuver in route.steps
  next: RouteStep;
  after: RouteStep | null;
  distanceToNext: number;
  remainingMeters: number;
  remainingSeconds: number;
  offRouteMeters: number;
  arrived: boolean;
}

/** Derives "what's the next turn and how far" from the live position and the route. */
export function useNavState(route: RouteResult | null, pos: LivePosition | null): NavState | null {
  return useMemo(() => {
    if (!route || !pos || route.steps.length < 2) return null;
    const coords = route.geometry.coordinates;
    const progress = routeProgress(coords, pos);
    if (!progress) return null;
    const polyLen = progress.alongMeters + progress.remainingMeters;
    const stepsLen = route.steps.reduce((s, st) => s + st.distance, 0) || polyLen;
    const scale = stepsLen / (polyLen || 1);
    const along = progress.alongMeters * scale;
    // maneuver j happens where step j starts
    let acc = 0;
    const starts = route.steps.map((st) => { const s = acc; acc += st.distance; return s; });
    let j = 1;
    while (j < route.steps.length - 1 && starts[j] <= along + 8) j += 1;
    const [endLon, endLat] = coords[coords.length - 1];
    const arrived = haversine(pos, { lat: endLat, lon: endLon }) < 30;
    const remainingMeters = progress.remainingMeters * scale;
    return {
      stepIndex: j,
      next: route.steps[j],
      after: route.steps[j + 1] ?? null,
      distanceToNext: Math.max(0, starts[j] - along),
      remainingMeters,
      remainingSeconds: (remainingMeters / Math.max(1, stepsLen)) * route.durationSeconds,
      offRouteMeters: progress.offRouteMeters,
      arrived,
    };
  }, [route, pos]);
}
