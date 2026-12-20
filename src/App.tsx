import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView, { type Inset } from './components/MapView';
import { DirectionsPanel, ExplorePanel, NavBanner, NavBar, PlaceDetail, StartPicker, type PriceFilter } from './components/Panels';
import { Icon } from './components/Icons';
import data from './data/places.json';
import useLiveLocation from './hooks/useLiveLocation';
import useMedia from './hooks/useMedia';
import { fetchNearby, fetchRoutes, osmToPlace, searchOnline, searchResultToPlace } from './lib/api';
import { CATEGORIES } from './lib/categories';
import { haversine } from './lib/geo';
import { useNavState } from './lib/navigation';
import type { CategoryId, LatLon, Place, RouteResult, TravelMode } from './types';

const CURATED: Place[] = (data.places as Omit<Place, 'source'>[]).map((p) => ({ ...p, source: 'curated' as const }));
const FEATURED = ['surya-sen-park', 'city-centre-siliguri', 'salugara-buddha-monastery', 'bengal-safari-park', 'iskcon-siliguri', 'bidhan-market', 'rabindra-bhawan-siliguri', 'mahananda-wildlife-sanctuary', 'cosmos-mall', 'momo-stalls-hakim-para'];
type View = 'explore' | 'place' | 'directions' | 'picker' | 'navigating';
type Snap = 'peek' | 'half' | 'full';
const NO_ROUTES: RouteResult[] = [];

export default function App() {
  const live = useLiveLocation();
  const desktop = useMedia('(min-width: 900px)');
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const [themePref, setThemePref] = useState<'auto' | 'light' | 'dark'>(() => { try { return (localStorage.getItem('theme') as 'light' | 'dark') || 'auto'; } catch { return 'auto'; } });
  const dark = themePref === 'auto' ? systemDark : themePref === 'dark';
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);

  const [view, setView] = useState<View>('explore');
  const [snap, setSnap] = useState<Snap>('half');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryId | null>(null);
  const [price, setPrice] = useState<PriceFilter>('any');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [extra, setExtra] = useState<Place[]>([]);       // live OSM + online search results
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState('');
  const [onlineQuery, setOnlineQuery] = useState('');

  const [mode, setMode] = useState<TravelMode>('drive');
  const [originPlace, setOriginPlace] = useState<Place | null>(null);
  const [routes, setRoutes] = useState<RouteResult[]>([]);
  const [routeIndex, setRouteIndex] = useState(0);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [durations, setDurations] = useState<Partial<Record<TravelMode, number>>>({});
  const [following, setFollowing] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const [zoomSignal, setZoomSignal] = useState({ dir: 1 as 1 | -1, n: 0 });
  const [navigating, setNavigating] = useState(false);

  const livePosRef = useRef(live.position);
  livePosRef.current = live.position;
  const hasFix = !!live.position;

  const all = useMemo(() => {
    const seen = new Set(CURATED.map((p) => p.name.toLowerCase()));
    return [...CURATED, ...extra.filter((e) => e.id.startsWith('web-') || !seen.has(e.name.toLowerCase()))];
  }, [extra]);

  const withDistance = useCallback((list: Place[]): Place[] => {
    const from: LatLon | null = live.position;
    return list.map((p) => ({ ...p, distanceM: from ? haversine(from, p) : undefined }));
    // only recompute when the position moves meaningfully
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.position && Math.round(live.position.lat * 2000), live.position && Math.round(live.position.lon * 2000)]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = all.filter((p) => !p.id.startsWith('web-') || (!!q && onlineQuery === q));
    if (category) list = list.filter((p) => p.category === category);
    if (price !== 'any') list = list.filter((p) => (price === 'free' ? p.price === 0 : p.price === Number(price)));
    if (q) {
      list = list.filter((p) => p.id.startsWith('web-') || `${p.name} ${p.locality} ${p.categoryLabel} ${p.blurb}`.toLowerCase().includes(q))
        .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));
    } else if (!category && price === 'any') {
      list = FEATURED.map((id) => all.find((p) => p.id === id)).filter((p): p is Place => !!p);
    }
    const dist = withDistance(list);
    return live.position && (category || q) ? dist.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0)) : dist;
  }, [all, query, category, price, onlineQuery, withDistance, live.position]);

  const heading = query.trim() ? 'Results' : category ? CATEGORIES.find((c) => c.id === category)!.label : price !== 'any' ? 'Matching places' : 'Popular in Siliguri';
  const selected = useMemo(() => withDistance(all.filter((p) => p.id === selectedId))[0] ?? null, [all, selectedId, withDistance]);
  const nearby = useMemo(() => (selected ? all.filter((p) => p.id !== selected.id).map((p) => ({ ...p, distanceM: haversine(selected, p) })).sort((x, y) => (x.distanceM ?? 0) - (y.distanceM ?? 0)).slice(0, 4) : []), [all, selected]);

  // Live OpenStreetMap venues around the city centre (best effort; curated data works without the API).
  useEffect(() => {
    let cancelled = false;
    fetchNearby({ lat: 26.7271, lon: 88.3953 }, 4500)
      .then((r) => { if (!cancelled) setExtra((old) => [...old.filter((p) => p.id.startsWith('web-')), ...r.places.map(osmToPlace)]); })
      .catch(() => { /* API offline: keep curated places */ });
    return () => { cancelled = true; };
  }, []);

  // ---- routing ----
  const destination = selected;
  const originKey = originPlace ? originPlace.id : hasFix ? 'live' : 'none';
  const abortRef = useRef<AbortController | null>(null);

  const loadRoutes = useCallback(async (from: LatLon, to: LatLon, m: TravelMode, quiet = false) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    if (!quiet) { setRoutes([]); setRouteLoading(true); setRouteError(''); }
    try {
      const res = await fetchRoutes(from, to, m, ac.signal);
      if (ac.signal.aborted) return;
      if (!res.routes.length) throw new Error('No route was found for this mode.');
      setRoutes(res.routes); setRouteIndex(0); setRouteError('');
      setDurations((d) => ({ ...d, [m]: res.routes[0].durationSeconds }));
    } catch (e) {
      if (ac.signal.aborted) return;
      setRoutes([]);
      setRouteError(e instanceof Error ? e.message : 'Could not calculate this route.');
    } finally { if (!ac.signal.aborted) setRouteLoading(false); }
  }, []);

  useEffect(() => {
    if (view !== 'directions' || !destination) return undefined;
    const from = originPlace ?? livePosRef.current;
    if (!from) { setRoutes([]); setRouteLoading(false); setRouteError(''); return undefined; }
    void loadRoutes(from, destination, mode);
    return () => { abortRef.current?.abort(); setRouteLoading(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, destination?.id, mode, originKey, loadRoutes]);

  const route = routes[routeIndex] ?? null;
  const nav = useNavState(navigating ? route : null, live.position);

  // Re-route when the user strays from the line.
  const offCount = useRef(0);
  const lastReroute = useRef(0);
  useEffect(() => {
    if (!navigating || !nav || live.isSimulated || !destination || !live.position) return;
    offCount.current = nav.offRouteMeters > 70 ? offCount.current + 1 : 0;
    if (offCount.current >= 3 && Date.now() - lastReroute.current > 15000) {
      lastReroute.current = Date.now(); offCount.current = 0;
      void loadRoutes(live.position, destination, mode, true);
    }
  }, [nav, navigating, live.isSimulated, live.position, destination, mode, loadRoutes]);

  // ---- actions ----
  const openPlace = useCallback((p: Place) => { setSelectedId(p.id); setView('place'); setSnap('half'); }, []);
  const selectPin = useCallback((id: string | null) => {
    if (navigating) return;
    if (id) { setSelectedId(id); setView((v) => (v === 'directions' ? v : 'place')); setSnap((s) => (s === 'full' ? 'half' : s)); }
    else if (view === 'place') { setView('explore'); setSelectedId(null); }
  }, [navigating, view]);

  const startDirections = useCallback((p: Place) => {
    setSelectedId(p.id); setView('directions'); setSnap('half'); setOriginPlace(null); setRoutes([]); setDurations({}); setRouteError('');
    if (!live.isTracking) { setFollowing(false); live.start(); }
  }, [live]);

  const back = () => {
    if (view === 'directions') { setView('place'); setRoutes([]); setDurations({}); }
    else if (view === 'place') { setView('explore'); setSelectedId(null); }
  };

  const endNavigation = () => {
    setNavigating(false); setFollowing(false); setView('directions'); setSnap('half');
    if (live.isSimulated) live.stop();
  };

  const startNavigation = () => {
    if (!route) return;
    setNavigating(true); setView('navigating'); setFollowing(true);
    if (!live.isTracking) live.start();
    setRecenter((n) => n + 1);
  };

  const previewTrip = () => {
    if (!route) return;
    setNavigating(true); setView('navigating'); setFollowing(true);
    live.startSimulation(route.geometry.coordinates.map(([lon, lat]) => ({ lat, lon })), mode === 'drive' ? 14 : mode === 'bike' ? 6 : 3);
  };

  const swap = () => {
    if (!destination) return;
    if (originPlace) { const o = originPlace; setOriginPlace(destination); setSelectedId(o.id); }
  };

  const toggleLocate = () => {
    if (!live.isTracking) { setFollowing(true); live.start(); }
    else { setFollowing(true); setRecenter((n) => n + 1); }
  };

  const searchWeb = async (q: string) => {
    setOnlineBusy(true); setOnlineError('');
    try {
      const r = await searchOnline(q);
      const mapped = r.results.map(searchResultToPlace);
      if (!mapped.length) setOnlineError('Nothing found. Try another name.');
      setOnlineQuery(q.toLowerCase()); setCategory(null); setPrice('any');
      setExtra((old) => [...mapped, ...old.filter((o) => !o.id.startsWith('web-'))]);
    } catch (e) { setOnlineError(e instanceof Error ? e.message : 'Search is unavailable right now.'); }
    finally { setOnlineBusy(false); }
  };

  // ---- layout ----
  const sheetH = typeof window === 'undefined' ? 700 : window.innerHeight;
  const sheetVisible = snap === 'peek' ? 176 : snap === 'half' ? Math.round(sheetH * 0.46) : Math.round(sheetH * 0.9);
  const inset: Inset = navigating
    ? { top: desktop ? 40 : 150, right: 24, bottom: 120, left: desktop ? 440 : 24 }
    : desktop ? { top: 40, right: 72, bottom: 40, left: 440 } : { top: 40, right: 24, bottom: Math.min(sheetVisible, Math.round(sheetH * 0.5)) + 20, left: 24 };

  const mapPlaces = useMemo(() => (view === 'navigating' ? [] : results), [view, results]);
  const panelHidden = view === 'navigating';

  // sheet dragging (mobile)
  const drag = useRef<{ y: number; snap: Snap; moved: boolean } | null>(null);
  const [dragDy, setDragDy] = useState(0);
  const order: Snap[] = ['peek', 'half', 'full'];
  const onDragStart = (e: React.PointerEvent) => { drag.current = { y: e.clientY, snap, moved: false }; (e.target as HTMLElement).setPointerCapture(e.pointerId); };
  const onDragMove = (e: React.PointerEvent) => { if (drag.current) { const dy = e.clientY - drag.current.y; if (Math.abs(dy) > 4) drag.current.moved = true; setDragDy(dy); } };
  const onDragEnd = () => {
    if (!drag.current) return;
    const { snap: from, moved } = drag.current;
    const idx = order.indexOf(from);
    if (moved) {
      if (dragDy < -40 && idx < 2) setSnap(order[idx + 1]);
      else if (dragDy > 40 && idx > 0) setSnap(order[idx - 1]);
    } else setSnap(order[(idx + 1) % 3]);
    drag.current = null; setDragDy(0);
  };

  const panelStyle = desktop ? undefined : { transform: `translateY(calc(100% - ${Math.max(120, sheetVisible - dragDy)}px))`, transition: drag.current ? 'none' : undefined };

  return (
    <div className="app">
      <MapView
        places={mapPlaces} selectedId={selectedId} onSelect={selectPin}
        route={view === 'directions' || navigating ? route : null}
        alternatives={view === 'directions' && !navigating ? routes : NO_ROUTES}
        onPickAlternative={setRouteIndex}
        destination={view === 'directions' || navigating ? destination : null}
        user={live.position} trail={live.trail} following={following} heading={navigating}
        onUserPan={() => setFollowing(false)} recenterSignal={recenter} dark={dark} inset={inset} zoomSignal={zoomSignal}
      />

      {/* Map controls */}
      <div className={`map-controls${panelHidden ? ' low' : ''}`}>
        <div className="ctl-group">
          <button className="ctl" onClick={() => setZoomSignal((z) => ({ dir: 1, n: z.n + 1 }))} aria-label="Zoom in"><Icon name="plus" /></button>
          <button className="ctl" onClick={() => setZoomSignal((z) => ({ dir: -1, n: z.n + 1 }))} aria-label="Zoom out"><Icon name="minus" /></button>
        </div>
        <button className={`ctl round${live.isTracking ? ' on' : ''}${following ? ' following' : ''}`} onClick={toggleLocate} aria-label={live.isTracking ? 'Re-centre on my location' : 'Show my location'}>
          <Icon name={following ? 'navigate' : 'locate'} />
        </button>
        <button className="ctl round" aria-label="Toggle dark mode" onClick={() => { const n = dark ? 'light' : 'dark'; setThemePref(n); try { localStorage.setItem('theme', n); } catch { /* ignore */ } }}>
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
      </div>

      {!originPlace && (live.status === 'denied' || live.status === 'unsupported' || (live.message && live.status !== 'live' && live.isTracking)) && view !== 'navigating' && (
        <div className="toast" role="status">{live.message}</div>
      )}
      {live.stale && view !== 'navigating' && <div className="toast" role="status">GPS signal lost. Waiting for a fix…</div>}

      {/* Panel / bottom sheet */}
      {!panelHidden && (
        <aside className={`panel snap-${snap}`} style={panelStyle} aria-label="Places and directions">
          <div className="grabber" onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd} role="button" aria-label="Resize panel" tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter') setSnap(order[(order.indexOf(snap) + 1) % 3]); }}><span /></div>
          <div className="panel-body">
            {view === 'explore' && (
              <>
                <header className="brand"><span className="logo" aria-hidden="true"><Icon name="pin" size={18} /></span><b>Siliguri Maps</b></header>
                <ExplorePanel query={query} setQuery={(q) => { setQuery(q); setOnlineError(''); }} category={category} setCategory={setCategory} price={price} setPrice={setPrice}
                  results={results} heading={heading} onOpen={openPlace} onDirections={startDirections} onSearchOnline={(q) => void searchWeb(q)}
                  onlineBusy={onlineBusy} onlineError={onlineError} onFocus={() => setSnap('full')} />
              </>
            )}
            {view === 'place' && selected && <PlaceDetail place={selected} nearby={nearby} onBack={back} onDirections={() => startDirections(selected)} onOpen={openPlace} />}
            {view === 'directions' && destination && (
              <DirectionsPanel
                fromLabel={originPlace ? originPlace.name : hasFix ? 'Your location' : 'Locating you…'} fromIsLive={!originPlace}
                destination={destination} mode={mode} setMode={(m) => { setMode(m); }}
                routes={routes} routeIndex={routeIndex} setRouteIndex={setRouteIndex} loading={routeLoading} error={routeError}
                locating={!originPlace && !hasFix && (live.status === 'locating' || live.status === 'idle')} locationMessage={live.message}
                onBack={back} onSwap={originPlace ? swap : undefined} onPickFrom={() => setView('picker')} onStart={startNavigation} onPreview={previewTrip}
                onRetry={() => { const f = originPlace ?? livePosRef.current; if (f) void loadRoutes(f, destination, mode); else live.start(); }}
                durations={durations}
              />
            )}
            {view === 'directions' && !originPlace && !hasFix && (live.status === 'denied' || live.status === 'unsupported' || live.status === 'error') && (
              <p className="note"><Icon name="info" size={18} /> {live.message} Pick a starting point instead.</p>
            )}
            {view === 'picker' && (
              <StartPicker places={withDistance(CURATED)} liveAvailable={hasFix} onClose={() => setView('directions')}
                onLive={() => { setOriginPlace(null); if (!live.isTracking) live.start(); setView('directions'); }}
                onPick={(p) => {
                  if (p.id.startsWith('web-')) setExtra((old) => [p, ...old.filter((x) => x.id !== p.id)]);
                  if (!hasFix && live.isTracking) live.stop();
                  setOriginPlace(p); setView('directions');
                }} />
            )}
          </div>
        </aside>
      )}

      {/* Turn-by-turn */}
      {navigating && destination && route && (
        <>
          <NavBanner nav={nav} mode={mode} destination={destination} simulated={live.isSimulated}
            locationMessage={live.status === 'denied' || live.status === 'unsupported' ? live.message : undefined} />
          <NavBar nav={nav} route={route} onEnd={endNavigation} onRecenter={() => { setFollowing(true); setRecenter((n) => n + 1); }} following={following} />
        </>
      )}
    </div>
  );
}
