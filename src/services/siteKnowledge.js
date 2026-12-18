// ============================================
// SITE KNOWLEDGE + LANGUAGE DETECTION
//
// Gives the AI a live, compact view of the platform (contact details,
// subscription plans, marketplace size and core policies) so it can answer
// questions about this site with real values instead of guessing.
//
// The database is read at most once per minute and every query is allowed to
// fail independently, so a missing table or a cold database never stops the
// assistant from replying.
// ============================================
const prisma = require('../prisma');

const CACHE_TTL_MS = 60 * 1000;

const PUBLIC_SETTING_KEYS = [
  'company_name',
  'system_name',
  'footer_about',
  'footer_phone',
  'footer_email',
  'footer_address',
  'footer_copyright',
  'supportPhone',
  'contactPhone',
  'phone',
  'social_facebook',
  'social_instagram',
  'social_tiktok',
  'social_whatsapp',
  'social_twitter',
  'social_youtube'
];

const PLATFORM_FACTS = [
  'Publistic Business is an AI-powered social-commerce platform that helps Rwandan small businesses sell online and on social media.',
  'Merchants get a public mini-store, a Post Studio (AI captions, hashtags, translation, scheduling, auto-posting), a marketplace, and a wallet.',
  'Every seller starts on the FREE plan and receives a 7-day free trial with full posting access at registration.',
  'Plans are billed monthly in Rwandan Francs (RWF).',
  'Wallet top-ups use Paypack, which handles both MTN MoMo and Airtel Money. A wallet is credited only after a verified payment; there is no free money and no way to bypass payment.',
  'Social publishing supports Facebook and Instagram, TikTok and YouTube (with the merchant\'s own connection) and WhatsApp share links.',
  'Buyers can browse products, favorite them, chat with merchants, place orders, and track notifications.',
  'Support is available through live chat, the Help form, and the support phone/email listed below.'
];

let cache = null;
let cacheAt = 0;
let inflight = null;

function clean(value) {
  return String(value == null ? '' : value).trim();
}

function truncate(value, max) {
  const text = clean(value);
  return text.length > max ? text.slice(0, max) + '…' : text;
}

function settingMap(settings) {
  const map = {};
  for (const item of settings || []) {
    if (item && item.key && item.value != null) map[item.key] = clean(item.value);
  }
  return map;
}

function safePlanFeatures(plan) {
  const features = Array.isArray(plan.features) ? plan.features.filter(Boolean) : [];
  return features.slice(0, 7).map((feature) => truncate(feature, 120));
}

function planLine(plan) {
  const price = Number(plan.priceRwf) || 0;
  const priceLabel = price > 0 ? `${price.toLocaleString('en-US')} RWF/month` : 'Free';
  const features = safePlanFeatures(plan);
  const extras = features.length ? ` — ${features.join('; ')}` : '';
  return `- ${truncate(plan.name || plan.code, 60)} (${truncate(plan.code, 30)}): ${priceLabel}${extras}`;
}

async function loadFromDatabase() {
  const [settingsRes, plansRes, productsRes, sellersRes] = await Promise.allSettled([
    prisma.systemSetting.findMany({ where: { key: { in: PUBLIC_SETTING_KEYS } } }),
    prisma.subscriptionPlan.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
    prisma.product.count({ where: { isAvailable: true } }),
    prisma.user.count({ where: { role: 'SELLER', isActive: true, deletedAt: null } })
  ]);

  const settings = settingsRes.status === 'fulfilled' ? settingMap(settingsRes.value) : {};
  const plans = plansRes.status === 'fulfilled' ? plansRes.value || [] : [];
  const products = productsRes.status === 'fulfilled' ? Number(productsRes.value) || 0 : null;
  const sellers = sellersRes.status === 'fulfilled' ? Number(sellersRes.value) || 0 : null;

  return { settings, plans, products, sellers };
}

function buildText({ settings, plans, products, sellers }) {
  const lines = [];
  lines.push('SITE INFORMATION (live values from the Publistic Business database — prefer these over guesses):');
  lines.push(`- Platform: ${settings.company_name || settings.system_name || 'Publistic Business'}`);
  if (settings.footer_about) lines.push(`- About: ${truncate(settings.footer_about, 400)}`);

  const phone = settings.supportPhone || settings.contactPhone || settings.footer_phone || settings.phone;
  const email = settings.footer_email;
  const address = settings.footer_address;
  const contact = [];
  if (phone) contact.push(`phone/support: ${truncate(phone, 60)}`);
  if (email) contact.push(`email: ${truncate(email, 80)}`);
  if (address) contact.push(`address: ${truncate(address, 120)}`);
  if (contact.length) lines.push(`- Contact: ${contact.join(' | ')}`);

  const social = [
    ['Facebook', settings.social_facebook],
    ['Instagram', settings.social_instagram],
    ['TikTok', settings.social_tiktok],
    ['WhatsApp', settings.social_whatsapp],
    ['X/Twitter', settings.social_twitter],
    ['YouTube', settings.social_youtube]
  ].filter(([, url]) => url).map(([name, url]) => `${name}: ${truncate(url, 120)}`);
  if (social.length) lines.push(`- Social: ${social.join(' | ')}`);

  if (products !== null || sellers !== null) {
    const parts = [];
    if (products !== null) parts.push(`${products} available product${products === 1 ? '' : 's'}`);
    if (sellers !== null) parts.push(`${sellers} active merchant${sellers === 1 ? '' : 's'}`);
    if (parts.length) lines.push(`- Marketplace now: ${parts.join(' from ')}.`);
  }

  if (plans.length) {
    lines.push('- Subscription plans (current, editable by the administrator):');
    for (const plan of plans.slice(0, 8)) lines.push(planLine(plan));
  }

  lines.push('- Key policies:');
  for (const fact of PLATFORM_FACTS) lines.push(`  * ${fact}`);

  return lines.join('\n');
}

function staticKnowledge() {
  return {
    settings: {},
    plans: [],
    products: null,
    sellers: null,
    text: buildText({ settings: {}, plans: [], products: null, sellers: null })
  };
}

async function getSiteKnowledge() {
  if (cache && Date.now() - cacheAt < CACHE_TTL_MS) return cache;
  if (inflight) return inflight;

  inflight = loadFromDatabase()
    .then((data) => {
      const payload = { ...data, text: buildText(data) };
      cache = payload;
      cacheAt = Date.now();
      inflight = null;
      return payload;
    })
    .catch((error) => {
      console.warn('[siteKnowledge] falling back to static facts:', error && error.message ? error.message : error);
      inflight = null;
      return staticKnowledge();
    });

  return inflight;
}

// Exposed for tests or an admin "refresh" action.
function invalidateSiteKnowledge() {
  cache = null;
  cacheAt = 0;
}

// --------------------------------------------
// LANGUAGE DETECTION
// Detects the language of the user's latest message so the assistant answers
// in the language the user actually used (Kinyarwanda, English or French).
// Falls back to the interface language when the message is too short.
// --------------------------------------------
const RW_WORDS = new Set([
  'muraho', 'murakoze', 'yego', 'oya', 'ndashaka', 'ndashakira', 'nshaka', 'shaka',
  'gute', 'kuki', 'ikibazo', 'ibibazo', 'icyo', 'iki', 'ibi', 'ubwo', 'ubu', 'none',
  'niba', 'kandi', 'ariko', 'cyane', 'kugura', 'gurisha', 'kugurisha', 'ibicuruzwa',
  'igicuruzwa', 'amafaranga', 'umukiriya', 'abakiriya', 'umucuruzi', 'abacuruzi',
  'ubucuruzi', 'akazi', 'umwuga', 'kwiga', 'ishuri', 'ubuzima', 'ubukungu',
  'kubona', 'kubona', 'gutangaza', 'tangaza', 'kwamamaza', 'ifoto', 'amafoto',
  'ubutumwa', 'vugana', 'mvugishe', 'mfasha', 'nfasha', 'nshobora', 'ushobora',
  'ntabwo', 'ntibishoboka', 'bishoboka', 'bite', ' gute', 'hehe', 'hano', 'hari',
  'nta', 'muri', 'kuri', 'ku', 'mu', 'ya', 'wa', 'cyangwa', 'kuko', 'kugira',
  'nk', 'nkuko', 'uko', 'ntegereje', 'mbere', 'nyuma', 'ejo', 'uyu', 'uwo',
  'iri', 'aya', 'abo', 'wowe', 'njye', 'twe', 'bo', 'ni', 'sibo', 'se',
  'mbona', 'ubona', 'abona', 'tubona', 'babona', 'menya', 'umenya', 'amenya'
]);

const FR_WORDS = new Set([
  'bonjour', 'salut', 'merci', 'comment', 'pourquoi', 'quand', 'où', 'quel', 'quelle',
  'quels', 'quelles', 'je', 'tu', 'il', 'elle', 'nous', 'vous', 'ils', 'elles',
  'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'notre', 'votre',
  'leur', 'est', 'sont', 'être', 'avoir', 'faites', 'faire', 'peux', 'peut',
  'pouvez', 'voudrais', 'veux', 'besoin', 'aider', 'aide', 's\'il', 'plaît',
  'produit', 'produits', 'vendre', 'vends', 'acheter', 'prix', 'entreprise',
  'petite', 'entreprise', 'réseaux', 'sociaux', 'publicité', 'client', 'clients',
  'avec', 'pour', 'dans', 'sur', 'les', 'des', 'une', 'un', 'et', 'ou', 'mais',
  'donc', 'car', 'chez', 'au', 'aux', 'du', 'de', 'la', 'le', 'ce', 'cette',
  'ces', 'qui', 'que', 'quoi', 'combien', 'quelqu\'un', 'chose', 'aussi', 'très',
  'bien', 'pas', 'ne', 'plus', 'moins', 'aujourd\'hui', 'demain', 'hier'
]);

const EN_WORDS = new Set([
  'hello', 'hi', 'hey', 'thanks', 'thank', 'please', 'how', 'what', 'why', 'when',
  'where', 'which', 'who', 'whom', 'whose', 'can', 'could', 'should', 'would',
  'will', 'shall', 'may', 'might', 'must', 'i', 'me', 'my', 'mine', 'you', 'your',
  'yours', 'he', 'him', 'his', 'she', 'her', 'hers', 'it', 'its', 'we', 'us',
  'our', 'ours', 'they', 'them', 'their', 'theirs', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'do', 'does', 'did', 'have', 'has', 'had', 'make',
  'need', 'want', 'help', 'sell', 'selling', 'buy', 'buying', 'business', 'product',
  'products', 'price', 'customer', 'customers', 'market', 'marketing', 'social',
  'media', 'facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp', 'caption', 'post',
  'posting', 'money', 'wallet', 'payment', 'plan', 'plans', 'account', 'start',
  'grow', 'better', 'best', 'good', 'and', 'or', 'but', 'with', 'for', 'from',
  'about', 'this', 'that', 'these', 'those', 'there', 'here', 'not', 'no', 'yes',
  'today', 'tomorrow', 'yesterday', 'someone', 'something', 'anything', 'explain'
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-zàâçéèêëîïôûùüÿñæœA-ZÀÂÇÉÈÊËÎÏÔÛÙÜŸÑ'-]+/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ''))
    .filter(Boolean);
}

function scoreLanguage(tokens, dictionary) {
  let score = 0;
  for (const token of tokens) {
    if (dictionary.has(token)) score += 1;
  }
  return score;
}

function normalizeLang(value) {
  return ['rw', 'en', 'fr'].includes(value) ? value : null;
}

function detectLanguage(text, fallback = 'rw') {
  const tokens = tokenize(text);
  if (tokens.length === 0) return normalizeLang(fallback) || 'en';

  const scores = {
    rw: scoreLanguage(tokens, RW_WORDS),
    en: scoreLanguage(tokens, EN_WORDS),
    fr: scoreLanguage(tokens, FR_WORDS)
  };

  // Accented French characters are a strong signal that the token lists miss.
  if (/[àâçéèêëîïôûùüÿœæ]/i.test(String(text || ''))) scores.fr += 2;

  const ranked = Object.keys(scores).sort((a, b) => scores[b] - scores[a]);
  const best = ranked[0];
  const second = ranked[1];

  if (scores[best] >= 2 && scores[best] > scores[second]) return best;
  if (scores[best] >= 1 && scores[best] > scores[second] && tokens.length <= 6) return best;

  return normalizeLang(fallback) || 'en';
}

function languageName(code) {
  if (code === 'rw') return 'Kinyarwanda';
  if (code === 'fr') return 'French';
  return 'English';
}

module.exports = {
  getSiteKnowledge,
  invalidateSiteKnowledge,
  detectLanguage,
  languageName,
  normalizeLang
};
