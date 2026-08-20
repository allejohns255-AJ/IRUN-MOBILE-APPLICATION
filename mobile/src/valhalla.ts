export const VALHALLA_URL = process.env.EXPO_PUBLIC_VALHALLA_URL || 'http://localhost:8002';

export type LatLng = [number, number];

function decodePolyline6(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let b = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;
    result = 0;
    shift = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dlng;
    points.push([lat / 1e6, lng / 1e6]);
  }
  return points;
}

export async function valhallaRoute(from: LatLng, to: LatLng, costing = 'pedestrian'): Promise<LatLng[]> {
  const res = await fetch(`${VALHALLA_URL}/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locations: [
        { lat: from[0], lon: from[1] },
        { lat: to[0], lon: to[1] },
      ],
      costing,
      directions_options: { units: 'kilometers' },
    }),
  });
  if (!res.ok) throw new Error(`Valhalla route ${res.status}`);
  const data = await res.json();
  const shape = data.trip?.legs?.[0]?.shape;
  return shape ? decodePolyline6(shape) : [];
}

export async function valhallaTrace(shape: LatLng[], costing = 'pedestrian'): Promise<LatLng[]> {
  if (shape.length < 2) return shape;
  const res = await fetch(`${VALHALLA_URL}/trace_route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      shape: shape.map(([lat, lon]) => ({ lat, lon })),
      costing,
      shape_match: 'map_snap',
      directions_options: { units: 'kilometers' },
    }),
  });
  if (!res.ok) throw new Error(`Valhalla trace ${res.status}`);
  const data = await res.json();
  const legs: { shape: string }[] = data.trip?.legs ?? [];
  const pts: LatLng[] = [];
  legs.forEach((leg) => pts.push(...decodePolyline6(leg.shape)));
  return pts;
}