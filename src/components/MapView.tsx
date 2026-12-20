import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CATEGORY_BY_ID } from '../lib/categories';
import type { LatLon, LivePosition, Place, RouteResult } from '../types';

export const SILIGURI_CENTER: [number, number] = [26.7271, 88.3953];
const GLIDE_MS = 900;
const TILES = {
  // Free OpenStreetMap tiles. Dark mode reuses the same tiles with a CSS filter (see styles.css).
  light: import.meta.env.VITE_TILE_LIGHT || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  dark: import.meta.env.VITE_TILE_DARK || import.meta.env.VITE_TILE_LIGHT || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
};
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

export interface Inset { top: number; right: number; bottom: number; left: number }

interface Props {
  places: Place[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  route: RouteResult | null;
  alternatives: RouteResult[];
  onPickAlternative: (index: number) => void;
  destination: Place | null;
  user: LivePosition | null;
  trail: [number, number][];
  following: boolean;
  heading: boolean;
  onUserPan: () => void;
  recenterSignal: number;
  dark: boolean;
  inset: Inset;
  zoomSignal: { dir: 1 | -1; n: number };
}

const pinIcon = (place: Place, selected: boolean) => {
  const cat = CATEGORY_BY_ID[place.category];
  return L.divIcon({
    className: '',
    html: `<span class="pin${selected ? ' pin-selected' : ''}" style="--pin:${cat.color}"><span class="pin-glyph">${cat.emoji}</span></span>`,
    iconSize: [30, 38],
    iconAnchor: [15, 36],
  });
};

const userIcon = () => L.divIcon({
  className: '',
  html: '<div class="user"><span class="user-pulse"></span><span class="user-pulse user-pulse-2"></span><span class="user-cone"></span><span class="user-dot"></span></div>',
  iconSize: [80, 80],
  iconAnchor: [40, 40],
});

const destIcon = () => L.divIcon({ className: '', html: '<span class="dest-pin"></span>', iconSize: [28, 38], iconAnchor: [14, 36] });
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const toLatLngs = (r: RouteResult) => r.geometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number]);

export default function MapView(props: Props) {
  const { places, selectedId, onSelect, route, alternatives, onPickAlternative, destination, user, trail, following, heading, onUserPan, recenterSignal, dark, inset, zoomSignal } = props;
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tile = useRef<L.TileLayer | null>(null);
  const layers = useRef<{ places: L.LayerGroup; route: L.LayerGroup; user: L.LayerGroup } | null>(null);
  const following_ = useRef(following);
  const heading_ = useRef(heading);
  const onUserPan_ = useRef(onUserPan);
  const onSelect_ = useRef(onSelect);
  const onAlt_ = useRef(onPickAlternative);
  const inset_ = useRef(inset);
  const u = useRef<{ marker: L.Marker | null; circle: L.Circle | null; trail: L.Polyline | null; current: [number, number] | null; raf: number; heading: number | null; flyingUntil: number }>(
    { marker: null, circle: null, trail: null, current: null, raf: 0, heading: null, flyingUntil: 0 });
  following_.current = following; heading_.current = heading; onUserPan_.current = onUserPan; onSelect_.current = onSelect; onAlt_.current = onPickAlternative; inset_.current = inset;

  // Map instance
  useEffect(() => {
    if (!el.current || map.current) return undefined;
    const m = L.map(el.current, { zoomControl: false, attributionControl: false, zoomSnap: 0.5, zoomDelta: 1, wheelPxPerZoomLevel: 90 }).setView(SILIGURI_CENTER, 13);
    L.control.attribution({ position: 'bottomright', prefix: false }).addTo(m);
    tile.current = L.tileLayer(dark ? TILES.dark : TILES.light, { maxZoom: 19, attribution: ATTRIBUTION, className: 'base-tiles' }).addTo(m);
    layers.current = { places: L.layerGroup().addTo(m), route: L.layerGroup().addTo(m), user: L.layerGroup().addTo(m) };
    map.current = m;
    m.on('click', () => onSelect_.current(null));
    m.on('dragstart', () => { following_.current = false; onUserPan_.current(); });
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    const uu = u.current;
    return () => { cancelAnimationFrame(uu.raf); ro.disconnect(); m.remove(); map.current = null; uu.marker = null; uu.circle = null; uu.trail = null; uu.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Light / dark tiles
  useEffect(() => { tile.current?.setUrl(dark ? TILES.dark : TILES.light); }, [dark]);

  // Zoom buttons
  useEffect(() => {
    if (!zoomSignal.n) return;
    if (zoomSignal.dir > 0) map.current?.zoomIn(); else map.current?.zoomOut();
  }, [zoomSignal]);

  // Place pins
  useEffect(() => {
    const g = layers.current?.places;
    if (!g) return;
    g.clearLayers();
    const hide = !!route;
    places.forEach((p) => {
      if (hide) return;
      const sel = p.id === selectedId;
      const marker = L.marker([p.lat, p.lon], { icon: pinIcon(p, sel), zIndexOffset: sel ? 900 : 0, keyboard: true, title: p.name });
      marker.bindTooltip(p.name, { direction: 'top', offset: [0, -30], className: 'pin-tip' });
      marker.on('click', (e) => { L.DomEvent.stopPropagation(e); onSelect_.current(p.id); });
      marker.addTo(g);
    });
  }, [places, selectedId, route]);

  // Fly to selected place (and keep it clear of the panel)
  useEffect(() => {
    const m = map.current;
    if (!m || !selectedId || route) return;
    const p = places.find((x) => x.id === selectedId);
    if (!p) return;
    const i = inset_.current;
    const size = m.getSize();
    const target = m.project([p.lat, p.lon], Math.max(m.getZoom(), 15));
    // shift so the pin sits in the visible region centre
    const dx = (i.left - i.right) / 2; const dy = (i.top - i.bottom) / 2;
    const centre = m.unproject(target.subtract([dx, dy]), Math.max(m.getZoom(), 15));
    void size;
    m.flyTo(centre, Math.max(m.getZoom(), 15), { duration: reduceMotion() ? 0 : 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Route lines
  useEffect(() => {
    const m = map.current; const g = layers.current?.route;
    if (!m || !g) return;
    g.clearLayers();
    if (!route) return;
    alternatives.forEach((alt, i) => {
      const pts = toLatLngs(alt);
      L.polyline(pts, { color: '#ffffff', weight: 9, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(g);
      const line = L.polyline(pts, { color: '#8ab4f8', weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(g);
      line.on('click', (e) => { L.DomEvent.stopPropagation(e); onAlt_.current(i); });
    });
    const pts = toLatLngs(route);
    L.polyline(pts, { color: '#0b57d0', weight: 11, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(g);
    L.polyline(pts, { color: '#4285f4', weight: 7, opacity: 1, lineCap: 'round', lineJoin: 'round', className: 'route-main' }).addTo(g);
    if (destination) L.marker([destination.lat, destination.lon], { icon: destIcon(), interactive: false, zIndexOffset: 800 }).addTo(g);
    if (!following_.current) {
      const i = inset_.current;
      m.fitBounds(pts, { paddingTopLeft: [i.left + 32, i.top + 40], paddingBottomRight: [i.right + 32, i.bottom + 32], maxZoom: 17, animate: !reduceMotion() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, alternatives, destination?.lat, destination?.lon]);

  // The live blue dot
  useEffect(() => {
    const m = map.current; const g = layers.current?.user;
    if (!m || !g) return;
    const s = u.current;
    if (!user) {
      cancelAnimationFrame(s.raf); g.clearLayers();
      Object.assign(s, { marker: null, circle: null, trail: null, current: null, heading: null });
      return;
    }
    const target: [number, number] = [user.lat, user.lon];
    const created = !s.marker;
    if (created) {
      s.circle = L.circle(target, { radius: user.accuracy, className: 'accuracy-ring', interactive: false }).addTo(g);
      s.trail = L.polyline([], { className: 'trail', interactive: false }).addTo(g);
      s.marker = L.marker(target, { icon: userIcon(), interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(g);
      s.current = target;
      if (following_.current) { m.flyTo(target, Math.max(m.getZoom(), 16), { duration: 1 }); s.flyingUntil = performance.now() + 1100; }
    }
    s.circle?.setRadius(user.accuracy);
    const cone = s.marker?.getElement()?.querySelector<HTMLElement>('.user-cone');
    if (cone) {
      if (user.heading != null && Number.isFinite(user.heading)) {
        if (s.heading == null) s.heading = user.heading;
        else s.heading += ((user.heading - (((s.heading % 360) + 360) % 360) + 540) % 360) - 180;
        cone.style.transform = `rotate(${s.heading}deg)`;
        cone.classList.add('on');
      } else cone.classList.remove('on');
    }
    cancelAnimationFrame(s.raf);
    const from = s.current ?? target;
    const place = (ll: [number, number]) => {
      s.marker?.setLatLng(ll); s.circle?.setLatLng(ll); s.current = ll;
      if (following_.current && performance.now() > s.flyingUntil) m.setView(ll, m.getZoom(), { animate: false });
    };
    if (created || reduceMotion() || (from[0] === target[0] && from[1] === target[1])) place(target);
    else {
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / GLIDE_MS);
        place([from[0] + (target[0] - from[0]) * k, from[1] + (target[1] - from[1]) * k]);
        if (k < 1) s.raf = requestAnimationFrame(step);
      };
      s.raf = requestAnimationFrame(step);
    }
  }, [user]);

  useEffect(() => { u.current.trail?.setLatLngs(trail); }, [trail, user]);

  // Recenter button
  useEffect(() => {
    const m = map.current; const s = u.current;
    if (!m || !recenterSignal || !s.current) return;
    m.flyTo(s.current, Math.max(m.getZoom(), 16), { duration: 0.8 });
    s.flyingUntil = performance.now() + 900;
  }, [recenterSignal]);

  return <div ref={el} className="map-canvas" role="application" aria-label="Map of Siliguri" />;
}

export type { LatLon };
