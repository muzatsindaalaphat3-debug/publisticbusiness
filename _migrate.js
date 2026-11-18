const prisma = require('./src/prisma');
(async () => {
  try {
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ProductComment" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "productId" TEXT NOT NULL,
      "text" TEXT NOT NULL,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ProductComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "ProductComment_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`);
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "ProductComment_productId_createdAt_idx" ON "ProductComment"("productId", "createdAt")');
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SellerFollow" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "followerId" TEXT NOT NULL,
      "sellerId" TEXT NOT NULL,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SellerFollow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "SellerFollow_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`);
    await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS "SellerFollow_followerId_sellerId_key" ON "SellerFollow"("followerId", "sellerId")');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "SellerFollow_sellerId_createdAt_idx" ON "SellerFollow"("sellerId", "createdAt")');
    console.log('tables ok');
    const cols = await prisma.$queryRawUnsafe('PRAGMA table_info("Order")');
    const names = cols.map(c => c.name);
    if (!names.includes('intent')) {
      await prisma.$executeRawUnsafe('ALTER TABLE "Order" ADD COLUMN "intent" TEXT NOT NULL DEFAULT \'apply\'');
      console.log('intent added');
    }
    if (!names.includes('quantity')) {
      await prisma.$executeRawUnsafe('ALTER TABLE "Order" ADD COLUMN "quantity" INTEGER');
      console.log('quantity added');
    }
    console.log((await prisma.$queryRawUnsafe('PRAGMA table_info("Order")')).map(c => c.name));
    await prisma.$disconnect();
  } catch (e) {
    console.error(e);
    await prisma.$disconnect();
  }
})();
