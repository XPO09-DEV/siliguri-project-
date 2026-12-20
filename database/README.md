# Siliguri seed database — Pocket Plans

## What's here
- `seed_places.json`: 14 initial place/area research candidates for Siliguri.
- `schema.sql`: proposed Supabase/PostgreSQL schema for venues, price observations, and moderated community submissions.

## Important data quality rules
1. All seed records currently have null coordinates and null cost ranges. These are intentional, not missing accidentally.
2. Seed entries are **research candidates**, not ready-to-display budget recommendations.
3. Before activating a venue: confirm exact branch/address, geocode it from an approved source, and add at least one price observation with what the estimate covers (for example, a single snack, a meal, or activity entry).
4. Store transport costs separately from venue spending. Unknown transport fare must not be silently treated as ₹0.
5. Price reports should expire or be rechecked after a reasonable period. Community reports stay pending until moderation.
6. For place identity, the `source_ref` values point to search-result IDs from this research session. They are contextual references, not portable external URLs. `source_url` fields are only supplied where a directly identified public webpage was available.
7. Respect OpenStreetMap/provider terms, attribution, geocoder policies, and data licenses before importing data at scale.

## Suggested activation checklist
- [ ] Exact venue and branch confirmed
- [ ] Address checked
- [ ] Latitude/longitude obtained from a trusted source
- [ ] Menu/entry price checked, with observation date
- [ ] Price range describes per-person spending and specific items/activities
- [ ] Opening/access conditions checked (especially parks, grounds, malls, places of worship)
- [ ] Source and verification date stored
- [ ] Record moved from `research_candidate` to `active`

## Import note
The JSON is a research-friendly seed file, not a Supabase-ready SQL insert. Use a small import script or dashboard after mapping `latitude`/`longitude` to PostGIS `location` and only activating verified records.
