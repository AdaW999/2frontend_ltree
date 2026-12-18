/**
 * CRYPTO_GATE — AES-256-GCM fragment decryption.
 * Key chain: sessionId + serverSalt -> PBKDF2-SHA256 (310k) -> non-extractable key.
 * Salt exists only in memory. Key exists only in the heap. Nothing is stored.
 */
(function (window) {
  'use strict';

  if (!window.crypto || !window.crypto.subtle) {
    console.error('[CryptoGate] Web Crypto unavailable. HTTPS + modern browser required.');
    window.CryptoGate = {
      init: async () => { throw new Error('CryptoGate unavailable'); },
      decryptFragment: async () => { throw new Error('CryptoGate unavailable'); },
      isReady: () => false,
      destroy: () => {},
    };
    return;
  }

  let _key = null;
  let _ready = false;
  let _lock = false;
  const _cache = new Map();

  const b64ToBytes = (s) => {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };

  const bytesToB64 = (b) => {
    let s = '';
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  };

  const enc = (s) => new TextEncoder().encode(s);
  const dec = (b) => new TextDecoder('utf-8').decode(b);

  async function derive(sessionId, saltB64) {
    const material = await window.crypto.subtle.importKey(
      'raw', enc(sessionId), { name: 'PBKDF2' }, false, ['deriveKey']
    );
    return window.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64ToBytes(saltB64), iterations: 310000, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function decryptOne(cipherB64, ivB64) {
    if (!_key) throw new Error('[CryptoGate] Not initialized');
    const buf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(ivB64), tagLength: 128 },
      _key,
      b64ToBytes(cipherB64)
    );
    return dec(new Uint8Array(buf));
  }

  async function fingerprint() {
    const parts = [
      navigator.userAgent || '',
      `${screen.width}x${screen.height}`,
      (Intl.DateTimeFormat().resolvedOptions().timeZone) || '',
      navigator.language || '',
      navigator.platform || '',
      String(navigator.hardwareConcurrency || 0),
      String(screen.colorDepth || 0),
    ].join('|');
    const buf = await window.crypto.subtle.digest('SHA-256', enc(parts));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  window.CryptoGate = {

    async init(sessionId, saltB64) {
      if (_lock) {
        await new Promise(r => setTimeout(r, 50));
        if (_ready) return;
      }
      if (_ready) this.destroy();
      if (!sessionId || typeof sessionId !== 'string' || sessionId.length < 16) {
        throw new Error('[CryptoGate] Invalid sessionId');
      }
      if (!saltB64 || typeof saltB64 !== 'string') {
        throw new Error('[CryptoGate] Invalid salt');
      }
      _lock = true;
      try {
        _key = await derive(sessionId, saltB64);
        _ready = true;
      } finally {
        _lock = false;
      }
    },

    async decryptFragment(payload) {
      if (!_ready || !_key) throw new Error('[CryptoGate] Awaiting server salt');
      const { fragment_id, encrypted_html, encrypted_css, iv_html, iv_css } = payload;
      if (!encrypted_html || !iv_html) throw new Error('[CryptoGate] Missing ciphertext');

      const hit = _cache.get(fragment_id);
      if (hit && Date.now() < hit.exp) return { html: hit.html, css: hit.css };

      const html = await decryptOne(encrypted_html, iv_html);
      let css = '';
      if (encrypted_css && iv_css) css = await decryptOne(encrypted_css, iv_css);

      if (fragment_id) {
        _cache.set(fragment_id, {
          html, css,
          exp: Date.now() + (APP_CONFIG.FRAGMENTS.MEMORY_CACHE_TTL || 300000),
        });
      }
      return { html, css };
    },

    getFingerprint: fingerprint,

    async getDeviceInfo() {
      const hash = await fingerprint();
      return {
        userAgent: navigator.userAgent || 'unknown',
        screen: `${screen.width}x${screen.height}`,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
        language: navigator.language || 'unknown',
        platform: navigator.platform || 'unknown',
        cores: navigator.hardwareConcurrency || 0,
        colorDepth: screen.colorDepth || 0,
        hash,
      };
    },

    isReady() { return _ready && _key !== null; },

    destroy() { _key = null; _ready = false; _lock = false; _cache.clear(); },

    clearFragmentCache() { _cache.clear(); },
  };

})(window);
