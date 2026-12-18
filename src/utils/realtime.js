// ============================================
// REALTIME HELPERS - push seller dashboard events
// Routes emit a single, already-normalized activity object (and/or a small
// stats patch) so the dashboard can update instantly over Socket.io without
// re-fetching everything.
// ============================================
const { emitToUser, getSocketServer } = require('../socket/hub');

function actorDisplayName(actor) {
  if (!actor) return 'Umukiriya';
  return actor.businessName || actor.name || 'Umukiriya';
}

function emitDashboardActivity(userId, activity) {
  if (!userId || !activity) return false;
  return emitToUser(userId, 'dashboard:activity', {
    activity,
    at: activity.at || new Date().toISOString()
  });
}

function emitDashboardStats(userId, stats) {
  if (!userId || !stats || typeof stats !== 'object') return false;
  return emitToUser(userId, 'dashboard:stats', {
    stats,
    at: new Date().toISOString()
  });
}

// Public marketplace pulse: every like / comment / view / share updates the
// live counters on the client hub without a refresh.
function emitMarketplaceActivity(activity) {
  if (!activity || !activity.productId) return false;
  const io = getSocketServer();
  if (!io) return false;
  try {
    io.emit('marketplace:activity', {
      ...activity,
      at: activity.at || new Date().toISOString()
    });
    return true;
  } catch (error) {
    console.error('[SOCKET] marketplace activity failed:', error.message);
    return false;
  }
}

module.exports = { emitDashboardActivity, emitDashboardStats, emitMarketplaceActivity, actorDisplayName };
