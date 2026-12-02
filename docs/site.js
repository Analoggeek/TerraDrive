(() => {
  const card = document.querySelector('.download-card');
  if (!card) return;
  const badge = document.createElement('span');
  badge.className = 'recommended-label';
  badge.textContent = 'MACOS BUILD';
  card.querySelector('.os-top')?.append(badge);
  card.classList.add('recommended');
})();
