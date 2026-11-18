// ============================================
// ORDERS ROUTES - Client applies to buy a product;
// Seller replies; both get notifications; admin sees all
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, requireRole } = require('../middleware/auth');

const prisma = require('../prisma');
const { emitDashboardActivity, emitDashboardStats } = require('../utils/realtime');
const { emitToUser } = require('../socket/hub');

// Helper: create a notification
async function addNotification(userId, title, message, type, link) {
  try {
    await prisma.notification.create({ data: { userId, title, message, type: type || 'system', link: link || null } });
  } catch (e) {
    console.error('Notification error:', e.message);
  }
}

// intent/quantity live in columns added alongside the Prisma schema. Read them
// with raw SQL so this route works with older generated Prisma clients too.
async function attachOrderIntent(orders) {
  if (!orders.length) return orders;
  const placeholders = orders.map(() => '?').join(',');
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "id" AS id, "intent" AS intent, "quantity" AS quantity FROM "Order" WHERE "id" IN (${placeholders})`,
    ...orders.map((order) => order.id)
  );
  const byId = {};
  rows.forEach((row) => {
    byId[row.id] = { intent: row.intent || 'apply', quantity: row.quantity == null ? null : Number(row.quantity) };
  });
  orders.forEach((order) => {
    const extra = byId[order.id] || { intent: 'apply', quantity: null };
    order.intent = extra.intent;
    order.quantity = extra.quantity;
  });
  return orders;
}

// Total price of an order (unit price x quantity), when the item has a price.
function withTotals(order) {
  const unit = order.product && order.product.price != null ? Number(order.product.price) : null;
  const quantity = order.quantity && order.quantity > 0 ? Number(order.quantity) : 1;
  return {
    ...order,
    unitPrice: unit,
    total: unit === null ? null : unit * quantity
  };
}

// POST /api/orders - CLIENT applies for or buys a product
router.post('/', authMiddleware, requireRole('CLIENT'), async (req, res) => {
  try {
    const { productId } = req.body;
    const intent = req.body.intent === 'buy' ? 'buy' : 'apply';
    const quantityRaw = Number(req.body.quantity);
    const quantity = Number.isFinite(quantityRaw) && quantityRaw > 0
      ? Math.min(Math.floor(quantityRaw), 1000)
      : null;
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';

    if (!productId) return res.status(400).json({ error: 'Product is required' });

    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) return res.status(404).json({ error: 'Product not found' });
    if (!product.isAvailable) return res.status(400).json({ error: 'Ntibikiboneka (Product unavailable)' });
    if (product.userId === req.userId) return res.status(400).json({ error: 'You cannot order your own post' });

    const order = await prisma.order.create({
      data: {
        productId,
        clientId: req.userId,
        sellerId: product.userId,
        message: message || null
      }
    });

    await prisma.$executeRawUnsafe(
      'UPDATE "Order" SET "intent" = ?, "quantity" = ? WHERE "id" = ?',
      intent,
      quantity,
      order.id
    );

    const isBuy = intent === 'buy';
    const qtyText = quantity ? ` (${quantity} pcs)` : '';
    await addNotification(
      product.userId,
      isBuy ? 'Igituruzwa gishya cyaguzwe' : 'Umusabe mushya',
      isBuy
        ? `Umukiriya yaguze "${product.name}"${qtyText}. Menyesha uko azabona ibicuruzwa.`
        : `Umukiriya yasabye "${product.name}"${qtyText}. Subiza kugira ngo aguhe amakuru.`,
      'order',
      '/dashboard#orders'
    );

    // Push the new order straight to the seller's live dashboard.
    try {
      const client = await prisma.user.findUnique({
        where: { id: req.userId },
        select: { id: true, name: true, businessName: true, avatar: true }
      });
      const actor = client || { id: req.userId, name: 'Umukiriya' };
      const actorName = actor.businessName || actor.name || 'Umukiriya';
      emitDashboardActivity(product.userId, {
        id: `order-${order.id}`,
        type: 'order',
        category: 'sales',
        title: `${actorName} ${isBuy ? 'yaguze' : 'yasabye'} ${product.name}`,
        message: message || (quantity ? `${quantity} pcs` : 'Order nshya itegereje igisubizo.'),
        at: order.createdAt,
        link: '/dashboard#orders',
        actor,
        entity: { orderId: order.id, productId: product.id },
        status: order.status
      });
      const pendingOrders = await prisma.order.count({
        where: { sellerId: product.userId, status: 'pending' }
      });
      emitDashboardStats(product.userId, { pendingOrders });
      emitToUser(product.userId, 'order:changed', {
        action: 'created',
        id: order.id,
        productId: product.id,
        status: order.status,
        intent,
        at: new Date().toISOString()
      });
    } catch (emitError) {
      console.error('Order realtime emit error:', emitError.message);
    }

    res.json({
      success: true,
      message: isBuy
        ? 'Ibyo wagombaga kugura byoherejwe! Umucuruzi azakumenyesha uko wahura.'
        : 'Wasabye igicuruzwa! Umucuruzi azagusubiza.',
      order: { id: order.id, status: order.status, intent, quantity }
    });
  } catch (error) {
    console.error('Order create error:', error);
    res.status(500).json({ error: 'Failed to submit your request' });
  }
});

// GET /api/orders/mine - CLIENT's orders with product + seller
router.get('/mine', authMiddleware, async (req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: { clientId: req.userId },
      include: {
        product: {
          select: { id: true, name: true, price: true, currency: true, imageUrl: true, images: true, videoUrl: true }
        },
        client: { select: { name: true, avatar: true } },
        seller: { select: { id: true, businessName: true, name: true, avatar: true, phone: true, email: true, location: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    await attachOrderIntent(orders);
    res.json({ success: true, orders: orders.map(withTotals) });
  } catch (error) {
    console.error('My orders error:', error);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// GET /api/orders/seller - SELLER's received orders
router.get('/seller', authMiddleware, requireRole('SELLER'), async (req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: { sellerId: req.userId },
      include: {
        product: { select: { id: true, name: true, price: true, imageUrl: true, images: true } },
        client: { select: { name: true, avatar: true, phone: true, email: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    await attachOrderIntent(orders);
    res.json({ success: true, orders });
  } catch (error) {
    console.error('Seller orders error:', error);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// GET /api/orders/admin - ADMIN sees all orders
router.get('/admin', authMiddleware, requireRole('ADMIN'), async (req, res) => {
  try {
    const { status } = req.query;
    const where = status ? { status } : {};

    const orders = await prisma.order.findMany({
      where,
      include: {
        product: { select: { id: true, name: true, price: true, imageUrl: true, images: true } },
        client: { select: { name: true, avatar: true, phone: true } },
        seller: { select: { businessName: true, name: true, avatar: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    await attachOrderIntent(orders);
    res.json({ success: true, orders });
  } catch (error) {
    console.error('Admin orders error:', error);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// PUT /api/orders/:id/cancel - CLIENT cancels their own pending order
router.put('/:id/cancel', authMiddleware, async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { product: { select: { name: true } } }
    });

    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.clientId !== req.userId) return res.status(403).json({ error: 'Not authorized' });
    if (order.status !== 'pending') {
      return res.status(400).json({ error: 'Only a pending order can be cancelled' });
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: { status: 'cancelled', repliedAt: new Date() }
    });

    await addNotification(
      order.sellerId,
      'Umusabe wahitswe',
      `Umukiriya yahitswe igicuruzwa "${order.product.name}".`,
      'order',
      '/dashboard#orders'
    );

    // The seller dashboard refreshes its pending counter straight away.
    try {
      const pendingOrders = await prisma.order.count({
        where: { sellerId: order.sellerId, status: 'pending' }
      });
      emitDashboardStats(order.sellerId, { pendingOrders });
      emitToUser(order.sellerId, 'order:changed', {
        action: 'cancelled',
        id: order.id,
        status: 'cancelled',
        at: new Date().toISOString()
      });
      emitToUser(order.clientId, 'order:changed', {
        action: 'cancelled',
        id: order.id,
        status: 'cancelled',
        at: new Date().toISOString()
      });
    } catch (emitError) {
      console.error('Order stats emit error:', emitError.message);
    }

    res.json({ success: true, message: 'Umusabe wahitswe.', order: updated });
  } catch (error) {
    console.error('Order cancel error:', error);
    res.status(500).json({ error: 'Failed to cancel the order' });
  }
});

// PUT /api/orders/:id - SELLER updates status + reply
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, reply } = req.body;

    const order = await prisma.order.findUnique({
      where: { id },
      include: { product: { select: { name: true } } }
    });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    // Only the receiving seller (or admin) can update
    if (req.userRole !== 'ADMIN' && order.sellerId !== req.userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    if (status && !['pending', 'accepted', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const data = {};
    if (status) data.status = status;
    if (reply !== undefined) data.reply = reply;
    if (status || reply !== undefined) data.repliedAt = new Date();

    const updated = await prisma.order.update({ where: { id }, data });

    // Notify client of the reply
    const title = status === 'accepted'
      ? 'Umucuruzi yemeye ibyo wasabye!'
      : status === 'rejected'
        ? 'Umucuruzi ntiyemeye ibyo wasabye'
        : 'Umucuruzi yagusubije';

    await addNotification(
      order.clientId,
      title,
      reply || `Pour ${order.product.name} - status: ${status}`,
      'reply',
      '/client#orders'
    );

    // Keep the seller's live "pending orders" counter accurate in every tab.
    try {
      const pendingOrders = await prisma.order.count({
        where: { sellerId: order.sellerId, status: 'pending' }
      });
      emitDashboardStats(order.sellerId, { pendingOrders });
    } catch (emitError) {
      console.error('Order stats emit error:', emitError.message);
    }

    // Push the new status to the buyer's open marketplace tab so the order
    // card updates without a refresh.
    try {
      const liveOrder = await prisma.order.findUnique({
        where: { id: order.id },
        include: {
          product: { select: { id: true, name: true, price: true, currency: true, imageUrl: true, images: true, videoUrl: true } },
          seller: { select: { id: true, businessName: true, name: true, avatar: true, phone: true, email: true, location: true } }
        }
      });
      await attachOrderIntent([liveOrder]);
      emitToUser(order.clientId, 'order:update', withTotals(liveOrder));
      emitToUser(order.sellerId, 'order:changed', {
        action: 'updated',
        id: order.id,
        status: updated.status,
        at: new Date().toISOString()
      });
    } catch (emitError) {
      console.error('Order client emit error:', emitError.message);
    }

    res.json({ success: true, message: 'Order updated', order: updated });
  } catch (error) {
    console.error('Order update error:', error);
    res.status(500).json({ error: 'Failed to update order' });
  }
});

module.exports = router;