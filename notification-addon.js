/*
 * To, Laper To v4.8 - Realtime Notification Add-on
 * Tidak mengubah wording atau alur utama app.js.
 * Membutuhkan window.TLT.sb yang diekspos dari app.js (lihat PANDUAN).
 */
(() => {
  'use strict';

  const STATUS_LABEL = {
    pending: 'Menunggu Yanto',
    ordered: 'Sudah dipesan',
    purchased: 'Sudah dibeli',
    cancelled: 'Dibatalkan'
  };

  const MEAL_LABEL = {
    breakfast: 'Sarapan',
    lunch: 'Makan Siang',
    afternoon: 'Makan Sore'
  };

  let sb = null;
  let session = null;
  let profile = null;
  let channel = null;
  let orderStatus = new Map();
  let orderPrice = new Map();
  let uiReady = false;
  let reconnectTimer = null;

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function waitForAppBridge() {
    for (let i = 0; i < 80; i++) {
      if (window.TLT && window.TLT.sb) return window.TLT;
      await sleep(100);
    }
    throw new Error('TLT app bridge tidak ditemukan. Pastikan snippet window.TLT sudah ditambahkan ke app.js.');
  }

  function ensureUi() {
    if (uiReady) return;
    uiReady = true;

    const stack = document.createElement('div');
    stack.id = 'tlt-notification-stack';
    stack.setAttribute('aria-live', 'polite');
    document.body.appendChild(stack);

    const button = document.createElement('button');
    button.id = 'tlt-notification-button';
    button.type = 'button';
    button.hidden = true;
    button.innerHTML = '<span class="tlt-notification-bell" aria-hidden="true">🔔</span>';
    button.setAttribute('aria-label', 'Aktifkan notifikasi');
    button.title = 'Aktifkan notifikasi';
    button.addEventListener('click', requestNotificationPermission);
    document.body.appendChild(button);

    updatePermissionButton();
  }

  function updatePermissionButton() {
    const button = document.getElementById('tlt-notification-button');
    if (!button) return;

    button.hidden = !session;

    if (!('Notification' in window)) {
      button.disabled = true;
      button.classList.add('is-disabled');
      button.setAttribute('aria-label', 'Notifikasi browser tidak tersedia');
      button.title = 'Notifikasi browser tidak tersedia';
      return;
    }

    button.disabled = false;
    button.classList.remove('is-disabled', 'is-active', 'is-denied');

    if (Notification.permission === 'granted') {
      button.classList.add('is-active');
      button.setAttribute('aria-label', 'Notifikasi aktif. Ketuk untuk tes notifikasi');
      button.title = 'Notifikasi aktif • ketuk untuk tes';
    } else if (Notification.permission === 'denied') {
      button.classList.add('is-denied');
      button.setAttribute('aria-label', 'Notifikasi diblokir');
      button.title = 'Notifikasi diblokir';
    } else {
      button.setAttribute('aria-label', 'Aktifkan notifikasi');
      button.title = 'Aktifkan notifikasi';
    }
  }

  async function requestNotificationPermission() {
    if (!('Notification' in window)) {
      showInApp('Notifikasi', 'Browser ini belum mendukung notifikasi sistem. Notifikasi di dalam aplikasi tetap aktif.', 'info');
      return;
    }

    if (Notification.permission === 'denied') {
      showInApp('Notifikasi diblokir', 'Izinkan notifikasi untuk website To, Laper To melalui pengaturan browser/perangkat.', 'warning');
      return;
    }

    if (Notification.permission === 'granted') {
      try {
        const regResult = await window.TLTWebPush?.register?.();
        try { await window.TLTPush?.register?.(); } catch (_) {}
        const result = await window.TLTWebPush?.test?.();
        if (!result?.ok) throw new Error(result?.error || 'Tes push server gagal.');
        const sent = Number(result.sent || 0);
        const failed = Number(result.failed || 0);
        const noDevice = Number(result.noDevice || 0);
        if (sent > 0) {
          showInApp('Push server berhasil', regResult?.endpoint ? 'Notifikasi tes sudah dikirim langsung ke perangkat/browser terdaftar.' : 'Notifikasi tes sudah dikirim.', 'success');
        } else if (noDevice > 0) {
          showInApp('Push belum punya device', 'Browser belum tercatat sebagai device aktif di server.', 'warning');
        } else {
          showInApp('Push server gagal', (result.errors || []).join(' | ') || `Pengiriman gagal (${failed}).`, 'warning');
        }
      } catch (err) {
        showInApp('Tes notifikasi gagal', err.message || 'Pastikan backend push sudah terpasang dan browser sudah berlangganan Web Push.', 'warning');
      }
      return;
    }

    try {
      const result = await Notification.requestPermission();
      updatePermissionButton();
      if (result === 'granted') {
        try {
          const web = await window.TLTWebPush?.register?.();
          try { await window.TLTPush?.register?.(); } catch (_) {}
          showInApp('Notifikasi aktif', web?.endpoint ? 'Perangkat/browser sudah terdaftar. Reminder sarapan, makan siang, makan sore, dan update pesanan siap diterima.' : 'Izin aktif. Buka ulang halaman bila pendaftaran Web Push belum selesai.', 'success');
        } catch (regErr) {
          showInApp('Izin aktif, push belum terdaftar', regErr.message || 'Coba tekan tombol notifikasi lagi setelah halaman selesai dimuat.', 'warning');
        }
      }
    } catch (err) {
      showInApp('Notifikasi', 'Izin notifikasi belum dapat diaktifkan di perangkat ini.', 'warning');
    }
  }

  function showInApp(title, body, type = 'info') {
    ensureUi();
    const stack = document.getElementById('tlt-notification-stack');
    if (!stack) return;

    const item = document.createElement('div');
    item.className = `tlt-live-notification ${type}`;
    item.innerHTML = `
      <div class="tlt-live-notification-icon">${type === 'success' ? '✓' : type === 'warning' ? '!' : '🔔'}</div>
      <div class="tlt-live-notification-copy">
        <strong></strong>
        <span></span>
      </div>
      <button type="button" aria-label="Tutup notifikasi">×</button>`;
    item.querySelector('strong').textContent = title;
    item.querySelector('span').textContent = body;
    item.querySelector('button').addEventListener('click', () => item.remove());
    stack.appendChild(item);

    requestAnimationFrame(() => item.classList.add('show'));
    setTimeout(() => {
      item.classList.remove('show');
      setTimeout(() => item.remove(), 250);
    }, 6500);
  }

  async function showSystemNotification(title, body, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    // Saat tab sedang aktif, banner dalam aplikasi sudah cukup dan tidak perlu dobel.
    if (document.visibilityState === 'visible' && document.hasFocus()) return;

    const options = {
      body,
        badge: './icons/notification-monochrome-96.png?v=5.0',
        icon: './icons/icon-192.png?v=5.0',
        tag: tag || `tlt-${Date.now()}`,
        renotify: true,
        data: { url: location.href }
    };

    try {
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready;
        await registration.showNotification(title, options);
      } else {
        new Notification(title, options);
      }
    } catch (err) {
      try { new Notification(title, options); } catch (_) {}
    }
  }

  function notify(title, body, type = 'info', tag = '') {
    showInApp(title, body, type);
    showSystemNotification(title, body, tag);
  }

  async function safeSyncApp() {
    try {
      if (window.TLT && typeof window.TLT.requestSync === 'function') {
        window.TLT.requestSync('notification');
        return;
      }
      if (window.TLT && typeof window.TLT.sync === 'function') {
        await window.TLT.sync();
      }
    } catch (err) {
      console.warn('[TLT Notification] Gagal sync tampilan:', err);
    }
  }

  async function loadProfile() {
    profile = null;
    if (!session?.user?.id) return;

    const { data, error } = await sb
      .from('profiles')
      .select('id,full_name,role')
      .eq('id', session.user.id)
      .limit(1);

    if (error) throw error;
    profile = Array.isArray(data) ? (data[0] || null) : null;
  }

  async function seedOrderStatus() {
    orderStatus = new Map();
    orderPrice = new Map();
    if (!session?.user?.id || profile?.role !== 'employee') return;

    const { data, error } = await sb
      .from('orders')
      .select('id,status,unit_price')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) throw error;
    for (const row of (data || [])) {
      orderStatus.set(row.id, row.status);
      orderPrice.set(row.id, Number(row.unit_price || 0));
    }
  }

  async function fetchOrderDetail(orderId) {
    if (!orderId) return null;

    const { data, error } = await sb
      .from('orders')
      .select('id,user_id,order_kind,custom_item,custom_place,meal_type,quantity,unit_price,status,profiles!orders_user_id_fkey(full_name),restaurants(name),menu_items(name)')
      .eq('id', orderId)
      .limit(1);

    if (error) {
      console.warn('[TLT Notification] Detail order tidak dapat dibaca:', error);
      return null;
    }
    return Array.isArray(data) ? (data[0] || null) : null;
  }

  function itemName(order) {
    if (!order) return 'Pesanan';
    return order.order_kind === 'custom'
      ? (order.custom_item || 'Request khusus')
      : (order.menu_items?.name || 'Menu');
  }

  function personName(order) {
    return order?.profiles?.full_name || 'Karyawan';
  }

  function placeName(order) {
    if (!order) return '';
    return order.order_kind === 'custom'
      ? (order.custom_place || '')
      : (order.restaurants?.name || '');
  }

  function orderSummary(order) {
    if (!order) return 'Pesanan baru';
    const place = placeName(order);
    return `${itemName(order)} x${order.quantity || 1}${place ? ` • ${place}` : ''} • ${MEAL_LABEL[order.meal_type] || order.meal_type || ''}`;
  }

  function formatMoney(value) {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
  }

  function paymentMethodLabel(value) {
    return value === 'transfer' ? 'Transfer' : 'Cash';
  }

  async function recorderName(userId) {
    if (!userId) return 'Andri';
    try {
      const { data, error } = await sb.from('profiles').select('full_name').eq('id', userId).limit(1);
      if (error) throw error;
      return (Array.isArray(data) && data[0]?.full_name) ? data[0].full_name : 'Andri';
    } catch (_) {
      return 'Andri';
    }
  }

  async function handlePaymentInsert(payload) {
    const row = payload.new || {};
    if (!row.id || profile?.role !== 'employee') return;
    if (row.user_id !== session?.user?.id) return;

    const actor = await recorderName(row.recorded_by);
    await safeSyncApp();
    const note = row.notes ? ` • ${row.notes}` : '';
    notify(
      'Pembayaran masuk 💰',
      `Mas mba, ${formatMoney(row.amount)} via ${paymentMethodLabel(row.method)} sudah dicatat ${actor}.${note}`,
      'success',
      `tlt-payment-${row.id}`
    );
  }

  async function handleInsert(payload) {
    const row = payload.new || {};
    if (!row.id) return;

    if (profile?.role === 'yanto') {
      // Pesanan dari karyawan selalu masuk sebagai pending.
      // Pesanan tambahan yang dibuat Yanto sendiri minimal berstatus ordered, jadi tidak memicu notifikasi Yanto.
      if (row.status !== 'pending') return;

      const detail = await fetchOrderDetail(row.id);
      await safeSyncApp();
      notify(
        'Pesanan baru masuk 🍽️',
        `Mas Yanto, ${personName(detail)} baru pesan • ${orderSummary(detail || row)}`,
        'success',
        `tlt-new-order-${row.id}`
      );
      return;
    }

    if (profile?.role === 'employee' && row.user_id === session?.user?.id) {
      orderStatus.set(row.id, row.status);
      orderPrice.set(row.id, Number(row.unit_price || 0));

      // INSERT pending adalah pesanan yang baru saja dikirim sendiri oleh karyawan.
      // INSERT ordered/purchased berarti ada pesanan tambahan yang dibuat Yanto atas nama karyawan.
      if (row.status === 'pending') return;

      const detail = await fetchOrderDetail(row.id);
      await safeSyncApp();
      notify(
        'Yanto menambahkan pesanan',
        `Mas mba, Yanto menambahkan ${orderSummary(detail || row)} • ${STATUS_LABEL[row.status] || row.status}`,
        'info',
        `tlt-added-order-${row.id}`
      );
    }
  }

  async function handleUpdate(payload) {
    const row = payload.new || {};
    if (!row.id) return;

    if (profile?.role !== 'employee') return;
    if (row.user_id !== session?.user?.id) return;

    const previousStatus = orderStatus.has(row.id) ? orderStatus.get(row.id) : (payload.old?.status || null);
    const previousPrice = orderPrice.has(row.id) ? Number(orderPrice.get(row.id)) : Number(payload.old?.unit_price || 0);
    const nextPrice = Number(row.unit_price || 0);
    const statusChanged = !!previousStatus && previousStatus !== row.status;
    const priceChanged = Number.isFinite(previousPrice) && previousPrice !== nextPrice;

    orderStatus.set(row.id, row.status);
    orderPrice.set(row.id, nextPrice);
    if (!statusChanged && !priceChanged) return;

    const detail = await fetchOrderDetail(row.id);
    await safeSyncApp();
    const item = itemName(detail || row);

    if (priceChanged) {
      notify(
        'Ada penyesuaian harga 💰',
        `Mas mba, Yanto menyesuaikan harga ${item} dari ${formatMoney(previousPrice)} menjadi ${formatMoney(nextPrice)} karena harga aktual di warung/restoran berubah.`,
        'info',
        `tlt-price-update-${row.id}-${nextPrice}`
      );
    }

    if (statusChanged) {
      const newLabel = STATUS_LABEL[row.status] || row.status;
      const type = row.status === 'cancelled' ? 'warning' : 'success';
      notify(
        'Update pesanan kamu',
        `Mas mba, ${item} sekarang: ${newLabel}`,
        type,
        `tlt-order-update-${row.id}-${row.status}`
      );
    }
  }

  function stopRealtime() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (channel && sb) {
      try { sb.removeChannel(channel); } catch (_) {}
    }
    channel = null;
  }

  function startRealtime() {
    stopRealtime();
    if (!session?.user?.id || !profile) return;

    channel = sb
      .channel(`tlt-order-notification-${session.user.id}-${Date.now()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, handleInsert)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, handleUpdate)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'payments' }, handlePaymentInsert)
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          reconnectTimer = setTimeout(() => {
            if (session?.user?.id) startRealtime();
          }, 4000);
        }
      });
  }

  async function bindSession(nextSession) {
    const oldUserId = session?.user?.id || null;
    const nextUserId = nextSession?.user?.id || null;
    session = nextSession || null;

    ensureUi();
    updatePermissionButton();

    if (!session) {
      profile = null;
      orderStatus = new Map();
      orderPrice = new Map();
      stopRealtime();
      return;
    }

    // Hindari setup ulang channel jika token refresh tetapi user masih sama.
    if (oldUserId === nextUserId && profile && channel) return;

    try {
      await loadProfile();
      await seedOrderStatus();
      startRealtime();
      if (Notification.permission === 'granted') {
        setTimeout(() => window.TLTWebPush?.register?.().catch?.(() => {}), 500);
        setTimeout(() => window.TLTPush?.register?.().catch?.(() => {}), 800);
      }
    } catch (err) {
      console.error('[TLT Notification] Gagal mengaktifkan realtime:', err);
      showInApp('Notifikasi realtime belum aktif', err.message || 'Terjadi kesalahan saat menyambungkan notifikasi.', 'warning');
    }
  }

  async function init() {
    try {
      ensureUi();
      const bridge = await waitForAppBridge();
      sb = bridge.sb;

      const { data, error } = await sb.auth.getSession();
      if (error) {
        await bindSession(null);
      } else {
        await bindSession(data?.session || null);
      }

      sb.auth.onAuthStateChange((_event, nextSession) => {
        // Jalankan di luar callback auth lock.
        setTimeout(() => bindSession(nextSession), 0);
      });
    } catch (err) {
      console.error('[TLT Notification] Add-on gagal dimulai:', err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
