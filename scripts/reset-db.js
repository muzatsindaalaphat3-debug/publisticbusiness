const bcrypt = require('bcryptjs');
require('dotenv').config();
const prisma = require('../src/prisma');

async function main() {
  const models = [
    'aiUsage','auditLog','invoice','subscription','referral','jobMessage','jobApplication','job',
    'withdrawal','notification','chatMessage','helpMessage','productShare','productView','productComment','productLike',
    'sellerFollow','friendRequest','postRepost','postComment','postLike','order','banner','scheduledPost',
    'socialAccount','transaction','post','media','product','systemSetting','user'
  ];
  for (const m of models) {
    try { await prisma[m].deleteMany({}); console.log('cleared', m); }
    catch (e) { console.log('skip', m, e.message); }
  }

  const admin = await prisma.user.create({
    data: {
      name: 'Publistic Admin',
      email: 'publisticbusiness@gmail.com',
      phone: '0788000001',
      password: await bcrypt.hash('200800@1', 12),
      role: 'ADMIN',
      status: 'VERIFIED',
      emailConfirmed: true,
      phoneConfirmed: true,
      isActive: true,
      walletBalance: 0,
      dailyDeduction: 0,
      language: 'rw',
      businessName: 'Publistic Business',
      location: 'Kigali'
    }
  });
  const seller = await prisma.user.create({
    data: {
      name: 'Muzatsinda Alaphat',
      email: 'muzatsindaalaphat3@gmail.com',
      phone: '0788000002',
      password: await bcrypt.hash('200800@1', 12),
      role: 'SELLER',
      status: 'VERIFIED',
      emailConfirmed: true,
      phoneConfirmed: true,
      isActive: true,
      walletBalance: 0,
      dailyDeduction: 0,
      language: 'rw',
      businessName: 'Muzatsinda Shop',
      businessType: 'retail',
      location: 'Kigali',
      storeSlug: 'muzatsinda-shop',
      referralCode: 'MUZATSINDA'
    }
  });
  const client = await prisma.user.create({
    data: {
      name: 'Publistic Client',
      email: 'client@publistic.rw',
      phone: '0788000003',
      password: await bcrypt.hash('200800@1', 12),
      role: 'CLIENT',
      status: 'VERIFIED',
      emailConfirmed: true,
      phoneConfirmed: true,
      isActive: true,
      walletBalance: 0,
      dailyDeduction: 0,
      language: 'rw',
      location: 'Kigali'
    }
  });

  const settings = [
    ['DAILY_SUBSCRIPTION_RATE','0','Legacy daily rate (disabled; monthly plans are used)'],
    ['footer_about',"Urubuga rw'ikoranabuhanga rufasha abacuruzi bato mu Rwanda kohereza kuri social media no kumenyekanisha ibicuruzwa byabo ku mbuga nkoranyambaga.",'About'],
    ['footer_phone','+250 788 546 895','Phone'],
    ['footer_email','publisticbusiness@gmail.com','Email'],
    ['footer_copyright','&copy; 2026 Publistic Business. All rights reserved.','Copyright'],
    ['footer_address','Kigali, Rwanda','Address'],
    ['social_facebook','https://facebook.com/publisticbusiness','Facebook link'],
    ['social_instagram','https://instagram.com/publisticbusiness','Instagram link'],
    ['social_tiktok','https://tiktok.com/@publisticbusiness','TikTok link'],
    ['social_whatsapp','https://wa.me/250788546895','WhatsApp link'],
    ['social_twitter','','Twitter/X link (unused)'],
    ['social_youtube','https://www.youtube.com/@publisticbusiness','YouTube channel link'],
    ['admin_paypack_phone','+250 788 546 895','Admin phone number for Paypack cash-out'],
    ['PAYPACK_MERCHANT_BALANCE','0','Paypack merchant balance'],
    ['supportPhone','+250 788 546 895','Support / help phone number']
  ];
  for (const [key, value, description] of settings) {
    await prisma.systemSetting.create({ data: { key, value, description } });
  }

  console.log('created:', { admin: admin.email, seller: seller.email, client: client.email });
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
