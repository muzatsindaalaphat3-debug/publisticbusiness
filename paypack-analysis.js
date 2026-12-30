const fs = require('fs');
const path = require('path');

const paypackRoute = path.join(__dirname, 'src', 'routes', 'paypack.js');
const paypackService = path.join(__dirname, 'src', 'services', 'paypack.js');
const index = path.join(__dirname, 'src', 'index.js');

console.log('=== PAYPACK ROUTE ===');
console.log(fs.readFileSync(paypackRoute, 'utf8').substring(0, 120));
console.log('...');
console.log('Webhook POST handler lines 104-115:');
const routeContent = fs.readFileSync(paypackRoute, 'utf8');
const lines = routeContent.split('\n');
for (let i = 103; i <= 115; i++) {
  console.log(`${i}: ${lines[i-1]}`);
}

console.log('\n=== PAYPAY SERVICE verifySignature ===');
const sp = fs.readFileSync(paypackService, 'utf8');
const lines2 = sp.split('\n');
for (let i = 188; i <= 205; i++) {
  console.log(`${i}: ${lines2[i-1]}`);
}

console.log('\n=== INDEX.JS raw body preservation ===');
const idx = fs.readFileSync(index, 'utf8');
const lines3 = idx.split('\n');
for (let i = 49; i <= 56; i++) {
  console.log(`${i}: ${lines3[i-1]}`);
}