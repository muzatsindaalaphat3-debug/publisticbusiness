// ============================================
// LIVE CHAT (Socket.io) - Kuhanahana ubutumwa
// Messages are persisted to DB (ChatMessage model)
//
// Security:
//  - Socket connections are authenticated with the JWT in the
//    handshake (`auth.token`). Identity in stored messages is
//    ALWAYS taken from the server-side user record, so a logged-in
//    user cannot impersonate another person in chat.
//  - The 'admin' and 'seller-<id>' rooms can only be joined / read /
//    written by the admin or the seller who owns that room.
//  - Product rooms and the 'global' room are public support/group
//    channels (anyone can open them on the marketplace).
//
// Rooms:
//  - <productId>  : private conversation between a client & a seller on a product
//  - seller-<id>  : private room for one seller (to receive their notifications)
//  - admin        : admin watches every conversation
//  - global       : public group chat visible to ALL logged-in users
// ============================================
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../middleware/auth');
const { setSocketServer, userRoom } = require('./hub');

const prisma = require('../prisma');

// The public group room shared by every logged-in user.
const GLOBAL_ROOM = 'global';

function isSellerRoom(room) {
  return /^seller-/.test(room);
}

function isDmRoom(room) {
  return /^dm-/.test(room);
}

// A DM room is only reachable by its two participants (logged-in users).
// User ids are UUIDs (e.g. "c9f9d379-3258-414a-b52f-7eea45f1b204"), which
// themselves contain dashes, so match two full UUIDs first and fall back to
// the legacy numeric-id format.
const DM_UUID_ROOM = /^dm-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const DM_NUMERIC_ROOM = /^dm-(\d+)-(\d+)$/;

function extractDmUsers(room) {
  const target = String(room || '');
  const uuid = DM_UUID_ROOM.exec(target);
  if (uuid) return [uuid[1], uuid[2]];
  const numeric = DM_NUMERIC_ROOM.exec(target);
  if (numeric) return [numeric[1], numeric[2]];
  return null;
}

function canAccessDm(userId, room) {
  if (!userId) return false;
  const pair = extractDmUsers(room);
  if (!pair) return false;
  return pair.includes(String(userId));
}

function isReservedRoom(room) {
  return room === 'admin' || isSellerRoom(room);
}

// A product room (a room keyed by a product id) is a private conversation
// between the product's seller and the client who opened it. It is NOT a public
// channel: unrelated clients and anonymous guests must never read or write it.
function isProductRoom(room) {
  return !!room && room !== GLOBAL_ROOM && !isReservedRoom(room) && !isDmRoom(room);
}

async function findProduct(productId) {
  try {
    return await prisma.product.findUnique({
      where: { id: productId },
      select: { userId: true, name: true }
    });
  } catch (err) {
    console.error('[SOCKET] Product lookup error:', err.message);
    return null;
  }
}

// True when this user has already sent a message in the given room.
async function isParticipant(userId, room) {
  if (!userId || !room) return false;
  try {
    const count = await prisma.chatMessage.count({ where: { room, fromId: userId } });
    return count > 0;
  } catch (err) {
    console.error('[SOCKET] Participant lookup error:', err.message);
    return false;
  }
}

async function roomHasMessages(room) {
  try {
    const count = await prisma.chatMessage.count({ where: { room } });
    return count > 0;
  } catch (err) {
    console.error('[SOCKET] Room count error:', err.message);
    return true; // fail closed: assume it already has history
  }
}

async function canAccessProductRoom(userId, userRole, product) {
  if (!product) return false;
  if (userRole === 'ADMIN') return true;
  if (userId && userId === product.userId) return true;
  return isParticipant(userId, product.id);
}

// Only allow attachments that were uploaded to our own chat directory.
function sanitizeAttachment(att) {
  if (!att || typeof att !== 'object') return null;
  const type = ['image', 'video', 'audio', 'file'].includes(att.type) ? att.type : null;
  const url = typeof att.url === 'string' ? att.url : '';
  if (!type || !/^\/uploads\/chat\/[A-Za-z0-9._~-]+$/i.test(url)) return null;
  const out = { type, url: url.slice(0, 300) };
  if (typeof att.name === 'string' && att.name.trim()) out.name = att.name.trim().slice(0, 120);
  const duration = Number(att.duration);
  if (isFinite(duration) && duration >= 0) out.duration = Math.round(duration);
  if (typeof att.size === 'number' && att.size > 0) out.size = Math.round(att.size);
  return out;
}

function parseAttachment(str) {
  if (!str) return null;
  try {
    const a = JSON.parse(str);
    if (a && a.type && a.url) return sanitizeAttachment(a);
    return null;
  } catch (e) {
    return null;
  }
}

async function findUser(userId) {
  try {
    return await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, role: true, avatar: true }
    });
  } catch (err) {
    console.error('[SOCKET] User lookup error:', err.message);
    return null;
  }
}

function setupSocket(server) {
  const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] }
  });

  // Make the live server reachable from routes/services (notifications).
  setSocketServer(io);

  // Authenticate the socket using the same JWT used by the REST API.
  io.use((socket, next) => {
    const token = (socket.handshake.auth && socket.handshake.auth.token) || '';
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        socket.userId = decoded.userId;
        socket.userRole = decoded.role || null;
      } catch (err) {
        // Invalid/expired token: treat as a guest.
        socket.userId = null;
        socket.userRole = null;
      }
    } else {
      socket.userId = null;
      socket.userRole = null;
    }
    next();
  });

  io.on('connection', (socket) => {
    console.log('[SOCKET] Client connected:', socket.id, socket.userId ? '(' + socket.userId + ')' : '(guest)');

    // Every authenticated client automatically receives its own notification
    // stream (bell icon) and chat notifications without having to join.
    if (socket.userId) {
      socket.join(userRoom(socket.userId));
      socket.join('seller-' + socket.userId);
    }

    // Kwinjira mu cyumba (product room, seller room, admin, cyangwa globale)
    socket.on('join', async ({ room }) => {
      const target = String(room || '');
      if (!target) return;

      if (target === GLOBAL_ROOM) {
        socket.join(target);
        return;
      }

      if (isDmRoom(target)) {
        if (canAccessDm(socket.userId, target)) socket.join(target);
        return;
      }

      if (target === 'admin') {
        if (socket.userRole === 'ADMIN') socket.join(target);
        return;
      }

      // seller-<id>: only the seller themself (or an admin)
      const ownerId = target.slice('seller-'.length);
      if (socket.userRole === 'ADMIN' || (socket.userId && socket.userId === ownerId)) {
        socket.join(target);
        return;
      }

      // Product room: only the product owner, an admin, or a participant.
      if (isProductRoom(target)) {
        const product = await findProduct(target);
        if (await canAccessProductRoom(socket.userId, socket.userRole, product)) {
          socket.join(target);
        }
      }
    });

    // Ubutumwa mushya
    socket.on('chat:send', async (payload) => {
      const room = String((payload && payload.room) || '');
      const text = payload && payload.text;
      const hasText = text && String(text).trim();
      const rawAttachment = payload && payload.attachment;
      const attachment = sanitizeAttachment(rawAttachment);
      if (!room || (!hasText && !attachment)) return;
      const cleanText = String(text || '').trim().slice(0, 800);

      // Reserved rooms can only be messaged by the owner / admin.
      if (room === 'admin' && socket.userRole !== 'ADMIN') return;
      if (isSellerRoom(room) && socket.userRole !== 'ADMIN' && socket.userId !== room.slice('seller-'.length)) return;
      if (isDmRoom(room) && !canAccessDm(socket.userId, room)) return;

      // Product rooms are private conversations. Allow the product owner, an
      // admin, or someone who is already part of the conversation. A brand-new
      // client or guest may open the conversation ONLY while the room is still
      // empty (that client thereby becomes the room's participant). This stops
      // random users from reading or injecting into a seller's other chats.
      if (isProductRoom(room)) {
        const product = await findProduct(room);
        if (!product) return;
        const canParticipate = await canAccessProductRoom(socket.userId, socket.userRole, product);
        if (!canParticipate) {
          if (await roomHasMessages(room)) return;
          socket.join(room);
        }
      }

      let msg = {
        id: 'temp-' + Date.now(),
        room,
        fromId: null,
        fromName: 'Umukiriya',
        fromRole: 'CLIENT',
        avatar: null,
        text: cleanText,
        attachment,
        time: new Date().toISOString()
      };

      if (socket.userId) {
        // Logged-in users: identity always comes from the server-side user record.
        const user = await findUser(socket.userId);
        if (!user) return;
        msg.fromId = user.id;
        msg.fromName = user.name || 'Umukiriya';
        msg.fromRole = user.role || 'CLIENT';
        msg.avatar = user.avatar || null;
      } else if (payload) {
        // Guests stay anonymous: they may only pick a friendly display name.
        msg.fromName = payload.fromName && String(payload.fromName).trim()
          ? String(payload.fromName).trim().slice(0, 60)
          : 'Umukiriya';
        msg.avatar = payload.avatar || null;
      }

      // Persist to DB (best effort - don't block the emit)
      try {
        const saved = await prisma.chatMessage.create({
          data: {
            room,
            fromId: msg.fromId,
            fromName: msg.fromName,
            fromRole: msg.fromRole,
            avatar: msg.avatar,
            text: cleanText,
            attachment: attachment ? JSON.stringify(attachment) : null
          }
        });
        msg = { ...msg, id: saved.id, time: saved.createdAt.toISOString() };

        // Only notify product owners for private product conversations.
        if (room !== GLOBAL_ROOM && !isReservedRoom(room)) {
          const product = await prisma.product.findUnique({
            where: { id: room },
            select: { userId: true, name: true }
          });
          if (product && product.userId !== msg.fromId) {
            await prisma.notification.create({
              data: {
                userId: product.userId,
                title: 'Ubutumwa bushya muri chat',
                message: `${msg.fromName}: ${cleanText.slice(0, 120)}`,
                type: 'chat',
                link: `/dashboard#orders`
              }
            });
            io.to('seller-' + product.userId).emit('chat:notification', {
              room, count: 1
            });
          }
        }
      } catch (err) {
        console.error('[SOCKET] Chat persist error:', err.message);
      }

      // Emit once to the right audience.
      if (room === GLOBAL_ROOM) {
        io.to(GLOBAL_ROOM).emit('chat:message', msg);
      } else if (!isReservedRoom(room)) {
        io.to(room).emit('chat:message', msg);
      }

      // Admin sees every non-global conversation in the global admin room.
      if (room !== GLOBAL_ROOM) {
        io.to('admin').emit('chat:message', msg);
      }
    });

    // Gushaka ubutumwa bwabanje (mu cyumba) - kuri DB
    socket.on('chat:history', async ({ room }, cb) => {
      const target = String(room || '');
      const deny = () => {
        if (typeof cb === 'function') cb([]);
        else socket.emit('chat:history', []);
      };

      // Reserved rooms can only be read by the owner / admin.
      if (target === 'admin') {
        if (socket.userRole !== 'ADMIN') return deny();
      } else if (isSellerRoom(target)) {
        const ownerId = target.slice('seller-'.length);
        if (socket.userRole !== 'ADMIN' && socket.userId !== ownerId) return deny();
      } else if (isDmRoom(target)) {
        if (!canAccessDm(socket.userId, target)) return deny();
      } else if (isProductRoom(target)) {
        const product = await findProduct(target);
        if (!(await canAccessProductRoom(socket.userId, socket.userRole, product))) return deny();
      }

      try {
        const history = await prisma.chatMessage.findMany({
          where: { room: target },
          orderBy: { createdAt: 'asc' },
          take: 100
        });
        const out = history.map(m => ({
          id: m.id, room: m.room, fromId: m.fromId,
          fromName: m.fromName, fromRole: m.fromRole,
          avatar: m.avatar, text: m.text,
          attachment: parseAttachment(m.attachment),
          time: m.createdAt.toISOString()
        }));
        if (typeof cb === 'function') cb(out);
        else socket.emit('chat:history', out);
      } catch (err) {
        console.error('[SOCKET] Chat history error:', err.message);
        if (typeof cb === 'function') cb([]);
        else socket.emit('chat:history', []);
      }
    });

    socket.on('disconnect', () => {
      console.log('[SOCKET] Client disconnected:', socket.id);
    });
  });

  return io;
}

module.exports = { setupSocket, GLOBAL_ROOM };