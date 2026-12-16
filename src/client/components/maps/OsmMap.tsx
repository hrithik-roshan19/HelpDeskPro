import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import React, { useEffect, useRef } from 'react';

export type LatLng = { lat: number; lng: number };

export const DEFAULT_OSM_CENTER: LatLng = { lat: 30.3165, lng: 78.0322 };

export type OsmMarkerKind = 'site' | 'base' | 'live' | 'moving' | 'atsite' | 'stale' | 'me';

export type OsmMarker = {
  id: string;
  point: LatLng;
  kind: OsmMarkerKind;
  label?: string;
  title?: string;
  popupHtml?: string;
  accuracyM?: number | null;
};

export type OsmPolyline = {
  id: string;
  points: [number, number][];
  color?: string;
  dashed?: boolean;
};

export type OsmGeofence = {
  id: string;
  center: LatLng;
  radiusM: number;
  label?: string;
  color?: string;
};

export function escapeMapHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]!);
}

type TileConfig = { url: string; attribution: string; maxZoom: number };
const DEFAULT_OSM_TILE: TileConfig = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
  maxZoom: 19,
};

let tileConfigPromise: Promise<TileConfig> | null = null;
let loadedTileConfig: TileConfig | null = null;

function loadTileConfig(): Promise<TileConfig> {
  if (!tileConfigPromise) {
    tileConfigPromise = fetch('/api/public/map-config', { credentials: 'same-origin' })
      .then(r => (r.ok ? (r.json() as Promise<TileConfig>) : DEFAULT_OSM_TILE))
      .then(c => {
        loadedTileConfig = c?.url ? c : DEFAULT_OSM_TILE;
        return loadedTileConfig;
      })
      .catch(() => {
        loadedTileConfig = DEFAULT_OSM_TILE;
        return DEFAULT_OSM_TILE;
      });
  }
  return tileConfigPromise;
}

void loadTileConfig();

function addOpenStreetMapLayer(map: L.Map): L.TileLayer {
  const start = loadedTileConfig ?? DEFAULT_OSM_TILE;
  const layer = L.tileLayer(start.url, {
    maxZoom: start.maxZoom,
    attribution: start.attribution,
    referrerPolicy: 'strict-origin-when-cross-origin',
    crossOrigin: false,
  } as L.TileLayerOptions).addTo(map);

  void loadTileConfig().then(c => {
    if (c.url === start.url && c.attribution === start.attribution && c.maxZoom === start.maxZoom) return;
    layer.options.maxZoom = c.maxZoom;
    const ownerMap = (layer as unknown as { _map?: L.Map })._map;
    if (ownerMap?.attributionControl) {
      ownerMap.attributionControl.removeAttribution(start.attribution);
      ownerMap.attributionControl.addAttribution(c.attribution);
    }
    layer.options.attribution = c.attribution;
    layer.setUrl(c.url);
  });

  return layer;
}

const iconCache = new Map<string, L.DivIcon>();

function getMarkerIcon(kind: OsmMarkerKind, label = ''): L.DivIcon {
  const key = `${kind}|${label}`;
  const cached = iconCache.get(key);
  if (cached) return cached;

  const isPin = kind === 'site' || kind === 'base';
  const safeLabel = label ? `<em class="osm-marker-label">${escapeMapHtml(label)}</em>` : '';
  const html = isPin
    ? `<span class="osm-pin osm-pin-${kind}"><b>${kind === 'base' ? 'HQ' : ''}</b></span>${safeLabel}`
    : `<span class="osm-dot osm-dot-${kind}"></span>${safeLabel}`;

  const icon = L.divIcon({
    className: `osm-div-icon osm-kind-${kind}`,
    html,
    iconSize: isPin ? [28, 36] : [20, 20],
    iconAnchor: isPin ? [14, 34] : [10, 10],
    popupAnchor: isPin ? [0, -30] : [0, -10],
  });
  iconCache.set(key, icon);
  return icon;
}

function attachResponsiveResize(container: HTMLElement, map: L.Map): () => void {
  const invalidate = () => {
    try {
      map.invalidateSize({ animate: false });
    } catch {
      // Ignore if map is already torn down
    }
  };
  const ro = new ResizeObserver(invalidate);
  ro.observe(container);

  const io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) invalidate();
  });
  io.observe(container);

  const t1 = window.setTimeout(invalidate, 60);
  const t2 = window.setTimeout(invalidate, 250);
  return () => {
    window.clearTimeout(t1);
    window.clearTimeout(t2);
    ro.disconnect();
    io.disconnect();
  };
}

export function OsmMapView({
  markers,
  lines = [],
  geofences = [],
  height = 360,
  fitKey,
  focus,
  onMarkerClick,
  className = '',
  ariaLabel = 'Interactive OpenStreetMap',
}: {
  markers: OsmMarker[];
  lines?: OsmPolyline[];
  geofences?: OsmGeofence[];
  height?: number | string;
  fitKey?: string;
  focus?: LatLng | null;
  onMarkerClick?: (id: string) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const clickRef = useRef(onMarkerClick);
  clickRef.current = onMarkerClick;
  const fittedRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const map = L.map(el, { zoomControl: true, attributionControl: true }).setView(
      [DEFAULT_OSM_CENTER.lat, DEFAULT_OSM_CENTER.lng],
      11,
    );
    addOpenStreetMapLayer(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const cleanupResize = attachResponsiveResize(el, map);
    return () => {
      cleanupResize();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const gf of geofences) {
      if (!(gf.radiusM > 0)) continue;
      const circle = L.circle([gf.center.lat, gf.center.lng], {
        radius: gf.radiusM,
        color: gf.color ?? '#0f6e56',
        weight: 1.5,
        dashArray: '4 4',
        fillColor: gf.color ?? '#0f6e56',
        fillOpacity: 0.1,
      }).addTo(group);
      if (gf.label) {
        circle.bindPopup(`<b>${escapeMapHtml(gf.label)}</b><br/>Geofence: ${Math.round(gf.radiusM)} m`);
      }
    }

    for (const line of lines) {
      if (line.points.length < 2) continue;
      L.polyline(line.points, {
        color: line.color ?? '#0f6e56',
        weight: 4,
        opacity: 0.85,
        dashArray: line.dashed ? '6 8' : undefined,
      }).addTo(group);
    }

    for (const mk of markers) {
      if (mk.accuracyM && mk.accuracyM > 20 && mk.accuracyM < 3000) {
        L.circle([mk.point.lat, mk.point.lng], {
          radius: mk.accuracyM,
          color: '#0f6e56',
          weight: 1,
          fillOpacity: 0.08,
        }).addTo(group);
      }
      const marker = L.marker([mk.point.lat, mk.point.lng], {
        icon: getMarkerIcon(mk.kind, mk.label),
        title: mk.title ?? mk.label ?? '',
      }).addTo(group);
      if (mk.popupHtml) marker.bindPopup(mk.popupHtml);
      marker.on('click', () => clickRef.current?.(mk.id));
    }

    const effectiveKey = fitKey ?? markers.map(m => m.id).join(',');
    if (fittedRef.current !== effectiveKey && (markers.length > 0 || lines.length > 0 || geofences.length > 0)) {
      fittedRef.current = effectiveKey;
      const pts: [number, number][] = [
        ...markers.map(m => [m.point.lat, m.point.lng] as [number, number]),
        ...geofences.map(g => [g.center.lat, g.center.lng] as [number, number]),
        ...lines.flatMap(l => l.points),
      ];
      if (pts.length === 1) {
        map.setView(pts[0]!, 15);
      } else if (pts.length > 1) {
        map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 16 });
      }
    }
  }, [markers, lines, geofences, fitKey]);

  useEffect(() => {
    if (focus && mapRef.current) {
      mapRef.current.setView([focus.lat, focus.lng], Math.max(mapRef.current.getZoom(), 14));
    }
  }, [focus]);

  return (
    <div
      ref={boxRef}
      role="region"
      aria-label={ariaLabel}
      className={`osm-map-box w-full rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] ${className}`.trim()}
      style={{ height }}
    />
  );
}

const roundCoord = (p: { lat: number; lng: number }): LatLng => ({
  lat: Math.round(p.lat * 1e6) / 1e6,
  lng: Math.round(p.lng * 1e6) / 1e6,
});

export function OsmPinPicker({
  value,
  onChange,
  geofenceM,
  height = 240,
  hintCenter,
  className = '',
  ariaLabel = 'Pick location on OpenStreetMap',
}: {
  value: LatLng | null;
  onChange: (p: LatLng) => void;
  geofenceM?: number | null;
  height?: number | string;
  hintCenter?: LatLng | null;
  className?: string;
  ariaLabel?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pinRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const center = value ?? hintCenter ?? DEFAULT_OSM_CENTER;
    const map = L.map(el, { zoomControl: true, attributionControl: true }).setView(
      [center.lat, center.lng],
      value ? 15 : 12,
    );
    addOpenStreetMapLayer(map);
    map.on('click', (ev: L.LeafletMouseEvent) => {
      onChangeRef.current(roundCoord(ev.latlng));
    });
    mapRef.current = map;

    const cleanupResize = attachResponsiveResize(el, map);
    return () => {
      cleanupResize();
      map.remove();
      mapRef.current = null;
      pinRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!value) {
      pinRef.current?.remove();
      pinRef.current = null;
      circleRef.current?.remove();
      circleRef.current = null;
      return;
    }

    if (!pinRef.current) {
      pinRef.current = L.marker([value.lat, value.lng], {
        draggable: true,
        icon: getMarkerIcon('site'),
        autoPan: true,
      }).addTo(map);
      pinRef.current.on('dragend', () => {
        if (pinRef.current) onChangeRef.current(roundCoord(pinRef.current.getLatLng()));
      });
    } else {
      pinRef.current.setLatLng([value.lat, value.lng]);
    }

    if (geofenceM && geofenceM > 0) {
      if (!circleRef.current) {
        circleRef.current = L.circle([value.lat, value.lng], {
          radius: geofenceM,
          color: '#0f6e56',
          weight: 1.5,
          dashArray: '4 4',
          fillColor: '#0f6e56',
          fillOpacity: 0.12,
        }).addTo(map);
      } else {
        circleRef.current.setLatLng([value.lat, value.lng]);
        circleRef.current.setRadius(geofenceM);
      }
    } else {
      circleRef.current?.remove();
      circleRef.current = null;
    }

    if (!map.getBounds().pad(-0.1).contains([value.lat, value.lng])) {
      map.setView([value.lat, value.lng], Math.max(map.getZoom(), 15));
    }
  }, [value, geofenceM]);

  return (
    <div
      ref={boxRef}
      role="region"
      aria-label={ariaLabel}
      className={`osm-map-box osm-pin-picker w-full rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] cursor-crosshair ${className}`.trim()}
      style={{ height }}
    />
  );
}

export type DeviceGeoFix = LatLng & {
  accuracyM: number;
  speedKmh: number | null;
  heading: number | null;
  recordedAt: string;
};

export function getDevicePosition(waitMs = 15_000, goodM = 30): Promise<DeviceGeoFix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Browser geolocation is not available.'));
      return;
    }
    let best: DeviceGeoFix | null = null;
    let done = false;
    const finish = (err?: GeolocationPositionError) => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(watchId);
      window.clearTimeout(timer);
      if (best) resolve(best);
      else reject(err ?? new Error('Unable to obtain device location.'));
    };
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        const c = pos.coords;
        const fix: DeviceGeoFix = {
          lat: Math.round(c.latitude * 1e6) / 1e6,
          lng: Math.round(c.longitude * 1e6) / 1e6,
          accuracyM: Math.round(c.accuracy),
          speedKmh: c.speed == null || Number.isNaN(c.speed) ? null : Math.round(c.speed * 36) / 10,
          heading: c.heading == null || Number.isNaN(c.heading) ? null : Math.round(c.heading),
          recordedAt: new Date(pos.timestamp || Date.now()).toISOString(),
        };
        if (!best || fix.accuracyM < best.accuracyM) best = fix;
        if (fix.accuracyM <= goodM) finish();
      },
      err => {
        if (err.code === 1 || !best) finish(err);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: waitMs },
    );
    const timer = window.setTimeout(() => finish(), waitMs);
  });
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
