const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.$queryRaw`SELECT 1`
  .then((r) => { console.log('DB OK'); return p.$disconnect(); })
  .catch((e) => { console.log('DB FAIL:', e.message); process.exit(0); });
