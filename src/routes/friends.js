// ============================================
// FRIENDS ROUTES - Friend Request System
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');

const prisma = require('../prisma');
const { emitDashboardActivity, emitDashboardStats } = require('../utils/realtime');
const { emitToUser } = require('../socket/hub');

router.use(authMiddleware);

router.post('/request', async (req, res) => {
  try {
    const { receiverId } = req.body;

    if (!receiverId) {
      return res.status(400).json({ error: 'Receiver ID is required' });
    }

    if (req.userId === receiverId) {
      return res.status(400).json({ error: 'You cannot send a friend request to yourself' });
    }

    const receiver = await prisma.user.findUnique({
      where: { id: receiverId },
      select: { id: true, role: true, name: true, businessName: true, avatar: true }
    });
    if (!receiver) {
      return res.status(404).json({ error: 'User not found' });
    }

    const existing = await prisma.friendRequest.findFirst({
      where: {
        OR: [
          { senderId: req.userId, receiverId },
          { senderId: receiverId, receiverId: req.userId }
        ]
      }
    });

    if (existing) {
      if (existing.status === 'pending') {
        return res.status(400).json({ error: 'Friend request already pending' });
      }
      if (existing.status === 'accepted') {
        return res.status(400).json({ error: 'You are already friends' });
      }
      const updated = await prisma.friendRequest.update({
        where: { id: existing.id },
        data: { status: 'pending' }
      });
      return res.json({ success: true, request: updated });
    }

    const request = await prisma.friendRequest.create({
      data: { senderId: req.userId, receiverId, status: 'pending' }
    });

    await prisma.notification.create({
      data: {
        userId: receiverId,
        title: 'Friend Request',
        message: `${req.userRole} sent you a friend request`,
        type: 'friend_request',
        link: receiver.role === 'CLIENT' ? '/client#people' : '/dashboard#friends'
      }
    });

    try {
      const sender = await prisma.user.findUnique({
        where: { id: req.userId },
        select: { id: true, name: true, businessName: true, avatar: true }
      });
      const senderName = (sender && (sender.businessName || sender.name)) || 'Umukiriya';
      emitDashboardActivity(receiverId, {
        id: `friend-${request.id}`,
        type: 'friend_request',
        category: 'requests',
        title: `${senderName} yasabye ubuhamya`,
        message: 'Emeza cyangwa wange ubuhamya.',
        at: request.createdAt,
        link: '/dashboard#friends',
        actor: sender,
        entity: { friendRequestId: request.id }
      });
      const pendingFriendRequests = await prisma.friendRequest.count({
        where: { receiverId, status: 'pending' }
      });
      emitDashboardStats(receiverId, { pendingFriendRequests });
      emitToUser(receiverId, 'friend:changed', {
        action: 'request',
        id: request.id,
        userId: req.userId,
        at: new Date().toISOString()
      });
    } catch (emitError) {
      console.error('Friend request realtime emit error:', emitError.message);
    }

    res.json({ success: true, request });
  } catch (error) {
    console.error('Send friend request error:', error);
    res.status(500).json({ error: 'Failed to send friend request' });
  }
});

router.put('/accept/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const request = await prisma.friendRequest.findUnique({ where: { id } });
    if (!request) {
      return res.status(404).json({ error: 'Friend request not found' });
    }

    if (request.receiverId !== req.userId) {
      return res.status(403).json({ error: 'Only the receiver can accept this request' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ error: 'This request has already been processed' });
    }

    const updated = await prisma.friendRequest.update({
      where: { id },
      data: { status: 'accepted' }
    });

    await prisma.notification.create({
      data: {
        userId: request.senderId,
        title: 'Friend Request Accepted',
        message: 'Your friend request has been accepted',
        type: 'friend_accepted',
        link: req.userRole === 'CLIENT' ? '/client#people' : '/dashboard#friends'
      }
    });

    try {
      const pendingFriendRequests = await prisma.friendRequest.count({
        where: { receiverId: req.userId, status: 'pending' }
      });
      emitDashboardStats(req.userId, { pendingFriendRequests });
      emitToUser(request.senderId, 'friend:changed', {
        action: 'accepted',
        id: updated.id,
        userId: req.userId,
        at: new Date().toISOString()
      });
      emitToUser(req.userId, 'friend:changed', {
        action: 'accepted',
        id: updated.id,
        userId: request.senderId,
        at: new Date().toISOString()
      });
    } catch (emitError) {
      console.error('Friend accept realtime emit error:', emitError.message);
    }

    res.json({ success: true, request: updated });
  } catch (error) {
    console.error('Accept friend request error:', error);
    res.status(500).json({ error: 'Failed to accept friend request' });
  }
});

router.put('/decline/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const request = await prisma.friendRequest.findUnique({ where: { id } });
    if (!request) {
      return res.status(404).json({ error: 'Friend request not found' });
    }

    if (request.receiverId !== req.userId) {
      return res.status(403).json({ error: 'Only the receiver can decline this request' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ error: 'This request has already been processed' });
    }

    const updated = await prisma.friendRequest.update({
      where: { id },
      data: { status: 'declined' }
    });

    try {
      const pendingFriendRequests = await prisma.friendRequest.count({
        where: { receiverId: req.userId, status: 'pending' }
      });
      emitDashboardStats(req.userId, { pendingFriendRequests });
      emitToUser(request.senderId, 'friend:changed', {
        action: 'declined',
        id: updated.id,
        userId: req.userId,
        at: new Date().toISOString()
      });
    } catch (emitError) {
      console.error('Friend decline realtime emit error:', emitError.message);
    }

    res.json({ success: true, request: updated });
  } catch (error) {
    console.error('Decline friend request error:', error);
    res.status(500).json({ error: 'Failed to decline friend request' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const request = await prisma.friendRequest.findUnique({ where: { id } });
    if (!request) {
      return res.status(404).json({ error: 'Friend request not found' });
    }

    if (request.senderId !== req.userId && request.receiverId !== req.userId) {
      return res.status(403).json({ error: 'You can only remove your own friends' });
    }

    if (request.status !== 'accepted') {
      return res.status(400).json({ error: 'This user is not your friend' });
    }

    await prisma.friendRequest.delete({ where: { id } });
    const otherId = request.senderId === req.userId ? request.receiverId : request.senderId;
    emitToUser(otherId, 'friend:changed', {
      action: 'removed',
      id,
      userId: req.userId,
      at: new Date().toISOString()
    });

    res.json({ success: true, message: 'Friend removed successfully' });
  } catch (error) {
    console.error('Remove friend error:', error);
    res.status(500).json({ error: 'Failed to remove friend' });
  }
});

router.get('/', async (req, res) => {
  try {
    const requests = await prisma.friendRequest.findMany({
      where: {
        status: 'accepted',
        OR: [
          { senderId: req.userId },
          { receiverId: req.userId }
        ]
      },
      include: {
        sender: {
          select: { id: true, name: true, avatar: true, role: true, businessName: true, businessType: true, location: true }
        },
        receiver: {
          select: { id: true, name: true, avatar: true, role: true, businessName: true, businessType: true, location: true }
        }
      },
      orderBy: { updatedAt: 'desc' }
    });

    const friends = requests.map(r => ({
      id: r.id,
      otherUser: r.senderId === req.userId ? r.receiver : r.sender
    }));

    res.json({ success: true, friends });
  } catch (error) {
    console.error('List friends error:', error);
    res.status(500).json({ error: 'Failed to fetch friends' });
  }
});

router.get('/requests', async (req, res) => {
  try {
    const requests = await prisma.friendRequest.findMany({
      where: { receiverId: req.userId, status: 'pending' },
      include: {
        sender: {
          select: { id: true, name: true, avatar: true, role: true, businessName: true, location: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ success: true, requests });
  } catch (error) {
    console.error('List requests error:', error);
    res.status(500).json({ error: 'Failed to fetch friend requests' });
  }
});

router.get('/suggestions', async (req, res) => {
  try {
    const roleFilter = String(req.query.role || 'ALL').toUpperCase();
    const allowedRoles = ['ADMIN', 'SELLER', 'CLIENT'];
    const role = allowedRoles.includes(roleFilter) ? roleFilter : null;

    const existingRelations = await prisma.friendRequest.findMany({
      where: {
        OR: [
          { senderId: req.userId },
          { receiverId: req.userId }
        ]
      },
      select: { senderId: true, receiverId: true }
    });

    const excludeIds = new Set([req.userId]);
    existingRelations.forEach(r => {
      excludeIds.add(r.senderId);
      excludeIds.add(r.receiverId);
    });

    const users = await prisma.user.findMany({
      where: {
        id: { notIn: [...excludeIds] },
        isActive: true,
        ...(role ? { role } : {})
      },
      select: { id: true, name: true, avatar: true, role: true, businessName: true, businessType: true, location: true },
      take: 50
    });

    // Business network: sellers first, then everyone else.
    const rank = u => (u.role === 'SELLER' ? 0 : u.role === 'CLIENT' ? 2 : 1);
    users.sort((a, b) => {
      const d = rank(a) - rank(b);
      if (d !== 0) return d;
      return (b.businessName ? 1 : 0) - (a.businessName ? 1 : 0);
    });

    res.json({ success: true, suggestions: users.slice(0, 20) });
  } catch (error) {
    console.error('Get suggestions error:', error);
    res.status(500).json({ error: 'Failed to fetch suggestions' });
  }
});

// GET /api/friends/search?q=...&role=...
// Find real friends: match by name, business name, location or phone.
// Each result includes the current relation status so the UI can show
// the right button (Send request / Pending / Chat+Remove).
router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const roleFilter = String(req.query.role || 'ALL').toUpperCase();
    const allowedRoles = ['ADMIN', 'SELLER', 'CLIENT'];
    const role = allowedRoles.includes(roleFilter) ? roleFilter : null;

    const where = {
      isActive: true,
      id: { not: req.userId }
    };
    if (q) {
      where.OR = [
        { name: { contains: q } },
        { businessName: { contains: q } },
        { location: { contains: q } },
        { phone: { contains: q } }
      ];
    }
    if (role) where.role = role;

    const users = await prisma.user.findMany({
      where,
      select: { id: true, name: true, avatar: true, role: true, businessName: true, businessType: true, location: true },
      take: 50
    });

    const ids = users.map(u => u.id);
    const relations = await prisma.friendRequest.findMany({
      where: {
        OR: [
          { senderId: req.userId, receiverId: { in: ids } },
          { senderId: { in: ids }, receiverId: req.userId }
        ]
      },
      select: { id: true, senderId: true, receiverId: true, status: true }
    });
    const relMap = {};
    relations.forEach(r => {
      const other = r.senderId === req.userId ? r.receiverId : r.senderId;
      relMap[other] = { status: r.status, id: r.id };
    });

    const rank = u => (u.role === 'SELLER' ? 0 : u.role === 'CLIENT' ? 2 : 1);
    const results = users.map(u => {
      const rel = relMap[u.id];
      return {
        ...u,
        relationStatus: rel ? rel.status : 'none',
        relationId: rel ? rel.id : null
      };
    });
    results.sort((a, b) => rank(a) - rank(b));

    res.json({ success: true, results });
  } catch (error) {
    console.error('Search friends error:', error);
    res.status(500).json({ error: 'Failed to search friends' });
  }
});

router.get('/check/:userId', async (req, res) => {
  try {
    const { userId } = req.params;

    const request = await prisma.friendRequest.findFirst({
      where: {
        OR: [
          { senderId: req.userId, receiverId: userId },
          { senderId: userId, receiverId: req.userId }
        ]
      }
    });

    if (!request) {
      return res.json({ success: true, status: 'none', requestId: null });
    }

    res.json({ success: true, status: request.status, requestId: request.id });
  } catch (error) {
    console.error('Check friendship error:', error);
    res.status(500).json({ error: 'Failed to check friendship status' });
  }
});

module.exports = router;
