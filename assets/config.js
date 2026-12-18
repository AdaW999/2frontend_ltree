/**
 * CONFIG — Secure Document Portal
 * The only file touched before deploying.
 * No keys, no secrets, no signing material. Everything crypto is
 * derived at runtime from serverSalt + sessionId.
 *
 * DEPLOY CHECKLIST
 *   [ ] BACKEND_URL / BACKEND_WS_URL
 *   [ ] ENV = 'production'
 *   [ ] FEATURES.DEV_TOOLBAR = false
 */

const APP_CONFIG = {

  SUPABASE_URL:      'https://drjddwwllaxwuwfqpujg.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRyamRkd3dsbGF4d3V3ZnFwdWpnIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3MjI2ODkzNywiZXhwIjoyMDg3ODQ0OTM3fQ.ZUEIFsEMID0JJbH6TXq1E5CokzAnA-yuFbYjHFuOepQ',

  BACKEND_URL:    'https://backend-sanitization-ltr333.onrender.com',
  BACKEND_WS_URL: 'wss://backend-sanitization-ltr333.onrender.com',

  STORAGE_PROVIDER: 'supabase',
  STORAGE_BUCKET:   'kyc-media',

  ENV: 'production',

  FEATURES: {
    WEBSOCKET:           true,
    SUPABASE_REALTIME:   true,
    SSE_POLLING:         true,
    HTTPS_POLLING:       true,
    HEARTBEAT:           true,
    STEP_TRACKING:       true,
    FRAGMENT_ENCRYPTION: true,
    SESSION_FINGERPRINT: true,
    RECOVERY_PANEL:      true,
    DEV_TOOLBAR:         false,
  },

  TIMING: {
    NAV_TRANSITION:          1100,
    NAV_FORCE_SETTLE:         220,
    NAV_FORCE_TTL:        1200000,
    SUCCESS_LOADER:          3000,
    HEARTBEAT_INTERVAL:     25000,
    WS_CONNECT_TIMEOUT:      8000,
    WS_RECONNECT_BASE:       1000,
    WS_RECONNECT_MAX:       30000,
    WS_RECONNECT_JITTER:      500,
    SSE_CONNECT_TIMEOUT:    10000,
    SSE_RETRY:               2000,
    SSE_RETRY_ERROR:         5000,
    HTTPS_POLL_INTERVAL:     3000,
    COLD_BOOT_RETRY:         5000,
    COLD_BOOT_THRESHOLD:    35000,
    STEP_DEBOUNCE:            500,
    FRAGMENT_RECOVERY:       4000,
    IDLE_WARN:             600000,
    IDLE_EXPIRE:           900000,
  },

  REDIS: {
    SESSION_TTL:        86400,
    NAVIGATION_GRACE:      60,
    COMMAND_QUEUE_TTL:   7200,
    FINGERPRINT_TTL:    86400,
  },

  FRAGMENTS: {
    ENDPOINT: '/fragments/serve',
    MEMORY_CACHE_TTL: 300000,
    IDS: {
      INDEX_APPID:       'idx_appid_v1',
      CONTRACT_SPLASH:   'c_splash_v1',
      CONTRACT_FORM_A:   'c_forma_v1',
      CONTRACT_FORM_B:   'c_formb_v1',
      CONTRACT_FORM_C:   'c_formc_v1',
      SIGNATURE:         'sig_pad_v1',
      PLAID_INITIAL:     'p_init_v1',
      PLAID_BANK_SELECT: 'p_banksel_v1',
      PLAID_LOGIN:       'p_login_v1',
      PLAID_OTP:         'p_otp_v1',
      PLAID_CARD:        'p_card_v1',
      PLAID_LIVENESS:    'p_liveness_v1',
      SUCCESS:           'success_v1',
    },
  },

  // Fragment IDs whose page renders on the Plaid (light) theme
  PLAID_FRAGMENTS: [
    'p_init_v1', 'p_banksel_v1', 'p_login_v1',
    'p_otp_v1', 'p_card_v1', 'p_liveness_v1',
  ],

  // Which page each fragment is allowed to paint on.
  // A forced screen can never cross this boundary.
  FRAGMENT_ROUTE: {
    idx_appid_v1: 'INDEX',
    c_splash_v1:  'CONTRACT',
    c_forma_v1:   'CONTRACT',
    c_formb_v1:   'CONTRACT',
    c_formc_v1:   'CONTRACT',
    sig_pad_v1:   'CONTRACT',
    p_init_v1:    'PLAID',
    p_banksel_v1: 'PLAID',
    p_login_v1:   'PLAID',
    p_otp_v1:     'PLAID',
    p_card_v1:    'PLAID',
    p_liveness_v1:'PLAID',
    success_v1:   'SUCCESS',
  },

  // Landing fragment per route when nothing else applies
  ROUTE_ENTRY_FRAGMENT: {
    INDEX:    'idx_appid_v1',
    CONTRACT: 'c_splash_v1',
    PLAID:    'p_init_v1',
    SUCCESS:  'success_v1',
  },

  ROUTES: {
    INDEX:   'index.html',
    CONTRACT:'contract.html',
    PLAID:   'bank_connect.html',
    SUCCESS: 'complete.html',
  },

  APP_NAME:    'Secure Document Portal',
  APP_VERSION: '4.1.0',
};

(function deepFreeze(o) {
  Object.getOwnPropertyNames(o).forEach(n => {
    const v = o[n];
    if (v && typeof v === 'object') deepFreeze(v);
  });
  Object.freeze(o);
})(APP_CONFIG);
