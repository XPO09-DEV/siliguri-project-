import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LiveMap from './components/LiveMap.jsx';
import GpsControl from './components/GpsControl.jsx';
import useLiveLocation from './hooks/useLiveLocation.js';
import { formatDistance, formatDuration, haversine, routeProgress } from './lib/geo.js';
import { fetchNearbyPlaces, fetchRoute, geocodeLocation } from './services_mapApi.js';

const MOODS = [
  { id: 'chill', icon: '☕', title: 'Chill', hint: 'Slow down' },
  { id: 'foodie', icon: '🥟', title: 'Foodie', hint: 'Good bites' },
  { id: 'outdoors', icon: '🌿', title: 'Outdoors', hint: 'Fresh air' },
  { id: 'friends', icon: '🫶', title: 'With friends', hint: 'Group time' },
  { id: 'explore', icon: '📍', title: 'Explore', hint: 'Find a new spot' },
  { id: 'roam', icon: '🚶', title: 'Just roam', hint: 'No big plan' },
];

// Which OpenStreetMap place types suit each mood. This filters by category only; it says nothing about price.
const MOOD_KINDS = {
  chill: ['cafe', 'bakery', 'tea', 'park', 'garden', 'ice_cream'],
  foodie: ['restaurant', 'fast_food', 'food_court', 'ice_cream', 'bakery', 'cafe'],
  outdoors: ['park', 'garden', 'playground'],
  friends: ['cafe', 'fast_food', 'food_court', 'ice_cream', 'park', 'mall'],
  explore: null,
  roam: ['park', 'garden', 'playground', 'mall', 'tea', 'bakery'],
};

// Fictional demo records. Replace these with verified Siliguri listings before launch.
const DEMO_PLACES = [
  {
    id: 'tea-stop',
    name: 'A little tea & snack stop',
    category: 'Tea stall · Casual',
    description: 'An easygoing stop for chai and a quick bite.',
    spend: 55,
    priceLabel: '₹40–₹70',
    distanceKm: 0.7,
    walkMinutes: 9,
    moods: ['chill', 'foodie', 'friends', 'roam'],
    tag: 'EASY ON THE POCKET',
    icon: '☕',
    tone: 'mint',
    reason: 'A low-cost, relaxed stop that fits your mood.',
  },
  {
    id: 'momo-corner',
    name: 'Neighbourhood momo corner',
    category: 'Street food · Quick stop',
    description: 'A quick snack plan for when the craving hits.',
    spend: 80,
    priceLabel: '₹60–₹100',
    distanceKm: 1.1,
    walkMinutes: 14,
    moods: ['foodie', 'friends', 'explore'],
    tag: 'FOOD MOOD',
    icon: '🥟',
    tone: 'peach',
    reason: 'A food-first pick with room left in your budget.',
  },
  {
    id: 'green-break',
    name: 'Open-air green break',
    category: 'Outdoor space · Take a breather',
    description: 'A simple change of scenery and some fresh air.',
    spend: 30,
    priceLabel: '₹0–₹30',
    distanceKm: 1.4,
    walkMinutes: 18,
    moods: ['outdoors', 'friends', 'roam', 'chill'],
    tag: 'FRESH-AIR PLAN',
    icon: '🌳',
    tone: 'sage',
    reason: 'A mostly free outing that leaves most of your cash untouched.',
  },
  {
    id: 'bakery-break',
    name: 'Small-batch bakery stop',
    category: 'Bakery · Sit and chat',
    description: 'A cosy snack break when you want to sit for a while.',
    spend: 95,
    priceLabel: '₹75–₹120',
    distanceKm: 1.8,
    walkMinutes: 23,
    moods: ['chill', 'foodie', 'friends', 'explore'],
    tag: 'SIT & UNWIND',
    icon: '🥐',
    tone: 'butter',
    reason: 'A slower snack stop for a longer conversation.',
  },
  {
    id: 'street-stroll',
    name: 'A casual neighbourhood stroll',
    category: 'Walk · Explore nearby',
    description: 'A no-pressure wander with a little money kept aside.',
    spend: 20,
    priceLabel: '₹0–₹20',
    distanceKm: 0.5,
    walkMinutes: 7,
    moods: ['explore', 'roam', 'outdoors'],
    tag: 'CLOSE BY',
    icon: '🚶',
    tone: 'blue',
    reason: 'The closest low-spend option in this demo set.',
  },
];

const formatBudget = (value) => `₹${value}`;

function App() {
  const [mood, setMood] = useState('chill');
  const [budget, setBudget] = useState(100);
  const [startLocation, setStartLocation] = useState('Siliguri, West Bengal');
  const [locationStatus, setLocationStatus] = useState('');
  const [travelMode, setTravelMode] = useState('walk');
  const [sortBy, setSortBy] = useState('match');
  const [activeRoute, setActiveRoute] = useState(null);
  const [originCoords, setOriginCoords] = useState(null);
  const [nearbyPlaces, setNearbyPlaces] = useState([]);
  const [mapLoading, setMapLoading] = useState(false);
  const [mapError, setMapError] = useState('');
  const [selectedMapPlaceId, setSelectedMapPlaceId] = useState(null);
  const [liveRoute, setLiveRoute] = useState(null);
  const [routeLoadingId, setRouteLoadingId] = useState(null);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [showAllKinds, setShowAllKinds] = useState(false);
  const [following, setFollowing] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const live = useLiveLocation();
  const pendingOriginRef = useRef(false);

  const filteredPlaces = useMemo(() => {
    const selected = DEMO_PLACES.filter((place) => {
      const moodMatch = place.moods.includes(mood);
      const budgetMatch = place.spend <= budget;
      return moodMatch && budgetMatch;
    });

    return [...selected].sort((a, b) => {
      if (sortBy === 'closest') return a.distanceKm - b.distanceKm;
      if (sortBy === 'lowest') return a.spend - b.spend;
      return (a.spend / budget) - (b.spend / budget) + (a.distanceKm / 20) - (b.distanceKm / 20);
    });
  }, [mood, budget, sortBy]);

  const selectedMood = MOODS.find((item) => item.id === mood);

  const moodKinds = MOOD_KINDS[mood];
  const mapPlaces = useMemo(
    () => (showAllKinds || !moodKinds ? nearbyPlaces : nearbyPlaces.filter((place) => moodKinds.includes(place.kind))),
    [nearbyPlaces, moodKinds, showAllKinds],
  );

  // Distances come from the live dot when tracking, otherwise from the chosen starting point.
  const listPlaces = useMemo(() => {
    const from = live.position || originCoords;
    const withDistance = mapPlaces.map((place) => ({ ...place, distanceM: from ? haversine(from, place) : null }));
    return from ? withDistance.sort((a, b) => a.distanceM - b.distanceM) : withDistance;
  }, [mapPlaces, live.position, originCoords]);

  const routePlace = useMemo(() => nearbyPlaces.find((place) => place.id === liveRoute?.placeId) || null, [nearbyPlaces, liveRoute]);

  const routeInfo = useMemo(() => {
    const coords = liveRoute?.geometry?.coordinates;
    if (!coords?.length || !live.position) return null;
    const progress = routeProgress(coords, live.position);
    if (!progress) return null;
    const [endLon, endLat] = coords[coords.length - 1];
    const arrived = haversine(live.position, { lat: endLat, lon: endLon }) < 40;
    const secondsPerMeter = liveRoute.durationSeconds / Math.max(1, liveRoute.distanceMeters);
    return { ...progress, arrived, etaSeconds: progress.remainingMeters * secondsPerMeter };
  }, [liveRoute, live.position]);

  const movedFromSearch = live.position && originCoords && nearbyPlaces.length ? haversine(live.position, originCoords) : 0;
  const locationNote = ['denied', 'unsupported'].includes(live.status) ? live.message : locationStatus;

  // When live tracking is switched on from the finder, the first fix becomes the starting point.
  useEffect(() => {
    if (!live.position || !pendingOriginRef.current) return;
    pendingOriginRef.current = false;
    setOriginCoords({ lat: live.position.lat, lon: live.position.lon, label: 'Your current location' });
    setStartLocation('My current location');
    setLocationStatus(`Live location is on (within ${formatDistance(live.position.accuracy)}). Select Find my hangout to load nearby places.`);
  }, [live.position]);

  const handleUserPan = useCallback(() => setFollowing(false), []);

  function startLive(forceOrigin) {
    if (forceOrigin || !originCoords) pendingOriginRef.current = true;
    setFollowing(true);
    live.start();
  }

  function stopLive() {
    pendingOriginRef.current = false;
    setFollowing(false);
    live.stop();
  }

  function recenter() {
    setFollowing(true);
    setRecenterSignal((n) => n + 1);
  }

  function clearRoute() {
    if (live.isSimulated) stopLive();
    setLiveRoute(null);
  }

  function simulateWalk() {
    const coords = liveRoute?.geometry?.coordinates;
    if (!coords?.length) return;
    setFollowing(true);
    live.startSimulation(coords.map(([lon, lat]) => ({ lat, lon })));
  }

  async function handleSearch(originOverride) {
    setActiveRoute(null);
    setLiveRoute(null);
    setMapError('');
    setMapLoading(true);
    try {
      let origin = originOverride || originCoords;
      if (!origin) {
        const query = startLocation.trim() || 'Siliguri, West Bengal';
        origin = await geocodeLocation(query);
        setOriginCoords(origin);
        setLocationStatus(`Starting point found: ${origin.label}`);
      }
      const result = await fetchNearbyPlaces(origin.lat, origin.lon, 3500);
      setNearbyPlaces(result.places || []);
      setSelectedMapPlaceId(null);
      if (!result.places?.length) setMapError('No named hangout places were returned nearby. Try another starting landmark.');
    } catch (error) {
      setMapError(error.message || 'Could not load live map places.');
    } finally {
      setMapLoading(false);
      document.getElementById('recommendations')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const handleMapPlaceSelect = useCallback((placeId) => {
    setSelectedMapPlaceId(placeId);
  }, []);

  async function handleLiveRoute(place) {
    const from = live.position ? { lat: live.position.lat, lon: live.position.lon } : originCoords;
    if (!from) {
      setMapError('Set a starting point first, then request a route.');
      return;
    }
    setFollowing(false);
    setRouteLoadingId(place.id);
    setMapError('');
    setSelectedMapPlaceId(place.id);
    try {
      const result = await fetchRoute(from, { lat: place.lat, lon: place.lon }, travelMode);
      setLiveRoute({ ...result, placeId: place.id, placeName: place.name });
    } catch (error) {
      setLiveRoute(null);
      setMapError(error.message || 'Could not calculate this route.');
    } finally {
      setRouteLoadingId(null);
    }
  }

  function handleCurrentLocation() {
    setLocationStatus('');
    if (live.isTracking && live.position && !live.isSimulated) {
      setOriginCoords({ lat: live.position.lat, lon: live.position.lon, label: 'Your current location' });
      setStartLocation('My current location');
      setLocationStatus('Starting point set to your live location. Select Find my hangout to load nearby places.');
      return;
    }
    setLocationStatus('Requesting location permission…');
    startLive(true);
  }

  function surpriseMe() {
    if (!filteredPlaces.length) return;
    const pick = filteredPlaces[Math.floor(Math.random() * filteredPlaces.length)];
    setActiveRoute(pick.id);
  }

  function resetFinder() {
    setMood('chill');
    setBudget(100);
    setStartLocation('Siliguri, West Bengal');
    setTravelMode('walk');
    setSortBy('match');
    setActiveRoute(null);
    setLocationStatus('');
    setOriginCoords(null);
    setNearbyPlaces([]);
    setLiveRoute(null);
    setMapError('');
    setShowAllKinds(false);
    stopLive();
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Pocket Plans home">
          <span className="brand-mark"><span /></span>
          <span>pocket<span className="brand-light">plans</span></span>
        </a>
        <div className="topbar-right">
          <span className="city-pill"><span className="city-dot" /> SILIGURI, WB</span>
          <button className="text-button" type="button" onClick={() => setShowHowItWorks(true)}>How it works <span aria-hidden="true">↗</span></button>
        </div>
      </header>

      <main id="top">
        <section className="hero-section">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-line" /> THE CITY, ON YOUR BUDGET</div>
            <h1>Good plans.<br /><em>Small budgets.</em></h1>
            <p className="hero-description">A little pocket money shouldn't mean staying in. Find a spot that fits your mood, your budget and your distance.</p>
            <div className="hero-footnote"><span className="sparkle">✳</span> Made for spontaneous plans in Siliguri.</div>
          </div>
          <div className="hero-art" aria-label="Decorative illustration of a map pin and a small travel plan">
            <div className="art-sun" />
            <div className="art-card art-card-back"><span className="art-stamp">₹</span><span className="art-back-lines" /></div>
            <div className="art-map">
              <svg viewBox="0 0 420 290" role="img" aria-label="Decorative route illustration, not a real map">
                <path d="M-10 70 C 75 40, 89 131, 165 108 S 255 10, 435 61" className="map-road road-wide" />
                <path d="M-20 222 C 62 177, 109 236, 184 196 S 305 149, 430 197" className="map-road road-wide" />
                <path d="M86 -15 C 101 57, 55 105, 105 158 S 181 221, 161 310" className="map-road road-thin" />
                <path d="M300 -10 C 260 62, 318 110, 284 168 S 302 244, 350 305" className="map-road road-thin" />
                <path d="M19 150 C 91 111, 138 150, 195 136 S 287 81, 373 117" className="map-path" />
                <circle cx="20" cy="150" r="8" className="map-origin" />
                <circle cx="373" cy="117" r="8" className="map-destination" />
                <circle cx="373" cy="117" r="17" className="map-destination-halo" />
              </svg>
              <span className="map-label label-start">YOU ARE HERE</span>
              <span className="map-label label-end">NEXT STOP</span>
              <span className="map-mini-pin">⌖</span>
            </div>
            <div className="art-note"><span className="art-note-icon">↗</span><span><b>Little plans,</b><br />big memories.</span></div>
            <div className="art-leaf leaf-one">✳</div>
            <div className="art-leaf leaf-two">✳</div>
          </div>
        </section>

        <section className="finder-card" aria-labelledby="finder-title">
          <div className="finder-heading">
            <div>
              <div className="section-kicker">YOUR PLAN STARTS HERE</div>
              <h2 id="finder-title">What's the vibe today?</h2>
            </div>
            <span className="step-label"><span>01</span> / 03</span>
          </div>

          <div className="mood-grid" role="group" aria-label="Choose your mood">
            {MOODS.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`mood-option ${mood === item.id ? 'selected' : ''}`}
                aria-pressed={mood === item.id}
                onClick={() => { setMood(item.id); setActiveRoute(null); }}
              >
                <span className="mood-icon">{item.icon}</span>
                <span className="mood-copy"><b>{item.title}</b><small>{item.hint}</small></span>
                <span className="mood-check">✓</span>
              </button>
            ))}
          </div>

          <div className="finder-divider" />

          <div className="budget-location-grid">
            <div className="budget-block">
              <div className="control-heading">
                <div>
                  <div className="section-kicker">02 · YOUR POCKET MONEY</div>
                  <h3>What's your budget?</h3>
                </div>
                <div className="budget-value">{formatBudget(budget)}</div>
              </div>
              <input
                className="budget-range"
                type="range"
                min="50"
                max="200"
                step="10"
                value={budget}
                onChange={(event) => { setBudget(Number(event.target.value)); setActiveRoute(null); }}
                aria-label="Budget in rupees"
                style={{ '--range-progress': `${((budget - 50) / 150) * 100}%` }}
              />
              <div className="range-labels"><span>₹50</span><span>₹125</span><span>₹200</span></div>
              <div className="budget-presets" aria-label="Budget shortcuts">
                {[50, 100, 150, 200].map((value) => (
                  <button key={value} type="button" className={budget === value ? 'preset active' : 'preset'} onClick={() => { setBudget(value); setActiveRoute(null); }}>₹{value}</button>
                ))}
              </div>
              <p className="helper-text">We'll prioritise places that leave a little change in your pocket.</p>
            </div>

            <div className="location-block">
              <div className="section-kicker">03 · STARTING POINT</div>
              <h3>Where are you starting from?</h3>
              <label className="location-input-wrap">
                <span className="location-pin">⌖</span>
                <input value={startLocation} onChange={(event) => { setStartLocation(event.target.value); setOriginCoords(null); setLiveRoute(null); }} aria-label="Starting location" placeholder="Enter an area or landmark" />
              </label>
              <button className="current-location" type="button" onClick={handleCurrentLocation}><span>◎</span> {live.isTracking && !live.isSimulated ? 'Use my live location' : 'Use my current location'}</button>
              {locationNote && <p className="location-status" role="status">{locationNote}</p>}
              <div className="travel-mode-row">
                <span>Getting there</span>
                <div className="mode-switch" role="group" aria-label="Travel mode">
                  <button type="button" className={travelMode === 'walk' ? 'mode active' : 'mode'} onClick={() => { setTravelMode('walk'); setLiveRoute(null); }} aria-pressed={travelMode === 'walk'}>♧ Walk</button>
                  <button type="button" className={travelMode === 'drive' ? 'mode active' : 'mode'} onClick={() => { setTravelMode('drive'); setLiveRoute(null); }} aria-pressed={travelMode === 'drive'}>↗ Ride</button>
                </div>
              </div>
              <p className="helper-text">Routes use real road and footpath data from OpenStreetMap. Times are estimates, not live traffic.</p>
            </div>
          </div>

          <div className="finder-actions">
            <span className="privacy-note"><span className="lock-icon">⌑</span> Your live location stays on your device. Only the point you search from is sent.</span>
            <button className="find-button" type="button" onClick={() => handleSearch()} disabled={mapLoading}>Find my hangout <span>↗</span></button>
          </div>
        </section>

        <section className="results-section" id="recommendations" aria-labelledby="results-title">
          <div className="results-heading">
            <div>
              <div className="section-kicker">A FEW IDEAS FOR YOU</div>
              <h2 id="results-title">Your kind of outing<span className="title-period">.</span></h2>
              <p className="results-subtitle">{selectedMood?.title} plans around {startLocation.trim() || 'your area'} · Up to {formatBudget(budget)}</p>
            </div>
            <div className="results-actions"><button type="button" className="reset-button" onClick={resetFinder}>Reset</button><button type="button" className="surprise-button" onClick={surpriseMe} disabled={!filteredPlaces.length}><span>✳</span> Surprise me</button></div>
          </div>

          <div className="results-toolbar">
            <div className="result-count"><b>{filteredPlaces.length.toString().padStart(2, '0')}</b> ideas <span className="demo-indicator">· SAMPLE DATA</span></div>
            <label className="sort-control">Sort by
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort recommendations">
                <option value="match">Best match</option>
                <option value="closest">Closest first</option>
                <option value="lowest">Lowest spend</option>
              </select>
            </label>
          </div>

          {(
            <div className="results-layout">
              <aside className="map-panel map-panel-large" aria-label="Live OpenStreetMap and nearby place results">
                <div className="map-panel-head"><div><span className="section-kicker">EXPLORE SILIGURI</span><h3>Your plans, on the map.</h3></div><span className="map-panel-icon">⌖</span></div>
                <div className="map-placeholder map-placeholder-large" id="pocket-plans-map" data-map-provider="openstreetmap" data-map-renderer="leaflet">
                  <LiveMap origin={originCoords} places={mapPlaces} route={liveRoute} selectedPlaceId={selectedMapPlaceId} onPlaceSelect={handleMapPlaceSelect} user={live.position} trail={live.trail} following={following} onUserPan={handleUserPan} recenterSignal={recenterSignal} />
                  <GpsControl live={live} following={following} onStart={() => startLive(false)} onStop={stopLive} onRecenter={recenter} />
                  <div className="map-disclaimer">LIVE OPENSTREETMAP · ROUTES ON REQUEST</div>
                </div>
                <div className="map-panel-foot"><span className="map-status-dot" /> {live.position ? 'Blue dot is your live position. Drag the map to look around, then press Recenter.' : originCoords ? 'Starting point set. Nearby map features appear after Find my hangout.' : 'Showing Siliguri map. Enter a starting landmark or track your location to search nearby.'}</div>
                <div className="map-legend"><span><i className="legend-dot legend-user"/> You (live)</span><span><i className="legend-dot legend-start"/> Starting point</span><span><i className="legend-dot legend-food"/> Food</span><span><i className="legend-dot legend-green"/> Outdoors</span><span><i className="legend-dot legend-shop"/> Shops</span><span><i className="legend-line"/> Route</span></div>
                <div className="live-places-header"><b>Nearby places on OpenStreetMap</b><span>{mapLoading ? 'Searching…' : `${listPlaces.length} shown`}</span></div>
                {!mapLoading && movedFromSearch > 400 && (
                  <div className="moved-chip" role="status">
                    <span>You have moved about {formatDistance(movedFromSearch)} from your search point.</span>
                    <button type="button" onClick={() => {
                      const here = { lat: live.position.lat, lon: live.position.lon, label: 'Your current location' };
                      setOriginCoords(here);
                      setStartLocation('My current location');
                      handleSearch(here);
                    }}>Search here</button>
                  </div>
                )}
                {!mapLoading && nearbyPlaces.length > 0 && (
                  <div className="kind-filter">
                    <span>{moodKinds && !showAllKinds ? `Showing ${selectedMood?.title.toLowerCase()} place types` : 'Showing all place types'}</span>
                    {moodKinds && <button type="button" onClick={() => setShowAllKinds((value) => !value)}>{showAllKinds ? 'Match my mood' : 'Show all types'}</button>}
                  </div>
                )}
                {mapLoading && <div className="map-message" role="status">Finding your starting point and nearby places…</div>}
                {mapError && <div className="map-message map-message-error" role="alert">{mapError}</div>}
                {!mapLoading && nearbyPlaces.length > 0 && listPlaces.length === 0 && <p className="live-place-empty">Nothing nearby matches this mood. Choose <b>Show all types</b> above.</p>}
                {!mapLoading && listPlaces.length > 0 && <div className="live-place-list">
                  {listPlaces.slice(0, 8).map((place) => (
                    <div className={`live-place-row ${selectedMapPlaceId === place.id ? 'selected' : ''}`} key={place.id}>
                      <button type="button" className="live-place-name" onClick={() => handleMapPlaceSelect(place.id)}><b>{place.name}</b><small>{place.kind.replaceAll('_', ' ')}{place.address ? ` · ${place.address}` : ''}{place.distanceM != null ? ` · ${formatDistance(place.distanceM)} away` : ''}</small></button>
                      <button type="button" className="live-route-button" disabled={routeLoadingId === place.id || !(originCoords || live.position)} onClick={() => handleLiveRoute(place)}>{routeLoadingId === place.id ? '…' : 'Route ↗'}</button>
                    </div>
                  ))}
                </div>}
                {liveRoute && (
                  <div className="live-route-summary">
                    <b>Route to {liveRoute.placeName}</b>
                    <span>{(liveRoute.distanceMeters / 1000).toFixed(1)} km · {Math.max(1, Math.round(liveRoute.durationSeconds / 60))} min · {travelMode === 'walk' ? 'walking' : 'driving'} route</span>
                    {routeInfo && (routeInfo.arrived
                      ? <span className="route-live route-arrived" role="status">You have arrived at {liveRoute.placeName}.</span>
                      : <span className="route-live" role="status">{formatDistance(routeInfo.remainingMeters)} to go · about {formatDuration(routeInfo.etaSeconds)} left (estimate)</span>)}
                    {routeInfo && !routeInfo.arrived && routeInfo.offRouteMeters > 80 && routePlace && (
                      <span className="route-live route-off" role="alert">You are about {formatDistance(routeInfo.offRouteMeters)} off the route. <button type="button" className="route-inline" onClick={() => handleLiveRoute(routePlace)}>Reroute from here</button></span>
                    )}
                    <div className="route-actions">
                      {!live.isTracking && <button type="button" onClick={simulateWalk}>▶ Demo: simulate this walk</button>}
                      <button type="button" onClick={clearRoute}>Clear route</button>
                    </div>
                    <small>Route supplied by OSRM; conditions and fares are not live. Ride uses a driving route profile.</small>
                  </div>
                )}
                {!!nearbyPlaces.length && <p className="live-data-note">OSM map features only. Opening status, prices and budget suitability are not verified.</p>}
                {!nearbyPlaces.length && !mapLoading && <p className="live-place-empty">Press <b>Find my hangout</b> above to load named nearby places from OpenStreetMap.</p>}
                <button className="map-explain-button" type="button" onClick={() => setShowHowItWorks(true)}>How route matching works <span>↗</span></button>
              </aside>
              <div className="place-list">
                {filteredPlaces.length === 0 && (
                  <div className="empty-state">
                    <span className="empty-icon">☁</span>
                    <h3>No demo matches for this combo.</h3>
                    <p>Try another mood or increase your budget. The live map remains available above.</p>
                    <button type="button" className="route-button" onClick={() => { setBudget(150); }}>Try ₹150 instead <span>↗</span></button>
                  </div>
                )}
                {filteredPlaces.map((place, index) => (
                  <article className={`place-card ${activeRoute === place.id ? 'route-open' : ''}`} key={place.id}>
                    <div className={`place-art ${place.tone}`}><span className="place-emoji">{place.icon}</span><span className="place-art-spark">✳</span></div>
                    <div className="place-content">
                      <div className="place-topline"><span className="place-tag">{place.tag}</span><span className="place-number">0{index + 1}</span></div>
                      <h3>{place.name}</h3>
                      <p className="place-category">{place.category}</p>
                      <p className="place-description">{place.description}</p>
                      <div className="place-meta">
                        <span><b>↗</b> {travelMode === 'walk' ? `${place.walkMinutes} min walk` : 'Ride time pending'}</span>
                        <span><b>⌖</b> {place.distanceKm.toFixed(1)} km</span>
                      </div>
                      <div className="place-bottomline">
                        <div className="spend-block"><span>ESTIMATED SPEND</span><b>{place.priceLabel}</b><small>Up to {formatBudget(budget)} budget</small></div>
                        <button className="route-button" type="button" onClick={() => setActiveRoute(activeRoute === place.id ? null : place.id)} aria-expanded={activeRoute === place.id}> {activeRoute === place.id ? 'Hide details' : 'Route details'} <span>↗</span></button>
                      </div>
                      {activeRoute === place.id && (
                        <div className="route-detail" role="region" aria-label={`Route details for ${place.name}`}>
                          <div className="route-detail-icon">⌖</div>
                          <div><b>How to get there (demo)</b><p>{place.reason} Estimated {travelMode === 'walk' ? 'walk' : 'ride'}: {travelMode === 'walk' ? `${place.walkMinutes} min` : 'not calculated yet'} · {place.distanceKm.toFixed(1)} km. This is sample data, not live directions.</p></div>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>


            </div>
          )}

          <div className="data-note"><span>ⓘ</span><p><b>Prototype note:</b> Place names, prices, distances and walking times above are fictional sample data to demonstrate the interface. Venue spend excludes transport and is not verified. These are not live Siliguri listings or route estimates.</p></div>
        </section>
      </main>

      <footer className="footer"><a className="brand footer-brand" href="#top"><span className="brand-mark"><span /></span><span>pocket<span className="brand-light">plans</span></span></a><span>Small budgets. Better days.</span><span className="footer-city">A local discovery concept for Siliguri.</span></footer>

      {showHowItWorks && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHowItWorks(false); }}>
          <section className="info-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <button className="modal-close" type="button" aria-label="Close" onClick={() => setShowHowItWorks(false)}>×</button>
            <div className="section-kicker">BEHIND THE RECOMMENDATIONS</div>
            <h2 id="modal-title">A good plan is more than a pin on a map.</h2>
            <p>When connected to real data, Pocket Plans will shortlist places by mood and estimated spend first, then calculate actual routes only for the strongest matches.</p>
            <div className="modal-steps">
              <div><span>01</span><b>Match your mood</b><small>Food, chill, outdoors, friends, explore or roam.</small></div>
              <div><span>02</span><b>Respect your budget</b><small>Prioritise affordable options and make price confidence visible.</small></div>
              <div><span>03</span><b>Check the route</b><small>Calculate travel distance and time for a short list, not every place in the city.</small></div>
            </div>
            <div className="modal-footnote">Current build: live OSM map, one-shot starting-area geocoding, nearby OSM place lookup and on-demand OSRM routes. Budget cards remain sample data until prices are verified.</div>
            <button className="find-button modal-done" type="button" onClick={() => setShowHowItWorks(false)}>Got it <span>✓</span></button>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
