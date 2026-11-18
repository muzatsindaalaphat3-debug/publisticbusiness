// ============================================
// SUPPORT ROUTES - merchant support tickets
// Uses the existing HelpMessage table so the admin help desk keeps working.
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isEmail, isNonEmptyString, sanitizeText } = require('../utils/validate');

const prisma = require('../prisma');

router.use(authMiddleware);

// GET /api/support/tickets - my tickets
router.get('/tickets', async (req, res) => {
  try {
    const tickets = await prisma.helpMessage.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        subject: true,
        message: true,
        status: true,
        reply: true,
        createdAt: true
      }
    });
    res.json({ success: true, tickets });
  } catch (error) {
    console.error('[SUPPORT] list failed:', error.message);
    res.status(500).json({ error: 'Failed to load tickets' });
  }
});

// POST /api/support/tickets - open a ticket
router.post('/tickets', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { name: true, email: true }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const subject = sanitizeText(req.body.subject || 'Support request', 160);
    const message = sanitizeText(req.body.message, 5000);
    if (!isNonEmptyString(subject, 160) || !isNonEmptyString(message, 5000)) {
      return res.status(400).json({ error: 'Subject and message are required' });
    }

    const ticket = await prisma.helpMessage.create({
      data: {
        userId: req.userId,
        name: user.name,
        email: user.email,
        subject,
        message,
        status: 'pending'
      }
    });

    res.json({
      success: true,
      message: 'Ticket created. We will reply by email and in your dashboard.',
      ticket: {
        id: ticket.id,
        subject: ticket.subject,
        status: ticket.status,
        createdAt: ticket.createdAt
      }
    });
  } catch (error) {
    console.error('[SUPPORT] create failed:', error.message);
    res.status(500).json({ error: 'Failed to create ticket' });
  }
});

// GET /api/support/tickets/:id - my ticket detail
router.get('/tickets/:id', async (req, res) => {
  try {
    const ticket = await prisma.helpMessage.findFirst({
      where: { id: req.params.id, userId: req.userId },
      select: {
        id: true,
        subject: true,
        message: true,
        status: true,
        reply: true,
        createdAt: true
      }
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    res.json({ success: true, ticket });
  } catch (error) {
    res.status(500).json({ error: 'Failed to load ticket' });
  }
});

module.exports = router;
