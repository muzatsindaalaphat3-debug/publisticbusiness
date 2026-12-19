const fs = require('fs');
const p = 'public/js/dashboard.js';
let s = fs.readFileSync(p, 'utf8');
const old = `  var toneChips = [
    { key: 'friendly', label: studioLang === 'rw' ? 'Friendly' : 'Friendly' },
    { key: 'professional', label: 'Professional' },
    { key: 'playful', label: studioLang === 'rw' ? 'Playful' : 'Playful' }
  ];`;
const neu = `  var toneChips = [
    { key: 'friendly', label: (studioLang === 'rw' ? 'Inshuti' : (studioLang === 'fr' ? 'Amical' : 'Friendly')) + ' - Free', price: 0 },
    { key: 'professional', label: 'Professional - 1 RWF', price: 1 },
    { key: 'playful', label: 'Playful - 1.5 RWF', price: 1.5 }
  ];`;
if (!s.includes(old)) { console.log('NOTFOUND'); process.exit(2); }
fs.writeFileSync(p, s.replace(old, neu));
console.log('ok');
