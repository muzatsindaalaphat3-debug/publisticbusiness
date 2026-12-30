const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const dbCurrent = path.join(process.cwd(), 'prisma', 'dev.db');
const dbBackup = path.join(process.cwd(), 'prisma', 'dev.db.backup_.db');

const fileCurrent = fs.readFileSync(dbCurrent);
const fileBackup = fs.readFileSync(dbBackup);

console.log('=== File Validation ===');
console.log('Current dev.db exists:', fs.existsSync(dbCurrent));
console.log('Backup dev.db.backup_.db exists:', fs.existsSync(dbBackup));
console.log('Current file size:', fileCurrent.length, 'bytes');
console.log('Backup file size:', fileBackup.length, 'bytes');
console.log('Header check current:', fileCurrent.slice(0, 16).toString('hex') === '53514c69746520666f726d6174203300' ? 'valid SQLite' : 'invalid');
console.log('Header check backup:', fileBackup.slice(0, 16).toString('hex') === '53514c69746520666f726d6174203300' ? 'valid SQLite' : 'invalid');

// Count tables by finding CREATE TABLE statements
const contentCurrent = fileCurrent.toString('utf8');
const contentBackup = fileBackup.toString('utf8');

// Count tables by finding CREATE TABLE statements
const tablesCurrent = contentCurrent.match(/CREATE TABLE "(\w+)"/g) || [];
const tablesBackup = contentBackup.match(/CREATE TABLE "(\w+)"/g) || [];

const uniqueCurrent = [...new Set(tablesCurrent.map(t => t.match(/"(\w+)"/)[1]))];
const uniqueBackup = [...new Set(tablesBackup.map(t => t.match(/"(\w+)"/[1]))];