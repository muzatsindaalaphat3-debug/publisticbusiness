const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const prisma = require('../prisma');

router.use(authMiddleware);

// GET /api/notifications - Get user's notifications
router.get('/', async (req, res) => {
  try {
    const userId = req.userId;

    const notifications = await prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        read: true,
        link: true,
        createdAt: true
      }
    });

    const unreadCount = await prisma.notification.count({
      where: { userId, read: false }
    });

    res.json({
      success: true,
      notifications,
      unreadCount
    });
  } catch (error) {
    console.error('[NOTIFICATIONS] Failed to fetch notifications:', error);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// POST /api/notifications - Create a new notification
router.post('/', async (req, res) => {
  try {
    const { userId, type, title, message, link } = req.body || {};

    if (!userId) {
      return res.status(400).json({ error: 'User ID is required' });
    }

    if (!type) {
      return res.status(400).json({ error: 'Notification type is required' });
    }

    const notification = await prisma.notification.create({
      data: {
        userId,
        type,
        title: title || '',
        message: message || '',
        link: link || null,
        read: false
      }
    });

    // Emit real-time notification to the user
    const { emitNotification } = require('../socket/hub');
    emitNotification(userId, {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      link: notification.link,
      createdAt: notification.createdAt
    });

    res.json({
      success: true,
      notification
    });
  } catch (error) {
    console.error('[NOTIFICATIONS] Failed to create notification:', error);
    res.status(500).json({ error: 'Failed to create notification' });
  }
});

// PUT /api/notifications/:id - Mark notification as read
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const notification = await prisma.notification.findFirst({
      where: { id, userId }
    });

    if (!notification) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: { read: true }
    });

    res.json({
      success: true,
      notification: updated
    });
  } catch (error) {
    console.error('[NOTIFICATIONS] Failed to mark as read:', error);
    res.status(500).json({ error: 'Failed to mark notification as read' });
  }
});

module.exports = router;
