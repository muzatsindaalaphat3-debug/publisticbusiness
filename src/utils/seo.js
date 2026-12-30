const { getPublicBaseUrl, toAbsoluteUrl, DEFAULT_PUBLIC_BASE_URL } = require('./publicUrl');
const { isSafeMediaReference } = require('./validate');
const { isAdSenseConfigured, generateScriptTag } = require('./adsense');

const SITE_NAME = 'Publistic Business';
const DEFAULT_TITLE = 'Publistic Business - Publish Your Business To The World';
const DEFAULT_DESCRIPTION = 'Publistic Business helps Rwandan merchants create online stores, publish products to social media and sell with mobile money.';
const DEFAULT_KEYWORDS = 'Publistic Business, Rwanda, online store, social commerce, ecommerce, mobile money, AI marketing, merchants, products';
const DEFAULT_IMAGE = '/og-default.png';

function text(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function absolute(value, reqOrBase) {
  if (!value) return '';
  const result = toAbsoluteUrl(value, reqOrBase || DEFAULT_PUBLIC_BASE_URL);
  if (result) return result;
  return String(value);
}

function safeJsonLd(value) {
  if (value == null) return '';
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function mediaList(value) {
  const list = [];
  if (isSafeMediaReference(value)) list.push(String(value).trim());
  if (value && typeof value === 'object' && !Array.isArray(value) && isSafeMediaReference(value.imageUrl)) {
    list.push(String(value.imageUrl).trim());
  }
  let extra = value && typeof value === 'object' && !Array.isArray(value) ? value.images : null;
  if (typeof extra === 'string') {
    try { extra = JSON.parse(extra); } catch (error) { extra = []; }
  }
  if (Array.isArray(extra)) {
    extra.forEach((item) => {
      if (isSafeMediaReference(item)) list.push(String(item).trim());
    });
  }
  return Array.from(new Set(list)).slice(0, 8);
}

function firstImage(value, reqOrBase) {
  const item = mediaList(value)[0] || DEFAULT_IMAGE;
  return absolute(item, reqOrBase);
}

function build(req, options) {
  const opts = options || {};
  const base = getPublicBaseUrl(req) || DEFAULT_PUBLIC_BASE_URL;
  const requestPath = req && req.originalUrl ? req.originalUrl.split('?')[0] : '/';
  const title = text(opts.title || DEFAULT_TITLE, 120) || DEFAULT_TITLE;
  const description = text(opts.description || DEFAULT_DESCRIPTION, 320) || DEFAULT_DESCRIPTION;
  const canonical = absolute(opts.canonical || requestPath, base);
  const image = absolute(opts.image || DEFAULT_IMAGE, base);
  const structured = opts.jsonLd == null ? null : (Array.isArray(opts.jsonLd) ? opts.jsonLd : [opts.jsonLd]);
  const adsenseScript = generateScriptTag();

  return {
    title,
    description,
    keywords: text(opts.keywords || DEFAULT_KEYWORDS, 300),
    canonical,
    url: canonical,
    image,
    imageAlt: text(opts.imageAlt || title, 160),
    type: opts.type || 'website',
    siteName: SITE_NAME,
    locale: 'rw_RW',
    twitterCard: opts.twitterCard || 'summary_large_image',
    robots: opts.robots || 'index, follow, max-image-preview:large',
    jsonLd: structured && structured.length ? safeJsonLd(structured.length === 1 ? structured[0] : structured) : '',
    adsense: adsenseScript
  };
}

function softwareApplicationJsonLd(req, canonical) {
  const base = getPublicBaseUrl(req) || DEFAULT_PUBLIC_BASE_URL;
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    description: DEFAULT_DESCRIPTION,
    url: canonical || absolute('/', base),
    image: absolute(DEFAULT_IMAGE, base),
    inLanguage: ['rw', 'en'],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'RWF',
      description: 'Free plan available for Rwandan merchants'
    }
  };
}

function breadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: (items || []).map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: text(item.name, 120),
      item: item.item
    }))
  };
}

function storeJsonLd(store, url, reqOrBase) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: text(store.name, 120),
    description: text(store.description, 320) || `Shop from ${store.name} on Publistic Business in Rwanda.`,
    url,
    image: firstImage(store.image, reqOrBase)
  };
  if (store.telephone) data.telephone = text(store.telephone, 40);
  if (store.location) data.address = { '@type': 'PostalAddress', addressLocality: text(store.location, 120), addressCountry: 'RW' };
  if (Array.isArray(store.socials) && store.socials.length) {
    data.sameAs = store.socials.map((item) => item && item.profileUrl).filter((item) => isSafeMediaReference(item));
  }
  return data;
}

function productJsonLd(product, seller, url, reqOrBase) {
  const images = mediaList(product).map((item) => absolute(item, reqOrBase));
  const sellerName = text(seller && (seller.businessName || seller.name), 120) || SITE_NAME;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: text(product.name, 150),
    description: text(product.description, 1000) || `${text(product.name, 150)} sold by ${sellerName} on Publistic Business in Rwanda.`,
    url,
    image: images.length ? images : [absolute(DEFAULT_IMAGE, reqOrBase)],
    sku: String(product.id || ''),
    brand: { '@type': 'Brand', name: sellerName }
  };
  if (product.price != null && product.price !== '') {
    data.offers = {
      '@type': 'Offer',
      url,
      priceCurrency: text(product.currency || 'RWF', 10),
      price: Number(product.price),
      seller: { '@type': 'Organization', name: sellerName }
    };
    if (product.stock != null) {
      data.offers.availability = Number(product.stock) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';
    }
  }
  return data;
}

function videoJsonLd(video, url, reqOrBase) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: text(video.title, 150) || 'Publistic Business trading video',
    description: text(video.description, 1000) || 'Business and trading video curated for the Publistic Business community in Rwanda.',
    thumbnailUrl: [absolute(video.thumbnail, reqOrBase) || absolute(DEFAULT_IMAGE, reqOrBase)],
    contentUrl: video.url,
    embedUrl: video.embedUrl,
    uploadDate: video.publishedAt || null,
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: absolute('/', reqOrBase)
    }
  };
  if (!data.uploadDate) delete data.uploadDate;
  if (!data.contentUrl) delete data.contentUrl;
  if (!data.embedUrl) delete data.embedUrl;
  return data;
}

module.exports = {
  SITE_NAME,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  DEFAULT_KEYWORDS,
  DEFAULT_IMAGE,
  text,
  absolute,
  mediaList,
  firstImage,
  build,
  safeJsonLd,
  softwareApplicationJsonLd,
  breadcrumbJsonLd,
  storeJsonLd,
  productJsonLd,
  videoJsonLd
};
