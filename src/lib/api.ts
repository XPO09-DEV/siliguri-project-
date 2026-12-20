import type { CategoryId, LatLon, Place, RouteResult, TravelMode } from '../types';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { headers: { Accept: 'application/json' }, signal });
  const payload = await response.json().catch(() => {
    throw new Error(`The map API returned an unexpected response (${response.status}).`);
  });
  if (!response.ok) throw new Error((payload as { error?: string }).error || `Request failed (${response.status})`);
  return payload as T;
}

export const fetchRoutes = (from: LatLon, to: LatLon, mode: TravelMode, signal?: AbortSignal) =>
  request<{ routes: RouteResult[] }>(`/route?fromLat=${from.lat}&fromLon=${from.lon}&toLat=${to.lat}&toLon=${to.lon}&mode=${mode}`, signal);

export const fetchNearby = (center: LatLon, radius = 4000) =>
  request<{ places: Array<LatLon & { id: string; name: string; kind: string; address: string }> }>(
    `/places/nearby?lat=${center.lat}&lon=${center.lon}&radius=${radius}`,
  );

export const searchOnline = (q: string, signal?: AbortSignal) =>
  request<{ results: Array<LatLon & { label: string }> }>(`/search?q=${encodeURIComponent(q)}`, signal);

export function searchResultToPlace(result: LatLon & { label: string }): Place {
  const parts = result.label.split(',').map((part) => part.trim());
  return {
    id: `web-${result.lat.toFixed(5)}-${result.lon.toFixed(5)}`,
    name: parts[0] || result.label, category: 'sight', categoryLabel: 'Place',
    locality: parts.slice(1, 3).join(', ') || 'Siliguri',
    lat: result.lat, lon: result.lon, price: 0, blurb: result.label,
    approximate: false, source: 'openstreetmap',
  };
}

const KIND_TO_CATEGORY: Record<string, CategoryId> = {
  restaurant: 'restaurant', fast_food: 'street', food_court: 'restaurant', cafe: 'cafe', ice_cream: 'cafe',
  pub: 'restaurant', bakery: 'cafe', tea: 'cafe', park: 'park', garden: 'park', playground: 'park', mall: 'mall',
};
const LABELS: Record<CategoryId, string> = {
  restaurant: 'Restaurant', cafe: 'Café', street: 'Street food', park: 'Park & nature', temple: 'Temple & worship',
  mall: 'Mall', market: 'Market', transit: 'Transport', hospital: 'Hospital', edu: 'Education', hotel: 'Hotel', sight: 'Sight & culture',
};

export function osmToPlace(p: { id: string; name: string; kind: string; address: string; lat: number; lon: number }): Place {
  const category = KIND_TO_CATEGORY[p.kind] ?? 'sight';
  return {
    id: `osm-${p.id}`, name: p.name, category, categoryLabel: LABELS[category], locality: p.address || 'Siliguri',
    lat: p.lat, lon: p.lon, price: 0, blurb: 'Live from OpenStreetMap.', approximate: false, source: 'openstreetmap',
  };
}
