// ============================================
// NOTIFICATIONS ROUTES - Bell icon across all pages
// Real seller alerts for product likes, orders,
// chats, replies and admin actions.
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');

const prisma = require('../prisma');

function parseLimit(value, fallback, max) {
  const n = parseInt(value, 10);
  if (isNaN(n) || n < 1) return fallback;
  return Math.min(n, max);
}

// GET /api/notifications - List my notifications
// ?limit=30&offset=0&all=1 (all=1 returns up to 200 for "Raba vyose")
router.get('/', authMiddleware, async (req, res) => {
  try {
    const all = String(req.query.all || '') === '1' || String(req.query.all) === 'true';
    const limit = all ? 200 : parseLimit(req.query.limit, 30, 100);
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

    const [notifications, unread, total] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: req.userId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset
      }),
      prisma.notification.count({
        where: { userId: req.userId, read: false }
      }),
      prisma.notification.count({ where: { userId: req.userId } })
    ]);

    res.json({ success: true, notifications, unread, total, limit, offset });
  } catch (error) {
    console.error('Notifications error:', error);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// PUT /api/notifications/:id/read - Mark one as read
router.put('/:id/read', authMiddleware, async (req, res) => {
  try {
    await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.userId },
      data: { read: true }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update notification' });
  }
});

// PUT /api/notifications/read-all - Mark all as read
router.put('/read-all', authMiddleware, async (req, res) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.userId, read: false },
      data: { read: true }
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update notifications' });
  }
});

// DELETE /api/notifications/:id - Delete one notification
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const result = await prisma.notification.deleteMany({
      where: { id: req.params.id, userId: req.userId }
    });
    if (!result.count) return res.status(404).json({ error: 'Notification not found' });
    res.json({ success: true });
  } catch (error) {
    console.error('Delete notification error:', error);
    res.status(500).json({ error: 'Failed to delete notification' });
  }
});

// DELETE /api/notifications - Clear all my notifications
router.delete('/', authMiddleware, async (req, res) => {
  try {
    const result = await prisma.notification.deleteMany({
      where: { userId: req.userId }
    });
    res.json({ success: true, deleted: result.count });
  } catch (error) {
    console.error('Clear notifications error:', error);
    res.status(500).json({ error: 'Failed to clear notifications' });
  }
});

module.exports = router;
