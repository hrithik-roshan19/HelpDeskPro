import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  escapeMapHtml,
  haversineMeters,
  OsmMapView,
  OsmPinPicker,
  type LatLng,
  type OsmGeofence,
  type OsmMarker,
  type OsmPolyline,
} from '../components/maps/OsmMap.tsx';
import { Badge, Field, formatInr, MetricCard } from '../components/ui/Primitives.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export function LiveMapView() {
  const { branchId, reqCtx } = useAuth();
  const qc = useQueryClient();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedEngId, setSelectedEngId] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<LatLng | null>(null);
  const [engSearch, setEngSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'stale' | 'offline'>('all');
  const [lyMsg, setLyMsg] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const refreshLystlocMut = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; employees: number; moved: number; blockedReason?: string | null }>(
        reqCtx,
        '/api/lystloc/live/refresh',
        { method: 'POST', body: JSON.stringify({}) },
      ),
    onSuccess: (d) => {
      if (!d.ok) {
        setLyMsg({
          tone: 'warn',
          text: d.blockedReason || 'Live GPS (v1.0/get/lt_record) is unavailable for this API key. Verified site check-ins remain active.',
        });
      } else {
        setLyMsg({ tone: 'ok', text: `Lystloc live tracking synced (${d.employees} staff, ${d.moved} new GPS point(s)).` });
        void qc.invalidateQueries({ queryKey: [branchId, 'maps-live'] });
      }
    },
    onError: (e: Error) => setLyMsg({ tone: 'warn', text: e.message }),
  });

  const liveQ = useQuery({
    queryKey: [branchId, 'maps-live', date],
    queryFn: () =>
      apiFetch<{
        date: string;
        lystlocMode: string;
        liveGpsEnabled?: boolean;
        liveGpsStatus?: string;
        engineers: Array<{
          id: string;
          displayName: string;
          designation: string | null;
          baseZone: string | null;
          lastLatitude: number | null;
          lastLongitude: number | null;
          lastAccuracyM: number | null;
          lastSpeedKmh: number | null;
          lastSeenAt: string | null;
          lastSource: string | null;
          lastAddress?: string;
          lystlocId?: string | null;
          isLive: boolean;
          ageMinutes: number | null;
          trailPointsToday: number;
          attendance?: { status: string; firstIn: string | null; lastOut: string | null } | null;
        }>;
        sites?: Array<{
          id: string;
          siteCode: string;
          siteName: string;
          city: string;
          customerName: string;
          latitude: number;
          longitude: number;
          geofenceM: number;
        }>;
        calls: Array<{
          id: string;
          callNo: string;
          subject: string;
          status: string;
          slotStart: string | null;
          slotEnd: string | null;
          customerName: string;
          siteId?: string;
          siteName: string;
          sitePoint: { lat: number; lng: number } | null;
          siteGeofenceM?: number;
          directionsUrl: string | null;
          engineerIds: string[];
        }>;
      }>(reqCtx, `/api/maps/live?date=${encodeURIComponent(date)}`),
  });

  const trailQ = useQuery({
    queryKey: [branchId, 'maps-trail', selectedEngId, date],
    enabled: Boolean(selectedEngId),
    queryFn: () =>
      apiFetch<{
        date: string;
        engineerId: string;
        points: Array<{
          id: string;
          latitude: number;
          longitude: number;
          accuracyM: number | null;
          speedKmh: number | null;
          recordedAt: string;
          source: string;
        }>;
      }>(reqCtx, `/api/maps/engineers/${selectedEngId}/trail?date=${encodeURIComponent(date)}`),
  });

  const engineers = liveQ.data?.engineers ?? [];
  const filteredEngineers = useMemo(() => {
    const q = engSearch.trim().toLowerCase();
    return engineers.filter(e => {
      if (statusFilter === 'live' && !e.isLive) return false;
      if (statusFilter === 'stale' && (e.isLive || !e.lastSeenAt)) return false;
      if (statusFilter === 'offline' && e.lastSeenAt !== null) return false;
      if (!q) return true;
      return `${e.displayName} ${e.baseZone ?? ''} ${e.designation ?? ''}`.toLowerCase().includes(q);
    });
  }, [engineers, engSearch, statusFilter]);
  const selectedEngineer = useMemo(
    () => (selectedEngId ? engineers.find(e => e.id === selectedEngId) ?? null : null),
    [engineers, selectedEngId],
  );
  const selectedEngCalls = useMemo(
    () => (selectedEngId ? (liveQ.data?.calls ?? []).filter(c => c.engineerIds.includes(selectedEngId)) : []),
    [liveQ.data?.calls, selectedEngId],
  );
  const calls = liveQ.data?.calls ?? [];
  const sites = liveQ.data?.sites ?? [];
  const liveCount = engineers.filter(e => e.isLive).length;

  const { mapMarkers, mapGeofences } = useMemo(() => {
    const markers: OsmMarker[] = [];
    const geofences: OsmGeofence[] = [];
    const seenSiteIds = new Set<string>();

    for (const c of calls) {
      if (!c.sitePoint) continue;
      const siteKey = c.siteId ?? `call-${c.id}`;
      seenSiteIds.add(siteKey);
      markers.push({
        id: `site-${siteKey}`,
        point: c.sitePoint,
        kind: 'site',
        title: c.siteName || c.customerName,
        popupHtml: `<b>${escapeMapHtml(c.siteName || c.customerName)}</b><br/>Call: ${escapeMapHtml(c.callNo)} (${escapeMapHtml(c.status)})<br/>Geofence: ${c.siteGeofenceM ?? 200} m`,
      });
      geofences.push({
        id: `gf-${siteKey}`,
        center: c.sitePoint,
        radiusM: c.siteGeofenceM ?? 200,
        label: c.siteName || c.customerName,
        color: '#0f6e56',
      });
    }

    for (const s of sites) {
      if (seenSiteIds.has(s.id)) continue;
      const pt = { lat: s.latitude, lng: s.longitude };
      markers.push({
        id: `site-${s.id}`,
        point: pt,
        kind: 'site',
        title: s.siteName,
        popupHtml: `<b>${escapeMapHtml(s.siteName)}</b> (${escapeMapHtml(s.siteCode)})<br/>${escapeMapHtml(s.customerName)}${s.city ? `, ${escapeMapHtml(s.city)}` : ''}<br/>Geofence: ${s.geofenceM} m`,
      });
      geofences.push({
        id: `gf-${s.id}`,
        center: pt,
        radiusM: s.geofenceM,
        label: s.siteName,
        color: '#0f6e56',
      });
    }

    for (const e of engineers) {
      if (e.lastLatitude === null || e.lastLongitude === null) continue;
      markers.push({
        id: `eng-${e.id}`,
        point: { lat: e.lastLatitude, lng: e.lastLongitude },
        kind: e.isLive ? 'live' : 'stale',
        label: e.displayName.split(' ')[0],
        title: e.displayName,
        accuracyM: e.id === selectedEngId ? e.lastAccuracyM : null,
        popupHtml: `<b>${escapeMapHtml(e.displayName)}</b><br/>${e.isLive ? 'Live (&le;5m)' : e.lastSeenAt ? `${e.ageMinutes}m ago` : 'No fix'}${e.lastSource ? ` (${escapeMapHtml(e.lastSource)})` : ''}`,
      });
    }

    return { mapMarkers: markers, mapGeofences: geofences };
  }, [calls, sites, engineers, selectedEngId]);

  const trailPoints = trailQ.data?.points ?? [];
  const trailLines: OsmPolyline[] = useMemo(() => {
    if (trailPoints.length < 2) return [];
    return [
      {
        id: `trail-${selectedEngId ?? 'none'}`,
        points: trailPoints.map(p => [p.latitude, p.longitude] as [number, number]),
        color: '#ea580c',
      },
    ];
  }, [trailPoints, selectedEngId]);

  const trailEstimatedKm = useMemo(() => {
    if (trailPoints.length < 2) return 0;
    let totalM = 0;
    for (let i = 1; i < trailPoints.length; i += 1) {
      totalM += haversineMeters(
        { lat: trailPoints[i - 1]!.latitude, lng: trailPoints[i - 1]!.longitude },
        { lat: trailPoints[i]!.latitude, lng: trailPoints[i]!.longitude },
      );
    }
    return Math.round((totalM / 1000) * 100) / 100;
  }, [trailPoints]);

  return (
    <div className="space-y-4">
      <div className="hd-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Live Map &amp; Field Tracking</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            OpenStreetMap + Leaflet | Lystloc Mode: <span className="mono font-medium">{liveQ.data?.lystlocMode ?? 'simulated'}</span> | GPS points from engineer app &amp; authorized trackers
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Tracking date"
            className="hd-input text-xs w-40"
            value={date}
            onChange={e => setDate(e.target.value)}
          />
          <button
            type="button"
            className="hd-btn text-xs"
            disabled={refreshLystlocMut.isPending || !liveQ.data?.liveGpsEnabled}
            title={liveQ.data?.liveGpsEnabled ? 'Sync live GPS positions from Lystloc' : 'Live GPS API access pending from Lystloc.'}
            onClick={() => refreshLystlocMut.mutate()}
          >
            {refreshLystlocMut.isPending ? 'Syncing Lystloc...' : 'Refresh from Lystloc'}
          </button>
          <button type="button" className="hd-btn text-xs" onClick={() => liveQ.refetch()}>
            Refresh
          </button>
        </div>
      </div>

      {lyMsg && (
        <div className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${lyMsg.tone === 'ok' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          <span>{lyMsg.text}</span>
          <button type="button" className="underline text-xs" onClick={() => setLyMsg(null)}>Dismiss</button>
        </div>
      )}

      {!liveQ.data?.liveGpsEnabled && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>{liveQ.data?.liveGpsStatus ?? 'Live GPS API access pending from Lystloc.'}</strong>{' '}
          Field Attendance and historical site visits remain active under Field Attendance &amp; Lystloc; historical check-ins are never shown as live GPS markers.
        </div>
      )}

      {engineers.length > 0 && liveCount === 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          No live GPS fixes are active right now ({engineers.filter(e => !e.lystlocId).length} unmapped engineer(s)). Verified site check-ins are tracked under Field Attendance &amp; Lystloc; historical check-ins are not shown as live GPS markers.
        </div>
      )}

      {liveQ.isError && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-700 flex items-center justify-between gap-2">
          <span>Unable to load live tracking data. Please retry.</span>
          <button type="button" className="hd-btn text-xs" onClick={() => liveQ.refetch()}>Retry</button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Active Engineers" value={engineers.length} />
        <MetricCard label="Live Now (<=5m)" value={liveCount} />
        <MetricCard label="Scheduled Visits" value={calls.length} />
      </div>

      <div className="hd-card p-3 space-y-2">
        <OsmMapView
          markers={mapMarkers}
          lines={trailLines}
          geofences={mapGeofences}
          height={380}
          fitKey={`${date}|${mapMarkers.length}|${selectedEngId ?? ''}|${trailPoints.length > 1 ? 'trail' : ''}`}
          focus={focusPoint}
          onMarkerClick={id => {
            if (id.startsWith('eng-')) {
              const eid = id.slice(4);
              setSelectedEngId(eid);
              const found = engineers.find(e => e.id === eid);
              if (found?.lastLatitude != null && found?.lastLongitude != null) {
                setFocusPoint({ lat: found.lastLatitude, lng: found.lastLongitude });
              }
            }
          }}
          ariaLabel="Live engineer and customer site OpenStreetMap"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full bg-[#0f6e56]" /> Live Engineer (&le;5m)</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full bg-[#64748b]" /> Stale / Offline</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full bg-[#dc2626]" /> Customer Site &amp; Geofence</span>
            <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 bg-[#ea580c]" /> GPS Trail (straight-line estimate)</span>
          </div>
          {selectedEngId && trailPoints.length > 1 && (
            <span className="mono font-medium text-[#0f6e56]">
              Trail: {trailPoints.length} pts (~{trailEstimatedKm} km GPS estimate)
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="hd-card p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Engineers ({filteredEngineers.length}/{engineers.length})</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                aria-label="Search engineers on map"
                placeholder="Search engineer or zone..."
                className="hd-input text-xs w-40"
                value={engSearch}
                onChange={e => setEngSearch(e.target.value)}
              />
              <select
                aria-label="Filter engineer status"
                className="hd-select text-xs w-28"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">All Status</option>
                <option value="live">Live (&le;5m)</option>
                <option value="stale">Stale</option>
                <option value="offline">Offline</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-3">Engineer</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Last Fix</th>
                  <th className="py-2 pr-3">Trail</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredEngineers.map(e => (
                  <tr key={e.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-2 pr-3">
                      <div className="font-medium flex items-center gap-1.5">
                        <span>{e.displayName}</span>
                        {e.attendance && (
                          <span
                            title={`Lystloc Attendance: ${e.attendance.status}`}
                            className={`inline-block w-2 h-2 rounded-full ${
                              e.attendance.status === 'Present'
                                ? 'bg-emerald-600'
                                : e.attendance.status === 'Checked out'
                                  ? 'bg-red-500'
                                  : 'bg-slate-400'
                            }`}
                          />
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {e.baseZone || e.designation || '-'}
                        {e.lastAddress ? ` | ${e.lastAddress}` : ''}
                        {!e.lystlocId ? ' | Unmapped' : ''}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone={e.isLive ? 'success' : e.lastSeenAt ? 'warning' : 'neutral'}>
                        {e.isLive ? 'Live' : e.lastSeenAt ? `${e.ageMinutes}m ago` : 'No fix'}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 mono text-[11px]">
                      {e.lastLatitude !== null && e.lastLongitude !== null
                        ? `${e.lastLatitude.toFixed(4)}, ${e.lastLongitude.toFixed(4)}`
                        : '-'}
                    </td>
                    <td className="py-2 pr-3 mono">{e.trailPointsToday} pts</td>
                    <td className="py-2">
                      <button
                        type="button"
                        className="hd-btn text-[11px]"
                        onClick={() => {
                          setSelectedEngId(e.id);
                          if (e.lastLatitude != null && e.lastLongitude != null) {
                            setFocusPoint({ lat: e.lastLatitude, lng: e.lastLongitude });
                          }
                        }}
                      >
                        Trail
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredEngineers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-[var(--text-secondary)]">
                      No matching engineers found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="hd-card p-4 space-y-2.5">
          <h3 className="text-sm font-semibold">Scheduled Service Calls ({calls.length})</h3>
          {calls.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No calls scheduled for {date}.</p>
          ) : (
            <div className="space-y-2">
              {calls.map(c => (
                <div key={c.id} className="rounded-lg border border-[var(--border)] p-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      <span className="mono text-[var(--accent)]">{c.callNo}</span> — {c.siteName || c.customerName}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {c.subject} | {c.slotStart ? `${c.slotStart}-${c.slotEnd}` : 'Unscheduled slot'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="info">{c.status}</Badge>
                    {c.sitePoint && (
                      <button
                        type="button"
                        className="hd-btn text-[11px]"
                        onClick={() => setFocusPoint(c.sitePoint)}
                      >
                        Locate
                      </button>
                    )}
                    {c.directionsUrl && (
                      <a
                        href={c.directionsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="hd-btn text-[11px]"
                      >
                        Directions
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedEngineer && (
        <div className="hd-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">
                {selectedEngineer.displayName} — Engineer Details &amp; GPS Trail ({trailQ.data?.points.length ?? 0} points)
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {selectedEngineer.baseZone || selectedEngineer.designation || 'Field Engineer'} | Source: {selectedEngineer.lastSource ?? 'None'} |{' '}
                {selectedEngineer.isLive ? 'Online (<=5m)' : selectedEngineer.lastSeenAt ? `Stale (${selectedEngineer.ageMinutes}m ago)` : 'Offline (No fix)'}
              </p>
            </div>
            <button type="button" className="hd-btn text-xs" onClick={() => setSelectedEngId(null)}>Close</button>
          </div>
          {selectedEngCalls.length > 0 && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 space-y-1.5 text-xs">
              <div className="font-semibold">Assigned Calls Today ({selectedEngCalls.length})</div>
              {selectedEngCalls.map(c => {
                const distM =
                  selectedEngineer.lastLatitude != null && selectedEngineer.lastLongitude != null && c.sitePoint
                    ? Math.round(haversineMeters({ lat: selectedEngineer.lastLatitude, lng: selectedEngineer.lastLongitude }, c.sitePoint))
                    : null;
                return (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="mono font-medium text-[#0f6e56]">{c.callNo}</span> — {c.siteName || c.customerName} ({c.status})
                      {distM !== null && <span className="ml-2 text-[var(--text-secondary)]">~{(distM / 1000).toFixed(2)} km straight-line</span>}
                    </span>
                    {c.sitePoint && (
                      <button type="button" className="hd-btn text-[11px]" onClick={() => setFocusPoint(c.sitePoint)}>
                        Focus Site
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="overflow-x-auto max-h-60">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                  <th className="py-1.5 pr-3">Time</th>
                  <th className="py-1.5 pr-3">Coordinates</th>
                  <th className="py-1.5 pr-3">Accuracy</th>
                  <th className="py-1.5 pr-3">Speed</th>
                  <th className="py-1.5">Source</th>
                </tr>
              </thead>
              <tbody>
                {(trailQ.data?.points ?? []).map(p => (
                  <tr key={p.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-1.5 pr-3 mono">{new Date(p.recordedAt).toLocaleTimeString()}</td>
                    <td className="py-1.5 pr-3 mono">{p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</td>
                    <td className="py-1.5 pr-3 mono">{p.accuracyM != null ? `±${p.accuracyM}m` : '-'}</td>
                    <td className="py-1.5 pr-3 mono">{p.speedKmh != null ? `${p.speedKmh} km/h` : '-'}</td>
                    <td className="py-1.5">{p.source}</td>
                  </tr>
                ))}
                {filteredEngineers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-[var(--text-secondary)]">
                      No matching engineers found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function TravelAllowanceView() {
  const { branchId, reqCtx, can, notify } = useAuth();
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [officeLabel, setOfficeLabel] = useState('');
  const [officeLat, setOfficeLat] = useState('');
  const [officeLng, setOfficeLng] = useState('');
  const [ratePerKm, setRatePerKm] = useState('0');
  const [officePhone, setOfficePhone] = useState('');
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [adjustKm, setAdjustKm] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const settingsQ = useQuery({
    queryKey: [branchId, 'travel-settings'],
    queryFn: async () => {
      const s = await apiFetch<{
        officeLabel: string;
        office: { lat: number; lng: number } | null;
        ratePerKm: number;
        officePhone: string;
      }>(reqCtx, '/api/travel/settings');
      setOfficeLabel(s.officeLabel);
      setOfficeLat(s.office ? String(s.office.lat) : '');
      setOfficeLng(s.office ? String(s.office.lng) : '');
      setRatePerKm(String(s.ratePerKm));
      setOfficePhone(s.officePhone);
      return s;
    },
  });

  const claimsQ = useQuery({
    queryKey: [branchId, 'travel-claims', statusFilter],
    queryFn: () => {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      return apiFetch<{
        items: Array<{
          id: string;
          visitDate: string;
          engineerName: string;
          callNo: string;
          siteName: string;
          city: string;
          fromLabel: string;
          oneWayKm: number;
          roundTripKm: number;
          method: string;
          ratePerKm: number;
          amount: number;
          status: string;
          adjustReason: string;
        }>;
      }>(reqCtx, `/api/travel/claims${qs}`);
    },
  });

  const saveSettingsMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, '/api/travel/settings', {
        method: 'PUT',
        body: JSON.stringify({
          officeLabel,
          officeLatitude: officeLat,
          officeLongitude: officeLng,
          ratePerKm,
          officePhone,
        }),
      }),
    onSuccess: () => {
      notify('Travel settings saved', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'travel-settings'] });
      qc.invalidateQueries({ queryKey: [branchId, 'travel-claims'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const adjustMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/travel/claims/${adjustId}/adjust`, {
        method: 'PUT',
        body: JSON.stringify({ oneWayKm: Number(adjustKm), reason: adjustReason }),
      }),
    onSuccess: () => {
      setAdjustId(null);
      setAdjustKm('');
      setAdjustReason('');
      notify('Travel claim adjusted', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'travel-claims'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const decideMut = useMutation({
    mutationFn: (args: { id: string; status: 'Approved' | 'Rejected' | 'Paid'; note?: string }) =>
      apiFetch(reqCtx, '/api/travel/claims/decide', {
        method: 'POST',
        body: JSON.stringify({ ids: [args.id], status: args.status, note: args.note ?? '' }),
      }),
    onSuccess: () => {
      notify('Travel claim updated', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'travel-claims'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  return (
    <div className="space-y-4">
      {can('admin:write') && (
        <form
          className="hd-card p-4 space-y-3"
          onSubmit={e => {
            e.preventDefault();
            saveSettingsMut.mutate();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Travel Allowance Settings</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Configure base office coordinates and per-km rate in INR ({settingsQ.isLoading ? 'loading...' : 'ready'}).
              </p>
            </div>
            <button type="submit" className="hd-btn hd-btn-primary text-xs" disabled={saveSettingsMut.isPending}>
              {saveSettingsMut.isPending ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Office label" required>
              <input className="hd-input text-xs" value={officeLabel} onChange={e => setOfficeLabel(e.target.value)} />
            </Field>
            <Field label="Office latitude" required>
              <input className="hd-input text-xs mono" value={officeLat} onChange={e => setOfficeLat(e.target.value)} placeholder="30.3165" />
            </Field>
            <Field label="Office longitude" required>
              <input className="hd-input text-xs mono" value={officeLng} onChange={e => setOfficeLng(e.target.value)} placeholder="78.0322" />
            </Field>
            <Field label="Rate per km (₹)" required>
              <input type="number" step="0.01" className="hd-input text-xs mono" value={ratePerKm} onChange={e => setRatePerKm(e.target.value)} />
            </Field>
            <Field label="Office phone">
              <input className="hd-input text-xs" value={officePhone} onChange={e => setOfficePhone(e.target.value)} placeholder="+91 ..." />
            </Field>
          </div>
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] text-[var(--text-secondary)]">
              Click on OpenStreetMap or drag the pin to set base office coordinates:
            </div>
            <OsmPinPicker
              value={
                officeLat !== '' && officeLng !== '' && Number.isFinite(Number(officeLat)) && Number.isFinite(Number(officeLng))
                  ? { lat: Number(officeLat), lng: Number(officeLng) }
                  : null
              }
              onChange={pt => {
                setOfficeLat(String(pt.lat));
                setOfficeLng(String(pt.lng));
              }}
              height={200}
              ariaLabel="Pick base office coordinates on OpenStreetMap"
            />
          </div>
        </form>
      )}

      <div className="hd-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Travel Claims ({claimsQ.data?.items.length ?? 0})</h3>
          <select
            className="hd-select w-36 text-xs"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            aria-label="Filter claim status"
          >
            <option value="">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
            <option value="Paid">Paid</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Engineer</th>
                <th className="py-2 pr-3">Call / Site</th>
                <th className="py-2 pr-3">Round Trip</th>
                <th className="py-2 pr-3">Rate</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(claimsQ.data?.items ?? []).map(c => (
                <tr key={c.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 mono">{c.visitDate.slice(0, 10)}</td>
                  <td className="py-2 pr-3 font-medium">{c.engineerName}</td>
                  <td className="py-2 pr-3">
                    <span className="mono text-[var(--accent)]">{c.callNo}</span> — {c.siteName}
                  </td>
                  <td className="py-2 pr-3 mono">{c.roundTripKm} km ({c.method})</td>
                  <td className="py-2 pr-3 mono">{formatInr(c.ratePerKm)}</td>
                  <td className="py-2 pr-3 mono font-semibold">{formatInr(c.amount)}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={c.status === 'Paid' || c.status === 'Approved' ? 'success' : c.status === 'Rejected' ? 'danger' : 'warning'}>
                      {c.status}
                    </Badge>
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      {c.status === 'Pending' && (
                        <>
                          <button type="button" className="hd-btn text-[11px]" onClick={() => { setAdjustId(c.id); setAdjustKm(String(c.oneWayKm)); }}>
                            Adjust
                          </button>
                          {can('admin:write') && (
                            <>
                              <button type="button" className="hd-btn hd-btn-primary text-[11px]" onClick={() => decideMut.mutate({ id: c.id, status: 'Approved' })}>
                                Approve
                              </button>
                              <button type="button" className="hd-btn text-[11px] text-[var(--text-danger)]" onClick={() => decideMut.mutate({ id: c.id, status: 'Rejected', note: 'Rejected by reviewer' })}>
                                Reject
                              </button>
                            </>
                          )}
                        </>
                      )}
                      {c.status === 'Approved' && can('admin:write') && (
                        <button type="button" className="hd-btn hd-btn-primary text-[11px]" onClick={() => decideMut.mutate({ id: c.id, status: 'Paid' })}>
                          Mark Paid
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {adjustId && (
          <form
            className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 space-y-2"
            onSubmit={e => {
              e.preventDefault();
              adjustMut.mutate();
            }}
          >
            <div className="text-xs font-semibold">Adjust Claim #{adjustId}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="One-way km" required>
                <input type="number" step="0.01" className="hd-input text-xs" value={adjustKm} onChange={e => setAdjustKm(e.target.value)} />
              </Field>
              <Field label="Adjustment reason" required>
                <input className="hd-input text-xs" value={adjustReason} onChange={e => setAdjustReason(e.target.value)} placeholder="Detour / road closure..." />
              </Field>
            </div>
            <div className="flex gap-2">
              <button type="submit" className="hd-btn hd-btn-primary text-xs">Save Adjustment</button>
              <button type="button" className="hd-btn text-xs" onClick={() => setAdjustId(null)}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
