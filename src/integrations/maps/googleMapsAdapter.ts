import { env, integrationFlags } from '@/config/env';
import { roundRupees } from '@/utils/money';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export function calculateHaversineKm(origin: Coordinates, destination: Coordinates): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const deltaLat = toRad(destination.latitude - origin.latitude);
  const deltaLng = toRad(destination.longitude - origin.longitude);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRad(origin.latitude)) *
      Math.cos(toRad(destination.latitude)) *
      Math.sin(deltaLng / 2) ** 2;
  const centralAngle = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return roundRupees(earthRadiusKm * centralAngle);
}

export async function geocodeAddress(fullAddress: string): Promise<{
  latitude: number;
  longitude: number;
  formattedAddress: string;
  source: 'google-maps' | 'zone-fallback';
}> {
  if (integrationFlags.googleMapsConfigured && env.NODE_ENV !== 'test') {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(fullAddress)}&key=${env.GOOGLE_MAPS_API_KEY}`;
    const response = await fetch(url);
    if (response.ok) {
      const data = (await response.json()) as {
        status: string;
        results?: Array<{
          formatted_address: string;
          geometry: { location: { lat: number; lng: number } };
        }>;
      };
      const firstResult = data.results?.[0];
      if (data.status === 'OK' && firstResult) {
        return {
          latitude: firstResult.geometry.location.lat,
          longitude: firstResult.geometry.location.lng,
          formattedAddress: firstResult.formatted_address,
          source: 'google-maps',
        };
      }
    }
  }

  return {
    latitude: 12.9716,
    longitude: 77.6412,
    formattedAddress: fullAddress,
    source: 'zone-fallback',
  };
}

export interface ReverseGeocodedAddress {
  formattedAddress: string;
  street: string;
  area: string;
  city: string;
  state: string;
  pinCode: string;
  buildingHint?: string;
  latitude: number;
  longitude: number;
  source: 'google-maps' | 'osm-nominatim' | 'coordinate-fallback';
}

interface GoogleAddressComponent {
  long_name: string;
  short_name: string;
  types: string[];
}

function findGoogleComponent(
  components: GoogleAddressComponent[],
  candidates: string[]
): string | undefined {
  for (const candidate of candidates) {
    const match = components.find((component) => component.types.includes(candidate));
    if (match?.long_name) return match.long_name;
  }
  return undefined;
}

export async function reverseGeocodeCoordinates(
  coords: Coordinates
): Promise<ReverseGeocodedAddress> {
  if (integrationFlags.googleMapsConfigured && env.NODE_ENV !== 'test') {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${coords.latitude},${coords.longitude}&key=${env.GOOGLE_MAPS_API_KEY}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (response.ok) {
        const data = (await response.json()) as {
          status: string;
          results?: Array<{
            formatted_address: string;
            address_components?: GoogleAddressComponent[];
          }>;
        };
        const firstResult = data.results?.[0];
        if (data.status === 'OK' && firstResult) {
          const components = firstResult.address_components ?? [];
          const streetNumber = findGoogleComponent(components, ['street_number']);
          const route = findGoogleComponent(components, ['route', 'street_address']);
          const buildingHint = findGoogleComponent(components, ['premise', 'subpremise']);
          const area =
            findGoogleComponent(components, [
              'sublocality_level_1',
              'sublocality',
              'neighborhood',
            ]) ?? 'Indiranagar';
          const city =
            findGoogleComponent(components, [
              'locality',
              'administrative_area_level_2',
            ]) ?? 'Bengaluru';
          const state =
            findGoogleComponent(components, ['administrative_area_level_1']) ??
            'Karnataka';
          const pinCode =
            findGoogleComponent(components, ['postal_code']) ?? '560038';
          const street =
            [streetNumber, route].filter(Boolean).join(' ').trim() ||
            buildingHint ||
            area;

          return {
            formattedAddress: firstResult.formatted_address,
            street,
            area,
            city,
            state,
            pinCode,
            ...(buildingHint ? { buildingHint } : {}),
            latitude: coords.latitude,
            longitude: coords.longitude,
            source: 'google-maps',
          };
        }
      }
    } catch {
      // Fall through to Nominatim or deterministic coordinate fallback
    }
  }

  if (env.NODE_ENV !== 'test') {
    try {
      const osmUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.latitude}&lon=${coords.longitude}&addressdetails=1`;
      const response = await fetch(osmUrl, {
        headers: { 'User-Agent': 'ApnaBazaar/1.0 (neighbourhood-grocery-app)' },
        signal: AbortSignal.timeout(2500),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const addr = data.address;
        if (addr && data.display_name) {
          const street =
            [addr.house_number, addr.road].filter(Boolean).join(' ').trim() ||
            addr.neighbourhood ||
            addr.suburb ||
            'Main Road';
          const area =
            addr.suburb ||
            addr.neighbourhood ||
            addr.city_district ||
            addr.town ||
            'Indiranagar';
          const city = addr.city || addr.town || addr.village || addr.county || 'Bengaluru';
          const state = addr.state || 'Karnataka';
          const pinCode = (addr.postcode ?? '560038').replace(/\s+/g, '');
          const buildingHint = addr.building || addr.residential || addr.hotel || addr.amenity;

          return {
            formattedAddress: data.display_name,
            street,
            area,
            city,
            state,
            pinCode,
            ...(buildingHint ? { buildingHint } : {}),
            latitude: coords.latitude,
            longitude: coords.longitude,
            source: 'osm-nominatim',
          };
        }
      }
    } catch {
      // Fall back cleanly when offline or sandboxed
    }
  }

  return {
    formattedAddress: `100 Feet Road, Indiranagar, Bengaluru (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`,
    street: '100 Feet Road',
    area: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pinCode: '560038',
    latitude: coords.latitude,
    longitude: coords.longitude,
    source: 'coordinate-fallback',
  };
}

export async function calculateRouteMetrics(
  origin: Coordinates,
  destination: Coordinates
): Promise<{
  distanceKm: number;
  etaMinutes: number;
  source: 'google-maps' | 'haversine';
}> {
  if (integrationFlags.googleMapsConfigured && env.NODE_ENV !== 'test') {
    const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${origin.latitude},${origin.longitude}&destinations=${destination.latitude},${destination.longitude}&key=${env.GOOGLE_MAPS_API_KEY}`;
    const response = await fetch(url);
    if (response.ok) {
      const data = (await response.json()) as {
        status: string;
        rows?: Array<{
          elements?: Array<{
            status: string;
            distance?: { value: number };
            duration?: { value: number };
          }>;
        }>;
      };
      const element = data.rows?.[0]?.elements?.[0];
      if (data.status === 'OK' && element?.status === 'OK' && element.distance && element.duration) {
        return {
          distanceKm: roundRupees(element.distance.value / 1000),
          etaMinutes: Math.max(4, Math.ceil(element.duration.value / 60)),
          source: 'google-maps',
        };
      }
    }
  }

  const distanceKm = Math.max(0.3, calculateHaversineKm(origin, destination));
  const etaMinutes = Math.max(6, Math.round(distanceKm * 5 + 4));
  return { distanceKm, etaMinutes, source: 'haversine' };
}
