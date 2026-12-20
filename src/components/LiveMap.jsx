import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const SILIGURI_CENTER = [26.7271, 88.3953];
const TILE_URL = import.meta.env.VITE_OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const GLIDE_MS = 900;

const FOOD = ['restaurant', 'cafe', 'fast_food', 'food_court', 'ice_cream', 'pub', 'bakery', 'tea'];
const GREEN = ['park', 'garden', 'playground'];
export const kindGroup = (kind) => (FOOD.includes(kind) ? 'food' : GREEN.includes(kind) ? 'green' : 'shop');

function markerIcon(kind, selected = false, group = 'food') {
  const className = kind === 'origin'
    ? 'pp-map-marker pp-map-origin'
    : `pp-map-marker pp-map-place pp-group-${group}${selected ? ' pp-map-selected' : ''}`;
  return L.divIcon({ className: '', html: `<span class="${className}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
}

const userIcon = () => L.divIcon({
  className: '',
  html: '<div class="pp-user"><span class="pp-user-pulse"></span><span class="pp-user-cone"></span><span class="pp-user-dot"></span></div>',
  iconSize: [72, 72],
  iconAnchor: [36, 36],
});

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function LiveMap({ origin, places, route, selectedPlaceId, onPlaceSelect, user, trail, following, onUserPan, recenterSignal }) {
  const elementRef = useRef(null);
  const mapRef = useRef(null);
  const originLayerRef = useRef(null);
  const placesLayerRef = useRef(null);
  const routeLayerRef = useRef(null);
  const userLayerRef = useRef(null);
  const lastOriginKeyRef = useRef(null);
  const routeWasVisibleRef = useRef(false);
  const followingRef = useRef(following);
  const onUserPanRef = useRef(onUserPan);
  const userStateRef = useRef({ marker: null, circle: null, trail: null, current: null, raf: 0, heading: null, flyingUntil: 0 });
  followingRef.current = following;
  onUserPanRef.current = onUserPan;

  // Map instance
  useEffect(() => {
    if (!elementRef.current || mapRef.current) return undefined;
    const map = L.map(elementRef.current, { zoomControl: false, scrollWheelZoom: true }).setView(SILIGURI_CENTER, 13);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
    }).addTo(map);
    originLayerRef.current = L.layerGroup().addTo(map);
    placesLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    // Only a real drag by the person (not our own panning) turns off "follow me".
    map.on('dragstart', () => {
      followingRef.current = false;
      onUserPanRef.current?.();
    });
    const resizeObserver = new ResizeObserver(() => map.invalidateSize());
    resizeObserver.observe(elementRef.current);
    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    const userState = userStateRef.current;
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(userState.raf);
      userState.marker = null;
      userState.circle = null;
      userState.trail = null;
      userState.current = null;
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Start point, nearby places and the chosen route
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    originLayerRef.current.clearLayers();
    placesLayerRef.current.clearLayers();
    routeLayerRef.current.clearLayers();
    const originKey = origin ? `${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}` : null;
    const originChanged = originKey !== lastOriginKeyRef.current;
    if (originChanged) lastOriginKeyRef.current = originKey;
    const chasingUser = followingRef.current;

    if (origin) {
      L.marker([origin.lat, origin.lon], { icon: markerIcon('origin'), zIndexOffset: 1000 })
        .bindTooltip('Your starting point')
        .addTo(originLayerRef.current);
    }

    places.slice(0, 60).forEach((place) => {
      const marker = L.marker([place.lat, place.lon], { icon: markerIcon('place', place.id === selectedPlaceId, kindGroup(place.kind)) }).addTo(placesLayerRef.current);
      marker.bindTooltip(place.name, { direction: 'top' });
      marker.on('click', () => onPlaceSelect?.(place.id));
    });

    if (route?.geometry?.coordinates?.length) {
      const points = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
      L.polyline(points, { color: '#e09a35', weight: 5, opacity: 0.9, lineCap: 'round' }).addTo(routeLayerRef.current);
      if (!chasingUser) map.fitBounds(points, { padding: [36, 36], maxZoom: 16 });
      routeWasVisibleRef.current = true;
    } else if (originChanged && origin) {
      if (!chasingUser) map.setView([origin.lat, origin.lon], 13);
      routeWasVisibleRef.current = false;
    } else if (originChanged && !origin) {
      map.setView(SILIGURI_CENTER, 13);
      routeWasVisibleRef.current = false;
    } else if (routeWasVisibleRef.current) {
      if (!chasingUser) map.setView(origin ? [origin.lat, origin.lon] : SILIGURI_CENTER, 13);
      routeWasVisibleRef.current = false;
    } else if (places.length && !origin) {
      const bounds = L.latLngBounds(places.slice(0, 30).map((p) => [p.lat, p.lon]));
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
    }
  }, [origin, places, route, selectedPlaceId, onPlaceSelect]);

  // The live blue dot: glides between fixes, shows accuracy, heading and trail
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const u = userStateRef.current;

    if (!user) {
      cancelAnimationFrame(u.raf);
      userLayerRef.current.clearLayers();
      Object.assign(u, { marker: null, circle: null, trail: null, current: null, heading: null });
      return;
    }

    const target = [user.lat, user.lon];
    const created = !u.marker;
    if (created) {
      u.circle = L.circle(target, { radius: user.accuracy, className: 'pp-accuracy', interactive: false }).addTo(userLayerRef.current);
      u.trail = L.polyline([], { className: 'pp-trail', interactive: false }).addTo(userLayerRef.current);
      u.marker = L.marker(target, { icon: userIcon(), interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(userLayerRef.current);
      u.current = target;
      if (followingRef.current) {
        map.flyTo(target, Math.max(map.getZoom(), 16), { duration: 1 });
        u.flyingUntil = performance.now() + 1100;
      }
    }

    u.circle.setRadius(user.accuracy);

    // Heading cone (unwrapped angle so it always turns the short way round)
    const cone = u.marker.getElement()?.querySelector('.pp-user-cone');
    if (cone) {
      if (Number.isFinite(user.heading)) {
        if (u.heading == null) u.heading = user.heading;
        else {
          const normalised = ((u.heading % 360) + 360) % 360;
          u.heading += ((user.heading - normalised + 540) % 360) - 180;
        }
        cone.style.transform = `rotate(${u.heading}deg)`;
        cone.classList.add('on');
      } else {
        cone.classList.remove('on');
      }
    }

    // Glide from where the dot is drawn now to the new fix
    cancelAnimationFrame(u.raf);
    const from = u.current;
    const place = (latlng) => {
      u.marker.setLatLng(latlng);
      u.circle.setLatLng(latlng);
      u.current = latlng;
      if (followingRef.current && performance.now() > u.flyingUntil) map.setView(latlng, map.getZoom(), { animate: false });
    };
    if (created || prefersReducedMotion() || (from[0] === target[0] && from[1] === target[1])) {
      place(target);
    } else {
      const t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / GLIDE_MS);
        place([from[0] + (target[0] - from[0]) * k, from[1] + (target[1] - from[1]) * k]);
        if (k < 1) u.raf = requestAnimationFrame(step);
      };
      u.raf = requestAnimationFrame(step);
    }
  }, [user]);

  useEffect(() => {
    userStateRef.current.trail?.setLatLngs(trail || []);
  }, [trail, user]);

  // "Recenter" button
  useEffect(() => {
    const map = mapRef.current;
    const u = userStateRef.current;
    if (!map || !recenterSignal || !u.current) return;
    map.flyTo(u.current, Math.max(map.getZoom(), 16), { duration: 0.8 });
    u.flyingUntil = performance.now() + 900;
  }, [recenterSignal]);

  return <div className="live-map-canvas" ref={elementRef} role="application" aria-label="Interactive OpenStreetMap showing Siliguri and nearby places" />;
}
