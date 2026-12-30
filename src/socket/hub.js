// ============================================
// SOCKET HUB - shared access to the Socket.io server
// Routes/services can push real-time events to a specific user without
// importing the whole socket setup (which would create a circular require).
// ============================================

let io = null;

function setSocketServer(server) {
  io = server || null;
}

function getSocketServer() {
  return io;
}

function userRoom(userId) {
  return userId ? 'user-' + String(userId) : null;
}

function emitToUser(userId, event, payload) {
  const room = userRoom(userId);
  if (!io || !room) return false;
  try {
    io.to(room).emit(event, payload);
    return true;
  } catch (error) {
    console.error('[SOCKET] emitToUser failed:', error.message);
    return false;
  }
}

function emitNotification(userId, notification) {
  // Supported notification types
  const validTypes = [
    'new_order',
    'new_like',
    'new_comment',
    'new_message',
    'publishing_failure',
    'publishing_success',
    'subscription_update',
    'payment_event',
    'withdrawal_update'
  ];

  if (!validTypes.includes(notification.type)) {
    console.error(`[SOCKET] Invalid notification type: ${notification.type}`);
    return false;
  }

  return emitToUser(userId, `notification:${notification.type}`, notification);
}

function emitToUsers(userIds, event, payload) {
  if (!Array.isArray(userIds)) return 0;
  let sent = 0;
  for (const id of userIds) {
    if (emitToUser(id, event, payload)) sent += 1;
  }
  return sent;
}

module.exports = { setSocketServer, getSocketServer, userRoom, emitToUser, emitToUsers, emitNotification };
