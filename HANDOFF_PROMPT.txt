# HANDOFF PROMPT — POCKET PLANS / SILIGURI (MAP ENABLED v0.6)

You are taking over a hackathon prototype called **Pocket Plans**, a student-friendly Siliguri hangout discovery app. The immediate goal is to stabilize the existing React/Vite prototype, demonstrate the live OpenStreetMap map and API pipeline, then connect verified places and affordability data without inventing listings or prices.

## 1. Product intent

Users choose a mood, set a pocket budget, enter a starting area or share their browser location, and discover affordable nearby hangout options in Siliguri. The product should remain simple, mobile-friendly and understandable at a glance. The map is a real part of the product, not a decorative mockup.

## 2. Current stack and local run

- Frontend: React + Vite.
- Map renderer: Leaflet 1.9.x.
- Geographic data/tiles: OpenStreetMap.
- Backend API: Node.js + Express.
- Nearby mapped features: Overpass API.
- Geocoding: Nominatim public API (user-triggered only in this prototype).
- Routing: OSRM driving + FOSSGIS/routing.openstreetmap.de foot profile.
- Future database: Supabase/Postgres schema already exists under `database/`.

Run from project root (Node 20 recommended):

```bash
npm install
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
npm run dev
```

Vite is normally at `http://localhost:5173`; Express API is at `http://localhost:3001`. `vite.config.js` proxies `/api` to Express. Run a production bundle check with `npm run build`.

## 3. Files changed / architecture

- `src/App.jsx`: UI state, geolocation, manual starting point, nearby OSM results and route UI.
- `src/components/LiveMap.jsx`: Leaflet map instance, OSM tile layer, origin/POI markers and selected route polyline.
- `src/services_mapApi.js`: typed-by-convention frontend fetch wrappers for `/api/*`.
- `server/index.js`: Express API and proxy calls to Nominatim, Overpass and OSRM/FOSSGIS; in-memory TTL caches and simple request spacing.
- `vite.config.js`: API dev proxy.
- `.env.example`: configurable map/provider URLs.
- `database/schema.sql`: PostgreSQL model for places, price observations and moderated submissions.
- `database/seed_places.json`: sourced research candidates; coordinates/prices are still unverified/null in the source seed.

Current API contract:

| Method / path | Behavior |
|---|---|
| `GET /api/health` | health + API version |
| `GET /api/geocode?q=...` | One-shot geocoding. App invokes only on Find when manual text is used and origin coordinates are not already set. |
| `GET /api/places/nearby?lat=&lon=&radius=` | OSM named restaurants/cafes/fast food/parks/gardens/playgrounds/bakeries/malls, from Overpass. |
| `GET /api/route?fromLat=&fromLon=&toLat=&toLon=&mode=walk\|drive` | OSRM/FOSSGIS route and GeoJSON geometry. |

Provider endpoints are configured through `.env` server variables. The UI only talks to `/api`; do not wire provider URLs directly into components.

## 4. How the working demo behaves

1. App opens with a live map centred on Siliguri.
2. User either enters a starting area/landmark or presses Use my current location. Browser geolocation coordinates remain in page state only.
3. Pressing Find runs one geocode request (if needed) and a nearby-place Overpass query. It does not run geocoding autocomplete.
4. Returned named OpenStreetMap features display as orange map pins and a short nearby list. The origin marker is green.
5. User can select a POI and request a walk or ride route. The route geometry is drawn in orange; distance and estimated time appear in the UI.
6. Public service failures display an error rather than silently inventing coordinates or directions.

## 5. Critical data integrity limitations

- `DEMO_PLACES` in `src/App.jsx` contains five **fictional demonstration cards**. The cards are intentionally not linked to the live OSM markers. Do not call them verified venues or assert their prices, addresses, distances or travel times are real.
- Live Overpass results only prove that a feature/name is present in OSM data. They do not prove it is open now, affordable, suitable for students, safe, or accurate.
- The database seed contains research candidates with null latitude/longitude and unverified/null prices. Do not guess their coordinates or fill price values from intuition.
- The route is a network estimate. The Ride route uses a car/driving profile; it is not an auto fare, traffic forecast or guaranteed ride ETA.
- Price cards should not be labelled budget-matched until there are current, sourced cost observations with a clear per-person basis and inclusions.

## 6. Next implementation priorities

### P0 — Stabilize and demo

- Run `npm install` then `npm run build`; fix compile/runtime errors.
- Test `/api/health`, manual geocoding, nearby OSM lookup and both route modes from Siliguri.
- Verify geolocation with browser permission on localhost/HTTPS.
- Test provider failure / empty results / no-route states.
- Keep a clear badge/note that recommendation cards are sample data.

### P1 — Replace fake cards with verified local data

- Add coordinates only from a trusted geocoder or field verification. Preserve provenance, source URL/note and `last_verified_at`.
- Match OSM place records to the existing Supabase `places` table using stable IDs and external references.
- Store prices as separate `price_observations` with min/max, per-person basis, what the price covers, source, observed date, confidence/status and expiry.
- Do not infer budget fit if cost data is absent; present “price not confirmed”.
- Add a moderation workflow for community corrections. Community-submitted data must not auto-mark a price verified.

### P2 — Correct recommendation ranking

- Filter locally by mood/category and known max per-person venue spend.
- Request routes only for a small shortlist (5–8 candidates), not every place in Siliguri.
- Keep venue spend separate from transport cost. If transport cost is unknown, say so.
- Rank transparently by mood relevance, budget fit, route time and data freshness/confidence.

### P3 — Production map/API reliability

- Replace public demo endpoints with an appropriately licensed tile/geocoding/routing provider or self-hosted services based on usage and budget.
- Add server-side validation, rate limiting, structured logging, API request timeouts, provider fallback and monitoring.
- Add shared persistent caching (Redis/Postgres) if deployed to multiple instances; current Map cache is in-memory only.
- Add database access policies/RLS before exposing any Supabase tables. Do not expose service-role secrets in the browser.
- Consider PostGIS radius queries for candidate lookup rather than repeatedly querying Overpass for app data.

## 7. Provider usage policies and caveats

- OSM tile servers require visible attribution, normal user-viewed tile requests, cache respect, no bulk download/offline-prefetch and can be withdrawn/best-effort. Policy: https://operations.osmfoundation.org/policies/tiles/
- Public Nominatim is limited to one request/second, has no autocomplete support, requires app-identifying User-Agent/Referer and encourages caching. This prototype geocodes only after a user action and caches responses. Policy: https://operations.osmfoundation.org/policies/nominatim/
- Overpass is shared infrastructure; queries are currently small, user-triggered and cached for 30 minutes. No availability SLA is assumed.
- OSRM/FOSSGIS public routers are demo endpoints with limits/no guarantee. Do not deploy a real service on these shared endpoints. Docs: https://project-osrm.org/docs/v5.24.0/api/ and https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server

## 8. UI/design constraints

- Keep the clean, soft, editorial visual identity already used in `src/styles.css`; avoid busy RGB/cyberpunk styling.
- Keep the large map area. It should be the central exploration surface.
- Prioritize mobile usability and one clear “Find my hangout” action.
- Do not add multiple complex filters without clear product value.
- Preserve a manual starting-area path for users who decline location permission.

## 9. Instructions for the next AI/developer

Start by reading the code and verifying the current working build. Make incremental changes and run the build after each major change. Do not replace the project architecture wholesale. Do not fabricate venue data, prices, ratings, opening hours, coordinates or route times. Clearly separate sourced OSM features, verified app records, research candidates and fictional UI demo cards. Before changing providers, inspect their current official docs and terms.

At the end of each development session update this handoff with changed files, build/test outcomes, known issues, provider decisions and exact run commands.

## 10. Validation status at handoff

The backend JavaScript and frontend JSX passed local static syntax checks. A full dependency install and Vite production build could not be completed in the authoring container because DNS resolution to `registry.npmjs.org` failed (`EAI_AGAIN`). The OSM/Overpass/Nominatim/OSRM services also could not be end-to-end exercised in that environment. **First action after opening this project:** run `npm install`, then `npm run build`, then `npm run dev` and test each API path on a machine with internet access. Do not claim that a live route was verified until you have actually tested it.


## 11. Session log: v0.6 (live GPS + polish)

**Changed files:** `src/hooks/useLiveLocation.js` (new), `src/lib/geo.js` (new), `src/components/GpsControl.jsx` (new), `src/components/LiveMap.jsx` (blue dot layer, zoom moved bottom-right, scale bar, place colours by type), `src/App.jsx` (live tracking wiring, mood-type filter, distances from live position, route progress/arrival/reroute prompt, simulate-walk demo, "moved, search here" prompt, honest privacy copy), `src/styles.css` (GPS UI), `server/index.js` (.env loading, Overpass fallback mirror, version 0.6.0), `package.json` (react 18, vite 5, rollup/esbuild WebAssembly overrides to avoid Windows Application Control blocks), `.env.example`, `README.md`.

**Tested in the authoring container (Linux, with internet):** `npm install` + `npm run build` pass; Vite dev server serves the app modules; `/api/health` responds; hook logic passes 4 jsdom tests (smoothing/trail/heading, glitch rejection and confirmed jump, imprecise fix and permission-denied handling, simulation); Kalman filter cut mean error from about 14.3 m to about 5.9 m on a simulated noisy walk; route-progress math checked on a sample polyline.

**Not tested:** a real browser with real GPS hardware, Windows run, live Overpass/Nominatim/OSRM responses. The container had no browser, so the visual look of the blue dot is unverified. First action next session: run on a phone outdoors over HTTPS and check the dot, then use Demo simulate on a laptop.

**Known issues / next:** demo recommendation cards are still fictional sample data; place-to-price data is still unverified; WebAssembly esbuild/rollup make builds slower (fine for a hackathon, remove the `overrides` when the target machines allow native binaries); no automatic re-routing (the user taps Reroute); the blue dot is not persisted between reloads by design.

**Run:** `npm install`, `Copy-Item .env.example .env` (PowerShell), `npm run dev`, open http://localhost:5173.
