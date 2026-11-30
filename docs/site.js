(() => {
  const ua = navigator.userAgent.toLowerCase();
  const platform = /windows/.test(ua) ? 'windows' : /macintosh|mac os/.test(ua) ? 'macos' : /linux|x11/.test(ua) ? 'linux' : 'unknown';
  document.documentElement.dataset.platform = platform;
  const cards = [...document.querySelectorAll('.download-card')];
  const iconClass = platform === 'macos' ? 'apple' : platform;
  const recommended = cards.find((card) => card.querySelector('.os-mark')?.classList.contains(iconClass));
  if (recommended) {
    const badge = document.createElement('span');
    badge.className = 'recommended-label';
    badge.textContent = 'FOR YOUR DEVICE';
    recommended.querySelector('.os-top')?.append(badge);
    recommended.classList.add('recommended');
  }
})();
