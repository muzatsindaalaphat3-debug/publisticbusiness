// ============================================
// RWANDA LOCATIONS - Aho bari mu Rwanda
// A curated list of the areas merchants and clients
// trade in, each with coordinates so the marketplace
// can compute real distances ("nearby") without any
// third-party geocoding service.
// ============================================

const RWANDA_LOCATIONS = [
  // Kigali city districts
  { name: 'Kigali', lat: -1.9441, lng: 30.0619 },
  { name: 'Gasabo', lat: -1.4546, lng: 30.0725 },
  { name: 'Kicukiro', lat: -1.9800, lng: 30.1000 },
  { name: 'Nyarugenge', lat: -1.9450, lng: 30.0440 },

  // Northern provinces
  { name: 'Musanze', lat: -1.5100, lng: 29.8840 },
  { name: 'Rubavu', lat: -1.3730, lng: 29.9900 },
  { name: 'Burera', lat: -1.4500, lng: 29.9000 },
  { name: 'Gicumbi', lat: -1.5500, lng: 30.0667 },
  { name: 'Rulindo', lat: -1.6833, lng: 30.0833 },

  // Eastern provinces
  { name: 'Rwamagana', lat: -1.9500, lng: 30.0667 },
  { name: 'Kayonza', lat: -1.9333, lng: 30.0833 },
  { name: 'Kirehe', lat: -1.4833, lng: 30.0833 },
  { name: 'Bugesera', lat: -2.0000, lng: 30.4167 },
  { name: 'Nyagatare', lat: -1.4500, lng: 30.0333 },
  { name: 'Gatsibo', lat: -1.6000, lng: 30.2000 },
  { name: 'Umutara', lat: -1.0000, lng: 30.0500 },

  // Southern provinces
  { name: 'Huye', lat: -2.0167, lng: 29.7500 },
  { name: 'Muhanga', lat: -2.0786, lng: 29.7500 },
  { name: 'Nyamagabe', lat: -2.3167, lng: 29.4000 },
  { name: 'Nyaruguru', lat: -2.5833, lng: 29.7500 },
  { name: 'Gisakura', lat: -1.7000, lng: 30.2167 },
  { name: 'Kamonyi', lat: -1.9500, lng: 30.1000 },
  { name: 'Rutsiro', lat: -2.0167, lng: 29.7167 },
  { name: 'Karongi', lat: -2.1000, lng: 29.3833 },
  { name: 'Mukungwa', lat: -1.8833, lng: 29.9833 }
];

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees) {
  return (Number(degrees) * Math.PI) / 180;
}

function isValidCoordinate(latitude, longitude) {
  // null/undefined/'' must not slip through: Number(null) is 0, which would
  // silently place someone on the equator off the coast of Africa.
  if (latitude === null || latitude === undefined || latitude === '') return false;
  if (longitude === null || longitude === undefined || longitude === '') return false;

  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

// Great-circle distance in kilometres. Returns null when a coordinate is missing.
function haversineKm(latitude1, longitude1, latitude2, longitude2) {
  if (!isValidCoordinate(latitude1, longitude1) || !isValidCoordinate(latitude2, longitude2)) {
    return null;
  }

  const lat1 = toRadians(latitude1);
  const lat2 = toRadians(latitude2);
  const dLat = toRadians(Number(latitude2) - Number(latitude1));
  const dLng = toRadians(Number(longitude2) - Number(longitude1));

  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Exact match on a known area name.
function findLocation(name) {
  if (!name) return null;
  const target = String(name).trim().toLowerCase();
  return RWANDA_LOCATIONS.find((loc) => loc.name.toLowerCase() === target) || null;
}

// Coordinates of a known area, used when a user only typed their area name.
function locationCoordinates(name) {
  const loc = findLocation(name);
  return loc ? { latitude: loc.lat, longitude: loc.lng } : null;
}

// The known area closest to a GPS fix (used to name a browser location).
function nearestLocation(latitude, longitude) {
  if (!isValidCoordinate(latitude, longitude)) return null;

  let best = null;
  let bestKm = Infinity;
  for (const loc of RWANDA_LOCATIONS) {
    const km = haversineKm(latitude, longitude, loc.lat, loc.lng);
    if (km !== null && km < bestKm) {
      bestKm = km;
      best = loc;
    }
  }

  return best ? { ...best, distanceKm: Math.round(bestKm * 10) / 10 } : null;
}

// A radius is clamped to a sane range so a crafted query cannot ask for the world.
function normalizeRadiusKm(value, fallback = 25) {
  const km = Number(value);
  if (!Number.isFinite(km) || km <= 0) return fallback;
  return Math.min(Math.round(km), 500);
}

module.exports = {
  RWANDA_LOCATIONS,
  EARTH_RADIUS_KM,
  isValidCoordinate,
  haversineKm,
  findLocation,
  locationCoordinates,
  nearestLocation,
  normalizeRadiusKm
};
