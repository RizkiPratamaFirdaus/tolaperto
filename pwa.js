(() => {
  const isLocalhost = ['localhost','127.0.0.1','::1'].includes(location.hostname);
  const canUseServiceWorker = location.protocol === 'https:' || (location.protocol === 'http:' && isLocalhost);
  if (!canUseServiceWorker || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', {
        scope: './',
        updateViaCache: 'none'
      });
      try { await reg.update(); } catch (_) {}
    } catch (err) {
      console.warn('Service Worker gagal:', err);
    }
  });
})();
