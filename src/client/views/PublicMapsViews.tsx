import React, { useEffect, useState } from 'react';
import {
  escapeMapHtml,
  getDevicePosition,
  OsmMapView,
  OsmPinPicker,
  type DeviceGeoFix,
  type LatLng,
  type OsmGeofence,
  type OsmMarker,
} from '../components/maps/OsmMap.tsx';

type PublicLocationInfo = {
  status: 'open' | 'used' | 'expired';
  siteName: string;
  address: string;
  customerName: string;
  hint: LatLng | null;
  expiresAt: string;
};

type PublicTrackInfo = {
  callNo: string;
  customerName: string;
  site: { name: string; address: string; point: LatLng | null } | null;
  scheduledDate: string | null;
  slot: string | null;
  stage: string;
  live: {
    lat: number;
    lng: number;
    updatedAt: string;
    km: number | null;
    etaMinutes: number | null;
    distanceKind?: 'estimated' | 'routing';
  } | null;
  officePhone: string | null;
};

export function PublicSiteLocationView({ token }: { token: string }) {
  const [info, setInfo] = useState<PublicLocationInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState<'choose' | 'current' | 'map'>('choose');
  const [fix, setFix] = useState<DeviceGeoFix | null>(null);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetch(`/api/public/location-request/${encodeURIComponent(token)}`)
      .then(async res => {
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || 'This location link is invalid.');
        }
        return res.json() as Promise<PublicLocationInfo>;
      })
      .then(setInfo)
      .catch(err => setLoadError(err instanceof Error ? err.message : 'Unable to load link.'));
  }, [token]);

  const useCurrentGps = async () => {
    setMode('current');
    setError('');
    setBusy(true);
    try {
      const f = await getDevicePosition();
      setFix(f);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not obtain GPS position.');
    } finally {
      setBusy(false);
    }
  };

  const submitLocation = async (pt: LatLng, method: 'current' | 'map', accuracyM?: number) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/public/location-request/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ latitude: pt.lat, longitude: pt.lng, accuracyM: accuracyM ?? null, method }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Failed to save location.');
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save location.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] p-4 flex items-center justify-center">
      <div className="hd-card w-full max-w-lg p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f6e56] text-white text-xs font-bold">HP</div>
          <div>
            <div className="text-sm font-bold">HelpDesk Pro</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Site Location Confirmation</div>
          </div>
        </div>

        {loadError && <div className="rounded border border-red-300 bg-red-50 p-3 text-xs text-red-700">{loadError}</div>}
        {!info && !loadError && <div className="text-xs text-[var(--text-secondary)]">Loading location request...</div>}

        {info && (done || info.status === 'used') && (
          <div className="text-center space-y-2 py-4">
            <div className="text-2xl font-bold text-[#0f6e56]">Saved</div>
            <p className="text-xs text-[var(--text-secondary)]">
              Location for <strong>{info.siteName}</strong> has been recorded. Thank you!
            </p>
          </div>
        )}

        {info && !done && info.status === 'expired' && (
          <div className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
            This location link has expired. Please request a fresh link from support.
          </div>
        )}

        {info && !done && info.status === 'open' && (
          <div className="space-y-3">
            <div>
              <h1 className="text-base font-semibold">{info.siteName}</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                {info.customerName}{info.address ? ` | ${info.address}` : ''}
              </p>
            </div>

            {mode === 'choose' && (
              <div className="space-y-2">
                <button type="button" className="hd-btn hd-btn-primary w-full text-xs" onClick={() => void useCurrentGps()}>
                  Use My Current GPS Location
                </button>
                <button type="button" className="hd-btn w-full text-xs" onClick={() => setMode('map')}>
                  Pick Location on OpenStreetMap
                </button>
              </div>
            )}

            {mode === 'current' && (
              <div className="space-y-2">
                {busy && !fix && <p className="text-xs text-[var(--text-secondary)]">Reading device GPS...</p>}
                {fix && (
                  <>
                    <OsmMapView
                      markers={[{ id: 'me', point: fix, kind: 'site', accuracyM: fix.accuracyM }]}
                      height={240}
                      ariaLabel="Captured GPS position on OpenStreetMap"
                    />
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Coordinates: <span className="mono">{fix.lat}, {fix.lng}</span> (±{fix.accuracyM}m)
                    </p>
                    <button
                      type="button"
                      className="hd-btn hd-btn-primary w-full text-xs"
                      disabled={busy}
                      onClick={() => void submitLocation(fix, 'current', fix.accuracyM)}
                    >
                      {busy ? 'Saving...' : 'Confirm & Send Location'}
                    </button>
                  </>
                )}
                <button type="button" className="hd-btn w-full text-xs" onClick={() => setMode('map')}>
                  Place Pin on Map Instead
                </button>
              </div>
            )}

            {mode === 'map' && (
              <div className="space-y-2">
                <p className="text-xs text-[var(--text-secondary)]">Click on OpenStreetMap or drag the pin to mark the site entrance:</p>
                <OsmPinPicker value={pin} onChange={setPin} hintCenter={info.hint} geofenceM={200} height={280} />
                {pin && (
                  <div className="text-[11px] mono text-[var(--text-secondary)]">
                    Selected: {pin.lat}, {pin.lng}
                  </div>
                )}
                <button
                  type="button"
                  className="hd-btn hd-btn-primary w-full text-xs"
                  disabled={!pin || busy}
                  onClick={() => pin && void submitLocation(pin, 'map')}
                >
                  {busy ? 'Saving...' : pin ? 'Confirm & Send Pin Location' : 'Click Map to Place Pin'}
                </button>
              </div>
            )}

            {error && <div className="rounded border border-red-300 bg-red-50 p-2 text-xs text-red-700">{error}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

export function PublicTrackVisitView({ token }: { token: string }) {
  const [track, setTrack] = useState<PublicTrackInfo | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch(`/api/public/track/${encodeURIComponent(token)}`)
        .then(async res => {
          if (!res.ok) {
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(body.error || 'Tracking link is not valid.');
          }
          return res.json() as Promise<PublicTrackInfo>;
        })
        .then(data => {
          if (active) {
            setTrack(data);
            setError('');
          }
        })
        .catch(err => {
          if (active) setError(err instanceof Error ? err.message : 'Unable to refresh tracking status.');
        });
    };
    load();
    const timer = window.setInterval(load, 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [token]);

  const markers: OsmMarker[] = [];
  const geofences: OsmGeofence[] = [];
  if (track?.site?.point) {
    markers.push({
      id: 'site',
      point: track.site.point,
      kind: 'site',
      title: track.site.name,
      popupHtml: `<b>${escapeMapHtml(track.site.name)}</b>`,
    });
    geofences.push({
      id: 'site-gf',
      center: track.site.point,
      radiusM: 200,
      label: track.site.name,
      color: '#0f6e56',
    });
  }
  if (track?.live) {
    markers.push({
      id: 'eng',
      point: { lat: track.live.lat, lng: track.live.lng },
      kind: 'moving',
      label: 'Engineer',
      popupHtml: `<b>Engineer</b><br/>Updated ${new Date(track.live.updatedAt).toLocaleTimeString()}`,
    });
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] p-4 flex items-center justify-center">
      <div className="hd-card w-full max-w-lg p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f6e56] text-white text-xs font-bold">HP</div>
          <div>
            <div className="text-sm font-bold">HelpDesk Pro</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Live Service Visit Tracking</div>
          </div>
        </div>

        {error && !track && <div className="rounded border border-red-300 bg-red-50 p-3 text-xs text-red-700">{error}</div>}
        {!track && !error && <div className="text-xs text-[var(--text-secondary)]">Loading visit tracking...</div>}

        {track && (
          <div className="space-y-3">
            <div>
              <div className="text-[11px] mono text-[var(--text-secondary)]">Service Call {track.callNo}</div>
              <h1 className="text-base font-semibold">{track.stage}</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                {track.site?.name} — {track.customerName}
              </p>
            </div>

            {track.live && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-0.5">
                {track.live.etaMinutes !== null && (
                  <div className="font-semibold">
                    Estimated arrival: ~{track.live.etaMinutes} min
                    {track.live.km !== null ? ` (~${track.live.km} km estimated distance)` : ''}
                  </div>
                )}
                <div className="text-[11px]">Last GPS update: {new Date(track.live.updatedAt).toLocaleTimeString()}</div>
              </div>
            )}

            {markers.length > 0 && (
              <OsmMapView
                markers={markers}
                geofences={geofences}
                height={280}
                fitKey={track.live ? 'live' : 'site'}
                ariaLabel="Customer visit tracking OpenStreetMap"
              />
            )}

            {track.officePhone && (
              <a href={`tel:${track.officePhone}`} className="hd-btn w-full text-center text-xs block">
                Call Support ({track.officePhone})
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
