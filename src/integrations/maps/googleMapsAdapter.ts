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

export interface PinCodeLookupResult {
  pinCode: string;
  found: boolean;
  area: string;
  areaSuggestions: string[];
  city: string;
  state: string;
  latitude?: number;
  longitude?: number;
  source: 'india-post' | 'google-maps' | 'pincode-directory' | 'not-found';
}

const PINCODE_FALLBACK_DIRECTORY: Record<
  string,
  { area: string; areaSuggestions: string[]; city: string; state: string; lat?: number; lng?: number }
> = {
  '560038': {
    area: 'Indiranagar',
    areaSuggestions: ['Indiranagar', 'HAL 2nd Stage', 'Doopanahalli'],
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9784,
    lng: 77.6408,
  },
  '560008': {
    area: 'Halasuru',
    areaSuggestions: ['Halasuru', 'Ulsoor', 'Domlur'],
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9817,
    lng: 77.6285,
  },
  '560075': {
    area: 'New Thippasandra',
    areaSuggestions: ['New Thippasandra', 'Jeevanbhimanagar', 'HAL 3rd Stage'],
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9718,
    lng: 77.6552,
  },
  '560034': {
    area: 'Koramangala',
    areaSuggestions: ['Koramangala 4th Block', 'Koramangala 3rd Block', 'Agara'],
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9352,
    lng: 77.6245,
  },
  '560001': {
    area: 'MG Road',
    areaSuggestions: ['MG Road', 'Shivaji Nagar', 'Vidhana Soudha'],
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9762,
    lng: 77.6033,
  },
  '560102': {
    area: 'HSR Layout',
    areaSuggestions: ['HSR Layout', 'Agara', 'Sector 2 HSR'],
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9121,
    lng: 77.6446,
  },
  '560095': {
    area: 'Koramangala 6th Block',
    areaSuggestions: ['Koramangala 6th Block', 'Koramangala 5th Block', 'Ejipura'],
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9389,
    lng: 77.6263,
  },
  '400001': {
    area: 'Fort',
    areaSuggestions: ['Fort', 'Colaba', 'Nariman Point'],
    city: 'Mumbai',
    state: 'Maharashtra',
    lat: 18.9322,
    lng: 72.8347,
  },
  '400050': {
    area: 'Bandra West',
    areaSuggestions: ['Bandra West', 'Pali Hill'],
    city: 'Mumbai',
    state: 'Maharashtra',
    lat: 19.0596,
    lng: 72.8295,
  },
  '110001': {
    area: 'Connaught Place',
    areaSuggestions: ['Connaught Place', 'Barakhamba', 'Janpath'],
    city: 'New Delhi',
    state: 'Delhi',
    lat: 28.6315,
    lng: 77.2167,
  },
  '500081': {
    area: 'Madhapur',
    areaSuggestions: ['Madhapur', 'HITEC City', 'Jubilee Enclave'],
    city: 'Hyderabad',
    state: 'Telangana',
    lat: 17.4486,
    lng: 78.3908,
  },
  '411001': {
    area: 'Pune Camp',
    areaSuggestions: ['Pune Camp', 'Koregaon Park'],
    city: 'Pune',
    state: 'Maharashtra',
    lat: 18.5196,
    lng: 73.8794,
  },
  '600001': {
    area: 'Parrys',
    areaSuggestions: ['Parrys', 'George Town'],
    city: 'Chennai',
    state: 'Tamil Nadu',
    lat: 13.0902,
    lng: 80.2865,
  },
  '700001': {
    area: 'BBD Bagh',
    areaSuggestions: ['BBD Bagh', 'Dalhousie'],
    city: 'Kolkata',
    state: 'West Bengal',
    lat: 22.5726,
    lng: 88.3524,
  },
};

const METRO_PIN_PREFIX_DIRECTORY: Record<string, { city: string; state: string }> = {
  '560': { city: 'Bengaluru', state: 'Karnataka' },
  '400': { city: 'Mumbai', state: 'Maharashtra' },
  '411': { city: 'Pune', state: 'Maharashtra' },
  '110': { city: 'New Delhi', state: 'Delhi' },
  '122': { city: 'Gurugram', state: 'Haryana' },
  '201': { city: 'Noida', state: 'Uttar Pradesh' },
  '500': { city: 'Hyderabad', state: 'Telangana' },
  '600': { city: 'Chennai', state: 'Tamil Nadu' },
  '700': { city: 'Kolkata', state: 'West Bengal' },
  '380': { city: 'Ahmedabad', state: 'Gujarat' },
  '302': { city: 'Jaipur', state: 'Rajasthan' },
};

export async function lookupIndianPinCode(rawPinCode: string): Promise<PinCodeLookupResult> {
  const cleanPin = rawPinCode.replace(/\D/g, '').slice(0, 6);

  if (env.NODE_ENV !== 'test') {
    try {
      const response = await fetch(`https://api.postalpincode.in/pincode/${cleanPin}`, {
        headers: { 'User-Agent': 'ApnaBazaar/1.0 (pincode-lookup)' },
        signal: AbortSignal.timeout(3500),
      });
      if (response.ok) {
        const data = (await response.json()) as Array<{
          Status?: string;
          PostOffice?: Array<{
            Name?: string;
            Block?: string;
            District?: string;
            State?: string;
            DeliveryStatus?: string;
          }> | null;
        }>;
        const firstEntry = data?.[0];
        const offices = firstEntry?.PostOffice ?? [];
        if (firstEntry?.Status === 'Success' && offices.length > 0) {
          const primaryOffice =
            offices.find((po) => po.DeliveryStatus === 'Delivery') ?? offices[0];
          const uniqueAreas = Array.from(
            new Set(
              offices
                .map((po) => po.Name?.trim())
                .filter((name): name is string => Boolean(name))
            )
          ).slice(0, 6);

          const area = uniqueAreas[0] || primaryOffice.Block?.trim() || '';
          const city = primaryOffice.District?.trim() || '';
          const state = primaryOffice.State?.trim() || '';

          if (city && state) {
            return {
              pinCode: cleanPin,
              found: true,
              area,
              areaSuggestions: uniqueAreas,
              city,
              state,
              source: 'india-post',
            };
          }
        }
      }
    } catch {
      // Fall through to Google Maps or curated PIN directory
    }

    if (integrationFlags.googleMapsConfigured) {
      try {
        const url = `https://maps.googleapis.com/maps/api/geocode/json?components=${encodeURIComponent(`postal_code:${cleanPin}|country:IN`)}&key=${env.GOOGLE_MAPS_API_KEY}`;
        const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
        if (response.ok) {
          const data = (await response.json()) as {
            status: string;
            results?: Array<{
              geometry?: { location?: { lat: number; lng: number } };
              address_components?: GoogleAddressComponent[];
            }>;
          };
          const first = data.results?.[0];
          if (data.status === 'OK' && first) {
            const components = first.address_components ?? [];
            const area =
              findGoogleComponent(components, [
                'sublocality_level_1',
                'sublocality',
                'neighborhood',
              ]) ?? '';
            const city =
              findGoogleComponent(components, [
                'locality',
                'administrative_area_level_2',
              ]) ?? '';
            const state =
              findGoogleComponent(components, ['administrative_area_level_1']) ?? '';

            if (city || state) {
              return {
                pinCode: cleanPin,
                found: true,
                area,
                areaSuggestions: area ? [area] : [],
                city,
                state,
                latitude: first.geometry?.location?.lat,
                longitude: first.geometry?.location?.lng,
                source: 'google-maps',
              };
            }
          }
        }
      } catch {
        // Fall through cleanly
      }
    }
  }

  const exactFallback = PINCODE_FALLBACK_DIRECTORY[cleanPin];
  if (exactFallback) {
    return {
      pinCode: cleanPin,
      found: true,
      area: exactFallback.area,
      areaSuggestions: exactFallback.areaSuggestions,
      city: exactFallback.city,
      state: exactFallback.state,
      latitude: exactFallback.lat,
      longitude: exactFallback.lng,
      source: 'pincode-directory',
    };
  }

  const prefixFallback = METRO_PIN_PREFIX_DIRECTORY[cleanPin.slice(0, 3)];
  if (prefixFallback) {
    return {
      pinCode: cleanPin,
      found: true,
      area: '',
      areaSuggestions: [],
      city: prefixFallback.city,
      state: prefixFallback.state,
      source: 'pincode-directory',
    };
  }

  return {
    pinCode: cleanPin,
    found: false,
    area: '',
    areaSuggestions: [],
    city: '',
    state: '',
    source: 'not-found',
  };
}
