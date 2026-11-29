// WGS84 station coordinates; mean Earth radius, distance as the crow flies.
export const RADIUS_KM = 5;
const radians = degrees => degrees * Math.PI / 180;

export function distanceKm(a, b) {
  const lat = radians(b.latitude - a.latitude);
  const lon = radians(b.longitude - a.longitude);
  const h = Math.sin(lat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(lon / 2) ** 2;
  return 12742.0176 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function hasCoordinates(point) {
  return Number.isFinite(point?.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point?.longitude) && Math.abs(point.longitude) <= 180;
}

export function nearbyStations(point, stations, locations) {
  if (!hasCoordinates(point)) return [];
  return Object.entries(stations)
    .filter(([id]) => /^(TRA|THSR):/.test(id) && hasCoordinates(locations[id]))
    .map(([id, name]) => ({id, name, distance: distanceKm(point, locations[id])}))
    .filter(({distance}) => distance <= RADIUS_KM)
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
}
