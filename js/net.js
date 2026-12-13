// 通信レイヤー。firebase-config.js があれば Firebase、無ければ同じブラウザのタブ間だけで動くローカルテストモード。
const ROOT = 'sprintShout/';
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

export async function createNet() {
  let cfg = null;
  try { cfg = (await import('../firebase-config.js')).firebaseConfig; } catch (e) { cfg = null; }
  if (cfg && cfg.apiKey) return firebaseNet(cfg);
  return localNet();
}

async function firebaseNet(cfg) {
  const [{ initializeApp }, A, D] = await Promise.all([
    import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-database.js'),
  ]);
  const app = initializeApp(cfg);
  const auth = A.getAuth(app);
  await A.signInAnonymously(auth);
  const db = D.getDatabase(app);
  let offset = 0;
  D.onValue(D.ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  const r = p => D.ref(db, ROOT + p);
  return {
    mode: 'firebase',
    uid: auth.currentUser.uid,
    SERVER_TS: D.serverTimestamp(),
    serverNow: () => Date.now() + offset,
    get: async p => (await D.get(r(p))).val(),
    set: (p, v) => D.set(r(p), v),
    update: (p, v) => D.update(r(p), v),
    remove: p => D.remove(r(p)),
    push: (p, v) => D.push(r(p), v),
    on: (p, cb) => D.onValue(r(p), s => cb(s.val())),
    onDisconnectUpdate: (p, v) => D.onDisconnect(r(p)).update(v),
    onDisconnectRemove: p => D.onDisconnect(r(p)).remove(),
    cancelDisconnect: p => D.onDisconnect(r(p)).cancel(),
  };
}

// ---------- ローカルテストモード(タブを複数開くと対戦テストできます) ----------
function localNet() {
  const KEY = 'sprintShoutLocalDB';
  const SV = { '.sv': 'timestamp' };
  const ch = new BroadcastChannel('sprintShoutLocal');
  let uid = sessionStorage.getItem('ssLocalUid');
  if (!uid) { uid = 'L' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('ssLocalUid', uid); }
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const parts = p => p.split('/').filter(Boolean);
  const getAt = (o, ps) => ps.reduce((a, k) => (a == null ? undefined : a[k]), o);
  const resolve = v => {
    if (v && typeof v === 'object') {
      if (v['.sv'] === 'timestamp') return Date.now();
      const o = Array.isArray(v) ? [] : {};
      for (const k in v) o[k] = resolve(v[k]);
      return o;
    }
    return v;
  };
  const setAt = (o, ps, v) => {
    if (!ps.length) return v == null ? {} : v;
    let cur = o;
    for (let i = 0; i < ps.length - 1; i++) {
      if (cur[ps[i]] == null || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {};
      cur = cur[ps[i]];
    }
    if (v == null) delete cur[ps.at(-1)]; else cur[ps.at(-1)] = v;
    return o;
  };
  const listeners = new Set();
  const notify = () => {
    const db = load();
    for (const l of listeners) {
      const v = getAt(db, parts(l.p));
      const j = JSON.stringify(v ?? null);
      if (j !== l.last) { l.last = j; l.cb(v == null ? null : JSON.parse(j)); }
    }
  };
  ch.onmessage = notify;
  window.addEventListener('storage', e => { if (e.key === KEY) notify(); });
  const write = (fn) => { const db = load(); const n = fn(db); localStorage.setItem(KEY, JSON.stringify(n)); ch.postMessage(1); setTimeout(notify, 0); return Promise.resolve(); };
  const disc = new Map();
  window.addEventListener('pagehide', () => { for (const f of disc.values()) f(); });
  const api = {
    mode: 'local',
    uid,
    SERVER_TS: SV,
    serverNow: () => Date.now(),
    get: async p => { const v = getAt(load(), parts(ROOT + p)); return v == null ? null : JSON.parse(JSON.stringify(v)); },
    set: (p, v) => write(db => setAt(db, parts(ROOT + p), resolve(v))),
    update: (p, obj) => write(db => { for (const k in obj) setAt(db, parts(ROOT + p + '/' + k), resolve(obj[k])); return db; }),
    remove: p => write(db => setAt(db, parts(ROOT + p), null)),
    push: (p, v) => { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); return write(db => setAt(db, parts(ROOT + p + '/' + id), resolve(v))); },
    on: (p, cb) => { const l = { p: ROOT + p, cb, last: undefined }; listeners.add(l); setTimeout(notify, 0); return () => listeners.delete(l); },
    onDisconnectUpdate: (p, v) => { disc.set(p, () => api.update(p, v)); },
    onDisconnectRemove: p => { disc.set(p, () => api.remove(p)); },
    cancelDisconnect: p => { disc.delete(p); },
  };
  return api;
}
