const { exec } = require('child_process');
const dbPath = './prisma/dev.db';
const cmd = `sqlite3 "${dbPath}" "PRAGMA integrity_check; SELECT count(*) as user_count FROM User; SELECT count(*) as product_count FROM Product; SELECT count(*) as subscription_count FROM Subscription; SELECT count(*) as transaction_count FROM Transaction; SELECT count(*) as socialaccount_count FROM SocialAccount; SELECT count(*) as notification_count FROM Notification;"`;
exec(cmd, (err, stdout, stderr) => {
  if (err) {
    console.error('stderr:', err.message);
    return;
  }
  if (stderr) {
    console.error('stderr output:', stderr);
  }
  console.log('stdout:', stdout);
});