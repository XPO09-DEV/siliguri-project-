import express from 'express';

// Load .env when present (Node 20.12+). Safe to skip: every setting has a default.
try { process.loadEnvFile?.('.env'); } catch { /* no .env file */ }

const app = express();
const PORT = Number(process.env.PORT || 3001);
const NOMINATIM_URL = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const OVERPASS_URL = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const OVERPASS_FALLBACK_URL = process.env.OVERPASS_FALLBACK_URL || 'https://overpass.kumi.systems/api/interpreter';
const DRIVE_ROUTER = process.env.DRIVE_ROUTER_URL || 'https://router.project-osrm.org/route/v1/driving';
const FOOT_ROUTER = process.env.FOOT_ROUTER_URL || 'https://routing.openstreetmap.de/routed-foot/route/v1/driving';
const APP_USER_AGENT = process.env.MAP_USER_AGENT || 'PocketPlansSiliguri/0.6 (hackathon prototype)';
const cache = new Map();
let lastGeocodeAt = 0;
let lastRouteAt = 0;

function cached(key, maxAgeMs) {
  const item = cache.get(key);
  if (item && Date.now() - item.at < maxAgeMs) return item.value;
  return null;
}
function saveCache(key, value) { cache.set(key, { value, at: Date.now() }); }
async function fetchJson(url, options = {}, timeout = 18000) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`Map provider returned ${response.status}`);
  return response.json();
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'Pocket Plans Map API', version: '0.6.2' }));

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
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const radius = Math.min(5000, Math.max(500, Number(req.query.radius) || 3500));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return res.status(400).json({ error: 'A valid map location is required.' });
  }
  const cacheKey = `poi:${lat.toFixed(3)}:${lon.toFixed(3)}:${radius}`;
  const hit = cached(cacheKey, 30 * 60 * 1000);
  if (hit) return res.json(hit);
  const query = `[out:json][timeout:18];(nwr(around:${radius},${lat},${lon})[name][amenity~"^(restaurant|cafe|fast_food|food_court|ice_cream|pub)$"];nwr(around:${radius},${lat},${lon})[name][leisure~"^(park|garden|playground)$"];nwr(around:${radius},${lat},${lon})[name][shop~"^(bakery|mall|tea)$"];);out center tags 60;`;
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
    }).filter(Boolean).sort((a, b) => haversine(lat, lon, a.lat, a.lon) - haversine(lat, lon, b.lat, b.lon)).slice(0, 60);
    const result = { places, count: places.length, radiusMeters: radius, source: 'OpenStreetMap' };
    saveCache(cacheKey, result);
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: `Nearby place lookup unavailable: ${error.message}` });
  }
});

app.get('/api/route', async (req, res) => {
  const fromLat = Number(req.query.fromLat); const fromLon = Number(req.query.fromLon);
  const toLat = Number(req.query.toLat); const toLon = Number(req.query.toLon);
  const mode = req.query.mode === 'drive' ? 'drive' : 'walk';
  const nums = [fromLat, fromLon, toLat, toLon];
  if (!nums.every(Number.isFinite) || Math.abs(fromLat) > 90 || Math.abs(toLat) > 90 || Math.abs(fromLon) > 180 || Math.abs(toLon) > 180) {
    return res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
  }
  const cacheKey = `route:${mode}:${nums.map((n) => n.toFixed(5)).join(':')}`;
  const hit = cached(cacheKey, 15 * 60 * 1000);
  if (hit) return res.json(hit);
  try {
    const waitMs = Math.max(0, 1100 - (Date.now() - lastRouteAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastRouteAt = Date.now();
    const base = mode === 'drive' ? DRIVE_ROUTER : FOOT_ROUTER;
    const url = `${base}/${fromLon},${fromLat};${toLon},${toLat}?overview=full&geometries=geojson&steps=false`;
    const data = await fetchJson(url, { headers: { 'User-Agent': APP_USER_AGENT, Accept: 'application/json' } });
    if (data.code !== 'Ok' || !data.routes?.length) return res.status(404).json({ error: 'No route was found for this mode. Try the other travel mode.' });
    const route = data.routes[0];
    const result = { distanceMeters: route.distance, durationSeconds: route.duration, geometry: route.geometry, mode, source: 'OSRM' };
    saveCache(cacheKey, result);
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: `Route service unavailable: ${error.message}` });
  }
});

function haversine(lat1, lon1, lat2, lon2) {
  const toRad = (v) => v * Math.PI / 180;
  const dLat = toRad(lat2 - lat1); const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Express 5 passes startup errors (for example a busy port) to this callback.
app.listen(PORT, (error) => {
  if (error) {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use. Close the other program (PowerShell: netstat -ano | findstr :${PORT}, then taskkill /PID <pid> /F) or set PORT in .env.`
      : `API failed to start: ${error.message}`);
    process.exit(1);
  }
  console.log(`Pocket Plans API listening on http://localhost:${PORT}`);
});
