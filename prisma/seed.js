// ============================================
// PUBLICTIC BUSINESS - Seed Data
// ============================================
// Run this: node prisma/seed.js

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
require('dotenv').config();

// Use the shared client so the SQLite JSON-field serialization hooks apply.
const prisma = require('../src/prisma');

async function main() {
  console.log('[SEED] Seeding Publistic Business database...\n');

  // Create demo seller (dev/test seed only; existing accounts are never overwritten)
  const demoPassword = process.env.DEMO_SEED_PASSWORD || 'DemoPass123!';
  const hashedPassword = await bcrypt.hash(demoPassword, 12);

  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@publistic.rw' },
    update: {},
    create: {
      name: 'Demo Seller',
      email: 'demo@publistic.rw',
      phone: '0788000000',
      password: hashedPassword,
      role: 'SELLER',
      businessName: 'Demo Shop Rwanda',
      businessType: 'fashion',
      location: 'Kigali',
      walletBalance: 5000,
      dailyDeduction: 0,
      status: 'VERIFIED',
      emailConfirmed: true,
      phoneConfirmed: true,
      subscriptionTier: 'growth',
      subscriptionExpiry: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      continuousActiveDays: 5,
      language: 'rw',
      storeSlug: 'demo-shop-rwanda',
      referralCode: 'DEMOSHOP'
    }
  });

  console.log('[OK] Demo user ready:', demoUser.name, '(' + demoUser.email + ')');
  console.log(process.env.DEMO_SEED_PASSWORD ? '   Password: (from DEMO_SEED_PASSWORD)' : '   Password: DemoPass123! (dev seed default)');
  console.log('   Wallet: 5000 RWF\n');

  // Create admin. Set ADMIN_PASSWORD for a known value. In non-production
  // environments without ADMIN_PASSWORD, use a documented dev-only default so
  // local tests can authenticate; production must set ADMIN_PASSWORD explicitly.
  // Existing accounts are never overwritten.
  const devDefaultAdminPassword = process.env.NODE_ENV === 'production' ? null : 'AdminPass123!';
  const generatedAdminPassword = process.env.ADMIN_PASSWORD
    ? null
    : (devDefaultAdminPassword || crypto.randomBytes(12).toString('base64url'));
  const adminPassword = await bcrypt.hash(process.env.ADMIN_PASSWORD || generatedAdminPassword, 12);

  const admin = await prisma.user.upsert({
    where: { email: 'publisticbusiness@gmail.com' },
    update: {},
    create: {
      name: 'Admin',
      email: 'publisticbusiness@gmail.com',
      phone: '0700000000',
      password: adminPassword,
      role: 'ADMIN',
      businessName: 'Publistic Business Admin',
      location: 'Kigali',
      walletBalance: 100000,
      status: 'VERIFIED',
      emailConfirmed: true,
      phoneConfirmed: true,
      language: 'en'
    }
  });

  console.log('[OK] Admin created:', admin.name, '(' + admin.email + ')');
  if (process.env.ADMIN_PASSWORD) {
    console.log('   Password: (from ADMIN_PASSWORD)\n');
  } else if (process.env.NODE_ENV === 'production') {
    console.log('   Generated password (save it now): ' + generatedAdminPassword + '\n');
  } else {
    console.log('   Password: ' + generatedAdminPassword + ' (dev seed default; set ADMIN_PASSWORD to override)\n');
  }

  // Create sample posts
  const samplePosts = [
    {
      title: 'Fresh Maize Harvest',
      caption: '🌾 Freshly harvested maize now available!\n\nQuality products for your business.\n📞 Contact: +250 788 000 000\n\n#PublisticBusiness #Rwanda #FarmFresh',
      imageUrl: 'https://picsum.photos/seed/maize/800/600',
      videoUrl: 'https://www.w3schools.com/html/mov_bbb.mp4',
      platforms: ['facebook', 'instagram'],
      status: 'posted',
      postedAt: new Date()
    },
    {
      title: 'Fashion Sale - This Week',
      caption: '👗 Fashion items on sale this week!\n\nGreat prices for retailers.\n📍 Kigali, Rwanda\n\n#PublisticBusiness #Fashion #Sale',
      imageUrl: 'https://picsum.photos/seed/fashion/800/600',
      videoUrl: 'https://www.w3schools.com/html/mov_bbb.mp4',
      platforms: ['facebook', 'whatsapp'],
      status: 'draft'
    }
  ];

  for (const post of samplePosts) {
    await prisma.post.create({
      data: { ...post, userId: demoUser.id }
    });
  }

  console.log('[OK] Sample posts created:', samplePosts.length);

  // ============================================
  // System Settings (Footer + Global + Daily rate)
  // ============================================
  const systemSettings = [
    ['job_approval_required', 'false', 'If true, new job listings require admin approval before becoming visible'],
    ['DAILY_SUBSCRIPTION_RATE', '0', 'Legacy daily rate (disabled; monthly plans are used)'],
    ['footer_about', 'Urubuga rw\'ikoranabuhanga rufasha abacuruzi bato mu Rwanda kohereza kuri social media no kumenyekanisha ibicuruzwa byabo ku mbuga nkoranyambaga.', 'Amakuru yerekeye urubuga muri footer'],
    ['footer_phone', '+250 788 546 895', 'Telefone iri muri footer'],
    ['footer_email', 'info@publistic.rw', 'Email iri muri footer'],
    ['footer_copyright', '&copy; 2026 Publistic Business. All rights reserved.', 'Umutwe wabigenga mu nzibacyuho (copyright)'],
    ['footer_address', 'Kigali, Rwanda', 'Ahantu iri muri footer'],
    ['social_facebook', 'https://facebook.com/publisticbusiness', 'Facebook link'],
    ['social_instagram', 'https://instagram.com/publisticbusiness', 'Instagram link'],
    ['social_tiktok', 'https://tiktok.com/@publisticbusiness', 'TikTok link'],
    ['social_whatsapp', 'https://wa.me/250788546895', 'WhatsApp link'],
    ['social_twitter', 'https://twitter.com/publisticbusiness', 'Twitter/X link'],
    ['social_youtube', '', 'YouTube channel link (leave empty if none)'],
    ['admin_paypack_phone', '+250 788 546 895', 'Admin phone number for Paypack cash-out'],
    ['PAYPACK_MERCHANT_BALANCE', '0', 'Paypack merchant balance available for admin cash-out'],
    ['supportPhone', '+250 788 546 895', 'Support / help phone number']
  ];

  for (const [key, value, description] of systemSettings) {
    await prisma.systemSetting.upsert({
      where: { key },
      update: {},
      create: { key, value, description }
    });
  }

  console.log('[OK] System settings created:', systemSettings.length);

  // Normalize existing roles to uppercase (ADMIN | SELLER | CLIENT)
  const roleUpdate = await prisma.$transaction([
    prisma.user.updateMany({ where: { role: { equals: 'seller' } }, data: { role: 'SELLER' } }),
    prisma.user.updateMany({ where: { role: { equals: 'admin' } }, data: { role: 'ADMIN' } }),
    prisma.user.updateMany({ where: { role: { equals: 'client' } }, data: { role: 'CLIENT' } })
  ]);
  console.log('[OK] Roles normalized:', roleUpdate.map(r => r.count).join('/'));

  console.log('\n[DONE] Seeding complete!');
  console.log('   Run: npm run dev');
  console.log('   Open: http://localhost:3000');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
