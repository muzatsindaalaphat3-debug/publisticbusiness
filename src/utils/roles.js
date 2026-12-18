const ROLE_META = {
  ADMIN: {
    role: 'ADMIN',
    label: 'Admin',
    rwLabel: 'Umuyobozi',
    shortLabel: 'Admin',
    description: 'Platform administrator — manages accounts, payments and support across Publistic Business.',
    rwDescription: 'Umuyobozi w\'urubuga — acunga konti, ubwishyu n\'ubufasha muri Publistic Business.',
    tone: 'gold'
  },
  SELLER: {
    role: 'SELLER',
    label: 'Seller',
    rwLabel: 'Umucuruzi',
    shortLabel: 'Umucuruzi',
    description: 'Business owner — lists products and media, replies to buyers and manages a storefront.',
    rwDescription: 'Nyiri ubucuruzi — ashyira ibicuruzwa n\'amafoto, asubiza abakiriya kandi acunga iduka.',
    tone: 'green'
  },
  CLIENT: {
    role: 'CLIENT',
    label: 'Client',
    rwLabel: 'Umukiriya',
    shortLabel: 'Umukiriya',
    description: 'Buyer — discovers products, follows sellers and sends purchase requests.',
    rwDescription: 'Umuguzi — ashakisha ibicuruzwa, akurikira abacuruzi kandi asaba kugura.',
    tone: 'sky'
  },
  UNKNOWN: {
    role: 'UNKNOWN',
    label: 'Member',
    rwLabel: 'Umuntu',
    shortLabel: 'Member',
    description: 'Registered member — role information is not available for this account.',
    rwDescription: 'Umuntu wanditse — ubwoko bwa konti ntibuboneka kuri iyi konti.',
    tone: 'slate'
  }
};

const JOB_ONLY_BUSINESS_TYPE = 'JOBLOG_SEEKER';
const JOB_PUBLISHER_BUSINESS_TYPE = 'JOBLOG_PUBLISHER';
const PUBLISHER_ROLES = ['SELLER', 'ADMIN'];

function isJobSeekerAccount(user) {
  return Boolean(user && user.businessType === JOB_ONLY_BUSINESS_TYPE);
}

function isJobPublisherAccount(user) {
  return Boolean(user && user.businessType === JOB_PUBLISHER_BUSINESS_TYPE);
}

function isJobScopedUser(user) {
  return isJobSeekerAccount(user) || isJobPublisherAccount(user);
}

function isJobOnlyUser(user) {
  return isJobSeekerAccount(user);
}

function isJobPublisher(user) {
  return Boolean(user && PUBLISHER_ROLES.includes(normalizeRole(user.role)));
}

function canUseJobLog(user) {
  return isJobScopedUser(user) || isJobPublisher(user);
}

function jobRole(user) {
  return isJobPublisher(user) || isJobPublisherAccount(user) ? 'employer' : 'seeker';
}

function normalizeRole(value) {
  const role = String(value == null ? '' : value).trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(ROLE_META, role) ? role : 'UNKNOWN';
}

function roleMeta(value) {
  return { ...ROLE_META[normalizeRole(value)] };
}

function publicRole(value, extra) {
  const meta = roleMeta(value);
  return {
    ...(extra || {}),
    role: meta.role,
    roleLabel: meta.label,
    roleRwLabel: meta.rwLabel,
    roleShortLabel: meta.shortLabel,
    roleDescription: meta.description,
    roleRwDescription: meta.rwDescription,
    roleTone: meta.tone
  };
}

function publicRoles(list) {
  return (list || []).map((item) => publicRole(item && item.role, item));
}

module.exports = {
  ROLE_META,
  JOB_ONLY_BUSINESS_TYPE,
  JOB_PUBLISHER_BUSINESS_TYPE,
  PUBLISHER_ROLES,
  normalizeRole,
  roleMeta,
  publicRole,
  publicRoles,
  isJobOnlyUser,
  isJobSeekerAccount,
  isJobPublisherAccount,
  isJobScopedUser,
  isJobPublisher,
  canUseJobLog,
  jobRole
};
