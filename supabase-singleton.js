(() => {
  'use strict';
  let singleton = null;
  window.TLTGetSupabaseClient = function TLTGetSupabaseClient() {
    if (window.TLT && window.TLT.sb) return window.TLT.sb;
    if (singleton) return singleton;
    const cfg = window.APP_CONFIG || {};
    if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
    singleton = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'sb-xxxgrsdhzhgockjifmqb-auth-token-v52'
      }
    });
    window.TLTSupabase = singleton;
    return singleton;
  };
})();
