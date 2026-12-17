export interface ServiceZoneLike {
  zoneName: string;
  state: string | null;
  cities: string[];
}

/**
 * Resolves a ServiceZone name from city and state using configured city lists,
 * state mappings, and a safe fallback to matching zoneName tokens when cities/states
 * have not yet been populated on seeded zones.
 */
export function resolveServiceZoneName(
  zones: ServiceZoneLike[],
  cityRaw?: string | null,
  stateRaw?: string | null,
): string | null {
  const cLow = (cityRaw ?? '').trim().toLowerCase();
  const sLow = (stateRaw ?? '').trim().toLowerCase();
  if (cLow) {
    const byCity = zones.find(z =>
      (!sLow || !z.state || z.state.toLowerCase() === sLow)
      && z.cities.some(zc => zc.trim().toLowerCase() === cLow),
    );
    if (byCity) return byCity.zoneName;
  }
  if (sLow) {
    const byState = zones.find(z => (z.state ?? '').trim().toLowerCase() === sLow);
    if (byState) return byState.zoneName;
  }
  if (cLow && cLow.length >= 3) {
    const byZoneNameExact = zones.find(z => z.zoneName.trim().toLowerCase() === cLow);
    if (byZoneNameExact) return byZoneNameExact.zoneName;
    const byZoneNameToken = zones.find(z =>
      z.zoneName
        .toLowerCase()
        .split(/[\s\-\/,]+/)
        .some(tok => tok.length >= 3 && (tok === cLow || cLow.includes(tok))),
    );
    if (byZoneNameToken) return byZoneNameToken.zoneName;
  }
  if (sLow && sLow.length >= 3) {
    const byStateZoneName = zones.find(z => z.zoneName.trim().toLowerCase() === sLow);
    if (byStateZoneName) return byStateZoneName.zoneName;
  }
  return null;
}
