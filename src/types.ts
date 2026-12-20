export type LatLon = { lat: number; lon: number };

export type CategoryId =
  | 'restaurant' | 'cafe' | 'street' | 'park' | 'temple' | 'mall'
  | 'market' | 'transit' | 'hospital' | 'edu' | 'hotel' | 'sight';

export interface Place extends LatLon {
  id: string;
  name: string;
  category: CategoryId;
  categoryLabel: string;
  locality: string;
  /** 0 = free / not applicable, 1 = ₹, 2 = ₹₹, 3 = ₹₹₹ */
  price: 0 | 1 | 2 | 3;
  blurb: string;
  /** true for hand-curated coordinates (±300 m); false for live OpenStreetMap data */
  approximate: boolean;
  source?: 'curated' | 'openstreetmap';
  distanceM?: number;
}

export type TravelMode = 'drive' | 'walk' | 'bike';

export interface RouteStep {
  type: string;
  modifier?: string;
  name: string;
  distance: number;
  duration: number;
  location: [number, number]; // [lon, lat] of the maneuver
  exit?: number;
}

export interface RouteResult {
  distanceMeters: number;
  durationSeconds: number;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  steps: RouteStep[];
  mode: TravelMode;
  source: string;
}

export interface Fix {
  lat: number;
  lon: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  timestamp: number;
}

export interface LivePosition extends LatLon {
  accuracy: number;
  speed: number;
  heading: number | null;
  timestamp: number;
  quality: 'good' | 'fair' | 'weak';
}
