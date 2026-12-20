import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';

let provider;
let server;
let base;
const calls = [];

const listen = (server) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
});
const close = (server) => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));

before(async () => {
  provider = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    calls.push(url);
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/nominatim') {
      res.end(JSON.stringify([{ lat: '26.73', lon: '88.39', display_name: 'Test landmark, Siliguri' }]));
    } else if (url.pathname === '/overpass-primary') {
      res.writeHead(503).end('{}');
    } else if (url.pathname === '/overpass-fallback') {
      res.end(JSON.stringify({ elements: [{ type: 'node', id: 1, lat: 26.73, lon: 88.39, tags: { name: 'Test Café', amenity: 'cafe' } }] }));
    } else if (url.pathname === '/valhalla') {
      const query = JSON.parse(url.searchParams.get('json'));
      assert.ok(['pedestrian', 'bicycle'].includes(query.costing));
      res.end(JSON.stringify({ code: 'Ok', routes: [{
        distance: 900, duration: 100,
        geometry: { type: 'LineString', coordinates: [[88.39, 26.73], [88.4, 26.74]] },
        legs: [{ steps: [{ distance: 900, duration: 100, name: 'Test Path', maneuver: { type: 'depart', location: [88.39, 26.73] } }] }],
      }] }));
    } else if (['/walk/', '/bike/'].some((prefix) => url.pathname.startsWith(prefix))) {
      res.writeHead(400).end(JSON.stringify({ code: 'NoRoute' }));
    } else if (url.pathname.startsWith('/drive/88.39,25;')) {
      res.writeHead(400).end(JSON.stringify({ code: 'NoRoute' }));
    } else if (url.pathname.startsWith('/drive/')) {
      res.end(JSON.stringify({ code: 'Ok', routes: [{
        distance: 1000, duration: 120,
        geometry: { type: 'LineString', coordinates: [[88.39, 26.73], [88.4, 26.74]] },
        legs: [{ steps: [{ distance: 1000, duration: 120, name: 'Test Road', maneuver: { type: 'depart', location: [88.39, 26.73] } }] }],
      }] }));
    } else {
      res.writeHead(404).end('{}');
    }
  });
  const upstream = await listen(provider);
  process.env.NOMINATIM_URL = `${upstream}/nominatim`;
  process.env.OVERPASS_URL = `${upstream}/overpass-primary`;
  process.env.OVERPASS_FALLBACK_URL = `${upstream}/overpass-fallback`;
  process.env.DRIVE_ROUTER_URL = `${upstream}/drive`;
  process.env.FOOT_ROUTER_URL = `${upstream}/walk`;
  process.env.BIKE_ROUTER_URL = `${upstream}/bike`;
  process.env.VALHALLA_ROUTE_URL = `${upstream}/valhalla`;
  const { default: app } = await import('../server/app.js');
  server = http.createServer(app);
  base = await listen(server);
});

after(async () => {
  if (server) await close(server);
  if (provider) await close(provider);
});

test('health and Vercel entrypoints', async () => {
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
  const app = (await import('../server/app.js')).default;
  for (const path of ['index', 'health', 'geocode', 'search', 'route', 'places/nearby']) {
    assert.equal((await import(`../api/${path}.js`)).default, app);
  }
});

test('search and geocoding return map coordinates', async () => {
  const search = await fetch(`${base}/api/search?q=landmark`);
  assert.equal(search.status, 200);
  assert.deepEqual((await search.json()).results[0], { lat: 26.73, lon: 88.39, label: 'Test landmark, Siliguri' });
  const geocode = await fetch(`${base}/api/geocode?q=landmark`);
  assert.equal((await geocode.json()).lat, 26.73);
  assert.equal((await fetch(`${base}/api/search?q=x`)).status, 400);
});

test('nearby places fall back to the second provider', async () => {
  const response = await fetch(`${base}/api/places/nearby?lat=26.73&lon=88.39`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).places[0].name, 'Test Café');
  assert.ok(calls.some((url) => url.pathname === '/overpass-fallback'));
  assert.equal((await fetch(`${base}/api/places/nearby?lat=&lon=88.39`)).status, 400);
});

test('routes use the selected travel mode and reject missing coordinates', async () => {
  for (const mode of ['drive', 'walk', 'bike']) {
    const response = await fetch(`${base}/api/route?fromLat=26.73&fromLon=88.39&toLat=26.74&toLon=88.4&mode=${mode}`);
    assert.equal(response.status, 200);
    const { routes } = await response.json();
    assert.equal(routes[0].mode, mode);
    assert.equal(routes[0].source, mode === 'drive' ? 'OSRM' : 'Valhalla');
    assert.equal(routes[0].steps[0].name, mode === 'drive' ? 'Test Road' : 'Test Path');
    assert.ok(calls.some((url) => url.pathname.startsWith(`/${mode}/`)));
  }
  const fallbacks = calls.filter((url) => url.pathname === '/valhalla')
    .map((url) => JSON.parse(url.searchParams.get('json')).costing);
  assert.deepEqual(fallbacks, ['pedestrian', 'bicycle']);
  assert.equal((await fetch(`${base}/api/route?fromLat=25&fromLon=88.39&toLat=26.74&toLon=88.4&mode=drive`)).status, 404);
  assert.equal((await fetch(`${base}/api/route?fromLat=&fromLon=88&toLat=26&toLon=89`)).status, 400);
});
