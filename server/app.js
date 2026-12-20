import express from 'express';

// Load .env when present (Node 20.12+). Safe to skip: every setting has a default.
try { process.loadEnvFile?.('.env'); } catch { /* no .env file */ }

const app = express();
const NOMINATIM_URL = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const OVERPASS_URL = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const OVERPASS_FALLBACK_URL = process.env.OVERPASS_FALLBACK_URL || 'https://overpass.kumi.systems/api/interpreter';
const DRIVE_ROUTER = process.env.DRIVE_ROUTER_URL || 'https://router.project-osrm.org/route/v1/driving';
const BIKE_ROUTER = process.env.BIKE_ROUTER_URL || 'https://routing.openstreetmap.de/routed-bike/route/v1/driving';
const FOOT_ROUTER = process.env.FOOT_ROUTER_URL || 'https://routing.openstreetmap.de/routed-foot/route/v1/driving';
const VALHALLA_ROUTE_URL = process.env.VALHALLA_ROUTE_URL || 'https://valhalla1.openstreetmap.de/route';
const MAP_CLIENT_ID = process.env.MAP_CLIENT_ID || 'siliguri-project.vercel.app';
const APP_USER_AGENT = process.env.MAP_USER_AGENT || 'SiliguriMaps/1.0 (self-hosted)';
const cache = new Map();
let lastGeocodeAt = 0;
let lastRouteAt = 0;

function cached(key, maxAgeMs) {
  const item = cache.get(key);
  if (item && Date.now() - item.at < maxAgeMs) return item.value;
  return null;
}
function saveCache(key, value) { cache.set(key, { value, at: Date.now() }); }
function coordinate(value) {
  return typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
}
async function fetchJson(url, options = {}, timeout = 18000) {
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  } catch (error) {
    const why = error.cause?.code || error.cause?.message || error.name;
    throw new Error(`could not reach ${new URL(url).host} (${why})`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const error = new Error(`Map provider returned ${response.status}`);
    error.providerCode = body?.code ?? body?.error_code;
    throw error;
  }
  return response.json();
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'Siliguri Maps API', version: '1.0.0' }));

// One user-initiated lookup per Find action. Cached results avoid repeat calls.
app.get('/api/geocode', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3 || q.length > 160) return res.status(400).json({ error: 'Enter a more specific starting area or landmark.' });
  const key = `geo:${q.toLowerCase()}`;
  const hit = cached(key, 7 * 24 * 60 * 60 * 1000);
  if (hit) return res.json(hit);
  try {
    const waitMs = Math.max(0, 1100 - (Date.now() - lastGeocodeAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastGeocodeAt = Date.now();
    const url = new URL(NOMINATIM_URL);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('q', `${q}, Siliguri, West Bengal, India`);
    url.searchParams.set('limit', '1');
    url.searchParams.set('countrycodes', 'in');
    const rows = await fetchJson(url, { headers: { 'User-Agent': APP_USER_AGENT, Accept: 'application/json' } });
    if (!rows.length) return res.status(404).json({ error: 'That starting point was not found. Try a nearby landmark or use current location.' });
    const result = { lat: Number(rows[0].lat), lon: Number(rows[0].lon), label: rows[0].display_name };
    saveCache(key, result);
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: `Location search unavailable: ${error.message}` });
  }
});

app.get('/api/places/nearby', async (req, res) => {
  const lat = coordinate(req.query.lat);
  const lon = coordinate(req.query.lon);
  const radius = Math.min(6000, Math.max(500, Number(req.query.radius) || 3500));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return res.status(400).json({ error: 'A valid map location is required.' });
  }
  const cacheKey = `poi:${lat.toFixed(3)}:${lon.toFixed(3)}:${radius}`;
  const hit = cached(cacheKey, 30 * 60 * 1000);
  if (hit) return res.json(hit);
  const query = `[out:json][timeout:18];(nwr(around:${radius},${lat},${lon})[name][amenity~"^(restaurant|cafe|fast_food|food_court|ice_cream|pub)$"];nwr(around:${radius},${lat},${lon})[name][leisure~"^(park|garden|playground)$"];nwr(around:${radius},${lat},${lon})[name][shop~"^(bakery|mall|tea)$"];);out center 120;`;
  try {
    const body = new URLSearchParams({ data: query });
    const options = {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': APP_USER_AGENT, Accept: 'application/json' },
      body,
    };
    // Shared public servers are best-effort, so try a second mirror before giving up.
    let data;
    try {
      data = await fetchJson(OVERPASS_URL, options, 22000);
    } catch (primaryError) {
      if (!OVERPASS_FALLBACK_URL || OVERPASS_FALLBACK_URL === OVERPASS_URL) throw primaryError;
      data = await fetchJson(OVERPASS_FALLBACK_URL, options, 22000);
    }
    const places = (data.elements || []).map((item) => {
      const pLat = item.lat ?? item.center?.lat;
      const pLon = item.lon ?? item.center?.lon;
      const tags = item.tags || {};
      if (!Number.isFinite(pLat) || !Number.isFinite(pLon) || !tags.name) return null;
      const kind = tags.amenity || tags.leisure || tags.shop || 'place';
      return { id: `${item.type}-${item.id}`, name: tags.name, kind, lat: pLat, lon: pLon, address: [tags['addr:suburb'], tags['addr:street']].filter(Boolean).join(', '), source: 'OpenStreetMap' };
    }).filter(Boolean).sort((a, b) => haversine(lat, lon, a.lat, a.lon) - haversine(lat, lon, b.lat, b.lon)).slice(0, 120);
    const result = { places, count: places.length, radiusMeters: radius, source: 'OpenStreetMap' };
    saveCache(cacheKey, result);
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: `Nearby place lookup unavailable: ${error.message}` });
  }
});

// Several results for the search box (Nominatim), biased to Siliguri.
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3 || q.length > 160) return res.status(400).json({ error: 'Type at least 3 characters.' });
  const key = `search:${q.toLowerCase()}`;
  const hit = cached(key, 24 * 60 * 60 * 1000);
  if (hit) return res.json(hit);
  try {
    const waitMs = Math.max(0, 1100 - (Date.now() - lastGeocodeAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastGeocodeAt = Date.now();
    const url = new URL(NOMINATIM_URL);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('q', q);
    url.searchParams.set('limit', '6');
    url.searchParams.set('countrycodes', 'in');
    url.searchParams.set('viewbox', '88.30,26.80,88.50,26.65'); // Siliguri
    url.searchParams.set('bounded', '1');
    const rows = await fetchJson(url, { headers: { 'User-Agent': APP_USER_AGENT, Accept: 'application/json' } });
    const result = { results: rows.map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), label: r.display_name })) };
    saveCache(key, result);
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: `Search unavailable: ${error.message}` });
  }
});

// Routes with turn-by-turn steps and up to 2 alternatives.
app.get('/api/route', async (req, res) => {
  const fromLat = coordinate(req.query.fromLat); const fromLon = coordinate(req.query.fromLon);
  const toLat = coordinate(req.query.toLat); const toLon = coordinate(req.query.toLon);
  const mode = ['walk', 'bike'].includes(req.query.mode) ? req.query.mode : 'drive';
  const nums = [fromLat, fromLon, toLat, toLon];
  if (!nums.every(Number.isFinite) || Math.abs(fromLat) > 90 || Math.abs(toLat) > 90 || Math.abs(fromLon) > 180 || Math.abs(toLon) > 180) {
    return res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
  }
  const cacheKey = `route2:${mode}:${nums.map((n) => n.toFixed(5)).join(':')}`;
  const hit = cached(cacheKey, 10 * 60 * 1000);
  if (hit) return res.json(hit);
  try {
    const waitMs = Math.max(0, 700 - (Date.now() - lastRouteAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastRouteAt = Date.now();
    const base = mode === 'drive' ? DRIVE_ROUTER : mode === 'bike' ? BIKE_ROUTER : FOOT_ROUTER;
    const url = `${base}/${fromLon},${fromLat};${toLon},${toLat}?overview=full&geometries=geojson&steps=true&alternatives=${mode === 'drive' ? 'true' : 'false'}`;
    let data;
    let source = 'OSRM';
    try {
      data = await fetchJson(url, { headers: { 'User-Agent': APP_USER_AGENT, Accept: 'application/json' } }, 9000);
      if (data.code !== 'Ok' || !data.routes?.length) throw Object.assign(new Error('No route was found.'), { providerCode: data.code || 'NoRoute' });
    } catch (error) {
      if (mode === 'drive') {
        if (['NoRoute', 'NoSegment'].includes(error.providerCode)) {
          return res.status(404).json({ error: 'No route was found for this mode. Try another starting point.' });
        }
        throw error;
      }
      // Some OSRM walking and cycling graphs have disconnected areas. Valhalla
      // provides an independent pedestrian or bicycle route for those cases.
      const fallback = new URL(VALHALLA_ROUTE_URL);
      fallback.searchParams.set('json', JSON.stringify({
        locations: [{ lat: fromLat, lon: fromLon }, { lat: toLat, lon: toLon }],
        costing: mode === 'walk' ? 'pedestrian' : 'bicycle',
        format: 'osrm', shape_format: 'geojson', language: 'en-US',
      }));
      data = await fetchJson(fallback, { headers: { 'User-Agent': APP_USER_AGENT, 'X-Client-Id': MAP_CLIENT_ID, Accept: 'application/json' } }, 12000);
      source = 'Valhalla';
    }
    if (data.code !== 'Ok' || !data.routes?.length) return res.status(404).json({ error: 'No route was found for this mode. Try another travel mode.' });
    const routes = data.routes.slice(0, 3).map((route) => ({
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      geometry: route.geometry,
      mode,
      source,
      steps: (route.legs || []).flatMap((leg) => leg.steps || []).map((st) => ({
        type: st.maneuver?.type || 'turn',
        modifier: st.maneuver?.modifier,
        exit: st.maneuver?.exit,
        name: st.name || '',
        distance: st.distance,
        duration: st.duration,
        location: st.maneuver?.location,
      })),
    }));
    const result = { routes };
    saveCache(cacheKey, result);
    res.json(result);
  } catch (error) {
    if (['NoRoute', 'NoSegment', 441, 442].includes(error.providerCode)) {
      return res.status(404).json({ error: 'No route was found for this mode. Try another starting point.' });
    }
    res.status(502).json({ error: `Route service unavailable: ${error.message}` });
  }
});

function haversine(lat1, lon1, lat2, lon2) {
  const toRad = (v) => v * Math.PI / 180;
  const dLat = toRad(lat2 - lat1); const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default app;
