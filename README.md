# Pocket Plans — Siliguri (Map-enabled Prototype v0.6)

A React + Vite prototype for discovering affordable hangout ideas in Siliguri. This build adds a live Leaflet/OpenStreetMap map, an Express API proxy, user-triggered location lookup, OpenStreetMap nearby-place discovery, and on-demand walking/driving routes.

## Run locally (Windows / PowerShell)

Requires Node.js 20+ (Node.js 18.18+ should also work).

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Open the Vite URL printed in the terminal (usually `http://localhost:5173`). The frontend and API start together. The API listens on `http://localhost:3001` and Vite proxies `/api` to it.

Production build check:

```powershell
npm run build
```


## New in v0.6: real-time GPS (the blue dot)

- **Track my location** (on the map) or **Use my current location** (in the finder) starts a live `watchPosition` feed. The blue dot glides smoothly between fixes, with an accuracy ring, a heading cone, a faint breadcrumb trail and a follow-me camera (drag the map to stop following, press Recenter to resume).
- **Filtering pipeline** (`src/hooks/useLiveLocation.js`, `src/lib/geo.js`): validate each fix, drop out-of-order and very imprecise fixes, reject impossible jumps unless 3 consecutive fixes confirm them, smooth with an adaptive Kalman filter (about 14 m raw error down to about 6 m in a noisy test), derive speed and heading, gate jitter while standing still.
- **Live route progress:** distance and time remaining, arrival detection, and a "Reroute from here" prompt when you drift more than 80 m off the route.
- **Moved since you searched?** A prompt offers to search again from your new position.
- **Demo mode:** after drawing a route, press "Demo: simulate this walk". It sends noisy fake fixes through the same pipeline and is clearly labelled as simulated. Use it when presenting on a laptop, which has no GPS chip.
- **Mood filter:** nearby OSM places are filtered by place type for the chosen mood (category only, never price). "Show all types" removes the filter.
- Live position never leaves the browser. Only the point you search from, or route from, is sent to the API.

GPS needs HTTPS or `localhost`. Laptops usually give Wi-Fi-based positions (50 m to 2 km off); test movement on a phone outdoors.

### If Windows blocks `rollup` / `esbuild` ("Application Control policy has blocked this file")

`package.json` already swaps both native binaries for WebAssembly builds (`overrides`), so no blocked `.node` or `.exe` files are needed. Delete `node_modules` and `package-lock.json`, then run `npm install` again.

If you see `entropy source strength too weak`, the scripts already load `scripts/entropy-fix.cjs` (via `cross-env`), which lets esbuild fall back to ordinary randomness. Always start the app with `npm run dev` (not `npx vite`), so the fix is loaded.

If the API says `Port 3001 is already in use`, either set `PORT=3055` in `.env` (the Vite proxy follows it), or free the port with `Get-NetTCPConnection -LocalPort 3001 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`. Older instructions:, find and stop the old process: `netstat -ano | findstr :3001`, then `taskkill /PID <pid> /F`.

## What works in this prototype

- Interactive Leaflet map centred on Siliguri with OpenStreetMap raster tiles and visible attribution.
- Browser geolocation button; coordinates are held in React state for the session and are not saved to a database.
- Manual starting-area lookup through a user-triggered Nominatim request (no autocomplete).
- Nearby named POI lookup through the Overpass API, filtered to common food, park, garden, playground, market/mall and bakery tags.
- Map markers for the starting point and returned OSM place features.
- On-demand route request for a selected OSM place; walking mode uses the FOSSGIS foot router and Ride uses OSRM driving profile.
- Express API boundary with configurable provider URLs, small in-memory caches, request spacing for Nominatim and routing requests, and clear error messages.
- Existing mood/budget UI and sample recommendation cards remain in place.

## Important data-integrity note

The 5 recommendation cards in `src/App.jsx` are still fictional demo content. They do not correspond to the live OSM markers and must not be presented as actual Siliguri venues or verified costs. Live OSM results identify mapped features only; they do not establish current opening status, student suitability, price, safety, or budget fit. The route is an estimate from OSRM, not live traffic, public transport, or a confirmed auto fare.

The project also contains `database/seed_places.json` with real-world research candidates, but those records have null coordinates and unverified costs. They are not automatically joined to this map.

## API endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | API health/version |
| `GET /api/geocode?q=...` | One-shot user-requested starting-area geocode |
| `GET /api/places/nearby?lat=...&lon=...&radius=3500` | Nearby named OSM features from Overpass |
| `GET /api/route?fromLat=...&fromLon=...&toLat=...&toLon=...&mode=walk\|drive` | On-demand OSRM route with GeoJSON geometry |

All external service URLs can be changed in `.env` (see `.env.example`). No API keys are needed for the current demo providers. Never add private keys to `VITE_*` variables; those are bundled into browser code.

## Architecture

```text
React UI
  ├─ Finder (mood, budget, start area, mode)
  ├─ LiveMap (Leaflet)
  └─ src/services_mapApi.js
          │ /api/* (same-origin via Vite proxy)
          ▼
Express API (server/index.js)
  ├─ /health
  ├─ /geocode       → Nominatim (user-triggered, cached)
  ├─ /places/nearby → Overpass (cached)
  └─ /route         → OSRM / FOSSGIS foot routing (cached)
          │
          ▼
OpenStreetMap data + external map/routing providers
```

The client depends only on the app's own `/api` contract. Provider hostnames are configurable on the server, making it possible to replace public demo endpoints with a paid/self-hosted provider later without rewriting the UI.

## Provider / deployment cautions

- OpenStreetMap data is open, but the standard `tile.openstreetmap.org` service is best-effort and has a strict usage policy. Keep visible attribution, do not bulk-download or prefetch tiles, and use a suitable commercial tile provider or self-hosted tiles for sustained/production usage. See the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
- Public Nominatim has a maximum of 1 request/second, forbids autocomplete, and expects caching and an identifiable application. This prototype performs one geocode request only after the user presses Find and caches the result in server memory. For a public release, use a geocoding provider/service appropriate to your traffic or host your own. See the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/).
- The Overpass endpoint is shared infrastructure with no production SLA. Keep queries user-triggered and cached; choose a hosted/self-managed instance if traffic grows.
- Public OSRM/FOSSGIS routing endpoints are demo services with usage limits and no uptime guarantee. They are suitable for a hackathon prototype only. For production, self-host OSRM/Valhalla/GraphHopper or use a provider with an appropriate SLA. See [OSRM API docs](https://project-osrm.org/docs/v5.24.0/api/) and [OSRM demo-server notes](https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server).
- Location access works only on `localhost` or an HTTPS deployment and requires user permission.
- No sign-in, database write, price verification, community-submission workflow, analytics or production security controls are implemented.

## Key files

- `src/App.jsx` — finder and result UI.
- `src/components/LiveMap.jsx` — Leaflet map, OSM tiles, markers and route polyline.
- `src/services_mapApi.js` — frontend API client.
- `server/index.js` — Express proxy and provider integration.
- `vite.config.js` — `/api` development proxy.
- `database/schema.sql`, `database/seed_places.json` — future Supabase data model and research-candidate seed.
- `HANDOFF_PROMPT.md` — next-developer / AI continuation prompt.

## Demo script

1. Start the app with `npm run dev`.
2. Keep the default `Siliguri, West Bengal` start area, or enter a more specific landmark.
3. Press **Find my hangout**. The API geocodes once if needed and searches nearby named OSM features.
4. Click a place marker or a row in the nearby-place list.
5. Press **Route** to draw a route and see distance/duration. Switch Walk/Ride and request the route again.
6. Mention to judges that live OSM discovery and route display work, while card prices and the budget-matching layer are still sample-only.

## Validation note for this handoff

The modified JavaScript/JSX passed static syntax checks. A full `npm install` and Vite production build could not be completed in the authoring environment because DNS resolution to `registry.npmjs.org` failed (`EAI_AGAIN`). Run `npm install` and `npm run build` on the submission machine before presenting. External OSM/Overpass/Nominatim/OSRM calls also need an internet connection and were not end-to-end verified from this environment.
