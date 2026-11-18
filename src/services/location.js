// ============================================
// LOCATION SERVICE - Aho umukiriya/umucuruzi uri
// Reads and writes the GPS coordinates used by the
// marketplace "nearby" filters.
//
// The coordinates live in columns that may not be part
// of an already-generated Prisma client, so they are
// read and written with raw SQL. The SQL matches
// prisma/schema.prisma exactly.
// ============================================
const prisma = require('../prisma');
const { isValidCoordinate, locationCoordinates } = require('../utils/locations');

// Coordinates for a single user, or null when unknown.
async function getUserCoordinates(userId) {
  if (!userId) return null;
  try {
    const rows = await prisma.$queryRawUnsafe(
      'SELECT "latitude" AS latitude, "longitude" AS longitude FROM "User" WHERE "id" = ?',
      userId
    );
    if (!rows.length) return null;
    const row = rows[0];
    if (!isValidCoordinate(row.latitude, row.longitude)) return null;
    return { latitude: Number(row.latitude), longitude: Number(row.longitude) };
  } catch (error) {
    console.error('[LOCATION] coordinate lookup failed:', error.message);
    return null;
  }
}

// Coordinates for many users at once: { userId: { latitude, longitude } }.
async function getUserCoordinatesMap(userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return {};

  try {
    const placeholders = ids.map(() => '?').join(',');
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "id" AS id, "latitude" AS latitude, "longitude" AS longitude
         FROM "User" WHERE "id" IN (${placeholders})`,
      ...ids
    );
    const map = {};
    rows.forEach((row) => {
      if (isValidCoordinate(row.latitude, row.longitude)) {
        map[row.id] = { latitude: Number(row.latitude), longitude: Number(row.longitude) };
      }
    });
    return map;
  } catch (error) {
    console.error('[LOCATION] coordinate lookup failed:', error.message);
    return {};
  }
}

// Stores the GPS fix of a user. Pass null for either value to clear it.
async function setUserCoordinates(userId, latitude, longitude) {
  if (!userId) return false;
  if (!isValidCoordinate(latitude, longitude)) return false;

  try {
    await prisma.$executeRawUnsafe(
      'UPDATE "User" SET "latitude" = ?, "longitude" = ? WHERE "id" = ?',
      Number(latitude),
      Number(longitude),
      userId
    );
    return true;
  } catch (error) {
    console.error('[LOCATION] coordinate update failed:', error.message);
    return false;
  }
}

// Removes a stored GPS fix (used when a user clears their area).
async function clearUserCoordinates(userId) {
  if (!userId) return false;
  try {
    await prisma.$executeRawUnsafe(
      'UPDATE "User" SET "latitude" = NULL, "longitude" = NULL WHERE "id" = ?',
      userId
    );
    return true;
  } catch (error) {
    console.error('[LOCATION] coordinate clear failed:', error.message);
    return false;
  }
}

// The point a user is at: their GPS fix when known, otherwise the
// coordinates of the area name they saved.
function resolvePoint(coordinates, areaName) {
  if (coordinates && isValidCoordinate(coordinates.latitude, coordinates.longitude)) {
    return { latitude: coordinates.latitude, longitude: coordinates.longitude, source: 'gps' };
  }
  const derived = locationCoordinates(areaName);
  if (derived) return { ...derived, source: 'area' };
  return null;
}

module.exports = {
  getUserCoordinates,
  getUserCoordinatesMap,
  setUserCoordinates,
  clearUserCoordinates,
  resolvePoint
};
