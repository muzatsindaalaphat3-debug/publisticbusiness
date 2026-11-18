// Rwandan mobile numbers accepted by Paypack: 10 digits starting with
// 078, 079, 072 or 073. International +250/250 forms are normalised first.
const RWANDA_PREFIXES = ['078', '079', '072', '073'];

function normalizeRwandanPhone(value) {
  let phone = String(value == null ? '' : value).replace(/[\s\-().]/g, '').trim();
  if (/^\+250/.test(phone)) phone = '0' + phone.slice(4);
  else if (/^250/.test(phone)) phone = '0' + phone.slice(3);
  return phone;
}

function isRwandanPhone(value) {
  const phone = normalizeRwandanPhone(value);
  return /^\d{10}$/.test(phone) && RWANDA_PREFIXES.includes(phone.slice(0, 3));
}

module.exports = { normalizeRwandanPhone, isRwandanPhone, RWANDA_PREFIXES };
