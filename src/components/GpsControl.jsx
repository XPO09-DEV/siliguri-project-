import { formatDistance } from '../lib/geo.js';

const kmh = (ms) => Math.round(ms * 3.6 * 10) / 10;

export default function GpsControl({ live, following, onStart, onStop, onRecenter }) {
  const { status, position, stale, message, isSimulated, isTracking } = live;
  const moving = position && position.speed >= 0.5;
  const weak = position && position.quality === 'weak';

  if (!isTracking) {
    return (
      <div className="gps-overlay">
        <button type="button" className="gps-pill gps-start" onClick={onStart}>
          <span className="gps-dot" aria-hidden="true" /> Track my location
        </button>
        {(status === 'denied' || status === 'unsupported') && <div className="gps-note gps-note-warn" role="alert">{message}</div>}
      </div>
    );
  }

  const headline = status === 'locating' || !position
    ? 'Finding your position…'
    : stale ? 'Signal lost. Showing last position'
      : `${isSimulated ? 'Simulated' : 'Live'} · within ${formatDistance(position.accuracy)}`;

  return (
    <div className="gps-overlay">
      <div className={`gps-pill gps-live ${stale ? 'is-stale' : ''}`} role="status" aria-live="polite">
        <span className={`gps-dot ${status === 'live' && !stale ? 'is-live' : ''}`} aria-hidden="true" />
        <span className="gps-text">
          <b>{headline}</b>
          {moving && !stale && <small>{kmh(position.speed)} km/h</small>}
        </span>
        {!following && position && <button type="button" className="gps-action" onClick={onRecenter}>Recenter</button>}
        <button type="button" className="gps-action gps-stop" onClick={onStop}>Stop</button>
      </div>
      {isSimulated && <div className="gps-note">DEMO: this dot is a simulated walk, not your real location.</div>}
      {!isSimulated && weak && !stale && (
        <div className="gps-note gps-note-warn">Approximate location. Laptops often have no GPS chip; a phone outdoors is far more precise.</div>
      )}
      {message && !position && <div className="gps-note">{message}</div>}
    </div>
  );
}
