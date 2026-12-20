import { useCallback, useEffect, useRef, useState } from 'react';
import { GpsFilter, bearing, haversine, shortestAngleDelta } from '../lib/geo.js';

// Tuning constants for the live-location pipeline.
const MAX_USABLE_ACCURACY_M = 150; // ignore fixes worse than this once we have a position
const MAX_PLAUSIBLE_SPEED_MS = 55; // ~200 km/h: faster than this between fixes is a GPS glitch
const JUMP_CONFIRMATIONS = 3;      // consecutive fixes that must agree before we accept a "teleport"
const MIN_PUBLISH_MOVE_M = 1.5;    // jitter gate while standing still
const MAX_PUBLISH_GAP_MS = 5000;   // ...but always refresh at least this often
const TRAIL_STEP_M = 5;
const TRAIL_MAX_POINTS = 400;
const STALE_AFTER_MS = 20000;

const newCore = () => ({
  filter: new GpsFilter(),
  last: null,          // last accepted raw fix
  published: null,     // last published (filtered) position
  speed: 0,
  heading: null,
  headingAnchor: null,
  pending: [],         // candidate fixes after a suspicious jump
  lastPublishAt: 0,
  lastFixAt: 0,
});

const smoothAngle = (prev, next, alpha = 0.5) => (prev == null ? next : (prev + alpha * shortestAngleDelta(prev, next) + 360) % 360);
const gaussian = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

export const signalQuality = (accuracy) => (accuracy <= 20 ? 'good' : accuracy <= 60 ? 'fair' : 'weak');

/**
 * Real-time location for the blue dot.
 *
 * Pipeline per raw fix:  validate -> reject outliers -> Kalman smooth -> derive speed/heading
 *                        -> jitter gate -> publish (+ breadcrumb trail).
 * `startSimulation(path)` feeds synthetic, noisy fixes through the same pipeline for demos.
 */
export default function useLiveLocation() {
  const [status, setStatus] = useState('idle'); // idle | locating | live | denied | unsupported | error
  const [source, setSource] = useState(null);   // 'gps' | 'simulated' | null
  const [position, setPosition] = useState(null);
  const [trail, setTrail] = useState([]);
  const [message, setMessage] = useState('');
  const [stale, setStale] = useState(false);

  const core = useRef(newCore());
  const watchId = useRef(null);
  const simTimer = useRef(null);
  const wakeLock = useRef(null);
  const sourceRef = useRef(null);

  const releaseWakeLock = useCallback(() => {
    wakeLock.current?.release?.().catch(() => {});
    wakeLock.current = null;
  }, []);

  const requestWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        wakeLock.current = await navigator.wakeLock.request('screen');
      }
    } catch { /* optional nicety: ignore */ }
  }, []);

  const ingest = useCallback((fix) => {
    const c = core.current;
    const timestamp = fix.timestamp || Date.now();
    c.lastFixAt = Date.now();
    setStale(false);

    if (c.last) {
      if (timestamp <= c.last.timestamp) return;                    // out-of-order / duplicate
      if (fix.accuracy > MAX_USABLE_ACCURACY_M) return;             // too imprecise to move the dot
      const dist = haversine(c.last, fix);
      const dt = (timestamp - c.last.timestamp) / 1000;
      const suspicious = dist > Math.max(60, c.last.accuracy + fix.accuracy) && dist / dt > MAX_PLAUSIBLE_SPEED_MS;
      if (suspicious) {
        c.pending.push(fix);
        const anchor = c.pending[c.pending.length - 1];
        const agree = c.pending.length >= JUMP_CONFIRMATIONS && c.pending.every((p) => haversine(p, anchor) < 100);
        if (!agree) return;                                         // looks like a glitch: wait for confirmation
        // Several fixes agree on the new place: it's a real jump, so restart cleanly.
        c.filter.reset();
        c.last = null;
        c.published = null;
        c.headingAnchor = null;
        c.speed = 0;
        setTrail([]);
      }
      c.pending = [];
    }

    const filtered = c.filter.process({ lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, timestamp }, c.speed);
    const prev = c.published;
    const moved = prev ? haversine(prev, filtered) : 0;
    const dtPub = prev ? (timestamp - prev.timestamp) / 1000 : 0;

    // Speed: trust the device value, otherwise derive from smoothed displacement.
    let speed;
    if (Number.isFinite(fix.speed) && fix.speed >= 0) speed = fix.speed;
    else if (prev && dtPub > 0.3) speed = c.speed * 0.6 + (moved > 2 ? moved / dtPub : 0) * 0.4;
    else speed = c.speed;
    c.speed = speed;

    // Heading: device compass course when moving, otherwise bearing between anchor points.
    if (Number.isFinite(fix.heading) && speed >= 0.8) {
      c.heading = smoothAngle(c.heading, fix.heading);
    } else {
      if (!c.headingAnchor) c.headingAnchor = filtered;
      if (haversine(c.headingAnchor, filtered) >= Math.max(6, fix.accuracy * 0.5)) {
        c.heading = smoothAngle(c.heading, bearing(c.headingAnchor, filtered));
        c.headingAnchor = filtered;
      }
    }

    c.last = { lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, timestamp };

    // Jitter gate: don't wiggle the dot when standing still.
    if (prev && moved < MIN_PUBLISH_MOVE_M && Date.now() - c.lastPublishAt < MAX_PUBLISH_GAP_MS) return;

    const next = {
      lat: filtered.lat,
      lon: filtered.lon,
      accuracy: Math.round(fix.accuracy),
      speed,
      heading: c.heading,
      timestamp,
      quality: signalQuality(fix.accuracy),
    };
    c.published = next;
    c.lastPublishAt = Date.now();
    setPosition(next);
    setStatus('live');
    setMessage('');
    setTrail((old) => {
      const lastPoint = old[old.length - 1];
      if (lastPoint && haversine({ lat: lastPoint[0], lon: lastPoint[1] }, next) < TRAIL_STEP_M) return old;
      const grown = [...old, [next.lat, next.lon]];
      return grown.length > TRAIL_MAX_POINTS ? grown.slice(-TRAIL_MAX_POINTS) : grown;
    });
  }, []);

  const clearSources = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    if (simTimer.current) clearInterval(simTimer.current);
    simTimer.current = null;
    releaseWakeLock();
  }, [releaseWakeLock]);

  const resetState = useCallback(() => {
    core.current = newCore();
    setPosition(null);
    setTrail([]);
    setStale(false);
  }, []);

  const stop = useCallback(() => {
    clearSources();
    resetState();
    sourceRef.current = null;
    setSource(null);
    setStatus('idle');
    setMessage('');
  }, [clearSources, resetState]);

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setStatus('unsupported');
      setMessage('This browser has no location support. Type a starting area instead.');
      return;
    }
    clearSources();
    resetState();
    sourceRef.current = 'gps';
    setSource('gps');
    setStatus('locating');
    setMessage('Waiting for a GPS fix…');
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => ingest({
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speed: pos.coords.speed,
        heading: pos.coords.heading,
        timestamp: pos.timestamp,
      }),
      (err) => {
        if (err.code === 1) {
          clearSources();
          setStatus('denied');
          setSource(null);
          sourceRef.current = null;
          setMessage('Location permission is blocked. Allow it in your browser settings, or type a starting area.');
        } else if (err.code === 3) {
          setMessage('Still searching for a signal. Move near a window or outdoors.');
        } else {
          setMessage('Location is temporarily unavailable. We will keep trying.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
    requestWakeLock();
  }, [clearSources, resetState, ingest, requestWakeLock]);

  /** Demo mode: walk a polyline [{lat, lon}, ...] with realistic GPS noise, through the same pipeline. */
  const startSimulation = useCallback((path, metersPerSecond = 9) => {
    if (!path || path.length < 2) return;
    clearSources();
    resetState();
    sourceRef.current = 'simulated';
    setSource('simulated');
    setStatus('locating');
    setMessage('Simulated walk (demo). Not your real position.');

    const cumulative = [0];
    for (let i = 1; i < path.length; i += 1) cumulative.push(cumulative[i - 1] + haversine(path[i - 1], path[i]));
    const total = cumulative[cumulative.length - 1];
    const pointAt = (d) => {
      let i = 1;
      while (i < cumulative.length - 1 && cumulative[i] < d) i += 1;
      const span = cumulative[i] - cumulative[i - 1] || 1;
      const t = Math.min(1, Math.max(0, (d - cumulative[i - 1]) / span));
      return { lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * t, lon: path[i - 1].lon + (path[i].lon - path[i - 1].lon) * t };
    };
    const noisy = (p, sigmaM) => ({
      lat: p.lat + (gaussian() * sigmaM) / 110574,
      lon: p.lon + (gaussian() * sigmaM) / (111320 * Math.cos((p.lat * Math.PI) / 180)),
    });

    let travelled = 0;
    const tick = () => {
      travelled = Math.min(total, travelled + metersPerSecond);
      const p = noisy(pointAt(travelled), 4);
      ingest({ ...p, accuracy: 7 + Math.random() * 8, speed: null, heading: null, timestamp: Date.now() });
      if (travelled >= total) {
        clearInterval(simTimer.current);
        simTimer.current = null;
        setMessage('Simulated walk finished.');
      }
    };
    tick();
    simTimer.current = setInterval(tick, 1000);
  }, [clearSources, resetState, ingest]);

  // Flag a stalled GPS feed (tunnel, indoors, tab throttled).
  useEffect(() => {
    if (status !== 'live' || source !== 'gps') return undefined;
    const id = setInterval(() => {
      if (Date.now() - core.current.lastFixAt > STALE_AFTER_MS) setStale(true);
    }, 4000);
    return () => clearInterval(id);
  }, [status, source]);

  // Browsers drop the wake lock when the tab is hidden; take it back on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && sourceRef.current === 'gps' && !wakeLock.current) requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [requestWakeLock]);

  useEffect(() => () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    if (simTimer.current) clearInterval(simTimer.current);
    wakeLock.current?.release?.().catch(() => {});
  }, []);

  return {
    status,
    source,
    position,
    trail,
    message,
    stale,
    isTracking: status === 'locating' || status === 'live',
    isSimulated: source === 'simulated',
    start,
    stop,
    startSimulation,
  };
}
