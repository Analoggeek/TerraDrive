const LOGIN_URL = 'https://www.terabox.com/';
const AUTH_HOST_SUFFIXES = ['terabox.com', 'terabox.cn', 'baidu.com', 'baidubox.com'];

function isTrustedAuthUrl(input) {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return AUTH_HOST_SUFFIXES.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch { return false; }
}

function extractNdusCookie(cookies) {
  const eligible = cookies.filter((cookie) => cookie?.name?.toLowerCase() === 'ndus'
    && /(?:^|\.)terabox\.(?:com|cn)$/i.test(String(cookie.domain || '').replace(/^\./, ''))
    && typeof cookie.value === 'string' && cookie.value.length > 0);
  eligible.sort((left, right) => (right.expirationDate ?? 0) - (left.expirationDate ?? 0));
  return eligible[0]?.value ?? null;
}

function captureTeraBoxLogin({ BrowserWindow, authSession, parentWindow, timeoutMs = 5 * 60 * 1000 }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const window = new BrowserWindow({
      width: 520,
      height: 760,
      minWidth: 420,
      minHeight: 560,
      title: 'Sign in to TeraBox',
      parent: parentWindow && !parentWindow.isDestroyed() ? parentWindow : undefined,
      modal: Boolean(parentWindow && !parentWindow.isDestroyed()),
      show: false,
      backgroundColor: '#101613',
      webPreferences: {
        session: authSession,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: false,
      },
    });

    const cleanup = () => {
      clearTimeout(timer);
      authSession.cookies.removeListener('changed', onCookieChanged);
      window.removeListener('closed', onClosed);
    };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!window.isDestroyed()) window.close();
      if (error) reject(error); else resolve(value);
    };
    const checkCookies = async () => {
      try {
        const value = extractNdusCookie(await authSession.cookies.get({ name: 'ndus' }));
        if (value) finish(null, value);
      } catch { /* Wait for a later cookie-change event. */ }
    };
    const onCookieChanged = (_event, cookie, cause, removed) => {
      if (removed || cause === 'expired' || cookie?.name?.toLowerCase() !== 'ndus') return;
      if (!/(?:^|\.)terabox\.(?:com|cn)$/i.test(String(cookie.domain || '').replace(/^\./, ''))) return;
      void checkCookies();
    };
    const onClosed = () => {
      if (!settled) finish(new Error('TeraBox sign-in was cancelled before authorization completed.'));
    };
    const timer = setTimeout(() => finish(new Error('TeraBox sign-in timed out. Close the sign-in window and try again.')), timeoutMs);

    authSession.cookies.on('changed', onCookieChanged);
    window.once('closed', onClosed);
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (isTrustedAuthUrl(url)) setImmediate(() => { if (!window.isDestroyed()) void window.loadURL(url).catch(() => undefined); });
      return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event, url) => {
      if (!isTrustedAuthUrl(url)) event.preventDefault();
    });
    window.webContents.on('did-finish-load', () => { window.show(); void checkCookies(); });
    window.loadURL(LOGIN_URL).catch(() => finish(new Error('Could not open the TeraBox sign-in page. Check your internet connection and try again.')));
  });
}

module.exports = { captureTeraBoxLogin, extractNdusCookie, isTrustedAuthUrl };
