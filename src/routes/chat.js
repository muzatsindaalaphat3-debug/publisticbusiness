// ============================================
// CHAT ROUTES - Persistent chat across all pages
// GET /api/chat/conversations - list rooms by role
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, requireRole } = require('../middleware/auth');

const prisma = require('../prisma');

function parseAttachment(str) {
  if (!str) return null;
  try {
    const a = JSON.parse(str);
    if (a && a.type && a.url && /^\/uploads\/chat\//.test(a.url)) return a;
    return null;
  } catch (e) {
    return null;
  }
}

// GET /api/chat/conversations
// SELLER -> rooms of their products (+ global group)
// ADMIN  -> all rooms with last message + participants (+ global group)
// CLIENT -> rooms they have messaged in (grouped by product) (+ global group)
router.get('/conversations', authMiddleware, async (req, res) => {
  try {
    const role = req.userRole;
    let rows = [];

    if (role === 'ADMIN') {
      // Aggregate distinct rooms with latest message + product + seller info
      const latest = await prisma.chatMessage.groupBy({
        by: ['room'],
        _max: { createdAt: true }
      });

      const rooms = latest.map(r => r.room);

      const messages = await prisma.chatMessage.findMany({
        where: { room: { in: rooms } },
        orderBy: { createdAt: 'asc' },
        take: 500
      });

      const products = await prisma.product.findMany({
        where: { id: { in: rooms } },
        select: {
          id: true, name: true, imageUrl: true, userId: true,
          user: { select: { id: true, businessName: true, name: true, avatar: true, role: true } }
        }
      });

      const byRoom = {};
      products.forEach(p => {
        if (byRoom[p.id]) byRoom[p.id].product = p;
        else byRoom[p.id] = { product: p, messages: [] };
      });
      messages.forEach(m => {
        if (byRoom[m.room]) byRoom[m.room].messages.push(m);
      });

      rows = Object.values(byRoom).map(r => {
        const msgs = r.messages;
        const lastMsg = msgs[msgs.length - 1] || null;
        const participants = [...new Set(msgs.map(m => m.fromName))];
        return {
          room: r.product.id,
          product: r.product,
          participants,
          lastMessage: lastMsg
            ? { text: lastMsg.text, fromName: lastMsg.fromName, fromRole: lastMsg.fromRole, avatar: lastMsg.avatar, attachment: parseAttachment(lastMsg.attachment), time: lastMsg.createdAt }
            : null,
          messageCount: msgs.length
        };
      });
      rows.sort((a, b) => {
        const ta = a.lastMessage ? new Date(a.lastMessage.time) : 0;
        const tb = b.lastMessage ? new Date(b.lastMessage.time) : 0;
        return tb - ta;
      });
    } else if (role === 'SELLER') {
      const myProducts = await prisma.product.findMany({
        where: { userId: req.userId },
        select: { id: true, name: true, imageUrl: true }
      });
      const roomIds = myProducts.map(p => p.id);

      if (roomIds.length > 0) {
        const messages = await prisma.chatMessage.findMany({
          where: { room: { in: roomIds } },
          orderBy: { createdAt: 'desc' },
          take: 300
        });

        const productMap = {};
        myProducts.forEach(p => { productMap[p.id] = p; });

        const byRoom = {};
        messages.forEach(m => {
          if (!byRoom[m.room]) byRoom[m.room] = { room: m.room, product: productMap[m.room], messages: [] };
          byRoom[m.room].messages.push(m);
        });

        rows = Object.values(byRoom).map(r => ({
          room: r.room,
          product: r.product,
          participants: [...new Set(r.messages.map(m => m.fromName))],
          lastMessage: {
            text: r.messages[0].text,
            fromName: r.messages[0].fromName,
            fromRole: r.messages[0].fromRole,
            avatar: r.messages[0].avatar,
            attachment: parseAttachment(r.messages[0].attachment),
            time: r.messages[0].createdAt
          },
          messageCount: r.messages.length
        }));
        rows.sort((a, b) => new Date(b.lastMessage.time) - new Date(a.lastMessage.time));
      }
    } else {
      // CLIENT: rooms they sent messages in
      const messages = await prisma.chatMessage.findMany({
        where: { fromId: req.userId },
        orderBy: { createdAt: 'desc' },
        take: 200
      });
      const roomIds = [...new Set(messages.map(m => m.room))];

      const products = roomIds.length
        ? await prisma.product.findMany({
            where: { id: { in: roomIds } },
            select: { id: true, name: true, imageUrl: true, userId: true, user: { select: { businessName: true, name: true, avatar: true } } }
          })
        : [];
      const productMap = {};
      products.forEach(p => { productMap[p.id] = p; });

      const byRoom = {};
      messages.forEach(m => {
        if (!byRoom[m.room]) byRoom[m.room] = { room: m.room, product: productMap[m.room], messages: [] };
        byRoom[m.room].messages.push(m);
      });

      rows = Object.values(byRoom).map(r => ({
        room: r.room,
        product: r.product,
        participants: [...new Set(r.messages.map(m => m.fromName))],
lastMessage: {
            text: r.messages[0].text,
            fromName: r.messages[0].fromName,
            fromRole: r.messages[0].fromRole,
            avatar: r.messages[0].avatar,
            attachment: parseAttachment(r.messages[0].attachment),
            time: r.messages[0].createdAt
          },
        messageCount: r.messages.length
      }));
      rows.sort((a, b) => new Date(b.lastMessage.time) - new Date(a.lastMessage.time));
    }

    // Prepend the public group conversation (available to every logged-in role).
    const globalRoom = 'global';
    const globalLatest = await prisma.chatMessage.findMany({
      where: { room: globalRoom },
      orderBy: { createdAt: 'desc' },
      take: 1
    });
    const globalLast = globalLatest[0] || null;
    const globalCount = await prisma.chatMessage.count({ where: { room: globalRoom } });
    rows.unshift({
      room: globalRoom,
      isGlobal: true,
      product: { id: globalRoom, name: 'Ikiganiro rusange', description: 'Grupę yose' },
      participants: [],
      lastMessage: globalLast
        ? { text: globalLast.text, fromName: globalLast.fromName, fromRole: globalLast.fromRole, avatar: globalLast.avatar, attachment: parseAttachment(globalLast.attachment), time: globalLast.createdAt }
        : null,
      messageCount: globalCount
    });

    res.json({ success: true, conversations: rows });
  } catch (error) {
    console.error('Chat conversations error:', error);
    res.status(500).json({ error: 'Failed to fetch conversations' });
  }
});

module.exports = router;