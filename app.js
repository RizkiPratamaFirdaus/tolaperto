(() => {
  const app = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  const cfg = window.APP_CONFIG || {};
  let sb = null;
  const MENU_IMAGE_BUCKET = 'restaurant-menu-images';

  const today = jakartaNow().date;
  const state = {
    session: null,
    profile: null,
    people: [],
    restaurants: [],
    menuItems: [],
    orders: [],
    payments: [],
    page: 'employee-home',
    mealFilter: 'all',
    yantoDate: today,
    reportMonth: today.slice(0, 7),
    authMode: 'login',
    orderMode: 'menu',
    editingOrderId: null,
    customRestaurantRefId: '',
    restaurantMenuImages: {},
    shoppingGroupMode: 'restaurant',
    yantoSort: 'newest',
    yantoRestaurantFilter: 'all',
    yantoEmployeeFilter: 'all',
    employeeHistoryDate: ''
  };

  const money = (n) => 'Rp' + Math.round(Number(n || 0)).toLocaleString('id-ID');
  const esc = (v = '') => String(v).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const safeSheetName = (s) => String(s || 'Karyawan').replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31) || 'Karyawan';

  function jakartaNow() {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'long'
    }).formatToParts(new Date()).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
    return {
      date: `${p.year}-${p.month}-${p.day}`,
      time: `${p.hour}:${p.minute}`,
      minutes: Number(p.hour) * 60 + Number(p.minute),
      weekday: p.weekday
    };
  }

  function formatDate(dateStr, long = true) {
    if (!dateStr) return '-';
    const d = new Date(`${dateStr}T12:00:00+07:00`);
    return new Intl.DateTimeFormat('id-ID', long ? {
      timeZone:'Asia/Jakarta', weekday:'long', day:'numeric', month:'long', year:'numeric'
    } : { timeZone:'Asia/Jakarta', day:'2-digit', month:'short', year:'numeric' }).format(d);
  }

  function formatMonth(monthStr) {
    if (!monthStr) return '-';
    const d = new Date(`${monthStr}-01T12:00:00+07:00`);
    return new Intl.DateTimeFormat('id-ID', {timeZone:'Asia/Jakarta', month:'long', year:'numeric'}).format(d);
  }

  function formatTime(ts) {
    if (!ts) return '-';
    return new Intl.DateTimeFormat('id-ID', {timeZone:'Asia/Jakarta', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).format(new Date(ts));
  }

  const MEAL_META = {
    breakfast: { label:'Sarapan', icon:'☀️', guide:'Sebaiknya pesan sebelum 08:20', notify:'07:00 (Senin–Jumat)', accent:'sunrise' },
    lunch: { label:'Makan Siang', icon:'🍱', guide:'Sebaiknya pesan sebelum 11:00', notify:'10:30 (Senin–Jumat)', accent:'lunch' },
    afternoon: { label:'Makan Sore', icon:'🌤️', guide:'Sebaiknya pesan sebelum 15:00', notify:'14:30 (Senin–Jumat)', accent:'afternoon' }
  };

  function autoMealType() {
    const minutes = jakartaNow().minutes;
    if (minutes < (10 * 60 + 30)) return 'breakfast';
    if (minutes < (14 * 60)) return 'lunch';
    return 'afternoon';
  }

  function orderTimeNotice(meal) {
    const now = jakartaNow();
    const limit = meal === 'breakfast' ? (8 * 60 + 20) : meal === 'lunch' ? (11 * 60) : (15 * 60);
    const meta = MEAL_META[meal] || MEAL_META.lunch;
    return { passed: now.minutes > limit, label: meta.guide.match(/\d{2}:\d{2}/)?.[0] || '', now, meta };
  }

  function mealLabel(v) { return MEAL_META[v]?.label || v || '-'; }
  function statusLabel(v) { return ({pending:'Menunggu Yanto',ordered:'Sudah dipesan',purchased:'Sudah dibeli',cancelled:'Dibatalkan'})[v] || v || '-'; }

  function mealOptionsHtml(selected = autoMealType()) {
    return Object.entries(MEAL_META).map(([value,m]) => `<option value="${value}" ${selected===value?'selected':''}>${m.label}</option>`).join('');
  }

  function mealScheduleHtml() {
    const current = autoMealType();
    const now = jakartaNow();
    return `<section class="meal-schedule-card" aria-label="Jadwal pemesanan">
      <div class="meal-schedule-head"><div><span class="section-kicker">JADWAL PESAN</span><h3>Jam makan hari ini</h3></div><span class="current-clock">${now.time} WIB</span></div>
      <div class="meal-schedule-grid">
        ${Object.entries(MEAL_META).map(([key,m])=>`<div class="meal-schedule-item ${current===key?'is-current':''}">
          <span class="meal-schedule-icon">${m.icon}</span><div><strong>${m.label}</strong><small>${m.guide}</small><span>Notifikasi ${m.notify}</span></div>${current===key?'<b class="current-meal-badge">Sesi sekarang</b>':''}
        </div>`).join('')}
      </div>
    </section>`;
  }

    function paymentMethodLabel(v) { return v === 'transfer' ? 'Transfer' : 'Cash'; }
  function orderTotal(o) {
    const price = Number(o?.unit_price ?? 0);
    const quantity = Number(o?.quantity ?? 0);
    if (!Number.isFinite(price) || !Number.isFinite(quantity) || price < 0 || quantity <= 0) return 0;
    const total = price * quantity;
    return Number.isFinite(total) ? total : 0;
  }
  function paymentAmount(p) {
    const amount = Number(p?.amount ?? 0);
    return Number.isFinite(amount) && amount > 0 ? amount : 0;
  }
  function sumOrderAmounts(rows) { return rows.reduce((sum, row) => sum + orderTotal(row), 0); }
  function sumPaymentAmounts(rows) { return rows.reduce((sum, row) => sum + paymentAmount(row), 0); }
  function orderItemName(o) { return o.order_kind === 'custom' ? (o.custom_item || 'Request khusus') : (o.menu_items?.name || 'Menu'); }
  function orderPlaceName(o) { return o.order_kind === 'custom' ? (o.custom_place || 'Tempat belum ditentukan') : (o.restaurants?.name || 'Tempat makan'); }
  function orderPlaceDetail(o) { return o.order_kind === 'custom' ? 'Request khusus / titip beli' : (o.restaurants?.location || 'Lokasi belum diisi'); }

  function balanceDisplay(diff) {
    diff = Number(diff || 0);
    if (diff < 0) return { cls:'under', badge:'badge-danger', text:`Kurang ${money(Math.abs(diff))}`, short:`-${money(Math.abs(diff))}` };
    if (diff > 0) return { cls:'over', badge:'badge-ok', text:`Uang lebih ${money(diff)}`, short:`+${money(diff)}` };
    return { cls:'equal', badge:'badge-neutral', text:'Pas / tidak ada selisih', short:money(0) };
  }

  function toast(msg, type = '') {
    toastEl.textContent = msg;
    toastEl.className = `toast show ${type}`;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.className = 'toast', 3000);
  }

  function isConfigReady() {
    return cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
      !cfg.SUPABASE_URL.includes('PASTE_') && !cfg.SUPABASE_ANON_KEY.includes('PASTE_');
  }

  function renderSetup() {
    app.innerHTML = `
      <section class="auth-wrap"><div class="auth-card">
        <div class="brand-row brand-row-logo"><img src="assets/logo-to-laper-to.png?v=4.8" class="brand-logo" alt="Logo To, Laper To"><div><h1 class="brand-wordmark brand-wordmark-auth">To, Laper To</h1><p>Ga laper juga bisa pesen kok.</p></div></div>
        <div class="notice">Aplikasi belum terhubung ke Supabase. Isi <b>SUPABASE_URL</b> dan <b>SUPABASE_ANON_KEY</b> di <b>config.js</b>, lalu jalankan <b>database/01_schema.sql</b>.</div>
        <div class="section-divider"></div>
        <p class="hint">Setelah konfigurasi Supabase selesai, muat ulang halaman ini. Data pesanan dan pembayaran akan tersimpan di database.</p>
      </div></section>`;
  }

  function renderAuth() {
    const login = state.authMode === 'login';
    app.innerHTML = `
      <section class="auth-wrap"><div class="auth-card">
        <div class="brand-row brand-row-logo"><img src="assets/logo-to-laper-to.png?v=4.8" class="brand-logo" alt="Logo To, Laper To"><div><h1 class="brand-wordmark brand-wordmark-auth">To, Laper To</h1><p>Ga laper juga bisa pesen kok.</p></div></div>
        <div class="tabs">
          <button class="${login?'active':''}" data-auth-mode="login">Masuk</button>
          <button class="${!login?'active':''}" data-auth-mode="signup">Daftar Karyawan</button>
        </div>
        <form id="authForm">
          ${!login ? `<div class="field"><label>Nama</label><input id="fullName" required maxlength="80" placeholder="Contoh: Anton Beton" /></div>` : ''}
          <div class="field"><label>Email</label><input id="email" type="email" required autocomplete="email" placeholder="nama@email.com" /></div>
          <div class="field"><label>Password</label><input id="password" type="password" required minlength="6" autocomplete="${login?'current-password':'new-password'}" placeholder="Minimal 6 karakter" /></div>
          <button class="btn btn-primary btn-block" type="submit">${login?'Masuk':'Buat akun'}</button>
        </form>
        <div class="notice auth-no-email-note" style="margin-top:14px"><b>Daftar tanpa konfirmasi email.</b><br>Akun langsung aktif setelah dibuat.</b>.</div>
      </div></section>`;
    document.querySelectorAll('[data-auth-mode]').forEach(b => b.onclick = () => { state.authMode = b.dataset.authMode; renderAuth(); });
    document.getElementById('authForm').onsubmit = handleAuth;
  }

  async function handleAuth(e) {
    e.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    try {
      if (state.authMode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const full_name = document.getElementById('fullName').value.trim();
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name } } });
        if (error) throw error;
        if (!data.session) {
          throw new Error('Confirm Email di Supabase masih aktif. Buka Authentication → Providers → Email, lalu matikan Confirm Email. Versi aplikasi ini dirancang tanpa verifikasi email.');
        }
        toast('Akun berhasil dibuat dan langsung aktif.', 'success');
      }
    } catch (err) { toast(err.message || 'Gagal memproses akun.', 'error'); }
  }

  // Supabase dapat membatasi jumlah baris per respons (sering kali 1.000).
  // Ambil semua halaman agar saldo tidak diam-diam dihitung dari data terpotong.
  async function fetchAllRows(makeQuery, pageSize = 1000) {
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await makeQuery().range(offset, offset + pageSize - 1);
      if (error) throw error;
      const page = Array.isArray(data) ? data : [];
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return rows;
  }

  async function loadAll() {
    const [p, people, restaurants, menuItems, orders, payments] = await Promise.all([
      sb.from('profiles').select('*').eq('id', state.session.user.id).single(),
      sb.from('profiles').select('*').order('full_name'),
      sb.from('restaurants').select('*').order('name'),
      sb.from('menu_items').select('*').order('name'),
      fetchAllRows(() => sb.from('orders').select('*,restaurants(name,location),menu_items(name),profiles!orders_user_id_fkey(full_name)').order('created_at', {ascending:false}).order('id', {ascending:true})),
      fetchAllRows(() => sb.from('payments').select('*,profiles!payments_user_id_fkey(full_name)').order('created_at', {ascending:false}).order('id', {ascending:true}))
    ]);
    for (const r of [p, people, restaurants, menuItems]) if (r.error) throw r.error;
    state.profile = p.data;
    state.people = people.data || [];
    state.restaurants = restaurants.data || [];
    await refreshRestaurantMenuImages();
    state.menuItems = menuItems.data || [];
    state.orders = orders.data || [];
    state.payments = payments.data || [];
    state.yantoDate = jakartaNow().date;
    state.reportMonth = jakartaNow().date.slice(0,7);
    state.page = state.profile.role === 'yanto' ? 'yanto-dashboard' : 'employee-home';
    renderApp();
  }

  function navItems() {
    if (state.profile.role === 'yanto') return [
      ['yanto-dashboard','Hari Ini','⌂'], ['shopping','Pembelian','🛍'], ['yanto-additional','Dadakan','＋'], ['yanto-images','Foto Menu','▣'], ['yanto-history','Riwayat','↺'], ['reconcile','Pembayaran','Rp'], ['reports','Rekap','▤'], ['master','Master','☰']
    ];
    return [['employee-home','Beranda','⌂'], ['order','Pesan Makanan','＋'], ['my-orders','Pesanan','▤'], ['my-balance','Saldo','Rp'], ['reports','Rekap','↗']];
  }

    function firstName() {
    const full = String(state.profile?.full_name || 'Karyawan').trim();
    return full.split(/\s+/)[0] || 'Karyawan';
  }

  function welcomeBanner() {
    if (state.profile.role === 'yanto') return '';
    const f = financeForUser(state.session.user.id, jakartaNow().date);
    const bal = balanceDisplay(f.closing);
    return `<section class="welcome-banner" aria-label="Identitas karyawan">
      <div class="welcome-copy"><span class="eyebrow">AKUN KARYAWAN</span><h1>Halo, ${esc(state.profile.full_name)} 👋</h1><p>Ga laper juga bisa pesen kok.</p></div>
      <div class="welcome-balance ${bal.cls}"><span>Saldo saat ini</span><strong>${esc(bal.text)}</strong><small>Termasuk saldo bawaan dan transaksi hari ini</small></div>
    </section>`;
  }

  function updateNavigationActiveState() {
    document.querySelectorAll('[data-page]').forEach(b => {
      b.classList.toggle('active', b.dataset.page === state.page);
    });
  }

  function navigateTo(page) {
    if (!page) return;
    if (page === state.page) {
      if (realtimeRemotePending) { realtimeRemotePending = false; renderPage(); }
      return;
    }

    // v5.8: perpindahan laman harus instan. Jangan tunggu network/Supabase.
    // State realtime sudah diperbarui di background; render dulu dari memori,
    // baru minta refresh ringan setelah tampilan baru sudah muncul.
    state.page = page;
    realtimeRemotePending = false;
    updateNavigationActiveState();
    renderPage();
    try { window.scrollTo({ top: 0, left: 0, behavior: 'auto' }); } catch (_) { window.scrollTo(0, 0); }

    const staleFor = Date.now() - Number(realtimeLastSyncAt || 0);
    if (staleFor > 12000) scheduleRealtimeSync('navigation-after-render', 120);
  }

  function renderApp() {
    const roleName = state.profile.role === 'yanto' ? 'Yanto / Admin' : 'Karyawan';
    const nav = navItems();
    const initial = esc(String(state.profile.full_name || 'K').trim().charAt(0).toUpperCase() || 'K');
    const cartQty = state.profile.role === 'employee' ? cartItemCount() : 0;
    app.innerHTML = `
      <div class="app-shell">
        <header class="topbar"><div class="topbar-inner">
          <div class="topbar-title"><img src="assets/header-logo.png?v=5.0" class="header-brand-logo" alt="Logo To, Laper To"><div class="topbar-brand-copy"><strong class="brand-wordmark brand-wordmark-top">To, Laper To</strong><small>BTN KCP Wonosobo • ${formatDate(jakartaNow().date)}</small></div></div>
          <div class="topbar-actions">
            <button id="headerInstallBtn" class="header-install-btn" type="button" aria-label="Cara install To, Laper To" title="Install aplikasi">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
            </button>
            ${state.profile.role==='employee'?`<button id="headerCartBtn" class="header-cart-btn ${cartQty?'has-items':''}" type="button" aria-label="Buka keranjang" ${cartQty?'':'hidden'}><span class="header-cart-icon">🛒</span><span class="header-cart-label">Cart</span><b id="headerCartCount">${cartQty}</b></button>`:''}
            <div class="userbox"><div class="user-avatar" aria-hidden="true">${initial}</div><div class="name"><strong>${state.profile.role==='yanto'?'Halo, Yanto':'Halo, '+esc(firstName())} 👋</strong><small>${esc(state.profile.full_name)} • ${roleName}</small></div><button id="logoutBtn" class="btn btn-soft btn-sm logout-btn" aria-label="Keluar dari aplikasi">Keluar</button></div>
          </div>
        </div></header>
        <div class="layout">
          <aside class="sidebar"><div class="sidebar-card"><div class="sidebar-user"><div class="user-avatar large">${initial}</div><div><strong>${state.profile.role==='yanto'?'Yanto':esc(state.profile.full_name)}</strong><small>${roleName}</small></div></div><nav class="nav">${nav.map(([id,l,icon]) => `<button data-page="${id}" class="${state.page===id?'active':''}"><span class="nav-icon">${icon}</span><span>${l}</span></button>`).join('')}</nav></div></aside>
          <section class="content" id="content"></section>
        </div>
        <nav class="mobile-nav" aria-label="Navigasi utama" style="--mobile-count:${nav.length};grid-template-columns:repeat(${nav.length},1fr)">${nav.map(([id,l,icon]) => `<button data-page="${id}" class="${state.page===id?'active':''}"><span class="mobile-icon">${icon}</span><span>${l}</span></button>`).join('')}</nav>
      </div>`;
    document.getElementById('logoutBtn').onclick = async () => {
      try { await sb.auth.signOut({ scope: 'local' }); }
      catch (err) { console.warn('Logout lokal gagal:', err); }
    };
    const installBtn=document.getElementById('headerInstallBtn');
    if(installBtn){
      const installed = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
      installBtn.hidden = !!installed;
      installBtn.onclick = () => window.TLTInstall?.openGuide?.();
    }
    const cartBtn=document.getElementById('headerCartBtn'); if(cartBtn) cartBtn.onclick=openCartModal;
    document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => navigateTo(b.dataset.page));
    updateCartButton();
    renderPage();
  }

    function renderPage() {
    userInputDirty = false;
    const content = document.getElementById('content');
    if (!content) return;
    if (state.page === 'employee-home') renderEmployeeHome(content);
    else if (state.page === 'order') renderOrderPage(content);
    else if (state.page === 'my-orders') renderMyOrders(content);
    else if (state.page === 'my-balance') renderMyBalance(content);
    else if (state.page === 'yanto-dashboard') renderYantoDashboard(content);
    else if (state.page === 'shopping') renderShopping(content);
    else if (state.page === 'yanto-additional') renderYantoAdditionalPage(content);
    else if (state.page === 'yanto-images') renderYantoImagesPage(content);
    else if (state.page === 'yanto-history') renderYantoHistoryPage(content);
    else if (state.page === 'reconcile') renderReconcile(content);
    else if (state.page === 'reports') renderReports(content);
    else if (state.page === 'master') renderMaster(content);
  }

  function noticeCards() {
    return mealScheduleHtml();
  }

    function activeRestaurants() { return state.restaurants.filter(r => r.is_active); }
  function activeMenus(restId) { return state.menuItems.filter(m => m.is_active && m.restaurant_id === restId); }

  function menuImagePublicUrl(path) {
    if(!path || !sb) return '';
    try { return sb.storage.from(MENU_IMAGE_BUCKET).getPublicUrl(path).data?.publicUrl || ''; }
    catch(_) { return ''; }
  }

  function isMenuImageName(name='') {
    return /\.(?:jpe?g|jfif|png|webp|gif|bmp|avif|heic|heif|tiff?|ico)$/i.test(name);
  }

  function restaurantMenuImages(r) {
    if(!r) return [];
    const loaded=state.restaurantMenuImages?.[r.id];
    if(Array.isArray(loaded)) return loaded.slice(0,5);
    if(r.custom_menu_image_path){
      const url=menuImagePublicUrl(r.custom_menu_image_path);
      return url?[{path:r.custom_menu_image_path,url,name:r.custom_menu_image_path.split('/').pop()||'Foto menu'}]:[];
    }
    return [];
  }

  async function loadRestaurantMenuImagesFor(r) {
    if(!r||!sb) return [];
    try {
      const {data,error}=await sb.storage.from(MENU_IMAGE_BUCKET).list(r.id,{limit:50,sortBy:{column:'created_at',order:'asc'}});
      if(error) throw error;
      const items=(data||[])
        .filter(x=>x?.name && isMenuImageName(x.name))
        .map(x=>{const path=`${r.id}/${x.name}`;return {path,url:menuImagePublicUrl(path),name:x.name,created_at:x.created_at||''};})
        .filter(x=>x.url);
      // Bila bucket lama punya lebih dari 5 file, gunakan 5 yang terbaru.
      const latest=items.slice(-5);
      if(!latest.length && r.custom_menu_image_path){
        const url=menuImagePublicUrl(r.custom_menu_image_path);
        if(url) latest.push({path:r.custom_menu_image_path,url,name:r.custom_menu_image_path.split('/').pop()||'Foto menu'});
      }
      state.restaurantMenuImages[r.id]=latest;
      return latest;
    } catch(_) {
      const fallback=[];
      if(r.custom_menu_image_path){const url=menuImagePublicUrl(r.custom_menu_image_path);if(url)fallback.push({path:r.custom_menu_image_path,url,name:'Foto menu'});}
      state.restaurantMenuImages[r.id]=fallback;
      return fallback;
    }
  }

  async function refreshRestaurantMenuImages() {
    if(!sb) return;
    const next={};
    state.restaurantMenuImages=next;
    await Promise.all((state.restaurants||[]).map(r=>loadRestaurantMenuImagesFor(r)));
  }

  function ensureMenuImageLightbox() {
    let box=document.getElementById('menuImageLightbox');
    if(box) return box;
    box=document.createElement('div');
    box.id='menuImageLightbox';
    box.className='menu-image-lightbox';
    box.hidden=true;
    box.innerHTML=`<button class="menu-image-lightbox-close" type="button" aria-label="Tutup foto">×</button><div class="menu-image-lightbox-stage"><img alt="Foto menu diperbesar"><div class="menu-image-lightbox-caption"></div></div>`;
    document.body.appendChild(box);
    const close=()=>{box.hidden=true;document.body.classList.remove('menu-lightbox-open');box.querySelector('img').removeAttribute('src');};
    box.querySelector('.menu-image-lightbox-close').onclick=close;
    box.onclick=e=>{if(e.target===box)close();};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.hidden)close();});
    return box;
  }

  function openMenuImageLightbox(url,caption='Foto menu') {
    if(!url) return;
    const box=ensureMenuImageLightbox();
    box.querySelector('img').src=url;
    box.querySelector('.menu-image-lightbox-caption').textContent=caption;
    box.hidden=false;
    document.body.classList.add('menu-lightbox-open');
  }

  function bindMenuImageLightbox(root=document) {
    root.querySelectorAll('[data-menu-lightbox-url]').forEach(el=>{
      el.onclick=()=>openMenuImageLightbox(el.dataset.menuLightboxUrl,el.dataset.menuLightboxCaption||'Foto menu');
    });
  }

  function customMenuReferenceHtml(restaurants) {
    return `<div class="field span-2"><label>Referensi restoran / foto menu terbaru (opsional)</label><select id="customRestaurantRef"><option value="">Tanpa referensi — ketik tempat beli manual</option>${restaurants.map(r=>`<option value="${r.id}" ${state.customRestaurantRefId===r.id?'selected':''}>${esc(r.name)}</option>`).join('')}</select><div class="hint">Pilih restoran bila ingin melihat foto menu/price list terbaru yang diunggah Yanto. Maksimal 5 foto dapat ditampilkan dan setiap foto bisa ditap untuk diperbesar.</div></div><div id="customMenuImageWrap" class="custom-menu-image-wrap span-2" hidden><div class="custom-menu-image-gallery" id="customMenuImageGallery"></div><div class="custom-menu-image-caption"><strong id="customMenuImageTitle"></strong><span>Tap foto untuk memperbesar</span></div></div>`;
  }

  function updateCustomMenuReference() {
    const sel=document.getElementById('customRestaurantRef'), wrap=document.getElementById('customMenuImageWrap'), gallery=document.getElementById('customMenuImageGallery'), title=document.getElementById('customMenuImageTitle'), place=document.getElementById('customPlace');
    if(!sel||!wrap||!gallery) return;
    state.customRestaurantRefId=sel.value||'';
    const r=state.restaurants.find(x=>x.id===state.customRestaurantRefId);
    const images=restaurantMenuImages(r);
    if(r && place){
      const prev=place.dataset.autoRestaurant||'';
      if(!place.value.trim() || place.value===prev) place.value=r.name;
      place.dataset.autoRestaurant=r.name;
    } else if(place) { place.dataset.autoRestaurant=''; }
    if(r && images.length){
      gallery.innerHTML=images.map((im,i)=>`<button type="button" class="custom-menu-image-thumb" data-menu-lightbox-url="${esc(im.url)}" data-menu-lightbox-caption="${esc(`${r.name} • Foto ${i+1} dari ${images.length}`)}" aria-label="Perbesar foto menu ${i+1}"><img src="${esc(im.url)}${im.url.includes('?')?'&':'?'}v=${encodeURIComponent(r.custom_menu_image_updated_at||im.created_at||'1')}" alt="Foto menu ${esc(r.name)} ${i+1}"></button>`).join('');
      title.textContent=`${r.name} • ${images.length} foto`;
      wrap.hidden=false;
      bindMenuImageLightbox(gallery);
    } else {
      gallery.innerHTML='';
      wrap.hidden=true;
      if(title) title.textContent='';
    }
  }

  function cartStorageKey() {
    return `tlt-cart:${state.session?.user?.id || 'guest'}`;
  }

  function legacyMenuDraftStorageKey() {
    return `tlt-menu-draft:${state.session?.user?.id || 'guest'}`;
  }

  function makeLocalId() {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (_) {}
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function normalizeCartItem(x) {
    if (!x || typeof x !== 'object') return null;
    const kind=x.order_kind==='custom'?'custom':'menu';
    if(kind==='menu' && (!x.menu_item_id || !x.restaurant_id)) return null;
    if(kind==='custom' && (!String(x.custom_item||'').trim() || !String(x.custom_place||'').trim())) return null;
    return {
      ...x,
      local_id:x.local_id||makeLocalId(),
      order_kind:kind,
      quantity:Math.max(1,Math.min(20,Math.round(Number(x.quantity)||1))),
      unit_price:Math.max(0,Number(x.unit_price)||0),
      notes:String(x.notes||'').trim()
    };
  }

  function loadCart() {
    try {
      let raw=localStorage.getItem(cartStorageKey());
      let items=raw?JSON.parse(raw):null;
      if(!Array.isArray(items)){
        // Migrasi otomatis draft menu dari versi sebelumnya ke Cart baru.
        const legacyRaw=localStorage.getItem(legacyMenuDraftStorageKey());
        const legacy=legacyRaw?JSON.parse(legacyRaw):[];
        items=Array.isArray(legacy)?legacy.map(x=>({...x,order_kind:'menu'})):[];
        if(items.length){localStorage.setItem(cartStorageKey(),JSON.stringify(items));localStorage.removeItem(legacyMenuDraftStorageKey());}
      }
      return (items||[]).map(normalizeCartItem).filter(Boolean);
    } catch (_) { return []; }
  }

  function saveCart(items) {
    try { localStorage.setItem(cartStorageKey(),JSON.stringify((items||[]).map(normalizeCartItem).filter(Boolean))); } catch (_) {}
  }

  function cartTotal(items=loadCart()) {
    return items.reduce((s,x)=>s+Number(x.unit_price||0)*Number(x.quantity||0),0);
  }

  function cartItemCount(items=loadCart()) {
    return items.reduce((s,x)=>s+Number(x.quantity||0),0);
  }

  function cartItemName(x) { return x.order_kind==='custom' ? (x.custom_item||'Request khusus') : (x.menu_name||'Menu'); }
  function cartPlaceName(x) { return x.order_kind==='custom' ? (x.custom_place||'Tempat belum ditentukan') : (x.restaurant_name||'Tempat makan'); }

  function headerCartButtonHtml() {
    const qty=cartItemCount();
    return `<span class="header-cart-icon">🛒</span><span class="header-cart-label">Cart</span><b id="headerCartCount">${qty}</b>`;
  }

  function ensureFloatingCartButton() {
    let btn=document.getElementById('tlt-floating-cart-button');
    if(btn) return btn;
    btn=document.createElement('button');
    btn.id='tlt-floating-cart-button';
    btn.type='button';
    btn.hidden=true;
    btn.setAttribute('aria-label','Buka keranjang');
    btn.innerHTML='<span class="tlt-floating-cart-icon" aria-hidden="true">🛒</span><b class="tlt-floating-cart-count">0</b>';
    btn.onclick=openCartModal;
    document.body.appendChild(btn);
    return btn;
  }

  function updateCartButton() {
    const qty=cartItemCount();
    const isEmployee=state.profile?.role==='employee' && !!state.session;
    const btn=document.getElementById('headerCartBtn');
    if(btn){
      btn.hidden=!(isEmployee&&qty>0);
      btn.classList.toggle('has-items',qty>0);
      const count=btn.querySelector('b'); if(count) count.textContent=String(qty);
    }
    const floating=ensureFloatingCartButton();
    floating.hidden=!(isEmployee&&qty>0);
    floating.classList.toggle('has-items',qty>0);
    const floatingCount=floating.querySelector('.tlt-floating-cart-count');
    if(floatingCount) floatingCount.textContent=String(qty);
    document.querySelectorAll('[data-open-cart] b').forEach(el=>el.textContent=String(qty));
    floating.title=qty>0?`Buka keranjang • ${qty} item`:'Keranjang kosong';
  }

  function ensureCartModal() {
    let modal=document.getElementById('cartModal');
    if(modal) return modal;
    modal=document.createElement('div');
    modal.id='cartModal';
    modal.className='cart-modal';
    modal.hidden=true;
    modal.innerHTML='<div class="cart-modal-backdrop" data-close-cart></div><section class="cart-modal-panel" role="dialog" aria-modal="true" aria-labelledby="cartModalTitle"><div id="cartModalContent"></div></section>';
    document.body.appendChild(modal);
    modal.querySelector('[data-close-cart]').onclick=closeCartModal;
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!modal.hidden)closeCartModal();});
    return modal;
  }

  function openCartModal() {
    if(state.profile?.role!=='employee') return;
    const modal=ensureCartModal();
    renderCartModal();
    modal.hidden=false;
    document.body.classList.add('cart-modal-open');
  }

  function closeCartModal() {
    const modal=document.getElementById('cartModal');
    if(modal) modal.hidden=true;
    document.body.classList.remove('cart-modal-open');
  }

  function renderCartModal() {
    const modal=ensureCartModal(), root=modal.querySelector('#cartModalContent'), items=loadCart();
    root.innerHTML=`<div class="cart-modal-head"><div><span class="section-kicker">KERANJANG</span><h2 id="cartModalTitle">Cek pesanan sebelum checkout</h2><p>${items.length?`${cartItemCount(items)} item • ${money(cartTotal(items))}`:'Belum ada item di Cart'}</p></div><button class="cart-modal-close" type="button" data-close-cart-inner aria-label="Tutup">×</button></div>
      ${!items.length?`<div class="cart-modal-empty"><span>🛒</span><h3>Cart masih kosong</h3><p>Tambahkan menu atau Request Khusus dari halaman Pesan.</p><button type="button" class="btn btn-primary" data-close-cart-inner>Mulai pilih menu</button></div>`:`
      <div class="cart-modal-lines">${items.map(x=>`<article class="cart-modal-line">
        <div class="cart-modal-line-copy"><span class="cart-kind ${x.order_kind==='custom'?'custom':''}">${x.order_kind==='custom'?'Request Khusus':'Menu'}</span><strong>${esc(cartItemName(x))}</strong><small>${esc(cartPlaceName(x))} • ${mealLabel(x.meal_type)}</small>${x.notes?`<small>${esc(x.notes)}</small>`:''}<b>${money(x.unit_price)} / item</b></div>
        <div class="cart-modal-line-actions"><div class="cart-qty"><button type="button" data-cart-minus="${esc(x.local_id)}">−</button><input type="number" min="1" max="20" value="${Number(x.quantity||1)}" data-cart-qty="${esc(x.local_id)}"><button type="button" data-cart-plus="${esc(x.local_id)}">+</button></div><strong>${money(Number(x.unit_price||0)*Number(x.quantity||0))}</strong><button type="button" class="cart-remove-link" data-cart-remove="${esc(x.local_id)}">Hapus</button></div>
      </article>`).join('')}</div>
      <div class="cart-modal-summary"><div><span>Total item</span><strong>${cartItemCount(items)}</strong></div><div><span>Total perkiraan</span><strong>${money(cartTotal(items))}</strong></div></div>
      <label class="validation-check cart-check"><input type="checkbox" id="cartValidated"><span>Saya sudah mengecek menu, jumlah, sesi makan, dan catatan.</span></label>
      <div class="cart-modal-footer"><button type="button" class="btn btn-soft" id="clearCartBtn">Kosongkan</button><button type="button" class="btn btn-primary cart-checkout-btn" id="checkoutCartBtn" disabled>Checkout • Kirim ke Yanto</button></div>
      <p class="cart-modal-note">Isi Cart belum terlihat Yanto sebelum kamu menekan Checkout.</p>`}`;
    root.querySelectorAll('[data-close-cart-inner]').forEach(b=>b.onclick=closeCartModal);
    root.querySelectorAll('[data-cart-minus]').forEach(b=>b.onclick=()=>changeCartQty(b.dataset.cartMinus,-1));
    root.querySelectorAll('[data-cart-plus]').forEach(b=>b.onclick=()=>changeCartQty(b.dataset.cartPlus,1));
    root.querySelectorAll('[data-cart-remove]').forEach(b=>b.onclick=()=>removeCartItem(b.dataset.cartRemove));
    root.querySelectorAll('[data-cart-qty]').forEach(i=>i.onchange=()=>setCartQty(i.dataset.cartQty,Number(i.value||1)));
    const clear=root.querySelector('#clearCartBtn');if(clear)clear.onclick=clearCart;
    const check=root.querySelector('#cartValidated'),checkout=root.querySelector('#checkoutCartBtn');
    if(check&&checkout)check.onchange=()=>{checkout.disabled=!check.checked;};
    if(checkout)checkout.onclick=checkoutCart;
  }

  function syncCartViews(open=false) {
    updateCartButton();
    const modal=document.getElementById('cartModal');
    if(modal && !modal.hidden) renderCartModal();
    if(open) openCartModal();
  }

  function setCartQty(localId,qty) {
    const items=loadCart(), row=items.find(x=>x.local_id===localId);
    if(!row)return;
    row.quantity=Math.max(1,Math.min(20,Math.round(Number(qty)||1)));
    saveCart(items);syncCartViews();
  }

  function changeCartQty(localId,delta) {
    const items=loadCart(), row=items.find(x=>x.local_id===localId);
    if(!row)return;
    const next=Math.max(1,Math.min(20,Number(row.quantity||1)+delta));
    if(next===Number(row.quantity||1)&&delta>0) return toast('Maksimal 20 per item.','error');
    row.quantity=next;saveCart(items);syncCartViews();
  }

  function removeCartItem(localId) {
    saveCart(loadCart().filter(x=>x.local_id!==localId));syncCartViews();
  }

  function clearCart() {
    if(!loadCart().length)return;
    if(!confirm('Kosongkan seluruh isi Cart?'))return;
    saveCart([]);syncCartViews();toast('Cart dikosongkan.','success');
  }

  // Dipertahankan untuk kompatibilitas URL/state lama; Cart utama sekarang popup.
  function renderCartPage(el) {
    navigateTo('order').then(()=>setTimeout(openCartModal,0));
  }

  async function checkoutCart() {
    const check=document.getElementById('cartValidated');
    if(!check?.checked)return toast('Centang validasi Cart terlebih dahulu.','error');
    const items=loadCart();
    if(!items.length)return toast('Cart masih kosong.','error');
    const rows=[];
    for(const x of items){
      const quantity=Math.max(1,Math.min(20,Math.round(Number(x.quantity)||1)));
      if(x.order_kind==='menu'){
        const menu=state.menuItems.find(m=>m.id===x.menu_item_id&&m.is_active);
        const restaurant=state.restaurants.find(r=>r.id===x.restaurant_id&&r.is_active);
        if(!menu||!restaurant)return toast(`${cartItemName(x)} sudah tidak aktif. Hapus dari Cart lalu pilih ulang.`,'error');
        rows.push({user_id:state.session.user.id,order_kind:'menu',restaurant_id:restaurant.id,menu_item_id:menu.id,meal_type:x.meal_type,order_date:jakartaNow().date,quantity,unit_price:Number(menu.price||0),notes:String(x.notes||'').trim(),status:'pending'});
      }else{
        const custom_item=String(x.custom_item||'').trim(),custom_place=String(x.custom_place||'').trim();
        if(!custom_item||!custom_place)return toast('Ada Request Khusus yang belum lengkap. Hapus lalu tambahkan ulang.','error');
        rows.push({user_id:state.session.user.id,order_kind:'custom',meal_type:x.meal_type,order_date:jakartaNow().date,quantity,unit_price:Math.max(0,Number(x.unit_price)||0),custom_item,custom_place,notes:String(x.notes||'').trim(),status:'pending'});
      }
    }
    try{
      const checkout=document.getElementById('checkoutCartBtn'); if(checkout){checkout.disabled=true;checkout.textContent='Mengirim pesanan…';}
      const {error}=await sb.from('orders').insert(rows);if(error)throw error;
      saveCart([]);closeCartModal();updateCartButton();
      toast(`${rows.length} baris pesanan berhasil dikirim ke Yanto.`,'success');
      await refreshData();state.page='my-orders';renderApp();
    }catch(err){toast(err.message||'Checkout gagal. Pastikan update database sesi Makan Sore sudah dijalankan.','error');renderCartModal();}
  }


  function renderEmployeeHome(el) {
    const now = jakartaNow();
    const userId = state.session?.user?.id;
    const todays = state.orders
      .filter(o => o.user_id === userId && o.order_date === now.date)
      .sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
    const active = todays.filter(o => !['purchased','cancelled'].includes(o.status));
    const meal = MEAL_META[autoMealType()];
    const f = financeForUser(userId, now.date);
    const bal = balanceDisplay(f.closing);

    el.innerHTML = `
      ${welcomeBanner()}
      ${mealScheduleHtml()}

      <section class="employee-home-actions">
        <button type="button" class="employee-order-cta" id="goOrderPage">
          <span class="employee-order-cta-icon">🍽️</span>
          <span class="employee-order-cta-copy">
            <small>PEMESANAN KHUSUS</small>
            <strong>Pesan Makanan</strong>
            <b>${meal.icon} Sesi sekarang: ${meal.label}</b>
          </span>
          <span class="employee-order-cta-arrow">›</span>
        </button>
        <button type="button" class="employee-home-mini-card" id="goMyOrders">
          <span>🧾</span><div><small>Pesanan hari ini</small><strong>${todays.length}</strong><b>${active.length} masih diproses</b></div>
        </button>
        <button type="button" class="employee-home-mini-card" id="goBalance">
          <span>💳</span><div><small>Saldo saat ini</small><strong>${esc(bal.short)}</strong><b>${esc(bal.text)}</b></div>
        </button>
      </section>

      <section class="card employee-today-card">
        <div class="section-head-inline">
          <div><span class="section-kicker">PESANAN HARI INI</span><h3>Status terbaru</h3><p class="hint">Ringkasan saja. Untuk detail lengkap buka menu Pesanan.</p></div>
          <button type="button" class="btn btn-soft btn-sm" id="openAllOrders">Lihat semua</button>
        </div>
        ${todays.length
          ? `<div class="employee-home-order-list">${todays.slice(0,4).map(o => {
              const statusCls=o.status==='pending'?'badge-warn':o.status==='cancelled'?'badge-danger':o.status==='purchased'?'badge-ok':'badge-neutral';
              return `<article class="employee-home-order-item">
                <div><strong>${esc(orderItemName(o))} × ${Number(o.quantity||1)}</strong><span>${esc(orderPlaceName(o))} • ${mealLabel(o.meal_type)}</span></div>
                <div><b>${money(orderTotal(o))}</b><span class="badge ${statusCls}">${statusLabel(o.status)}</span></div>
              </article>`;
            }).join('')}</div>`
          : `<div class="employee-empty-order"><span>🍜</span><div><strong>Belum ada pesanan hari ini</strong><p>Kalau sudah lapar, buka halaman Pesan Makanan. Jadwal dan informasi jam tetap ada di Beranda ini.</p></div><button type="button" class="btn btn-primary" id="emptyGoOrder">Pesan sekarang</button></div>`
        }
      </section>
    `;

    const goOrder = () => navigateTo('order');
    document.getElementById('goOrderPage').onclick = goOrder;
    const emptyGo = document.getElementById('emptyGoOrder'); if (emptyGo) emptyGo.onclick = goOrder;
    document.getElementById('goMyOrders').onclick = () => navigateTo('my-orders');
    document.getElementById('goBalance').onclick = () => navigateTo('my-balance');
    document.getElementById('openAllOrders').onclick = () => navigateTo('my-orders');
  }

    function renderOrderPage(el) {
    const restaurants = activeRestaurants();
    const selectedMeal=autoMealType();
    const meal=MEAL_META[selectedMeal];
    el.innerHTML = `
      <section class="standalone-order-head">
        <button type="button" class="order-back-home" id="orderBackHome">‹ Beranda</button>
        <div class="standalone-order-title"><span class="section-kicker">PESAN MAKANAN</span><h2>Mau pesan apa, ${esc(firstName())}?</h2><p>Halaman ini khusus untuk pemesanan. Pilih menu atau Request Khusus, masukkan ke Cart, lalu checkout.</p></div>
        <div class="auto-meal-card compact"><span>${meal.icon}</span><div><small>Sesi otomatis</small><strong>${meal.label}</strong><b>Mengikuti waktu saat ini</b></div></div>
      </section>
      <section class="card order-composer-card standalone-order-card">
        <div class="order-composer-head"><div><span class="section-kicker">PILIH PESANAN</span><h3>Pesanan baru</h3><p>Menu utama dan Request Khusus dipisahkan supaya lebih gampang dipilih.</p></div><button type="button" class="mini-cart-link" data-open-cart>🛒 Lihat Cart <b>${cartItemCount()}</b></button></div>
        <div class="tabs order-tabs modern-tabs">
          <button class="${state.orderMode==='menu'?'active':''}" data-order-mode="menu"><span>🍽️</span> Menu makanan</button>
          <button class="${state.orderMode==='custom'?'active':''}" data-order-mode="custom"><span>✍️</span> Request khusus</button>
        </div>
        ${state.orderMode === 'menu' ? `
          <div class="order-flow-title"><span class="step-pill">1</span><div><h3>Pilih menu</h3><p>Sesi sudah dipilih otomatis dari jam sekarang. Kamu tetap bisa menggantinya bila diperlukan.</p></div></div>
          <form id="orderForm" class="order-builder modern-order-builder">
            <div class="field"><label>Sesi makan</label><select id="mealType">${mealOptionsHtml(selectedMeal)}</select><div class="hint">Sesi dipilih otomatis mengikuti waktu saat halaman dibuka.</div></div>
            <div class="field"><label>Restoran / warung</label><select id="restaurantId" required><option value="">Pilih tempat</option>${restaurants.map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Menu</label><select id="menuId" required disabled><option value="">Pilih tempat dulu</option></select></div>
            <div class="field"><label>Jumlah</label><input id="qty" type="number" min="1" max="20" value="1" required></div>
            <div class="field span-2"><label>Catatan (opsional)</label><textarea id="notes" maxlength="300" placeholder="Contoh: tidak pedas, tanpa bawang"></textarea></div>
            <div class="price-box span-2"><span>Total item</span><strong id="orderTotal">Rp0</strong></div>
            <button class="btn btn-primary span-2 order-add-btn" type="submit" ${!restaurants.length?'disabled':''}>＋ Tambahkan ke Cart</button>
          </form>
          ${!restaurants.length?'<p class="hint">Belum ada tempat aktif. Gunakan Request Khusus atau minta Yanto menambahkan tempat/menu.</p>':''}
        ` : `
          <div class="custom-order-intro"><span>✍️</span><div><strong>Request Khusus / titip beli</strong><p>Tulis item dan tempatnya. Request masuk ke Cart dulu dan belum terlihat Yanto sampai Checkout.</p></div></div>
          <form id="customOrderForm" class="order-builder modern-order-builder">
            <div class="field"><label>Sesi makan</label><select id="customMealType">${mealOptionsHtml(selectedMeal)}</select></div>
            <div class="field"><label>Jumlah</label><input id="customQty" type="number" min="1" max="20" value="1" required></div>
            ${customMenuReferenceHtml(restaurants)}
            <div class="field"><label>Item yang dititip</label><input id="customItem" required maxlength="120" placeholder="Contoh: es kopi susu"></div>
            <div class="field"><label>Tempat beli</label><input id="customPlace" required maxlength="120" placeholder="Contoh: Kopi ABC / warung dekat kantor"></div>
            <div class="field span-2"><label>Perkiraan harga satuan</label><input id="customPrice" type="number" min="0" step="500" value="0" required><div class="hint">Boleh 0 kalau harga belum diketahui. Yanto dapat mengisi harga aktual.</div></div>
            <div class="field span-2"><label>Keterangan khusus</label><textarea id="customNotes" maxlength="500" placeholder="Contoh: tanpa gula, ukuran besar"></textarea></div>
            <div class="price-box span-2"><span>Perkiraan total</span><strong id="customTotal">Rp0</strong></div>
            <button class="btn btn-primary span-2 order-add-btn" type="submit">＋ Tambahkan Request ke Cart</button>
          </form>`}
      </section>`;

    const orderBackHome=document.getElementById('orderBackHome');
    if(orderBackHome) orderBackHome.onclick=()=>navigateTo('employee-home');
    document.querySelectorAll('[data-open-cart]').forEach(b=>b.onclick=openCartModal);
    document.querySelectorAll('[data-order-mode]').forEach(b => b.onclick = async () => { state.orderMode=b.dataset.orderMode; if(state.orderMode==='custom'){try{await refreshData();}catch(_){}} renderPage(); });
    if (state.orderMode === 'menu') {
      const restSel = document.getElementById('restaurantId'), menuSel = document.getElementById('menuId'), qty = document.getElementById('qty');
      const updateTotal = () => { const opt=menuSel.options[menuSel.selectedIndex]; document.getElementById('orderTotal').textContent=money(Number(opt?.dataset?.price||0)*Number(qty.value||0)); };
      restSel.onchange = () => {
        const menus=activeMenus(restSel.value); menuSel.disabled=!menus.length;
        menuSel.innerHTML=menus.length?`<option value="">Pilih menu</option>${menus.map(m=>`<option value="${m.id}" data-price="${m.price}">${esc(m.name)} — ${money(m.price)}</option>`).join('')}`:'<option value="">Belum ada menu</option>';
        updateTotal();
      };
      menuSel.onchange=updateTotal; qty.oninput=updateTotal;
      document.getElementById('orderForm').onsubmit=createMenuOrder;
    } else {
      const p=document.getElementById('customPrice'), q=document.getElementById('customQty'), ref=document.getElementById('customRestaurantRef');
      const update=()=>document.getElementById('customTotal').textContent=money(Number(p.value||0)*Number(q.value||0));
      p.oninput=update; q.oninput=update;
      if(ref){ref.onchange=updateCustomMenuReference; updateCustomMenuReference();}
      document.getElementById('customOrderForm').onsubmit=addCustomToCart;
    }
  }

    async function createMenuOrder(e) {
    e.preventDefault();
    const restaurantId=document.getElementById('restaurantId').value;
    const menu_item_id=document.getElementById('menuId').value;
    const item=state.menuItems.find(m=>m.id===menu_item_id&&m.restaurant_id===restaurantId);
    const restaurant=state.restaurants.find(r=>r.id===restaurantId);
    const quantity=Math.max(1,Math.min(20,Number(document.getElementById('qty').value||1)));
    if(!item||!restaurant) return toast('Pilih restoran dan menu terlebih dahulu.','error');
    const notes=document.getElementById('notes').value.trim(), meal_type=document.getElementById('mealType').value;
    const items=loadCart();
    const same=items.find(x=>x.order_kind==='menu'&&x.menu_item_id===item.id&&x.meal_type===meal_type&&String(x.notes||'')===notes);
    if(same){
      if(Number(same.quantity||0)+quantity>20) return toast('Jumlah gabungan menu yang sama maksimal 20.','error');
      same.quantity=Number(same.quantity||0)+quantity;same.unit_price=Number(item.price||0);
    }else{
      items.push({local_id:makeLocalId(),order_kind:'menu',restaurant_id:restaurant.id,restaurant_name:restaurant.name,menu_item_id:item.id,menu_name:item.name,meal_type,quantity,unit_price:Number(item.price||0),notes});
    }
    saveCart(items);updateCartButton();
    toast('Menu masuk Cart. Tinggal tambah lagi atau checkout.','success');
    openCartModal();
  }

  async function addCustomToCart(e) {
    e.preventDefault();
    const custom_item=document.getElementById('customItem').value.trim();
    const custom_place=document.getElementById('customPlace').value.trim();
    if(!custom_item||!custom_place)return toast('Item dan tempat beli wajib diisi.','error');
    const quantity=Math.max(1,Math.min(20,Number(document.getElementById('customQty').value||1)));
    const row={local_id:makeLocalId(),order_kind:'custom',meal_type:document.getElementById('customMealType').value,quantity,unit_price:Math.max(0,Number(document.getElementById('customPrice').value||0)),custom_item,custom_place,notes:document.getElementById('customNotes').value.trim(),restaurant_ref_id:state.customRestaurantRefId||''};
    const items=loadCart();items.push(row);saveCart(items);updateCartButton();
    toast('Request Khusus masuk Cart.','success');
    state.customRestaurantRefId='';
    openCartModal();
  }

    function currentUserOrders() { return state.orders.filter(o => o.user_id === state.session.user.id); }
  function currentUserPayments() { return state.payments.filter(p => p.user_id === state.session.user.id); }
  function validOrders() { return state.orders.filter(o => o.status !== 'cancelled'); }

  function financeForUser(userId, dateStr) {
    const beforeOrders=sumOrderAmounts(validOrders().filter(o=>o.user_id===userId && o.order_date<dateStr));
    const beforePayments=sumPaymentAmounts(state.payments.filter(p=>p.user_id===userId && p.payment_date<dateStr));
    const dayOrders=validOrders().filter(o=>o.user_id===userId && o.order_date===dateStr);
    const dayPayments=state.payments.filter(p=>p.user_id===userId && p.payment_date===dateStr);
    const orderToday=sumOrderAmounts(dayOrders);
    const paidToday=sumPaymentAmounts(dayPayments);
    const opening=beforePayments-beforeOrders;
    const closing=opening+paidToday-orderToday;
    return {opening, orderToday, paidToday, closing, dayOrders, dayPayments};
  }

  function allTimeBalance(userId) {
    const total=sumOrderAmounts(validOrders().filter(o=>o.user_id===userId));
    const paid=sumPaymentAmounts(state.payments.filter(p=>p.user_id===userId));
    return paid-total;
  }

  function canEmployeeChangeOrder(o) {
    return state.profile?.role === 'employee' && o.user_id === state.session?.user?.id && o.status === 'pending';
  }

  function orderRowHtml(o, showPayment = false, employeeActions = false) {
    const total=orderTotal(o), canChange=employeeActions && canEmployeeChangeOrder(o);
    const statusCls=o.status==='pending'?'badge-warn':o.status==='cancelled'?'badge-danger':o.status==='purchased'?'badge-ok':'badge-neutral';
    return `<div class="order-row modern-order-row"><div class="order-main"><div class="order-title-line"><strong>${esc(orderItemName(o))} × ${o.quantity}</strong>${o.order_kind==='custom'?'<span class="badge badge-warn">Request khusus</span>':''}</div><div class="meta">${esc(orderPlaceName(o))} • ${mealLabel(o.meal_type)}<br>${formatDate(o.order_date)} • ${formatTime(o.created_at)} WIB • <span class="badge ${statusCls}">${statusLabel(o.status)}</span>${o.notes?`<br>Catatan: ${esc(o.notes)}`:''}</div></div><div class="order-side"><strong>${money(total)}</strong>${o.order_kind==='custom'&&Number(o.unit_price||0)===0?'<div class="meta">Harga belum diisi Yanto</div>':''}${showPayment?'<div class="meta">Pembayaran dicatat terpisah</div>':''}${employeeActions?`<div class="employee-order-actions"><button class="btn btn-reorder btn-sm" data-reorder-order="${o.id}">↻ Pesan lagi</button>${canChange?`<button class="btn btn-soft btn-sm" data-edit-order="${o.id}">Edit</button><button class="btn btn-danger btn-sm" data-delete-order="${o.id}">Hapus</button>`:'<span class="meta order-locked">🔒 Terkunci</span>'}</div>`:''}</div></div>`;
  }

  function editMenusForRestaurant(restId,currentMenuId) {
    return state.menuItems.filter(m=>m.restaurant_id===restId && (m.is_active || m.id===currentMenuId));
  }

  function employeeEditFormHtml(o) {
    if(!canEmployeeChangeOrder(o)) return '';
    if(o.order_kind==='menu') {
      const restaurants=state.restaurants.filter(r=>r.is_active || r.id===o.restaurant_id);
      const menus=editMenusForRestaurant(o.restaurant_id,o.menu_item_id);
      return `<form id="employeeEditOrderForm" class="employee-edit-card order-builder" data-editing-id="${o.id}">
        <div class="field"><label>Sesi</label><select id="editMealType">${mealOptionsHtml(o.meal_type)}</select></div>
        <div class="field"><label>Jumlah</label><input id="editQty" type="number" min="1" max="20" value="${Number(o.quantity||1)}" required></div>
        <div class="field"><label>Restoran / warung</label><select id="editRestaurantId" required>${restaurants.map(r=>`<option value="${r.id}" ${r.id===o.restaurant_id?'selected':''}>${esc(r.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Menu</label><select id="editMenuId" required>${menus.map(m=>`<option value="${m.id}" data-price="${m.price}" ${m.id===o.menu_item_id?'selected':''}>${esc(m.name)} — ${money(m.price)}</option>`).join('')}</select></div>
        <div class="field span-2"><label>Catatan (opsional)</label><textarea id="editNotes" maxlength="300">${esc(o.notes||'')}</textarea></div>
        <div class="employee-edit-actions span-2"><button class="btn btn-primary" type="submit">Simpan perubahan</button><button class="btn btn-soft" type="button" data-cancel-edit>Batalkan</button></div>
      </form>`;
    }
    return `<form id="employeeEditOrderForm" class="employee-edit-card order-builder" data-editing-id="${o.id}">
      <div class="field"><label>Sesi</label><select id="editMealType">${mealOptionsHtml(o.meal_type)}</select></div>
      <div class="field"><label>Jumlah</label><input id="editQty" type="number" min="1" max="20" value="${Number(o.quantity||1)}" required></div>
      <div class="field"><label>Item yang dititip</label><input id="editCustomItem" required maxlength="120" value="${esc(o.custom_item||'')}"></div>
      <div class="field"><label>Tempat beli</label><input id="editCustomPlace" required maxlength="120" value="${esc(o.custom_place||'')}"></div>
      <div class="field span-2"><label>Perkiraan harga satuan</label><input id="editCustomPrice" type="number" min="0" step="500" value="${Number(o.unit_price||0)}"></div>
      <div class="field span-2"><label>Keterangan khusus</label><textarea id="editNotes" maxlength="500">${esc(o.notes||'')}</textarea></div>
      <div class="employee-edit-actions span-2"><button class="btn btn-primary" type="submit">Simpan perubahan</button><button class="btn btn-soft" type="button" data-cancel-edit>Batalkan</button></div>
    </form>`;
  }

  function renderMyOrders(el) {
    const todayStr=jakartaNow().date;
    const all=[...currentUserOrders()].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
    const orders=all.filter(o=>o.order_date===todayStr);
    const historyBase=all.filter(o=>o.order_date!==todayStr);
    const history=state.employeeHistoryDate
      ? historyBase.filter(o=>o.order_date===state.employeeHistoryDate)
      : historyBase.slice(0,12);
    const editing=orders.find(o=>o.id===state.editingOrderId && canEmployeeChangeOrder(o));
    if(state.editingOrderId && !editing) state.editingOrderId=null;
    const historyCaption=state.employeeHistoryDate
      ? `Pesanan tanggal <b>${esc(formatDate(state.employeeHistoryDate,false))}</b>.`
      : '12 pesanan terakhir. Bisa langsung Pesan lagi tanpa mengetik ulang.';
    el.innerHTML=`${welcomeBanner()}<div class="page-head page-head-spaced"><div><span class="section-kicker">PESANAN SAYA</span><h2>Pesanan hari ini</h2><p>Edit/hapus hanya tersedia selama status masih <b>Menunggu Yanto</b>. Tombol <b>Pesan lagi</b> langsung menyalin detail ke Cart.</p></div><button class="btn btn-primary btn-sm" data-go-order>＋ Pesan baru</button></div>
      <section class="card employee-orders-card"><div class="list">${orders.length?orders.map(o=>`${orderRowHtml(o,true,true)}${state.editingOrderId===o.id?employeeEditFormHtml(o):''}`).join(''):'<div class="empty">Belum ada pesanan hari ini.</div>'}</div></section>
      <section class="card recent-history-card" style="margin-top:16px">
        <div class="employee-history-head"><div><span class="section-kicker">RIWAYAT</span><h3>Pesanan sebelumnya</h3><p class="hint">${historyCaption}</p></div>
          <div class="employee-history-filter"><label><span>Filter tanggal</span><input id="employeeHistoryDate" type="date" max="${todayStr}" value="${esc(state.employeeHistoryDate||'')}"></label>${state.employeeHistoryDate?'<button id="clearEmployeeHistoryDate" class="btn btn-soft btn-sm" type="button">Semua tanggal</button>':''}</div>
        </div>
        <div class="list">${history.length?history.map(o=>orderRowHtml(o,false,true)).join(''):'<div class="empty">Tidak ada riwayat pada tanggal tersebut.</div>'}</div>
      </section>`;
    document.querySelector('[data-go-order]')?.addEventListener('click',()=>navigateTo('order'));
    const historyDate=document.getElementById('employeeHistoryDate');
    if(historyDate) historyDate.onchange=()=>{state.employeeHistoryDate=historyDate.value||'';renderPage();};
    const clearHistory=document.getElementById('clearEmployeeHistoryDate');
    if(clearHistory) clearHistory.onclick=()=>{state.employeeHistoryDate='';renderPage();};
    document.querySelectorAll('[data-edit-order]').forEach(b=>b.onclick=()=>{state.editingOrderId=b.dataset.editOrder;renderPage();});
    document.querySelectorAll('[data-delete-order]').forEach(b=>b.onclick=()=>deleteEmployeeOrder(b.dataset.deleteOrder));
    document.querySelectorAll('[data-reorder-order]').forEach(b=>b.onclick=()=>reorderOrder(b.dataset.reorderOrder));
    const cancel=document.querySelector('[data-cancel-edit]');if(cancel)cancel.onclick=()=>{state.editingOrderId=null;renderPage();};
    const form=document.getElementById('employeeEditOrderForm');if(form)form.onsubmit=saveEmployeeOrderEdit;
    const rest=document.getElementById('editRestaurantId');if(rest)rest.onchange=()=>{
      const order=state.orders.find(x=>x.id===state.editingOrderId), menu=document.getElementById('editMenuId'), menus=editMenusForRestaurant(rest.value,order?.menu_item_id);
      menu.innerHTML=menus.map(m=>`<option value="${m.id}" data-price="${m.price}">${esc(m.name)} — ${money(m.price)}</option>`).join('');
    };
  }

  function reorderOrder(id) {
    const o=state.orders.find(x=>x.id===id && x.user_id===state.session.user.id); if(!o)return;
    const items=loadCart();
    if(o.order_kind==='menu'){
      const menu=state.menuItems.find(m=>m.id===o.menu_item_id&&m.is_active), restaurant=state.restaurants.find(r=>r.id===o.restaurant_id&&r.is_active);
      if(!menu||!restaurant)return toast('Menu/restoran ini sudah tidak aktif. Silakan pilih menu lain.','error');
      items.push({local_id:makeLocalId(),order_kind:'menu',restaurant_id:restaurant.id,restaurant_name:restaurant.name,menu_item_id:menu.id,menu_name:menu.name,meal_type:o.meal_type,quantity:Number(o.quantity||1),unit_price:Number(menu.price||0),notes:o.notes||''});
    } else {
      items.push({local_id:makeLocalId(),order_kind:'custom',meal_type:o.meal_type,quantity:Number(o.quantity||1),unit_price:Number(o.unit_price||0),custom_item:o.custom_item||'',custom_place:o.custom_place||'',notes:o.notes||''});
    }
    saveCart(items);updateCartButton();toast('Pesanan yang sama sudah masuk Cart.','success');openCartModal();
  }

    async function saveEmployeeOrderEdit(e) {
    e.preventDefault();
    const id=state.editingOrderId, o=state.orders.find(x=>x.id===id);
    if(!o || !canEmployeeChangeOrder(o)) return toast('Pesanan sudah dikunci Yanto dan tidak dapat diedit.','error');
    const update={meal_type:document.getElementById('editMealType').value,quantity:Number(document.getElementById('editQty').value),notes:document.getElementById('editNotes').value.trim(),status:'pending'};
    if(o.order_kind==='menu') {
      const menuId=document.getElementById('editMenuId').value, item=state.menuItems.find(m=>m.id===menuId);
      if(!item) return toast('Pilih menu yang valid.','error');
      update.restaurant_id=document.getElementById('editRestaurantId').value;update.menu_item_id=menuId;update.unit_price=Number(item.price||0);
    } else {
      update.custom_item=document.getElementById('editCustomItem').value.trim();update.custom_place=document.getElementById('editCustomPlace').value.trim();update.unit_price=Number(document.getElementById('editCustomPrice').value||0);
      if(!update.custom_item||!update.custom_place) return toast('Item dan tempat beli wajib diisi.','error');
    }
    try{const{error}=await sb.from('orders').update(update).eq('id',id);if(error)throw error;toast('Pesanan berhasil diperbarui.','success');state.editingOrderId=null;await refreshData();renderPage();}catch(err){toast(err.message||'Pesanan tidak dapat diedit. Mungkin sudah diproses Yanto.','error');await refreshData();renderPage();}
  }

  async function deleteEmployeeOrder(id) {
    const o=state.orders.find(x=>x.id===id);
    if(!o || !canEmployeeChangeOrder(o)) return toast('Pesanan sudah dikunci Yanto dan tidak dapat dihapus.','error');
    if(!confirm(`Hapus pesanan ${orderItemName(o)}?`)) return;
    try{const{error}=await sb.from('orders').delete().eq('id',id);if(error)throw error;toast('Pesanan berhasil dihapus.','success');if(state.editingOrderId===id)state.editingOrderId=null;await refreshData();renderPage();}catch(err){toast(err.message||'Pesanan tidak dapat dihapus. Mungkin sudah diproses Yanto.','error');await refreshData();renderPage();}
  }

  function renderMyBalance(el) {
    const dateStr=jakartaNow().date, f=financeForUser(state.session.user.id,dateStr), open=balanceDisplay(f.opening), close=balanceDisplay(f.closing);
    el.innerHTML=`<div class="page-head"><h2>Saldo saya dengan Yanto</h2><p>Nominal harian di-reset pada tampilan. Yang dibawa ke hari berikutnya hanya selisih kurang bayar atau uang lebih.</p></div>
      <div class="grid grid-4">
        <div class="card metric ${f.opening<0?'negative':f.opening>0?'positive':''}"><div class="label">Saldo bawaan dari kemarin</div><div class="value">${open.short}</div><div class="sub">${open.text}</div></div>
        <div class="card metric"><div class="label">Belanja hari ini</div><div class="value">${money(f.orderToday)}</div><div class="sub">${f.dayOrders.length} pesanan</div></div>
        <div class="card metric"><div class="label">Bayar hari ini</div><div class="value">${money(f.paidToday)}</div><div class="sub">Cash + transfer yang dicatat Yanto</div></div>
        <div class="card metric ${f.closing<0?'negative':f.closing>0?'positive':''}"><div class="label">Saldo akhir hari ini</div><div class="value">${close.short}</div><div class="sub">${close.text} • ini yang dibawa ke hari berikutnya</div></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px">
        <div class="card"><h3>Pesanan hari ini</h3><div class="list">${f.dayOrders.length?f.dayOrders.map(o=>orderRowHtml(o)).join(''):'<div class="empty">Belum ada pesanan hari ini.</div>'}</div></div>
        <div class="card"><h3>Pembayaran hari ini</h3>${paymentListHtml(f.dayPayments)}</div>
      </div>`;
  }

  function paymentListHtml(payments, allowDelete=false) {
    if(!payments.length) return '<div class="empty">Belum ada pembayaran.</div>';
    return `<div class="list">${payments.map(p=>`<div class="payment-row"><div><strong>${money(p.amount)}</strong><div class="meta">${paymentMethodLabel(p.method)} • ${formatTime(p.created_at)} WIB${p.notes?`<br>${esc(p.notes)}`:''}</div></div>${allowDelete?`<button class="btn btn-danger btn-sm" data-delete-payment="${p.id}">Hapus</button>`:''}</div>`).join('')}</div>`;
  }

  function employeeIdsWithActivity() {
    const ids=new Set();
    state.people.filter(p=>p.role==='employee').forEach(p=>ids.add(p.id));
    state.orders.forEach(o=>ids.add(o.user_id)); state.payments.forEach(p=>ids.add(p.user_id));
    return [...ids].filter(id=>id!==state.session.user.id || state.profile.role!=='yanto');
  }

  function personName(id) { return state.people.find(p=>p.id===id)?.full_name || state.orders.find(o=>o.user_id===id)?.profiles?.full_name || state.payments.find(p=>p.user_id===id)?.profiles?.full_name || 'Karyawan'; }

  function yantoSummaries(dateStr) {
    return employeeIdsWithActivity().map(id=>({id,name:personName(id),...financeForUser(id,dateStr)}))
      .filter(x=>x.opening!==0||x.orderToday!==0||x.paidToday!==0||x.dayOrders.length||x.dayPayments.length)
      .sort((a,b)=>a.name.localeCompare(b.name));
  }

  function yantoAdditionalOrderFormHtml() {
    const employees=state.people.filter(p=>p.role==='employee').sort((a,b)=>a.full_name.localeCompare(b.full_name));
    const restaurants=activeRestaurants().sort((a,b)=>a.name.localeCompare(b.name));
    return `<div class="additional-order-box">
      <div class="section-head-inline"><div><h3>Tambah pesanan dadakan karyawan</h3><p class="hint">Untuk pesanan tambahan yang disampaikan langsung ke Yanto tetapi belum diinput karyawan. Setelah disimpan, status langsung <b>Sudah dipesan</b> dan karyawan tidak dapat mengedit atau menghapusnya.</p></div></div>
      <form id="yantoAdditionalOrderForm" class="order-builder additional-order-form">
        <div class="field"><label>Karyawan</label><select id="yantoAddUser" required><option value="">Pilih karyawan</option>${employees.map(p=>`<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></div>
        <div class="field"><label>Tanggal pesanan</label><input id="yantoAddDate" type="date" value="${state.yantoDate}" max="${jakartaNow().date}" required></div>
        <div class="field"><label>Sesi</label><select id="yantoAddMeal">${mealOptionsHtml(autoMealType())}</select></div>
        <div class="field"><label>Jenis pesanan</label><select id="yantoAddKind"><option value="menu">Menu terdaftar</option><option value="custom">Pesanan custom / dadakan</option></select></div>

        <div id="yantoAddMenuFields" class="additional-kind-fields span-2">
          <div class="field"><label>Restoran / warung</label><select id="yantoAddRestaurant"><option value="">Pilih tempat</option>${restaurants.map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Menu</label><select id="yantoAddMenu" disabled><option value="">Pilih tempat dulu</option></select></div>
        </div>

        <div id="yantoAddCustomFields" class="additional-kind-fields span-2" hidden>
          <div class="field"><label>Nama pesanan / menu</label><input id="yantoAddCustomItem" maxlength="120" placeholder="Contoh: Es teh jumbo / ayam geprek level 2"></div>
          <div class="field"><label>Tempat beli</label><input id="yantoAddCustomPlace" maxlength="120" placeholder="Nama warung / restoran"></div>
          <div class="field span-2"><label>Harga satuan</label><input id="yantoAddCustomPrice" type="number" min="0" step="500" value="0"><div class="hint">Boleh 0 jika harga belum diketahui; Yanto dapat memperbaruinya dari daftar Belanja.</div></div>
        </div>

        <div class="field"><label>Jumlah</label><input id="yantoAddQty" type="number" min="1" max="20" value="1" required></div>
        <div class="field"><label>Status setelah disimpan</label><div class="locked-status-box"><span class="badge badge-ok">Sudah dipesan</span><small>Otomatis terkunci untuk karyawan</small></div></div>
        <div class="field span-2"><label>Catatan (opsional)</label><textarea id="yantoAddNotes" maxlength="500" placeholder="Contoh: pesanan dadakan via WA / titip langsung ke Yanto"></textarea></div>
        <div class="price-box span-2"><span>Total pesanan tambahan</span><strong id="yantoAddTotal">Rp0</strong></div>
        <button class="btn btn-primary span-2" type="submit" ${!employees.length?'disabled':''}>Tambahkan ke pesanan karyawan</button>
      </form>
      ${!employees.length?'<div class="notice danger-note" style="margin-top:10px">Belum ada akun karyawan yang dapat dipilih.</div>':''}
    </div>`;
  }

  function bindYantoAdditionalOrderForm() {
    const form=document.getElementById('yantoAdditionalOrderForm'); if(!form)return;
    const kind=document.getElementById('yantoAddKind'), menuFields=document.getElementById('yantoAddMenuFields'), customFields=document.getElementById('yantoAddCustomFields');
    const rest=document.getElementById('yantoAddRestaurant'), menu=document.getElementById('yantoAddMenu'), qty=document.getElementById('yantoAddQty'), customPrice=document.getElementById('yantoAddCustomPrice'), total=document.getElementById('yantoAddTotal');
    const updateTotal=()=>{
      let price=0;
      if(kind.value==='menu'){
        const opt=menu.options[menu.selectedIndex]; price=Number(opt?.dataset?.price||0);
      } else price=Number(customPrice.value||0);
      total.textContent=money(price*Number(qty.value||0));
    };
    const toggleKind=()=>{
      const isMenu=kind.value==='menu';
      menuFields.hidden=!isMenu; customFields.hidden=isMenu;
      document.getElementById('yantoAddCustomItem').required=!isMenu;
      document.getElementById('yantoAddCustomPlace').required=!isMenu;
      rest.required=isMenu; menu.required=isMenu;
      updateTotal();
    };
    kind.onchange=toggleKind;
    rest.onchange=()=>{
      const menus=activeMenus(rest.value); menu.disabled=!menus.length;
      menu.innerHTML=menus.length?`<option value="">Pilih menu</option>${menus.map(m=>`<option value="${m.id}" data-price="${m.price}">${esc(m.name)} — ${money(m.price)}</option>`).join('')}`:'<option value="">Belum ada menu</option>';
      updateTotal();
    };
    menu.onchange=updateTotal; qty.oninput=updateTotal; customPrice.oninput=updateTotal;
    form.onsubmit=createYantoAdditionalOrder;
    toggleKind();
  }

  async function createYantoAdditionalOrder(e) {
    e.preventDefault();
    const userId=document.getElementById('yantoAddUser').value;
    const orderDate=document.getElementById('yantoAddDate').value;
    const kind=document.getElementById('yantoAddKind').value;
    const qty=Number(document.getElementById('yantoAddQty').value||1);
    if(!userId) return toast('Pilih karyawan terlebih dahulu.','error');
    const payload={
      user_id:userId, order_kind:kind, meal_type:document.getElementById('yantoAddMeal').value,
      order_date:orderDate, quantity:qty, notes:document.getElementById('yantoAddNotes').value.trim(), status:'ordered'
    };
    if(kind==='menu'){
      const restaurantId=document.getElementById('yantoAddRestaurant').value, menuId=document.getElementById('yantoAddMenu').value;
      const item=state.menuItems.find(m=>m.id===menuId && m.restaurant_id===restaurantId);
      if(!restaurantId || !item) return toast('Pilih restoran dan menu yang valid.','error');
      payload.restaurant_id=restaurantId; payload.menu_item_id=menuId; payload.unit_price=Number(item.price||0);
    } else {
      const item=document.getElementById('yantoAddCustomItem').value.trim(), place=document.getElementById('yantoAddCustomPlace').value.trim();
      if(!item || !place) return toast('Isi nama pesanan dan tempat beli.','error');
      payload.custom_item=item; payload.custom_place=place; payload.unit_price=Number(document.getElementById('yantoAddCustomPrice').value||0);
    }
    try{
      const {error}=await sb.from('orders').insert(payload); if(error)throw error;
      state.yantoDate=orderDate;
      toast(`Pesanan tambahan untuk ${personName(userId)} berhasil dicatat dan langsung berstatus Sudah dipesan.`,'success');
      await refreshData(); renderPage();
    }catch(err){toast(err.message||'Gagal menambahkan pesanan. Pastikan migration v4.8 sudah dijalankan.','error');}
  }

  function orderAgeMinutes(o) {
    const ms=Date.now()-new Date(o.created_at).getTime();
    return Number.isFinite(ms)?Math.max(0,Math.floor(ms/60000)):9999;
  }

  function isFreshOrder(o) { return orderAgeMinutes(o) < 10; }

  function yantoActiveOrders(dateStr=state.yantoDate) {
    let rows=state.orders.filter(o=>o.order_date===dateStr && (o.status==='pending'||o.status==='ordered'));
    if(state.yantoRestaurantFilter!=='all') rows=rows.filter(o=>normalizePlaceKey(orderPlaceName(o))===state.yantoRestaurantFilter);
    if(state.yantoEmployeeFilter!=='all') rows=rows.filter(o=>o.user_id===state.yantoEmployeeFilter);
    const dir=state.yantoSort==='oldest'?1:-1;
    return rows.sort((a,b)=>dir*(new Date(a.created_at)-new Date(b.created_at)));
  }

  function yantoCompletedOrders(dateStr=state.yantoDate) {
    return state.orders.filter(o=>o.order_date===dateStr && (o.status==='purchased'||o.status==='cancelled'))
      .sort((a,b)=>new Date(b.updated_at||b.created_at)-new Date(a.updated_at||a.created_at));
  }

  function yantoOrderCardHtml(o) {
    const fresh=isFreshOrder(o), age=orderAgeMinutes(o);
    const statusClass=o.status==='pending'?'is-pending':'is-ordered';
    return `<article class="yanto-order-card ${statusClass} ${fresh?'is-new':''}">
      <div class="yanto-order-card-head"><div><div class="yanto-order-person"><strong>${esc(o.profiles?.full_name||personName(o.user_id))}</strong>${fresh?`<span class="fresh-order-badge"><i></i>BARU • ${age} mnt</span>`:''}</div><small>${formatTime(o.created_at)} WIB • ${mealLabel(o.meal_type)}</small></div><span class="badge ${o.status==='pending'?'badge-warn':'badge-neutral'}">${statusLabel(o.status)}</span></div>
      <div class="yanto-order-card-body"><div class="yanto-order-item"><span>${o.order_kind==='custom'?'✍️':'🍽️'}</span><div><strong>${o.quantity}× ${esc(orderItemName(o))}</strong><small>${esc(orderPlaceName(o))}${o.notes?` • ${esc(o.notes)}`:''}</small></div></div><div class="yanto-order-price"><label>Harga aktual</label><input id="quick-price-${o.id}" type="number" min="0" step="500" value="${Number(o.unit_price||0)}"><strong>${money(orderTotal(o))}</strong></div></div>
      <div class="yanto-quick-actions"><button type="button" class="btn btn-soft btn-sm" data-yanto-save-price="${o.id}">Simpan harga</button>${o.status==='pending'?`<button type="button" class="btn btn-primary btn-sm" data-yanto-status="ordered" data-order-id="${o.id}">✓ Sudah dipesan</button>`:`<button type="button" class="btn btn-primary btn-sm" data-yanto-status="purchased" data-order-id="${o.id}">🛍 Sudah dibeli</button>`}<button type="button" class="btn btn-danger btn-sm" data-yanto-status="cancelled" data-order-id="${o.id}">Batalkan</button></div>
    </article>`;
  }

  function yantoHistoryHtml(rows) {
    if(!rows.length)return '<div class="empty">Belum ada pesanan selesai / dibatalkan pada tanggal ini.</div>';
    return `<div class="yanto-history-list">${rows.slice(0,30).map(o=>`<div class="yanto-history-row"><div><strong>${esc(orderItemName(o))} × ${o.quantity}</strong><span>${esc(o.profiles?.full_name||personName(o.user_id))} • ${esc(orderPlaceName(o))} • ${mealLabel(o.meal_type)}</span></div><div><b>${money(orderTotal(o))}</b><span class="badge ${o.status==='purchased'?'badge-ok':'badge-danger'}">${statusLabel(o.status)}</span></div></div>`).join('')}</div>`;
  }

  function bindYantoQuickActions() {
    document.querySelectorAll('[data-yanto-status]').forEach(b=>b.onclick=()=>quickYantoOrderUpdate(b.dataset.orderId,b.dataset.yantoStatus));
    document.querySelectorAll('[data-yanto-save-price]').forEach(b=>b.onclick=()=>quickYantoOrderUpdate(b.dataset.yantoSavePrice,null));
  }

  async function quickYantoOrderUpdate(id,nextStatus=null) {
    const o=state.orders.find(x=>x.id===id); if(!o)return;
    const input=document.getElementById(`quick-price-${id}`);
    const unitPrice=Math.max(0,Math.round(Number(input?.value ?? o.unit_price ?? 0)));
    const status=nextStatus||o.status;
    try{
      const {error}=await sb.from('orders').update({unit_price:unitPrice,status,updated_at:new Date().toISOString()}).eq('id',id);if(error)throw error;
      toast(status==='purchased'?'Pesanan selesai dan dipindahkan ke Riwayat.':status==='cancelled'?'Pesanan dibatalkan dan dipindahkan ke Riwayat.':'Pesanan berhasil diperbarui.','success');
      await refreshData();renderPage();
    }catch(err){toast(err.message||'Gagal memperbarui pesanan.','error');}
  }

  function renderYantoDashboard(el) {
    const dayOrders=validOrders().filter(o=>o.order_date===state.yantoDate);
    const activeAll=state.orders.filter(o=>o.order_date===state.yantoDate && (o.status==='pending'||o.status==='ordered'));
    const active=yantoActiveOrders(state.yantoDate);
    const summaries=yantoSummaries(state.yantoDate);
    const value=dayOrders.reduce((s,o)=>s+orderTotal(o),0);
    const paid=state.payments.filter(p=>p.payment_date===state.yantoDate).reduce((s,p)=>s+Number(p.amount||0),0);
    const closingDue=summaries.reduce((s,x)=>s+Math.max(0,-x.closing),0);
    const closingCredit=summaries.reduce((s,x)=>s+Math.max(0,x.closing),0);
    const freshCount=activeAll.filter(isFreshOrder).length;
    const placeMap=new Map();
    const employeeMap=new Map();
    for(const o of activeAll){
      const place=orderPlaceName(o), key=normalizePlaceKey(place);
      if(key && !placeMap.has(key)) placeMap.set(key,place);
      const name=o.profiles?.full_name||personName(o.user_id);
      if(o.user_id && !employeeMap.has(o.user_id)) employeeMap.set(o.user_id,name);
    }
    const placeOptions=[...placeMap.entries()].sort((a,b)=>a[1].localeCompare(b[1],'id'));
    const employeeOptions=[...employeeMap.entries()].sort((a,b)=>a[1].localeCompare(b[1],'id'));
    const filterActive=state.yantoRestaurantFilter!=='all'||state.yantoEmployeeFilter!=='all'||state.yantoSort!=='newest';
    el.innerHTML=`<div class="page-head yanto-page-head"><div><span class="section-kicker">DASHBOARD YANTO</span><h2>Pesanan hari ini</h2><p>Halaman ini hanya untuk memantau dan memproses pesanan aktif. Dadakan, Foto Menu, dan Riwayat sudah dipisahkan ke menu masing-masing.</p></div>${freshCount?`<span class="fresh-summary-badge">${freshCount} pesanan baru &lt;10 mnt</span>`:''}</div>
      <section class="yanto-filter-panel">
        <div class="yanto-filter-panel-head"><div><span class="section-kicker">FILTER PESANAN</span><strong>Temukan pesanan lebih cepat</strong></div>${filterActive?'<button type="button" class="btn btn-soft btn-sm" id="resetYantoFilters">Reset filter</button>':''}</div>
        <div class="yanto-filter-grid">
          <div class="field date-filter"><label>Tanggal</label><input id="yantoDate" type="date" value="${state.yantoDate}"></div>
          <div class="field"><label>1. Urutan pesanan</label><select id="yantoSort"><option value="newest" ${state.yantoSort==='newest'?'selected':''}>Terbaru → lama</option><option value="oldest" ${state.yantoSort==='oldest'?'selected':''}>Terlama → terbaru</option></select></div>
          <div class="field"><label>2. Toko / restoran</label><select id="yantoRestaurantFilter"><option value="all">Semua toko / restoran</option>${placeOptions.map(([key,label])=>`<option value="${esc(key)}" ${state.yantoRestaurantFilter===key?'selected':''}>${esc(label)}</option>`).join('')}</select></div>
          <div class="field"><label>3. Karyawan</label><select id="yantoEmployeeFilter"><option value="all">Semua karyawan</option>${employeeOptions.map(([id,label])=>`<option value="${id}" ${state.yantoEmployeeFilter===id?'selected':''}>${esc(label)}</option>`).join('')}</select></div>
          <button id="backToday" class="btn btn-soft btn-sm today-filter-btn">Hari ini</button>
        </div>
      </section>
      <div class="grid grid-4 yanto-metrics">
        <div class="card metric"><div class="label">Pesanan aktif</div><div class="value">${activeAll.length}</div><div class="sub">${active.length===activeAll.length?'Semua tampil':`${active.length} tampil setelah filter`}</div></div>
        <div class="card metric"><div class="label">Nilai belanja</div><div class="value">${money(value)}</div><div class="sub">Pembayaran ${money(paid)}</div></div>
        <div class="card metric negative"><div class="label">Kurang bayar</div><div class="value">${money(closingDue)}</div><div class="sub">Saldo akhir terbawa</div></div>
        <div class="card metric positive"><div class="label">Uang lebih</div><div class="value">${money(closingCredit)}</div><div class="sub">Saldo akhir terbawa</div></div>
      </div>
      <section class="card yanto-inbox-card" style="margin-top:16px"><div class="section-head-inline"><div><span class="section-kicker">PESANAN AKTIF</span><h3>${state.yantoSort==='oldest'?'Urutan terlama':'Terbaru masuk'}</h3><p class="hint">Badge BARU muncul selama 10 menit. Gunakan 3 filter di atas untuk menyaring pesanan.</p></div><b class="active-order-count">${active.length} tampil</b></div><div class="yanto-order-feed">${active.length?active.map(yantoOrderCardHtml).join(''):'<div class="empty success-empty">Tidak ada pesanan aktif yang cocok dengan filter ini.</div>'}</div></section>
      <div class="card" style="margin-top:16px"><div class="section-head-inline"><div><span class="section-kicker">SALDO KARYAWAN</span><h3>Ringkasan hari ini</h3></div></div>${summaryTableHtml(summaries)}</div>`;
    document.getElementById('yantoDate').onchange=e=>{state.yantoDate=e.target.value;renderPage();};
    document.getElementById('yantoSort').onchange=e=>{state.yantoSort=e.target.value;renderPage();};
    document.getElementById('yantoRestaurantFilter').onchange=e=>{state.yantoRestaurantFilter=e.target.value;renderPage();};
    document.getElementById('yantoEmployeeFilter').onchange=e=>{state.yantoEmployeeFilter=e.target.value;renderPage();};
    document.getElementById('backToday').onclick=()=>{state.yantoDate=jakartaNow().date;renderPage();};
    const reset=document.getElementById('resetYantoFilters');
    if(reset) reset.onclick=()=>{state.yantoSort='newest';state.yantoRestaurantFilter='all';state.yantoEmployeeFilter='all';renderPage();};
    bindYantoQuickActions();
  }

  function renderYantoAdditionalPage(el) {
    el.innerHTML=`<div class="page-head"><div><span class="section-kicker">PESANAN DADAKAN</span><h2>Tambah pesanan karyawan</h2><p>Halaman khusus untuk pesanan yang disampaikan langsung ke Yanto dan belum diinput oleh karyawan.</p></div></div>
      <section class="card yanto-feature-card">${yantoAdditionalOrderFormHtml()}</section>`;
    bindYantoAdditionalOrderForm();
  }

  function renderYantoImagesPage(el) {
    el.innerHTML=`<div class="page-head"><div><span class="section-kicker">FOTO MENU / PRICE LIST</span><h2>Kelola foto menu</h2><p>Upload dan hapus foto referensi menu tanpa bercampur dengan pesanan yang harus diproses.</p></div></div>
      <section class="card yanto-feature-card"><div class="section-head-inline"><div><h3>Foto menu untuk Request Khusus</h3><p class="hint">Maksimal <b>5 foto</b> per restoran, masing-masing maksimal 10 MB.</p></div></div>${restaurantMenuImageManagerHtml()}</section>`;
    document.querySelectorAll('[data-upload-menu-image]').forEach(b=>b.onclick=()=>uploadRestaurantMenuImage(b.dataset.uploadMenuImage));
    document.querySelectorAll('[data-remove-menu-image]').forEach(b=>b.onclick=()=>removeRestaurantMenuImage(b.dataset.removeMenuImage,b.dataset.imagePath));
    bindMenuImageLightbox(document);
  }

  function renderYantoHistoryPage(el) {
    let history=yantoCompletedOrders(state.yantoDate);
    if(state.mealFilter!=='all') history=history.filter(o=>o.meal_type===state.mealFilter);
    el.innerHTML=`<div class="page-head"><div><span class="section-kicker">RIWAYAT PESANAN</span><h2>Pesanan selesai & dibatalkan</h2><p>Pesanan yang sudah dibeli atau dibatalkan dipindahkan ke sini supaya halaman Hari Ini tetap bersih.</p></div></div>
      <div class="toolbar history-toolbar"><div class="toolbar-right"><div class="field"><label>Tanggal</label><input id="historyDate" type="date" value="${state.yantoDate}"></div><div class="field"><label>Sesi</label><select id="historyMealFilter"><option value="all">Semua sesi</option><option value="breakfast" ${state.mealFilter==='breakfast'?'selected':''}>Sarapan</option><option value="lunch" ${state.mealFilter==='lunch'?'selected':''}>Makan siang</option><option value="afternoon" ${state.mealFilter==='afternoon'?'selected':''}>Makan sore</option></select></div></div><span class="badge badge-neutral">${history.length} riwayat</span></div>
      <section class="card">${yantoHistoryHtml(history)}</section>`;
    document.getElementById('historyDate').onchange=e=>{state.yantoDate=e.target.value;renderPage();};
    document.getElementById('historyMealFilter').onchange=e=>{state.mealFilter=e.target.value;renderPage();};
  }

    function restaurantMenuImageManagerHtml() {
    const rests=[...state.restaurants].sort((a,b)=>a.name.localeCompare(b.name));
    if(!rests.length) return '<div class="empty">Belum ada restoran. Tambahkan restoran dari menu Master terlebih dahulu.</div>';
    return `<div class="menu-image-manager">${rests.map(r=>{
      const images=restaurantMenuImages(r),remaining=Math.max(0,5-images.length);
      const thumbs=images.length?`<div class="menu-image-thumb-grid">${images.map((im,i)=>`<div class="menu-image-thumb-card"><button type="button" class="menu-image-preview has-image" data-menu-lightbox-url="${esc(im.url)}" data-menu-lightbox-caption="${esc(`${r.name} • Foto ${i+1}`)}"><img src="${esc(im.url)}${im.url.includes('?')?'&':'?'}v=${encodeURIComponent(r.custom_menu_image_updated_at||im.created_at||'1')}" alt="Foto menu ${esc(r.name)} ${i+1}"></button><button type="button" class="btn btn-danger btn-xs" data-remove-menu-image="${r.id}" data-image-path="${esc(im.path)}">Hapus foto ${i+1}</button></div>`).join('')}</div>`:'<div class="menu-image-empty">Belum ada foto menu.</div>';
      return `<div class="menu-image-row menu-image-row-multi"><div class="menu-image-info"><div class="menu-image-title-row"><div><strong>${esc(r.name)}</strong><span>${esc(r.location)}</span></div><span class="badge ${images.length>=5?'badge-warn':'badge-neutral'}">${images.length}/5 foto</span></div>${thumbs}<div class="file-input-row"><input id="menu-image-file-${r.id}" type="file" multiple accept="image/*,.jpg,.jpeg,.jfif,.png,.webp,.gif,.bmp,.avif,.heic,.heif,.tif,.tiff,.ico" aria-label="Pilih foto menu ${esc(r.name)}" ${remaining===0?'disabled':''}><button class="btn btn-primary btn-sm" data-upload-menu-image="${r.id}" ${remaining===0?'disabled':''}>${remaining===0?'Maksimal 5 foto':`Upload foto (${remaining} slot tersisa)`}</button></div><div class="hint">Bisa pilih beberapa foto sekaligus. Total maksimal 5 foto per restoran, masing-masing maksimal 10 MB. Foto lama tetap dipertahankan sampai dihapus manual.</div></div></div>`;
    }).join('')}</div>`;
  }

  function safeUploadName(name='image') {
    return String(name).normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g,'-').replace(/-+/g,'-').slice(-100) || 'image';
  }

  async function uploadRestaurantMenuImage(restaurantId) {
    const r=state.restaurants.find(x=>x.id===restaurantId), input=document.getElementById(`menu-image-file-${restaurantId}`), files=[...(input?.files||[])];
    if(!r||!files.length) return toast('Pilih file gambar terlebih dahulu.','error');
    const existing=restaurantMenuImages(r);
    const remaining=Math.max(0,5-existing.length);
    if(remaining===0) return toast('Maksimal 5 foto per restoran. Hapus salah satu foto bila ingin mengganti.','error');
    if(files.length>remaining) return toast(`Slot foto tersisa ${remaining}. Pilih maksimal ${remaining} foto lagi.`,'error');
    const imageExts=new Set(['jpg','jpeg','jfif','png','webp','gif','bmp','avif','heic','heif','tif','tiff','ico']);
    const fallbackMime={jpg:'image/jpeg',jpeg:'image/jpeg',jfif:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',avif:'image/avif',heic:'image/heic',heif:'image/heif',tif:'image/tiff',tiff:'image/tiff',ico:'image/x-icon'};
    for(const file of files){
      const ext=(file.name.split('.').pop()||'').toLowerCase();
      const isImage=(file.type||'').toLowerCase().startsWith('image/') || imageExts.has(ext);
      if(!isImage) return toast(`${file.name}: file harus berupa gambar.`,'error');
      if(file.size>10*1024*1024) return toast(`${file.name}: ukuran maksimal 10 MB.`,'error');
    }
    const uploaded=[];
    try {
      for(let i=0;i<files.length;i++){
        const file=files[i],ext=(file.name.split('.').pop()||'').toLowerCase();
        const effectiveType=file.type||fallbackMime[ext]||'application/octet-stream';
        const path=`${restaurantId}/${Date.now()}-${i}-${safeUploadName(file.name||`menu.${ext||'img'}`)}`;
        const {error}=await sb.storage.from(MENU_IMAGE_BUCKET).upload(path,file,{cacheControl:'3600',upsert:false,contentType:effectiveType});
        if(error) throw error;
        uploaded.push(path);
      }
      const preferredPath=uploaded[uploaded.length-1]||existing[0]?.path||null;
      const {error:updateError}=await sb.from('restaurants').update({custom_menu_image_path:preferredPath,custom_menu_image_updated_at:new Date().toISOString()}).eq('id',restaurantId);
      if(updateError) throw updateError;
      toast(`${uploaded.length} foto menu ${r.name} berhasil diupload.`, 'success');
      await refreshData();renderPage();
      bindMenuImageLightbox(document);
    } catch(err) {
      if(uploaded.length) await sb.storage.from(MENU_IMAGE_BUCKET).remove(uploaded).catch(()=>{});
      toast(err.message||'Gagal mengupload gambar.','error');
    }
  }

  async function removeRestaurantMenuImage(restaurantId,path) {
    const r=state.restaurants.find(x=>x.id===restaurantId);
    if(!r||!path) return;
    if(!confirm(`Hapus foto menu ${r.name} ini?`)) return;
    try {
      const {error:removeError}=await sb.storage.from(MENU_IMAGE_BUCKET).remove([path]);
      if(removeError) throw removeError;
      await loadRestaurantMenuImagesFor(r);
      const next=restaurantMenuImages(r);
      const {error:updateError}=await sb.from('restaurants').update({custom_menu_image_path:next[0]?.path||null,custom_menu_image_updated_at:new Date().toISOString()}).eq('id',restaurantId);
      if(updateError) throw updateError;
      toast('Foto menu dihapus.','success');
      await refreshData();renderPage();
      bindMenuImageLightbox(document);
    } catch(err) { toast(err.message||'Gagal menghapus gambar.','error'); }
  }

  function summaryTableHtml(sums) {
    if(!sums.length) return '<div class="empty">Belum ada transaksi pada tanggal ini dan tidak ada saldo bawaan.</div>';
    return `<div class="table-wrap"><table class="table"><thead><tr><th>Karyawan</th><th>Saldo bawaan</th><th>Belanja hari ini</th><th>Bayar hari ini</th><th>Saldo akhir</th></tr></thead><tbody>${sums.map(x=>{const o=balanceDisplay(x.opening),c=balanceDisplay(x.closing);return `<tr><td><b>${esc(x.name)}</b></td><td><span class="badge ${o.badge}">${o.text}</span></td><td>${money(x.orderToday)}</td><td>${money(x.paidToday)}</td><td><span class="badge ${c.badge}">${c.text}</span></td></tr>`}).join('')}</tbody></table></div>`;
  }

  function filteredDayOrders() {
    return state.orders.filter(o=>o.order_date===state.yantoDate && (o.status==='pending'||o.status==='ordered') && (state.mealFilter==='all'||o.meal_type===state.mealFilter))
      .sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  }

  function normalizePlaceKey(name) {
    return String(name||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('id-ID');
  }

  function shoppingPlaceGroupsHtml(orders) {
    if(!orders.length)return '<div class="empty success-empty">Tidak ada pembelian aktif pada filter ini.</div>';
    const groups=new Map();
    for(const o of orders){const key=normalizePlaceKey(orderPlaceName(o))||`unknown:${o.id}`;if(!groups.has(key))groups.set(key,{label:orderPlaceName(o),orders:[]});groups.get(key).orders.push(o);}
    return `<div class="shopping-place-groups">${[...groups.values()].map(g=>{const total=g.orders.reduce((s,o)=>s+orderTotal(o),0);return `<section class="shopping-place-group"><div class="shopping-place-head"><div><span class="section-kicker">TEMPAT BELI</span><h3>${esc(g.label)}</h3><p>${g.orders.length} pesanan aktif</p></div><strong>${money(total)}</strong></div><div class="yanto-order-feed">${g.orders.map(yantoOrderCardHtml).join('')}</div></section>`}).join('')}</div>`;
  }

  function renderShopping(el) {
    const orders=filteredDayOrders();
    el.innerHTML=`<div class="page-head"><div><span class="section-kicker">PEMBELIAN YANTO</span><h2>Daftar pembelian aktif</h2><p>Fokus daftar belanja yang masih harus diproses. Pesanan selesai atau dibatalkan dapat dilihat melalui menu Riwayat.</p></div></div>
      <div class="toolbar shopping-toolbar"><div class="toolbar-right"><div class="field"><label>Tanggal</label><input id="shopDate" type="date" value="${state.yantoDate}"></div><div class="field"><label>Sesi</label><select id="mealFilter"><option value="all">Semua sesi</option><option value="breakfast" ${state.mealFilter==='breakfast'?'selected':''}>Sarapan</option><option value="lunch" ${state.mealFilter==='lunch'?'selected':''}>Makan siang</option><option value="afternoon" ${state.mealFilter==='afternoon'?'selected':''}>Makan sore</option></select></div></div></div>
      ${shoppingPlaceGroupsHtml(orders)}`;
    document.getElementById('shopDate').onchange=e=>{state.yantoDate=e.target.value;renderPage();};
    document.getElementById('mealFilter').onchange=e=>{state.mealFilter=e.target.value;renderPage();};
    bindYantoQuickActions();
  }

  async function saveOrderUpdate(id) {
    const o=state.orders.find(x=>x.id===id); if(!o)return;
    const status=document.getElementById(`status-${id}`)?.value||o.status;
    const unitPrice=Number(document.getElementById(`price-${id}`)?.value||o.unit_price||0);
    if(!Number.isFinite(unitPrice)||unitPrice<0)return toast('Harga aktual tidak valid.','error');
    try{const {error}=await sb.from('orders').update({unit_price:Math.round(unitPrice),status,updated_at:new Date().toISOString()}).eq('id',id);if(error)throw error;toast('Pesanan diperbarui.','success');await refreshData();renderPage();}catch(err){toast(err.message||'Gagal memperbarui pesanan.','error');}
  }

    function renderReconcile(el) {
    const dateStr=jakartaNow().date, sums=yantoSummaries(dateStr), employees=state.people.filter(p=>p.role==='employee').sort((a,b)=>a.full_name.localeCompare(b.full_name));
    const todayPayments=state.payments.filter(p=>p.payment_date===dateStr).sort((a,b)=>String(a.profiles?.full_name||'').localeCompare(String(b.profiles?.full_name||'')));
    el.innerHTML=`<div class="page-head"><h2>Rekap pembayaran</h2><p>Yanto cukup mencatat uang yang diterima per karyawan. Cash maupun transfer langsung mengubah saldo karyawan.</p></div>
      <div class="card"><h3>Input pembayaran hari ini</h3><form id="paymentForm" class="payment-form"><div class="field"><label>Karyawan</label><select id="payUser" required><option value="">Pilih karyawan</option>${employees.map(p=>`<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></div><div class="field"><label>Metode</label><select id="payMethod"><option value="cash">Cash</option><option value="transfer">Transfer</option></select></div><div class="field"><label>Nominal</label><input id="payAmount" type="number" min="0" step="500" required placeholder="20000"></div><div class="field"><label>Keterangan (opsional)</label><input id="payNotes" maxlength="160" placeholder="Contoh: bayar makan hari ini"></div><button class="btn btn-primary" type="submit">Catat pembayaran</button></form></div>
      <div class="card" style="margin-top:14px"><h3>Saldo hari ini per karyawan</h3>${summaryTableHtml(sums)}</div>
      <div class="card" style="margin-top:14px"><h3>Transaksi pembayaran ${formatDate(dateStr,false)}</h3>${todayPayments.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Karyawan</th><th>Jam</th><th>Metode</th><th>Nominal</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody>${todayPayments.map(p=>`<tr><td><b>${esc(p.profiles?.full_name||personName(p.user_id))}</b></td><td>${formatTime(p.created_at)}</td><td>${paymentMethodLabel(p.method)}</td><td>${money(p.amount)}</td><td>${esc(p.notes||'-')}</td><td><button class="btn btn-danger btn-sm" data-delete-payment="${p.id}">Hapus</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Belum ada pembayaran yang dicatat hari ini.</div>'}</div>`;
    document.getElementById('paymentForm').onsubmit=createPayment;
    document.querySelectorAll('[data-delete-payment]').forEach(b=>b.onclick=()=>deletePayment(b.dataset.deletePayment));
  }

  async function createPayment(e) {
    e.preventDefault();
    const userId=document.getElementById('payUser').value;
    const amount=Number(document.getElementById('payAmount').value);
    if(!userId)return toast('Pilih karyawan.','error');
    if(!Number.isFinite(amount)||amount<=0)return toast('Nominal pembayaran harus lebih dari 0.','error');
    try{
      // Catat pembayaran langsung ke tabel. Tidak bergantung pada RPC/PostgREST cache.
      // RLS memastikan hanya Yanto yang bisa insert dan recorded_by harus akun Yanto aktif.
      const {error}=await sb.from('payments').insert({
        user_id:userId,
        payment_date:jakartaNow().date,
        method:document.getElementById('payMethod').value,
        amount:Math.round(amount),
        notes:document.getElementById('payNotes').value.trim() || null,
        recorded_by:state.session.user.id
      });
      if(error)throw error;
      toast('Pembayaran dicatat. Karyawan akan mendapat notifikasi pembayaran masuk.','success');await refreshData();renderPage();
    }catch(err){toast(err.message||'Gagal mencatat pembayaran. Jalankan FINAL_DATABASE_UPGRADE.sql di Supabase.','error');}
  }

  async function deletePayment(id) {
    if(!confirm('Hapus transaksi pembayaran ini? Saldo akan dihitung ulang otomatis.')) return;
    try{const{error}=await sb.from('payments').delete().eq('id',id);if(error)throw error;toast('Transaksi pembayaran dihapus.','success');await refreshData();renderPage();}catch(err){toast(err.message||'Gagal menghapus pembayaran.','error');}
  }

  function monthBounds(month) {
    const [y,m]=month.split('-').map(Number), nextM=m===12?1:m+1, nextY=m===12?y+1:y;
    return {start:`${month}-01`, next:`${nextY}-${String(nextM).padStart(2,'0')}-01`};
  }

  function monthFinance(userId, month) {
    const {start,next}=monthBounds(month);
    const orders=validOrders().filter(o=>o.user_id===userId&&o.order_date>=start&&o.order_date<next);
    const payments=state.payments.filter(p=>p.user_id===userId&&p.payment_date>=start&&p.payment_date<next);
    const beforeOrders=sumOrderAmounts(validOrders().filter(o=>o.user_id===userId&&o.order_date<start));
    const beforePayments=sumPaymentAmounts(state.payments.filter(p=>p.user_id===userId&&p.payment_date<start));
    const opening=beforePayments-beforeOrders, spent=sumOrderAmounts(orders), paid=sumPaymentAmounts(payments), closing=opening+paid-spent;
    return {opening,spent,paid,closing,orders,payments};
  }

  function renderReports(el) {
    if(state.profile.role==='yanto') renderYantoReports(el); else renderEmployeeReports(el);
  }

  function renderYantoReports(el) {
    const month=state.reportMonth;
    const rows=state.people.filter(p=>p.role==='employee').map(p=>({person:p,...monthFinance(p.id,month)})).filter(x=>x.opening||x.spent||x.paid||x.closing||x.orders.length||x.payments.length);
    el.innerHTML=`<div class="page-head"><h2>Rekap bulanan Yanto</h2><p>Download Excel disusun per karyawan agar mudah dibaca dan direkon.</p></div>
      <div class="toolbar"><div class="field"><label>Bulan</label><input id="reportMonth" type="month" value="${month}"></div><button id="downloadYanto" class="btn btn-primary">Download Excel Tabel Yanto</button></div>
      <div class="card"><h3>Ringkasan ${formatMonth(month)}</h3>${rows.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Karyawan</th><th>Saldo awal</th><th>Belanja bulan ini</th><th>Pembayaran bulan ini</th><th>Saldo akhir</th></tr></thead><tbody>${rows.map(x=>{const c=balanceDisplay(x.closing);return `<tr><td><b>${esc(x.person.full_name)}</b></td><td>${balanceDisplay(x.opening).text}</td><td>${money(x.spent)}</td><td>${money(x.paid)}</td><td><span class="badge ${c.badge}">${c.text}</span></td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty">Belum ada transaksi pada bulan ini.</div>'}</div>
      <div class="notice" style="margin-top:14px">File <b>.xlsx</b> sudah berbentuk tabel per kolom (bukan CSV), dilengkapi filter, format Rupiah, ringkasan, dan sheet terpisah untuk setiap karyawan agar mudah dibaca.</div>`;
    document.getElementById('reportMonth').onchange=e=>{state.reportMonth=e.target.value;renderPage();};
    document.getElementById('downloadYanto').onclick=downloadYantoWorkbook;
  }

  function renderEmployeeReports(el) {
    const month=state.reportMonth, f=monthFinance(state.session.user.id,month), c=balanceDisplay(f.closing);
    el.innerHTML=`<div class="page-head"><h2>Rekap pengeluaran bulanan</h2><p>Lihat berapa pengeluaran Anda setiap bulan dan download detail pembelian.</p></div>
      <div class="toolbar"><div class="field"><label>Bulan</label><input id="reportMonth" type="month" value="${month}"></div><button id="downloadEmployee" class="btn btn-primary">Download Excel Tabel Saya</button></div>
      <div class="grid grid-4"><div class="card metric"><div class="label">Saldo awal bulan</div><div class="value">${balanceDisplay(f.opening).short}</div><div class="sub">Selisih bawaan</div></div><div class="card metric"><div class="label">Total pengeluaran</div><div class="value">${money(f.spent)}</div><div class="sub">${f.orders.length} pesanan</div></div><div class="card metric"><div class="label">Total dibayar</div><div class="value">${money(f.paid)}</div><div class="sub">Cash + transfer</div></div><div class="card metric ${f.closing<0?'negative':f.closing>0?'positive':''}"><div class="label">Saldo akhir bulan</div><div class="value">${c.short}</div><div class="sub">${c.text}</div></div></div>
      <div class="card" style="margin-top:14px"><h3>Pengeluaran per hari</h3>${dailySpendTable(f.orders)}</div>`;
    document.getElementById('reportMonth').onchange=e=>{state.reportMonth=e.target.value;renderPage();};
    document.getElementById('downloadEmployee').onclick=downloadEmployeeWorkbook;
  }

  function dailySpendTable(orders) {
    if(!orders.length) return '<div class="empty">Belum ada pengeluaran pada bulan ini.</div>';
    const map=new Map();orders.forEach(o=>map.set(o.order_date,(map.get(o.order_date)||0)+orderTotal(o)));
    return `<div class="table-wrap"><table class="table"><thead><tr><th>Tanggal</th><th>Jumlah pesanan</th><th>Pengeluaran</th></tr></thead><tbody>${[...map.entries()].sort().map(([d,total])=>`<tr><td>${formatDate(d,false)}</td><td>${orders.filter(o=>o.order_date===d).length}</td><td><b>${money(total)}</b></td></tr>`).join('')}</tbody></table></div>`;
  }

  function ledgerRowsForUser(userId, month) {
    const f=monthFinance(userId,month), rows=[], events=[];
    f.orders.forEach(o=>events.push({date:o.order_date,ts:o.created_at,type:'Belanja',desc:`${orderItemName(o)} x${o.quantity}`,place:orderPlaceName(o),method:'',debit:orderTotal(o),credit:0,notes:o.notes||''}));
    f.payments.forEach(p=>events.push({date:p.payment_date,ts:p.created_at,type:'Pembayaran',desc:'Pembayaran ke Yanto',place:'',method:paymentMethodLabel(p.method),debit:0,credit:Number(p.amount||0),notes:p.notes||''}));
    events.sort((a,b)=>a.date.localeCompare(b.date)||String(a.ts).localeCompare(String(b.ts)));
    let bal=f.opening;
    rows.push(['SALDO AWAL BULAN','','','','','','',f.opening,'']);
    for(const e of events){bal+=e.credit-e.debit;rows.push([e.date,e.type,e.desc,e.place,e.method,e.debit||'',e.credit||'',bal,e.notes]);}
    return {f,rows};
  }

  function setSheetWidths(ws,widths){ws['!cols']=widths.map(w=>({wch:w}));}

  function excelColName(index) {
    let n = index + 1, out = '';
    while (n) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
    return out;
  }

  function makeExcelTable(ws, headerRow, currencyCols = [], options = {}) {
    if (!ws || !ws['!ref']) return;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const lastCol = excelColName(range.e.c);
    const lastRow = range.e.r + 1;
    if (lastRow >= headerRow) ws['!autofilter'] = { ref: `A${headerRow}:${lastCol}${lastRow}` };
    const currencyFormat = '"Rp" #,##0;[Red]-"Rp" #,##0';
    const numericFormat = '#,##0';
    for (let r = headerRow; r <= lastRow; r++) {
      currencyCols.forEach(c => {
        const addr = `${excelColName(c)}${r}`;
        const cell = ws[addr];
        if (cell && typeof cell.v === 'number') cell.z = currencyFormat;
      });
    }
    (options.numericCols || []).forEach(c => {
      for (let r = headerRow; r <= lastRow; r++) {
        const addr = `${excelColName(c)}${r}`;
        const cell = ws[addr];
        if (cell && typeof cell.v === 'number') cell.z = numericFormat;
      }
    });
    if (options.merges) ws['!merges'] = (ws['!merges'] || []).concat(options.merges.map(x => XLSX.utils.decode_range(x)));
    ws['!rows'] = ws['!rows'] || [];
    if (options.titleRows) options.titleRows.forEach(r => ws['!rows'][r - 1] = { hpt: 24 });
  }

  function createYantoSummarySheet(month, employees) {
    const rows=[
      ['TO, LAPER TO — REKAP PEMBELIAN & PEMBAYARAN YANTO'],
      ['BTN KCP WONOSOBO'],
      [`Periode: ${formatMonth(month)}`],
      [],
      ['No','Nama Karyawan','Saldo Awal','Belanja Bulan Ini','Cash','Transfer','Total Pembayaran','Saldo Akhir','Status Saldo']
    ];
    let no=1;
    employees.forEach(p=>{
      const f=monthFinance(p.id,month);
      if(!(f.opening||f.spent||f.paid||f.closing||f.orders.length||f.payments.length))return;
      const cash=f.payments.filter(x=>x.method==='cash').reduce((s,x)=>s+Number(x.amount||0),0);
      const transfer=f.payments.filter(x=>x.method==='transfer').reduce((s,x)=>s+Number(x.amount||0),0);
      rows.push([no++,p.full_name,f.opening,f.spent,cash,transfer,f.paid,f.closing,balanceDisplay(f.closing).text]);
    });
    if(no===1) rows.push(['','Belum ada transaksi pada bulan ini','','','','','','','']);
    rows.push([]);
    const active=employees.map(p=>({p,f:monthFinance(p.id,month)})).filter(x=>x.f.opening||x.f.spent||x.f.paid||x.f.closing||x.f.orders.length||x.f.payments.length);
    rows.push(['TOTAL','','',active.reduce((s,x)=>s+x.f.spent,0),active.reduce((s,x)=>s+x.f.payments.filter(p=>p.method==='cash').reduce((a,p)=>a+Number(p.amount||0),0),0),active.reduce((s,x)=>s+x.f.payments.filter(p=>p.method==='transfer').reduce((a,p)=>a+Number(p.amount||0),0),0),active.reduce((s,x)=>s+x.f.paid,0),'','']);
    const ws=XLSX.utils.aoa_to_sheet(rows);
    setSheetWidths(ws,[7,28,18,20,16,16,20,18,26]);
    makeExcelTable(ws,5,[2,3,4,5,6,7],{numericCols:[0],merges:['A1:I1','A2:I2','A3:I3'],titleRows:[1]});
    return ws;
  }

  function createYantoEmployeeSheet(person, month) {
    const {f,rows:ledger}=ledgerRowsForUser(person.id,month);
    const cash=f.payments.filter(x=>x.method==='cash').reduce((s,x)=>s+Number(x.amount||0),0);
    const transfer=f.payments.filter(x=>x.method==='transfer').reduce((s,x)=>s+Number(x.amount||0),0);
    const aoa=[
      [`REKAP KARYAWAN — ${person.full_name.toUpperCase()}`],
      [`Periode: ${formatMonth(month)}`],
      [],
      ['RINGKASAN','','','','','','','',''],
      ['Saldo Awal','Belanja','Cash','Transfer','Total Pembayaran','Saldo Akhir','Status','',''],
      [f.opening,f.spent,cash,transfer,f.paid,f.closing,balanceDisplay(f.closing).text,'',''],
      [],
      ['DETAIL TRANSAKSI','','','','','','','',''],
      ['Tanggal','Jenis','Item / Transaksi','Tempat','Metode','Belanja','Pembayaran','Saldo Berjalan','Keterangan'],
      ...ledger,
      [],
      ['TOTAL BULAN','','','','',f.spent,f.paid,f.closing,balanceDisplay(f.closing).text]
    ];
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    setSheetWidths(ws,[14,16,34,28,14,18,18,20,40]);
    makeExcelTable(ws,9,[5,6,7],{merges:['A1:I1','A2:I2','A4:I4','A8:I8'],titleRows:[1]});
    ['A5','B5','C5','D5','E5','F5'].forEach(addr=>{if(ws[addr]&&typeof ws[addr].v==='number')ws[addr].z='"Rp" #,##0;[Red]-"Rp" #,##0';});
    ['A6','B6','C6','D6','E6','F6'].forEach(addr=>{if(ws[addr]&&typeof ws[addr].v==='number')ws[addr].z='"Rp" #,##0;[Red]-"Rp" #,##0';});
    return ws;
  }

  function downloadYantoWorkbook() {
    if(!window.XLSX) return toast('Fitur Excel belum termuat. Coba refresh halaman.','error');
    const month=state.reportMonth, wb=XLSX.utils.book_new();
    const employees=state.people.filter(p=>p.role==='employee').sort((a,b)=>a.full_name.localeCompare(b.full_name));
    XLSX.utils.book_append_sheet(wb,createYantoSummarySheet(month,employees),'Ringkasan');
    const usedNames=new Set(['Ringkasan']);
    employees.forEach(p=>{
      const f=monthFinance(p.id,month);if(!(f.opening||f.spent||f.paid||f.closing||f.orders.length||f.payments.length))return;
      let name=safeSheetName(p.full_name), base=name, i=2;while(usedNames.has(name)){name=safeSheetName(`${base.slice(0,27)} ${i++}`);}usedNames.add(name);
      XLSX.utils.book_append_sheet(wb,createYantoEmployeeSheet(p,month),name);
    });
    XLSX.writeFile(wb,`To-Laper-To-Rekap-Yanto-${month}.xlsx`,{compression:true});
  }

  function downloadEmployeeWorkbook() {
    if(!window.XLSX) return toast('Fitur Excel belum termuat. Coba refresh halaman.','error');
    const month=state.reportMonth, id=state.session.user.id, f=monthFinance(id,month), wb=XLSX.utils.book_new();
    const cash=f.payments.filter(x=>x.method==='cash').reduce((s,x)=>s+Number(x.amount||0),0);
    const transfer=f.payments.filter(x=>x.method==='transfer').reduce((s,x)=>s+Number(x.amount||0),0);

    const summary=[
      ['REKAP PENGELUARAN KARYAWAN'],
      [`Nama: ${state.profile.full_name}`],
      [`Periode: ${formatMonth(month)}`],
      [],
      ['Saldo Awal','Total Pengeluaran','Cash','Transfer','Total Pembayaran','Saldo Akhir','Status'],
      [f.opening,f.spent,cash,transfer,f.paid,f.closing,balanceDisplay(f.closing).text]
    ];
    const ws1=XLSX.utils.aoa_to_sheet(summary);setSheetWidths(ws1,[18,22,16,16,20,18,28]);
    makeExcelTable(ws1,5,[0,1,2,3,4,5],{merges:['A1:G1','A2:G2','A3:G3'],titleRows:[1]});
    XLSX.utils.book_append_sheet(wb,ws1,'Ringkasan');

    const sortedOrders=[...f.orders].sort((a,b)=>a.order_date.localeCompare(b.order_date)||String(a.created_at).localeCompare(String(b.created_at)));
    const orderRows=[
      ['DETAIL PEMBELIAN'],[`Nama: ${state.profile.full_name}`],[`Periode: ${formatMonth(month)}`],[],
      ['No','Tanggal','Jam','Sesi','Item','Tempat','Qty','Harga Satuan','Total','Keterangan','Status'],
      ...sortedOrders.map((o,i)=>[i+1,o.order_date,formatTime(o.created_at),mealLabel(o.meal_type),orderItemName(o),orderPlaceName(o),o.quantity,Number(o.unit_price||0),orderTotal(o),o.notes||'',statusLabel(o.status)]),
      [],['TOTAL','','','','','','','',f.spent,'','']
    ];
    const ws2=XLSX.utils.aoa_to_sheet(orderRows);setSheetWidths(ws2,[6,13,8,14,32,28,7,16,18,40,16]);
    makeExcelTable(ws2,5,[7,8],{numericCols:[0,6],merges:['A1:K1','A2:K2','A3:K3'],titleRows:[1]});
    XLSX.utils.book_append_sheet(wb,ws2,'Detail Pembelian');

    const sortedPayments=[...f.payments].sort((a,b)=>a.payment_date.localeCompare(b.payment_date)||String(a.created_at).localeCompare(String(b.created_at)));
    const payRows=[
      ['RIWAYAT PEMBAYARAN'],[`Nama: ${state.profile.full_name}`],[`Periode: ${formatMonth(month)}`],[],
      ['No','Tanggal','Jam','Metode','Nominal','Keterangan'],
      ...sortedPayments.map((p,i)=>[i+1,p.payment_date,formatTime(p.created_at),paymentMethodLabel(p.method),Number(p.amount||0),p.notes||'']),
      [],['TOTAL','','','',f.paid,'']
    ];
    const ws3=XLSX.utils.aoa_to_sheet(payRows);setSheetWidths(ws3,[6,13,8,14,18,42]);
    makeExcelTable(ws3,5,[4],{numericCols:[0],merges:['A1:F1','A2:F2','A3:F3'],titleRows:[1]});
    XLSX.utils.book_append_sheet(wb,ws3,'Pembayaran');

    const led=ledgerRowsForUser(id,month);
    const flow=[
      ['ARUS SALDO'],[`Nama: ${state.profile.full_name}`],[`Periode: ${formatMonth(month)}`],[],
      ['Tanggal','Jenis','Item / Transaksi','Tempat','Metode','Belanja','Pembayaran','Saldo Berjalan','Keterangan'],
      ...led.rows
    ];
    const ws4=XLSX.utils.aoa_to_sheet(flow);setSheetWidths(ws4,[14,16,34,28,14,18,18,20,40]);
    makeExcelTable(ws4,5,[5,6,7],{merges:['A1:I1','A2:I2','A3:I3'],titleRows:[1]});
    XLSX.utils.book_append_sheet(wb,ws4,'Arus Saldo');

    XLSX.writeFile(wb,`Rekap-Tabel-${safeSheetName(state.profile.full_name).replace(/\s+/g,'-')}-${month}.xlsx`,{compression:true});
  }

  function renderMaster(el) {
    const rests=state.restaurants;
    el.innerHTML=`<div class="page-head"><h2>Tempat & menu</h2><p>Yanto dapat menambahkan warung/restoran, lokasi, menu, dan harga.</p></div>
      <div class="grid grid-2"><div class="card"><h3>Tambah tempat</h3><form id="restaurantForm"><div class="field"><label>Nama tempat</label><input id="rName" required placeholder="Contoh: Warung Bu Siti"></div><div class="field"><label>Lokasi / alamat</label><input id="rLocation" required placeholder="Contoh: Jl. A. Yani, Wonosobo"></div><button class="btn btn-primary" type="submit">Tambah tempat</button></form></div>
      <div class="card"><h3>Tambah menu</h3><form id="menuForm"><div class="field"><label>Tempat</label><select id="mRestaurant" required><option value="">Pilih tempat</option>${rests.filter(r=>r.is_active).map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></div><div class="field"><label>Nama menu</label><input id="mName" required placeholder="Contoh: Nasi goreng"></div><div class="field"><label>Harga</label><input id="mPrice" type="number" min="0" step="500" required placeholder="15000"></div><button class="btn btn-primary" type="submit">Tambah menu</button></form></div></div>
      <div class="card" style="margin-top:14px"><h3>Daftar tempat & menu</h3><div class="grid grid-2">${rests.length?rests.map(restaurantCard).join(''):'<div class="empty">Belum ada tempat.</div>'}</div></div>`;
    document.getElementById('restaurantForm').onsubmit=addRestaurant;document.getElementById('menuForm').onsubmit=addMenu;
    document.querySelectorAll('[data-toggle-restaurant]').forEach(b=>b.onclick=()=>toggleRestaurant(b.dataset.toggleRestaurant,b.dataset.active==='true'));
    document.querySelectorAll('[data-toggle-menu]').forEach(b=>b.onclick=()=>toggleMenu(b.dataset.toggleMenu,b.dataset.active==='true'));
    document.querySelectorAll('[data-save-menu-price]').forEach(b=>b.onclick=()=>saveMenuPrice(b.dataset.saveMenuPrice));
  }

  function restaurantCard(r) {
    const menus=state.menuItems.filter(m=>m.restaurant_id===r.id);
    return `<div class="restaurant-card card"><div class="rhead"><div><h4>${esc(r.name)}</h4><p>${esc(r.location)}</p></div><span class="badge ${r.is_active?'badge-ok':'badge-neutral'}">${r.is_active?'Aktif':'Nonaktif'}</span></div><div class="menu-list">${menus.length?menus.map(m=>`<div class="menu-item menu-item-price-edit"><span>${esc(m.name)} ${!m.is_active?'<span class="badge badge-neutral">Nonaktif</span>':''}</span><span class="menu-price-actions"><input class="amount-input compact menu-price-input" id="menu-price-${m.id}" type="number" min="0" step="500" value="${Number(m.price||0)}" title="Harga menu untuk pesanan berikutnya"><button class="btn btn-soft btn-sm" data-save-menu-price="${m.id}">Simpan harga</button><button class="btn btn-soft btn-sm" data-toggle-menu="${m.id}" data-active="${m.is_active}">${m.is_active?'Nonaktifkan':'Aktifkan'}</button></span></div>`).join(''):'<div class="hint">Belum ada menu.</div>'}</div><button class="btn ${r.is_active?'btn-danger':'btn-soft'} btn-sm" data-toggle-restaurant="${r.id}" data-active="${r.is_active}">${r.is_active?'Nonaktifkan tempat':'Aktifkan tempat'}</button></div>`;
  }

  async function addRestaurant(e){e.preventDefault();try{const{error}=await sb.from('restaurants').insert({name:document.getElementById('rName').value.trim(),location:document.getElementById('rLocation').value.trim(),created_by:state.session.user.id});if(error)throw error;toast('Tempat ditambahkan.','success');await refreshData();renderPage();}catch(err){toast(err.message||'Gagal menambah tempat.','error')}}
  async function saveMenuPrice(id){
    const input=document.getElementById(`menu-price-${id}`);
    const price=Number(input?.value||0);
    if(!Number.isFinite(price)||price<0) return toast('Harga menu tidak valid.','error');
    try{const{error}=await sb.rpc('yanto_update_menu_price',{p_menu_id:id,p_price:Math.round(price)});if(error)throw error;toast('Harga menu diperbarui untuk pesanan berikutnya.','success');await refreshData();renderPage();}catch(err){toast(err.message||'Gagal memperbarui harga menu. Jalankan FINAL_DATABASE_UPGRADE.sql di Supabase.','error')}
  }

  async function addMenu(e){e.preventDefault();try{const{error}=await sb.from('menu_items').insert({restaurant_id:document.getElementById('mRestaurant').value,name:document.getElementById('mName').value.trim(),price:Number(document.getElementById('mPrice').value)});if(error)throw error;toast('Menu ditambahkan.','success');await refreshData();renderPage();}catch(err){toast(err.message||'Gagal menambah menu.','error')}}
  async function toggleRestaurant(id,active){try{const{error}=await sb.from('restaurants').update({is_active:!active}).eq('id',id);if(error)throw error;await refreshData();renderPage();}catch(err){toast(err.message||'Gagal mengubah tempat.','error')}}
  async function toggleMenu(id,active){try{const{error}=await sb.from('menu_items').update({is_active:!active}).eq('id',id);if(error)throw error;await refreshData();renderPage();}catch(err){toast(err.message||'Gagal mengubah menu.','error')}}

  async function refreshData() {
    const [people,restaurants,menuItems,orders,payments]=await Promise.all([
      sb.from('profiles').select('*').order('full_name'),
      sb.from('restaurants').select('*').order('name'),
      sb.from('menu_items').select('*').order('name'),
      fetchAllRows(() => sb.from('orders').select('*,restaurants(name,location),menu_items(name),profiles!orders_user_id_fkey(full_name)').order('created_at',{ascending:false}).order('id',{ascending:true})),
      fetchAllRows(() => sb.from('payments').select('*,profiles!payments_user_id_fkey(full_name)').order('created_at',{ascending:false}).order('id',{ascending:true}))
    ]);
    for(const r of [people,restaurants,menuItems])if(r.error)throw r.error;
    state.people=people.data||[];state.restaurants=restaurants.data||[];state.menuItems=menuItems.data||[];state.orders=orders.data||[];state.payments=payments.data||[];
    await refreshRestaurantMenuImages();
  }

  // ============================================================
  // SMART REALTIME DATA SYNC v5.8
  // Realtime tetap menarik data terbaru di background, tetapi TIDAK
  // merender ulang halaman saat user sedang mengetik/mengisi form.
  // Tampilan memakai data terbaru ketika user berpindah halaman atau
  // setelah aksi submit yang memang sudah selesai.
  // ============================================================
  let realtimeDataChannel = null;
  let realtimeSyncTimer = null;
  let realtimeReconnectTimer = null;
  let realtimeFallbackTimer = null;
  let realtimeSyncBusy = false;
  let realtimeSyncQueued = false;
  let realtimeRemotePending = false;
  let realtimeLastSyncAt = 0;
  let userInputDirty = false;

  document.addEventListener('input',e=>{
    if(e.target?.matches?.('input,textarea,select')) userInputDirty=true;
  },true);
  document.addEventListener('change',e=>{
    if(e.target?.matches?.('input,textarea,select')) userInputDirty=true;
  },true);

  function isRealtimeRenderSafe(){
    const active=document.activeElement;
    const focusedEditor=!!(active&&active.matches&&active.matches('input,textarea,select,[contenteditable="true"]'));
    const cartModal=document.getElementById('cartModal');
    const cartOpen=!!(cartModal&&!cartModal.hidden);
    const installModal=document.getElementById('tlt-install-modal');
    const installOpen=!!(installModal&&!installModal.hidden);
    return !userInputDirty&&!focusedEditor&&!cartOpen&&!installOpen&&!state.editingOrderId;
  }

  function stopRealtimeDataSync(){
    if(realtimeSyncTimer){clearTimeout(realtimeSyncTimer);realtimeSyncTimer=null;}
    if(realtimeReconnectTimer){clearTimeout(realtimeReconnectTimer);realtimeReconnectTimer=null;}
    if(realtimeFallbackTimer){clearInterval(realtimeFallbackTimer);realtimeFallbackTimer=null;}
    if(realtimeDataChannel&&sb){
      try{sb.removeChannel(realtimeDataChannel);}catch(_){}
    }
    realtimeDataChannel=null;
    realtimeRemotePending=false;
  }

  async function runRealtimeSync(reason='realtime'){
    if(!state.session||!sb)return;
    if(realtimeSyncBusy){
      realtimeSyncQueued=true;
      return;
    }
    realtimeSyncBusy=true;
    try{
      // Penting: hanya refresh state. Jangan renderPage()/renderApp() di sini.
      // Dengan begitu isi input, textarea, select, cart modal dan form pembayaran
      // yang sedang dikerjakan user tidak pernah hilang karena event realtime.
      await refreshData();
      realtimeLastSyncAt=Date.now();
      if(isRealtimeRenderSafe()){
        // Dashboard yang sedang hanya dibaca tetap terasa realtime.
        // Begitu user mulai mengetik/memilih input, render otomatis ditunda.
        realtimeRemotePending=false;
        renderPage();
        window.dispatchEvent(new CustomEvent('tlt:data-synced',{detail:{reason,at:realtimeLastSyncAt,deferredRender:false}}));
      }else{
        realtimeRemotePending=true;
        window.dispatchEvent(new CustomEvent('tlt:data-synced',{detail:{reason,at:realtimeLastSyncAt,deferredRender:true}}));
      }
    }catch(err){
      console.warn('[TLT Smart Sync] sinkronisasi background gagal:',reason,err);
    }finally{
      realtimeSyncBusy=false;
      if(realtimeSyncQueued){
        realtimeSyncQueued=false;
        scheduleRealtimeSync('queued',180);
      }
    }
  }

  function scheduleRealtimeSync(reason='realtime',delay=320){
    if(!state.session)return;
    if(realtimeSyncTimer)clearTimeout(realtimeSyncTimer);
    realtimeSyncTimer=setTimeout(()=>{
      realtimeSyncTimer=null;
      runRealtimeSync(reason);
    },delay);
  }

  async function syncBeforeNavigation(reason='navigation'){
    if(!state.session||!sb)return;
    if(realtimeSyncTimer){clearTimeout(realtimeSyncTimer);realtimeSyncTimer=null;}
    // Bila background sync sedang berjalan, tunggu sebentar agar tidak ada dua
    // fetch besar berjalan bersamaan.
    for(let i=0;i<30&&realtimeSyncBusy;i++) await new Promise(r=>setTimeout(r,50));
    try{
      await refreshData();
      realtimeRemotePending=false;
      realtimeLastSyncAt=Date.now();
      window.dispatchEvent(new CustomEvent('tlt:data-synced',{detail:{reason,at:realtimeLastSyncAt,deferredRender:false}}));
    }catch(err){
      console.warn('[TLT Smart Sync] sync sebelum pindah halaman gagal:',reason,err);
    }
  }

  function startRealtimeDataSync(){
    stopRealtimeDataSync();
    if(!state.session?.user?.id||!sb)return;

    const channelName=`tlt-live-data-${state.session.user.id}-${Date.now()}`;
    let channel=sb.channel(channelName);

    ['orders','payments','restaurants','menu_items','profiles'].forEach(table=>{
      channel=channel.on(
        'postgres_changes',
        {event:'*',schema:'public',table},
        payload=>scheduleRealtimeSync(`${table}:${payload.eventType||'change'}`)
      );
    });

    realtimeDataChannel=channel.subscribe(status=>{
      if(status==='SUBSCRIBED'){
        // Ambil data terbaru tanpa mengganggu form yang sedang terlihat.
        scheduleRealtimeSync('realtime-connected',180);
        return;
      }
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
        if(realtimeReconnectTimer)clearTimeout(realtimeReconnectTimer);
        realtimeReconnectTimer=setTimeout(()=>{
          if(state.session?.user?.id)startRealtimeDataSync();
        },3500);
      }
    });

    // Fallback ringan. Hanya memperbarui state, bukan tampilan/form.
    realtimeFallbackTimer=setInterval(()=>{
      if(state.session&&document.visibilityState==='visible'){
        scheduleRealtimeSync('fallback',100);
      }
    },60000);
  }

  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&state.session){
      scheduleRealtimeSync('visible',120);
    }
  });
  window.addEventListener('focus',()=>{if(state.session)scheduleRealtimeSync('focus',120);});
  window.addEventListener('online',()=>{
    if(state.session){
      startRealtimeDataSync();
      scheduleRealtimeSync('online',120);
    }
  });

  async function init() {
    if (!isConfigReady()) return renderSetup();
    sb=(window.TLTGetSupabaseClient&&window.TLTGetSupabaseClient())||window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
    window.TLT = window.TLT || {};
    window.TLT.sb = sb;
    window.TLT.sync = async () => { await runRealtimeSync('external'); };
    window.TLT.requestSync = (reason='external') => scheduleRealtimeSync(reason);
    window.TLT.syncBeforeNavigation = syncBeforeNavigation;
    window.TLT.realtimeManaged = true;
    window.TLT.smartRealtime = true;

    try {
      const {data,error}=await sb.auth.getSession();
      if(error) throw error;
      state.session=data?.session||null;
    } catch(err) {
      console.warn('[TLT Auth] sesi lama tidak valid, kembali ke login:', err?.message||err);
      state.session=null;
      try { await sb.auth.signOut({scope:'local'}); } catch(_) {}
    }

    if(state.session){
      try{
        await loadAll();
        startRealtimeDataSync();
      }
      catch(e){
        app.innerHTML=`<section class="auth-wrap"><div class="auth-card"><div class="notice danger-note"><b>Gagal memuat data.</b><br>${esc(e.message)}<br><br>Silakan refresh sekali. Jika masih gagal, login ulang dan pastikan SUPABASE_UPDATE_V5.sql sudah dijalankan.</div></div></section>`;
      }
    } else renderAuth();

    sb.auth.onAuthStateChange(async(_event,session)=>{
      if((state.session?.access_token||null)===(session?.access_token||null))return;
      state.session=session;
      if(!session){
        stopRealtimeDataSync();
        state.profile=null;state.orders=[];state.payments=[];state.page='employee-home';
        const floatingCart=document.getElementById('tlt-floating-cart-button');if(floatingCart)floatingCart.hidden=true;
        renderAuth();return;
      }
      try{
        await loadAll();
        startRealtimeDataSync();
      }catch(e){toast(e.message||'Gagal memuat data.','error');}
    });
  }

  init();
})();
