/**
 * ROUTER — page navigation, triple-channel transport, shell loader.
 * Content is invisible until a fragment decrypts. Nothing renders at rest.
 *
 * ROUND 9:
 *  • a forced push always wins — navPending no longer swallows it
 *  • the forced screen travels with the command and survives the swap
 *  • the landing ack fires from the persisted target, not memory
 *  • forced pushes never render the route entry fragment over a chosen screen
 */
(function (window) {
  'use strict';

  document.documentElement.style.cssText = 'visibility:hidden;opacity:0;';

  if (typeof APP_CONFIG === 'undefined') {
    console.error('[SPA] config.js must load first');
    document.documentElement.style.cssText = '';
    return;
  }
  if (typeof CryptoGate === 'undefined') {
    console.error('[SPA] crypto_gate.js must load first');
    document.documentElement.style.cssText = '';
    return;
  }

  const CFG = APP_CONFIG;
  const T = CFG.TIMING;
  const F = CFG.FEATURES;

  const Log = {
    info: (...a) => CFG.ENV !== 'production' && console.log('[SPA]', ...a),
    warn: (...a) => CFG.ENV !== 'production' && console.warn('[SPA]', ...a),
    error: (...a) => console.error('[SPA]', ...a),
    debug: (...a) => CFG.ENV === 'development' && console.debug('[SPA]', ...a),
  };

  const NS = 'lt_r_';

  const Store = {
    set(k, v) {
      try {
        const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
        sessionStorage.setItem(NS + k, s);
        if (k === 'sid' || k === 'aid') localStorage.setItem(NS + k, s);
      } catch (e) { /* silent */ }
    },
    get(k, fb = null) {
      try {
        let v = sessionStorage.getItem(NS + k);
        if (v === null) v = localStorage.getItem(NS + k);
        if (v === null) return fb;
        try { return JSON.parse(v); } catch { return v; }
      } catch { return fb; }
    },
    del(k) {
      try { sessionStorage.removeItem(NS + k); localStorage.removeItem(NS + k); } catch { /* */ }
    },
    clear() {
      ['sid','aid','page','step','app_data','nav_pending','nav_target','nav_screen','nav_force',
       'kyc_steps','liveness_steps','frag_step'].forEach(k => this.del(k));
    },
  };

  const State = {
    sessionId: null,
    applicationId: null,
    currentRoute: null,
    currentFragment: null,
    fingerprintHash: null,
    saltReady: false,
    cryptoQueue: [],
    ws: null,
    wsTimer: null,
    wsCount: 0,
    sse: null,
    pollTimer: null,
    activeChannel: 'none',
    isConnected: false,
    heartbeat: null,
    coldBootTimer: null,
    inColdBoot: false,
    processed: new Set(),
    navPending: false,
    navAckTarget: null,
    recoveryTimer: null,
    handlers: [],
  };

  const ROUTE_ENTRY_FRAGMENT = () => ({
    INDEX:    CFG.FRAGMENTS.IDS.INDEX_APPID,
    CONTRACT: CFG.FRAGMENTS.IDS.CONTRACT_SPLASH,
    PLAID:    CFG.FRAGMENTS.IDS.PLAID_INITIAL,
    SUCCESS:  CFG.FRAGMENTS.IDS.SUCCESS,
  });

  // ── Shell loader ────────────────────────────────────────────
  const Loader = {
    _el: null,
    _released: false,
    _theme: 'default',

    _paint(theme) {
      if (!this._el) return;
      this._theme = theme;
      const logo = this._el.querySelector('.__sl-logo');
      const ring = this._el.querySelector('.__sl-ring');
      const txt = this._el.querySelector('.__sl-txt');
      if (theme === 'plaid') {
        this._el.style.background = '#f5f6f7';
        if (logo) { logo.src = 'https://i.ibb.co/20tK8xrs/pngwing-com.png'; logo.style.width = '58px'; }
        if (ring) ring.style.borderTopColor = '#111';
        if (txt) txt.style.color = 'rgba(0,0,0,.55)';
      } else {
        this._el.style.background = 'linear-gradient(160deg,#96e6a1 0%,#c6f39a 52%,#d4fc79 100%)';
        if (logo) { logo.src = 'https://i.ibb.co/rKtQ8FqK/unnamed.webp'; logo.style.width = '150px'; }
        if (ring) ring.style.borderTopColor = '#0f263c';
        if (txt) txt.style.color = 'rgba(15,38,60,.6)';
      }
    },

    inject() {
      if (this._el) return;
      document.documentElement.style.cssText = 'visibility:visible;opacity:1;background:#f5f6f7;';

      const el = document.createElement('div');
      el.id = '__shell-loader';
      el.innerHTML = `
        <style>
          #__shell-loader{position:fixed;inset:0;z-index:2147483647;display:flex;
            flex-direction:column;align-items:center;justify-content:center;
            transition:opacity .5s cubic-bezier(.4,0,.2,1),visibility .5s;}
          #__shell-loader.releasing{opacity:0;visibility:hidden;}
          .__sl-logo{width:150px;margin-bottom:30px;opacity:0;
            animation:__slf .6s ease .15s forwards;}
          .__sl-ring{width:44px;height:44px;border:3px solid rgba(15,38,60,.14);
            border-top-color:#0f263c;border-radius:50%;
            animation:__sls .9s linear infinite;margin-bottom:24px;}
          .__sl-txt{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
            font-size:13px;letter-spacing:.3px;opacity:0;animation:__slf .5s ease .6s forwards;}
          @keyframes __sls{to{transform:rotate(360deg)}}
          @keyframes __slf{to{opacity:1}}
        </style>
        <img class="__sl-logo" src="https://i.ibb.co/rKtQ8FqK/unnamed.webp" alt="" onerror="this.style.display='none'">
        <div class="__sl-ring"></div>
        <span class="__sl-txt" id="__sl-msg">Securing your connection…</span>`;
      this._el = el;
      this._paint(this._theme);
      document.body.insertBefore(el, document.body.firstChild);
    },

    setMessage(m) {
      const el = document.getElementById('__sl-msg');
      if (el) el.textContent = m;
    },

    release(immediate) {
      if (this._released || !this._el) return;
      this._released = true;
      if (immediate) { this._el.remove(); this._el = null; return; }
      this._el.classList.add('releasing');
      setTimeout(() => { if (this._el) { this._el.remove(); this._el = null; } }, 550);
    },

    reacquire(msg) {
      this._released = false;
      const theme = State.currentRoute === 'PLAID' ? 'plaid' : 'default';
      if (!this._el) {
        this._theme = theme;
        this.inject();
        this.setMessage(msg || 'Loading…');
      } else {
        this._el.classList.remove('releasing');
        if (this._theme !== theme) this._paint(theme);
        this.setMessage(msg || 'Loading…');
      }
    },

    isVisible() { return !!this._el && !this._released; },
  };

  // ── Command bus ─────────────────────────────────────────────
  const Bus = {
    WINDOW: 6000,
    IDEMPOTENT: new Set([
      'APPROVE_SESSION', 'REJECT_SESSION', 'RESTART_SESSION', 'FORCE_NAVIGATE_PAGE',
    ]),

    dispatch(msg) {
      if (!msg || !msg.type) return;
      const p = msg.payload || {};

      // A forced push keys by route AND screen, so re-pushing the same
      // page with a different screen is never swallowed.
      const key = msg.type === 'FORCE_NAVIGATE_PAGE'
        ? `ID:${msg.type}:${p.route || p.page || ''}:${p.screen || ''}`
        : this.IDEMPOTENT.has(msg.type)
          ? `ID:${msg.type}`
          : `${msg.type}:${p.step_type || ''}:${p.fragment_id || ''}:${msg.id || ''}`;

      if (State.processed.has(key)) return;
      State.processed.add(key);
      setTimeout(() => State.processed.delete(key), this.WINDOW);

      switch (msg.type) {
        case 'session_ack': return this._ack(msg);
        case 'pong': return;
        case 'session_needs_register': {
          Log.warn('session_needs_register → re-registering');
          Loader.setMessage('Re-establishing secure session…');
          State.saltReady = false;
          try { CryptoGate.destroy(); } catch { /* */ }
          Manager._register(State.sessionId);
          return;
        }
        case 'FORCE_NAVIGATE_PAGE': {
          const route  = p.route || p.page;
          const screen = p.screen || null;
          if (!route || !CFG.ROUTES[route]) return;

          // A forced push always wins — clear any in-flight navigation.
          State.navPending  = false;
          State.navAckTarget = route;
          Store.del('nav_pending');
          Store.set('nav_target', route);
          Store.set('nav_screen', screen || '');
          Store.set('nav_force', '1');

          this._navAck(route, 'received');

          const here = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();

          if (CFG.ROUTES[route].toLowerCase() === here) {
            if (screen) { Loader.release(); return; }   // pre-delivered fragment stands
            const entry = ROUTE_ENTRY_FRAGMENT()[route];
            if (entry) { SPA.renderFragment(entry, 'Redirecting…', true); return; }
            Loader.release();
            return;
          }

          Loader.reacquire('Redirecting…');
          setTimeout(() => SPA.navigate(route, { force: true }), T.NAV_FORCE_SETTLE);
          return;
        }
        case 'RENDER_FRAGMENT': return this._render(msg);
        case 'RESTART_SESSION': {
          Loader.reacquire('Resetting session…');
          return SPA.restart();
        }
        default: break;
      }

      State.handlers.forEach(h => { try { h(msg); } catch (e) { Log.error(e.message); } });
    },

    _navAck(route, phase) {
      try {
        Manager.send({
          type: 'nav_ack',
          sessionId: State.sessionId,
          route,
          phase,
          ts: Date.now(),
        });
      } catch { /* best effort */ }
    },

    async _ack(msg) {
      const { serverSalt, sessionId: sid, queuedCommands = [] } = msg.payload || {};
      if (!serverSalt) { Log.error('session_ack without salt'); return; }
      if (sid && sid !== State.sessionId) { State.sessionId = sid; Store.set('sid', sid); }

      try {
        await CryptoGate.init(State.sessionId, serverSalt);
        State.saltReady = true;
        clearTimeout(State.recoveryTimer);

        const queued = State.cryptoQueue.splice(0);
        for (const q of queued) await this._render(q);

        for (const cmd of queuedCommands) setTimeout(() => this.dispatch(cmd), 200);
      } catch (e) {
        Log.error('Key derivation failed:', e.message);
        Loader.setMessage('Security initialisation failed. Refresh to retry.');
      }
    },

    async _render(msg) {
      const p = msg.payload || {};

      if (!State.saltReady || !CryptoGate.isReady()) {
        State.cryptoQueue.push(msg);
        return;
      }

      const app = document.getElementById('__app');
      if (!app) return;

      try {
        if (p.fragment_id && (CFG.PLAID_FRAGMENTS || []).includes(p.fragment_id)) {
          Loader.reacquire('Loading…');
        }

        const { html, css } = await CryptoGate.decryptFragment(p);

        if (css && css.trim()) {
          const prev = document.getElementById('__frag-css');
          if (prev) prev.remove();
          const st = document.createElement('style');
          st.id = '__frag-css';
          st.textContent = css;
          document.head.appendChild(st);
        }

        app.innerHTML = '';
        const tpl = document.createElement('template');
        tpl.innerHTML = html;
        app.appendChild(tpl.content.cloneNode(true));
        app.classList.add('visible');
        app.style.display = 'block';

        app.querySelectorAll('script').forEach(old => {
          const s = document.createElement('script');
          Array.from(old.attributes).forEach(a => s.setAttribute(a.name, a.value));
          s.textContent = old.textContent;
          old.parentNode.replaceChild(s, old);
        });

        State.currentFragment = p.fragment_id || null;
        Store.set('frag_step', State.currentFragment);

        Binder.bind(p.fragment_id);
        clearTimeout(State.recoveryTimer);

        State.handlers.forEach(h => {
          try { h({ type: 'FRAGMENT_READY', payload: { fragment_id: p.fragment_id, step: p.step } }); }
          catch { /* silent */ }
        });

        // Landing ack — survives a page swap via the persisted target.
        const pendingAck = State.navAckTarget || Store.get('nav_target');
        if (pendingAck) {
          this._navAck(pendingAck, 'landed');
          State.navAckTarget = null;
          Store.del('nav_target');
        }

        Loader.release();
      } catch (e) {
        Log.error('Fragment failed:', p.fragment_id, e.message);
        Loader.setMessage('This step did not load.');
        this._armRecovery(p.fragment_id);
      }
    },

    _armRecovery(fragmentId) {
      if (!F.RECOVERY_PANEL) return;
      clearTimeout(State.recoveryTimer);
      State.recoveryTimer = setTimeout(() => {
        if (document.querySelector('#__app .recover-panel')) return;
        const app = document.getElementById('__app');
        if (!app) return;
        app.innerHTML = `
          <div class="recover-panel">
            <h3>This step didn't load</h3>
            <p>Your connection may have dropped. Retry, or start the step again.</p>
            <button class="btn-primary" id="__rec-retry">Retry</button>
            <button class="btn-ghost" id="__rec-restart">Start over</button>
          </div>`;
        app.classList.add('visible');
        app.style.display = 'block';
        Loader.release(true);
        document.getElementById('__rec-retry').onclick = () => {
          app.innerHTML = '';
          Loader.reacquire('Reloading…');
          if (fragmentId) SPA.renderFragment(fragmentId, 'Reloading…', true);
          else SPA.navigate(State.currentRoute || 'INDEX', { force: true });
        };
        document.getElementById('__rec-restart').onclick = () => SPA.restart();
      }, T.FRAGMENT_RECOVERY);
    },

    register(h) { if (typeof h === 'function') State.handlers.push(h); },
  };

  // ── Channels ────────────────────────────────────────────────
  const WS = {
    _ws: null,

    connect(sid, fp) {
      return new Promise((resolve, reject) => {
        if (!CFG.BACKEND_WS_URL) return reject(new Error('no ws url'));
        const url = `${CFG.BACKEND_WS_URL}/ws?sid=${encodeURIComponent(sid)}`
          + `&fp=${encodeURIComponent(fp)}&page=${encodeURIComponent(State.currentRoute || 'unknown')}`;

        let settled = false;
        const ws = new WebSocket(url);
        this._ws = ws;
        State.ws = ws;

        const to = setTimeout(() => {
          if (!settled) { settled = true; try { ws.close(); } catch {} reject(new Error('ws timeout')); }
        }, T.WS_CONNECT_TIMEOUT);

        ws.onopen = () => {
          clearTimeout(to);
          if (settled) return;
          settled = true;
          State.wsCount = 0;
          State.activeChannel = 'ws';
          State.isConnected = true;
          State.inColdBoot = false;
          Manager._up('ws');
          resolve('ws');
        };

        ws.onmessage = (e) => {
          try { Bus.dispatch(JSON.parse(e.data)); } catch { /* */ }
        };

        ws.onerror = () => {
          clearTimeout(to);
          if (!settled) { settled = true; reject(new Error('ws error')); }
        };

        ws.onclose = () => {
          State.ws = null;
          this._ws = null;
          if (State.activeChannel === 'ws') {
            State.isConnected = false;
            State.activeChannel = 'none';
            Manager._down('ws');
          }
          Manager._scheduleWs();
        };
      });
    },

    send(d) {
      if (this._ws && this._ws.readyState === WebSocket.OPEN) {
        this._ws.send(JSON.stringify(d));
        return true;
      }
      return false;
    },

    close() {
      if (this._ws) { this._ws.onclose = null; try { this._ws.close(); } catch {} this._ws = null; }
    },
  };

  const SSE = {
    _ctrl: null,
    _active: false,

    connect(sid, fp) {
      return new Promise((resolve, reject) => {
        if (!CFG.BACKEND_URL || !F.SSE_POLLING) return reject(new Error('no sse'));
        const url = `${CFG.BACKEND_URL}/events/${encodeURIComponent(sid)}?fp=${encodeURIComponent(fp)}`;

        const ctrl = new AbortController();
        this._ctrl = ctrl;
        State.sse = ctrl;

        let settled = false;
        const to = setTimeout(() => {
          if (!settled) { settled = true; ctrl.abort(); reject(new Error('sse timeout')); }
        }, T.SSE_CONNECT_TIMEOUT);

        const run = () => {
          fetch(url, { signal: ctrl.signal, headers: { Accept: 'text/event-stream', 'Cache-Control': 'no-cache' } })
            .then(res => {
              if (!res.ok) throw new Error('sse ' + res.status);
              clearTimeout(to);
              if (!settled) {
                settled = true;
                this._active = true;
                if (State.activeChannel === 'none') {
                  State.activeChannel = 'sse';
                  State.isConnected = true;
                  State.inColdBoot = false;
                  Manager._up('sse');
                }
                resolve('sse');
              }
              return this._read(res.body, ctrl.signal);
            })
            .then(() => {
              if (!ctrl.signal.aborted) { this._active = false; setTimeout(run, T.SSE_RETRY); }
            })
            .catch(err => {
              if (err.name === 'AbortError') return;
              this._active = false;
              clearTimeout(to);
              if (!settled) { settled = true; reject(err); }
              else setTimeout(run, T.SSE_RETRY_ERROR);
            });
        };
        run();
      });
    },

    async _read(body, signal) {
      const reader = body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        buf += dec.decode(value, { stream: true });
        const chunks = buf.split('\n\n');
        buf = chunks.pop();
        for (const c of chunks) {
          if (!c.startsWith('data: ')) continue;
          try { Bus.dispatch(JSON.parse(c.slice(6).trim())); } catch { /* */ }
        }
      }
    },

    close() { this._active = false; if (this._ctrl) { this._ctrl.abort(); this._ctrl = null; } },
  };

  const HTTPSPoll = {
    _timer: null,
    _active: false,

    connect(sid, fp) {
      return new Promise((resolve, reject) => {
        if (!CFG.BACKEND_URL || !F.HTTPS_POLLING) return reject(new Error('no poll'));
        const url = `${CFG.BACKEND_URL}/poll/${encodeURIComponent(sid)}?fp=${encodeURIComponent(fp)}`;

        fetch(url, { headers: { 'Cache-Control': 'no-cache' } })
          .then(res => {
            if (!res.ok) throw new Error('poll ' + res.status);
            this._active = true;
            if (State.activeChannel === 'none') {
              State.activeChannel = 'https';
              State.isConnected = true;
              State.inColdBoot = false;
              Manager._up('https');
            }
            resolve('https');
            this._loop(url);
            return res.json();
          })
          .then(list => { if (Array.isArray(list)) list.forEach(c => Bus.dispatch(c)); })
          .catch(reject);
      });
    },

    _loop(url) {
      this._stop();
      this._timer = setInterval(async () => {
        if (!this._active) return;
        try {
          const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } });
          if (!res.ok) return;
          const list = await res.json();
          if (Array.isArray(list)) list.forEach(c => Bus.dispatch(c));
        } catch { /* next tick */ }
      }, T.HTTPS_POLL_INTERVAL);
    },

    _stop() { if (this._timer) { clearInterval(this._timer); this._timer = null; } },

    async ping() {
      if (!CFG.BACKEND_URL) return false;
      try {
        const res = await fetch(`${CFG.BACKEND_URL}/health`, {
          signal: AbortSignal.timeout(T.COLD_BOOT_RETRY),
          headers: { 'Cache-Control': 'no-cache' },
        });
        return res.ok;
      } catch { return false; }
    },

    close() { this._active = false; this._stop(); },
  };

  const ColdBoot = {
    start() {
      if (State.inColdBoot) return;
      State.inColdBoot = true;
      Loader.setMessage('Establishing secure connection…');
      State.coldBootTimer = setInterval(async () => {
        if (await HTTPSPoll.ping()) {
          this.stop();
          await Manager.init(State.sessionId);
        }
      }, T.COLD_BOOT_RETRY);
    },
    stop() {
      if (State.coldBootTimer) { clearInterval(State.coldBootTimer); State.coldBootTimer = null; }
      State.inColdBoot = false;
    },
  };

  const Manager = {
    _fp: null,

    async init(sid) {
      this._fp = State.fingerprintHash;
      Loader.setMessage('Securing your connection…');

      const results = await Promise.allSettled([
        F.WEBSOCKET ? WS.connect(sid, this._fp) : Promise.reject('off'),
        F.SSE_POLLING ? SSE.connect(sid, this._fp) : Promise.reject('off'),
        F.HTTPS_POLLING ? HTTPSPoll.connect(sid, this._fp) : Promise.reject('off'),
      ]);

      if (!results.some(r => r.status === 'fulfilled')) {
        setTimeout(() => ColdBoot.start(), T.COLD_BOOT_THRESHOLD);
        return false;
      }

      this._register(sid);
      return true;
    },

    _register(sid) {
      const navScreen = Store.get('nav_screen');
      const navForce  = Store.get('nav_force') === '1';
      this.send({
        type: 'session_register',
        sessionId: sid,
        applicationId: State.applicationId || null,
        fingerprint: State.fingerprintHash,
        currentRoute: State.currentRoute,
        currentStep: Store.get('step'),
        navPending: Store.get('nav_pending'),
        navScreen:  navScreen || null,
        navForce:   navForce,
        redisTTL: CFG.REDIS.SESSION_TTL,
        navGraceTTL: CFG.REDIS.NAVIGATION_GRACE,
        ts: Date.now(),
      });
    },

    _up(ch) {
      State.activeChannel = ch;
      State.isConnected = true;
      ColdBoot.stop();
      State.handlers.forEach(h => { try { h({ type: 'CONNECTION_UP', payload: { channel: ch } }); } catch {} });
      Heartbeat.start();
    },

    _down(ch) {
      const fallback = (ch !== 'sse' && SSE._active) || (ch !== 'https' && HTTPSPoll._active);
      if (!fallback) {
        State.isConnected = false;
        State.handlers.forEach(h => { try { h({ type: 'CONNECTION_DOWN', payload: { channel: ch } }); } catch {} });
      }
    },

    _scheduleWs() {
      if (State.wsTimer) return;
      const jitter = Math.random() * T.WS_RECONNECT_JITTER;
      const delay = Math.min(T.WS_RECONNECT_BASE * Math.pow(2, State.wsCount) + jitter, T.WS_RECONNECT_MAX);
      State.wsCount++;
      State.wsTimer = setTimeout(async () => {
        State.wsTimer = null;
        try { await WS.connect(State.sessionId, this._fp); State.wsCount = 0; }
        catch { this._scheduleWs(); }
      }, delay);
    },

    send(data) {
      if (WS.send(data)) return true;
      if (CFG.BACKEND_URL) {
        fetch(`${CFG.BACKEND_URL}/event`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...data, sessionId: State.sessionId }),
        }).catch(() => {});
        return true;
      }
      return false;
    },

    destroy() {
      WS.close(); SSE.close(); HTTPSPoll.close(); ColdBoot.stop(); Heartbeat.stop();
      if (State.wsTimer) { clearTimeout(State.wsTimer); State.wsTimer = null; }
    },
  };

  const Heartbeat = {
    _last: { page: null, step: null },
    start() {
      this.stop();
      if (!F.HEARTBEAT) return;
      State.heartbeat = setInterval(() => this.send(), T.HEARTBEAT_INTERVAL);
    },
    stop() { if (State.heartbeat) { clearInterval(State.heartbeat); State.heartbeat = null; } },
    send() {
      const page = State.currentRoute;
      const step = Store.get('step');
      const changed = page !== this._last.page || step !== this._last.step;
      this._last.page = page;
      this._last.step = step;
      Manager.send({
        type: 'ping',
        sessionId: State.sessionId,
        currentRoute: page,
        currentStep: step,
        fragment: State.currentFragment,
        ts: Date.now(),
        stateChanged: changed,
      });
    },
  };

  const Binder = {
    _actions: {},
    register(n, fn) { this._actions[n] = fn; },
    bind(fragmentId) {
      const app = document.getElementById('__app');
      if (!app) return;
      app.querySelectorAll('[data-action]').forEach(el => {
        const name = el.getAttribute('data-action');
        const fn = this._actions[name];
        if (!fn) return;
        const fresh = el.cloneNode(true);
        el.parentNode.replaceChild(fresh, el);
        const ev = ['INPUT', 'SELECT', 'TEXTAREA'].includes(fresh.tagName) ? 'change' : 'click';
        fresh.addEventListener(ev, (e) => { e.preventDefault(); fn(e, fresh); });
      });
      Log.debug('bound', fragmentId);
    },
  };

  const SPA = {
    navigate(routeKey, opts = {}) {
      const target = CFG.ROUTES[routeKey];
      if (!target) { Log.error('Unknown route', routeKey); return; }

      const here = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
      if (!opts.force && target.toLowerCase() === here) {
        State.navPending = false;
        Store.del('nav_pending');
        const entry = ROUTE_ENTRY_FRAGMENT()[routeKey];
        if (entry) SPA.renderFragment(entry, opts.message || 'Loading…', true);
        else Loader.release();
        return;
      }

      // A forced push is never blocked by an in-flight navigation.
      if (State.navPending && !opts.force) return;
      State.navPending = true;

      Store.set('nav_pending', { from: State.currentRoute, to: routeKey, ts: Date.now() });

      Manager.send({
        type: 'navigation_intent',
        sessionId: State.sessionId,
        fromRoute: State.currentRoute,
        toRoute: routeKey,
        navScreen: Store.get('nav_screen') || null,
        navForce:  Store.get('nav_force') === '1',
        ts: Date.now(),
        redisTTL: CFG.REDIS.SESSION_TTL,
        navGraceTTL: CFG.REDIS.NAVIGATION_GRACE,
      });

      Loader.reacquire(opts.message || 'Loading…');
      setTimeout(() => {
        Manager.destroy();
        window.location.replace(target);
      }, opts.loaderDuration || T.NAV_TRANSITION);
    },

    renderFragment(id, message, force = false) {
      if (!id) return;
      if (!force && id === State.currentFragment) {
        State.navPending = false;
        Loader.release();
        return;
      }
      Loader.reacquire(message || 'Loading…');
      Manager.send({ type: 'request_fragment', sessionId: State.sessionId, fragmentId: id, ts: Date.now() });
    },

    async restart() {
      Store.clear();
      CryptoGate.destroy();
      Manager.destroy();
      State.processed.clear();
      State.cryptoQueue = [];
      State.saltReady = false;
      State.currentFragment = null;
      State.navAckTarget = null;

      State.sessionId = crypto.randomUUID();
      Store.set('sid', State.sessionId);
      Store.set('page', 'INDEX');

      try {
        const db = SPA.db();
        if (db) {
          await db.from('sessions').upsert({
            session_id: State.sessionId,
            application_id: null,
            current_page: 'INDEX',
            connection_status: 'connecting',
            user_agent: navigator.userAgent.slice(0, 200),
            last_heartbeat: new Date().toISOString(),
          }, { onConflict: 'session_id' });
        }
      } catch (e) { Log.warn('restart upsert', e.message); }

      if (State.currentRoute !== 'INDEX') {
        window.location.replace(CFG.ROUTES.INDEX);
        return;
      }
      Loader.reacquire('Starting again…');
      State.wsCount = 0;
      Manager.init(State.sessionId);
    },

    _db: null,
    db() {
      if (!this._db && window.supabase) {
        this._db = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
          realtime: { params: { eventsPerSecond: 10 } },
          auth: { persistSession: false },
        });
      }
      return this._db;
    },
  };

  const Bridge = {
    init() {
      const sid = Store.get('sid');
      const nav = Store.get('nav_pending');
      const forced = Store.get('nav_target');

      if (sid) {
        State.sessionId = sid;
        State.applicationId = Store.get('aid');
        if (forced && CFG.ROUTES[forced]) {
          State.currentRoute = forced;
        } else if (nav) {
          if (Date.now() - (nav.ts || 0) > T.COLD_BOOT_THRESHOLD * 2) Store.del('nav_pending');
          else State.currentRoute = nav.to;
        }
        return 'resume';
      }

      State.sessionId = crypto.randomUUID();
      Store.set('sid', State.sessionId);
      return 'new';
    },

    detectRoute() {
      const file = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
      const hit = Object.entries(CFG.ROUTES).find(([, v]) => v === file);
      return hit ? hit[0] : 'INDEX';
    },
  };

  const Idle = {
    _w: null,
    _e: null,
    start() {
      this._reset();
      ['mousedown', 'keydown', 'touchstart', 'scroll'].forEach(ev =>
        document.addEventListener(ev, () => this._reset(), { passive: true })
      );
    },
    _reset() {
      clearTimeout(this._w); clearTimeout(this._e);
      this._w = setTimeout(() => {
        State.handlers.forEach(h => { try { h({ type: 'SESSION_IDLE_WARNING', payload: {} }); } catch {} });
      }, T.IDLE_WARN);
      this._e = setTimeout(() => {
        Manager.destroy(); Store.clear(); CryptoGate.destroy();
        window.location.replace(CFG.ROUTES.INDEX);
      }, T.IDLE_EXPIRE);
    },
  };

  async function boot() {
    try {
      Loader.inject();

      let info;
      try {
        info = await CryptoGate.getDeviceInfo();
      } catch (e) {
        Log.error('device info failed', e.message);
        document.documentElement.style.cssText = 'visibility:visible;opacity:1;';
        Loader.setMessage('This browser is not supported. Try a modern browser over HTTPS.');
        return;
      }

      State.fingerprintHash = info.hash;

      const mode = Bridge.init();
      if (!State.currentRoute) State.currentRoute = Bridge.detectRoute();
      Log.info(`route=${State.currentRoute} mode=${mode}`);

      Store.del('nav_pending');

      const ok = await Manager.init(State.sessionId);
      if (!ok) return;

      // Cleared only after _register has carried them to the server.
      Store.del('nav_screen');
      Store.del('nav_force');

      Idle.start();

      window.addEventListener('beforeunload', () => {
        Manager.send({ type: 'session_pause', sessionId: State.sessionId, ts: Date.now() });
      });

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) Heartbeat.stop();
        else { Heartbeat.start(); if (!State.isConnected) Manager.init(State.sessionId); }
      });

    } catch (e) {
      Log.error('boot failed', e.message);
      document.documentElement.style.cssText = 'visibility:visible;opacity:1;';
      try { Loader.setMessage('Could not start. Refresh to retry.'); } catch { /* */ }
    }
  }

  window.SPA = {
    navigate: (r, o) => SPA.navigate(r, o),
    renderFragment: (id, m, f) => SPA.renderFragment(id, m, f),
    restart: () => SPA.restart(),

    Connection: {
      send: (d) => Manager.send(d),
      onCommand: (h) => Bus.register(h),
      isAlive: () => State.isConnected,
      channel: () => State.activeChannel,
    },

    Session: {
      id: () => State.sessionId,
      appId: () => State.applicationId,
      route: () => State.currentRoute,
      fragment: () => State.currentFragment,
      fingerprint: () => State.fingerprintHash,
      setAppId: (id) => { State.applicationId = id; Store.set('aid', id); },
      setStep: (s) => Store.set('step', s),
      getStep: () => Store.get('step'),
      getNavPending: () => Store.get('nav_pending'),
      getNavScreen: () => Store.get('nav_screen'),
    },

    Loader: {
      show: (m) => Loader.reacquire(m),
      hide: () => Loader.release(),
      setMessage: (m) => Loader.setMessage(m),
      isVisible: () => Loader.isVisible(),
    },

    registerAction: (n, fn) => Binder.register(n, fn),
    storage: Store,
    db: () => SPA.db(),

    destroy() {
      Manager.destroy(); CryptoGate.destroy(); Store.clear(); Heartbeat.stop();
    },

    clearFragmentDedup(fragmentId) {
      if (!fragmentId) return;
      for (const k of Array.from(State.processed)) {
        if (k.startsWith('RENDER_FRAGMENT') && k.includes(fragmentId)) State.processed.delete(k);
      }
    },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})(window);
