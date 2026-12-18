// ============================================
// LOCAL CAPTION FALLBACK
// Builds a usable caption when the AI provider is
// unavailable (bad key, no credits, offline, ...).
// No external calls, no secrets, deterministic output.
// ============================================

const HASHTAGS = {
  facebook: '#PublisticBusiness #Rwanda #SmallBusiness',
  instagram: '#PublisticBusiness #Rwanda #SmallBusiness #InstaShop #IgRwanda',
  tiktok: '#PublisticBusiness #Rwanda #Trending #SmallBusiness',
  youtube: '#PublisticBusiness #Rwanda #YouTube #SmallBusiness',
  whatsapp: '#PublisticBusiness #Rwanda'
};

const CATEGORY_HINTS = {
  rw: {
    food: 'ibiribwa bishya kandi bitoza umubiri',
    fashion: "imyenda n'ibikoresho byo kwambara byiza kandi biramba",
    electronics: 'ibikoresho bya elegitoroniki byizewe kandi bifite ubwiza',
    beauty: 'ibikoresho byo kwirimbisha byiza kandi byoroshye gukoresha',
    agriculture: "umusaruro w'ubuhinzi ushyize imbere ubuziranenge",
    services: 'serivisi zihari kugufasha mu buryo bworoshye',
    general: 'ibicuruzwa byiza kandi bihari ubu'
  },
  en: {
    food: 'fresh, great-quality food',
    fashion: 'quality, long-lasting clothing and accessories',
    electronics: 'reliable, well-made electronics',
    beauty: 'quality beauty products that are easy to use',
    agriculture: 'fresh, high-quality farm produce',
    services: 'a service that is ready to help you',
    general: 'a great product that is available right now'
  },
  fr: {
    food: 'des produits frais et de grande qualité',
    fashion: 'des vêtements et accessoires de qualité, durables',
    electronics: 'des appareils électroniques fiables et bien conçus',
    beauty: 'des produits de beauté de qualité, faciles à utiliser',
    agriculture: 'des produits agricoles frais et de qualité',
    services: 'un service prêt à vous accompagner',
    general: 'un excellent produit disponible dès maintenant'
  }
};

const CTA = {
  rw: {
    facebook: 'Sura paji yacu ubu ubone ibisobanuro byuzuye, cyangwa utwandikire ubutumwa.',
    instagram: 'Kanda "Message" cyangwa utwandikire ubu kugira ngo ubone ibisobanuro.',
    tiktok: 'Reba amashusho yacu, unyandikire niba ubishaka.',
    youtube: 'Sura channel yacu ya YouTube, urebe videwo hanyuma utwandikire.',
    whatsapp: 'Twandikire kuri WhatsApp ubu kugira ngo tubone ibyo ukeneye.'
  },
  en: {
    facebook: 'Visit our page for full details or send us a message.',
    instagram: 'Tap "Message" or DM us now for more details.',
    tiktok: 'Check out our videos and message us if you are interested.',
    youtube: 'Watch the full video on our YouTube channel, then message us to order.',
    whatsapp: 'Send us a WhatsApp message now for more details.'
  },
  fr: {
    facebook: 'Visitez notre page pour tous les détails ou envoyez-nous un message.',
    instagram: 'Appuyez sur « Message » ou écrivez-nous pour plus de détails.',
    tiktok: 'Regardez nos vidéos et écrivez-nous si cela vous intéresse.',
    youtube: 'Regardez notre vidéo sur YouTube, puis écrivez-nous pour commander.',
    whatsapp: 'Écrivez-nous sur WhatsApp pour plus de détails.'
  }
};

const CLOSING = {
  rw: 'Murakoze cyane!',
  en: 'Thank you!',
  fr: 'Merci beaucoup !'
};

function normalizeLanguage(value) {
  const lang = String(value || '').toLowerCase();
  return ['rw', 'en', 'fr'].includes(lang) ? lang : 'rw';
}

function normalizePlatform(value) {
  const platform = String(value || '').toLowerCase();
  return HASHTAGS[platform] ? platform : 'facebook';
}

function pickCategory(productType, description) {
  const text = `${productType || ''} ${description || ''}`.toLowerCase();
  const keys = ['food', 'fashion', 'electronics', 'beauty', 'agriculture', 'services'];
  for (const key of keys) {
    if (text.includes(key)) return key;
  }
  const synonyms = {
    food: ['restaurant', 'meal', 'drink', 'snack', 'cake', 'ibiribwa', 'chakula'],
    fashion: ['cloth', 'dress', 'shoe', 'bag', 'imyenda', 'habillement'],
    electronics: ['phone', 'laptop', 'tv', 'gadget', 'telefone', 'ordinateur'],
    beauty: ['cosmetic', 'skincare', 'hair', 'parfum', 'ubwiza'],
    agriculture: ['farm', 'seed', 'crop', 'ubuhinzi', 'agricole'],
    services: ['service', 'repair', 'delivery', 'serivisi']
  };
  for (const [key, words] of Object.entries(synonyms)) {
    if (words.some((word) => text.includes(word))) return key;
  }
  return 'general';
}

/**
 * Build a human-readable caption from the seller's own product details.
 *
 * @param {{productName?:string, productType?:string, description?:string, language?:string, platform?:string, tone?:string}} input
 * @returns {string}
 */
function buildFallbackCaption(input = {}) {
  const productName = String(input.productName || '').trim().replace(/\s+/g, ' ');
  const description = String(input.description || '').trim().replace(/\s+/g, ' ');
  const language = normalizeLanguage(input.language);
  const platform = normalizePlatform(input.platform);
  const category = pickCategory(input.productType, description);
  const hint = CATEGORY_HINTS[language][category];

  const name = productName || (language === 'rw' ? 'Igicuruzwa cyacu' : language === 'fr' ? 'Notre produit' : 'Our product');
  const detail = description && description.toLowerCase() !== productName.toLowerCase() ? description : '';

  const parts = [name];

  if (detail) parts.push(detail);

  const lead = {
    rw: `Iki gicuruzwa ni ${hint}.`,
    en: `This is ${hint}.`,
    fr: `Nous proposons ${hint}.`
  }[language];
  parts.push(lead);

  parts.push(CTA[language][platform]);
  parts.push(CLOSING[language]);
  parts.push(HASHTAGS[platform]);

  return parts.join('\n\n');
}

module.exports = {
  buildFallbackCaption,
  HASHTAGS
};
