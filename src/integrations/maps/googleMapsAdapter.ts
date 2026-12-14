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

export async function reverseGeocodeCoordinates(
  coords: Coordinates
): Promise<{ formattedAddress: string; source: 'google-maps' | 'coordinate-fallback' }> {
  if (integrationFlags.googleMapsConfigured && env.NODE_ENV !== 'test') {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${coords.latitude},${coords.longitude}&key=${env.GOOGLE_MAPS_API_KEY}`;
    const response = await fetch(url);
    if (response.ok) {
      const data = (await response.json()) as {
        status: string;
        results?: Array<{ formatted_address: string }>;
      };
      if (data.status === 'OK' && data.results?.[0]) {
        return {
          formattedAddress: data.results[0].formatted_address,
          source: 'google-maps',
        };
      }
    }
  }

  return {
    formattedAddress: `Indiranagar, Bengaluru (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`,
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
