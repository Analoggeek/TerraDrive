const LOGIN_URL = 'https://www.terabox.com/';
const COOKIE_NAME = 'ndus';

function isApprovedTeraboxUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && !url.port
      && !url.username
      && !url.password
      && (url.hostname === 'terabox.com' || url.hostname.endsWith('.terabox.com'));
  } catch { return false; }
}

function getApprovedNdusCookie(cookies) {
  if (!Array.isArray(cookies)) return null;
  // Electron emits multiple cookie-change events during sign-in. Select only
  // a secure NDUS cookie scoped to the approved TeraBox domain.
  return cookies.find(isUsableNdusCookie) ?? null;
}

function isUsableNdusCookie(cookie) {
  if (!cookie || cookie.name !== COOKIE_NAME || cookie.secure !== true || typeof cookie.value !== 'string' || !cookie.value.trim()) return false;
  const domain = typeof cookie.domain === 'string' ? cookie.domain.replace(/^\./, '').toLowerCase() : '';
  return domain === 'terabox.com' || domain.endsWith('.terabox.com');
}

module.exports = { COOKIE_NAME, LOGIN_URL, isApprovedTeraboxUrl, isUsableNdusCookie, getApprovedNdusCookie };
