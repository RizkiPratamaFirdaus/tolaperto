(() => {
  'use strict';
  const fcfg = window.TLT_PUSH_CONFIG || {};
  if (!window.AndroidPush) return;

  let lastRegistered = '';
  function getClient() { return window.TLT?.sb || window.TLTGetSupabaseClient?.() || null; }
  function firebaseConfigReady() {
    return fcfg.projectId && fcfg.appId && fcfg.apiKey && fcfg.senderId && !String(fcfg.projectId).startsWith('ISI_');
  }

  async function register() {
    try {
      if (!firebaseConfigReady()) return;
      const client = getClient();
      if (!client) return;
      window.AndroidPush.configureFirebase(JSON.stringify(fcfg));
      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError) return;
      const session=data?.session;
      if (!session?.user?.id) return;
      window.AndroidPush.requestToken();
      const token = String(window.AndroidPush.getToken() || '').trim();
      if (!token || token === lastRegistered) return;
      const device = String(window.AndroidPush.getDeviceName?.() || 'Android');
      const version = String(window.AndroidPush.getAppVersion?.() || '');
      const { error } = await client.rpc('register_push_token', {
        p_token: token,
        p_device_name: device,
        p_app_version: version
      });
      if (error) throw error;
      lastRegistered = token;
      try { localStorage.setItem('tlt_last_fcm_token', token); } catch (_) {}
    } catch (e) { console.warn('[TLT Push] register gagal', e); }
  }

  async function unregister() {
    try {
      const client = getClient();
      if (!client) return;
      const token = String(window.AndroidPush.getToken() || localStorage.getItem('tlt_last_fcm_token') || '').trim();
      if (!token) return;
      await client.rpc('unregister_push_token', { p_token: token });
      lastRegistered = '';
    } catch (e) { console.warn('[TLT Push] unregister gagal', e); }
  }

  window.addEventListener('tlt-native-fcm-token', register);
  window.addEventListener('load', () => { setTimeout(register, 1500); setTimeout(register, 4500); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) register(); });
  setInterval(register, 5 * 60 * 1000);
  window.TLTPush = { register, unregister };
})();
