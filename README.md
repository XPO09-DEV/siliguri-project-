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
Use Node.js 22 or newer. Install the locked dependencies and start both services.

```bash
npm ci
cp .env.example .env     # Windows PowerShell: Copy-Item .env.example .env
npm run dev              # web on :5173, API on :3001
npm test                 # API tests with local mock providers
npm run build            # type-checks and builds dist/
```
Open the Vite URL. Allow location when asked to see the blue dot. Location needs `https://` or `localhost`.

## Vercel deployment

Import the repository with the Vite preset and the repository root as the project directory. The build command is `npm run build` and the output directory is `dist`. Vercel discovers the functions in `api/` directly. The frontend uses `/api` by default, so no API rewrite or separate backend host is needed.

After deployment, open `/api/health` on the deployment URL and check that it returns JSON with `ok: true`. Search for a place, request directions, and try each travel mode. If GPS is unavailable, select a starting point in the directions panel. Map-provider outages can affect live search and routes even when the app is healthy.

The server supports the optional map-provider URLs shown in `.env.example`. Set any overrides in the Vercel project environment for the intended deployment. Browser-visible `VITE_` settings are built into the frontend. The database folder contains a proposed schema and research data, and the current web app does not use the optional Supabase or Gemini entries in the example file.

## Data accuracy: please read
The place list was compiled without live map access. **Coordinates are approximate (about ±300 m) and several entries are areas or clusters** (for example "Momo Stalls, Hakim Para") rather than a single verified business. Prices are rough levels (₹ to ₹₹₹), not menu prices. When the API can reach OpenStreetMap, real named venues are loaded on top of the curated list. Verify entries before publishing; `database/README.md` has an activation checklist.

## Map data and services
Tiles: OpenStreetMap standard tiles (dark mode is a CSS filter). Search, nearby places and routing use public OSM services through `server/app.js` (Nominatim, Overpass, OSRM). Walking and cycling also use Valhalla when OSRM cannot return a route. Route coordinates are sent to the selected providers. These are fair-use demo servers: for real traffic, self-host them or use a commercial provider and set the URLs in `.env`. Routing has no live traffic, so times are estimates.
