# Siliguri Maps (v1.0)

A Google/Apple-Maps-style web app for Siliguri, West Bengal. React 18 + TypeScript + Vite + Leaflet, with a small Express API.

## Features
- **112 curated places** (`src/data/places.json`): restaurants, cafés, street food, parks, temples, malls, markets, transport, hospitals, hotels, sights, education. Search, category chips and price filters.
- **Live blue dot**: pulsing ring, accuracy circle, heading cone and breadcrumb trail. GPS fixes go through a Kalman filter with outlier rejection and a jitter gate.
- **Directions**: Drive / Walk / Cycle, up to 2 alternative routes, written steps, arrival time.
- **Turn-by-turn navigation**: next-turn banner with distance, "then…" preview, ETA bar, automatic re-routing if you leave the route. *Preview trip* simulates a journey so you can try it indoors.
- Light and dark themes, bottom sheet on phones, side panel on desktop.
- `flutter_app/`: a Flutter version sharing the same dataset (see its README).

## Run
```bash
npm install
cp .env.example .env     # Windows PowerShell: Copy-Item .env.example .env
npm run dev              # web on :5173, API on :3001
npm run build            # type-checks, then builds
```
Open the Vite URL. Allow location when asked to see the blue dot. Location needs `https://` or `localhost`.

## Data accuracy: please read
The place list was compiled without live map access. **Coordinates are approximate (about ±300 m) and several entries are areas or clusters** (for example "Momo Stalls, Hakim Para") rather than a single verified business. Prices are rough levels (₹ to ₹₹₹), not menu prices. When the API can reach OpenStreetMap, real named venues are loaded on top of the curated list. Verify entries before publishing; `database/README.md` has an activation checklist.

## Map data and services
Tiles: OpenStreetMap standard tiles (dark mode is a CSS filter). Search, nearby places and routing use public OSM services through `server/index.js` (Nominatim, Overpass, OSRM). These are fair-use demo servers: for real traffic, self-host them or use a commercial provider and set the URLs in `.env`. Routing has no live traffic, so times are estimates.
