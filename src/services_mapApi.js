const API_BASE = import.meta.env.VITE_API_BASE || '/api';

async function request(path) {
  const response = await fetch(`${API_BASE}${path}`, { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

export const geocodeLocation = (query) => request(`/geocode?q=${encodeURIComponent(query)}`);
export const fetchNearbyPlaces = (lat, lon, radius = 3500) =>
  request(`/places/nearby?lat=${lat}&lon=${lon}&radius=${radius}`);
export const fetchRoute = (from, to, mode = 'walk') =>
  request(`/route?fromLat=${from.lat}&fromLon=${from.lon}&toLat=${to.lat}&toLon=${to.lon}&mode=${mode}`);
export const checkApiHealth = () => request('/health');
