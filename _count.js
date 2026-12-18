const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const users = await p.user.findMany({ select: { id: true, name: true, role: true, location: true, businessName: true, email: true, avatar: true } });
  const products = await p.product.findMany({ select: { id: true, name: true, imageUrl: true, videoUrl: true, userId: true, category: true } });
  const posts = await p.post.count();
  console.log(JSON.stringify({ users, products, posts }, null, 2));
  await p.$disconnect();
})();
