(() => {
  'use strict';

  let deferredPrompt = null;
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);

  const standalone = () =>
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true ||
    !!window.AndroidPush;

  function iconHtml() {
    return `<img class="tlt-install-logo" src="./icons/icon-192.png?v=20261207-v59" alt="" />`;
  }

  function ensureModal() {
    let wrap = document.getElementById('tlt-install-modal');
    if (wrap) return wrap;
    wrap = document.createElement('div');
    wrap.id = 'tlt-install-modal';
    wrap.hidden = true;
    wrap.innerHTML = `<div id="tlt-install-card" role="dialog" aria-modal="true" aria-labelledby="tlt-install-title">
      <button id="tlt-install-x" type="button" aria-label="Tutup">×</button>
      <div class="tlt-install-brand">${iconHtml()}<div><strong>To, Laper To</strong><span>Pasang di layar utama</span></div></div>
      <h3 id="tlt-install-title">Cara install</h3>
      <div id="tlt-install-text"></div>
      <div class="actions"><button id="tlt-install-now" type="button" hidden>Install sekarang</button><button id="tlt-install-close" type="button">Tutup</button></div>
    </div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.hidden = true; };
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    wrap.querySelector('#tlt-install-close').onclick = close;
    wrap.querySelector('#tlt-install-x').onclick = close;
    return wrap;
  }

  function guideHtml() {
    return `<div class="tlt-install-platform-grid">
      <section class="tlt-install-platform android">
        <div class="tlt-platform-title"><span>🤖</span><strong>Android</strong></div>
        <p>Buka di <b>Chrome</b> → ketuk <b>⋮</b> → pilih <b>Install app</b> / <b>Tambahkan ke layar utama</b>.</p>
      </section>
      <section class="tlt-install-platform ios">
        <div class="tlt-platform-title"><span></span><strong>iPhone / iPad</strong></div>
        <p>Buka di <b>Safari</b> → ketuk <b>Bagikan ↥</b> → pilih <b>Tambah ke Layar Utama</b> → <b>Tambah</b>.</p>
      </section>
    </div>
    <p class="tlt-install-note">Setelah terpasang, buka To, Laper To dari ikon di Home Screen supaya tampil seperti aplikasi.</p>`;
  }

  function openGuide() {
    if (standalone()) return;
    const wrap = ensureModal();
    wrap.querySelector('#tlt-install-text').innerHTML = guideHtml();
    const installNow = wrap.querySelector('#tlt-install-now');
    installNow.hidden = !(deferredPrompt && !isIOS);
    installNow.onclick = async () => {
      if (!deferredPrompt) return;
      try {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
      } catch (_) {}
      deferredPrompt = null;
      installNow.hidden = true;
      if (standalone()) wrap.hidden = true;
    };
    wrap.hidden = false;
  }

  function bindHeaderButton() {
    const b = document.getElementById('headerInstallBtn');
    if (!b) return;
    b.hidden = standalone();
    b.onclick = openGuide;
    b.title = isIOS ? 'Cara install di iPhone/iPad' : isAndroid ? 'Cara install di Android' : 'Cara install aplikasi';
  }

  window.TLTInstall = { openGuide, bindHeaderButton, isInstalled: standalone };

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    bindHeaderButton();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    bindHeaderButton();
    const wrap = document.getElementById('tlt-install-modal');
    if (wrap) wrap.hidden = true;
  });

  const observer = new MutationObserver(() => bindHeaderButton());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('load', bindHeaderButton);
})();
