import { useEffect, useMemo, useRef, useState } from 'react';
import { searchOnline, searchResultToPlace } from '../lib/api';
import { CATEGORIES, CATEGORY_BY_ID, priceLabel } from '../lib/categories';
import { formatClock, formatDistance, formatDuration } from '../lib/geo';
import { instructionFor, maneuverIcon } from '../lib/maneuver';
import type { NavState } from '../lib/navigation';
import type { CategoryId, Place, RouteResult, TravelMode } from '../types';
import { Icon, ManeuverGlyph, type IconName } from './Icons';

export const PriceFilters = [
  { id: 'any', label: 'Any price' }, { id: 'free', label: 'Free' }, { id: '1', label: '₹' }, { id: '2', label: '₹₹' }, { id: '3', label: '₹₹₹' },
] as const;
export type PriceFilter = (typeof PriceFilters)[number]['id'];

const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

const Badge = ({ place }: { place: Place }) => {
  const cat = CATEGORY_BY_ID[place.category];
  return <span className="badge" style={{ background: cat.color }} aria-hidden="true">{cat.emoji}</span>;
};

/* ---------- Search + list ---------- */
interface ExploreProps {
  query: string; setQuery: (q: string) => void;
  category: CategoryId | null; setCategory: (c: CategoryId | null) => void;
  price: PriceFilter; setPrice: (p: PriceFilter) => void;
  results: Place[]; heading: string;
  onOpen: (p: Place) => void; onDirections: (p: Place) => void;
  onSearchOnline: (q: string) => void; onlineBusy: boolean; onlineError: string;
  onFocus: () => void;
}

export function ExplorePanel(p: ExploreProps) {
  return (
    <div className="explore">
      <div className="searchbox">
        <Icon name="search" className="searchbox-icon" />
        <input
          type="search" inputMode="search" enterKeyHint="search" placeholder="Search Siliguri" aria-label="Search places in Siliguri"
          value={p.query} onChange={(e) => p.setQuery(e.target.value)} onFocus={p.onFocus}
          onKeyDown={(e) => { if (e.key === 'Enter' && p.query.trim().length > 2) p.onSearchOnline(p.query.trim()); }}
        />
        {p.query && <button className="icon-btn plain" onClick={() => p.setQuery('')} aria-label="Clear search"><Icon name="close" size={20} /></button>}
      </div>
      <div className="chips" role="group" aria-label="Categories">
        {CATEGORIES.map((c) => (
          <button key={c.id} className={`chip${p.category === c.id ? ' active' : ''}`} aria-pressed={p.category === c.id}
            onClick={() => p.setCategory(p.category === c.id ? null : c.id)}>
            <span aria-hidden="true">{c.emoji}</span>{c.label}
          </button>
        ))}
      </div>
      <div className="chips small" role="group" aria-label="Price">
        {PriceFilters.map((f) => (
          <button key={f.id} className={`chip outline${p.price === f.id ? ' active' : ''}`} aria-pressed={p.price === f.id} onClick={() => p.setPrice(f.id)}>{f.label}</button>
        ))}
      </div>
      <h2 className="section-title">{p.heading}<span>{p.results.length}</span></h2>
      {p.query.trim().length > 2 && (
        <div className="online-search">
          <button className="btn tonal" onClick={() => p.onSearchOnline(p.query.trim())} disabled={p.onlineBusy}>
            {p.onlineBusy ? 'Searching…' : 'Search OpenStreetMap'}
          </button>
          {p.onlineError && <p className="error" role="status">{p.onlineError}</p>}
        </div>
      )}
      <ul className="list">
        {p.results.map((place) => (
          <li key={place.id}>
            <div className="row" role="button" tabIndex={0} onClick={() => p.onOpen(place)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); p.onOpen(place); } }}>
              <Badge place={place} />
              <div className="row-main">
                <b>{place.name}</b>
                <small>{place.categoryLabel} · {place.locality}{place.price ? ` · ${priceLabel(place.price)}` : ''}</small>
                <small className="muted">{place.distanceM != null ? `${formatDistance(place.distanceM)} away` : place.blurb}</small>
              </div>
              <button className="icon-btn tonal" aria-label={`Directions to ${place.name}`} onClick={(e) => { e.stopPropagation(); p.onDirections(place); }}><Icon name="directions" size={22} /></button>
            </div>
          </li>
        ))}
        {!p.results.length && (
          <li className="empty">
            <p>No saved places match “{p.query || CATEGORIES.find((c) => c.id === p.category)?.label}”.</p>
          </li>
        )}
      </ul>
    </div>
  );
}

/* ---------- Place details ---------- */
export function PlaceDetail({ place, nearby, onBack, onDirections, onOpen }: { place: Place; nearby: Place[]; onBack: () => void; onDirections: () => void; onOpen: (p: Place) => void }) {
  const cat = CATEGORY_BY_ID[place.category];
  const share = async () => {
    const url = `https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lon}#map=17/${place.lat}/${place.lon}`;
    try {
      if (navigator.share) await navigator.share({ title: place.name, text: `${place.name}, Siliguri`, url });
      else { await navigator.clipboard.writeText(url); }
    } catch { /* cancelled */ }
  };
  return (
    <div className="detail">
      <button className="icon-btn plain back" onClick={onBack} aria-label="Back to results"><Icon name="back" /></button>
      <div className="hero" style={{ '--pin': cat.color } as React.CSSProperties}>
        <span className="hero-emoji" aria-hidden="true">{cat.emoji}</span>
      </div>
      <h1 className="place-name">{place.name}</h1>
      <p className="place-meta">{place.categoryLabel} · {place.locality}{place.price ? ` · ${priceLabel(place.price)}` : ''}</p>
      <div className="actions">
        <button className="btn primary" onClick={onDirections}><Icon name="directions" size={20} /> Directions</button>
        <button className="btn tonal" onClick={() => void share()}><Icon name="share" size={20} /> Share</button>
      </div>
      <p className="blurb">{place.blurb}</p>
      <dl className="facts">
        <div><Icon name="pin" size={20} /><dd>{place.locality}, Siliguri, West Bengal</dd></div>
        <div><Icon name="locate" size={20} /><dd>{place.lat.toFixed(5)}, {place.lon.toFixed(5)}</dd></div>
        {place.distanceM != null && <div><Icon name="navigate" size={20} /><dd>{formatDistance(place.distanceM)} from you</dd></div>}
      </dl>
      {place.approximate && <p className="note"><Icon name="info" size={18} /> Location is approximate (about 300 m). Verify on arrival.</p>}
      {nearby.length > 0 && (
        <>
          <h2 className="section-title">Nearby</h2>
          <ul className="list compact">
            {nearby.map((n) => (
              <li key={n.id}><div className="row" role="button" tabIndex={0} onClick={() => onOpen(n)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(n); }}>
                <Badge place={n} /><div className="row-main"><b>{n.name}</b><small>{n.categoryLabel} · {formatDistance(n.distanceM ?? 0)}</small></div>
              </div></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ---------- Directions ---------- */
const MODES: { id: TravelMode; icon: IconName; label: string }[] = [
  { id: 'drive', icon: 'car', label: 'Drive' }, { id: 'walk', icon: 'walk', label: 'Walk' }, { id: 'bike', icon: 'bike', label: 'Cycle' },
];

interface DirectionsProps {
  fromLabel: string; fromIsLive: boolean; destination: Place; mode: TravelMode; setMode: (m: TravelMode) => void;
  routes: RouteResult[]; routeIndex: number; setRouteIndex: (i: number) => void; loading: boolean; error: string;
  locating: boolean; locationMessage: string;
  onBack: () => void; onSwap?: () => void; onPickFrom: () => void; onStart: () => void; onPreview: () => void; onRetry: () => void;
  durations: Partial<Record<TravelMode, number>>;
}

export function DirectionsPanel(p: DirectionsProps) {
  const route = p.routes[p.routeIndex];
  const eta = route ? new Date(Date.now() + route.durationSeconds * 1000) : null;
  return (
    <div className="directions">
      <div className="dir-head">
        <button className="icon-btn plain" onClick={p.onBack} aria-label="Back"><Icon name="back" /></button>
        <div className="dir-fields">
          <button className="field" onClick={p.onPickFrom}>
            <span className={`dot ${p.fromIsLive ? 'dot-live' : 'dot-ring'}`} aria-hidden="true" />
            <span className="field-text">{p.fromLabel}</span>
          </button>
          <div className="field static"><Icon name="pin" size={18} className="dest-ico" /><span className="field-text">{p.destination.name}</span></div>
        </div>
        <button className="icon-btn plain" onClick={p.onSwap} disabled={!p.onSwap} aria-label="Swap start and destination"><Icon name="swap" /></button>
      </div>
      <div className="modes" role="tablist" aria-label="Travel mode">
        {MODES.map((m) => (
          <button key={m.id} role="tab" aria-selected={p.mode === m.id} className={`mode${p.mode === m.id ? ' active' : ''}`} onClick={() => p.setMode(m.id)}>
            <Icon name={m.icon} size={20} /><span>{p.durations[m.id] ? formatDuration(p.durations[m.id] as number) : m.label}</span>
          </button>
        ))}
      </div>
      <p className="muted small">Route coordinates are shared with map providers. Walking and cycling may use Valhalla as a fallback.</p>

      {p.locating && <p className="status"><span className="spinner" /> {p.locationMessage || 'Finding your location…'}</p>}
      {p.loading && !p.locating && <p className="status"><span className="spinner" /> Finding the best route…</p>}
      {p.error && !p.loading && (
        <div className="status error-box"><p>{p.error}</p><button className="btn tonal" onClick={p.onRetry}>Try again</button></div>
      )}

      {route && !p.loading && (
        <>
          <ul className="routes" aria-label="Route options">
            {p.routes.map((r, i) => (
              <li key={i}>
                <button className={`route-opt${i === p.routeIndex ? ' active' : ''}`} onClick={() => p.setRouteIndex(i)} aria-pressed={i === p.routeIndex}>
                  <b className="route-time">{formatDuration(r.durationSeconds)}</b>
                  <span>{formatDistance(r.distanceMeters)}{i === 0 ? ' · Fastest route' : ' · Alternative'}</span>
                  <small>Arrive {formatClock(new Date(Date.now() + r.durationSeconds * 1000))}</small>
                </button>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button className="btn primary" onClick={p.onStart}><Icon name="navigate" size={20} /> Start</button>
            <button className="btn tonal" onClick={p.onPreview}>Preview trip</button>
          </div>
          <p className="muted small">Arrive around {eta ? formatClock(eta) : ''}. Estimates ignore live traffic.</p>
          <h2 className="section-title">Steps</h2>
          <ol className="steps">
            {route.steps.map((s, i) => (
              <li key={i} className="step">
                <span className="step-ico"><ManeuverGlyph kind={maneuverIcon(s)} size={26} /></span>
                <div><b>{instructionFor(s, p.mode, p.destination.name)}</b>{s.type !== 'arrive' && <small>{formatDistance(s.distance)}</small>}</div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/* ---------- Pickers ---------- */
export function StartPicker({ places, onPick, onLive, onClose, liveAvailable }: { places: Place[]; onPick: (p: Place) => void; onLive: () => void; onClose: () => void; liveAvailable: boolean }) {
  const [query, setQuery] = useState('');
  const [online, setOnline] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return places.filter((p) => !q || `${p.name} ${p.locality}`.toLowerCase().includes(q)).slice(0, 40);
  }, [places, query]);
  const search = async () => {
    const q = query.trim();
    if (q.length < 3) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError('');
    try {
      const result = await searchOnline(q, controller.signal);
      if (controller.signal.aborted) return;
      setOnline(result.results.map(searchResultToPlace));
      if (!result.results.length) setError('Nothing found. Try a nearby landmark.');
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Search is unavailable.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return (
    <div className="picker">
      <div className="picker-head"><button className="icon-btn plain" onClick={onClose} aria-label="Cancel"><Icon name="back" /></button><h2>Choose starting point</h2></div>
      <form className="searchbox" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <Icon name="search" className="searchbox-icon" />
        <input type="search" aria-label="Search starting point" placeholder="Search starting point" value={query} onChange={(e) => {
          pending.current?.abort(); setQuery(e.target.value); setOnline([]); setBusy(false); setError('');
        }} />
        <button className="icon-btn plain" type="submit" disabled={query.trim().length < 3 || busy} aria-label="Search OpenStreetMap"><Icon name="search" size={20} /></button>
      </form>
      {query.trim().length >= 3 && <div className="online-search"><button className="btn tonal" onClick={() => void search()} disabled={busy}>{busy ? 'Searching…' : 'Search OpenStreetMap'}</button></div>}
      {error && <p className="error" role="status">{error}</p>}
      <button className="row" onClick={onLive}><span className="badge live" aria-hidden="true"><Icon name="locate" size={20} /></span><div className="row-main"><b>Your location</b><small>{liveAvailable ? 'Using live location' : 'Turn on location'}</small></div></button>
      <ul className="list">
        {[...list, ...online.filter((p) => !list.some((local) => local.id === p.id))].map((pl) => (
          <li key={pl.id}><button className="row" onClick={() => onPick(pl)}><Badge place={pl} /><div className="row-main"><b>{pl.name}</b><small>{pl.locality}</small></div></button></li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Turn-by-turn ---------- */
export function NavBanner({ nav, mode, destination, simulated, locationMessage }: { nav: NavState | null; mode: TravelMode; destination: Place; simulated: boolean; locationMessage?: string }) {
  const step = nav?.next;
  return (
    <div className="nav-banner" role="status" aria-live="polite">
      {nav?.arrived ? (
        <><span className="nav-glyph"><ManeuverGlyph kind="arrive" size={48} /></span><div><b className="nav-title">You have arrived</b><span className="nav-sub">{destination.name}</span></div></>
      ) : step ? (
        <>
          <span className="nav-glyph"><ManeuverGlyph kind={maneuverIcon(step)} size={52} /></span>
          <div>
            <span className="nav-dist">{formatDistance(nav!.distanceToNext)}</span>
            <b className="nav-title">{instructionFor(step, mode, destination.name)}</b>
            {nav?.after && nav.after.type !== 'arrive' && <span className="nav-sub">Then {lowerFirst(instructionFor(nav.after, mode, destination.name))}</span>}
          </div>
        </>
      ) : locationMessage ? (
        <><span className="nav-glyph"><ManeuverGlyph kind="depart" size={40} /></span><div><b className="nav-title">Location unavailable</b><span className="nav-sub">{locationMessage} Exit to choose a starting point.</span></div></>
      ) : (
        <><span className="nav-glyph"><span className="spinner light" /></span><div><b className="nav-title">Getting your position…</b><span className="nav-sub">{simulated ? 'Preview' : 'Waiting for GPS'}</span></div></>
      )}
      {simulated && <span className="demo-tag">Preview</span>}
    </div>
  );
}

export function NavBar({ nav, route, onEnd, onRecenter, following }: { nav: NavState | null; route: RouteResult; onEnd: () => void; onRecenter: () => void; following: boolean }) {
  const secs = nav ? nav.remainingSeconds : route.durationSeconds;
  const meters = nav ? nav.remainingMeters : route.distanceMeters;
  return (
    <div className="nav-bar">
      <div className="nav-eta">
        <b>{formatDuration(secs)}</b>
        <span>{formatDistance(meters)} · {formatClock(new Date(Date.now() + secs * 1000))}</span>
      </div>
      {!following && <button className="btn tonal" onClick={onRecenter}><Icon name="navigate" size={18} /> Re-centre</button>}
      <button className="btn danger" onClick={onEnd}>Exit</button>
    </div>
  );
}
