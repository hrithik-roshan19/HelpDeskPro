import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDevicePosition, OsmPinPicker } from '../components/maps/OsmMap.tsx';
import { CustomerCommsPanel } from '../components/CustomerCommsPanel.tsx';
import { RecordSidebar } from '../components/RecordSidebar.tsx';
import { EntityServiceHistoryPanel } from './FieldServiceReportViews.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { Field, FormLabel, formatInr } from '../components/ui/Primitives.tsx';

type CustomerRow = {
  id: string;
  erpnextId: string | null;
  name: string;
  customerGroup: string | null;
  gstin: string | null;
  status: string;
  defaultAddressText: string | null;
  lastSyncedAt: string | null;
  _count?: { contacts: number; sites: number; assets: number; contracts: number; tickets: number };
};

type CustomerAddressRow = {
  id: string;
  erpnextAddressId: string;
  addressTitle: string | null;
  addressType: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string | null;
  formattedAddress: string | null;
  isPrimary: boolean;
  isShipping: boolean;
};

type CustomerDetail = CustomerRow & {
  addresses?: CustomerAddressRow[];
  contacts: Array<{ id: string; name: string; phone: string; whatsapp: string | null; designation: string | null; isPrimary: boolean; isErpnextSynced: boolean }>;
  sites: Array<{ id: string; siteCode: string; siteName: string; city: string; zone: string; status: string }>;
  assets: Array<{ id: string; assetCode: string; label: string; category: string; serialNumber: string | null; warrantyStatus: string | null }>;
  contracts: Array<{ id: string; contractCode: string; kind: string; title: string | null; endDate: string | null; status: string | null }>;
  tickets: Array<{ id: string; localId: string; ticketNumber: string | null; summary: string | null; localStatus: string | null; priority: string | null }>;
};

export function CustomersView() {
  const { branchId, reqCtx } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'contacts' | 'sites' | 'assets' | 'amc' | 'tickets' | 'comms' | 'history'>('contacts');

  const listQuery = useQuery({
    queryKey: [branchId, 'stageb-customers', search, statusFilter],
    queryFn: () =>
      apiFetch<{ items: CustomerRow[]; total: number; erpnextOwned: boolean }>(
        reqCtx,
        `/api/customers?q=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}&sortDir=asc`,
      ),
  });

  const detailQuery = useQuery({
    queryKey: [branchId, 'stageb-customer-detail', selectedId],
    queryFn: () => apiFetch<{ customer: CustomerDetail }>(reqCtx, `/api/customers/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const customers = listQuery.data?.items ?? [];
  const detail = detailQuery.data?.customer;

  return (
    <div className="space-y-4">
      <div className="hd-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Customers (ERPNext-Owned Master)</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Read-only in HelpDesk Pro. Synchronized from simulated ERPNext master records; local creation/editing is disabled.
            </p>
          </div>
          <span className="rounded-full bg-[var(--bg-info)] px-3 py-1 text-xs font-medium text-[var(--text-info)]">
            ERPNext Authority | Read-Only
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            className="hd-input max-w-xs"
            placeholder="Search name, ERPNext ID, GSTIN..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label="Search customers"
          />
          <select
            className="hd-select max-w-[160px]"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            aria-label="Filter customer status"
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Blocked">Blocked</option>
          </select>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-3">ERPNext ID</th>
                <th className="py-2 pr-3">Customer Name</th>
                <th className="py-2 pr-3">Group</th>
                <th className="py-2 pr-3">GSTIN</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Sites / Assets / AMCs</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {listQuery.isLoading && (
                <tr><td colSpan={7} className="py-4 text-center text-[var(--text-secondary)]">Loading customers...</td></tr>
              )}
              {!listQuery.isLoading && customers.length === 0 && (
                <tr><td colSpan={7} className="py-4 text-center text-[var(--text-secondary)]">No customers found.</td></tr>
              )}
              {customers.map(c => (
                <tr key={c.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 mono">{c.erpnextId ?? '-'}</td>
                  <td className="py-2 pr-3 font-medium">{c.name}</td>
                  <td className="py-2 pr-3">{c.customerGroup ?? '-'}</td>
                  <td className="py-2 pr-3 mono">{c.gstin ?? '-'}</td>
                  <td className="py-2 pr-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      c.status === 'Blocked'
                        ? 'bg-[var(--bg-danger)] text-[var(--text-danger)]'
                        : 'bg-[var(--bg-success)] text-[var(--text-success)]'
                    }`}>
                      {c.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    {c._count ? `${c._count.sites} sites | ${c._count.assets} assets | ${c._count.contracts} AMCs` : '-'}
                  </td>
                  <td className="py-2">
                    <button type="button" className="hd-btn text-xs" onClick={() => setSelectedId(c.id)}>
                      View Profile
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <div className="hd-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-3">
            <div>
              <h3 className="text-base font-semibold">{detail.name}</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                <span className="mono">{detail.erpnextId}</span> | GSTIN: <span className="mono">{detail.gstin ?? 'N/A'}</span> | {detail.defaultAddressText ?? 'No billing address'}
              </p>
            </div>
            <button type="button" className="hd-btn text-xs" onClick={() => setSelectedId(null)}>Close Detail</button>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5 border-b border-[var(--border)] pb-2">
            {([
              ['contacts', `Details & Contacts (${detail.contacts.length})`],
              ['sites', `Sites (${detail.sites.length})`],
              ['assets', `Assets (${detail.assets.length})`],
              ['amc', `AMC Contracts (${detail.contracts.length})`],
              ['tickets', `Tickets (${detail.tickets.length})`],
              ['comms', 'Communications & Email'],
              ['history', 'Service History'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`hd-btn text-xs ${detailTab === key ? 'hd-btn-primary' : ''}`}
                onClick={() => setDetailTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {detailTab === 'history' ? (
            <div className="mt-3">
              <EntityServiceHistoryPanel kind="customer" entityId={detail.id} />
            </div>
          ) : detailTab === 'comms' ? (
            <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_320px]">
              <CustomerCommsPanel
                customerId={detail.id}
                customerName={detail.name}
                primaryContactName={detail.contacts.find(c => c.isPrimary)?.name ?? detail.contacts[0]?.name}
                primaryContactPhone={detail.contacts.find(c => c.isPrimary)?.phone ?? detail.contacts[0]?.phone}
              />
              <RecordSidebar recordKey="customer" recordId={detail.id} />
            </div>
          ) : detailTab === 'tickets' ? (
            <div className="mt-3 space-y-1 text-xs">
              {detail.tickets.length === 0 && <div className="text-[var(--text-secondary)]">No tickets recorded.</div>}
              {detail.tickets.map(t => (
                <div key={t.id} className="flex items-center justify-between rounded bg-[var(--bg-secondary)] px-3 py-1.5">
                  <span><span className="mono font-medium">{t.ticketNumber ?? t.localId}</span> {t.summary ?? '-'}</span>
                  <span className="text-[var(--text-secondary)]">{t.priority ?? 'P3'} | {t.localStatus ?? 'New'}</span>
                </div>
              ))}
            </div>
          ) : (
          <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
              <div className="font-semibold mb-1">Contacts ({detail.contacts.length})</div>
              {detail.contacts.map(ct => (
                <div key={ct.id} className="py-0.5">
                  {ct.name} ({ct.phone}) {ct.isPrimary && <span className="text-[var(--text-info)] font-medium">[Primary]</span>}
                </div>
              ))}
            </div>
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
              <div className="font-semibold mb-1">Sites ({detail.sites.length})</div>
              {detail.sites.map(s => (
                <div key={s.id} className="py-0.5"><span className="mono">{s.siteCode}</span> {s.siteName} ({s.zone})</div>
              ))}
              {detail.addresses && detail.addresses.length > 0 && (
                <div className="mt-2 border-t border-[var(--border)] pt-2">
                  <div className="font-semibold mb-1">ERPNext Addresses ({detail.addresses.length})</div>
                  {detail.addresses.map(a => (
                    <div key={a.id} className="py-1 border-b border-[var(--border)] last:border-b-0">
                      <div className="font-medium">
                        {a.addressTitle ?? a.erpnextAddressId}{' '}
                        <span className="text-[10px] text-[var(--text-secondary)]">
                          [{a.addressType}{a.isPrimary ? ' | Primary' : ''}{a.isShipping ? ' | Shipping' : ''}]
                        </span>
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        {a.formattedAddress || [a.addressLine1, a.addressLine2, a.city, a.state, a.pincode].filter(Boolean).join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
              <div className="font-semibold mb-1">Assets ({detail.assets.length})</div>
              {detail.assets.map(a => (
                <div key={a.id} className="py-0.5"><span className="mono">{a.assetCode}</span> {a.label}</div>
              ))}
            </div>
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
              <div className="font-semibold mb-1">AMC Contracts ({detail.contracts.length})</div>
              {detail.contracts.map(m => (
                <div key={m.id} className="py-0.5"><span className="mono">{m.contractCode}</span> {m.kind}</div>
              ))}
            </div>
          </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ContactsView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [customerId, setCustomerId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [designation, setDesignation] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);

  const customersQuery = useQuery({
    queryKey: [branchId, 'stageb-customers-min'],
    queryFn: () => apiFetch<{ items: CustomerRow[] }>(reqCtx, '/api/customers?pageSize=100'),
  });
  const contactsQuery = useQuery({
    queryKey: [branchId, 'stageb-contacts'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string; phone: string; whatsapp: string | null; designation: string | null; isPrimary: boolean; isErpnextSynced: boolean; customer: { name: string }; site: { siteCode: string } | null }> }>(reqCtx, '/api/contacts'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, '/api/contacts', {
        method: 'POST',
        body: JSON.stringify({ customerId, name, phone, whatsapp: whatsapp || undefined, designation: designation || undefined, isPrimary }),
      }),
    onSuccess: () => {
      notify('Contact saved', 'ok');
      setName(''); setPhone(''); setWhatsapp(''); setDesignation(''); setIsPrimary(false);
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-contacts'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="hd-card p-4 overflow-x-auto">
        <h2 className="text-base font-semibold mb-3">Contacts Directory</h2>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
              <th className="py-2 pr-3">Name</th>
              <th className="py-2 pr-3">Customer</th>
              <th className="py-2 pr-3">Mobile / WhatsApp</th>
              <th className="py-2 pr-3">Source</th>
              <th className="py-2">Primary</th>
            </tr>
          </thead>
          <tbody>
            {(contactsQuery.data?.items ?? []).map(c => (
              <tr key={c.id} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 pr-3 font-medium">{c.name}<div className="text-[11px] text-[var(--text-secondary)]">{c.designation ?? '-'}</div></td>
                <td className="py-2 pr-3">{c.customer?.name}</td>
                <td className="py-2 pr-3 mono">{c.phone} / {c.whatsapp ?? c.phone}</td>
                <td className="py-2 pr-3">{c.isErpnextSynced ? 'ERPNext Synced' : 'Local Contact'}</td>
                <td className="py-2">{c.isPrimary ? <span className="rounded-full bg-[var(--bg-info)] px-2 py-0.5 text-[11px] text-[var(--text-info)]">Primary</span> : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form
        className="hd-card p-4 space-y-3"
        onSubmit={e => { e.preventDefault(); createMutation.mutate(); }}
      >
        <h3 className="text-sm font-semibold">Add Local Site Contact</h3>
        <div>
          <FormLabel required htmlFor="contact-customer">Customer</FormLabel>
          <select id="contact-customer" className="hd-select" required value={customerId} onChange={e => setCustomerId(e.target.value)}>
            <option value="">Select Customer...</option>
            {(customersQuery.data?.items ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <FormLabel required htmlFor="contact-full">Full Name</FormLabel>
          <input id="contact-full" className="hd-input" required value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div>
          <FormLabel required htmlFor="contact-10-digit">10-Digit Mobile</FormLabel>
          <input id="contact-10-digit" className="hd-input" required pattern="[6-9][0-9]{9}" placeholder="9876543210" value={phone} onChange={e => setPhone(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">WhatsApp (defaults to mobile)</label>
          <input className="hd-input" value={whatsapp} onChange={e => setWhatsapp(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Designation</label>
          <input className="hd-input" value={designation} onChange={e => setDesignation(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={isPrimary} onChange={e => setIsPrimary(e.target.checked)} />
          Set as Primary Contact for Customer
        </label>
        <button type="submit" className="hd-btn hd-btn-primary w-full" disabled={createMutation.isPending}>
          {createMutation.isPending ? 'Saving...' : 'Save Contact'}
        </button>
      </form>
    </div>
  );
}

type ZoneOption = {
  id: string;
  zoneName: string;
  state?: string | null;
  cities?: string[];
  isActive: boolean;
};

function zoneForPlace(zones: ZoneOption[], state: string, city: string): ZoneOption | null {
  const c = city.trim().toLowerCase();
  if (!c) return null;
  const s = state.trim().toLowerCase();
  const hasCity = (z: ZoneOption) => z.isActive && (z.cities ?? []).some(l => l.toLowerCase() === c);
  return (
    zones.find(z => hasCity(z) && (z.state ?? '').trim().toLowerCase() === s)
    ?? zones.find(z => hasCity(z) && !z.state)
    ?? null
  );
}

function GroupedZoneSelect(props: {
  zones: ZoneOption[];
  value: string;
  state?: string;
  onChange: (v: string) => void;
  ariaLabel?: string;
}) {
  const activeZones = props.zones.filter(z => z.isActive || z.zoneName === props.value);
  const groups = new Map<string, ZoneOption[]>();
  const ACROSS = 'Across states';
  for (const z of activeZones) {
    const g = z.state?.trim() || ACROSS;
    groups.set(g, [...(groups.get(g) ?? []), z]);
  }
  const siteState = (props.state ?? '').trim();
  const order = [...groups.keys()].sort((a, b) => {
    const rank = (g: string) => (siteState && g.toLowerCase() === siteState.toLowerCase() ? 0 : g === ACROSS ? 1 : 2);
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  return (
    <select
      className="hd-select"
      value={props.value}
      onChange={e => props.onChange(e.target.value)}
      aria-label={props.ariaLabel ?? 'Service Zone'}
    >
      <option value="">Select Zone...</option>
      {order.map(g => (
        <optgroup key={g} label={siteState && g.toLowerCase() === siteState.toLowerCase() ? `${g} (this site)` : g}>
          {groups.get(g)!.map(z => (
            <option key={z.id} value={z.zoneName}>
              {z.zoneName}{!z.isActive ? ' (off)' : ''}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function SitesView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [customerId, setCustomerId] = useState('');
  const [siteName, setSiteName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('Uttarakhand');
  const [zipCode, setZipCode] = useState('');
  const [zone, setZone] = useState('Dehradun');
  const [autoZone, setAutoZone] = useState(true);
  const [latitude, setLatitude] = useState('30.3165');
  const [longitude, setLongitude] = useState('78.0322');
  const [geofenceM, setGeofenceM] = useState('200');

  const customersQuery = useQuery({
    queryKey: [branchId, 'stageb-customers-min'],
    queryFn: () => apiFetch<{ items: CustomerRow[] }>(reqCtx, '/api/customers?pageSize=100'),
  });
  const zonesQuery = useQuery({
    queryKey: [branchId, 'stageb-zones'],
    queryFn: () => apiFetch<{ items: ZoneOption[] }>(reqCtx, '/api/service-zones'),
  });
  const sitesQuery = useQuery({
    queryKey: [branchId, 'stageb-sites'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; siteCode: string; siteName: string; city: string; zipCode: string; zone: string; addressType?: string | null; latitude: string | null; longitude: string | null; geofenceM: number; status: string; customer: { name: string } }> }>(reqCtx, '/api/sites'),
  });

  useEffect(() => {
    const zones = zonesQuery.data?.items ?? [];
    if (!zones.length || (!autoZone && zone)) return;
    const match = zoneForPlace(zones, state, city);
    if (match) {
      setZone(match.zoneName);
      setAutoZone(true);
    }
  }, [city, state, zonesQuery.data, autoZone, zone]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, '/api/sites', {
        method: 'POST',
        body: JSON.stringify({
          customerId, siteName, address, city, state, zipCode, zone,
          latitude: latitude ? Number(latitude) : null,
          longitude: longitude ? Number(longitude) : null,
          geofenceM: Number(geofenceM) || 200,
        }),
      }),
    onSuccess: () => {
      notify('Site created with auto SITE-#### code', 'ok');
      setSiteName(''); setAddress(''); setCity(''); setZipCode('');
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-sites'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <div className="hd-card p-4 overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold">Sites &amp; Geofence Registry</h2>
          <span className="text-[11px] text-[var(--text-secondary)]">OpenStreetMap pin picker &amp; coordinate geofence</span>
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
              <th className="py-2 pr-3">Code</th>
              <th className="py-2 pr-3">Site Name</th>
              <th className="py-2 pr-3">Customer</th>
              <th className="py-2 pr-3">Zone / PIN</th>
              <th className="py-2">Geofence</th>
            </tr>
          </thead>
          <tbody>
            {(sitesQuery.data?.items ?? []).map(s => (
              <tr key={s.id} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 pr-3 mono font-medium">{s.siteCode}</td>
                <td className="py-2 pr-3">
                  <div>{s.siteName}</div>
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                    <span>{s.city}</span>
                    {s.addressType === 'Billing' && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                        Billing Address
                      </span>
                    )}
                    {(s.addressType === 'Shipping' || s.addressType === 'Site') && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
                        {s.addressType}
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-2 pr-3">{s.customer?.name}</td>
                <td className="py-2 pr-3">{s.zone} | <span className="mono">{s.zipCode}</span></td>
                <td className="py-2 text-xs">
                  {s.latitude != null && s.longitude != null ? (
                    <span className="mono">{s.geofenceM}m ({s.latitude}, {s.longitude})</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                      Location not configured ({s.geofenceM}m geofence)
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="hd-card p-4 space-y-2.5" onSubmit={e => { e.preventDefault(); createMutation.mutate(); }}>
        <h3 className="text-sm font-semibold">New Site (Auto SITE-####)</h3>
        <Field label="Customer" required>
          <select className="hd-select" value={customerId} onChange={e => setCustomerId(e.target.value)} aria-label="Site Customer">
            <option value="">Select Customer...</option>
            {(customersQuery.data?.items ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Site Name" required>
          <input className="hd-input" placeholder="Site Name" value={siteName} onChange={e => setSiteName(e.target.value)} />
        </Field>
        <Field label="Street Address" required>
          <input className="hd-input" placeholder="Street Address" value={address} onChange={e => setAddress(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="City" required>
            <input className="hd-input" placeholder="City" value={city} onChange={e => setCity(e.target.value)} />
          </Field>
          <Field label="State" required>
            <input className="hd-input" placeholder="State" value={state} onChange={e => setState(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="6-digit PIN" required>
            <input className="hd-input" pattern="\d{6}" placeholder="6-digit PIN" value={zipCode} onChange={e => setZipCode(e.target.value)} />
          </Field>
          <Field label="Service zone" required>
            <GroupedZoneSelect
              zones={zonesQuery.data?.items ?? []}
              value={zone}
              state={state}
              onChange={v => {
                setAutoZone(false);
                setZone(v);
              }}
              ariaLabel="Service Zone"
            />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <input className="hd-input mono" aria-label="Site Latitude" placeholder="Lat" value={latitude} onChange={e => setLatitude(e.target.value)} />
          <input className="hd-input mono" aria-label="Site Longitude" placeholder="Lng" value={longitude} onChange={e => setLongitude(e.target.value)} />
          <input className="hd-input mono" aria-label="Site Geofence Radius (m)" type="number" min={10} placeholder="200m" value={geofenceM} onChange={e => setGeofenceM(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
            <span>Click map or drag pin ({geofenceM || 200}m geofence)</span>
            <button
              type="button"
              className="text-[#0f6e56] font-medium hover:underline"
              onClick={async () => {
                try {
                  const fix = await getDevicePosition();
                  setLatitude(String(fix.lat));
                  setLongitude(String(fix.lng));
                  notify(`GPS captured (±${fix.accuracyM}m)`, 'ok');
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Could not read GPS', 'err');
                }
              }}
            >
              Use My GPS
            </button>
          </div>
          <OsmPinPicker
            value={
              latitude !== '' && longitude !== '' && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))
                ? { lat: Number(latitude), lng: Number(longitude) }
                : null
            }
            onChange={pt => {
              setLatitude(String(pt.lat));
              setLongitude(String(pt.lng));
            }}
            geofenceM={Number(geofenceM) || 200}
            height={190}
            ariaLabel="Pick site latitude and longitude on OpenStreetMap"
          />
        </div>
        <button type="submit" className="hd-btn hd-btn-primary w-full" disabled={createMutation.isPending}>
          {createMutation.isPending ? 'Creating...' : 'Create Site'}
        </button>
      </form>
    </div>
  );
}

export function AssetsView() {
  const { branchId, reqCtx, can, notify } = useAuth();
  const qc = useQueryClient();
  const [customerId, setCustomerId] = useState('');
  const [siteId, setSiteId] = useState('');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('CCTV');
  const [brand, setBrand] = useState('Hikvision');
  const [serialNumber, setSerialNumber] = useState('');
  const [warrantyExpiry, setWarrantyExpiry] = useState('2027-12-31');
  const [qrPreview, setQrPreview] = useState<{ assetCode: string; qrCode: string; label: string; svg: string } | null>(null);

  // Quick Site (3214c08) inline state inside Asset form
  const [showQuickSite, setShowQuickSite] = useState(false);
  const [qsName, setQsName] = useState('');
  const [qsAddress, setQsAddress] = useState('');
  const [qsCity, setQsCity] = useState('');
  const [qsState, setQsState] = useState('Uttarakhand');
  const [qsPin, setQsPin] = useState('');
  const [qsZone, setQsZone] = useState('');
  const [qsAutoZone, setQsAutoZone] = useState(true);
  const [qsLat, setQsLat] = useState('');
  const [qsLng, setQsLng] = useState('');
  const [qsShowMap, setQsShowMap] = useState(false);

  const customersQuery = useQuery({
    queryKey: [branchId, 'stageb-customers-min'],
    queryFn: () => apiFetch<{ items: CustomerRow[] }>(reqCtx, '/api/customers?pageSize=100'),
  });
  const zonesQuery = useQuery({
    queryKey: [branchId, 'stageb-zones'],
    queryFn: () => apiFetch<{ items: ZoneOption[] }>(reqCtx, '/api/service-zones'),
  });
  const sitesQuery = useQuery({
    queryKey: [branchId, 'stageb-sites-for-cust', customerId],
    queryFn: () => apiFetch<{ items: Array<{ id: string; siteCode: string; siteName: string }> }>(reqCtx, `/api/sites?customerId=${customerId}`),
    enabled: Boolean(customerId),
  });
  const assetsQuery = useQuery({
    queryKey: [branchId, 'stageb-assets'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; assetCode: string; qrCode: string; label: string; category: string; brand: string | null; serialNumber: string | null; warrantyStatus: string | null; parentAsset: { assetCode: string } | null; site: { siteName: string } }> }>(reqCtx, '/api/assets'),
  });

  useEffect(() => {
    if (customerId && sitesQuery.isSuccess && (sitesQuery.data?.items ?? []).length === 0 && can('masters:write')) {
      setShowQuickSite(true);
    }
  }, [customerId, sitesQuery.isSuccess, sitesQuery.data, can]);

  useEffect(() => {
    const zones = zonesQuery.data?.items ?? [];
    if (!zones.length || (!qsAutoZone && qsZone)) return;
    const match = zoneForPlace(zones, qsState, qsCity);
    if (match) {
      setQsZone(match.zoneName);
      setQsAutoZone(true);
    } else if (!qsZone && zones[0]) {
      setQsZone(zones[0].zoneName);
    }
  }, [qsCity, qsState, zonesQuery.data, qsAutoZone, qsZone]);

  const quickSiteMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ site: { id: string; siteCode: string; siteName: string } }>(reqCtx, '/api/sites', {
        method: 'POST',
        body: JSON.stringify({
          customerId,
          siteName: qsName,
          address: qsAddress,
          city: qsCity,
          state: qsState,
          zipCode: qsPin,
          zone: qsZone || 'Dehradun',
          latitude: qsLat ? Number(qsLat) : null,
          longitude: qsLng ? Number(qsLng) : null,
          geofenceM: 200,
        }),
      }),
    onSuccess: async res => {
      notify(`Site ${res.site.siteCode} created and selected`, 'ok');
      setShowQuickSite(false);
      setQsName('');
      setQsAddress('');
      setQsCity('');
      setQsPin('');
      setQsLat('');
      setQsLng('');
      setQsShowMap(false);
      await qc.invalidateQueries({ queryKey: [branchId, 'stageb-sites-for-cust', customerId] });
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-sites'] });
      setSiteId(res.site.id);
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, '/api/assets', {
        method: 'POST',
        body: JSON.stringify({ customerId, siteId, label, category, brand: brand || null, serialNumber: serialNumber || null, warrantyExpiry: warrantyExpiry || null }),
      }),
    onSuccess: () => {
      notify('Asset created with AST-##### and QR ID', 'ok');
      setLabel(''); setSerialNumber('');
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-assets'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const loadQr = async (id: string) => {
    try {
      const data = await apiFetch<{ assetCode: string; qrCode: string; label: string; svg: string }>(reqCtx, `/api/assets/${id}/qr`);
      setQrPreview(data);
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="hd-card p-4 overflow-x-auto">
          <h2 className="text-base font-semibold mb-3">Asset Register & Hierarchy</h2>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-3">Asset Code</th>
                <th className="py-2 pr-3">Label / Brand / SN</th>
                <th className="py-2 pr-3">Site</th>
                <th className="py-2 pr-3">Warranty</th>
                <th className="py-2">QR Label</th>
              </tr>
            </thead>
            <tbody>
              {(assetsQuery.data?.items ?? []).map(a => (
                <tr key={a.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 mono font-medium">{a.assetCode}{a.parentAsset && <div className="text-[11px] text-[var(--text-secondary)]">↳ {a.parentAsset.assetCode}</div>}</td>
                  <td className="py-2 pr-3">{a.label}<div className="text-[11px] text-[var(--text-secondary)]">{a.brand ?? '-'} | {a.serialNumber ?? 'No SN'}</div></td>
                  <td className="py-2 pr-3">{a.site?.siteName}</td>
                  <td className="py-2 pr-3">{a.warrantyStatus ?? 'No Warranty'}</td>
                  <td className="py-2">
                    <button type="button" className="hd-btn text-xs" onClick={() => loadQr(a.id)}>Show QR</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form className="hd-card p-4 space-y-2.5" onSubmit={e => { e.preventDefault(); createMutation.mutate(); }}>
          <h3 className="text-sm font-semibold">Register Asset (Auto AST-#####)</h3>
          <Field label="Customer" required>
            <select
              className="hd-select"
              value={customerId}
              onChange={e => {
                setCustomerId(e.target.value);
                setSiteId('');
                setShowQuickSite(false);
              }}
            >
              <option value="">Select Customer...</option>
              {(customersQuery.data?.items ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <FormLabel required htmlFor="asset-site-select" className="mb-0">Site</FormLabel>
              {customerId && can('masters:write') && (
                <button
                  type="button"
                  className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                  onClick={() => setShowQuickSite(v => !v)}
                >
                  {showQuickSite ? 'Hide Quick Site' : '+ New Site'}
                </button>
              )}
            </div>
            <select
              id="asset-site-select"
              required
              aria-required="true"
              className="hd-select"
              value={siteId}
              onChange={e => setSiteId(e.target.value)}
              disabled={!customerId}
            >
              <option value="">Select Site...</option>
              {(sitesQuery.data?.items ?? []).map(s => <option key={s.id} value={s.id}>{s.siteCode} - {s.siteName}</option>)}
            </select>
          </div>

          {showQuickSite && customerId && (
            <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--bg-secondary)] p-3 space-y-2">
              <div className="text-xs font-semibold text-[var(--accent-dark)]">Quick Site (for selected customer)</div>
              <div>
                <FormLabel required htmlFor="qs-site-name">Site Name</FormLabel>
                <input id="qs-site-name" className="hd-input text-xs" placeholder="e.g. Main Plant" value={qsName} onChange={e => setQsName(e.target.value)} />
              </div>
              <div>
                <FormLabel required htmlFor="qs-address">Street Address</FormLabel>
                <input id="qs-address" className="hd-input text-xs" placeholder="Street Address" value={qsAddress} onChange={e => setQsAddress(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <FormLabel required htmlFor="qs-city">City</FormLabel>
                  <input id="qs-city" className="hd-input text-xs" placeholder="City" value={qsCity} onChange={e => setQsCity(e.target.value)} />
                </div>
                <div>
                  <FormLabel required htmlFor="qs-state">State</FormLabel>
                  <input id="qs-state" className="hd-input text-xs" placeholder="State" value={qsState} onChange={e => setQsState(e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <FormLabel required htmlFor="qs-pin">6-digit PIN</FormLabel>
                  <input id="qs-pin" className="hd-input text-xs" placeholder="248001" value={qsPin} onChange={e => setQsPin(e.target.value)} />
                </div>
                <div>
                  <FormLabel required>Service Zone</FormLabel>
                  <GroupedZoneSelect
                    zones={zonesQuery.data?.items ?? []}
                    value={qsZone}
                    state={qsState}
                    onChange={v => {
                      setQsAutoZone(false);
                      setQsZone(v);
                    }}
                    ariaLabel="Quick Site Zone"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">
                    Coords: {qsLat && qsLng ? `${qsLat}, ${qsLng}` : 'Optional'}
                  </span>
                  <button
                    type="button"
                    className="text-[#0f6e56] font-medium hover:underline"
                    onClick={() => setQsShowMap(v => !v)}
                  >
                    {qsShowMap ? 'Hide Map Picker' : 'Pick Location on Map'}
                  </button>
                </div>
                {qsShowMap && (
                  <OsmPinPicker
                    value={
                      qsLat && qsLng && Number.isFinite(Number(qsLat)) && Number.isFinite(Number(qsLng))
                        ? { lat: Number(qsLat), lng: Number(qsLng) }
                        : null
                    }
                    onChange={pt => {
                      setQsLat(String(pt.lat));
                      setQsLng(String(pt.lng));
                    }}
                    geofenceM={200}
                    height={160}
                    ariaLabel="Pick Quick Site location on OpenStreetMap"
                  />
                )}
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  className="hd-btn hd-btn-primary text-xs"
                  disabled={quickSiteMutation.isPending}
                  onClick={() => quickSiteMutation.mutate()}
                >
                  {quickSiteMutation.isPending ? 'Saving...' : 'Save Quick Site'}
                </button>
                <button type="button" className="hd-btn text-xs" onClick={() => setShowQuickSite(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          <Field label="Asset Label" required>
            <input className="hd-input" placeholder="Asset Label" value={label} onChange={e => setLabel(e.target.value)} />
          </Field>
          <Field label="Asset category" required>
            <select className="hd-select" value={category} onChange={e => setCategory(e.target.value)}>
              {['CCTV', 'Fire Alarm', 'Network', 'Access Control', 'PA', 'AV', 'Server/IT', 'Other'].map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <input className="hd-input" placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} />
            <input className="hd-input" placeholder="Serial No" value={serialNumber} onChange={e => setSerialNumber(e.target.value)} />
          </div>
          <input className="hd-input" type="date" value={warrantyExpiry} onChange={e => setWarrantyExpiry(e.target.value)} aria-label="Warranty Expiry" />
          <button type="submit" className="hd-btn hd-btn-primary w-full" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Saving...' : 'Create Asset'}
          </button>
        </form>
      </div>

      {qrPreview && (
        <div className="hd-card p-4 flex flex-wrap items-center gap-4">
          <div className="rounded-lg border border-[var(--border)] bg-white p-2" dangerouslySetInnerHTML={{ __html: qrPreview.svg }} />
          <div className="space-y-1 text-xs">
            <div className="text-sm font-semibold">{qrPreview.label}</div>
            <div className="mono">Asset Code: {qrPreview.assetCode}</div>
            <div className="mono">QR ID: {qrPreview.qrCode}</div>
            <div className="flex gap-2 pt-2">
              <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => window.print()}>Print Label</button>
              <button type="button" className="hd-btn text-xs" onClick={() => setQrPreview(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AmcContractsView() {
  const { branchId, reqCtx } = useAuth();
  const amcQuery = useQuery({
    queryKey: [branchId, 'stageb-amc-contracts'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; contractCode: string; kind: string; title: string | null; value: string | null; startDate: string | null; endDate: string | null; daysLeft: number | null; status: string | null; customer: { name: string } | null; amcContractSites: Array<{ site: { siteCode: string } }>; amcContractCategories: Array<{ category: string }> }> }>(reqCtx, '/api/amc-contracts'),
  });

  return (
    <div className="hd-card p-4 overflow-x-auto">
      <h2 className="text-base font-semibold mb-3">AMC Contracts</h2>
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
            <th className="py-2 pr-3">Contract #</th>
            <th className="py-2 pr-3">Customer / Title</th>
            <th className="py-2 pr-3">Type</th>
            <th className="py-2 pr-3">Value (INR)</th>
            <th className="py-2 pr-3">Sites & Categories</th>
            <th className="py-2">Renewal</th>
          </tr>
        </thead>
        <tbody>
          {(amcQuery.data?.items ?? []).map(a => (
            <tr key={a.id} className="border-b border-[var(--border)] last:border-0">
              <td className="py-2 pr-3 mono font-medium">{a.contractCode}</td>
              <td className="py-2 pr-3 font-medium">{a.customer?.name}<div className="text-[11px] text-[var(--text-secondary)]">{a.title}</div></td>
              <td className="py-2 pr-3">{a.kind}</td>
              <td className="py-2 pr-3 mono">{formatInr(a.value)}</td>
              <td className="py-2 pr-3">
                {a.amcContractSites.map(s => s.site.siteCode).join(', ')} | {a.amcContractCategories.map(c => c.category).join(', ')}
              </td>
              <td className="py-2">{a.daysLeft !== null ? `${a.daysLeft} days left` : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
