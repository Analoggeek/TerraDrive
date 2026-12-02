const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { extractNdusCookie, isTrustedAuthUrl, captureTeraBoxLogin } = require('../desktop/terabox-login.cjs');

test('trusts only HTTPS TeraBox/Baidu top-level authentication URLs', () => {
  assert.equal(isTrustedAuthUrl('https://www.terabox.com/'), true);
  assert.equal(isTrustedAuthUrl('https://passport.baidu.com/'), true);
  assert.equal(isTrustedAuthUrl('http://www.terabox.com/'), false);
  assert.equal(isTrustedAuthUrl('https://terabox.com.attacker.example/'), false);
  assert.equal(isTrustedAuthUrl('https://example.com/'), false);
});

test('extracts NDUS only from TeraBox cookie domains', () => {
  assert.equal(extractNdusCookie([
    { name: 'ndus', domain: '.terabox.com', value: 'valid-session', expirationDate: 20 },
    { name: 'ndus', domain: '.attacker.example', value: 'not-valid' },
    { name: 'browserid', domain: '.terabox.com', value: 'not-ndus' },
  ]), 'valid-session');
  assert.equal(extractNdusCookie([{ name: 'ndus', domain: '.baidu.com', value: 'wrong-domain' }]), null);
});

test('sign-in window returns the cookie to the main process and closes its window', async () => {
  class MockWindow extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.closed = false; this.visible = false;
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = (handler) => { this.popupHandler = handler; };
      this.webContents.loadURL = async (url) => { this.loadedUrl = url; setImmediate(() => this.webContents.emit('did-finish-load')); };
    }
    loadURL(url) { return this.webContents.loadURL(url); }
    show() { this.visible = true; }
    close() { this.closed = true; this.emit('closed'); }
    isDestroyed() { return this.closed; }
  }
  const cookieEmitter = new EventEmitter();
  let cookies = [];
  cookieEmitter.get = async () => cookies;
  const authSession = { cookies: cookieEmitter };
  const pending = captureTeraBoxLogin({ BrowserWindow: MockWindow, authSession, timeoutMs: 1000 });
  await new Promise((resolve) => setImmediate(resolve));
  cookies = [{ name: 'ndus', domain: '.terabox.com', value: 'never-return-this-to-renderer' }];
  cookieEmitter.emit('changed', {}, cookies[0], 'explicit', false);
  assert.equal(await pending, 'never-return-this-to-renderer');
});
