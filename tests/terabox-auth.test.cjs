const test = require('node:test');
const assert = require('node:assert/strict');
const { COOKIE_NAME, LOGIN_URL, isApprovedTeraboxUrl, isUsableNdusCookie, getApprovedNdusCookie } = require('../desktop/terabox-auth.cjs');

test('restricts the embedded sign-in window to HTTPS TeraBox hosts', () => {
  assert.equal(isApprovedTeraboxUrl(LOGIN_URL), true);
  assert.equal(isApprovedTeraboxUrl('https://account.terabox.com/login'), true);
  assert.equal(isApprovedTeraboxUrl('https://www.terabox.com:8443/'), false);
  assert.equal(isApprovedTeraboxUrl('http://www.terabox.com/'), false);
  assert.equal(isApprovedTeraboxUrl('https://terabox.com.attacker.example/'), false);
  assert.equal(isApprovedTeraboxUrl('https://example.com/'), false);
  assert.equal(isApprovedTeraboxUrl('javascript:alert(1)'), false);
  assert.equal(isApprovedTeraboxUrl('https://user:pass@www.terabox.com/'), false);
});

test('accepts only the secure NDUS cookie from the isolated TeraBox domain', () => {
  assert.equal(COOKIE_NAME, 'ndus');
  assert.equal(isUsableNdusCookie({ name: 'ndus', value: 'verified-looking-token', domain: '.terabox.com', secure: true }), true);
  assert.equal(isUsableNdusCookie({ name: 'ndus', value: 'token', domain: 'login.terabox.com', secure: true }), true);
  assert.equal(isUsableNdusCookie({ name: 'sid', value: 'unrelated', domain: '.terabox.com', secure: true }), false);
  assert.equal(isUsableNdusCookie({ name: 'ndus', value: 'token', domain: 'attacker-terabox.com', secure: true }), false);
  assert.equal(isUsableNdusCookie({ name: 'ndus', value: 'token', domain: '.terabox.com', secure: false }), false);
  assert.equal(isUsableNdusCookie({ name: 'ndus', value: '', domain: '.terabox.com', secure: true }), false);
});


test('selects only a secure NDUS cookie from the current isolated cookie jar', () => {
  const cookies = [
    { name: 'sid', value: 'unrelated', domain: '.terabox.com', secure: true },
    { name: 'ndus', value: 'insecure', domain: '.terabox.com', secure: false },
    { name: 'ndus', value: 'current-valid-session', domain: '.terabox.com', secure: true },
    { name: 'ndus', value: 'attacker', domain: '.evil.example', secure: true },
  ];
  assert.equal(getApprovedNdusCookie(cookies)?.value, 'current-valid-session');
  assert.equal(getApprovedNdusCookie([]), null);
  assert.equal(getApprovedNdusCookie(null), null);
});
