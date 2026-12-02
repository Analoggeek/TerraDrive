const test = require('node:test');
const assert = require('node:assert/strict');
const { COOKIE_NAME, LOGIN_URL, isApprovedTeraboxUrl, isUsableNdusCookie, shouldBlockTeraboxNavigation } = require('../desktop/terabox-auth.cjs');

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

test('navigation guard reads the current Electron event shape and legacy URL arguments', () => {
  const preventDefault = () => {};
  assert.equal(shouldBlockTeraboxNavigation({ url: LOGIN_URL, preventDefault }), false);
  assert.equal(shouldBlockTeraboxNavigation({ url: 'https://example.com/', preventDefault }), true);
  assert.equal(shouldBlockTeraboxNavigation({ preventDefault }, { url: 'https://account.terabox.com/login' }), false);
  assert.equal(shouldBlockTeraboxNavigation({ preventDefault }, 'https://www.terabox.com/'), false);
  assert.equal(shouldBlockTeraboxNavigation({ preventDefault }, 'https://example.com/'), true);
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
