(() => {
  'use strict';

  const pushCfg = window.TLT_PUSH_CONFIG || {};
  let registering = null;
  let lastSubscribeError = null;
  let lastPermissionState = '';

  function b64ToUint8(base64String) {
    const clean = String(base64String || '').trim();
    if (!clean) throw new Error('VAPID public key kosong.');
    const padding = '='.repeat((4 - clean.length % 4) % 4);
    const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const bytes = Uint8Array.from([...raw].map(ch => ch.charCodeAt(0)));
    if (bytes.length !== 65 || bytes[0] !== 4) throw new Error(`VAPID public key tidak valid (${bytes.length} byte).`);
    return bytes;
  }

  function errInfo(err) {
    return { name: err?.name || 'Error', message: err?.message || String(err), stack: String(err?.stack || '').slice(0, 1500) };
  }

  function sameBytes(a, b) {
    if (!a || !b) return false;
    const aa = new Uint8Array(a);
    const bb = b instanceof Uint8Array ? b : new Uint8Array(b);
    if (aa.length !== bb.length) return false;
    for (let i = 0; i < aa.length; i++) if (aa[i] !== bb[i]) return false;
    return true;
  }

  function getClient() { return window.TLT?.sb || window.TLTGetSupabaseClient?.() || null; }

  async function getSession(client) {
    try {
      const { data, error } = await client.auth.getSession();
      if (error) {
        const msg=String(error?.message||'');
        if (/refresh.?token|invalid.?grant|session/i.test(msg)) {
          try { await client.auth.signOut({scope:'local'}); } catch (_) {}
          return null;
        }
        throw error;
      }
      return data?.session || null;
    } catch (err) {
      const msg=String(err?.message||err||'');
      if (/refresh.?token|invalid.?grant|session/i.test(msg)) return null;
      throw err;
    }
  }

  async function getUser(client) { return (await getSession(client))?.user || null; }

  async function waitForActiveRegistration(reg, timeoutMs = 12000) {
    if (reg?.active) return reg;
    const worker = reg?.installing || reg?.waiting;
    if (!worker) return reg;
    await new Promise(resolve => {
      const timer = setTimeout(resolve, timeoutMs);
      const done = () => { clearTimeout(timer); resolve(); };
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated' || worker.state === 'redundant') done();
      });
    });
    return reg;
  }

  async function currentRegistration(forceFresh = false) {
    if (!('serviceWorker' in navigator)) throw new Error('Service Worker tidak didukung browser ini.');
    let reg = await navigator.serviceWorker.getRegistration('./');
    if (!reg || forceFresh) {
      if (forceFresh && reg) { try { await reg.unregister(); } catch (_) {} }
      reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    }
    try { await reg.update(); } catch (_) {}
    await waitForActiveRegistration(reg);
    try {
      const readyReg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Service Worker ready timeout.')), 12000))
      ]);
      if (readyReg) reg = readyReg;
    } catch (_) {}
    if (!reg?.active) throw new Error('Service Worker belum aktif. Reload halaman lalu coba lagi.');
    return reg;
  }

  function encodeWebDeviceMeta(p256dh, auth) {
    return JSON.stringify({
      p256dh: String(p256dh || ''),
      auth: String(auth || ''),
      ua: String(navigator.userAgent || '').slice(0, 300)
    });
  }

  async function deactivateOwnEndpoint(client, endpoint) {
    if (!endpoint || !client) return;
    try {
      await client.from('push_devices')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('token', endpoint)
        .eq('platform', 'web');
    } catch (_) {}
  }

  async function subscribeOnce(reg, wantedKey) {
    try {
      lastPermissionState = await reg.pushManager.permissionState({ userVisibleOnly: true, applicationServerKey: wantedKey });
    } catch (_) { lastPermissionState = ''; }
    if (lastPermissionState === 'denied') {
      const e = new Error('PushManager permissionState=denied walaupun Notification.permission terlihat granted. Cek Site settings Chrome dan izin notifikasi Android.');
      e.name = 'NotAllowedError';
      throw e;
    }
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wantedKey });
  }

  async function ensureSubscription(reg, client, user, forceRotate = false) {
    const vapid = String(pushCfg.webPushVapidPublicKey || '').trim();
    if (!vapid) throw new Error('VAPID public key belum tersedia.');
    const wantedKey = b64ToUint8(vapid);
    const previousUser = localStorage.getItem('tlt_webpush_user_id') || '';

    let sub = await reg.pushManager.getSubscription();
    if (sub) {
      const currentKey = sub.options?.applicationServerKey || null;
      const staleKey = currentKey && !sameBytes(currentKey, wantedKey);
      const changedUser = previousUser && previousUser !== user.id;
      if (forceRotate || staleKey || changedUser) {
        const oldEndpoint = sub.endpoint;
        try { await sub.unsubscribe(); } catch (_) {}
        if (!changedUser) await deactivateOwnEndpoint(client, oldEndpoint);
        sub = null;
      }
    }

    if (!sub) {
      try {
        sub = await subscribeOnce(reg, wantedKey);
      } catch (firstErr) {
        lastSubscribeError = errInfo(firstErr);
        if (/AbortError|InvalidStateError/i.test(firstErr?.name || '')) {
          const freshReg = await currentRegistration(true);
          try {
            sub = await subscribeOnce(freshReg, wantedKey);
            reg = freshReg;
            lastSubscribeError = null;
          } catch (secondErr) {
            lastSubscribeError = errInfo(secondErr);
            throw secondErr;
          }
        } else throw firstErr;
      }
    }
    return sub;
  }

  async function persistSubscription(client, user, sub) {
    const json = sub.toJSON();
    const endpoint = String(json.endpoint || '');
    const p256dh = String(json.keys?.p256dh || '');
    const auth = String(json.keys?.auth || '');
    if (!endpoint || !p256dh || !auth) throw new Error('Subscription browser tidak lengkap.');

    // Gunakan tabel push_devices yang SUDAH lama tersedia/ter-cache di project.
    // endpoint -> token, p256dh/auth -> JSON di device_name, platform='web'.
    const payload = {
      user_id: user.id,
      token: endpoint,
      platform: 'web',
      device_name: encodeWebDeviceMeta(p256dh, auth),
      app_version: 'pwa-webpush-v2',
      is_active: true,
      updated_at: new Date().toISOString()
    };
    // Simpan melalui RPC SECURITY DEFINER yang mengikat user ke auth.uid().
    // Ini menghindari konflik INSERT/UPSERT dengan RLS push_devices.
    const { error } = await client.rpc('register_push_token', {
      p_token: endpoint,
      p_device_name: payload.device_name,
      p_app_version: payload.app_version
    });
    if (error) throw new Error(`Subscription berhasil dibuat, tetapi gagal diregistrasikan ke push_devices: ${error.message}`);
    return { endpoint, p256dh, auth };
  }

  async function doRegister(options = {}) {
    lastSubscribeError = null;
    if (!window.isSecureContext) throw new Error('Web Push membutuhkan HTTPS / secure context.');
    if (!('serviceWorker' in navigator)) throw new Error('Service Worker tidak didukung browser ini.');
    if (!('PushManager' in window)) throw new Error('Web Push tidak didukung browser ini.');
    if (!('Notification' in window)) throw new Error('Notifikasi sistem tidak didukung browser ini.');
    if (Notification.permission !== 'granted') throw new Error('Izin notifikasi belum diberikan.');

    const client = getClient();
    if (!client) throw new Error('Supabase client belum siap.');
    const user = await getUser(client);
    if (!user?.id) throw new Error('Silakan login terlebih dahulu.');

    const reg = await currentRegistration(false);
    const sub = await ensureSubscription(reg, client, user, !!options.forceRotate);
    const saved = await persistSubscription(client, user, sub);

    localStorage.setItem('tlt_webpush_endpoint', saved.endpoint);
    localStorage.setItem('tlt_webpush_user_id', user.id);
    localStorage.setItem('tlt_webpush_registered_at', new Date().toISOString());
    lastSubscribeError = null;
    return {
      ok: true,
      endpoint: saved.endpoint,
      userId: user.id,
      permissionState: lastPermissionState || 'unknown',
      scope: reg.scope,
      worker: reg.active?.scriptURL || '',
      storage: 'push_devices/platform=web'
    };
  }

  async function register(options = {}) {
    if (registering) return registering;
    registering = doRegister(options).catch(err => { lastSubscribeError = errInfo(err); throw err; }).finally(() => { registering = null; });
    return registering;
  }

  async function unregister() {
    const client = getClient();
    const reg = await navigator.serviceWorker.getRegistration('./');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      if (client) await deactivateOwnEndpoint(client, sub.endpoint);
      try { await sub.unsubscribe(); } catch (_) {}
    }
    localStorage.removeItem('tlt_webpush_endpoint');
    localStorage.removeItem('tlt_webpush_user_id');
    localStorage.removeItem('tlt_webpush_registered_at');
    return true;
  }

  async function status() {
    const out = {
      supported: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
      secureContext: !!window.isSecureContext,
      permission: 'Notification' in window ? Notification.permission : 'unsupported',
      pushPermissionState: '', serviceWorker: false, serviceWorkerScope: '', serviceWorkerScript: '',
      controller: navigator.serviceWorker?.controller?.scriptURL || '', subscribed: false, endpoint: '',
      userId: '', webPushDevices: 0, androidDevices: 0, backendError: '', subscribeError: lastSubscribeError, currentEndpointStored: false
    };
    if (!out.supported) return out;

    const reg = await navigator.serviceWorker.getRegistration('./');
    out.serviceWorker = !!reg;
    out.serviceWorkerScope = reg?.scope || '';
    out.serviceWorkerScript = reg?.active?.scriptURL || '';
    if (reg) {
      try {
        const wantedKey = b64ToUint8(pushCfg.webPushVapidPublicKey || '');
        out.pushPermissionState = await reg.pushManager.permissionState({ userVisibleOnly: true, applicationServerKey: wantedKey });
      } catch (_) {}
      const sub = await reg.pushManager.getSubscription();
      out.subscribed = !!sub;
      out.endpoint = sub?.endpoint || '';
    }

    const client = getClient();
    if (!client) return out;
    const user = await getUser(client);
    out.userId = user?.id || '';
    if (!user?.id) return out;

    try {
      const { data: devices, error } = await client
        .from('push_devices')
        .select('id,token,platform,app_version,is_active')
        .eq('user_id', user.id)
        .eq('is_active', true);
      if (error) throw error;
      const rows = Array.isArray(devices) ? devices : [];
      const isWeb = d => String(d?.token || '').startsWith('https://') || String(d?.app_version || '').startsWith('pwa-webpush-');
      out.webPushDevices = rows.filter(isWeb).length;
      out.androidDevices = rows.filter(d => !isWeb(d)).length;
      out.currentEndpointStored = !!out.endpoint && rows.some(d => d?.token === out.endpoint && d?.is_active !== false);
      out.deviceRows = rows.map(d => ({
        id: d.id,
        kind: isWeb(d) ? 'web' : 'android',
        storedPlatform: d.platform || '',
        tokenType: String(d?.token || '').startsWith('https://') ? 'WEB_ENDPOINT' : 'FCM_TOKEN',
        appVersion: d.app_version || ''
      }));
    } catch (e) { out.backendError = e?.message || String(e); }
    return out;
  }

  async function test() {
    const client = getClient();
    if (!client) throw new Error('Supabase client belum siap.');
    const session = await getSession(client);
    if (!session?.user?.id || !session?.access_token) throw new Error('Silakan login terlebih dahulu.');

    const regResult = await register();
    const reg = await navigator.serviceWorker.getRegistration('./');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    const endpoint = sub?.endpoint || regResult?.endpoint || '';
    if (!endpoint) throw new Error('Endpoint subscription browser tidak ditemukan.');

    const { data: queueId, error: queueErr } = await client.rpc('tlt_queue_test_push_v1', {
      p_endpoint: endpoint
    });
    if (queueErr) throw new Error(`Gagal membuat antrean tes push via RPC: ${queueErr.message}`);
    if (!queueId) throw new Error('RPC queue_test_push tidak mengembalikan queue id.');

    let last = null;
    const started = Date.now();

    while (Date.now() - started < 20000) {
      await new Promise(r => setTimeout(r, 1000));

      const { data: rows, error: readErr } = await client.rpc('tlt_get_test_push_status_v1', {
        p_queue_id: queueId
      });
      if (readErr) throw new Error(`Tes dibuat tetapi status antrean gagal dibaca via RPC: ${readErr.message}`);

      const row = Array.isArray(rows) ? rows[0] : rows;
      if (row) last = row;

      if (last?.sent_at) {
        return {
          ok: true,
          queued: true,
          deliveredByDispatcher: true,
          queueId,
          sentAt: last.sent_at,
          attemptCount: Number(last.attempt_count || 0),
          lastError: last.last_error || '',
          currentEndpointSuffix: endpoint.slice(-16),
          registration: regResult
        };
      }

      if (Number(last?.attempt_count || 0) > 0 && last?.last_error) {
        return {
          ok: false,
          queued: true,
          deliveredByDispatcher: false,
          queueId,
          sentAt: last?.sent_at || null,
          attemptCount: Number(last?.attempt_count || 0),
          lastError: last?.last_error || '',
          currentEndpointSuffix: endpoint.slice(-16),
          registration: regResult
        };
      }
    }

    return {
      ok: false,
      queued: true,
      deliveredByDispatcher: false,
      queueId,
      sentAt: last?.sent_at || null,
      attemptCount: Number(last?.attempt_count || 0),
      lastError: last?.last_error || '',
      message: 'Antrean berhasil dibuat, tetapi dispatcher belum menandainya terkirim dalam 20 detik.',
      currentEndpointSuffix: endpoint.slice(-16),
      registration: regResult
    };
  }

  async function autoRegister() {
    if (location.protocol === 'file:') return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const client=getClient();
    if(!client) return;
    let session=null;
    try { session=await getSession(client); } catch (_) { return; }
    if(!session?.user?.id) return;
    try { await register(); } catch (err) {
      lastSubscribeError = errInfo(err);
      console.warn('[TLT WebPush] auto register gagal:', lastSubscribeError);
    }
  }

  window.TLTWebPush = { register, unregister, status, test, b64ToUint8 };
  window.addEventListener('load', () => setTimeout(autoRegister, 1800));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoRegister(); });
})();
