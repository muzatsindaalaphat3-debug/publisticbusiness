(function (global) {
  'use strict';

  var ROLES = {
    ADMIN: {
      label: 'Admin',
      rwLabel: 'Umuyobozi',
      shortLabel: 'Admin',
      description: 'Platform administrator — manages accounts, payments and support across Publistic Business.',
      rwDescription: 'Umuyobozi w’urubuga — acunga konti, ubwishyu n’ubufasha muri Publistic Business.',
      tone: 'gold'
    },
    SELLER: {
      label: 'Seller',
      rwLabel: 'Umucuruzi',
      shortLabel: 'Umucuruzi',
      description: 'Business owner — lists products and media, replies to buyers and manages a storefront.',
      rwDescription: 'Nyiri ubucuruzi — ashyira ibicuruzwa n’amafoto, asubiza abakiriya kandi acunga iduka.',
      tone: 'green'
    },
    CLIENT: {
      label: 'Client',
      rwLabel: 'Umukiriya',
      shortLabel: 'Umukiriya',
      description: 'Buyer — discovers products, follows sellers and sends purchase requests.',
      rwDescription: 'Umuguzi — ashakisha ibicuruzwa, akurikira abacuruzi kandi asaba kugura.',
      tone: 'sky'
    },
    UNKNOWN: {
      label: 'Member',
      rwLabel: 'Umuntu',
      shortLabel: 'Member',
      description: 'Registered member — role information is not available for this account.',
      rwDescription: 'Umuntu wanditse — ubwoko bwa konti ntibuboneka kuri iyi konti.',
      tone: 'slate'
    }
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeRole(value) {
    var role = String(value == null ? '' : value).trim().toUpperCase();
    return Object.prototype.hasOwnProperty.call(ROLES, role) ? role : 'UNKNOWN';
  }

  function roleMeta(value) {
    var role = normalizeRole(value);
    var meta = ROLES[role];
    return { role: role, label: meta.label, rwLabel: meta.rwLabel, shortLabel: meta.shortLabel, description: meta.description, rwDescription: meta.rwDescription, tone: meta.tone };
  }

  function roleDescription(value, language) {
    var meta = roleMeta(value);
    return String(language || '').toLowerCase() === 'rw' ? meta.rwDescription : meta.description;
  }

  function roleBadgeHtml(value, options) {
    var opts = options || {};
    var meta = roleMeta(value);
    var label = opts.rw || String(opts.language || '').toLowerCase() === 'rw' ? meta.rwLabel : meta.shortLabel;
    if (opts.long) label = String(opts.language || '').toLowerCase() === 'rw' ? meta.rwLabel : meta.label;
    return '<span class="pb-role-badge pb-role-' + meta.tone + ' ' + esc(opts.className || '') + '">' + esc(label) + '</span>';
  }

  function safeMediaUrl(value) {
    if (typeof value !== 'string') return '';
    var url = value.trim();
    if (!url) return '';
    if (/^\/uploads\//.test(url)) return url;
    if (/^https?:\/\/[^\s]+$/i.test(url) && url.length <= 2048) return url;
    return '';
  }

  function personName(person) {
    if (!person) return '';
    if (typeof person === 'string') return person;
    return person.businessName || person.name || person.fromName || person.displayName || '';
  }

  function initials(person, fallback) {
    var name = String(personName(person) || '').trim();
    if (!name) return fallback || '?';
    return name.charAt(0).toUpperCase();
  }

  function avatarHtml(person, options) {
    var opts = options || {};
    var size = Number(opts.size) > 0 ? Number(opts.size) : 40;
    var extra = opts.extraStyle || '';
    var className = 'pb-avatar ' + (opts.className || '');
    var boxStyle = 'width:' + size + 'px;height:' + size + 'px;' + extra;
    var letter = esc(initials(person, opts.fallback));
    var url = safeMediaUrl(typeof person === 'string' ? '' : person && (person.avatar || person.profileImage || person.profilePic));
    var alt = esc(personName(person) || 'User');

    if (!url) {
      return '<span class="' + esc(className) + '" style="' + esc(boxStyle) + 'display:inline-flex;align-items:center;justify-content:center;flex-shrink:0">' + letter + '</span>';
    }

    return '<span class="pb-avatar-frame ' + esc(className) + '" style="' + esc(boxStyle) + 'display:inline-flex;flex-shrink:0;overflow:hidden">' +
      '<img src="' + esc(url) + '" alt="' + alt + '" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block" ' +
      'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline-flex\'">' +
      '<span style="width:100%;height:100%;display:none;align-items:center;justify-content:center;font-weight:800">' + letter + '</span>' +
      '</span>';
  }

  function ensureStyles() {
    if (global.document && !global.document.getElementById('pb-user-ui-style')) {
      var style = global.document.createElement('style');
      style.id = 'pb-user-ui-style';
      style.textContent =
        '.pb-role-badge{display:inline-flex;align-items:center;white-space:nowrap;border-radius:999px;padding:3px 9px;font-size:10px;font-weight:800;line-height:1.2;letter-spacing:.02em}' +
        '.pb-role-green{background:#dcfce7;color:#166534}.pb-role-sky{background:#e0f2fe;color:#075985}' +
        '.pb-role-gold{background:#fef3c7;color:#92400e}.pb-role-slate{background:#e2e8f0;color:#334155}' +
        '.pb-avatar,.pb-avatar-frame{border-radius:999px;background:linear-gradient(135deg,#4f46e5,#0ea5e9);color:#fff;font-weight:800;vertical-align:middle}' +
        '.pb-pro-card{position:relative;overflow:hidden;border:1px solid #e2e8f0;border-radius:22px;background:#fff;box-shadow:0 18px 40px -28px rgba(15,23,42,.45)}' +
        '.pb-pro-banner{height:76px;background:radial-gradient(circle at 15% 10%,rgba(16,185,129,.5),transparent 42%),linear-gradient(120deg,#0f172a,#1d4ed8 55%,#0f766e)}' +
        '.pb-pro-body{padding:0 20px 20px}.pb-pro-head{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;margin-top:-36px}' +
        '.pb-pro-avatar{padding:4px;background:#fff;border-radius:999px;box-shadow:0 8px 20px -10px rgba(15,23,42,.5);flex-shrink:0}' +
        '.pb-pro-identity{flex:1 1 200px;min-width:0;padding-bottom:2px}' +
        '.pb-pro-name-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}' +
        '.pb-pro-name{font-size:19px;font-weight:850;line-height:1.25;color:#0f172a;overflow-wrap:anywhere;margin:0}' +
        '.pb-pro-subtitle{margin:2px 0 0;font-size:12px;color:#64748b;overflow-wrap:anywhere}' +
        '.pb-pro-desc{margin:8px 0 0;font-size:12px;line-height:1.5;color:#475569;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:9px 11px}' +
        '.pb-pro-meta{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}' +
        '.pb-pro-chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;border:1px solid #e2e8f0;background:#fff;border-radius:10px;padding:6px 9px;font-size:11px;font-weight:700;color:#334155;overflow-wrap:anywhere}' +
        '.pb-pro-stats{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}' +
        '.pb-pro-stat{flex:1 1 92px;min-width:84px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;padding:9px 10px}' +
        '.pb-pro-stat strong{display:block;font-size:16px;line-height:1.2;color:#0f172a}.pb-pro-stat span{font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.04em}' +
        '.pb-pro-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.pb-pro-actions>*{flex:1 1 130px;min-width:0;white-space:nowrap;text-align:center}' +
        '.pb-pro-section{margin-top:18px;border-top:1px solid #e2e8f0;padding-top:14px}.pb-pro-section h4{margin:0 0 10px;font-size:13px;font-weight:850;color:#0f172a}' +
        '.pb-media-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;max-height:330px;overflow-y:auto;padding-right:2px}' +
        '.pb-media-item{position:relative;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#0f172a;aspect-ratio:4/3}' +
        '.pb-media-item img,.pb-media-item video{width:100%;height:100%;object-fit:cover;display:block}' +
        '.pb-media-kind{position:absolute;left:6px;top:6px;background:rgba(15,23,42,.78);color:#fff;border-radius:999px;padding:2px 7px;font-size:9px;font-weight:800}';
      global.document.head.appendChild(style);
    }
  }

  function stat(value, label) {
    return '<div class="pb-pro-stat"><strong>' + esc(value == null ? 0 : value) + '</strong><span>' + esc(label) + '</span></div>';
  }

  function chip(icon, text) {
    if (!text) return '';
    return '<span class="pb-pro-chip">' + (icon ? '<i data-icon="' + esc(icon) + '" class="w-3.5 h-3.5"></i>' : '') + '<span>' + esc(text) + '</span></span>';
  }

  function profileCardHtml(user, options) {
    ensureStyles();
    var opts = options || {};
    var meta = roleMeta(user && user.role);
    var name = personName(user) || 'Member';
    var subtitle = user && (user.businessName || user.name) && (user.businessName && user.name && user.businessName !== user.name ? user.name : '');
    var language = opts.language || '';
    var description = opts.description || roleDescription(user && user.role, language);
    var chips = [
      chip('mapPin', user && user.location),
      chip('box', user && user.businessType ? String(user.businessType).charAt(0).toUpperCase() + String(user.businessType).slice(1) : ''),
      opts.distanceText ? chip('mapPin', opts.distanceText) : ''
    ].filter(Boolean).join('');
    var stats = (opts.stats || []).map(function (item) { return stat(item.value, item.label); }).join('');
    var actions = opts.actions || '';

    return '<div class="pb-pro-card">' +
      '<div class="pb-pro-banner"></div>' +
      '<div class="pb-pro-body">' +
        '<div class="pb-pro-head">' +
          '<div class="pb-pro-avatar">' + avatarHtml(user, { size: 72, fallback: name.charAt(0).toUpperCase() }) + '</div>' +
          '<div class="pb-pro-identity">' +
            '<div class="pb-pro-name-row"><h3 class="pb-pro-name">' + esc(name) + '</h3>' + roleBadgeHtml(user && user.role, { language: language }) + '</div>' +
            (subtitle ? '<p class="pb-pro-subtitle">' + esc(subtitle) + '</p>' : '') +
          '</div>' +
        '</div>' +
        '<p class="pb-pro-desc">' + esc(description) + '</p>' +
        (chips ? '<div class="pb-pro-meta">' + chips + '</div>' : '') +
        (stats ? '<div class="pb-pro-stats">' + stats + '</div>' : '') +
        (actions ? '<div class="pb-pro-actions">' + actions + '</div>' : '') +
        (opts.sections || '') +
      '</div>' +
    '</div>';
  }

  var api = {
    ROLES: ROLES,
    esc: esc,
    normalizeRole: normalizeRole,
    roleMeta: roleMeta,
    roleDescription: roleDescription,
    roleBadge: roleBadgeHtml,
    safeMediaUrl: safeMediaUrl,
    initials: initials,
    avatar: avatarHtml,
    profileCard: profileCardHtml,
    ensureStyles: ensureStyles
  };

  global.PublisticUserUI = api;
  if (!global.avatarHtml) global.avatarHtml = avatarHtml;
  if (!global.roleBadgeHtml) global.roleBadgeHtml = roleBadgeHtml;
  if (!global.roleDescription) global.roleDescription = roleDescription;
  if (!global.pbProfileCard) global.pbProfileCard = profileCardHtml;
})(window);
