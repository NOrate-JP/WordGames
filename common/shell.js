// 全ゲーム共通の「タイトル → 部屋作成/参加 → ロビー」と部屋の同期
// 各ゲームは game オブジェクトを渡すだけで、部屋・プレイヤー・ホスト判定・設定画面が使えます。
import { createNet } from './net.js';
import * as Dict from './dict.js';

export const AVATARS = ['👶', '🧑‍🎨', '😺', '🦊', '🐸', '🤖', '👻', '🐼', '🦁', '🐙', '🍙', '⭐', '🐧', '🦄', '🍣', '🎩'];
export const BADGE = ['#f3df3c', '#9a6ad8', '#ef7fa6', '#f08a3c', '#4fb6e8', '#7cc35a', '#e0526a', '#5f7be0'];
const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function getProfile() {
  return { name: localStorage.getItem('wgName') || '', avatar: +(localStorage.getItem('wgAvatar') || 0) };
}
export function saveProfile(p) { localStorage.setItem('wgName', p.name); localStorage.setItem('wgAvatar', p.avatar); }

let toastTimer;
export function toast(t, ms = 1800) {
  const el = $('toast'); el.textContent = t; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
export function showLoading(t) { $('loading-text').textContent = t; $('loading').classList.remove('hidden'); }
export function hideLoading() { $('loading').classList.add('hidden'); }

/**
 * game = {
 *   id, title, subtitle, maxPlayers,
 *   settings: [{key,label,type:'select',options:[[値,表示]],default} | {key:'cats',label,type:'cats'}],
 *   dictRange(settings) -> {min,max}   読み込む文字数の範囲
 *   onEnter(ctx)        ゲーム画面の初期化(1回)
 *   onPhase(ctx, state) フェーズ/ラウンドが変わったとき
 *   onRoom(ctx)         部屋のデータが変わるたび(ロビー以外)
 *   onStart(ctx)        ホストが開始を押したとき
 *   hostTick(ctx)       ホストだけ 200ms ごとに呼ばれる
 * }
 */
export async function startShell(game) {
  buildDom(game);
  let unsub = null, lastKey = '', loadedDict = '';
  const ctx = {
    game, net: null, uid: null, code: null, room: null,
    toast, showLoading, hideLoading,
    get settings() { return ctx.room?.settings || defaults(game); },
    players() {
      return Object.entries(ctx.room?.players || {}).map(([id, p]) => ({ id, ...p }))
        .sort((a, b) => (a.joined || 0) - (b.joined || 0));
    },
    hostId() { return ctx.players().filter(p => p.online)[0]?.id; },
    isHost() { return ctx.hostId() === ctx.uid; },
    cats() { return Dict.catList(ctx.settings.cats); },
    path(sub = '') { return `rooms/${game.id}/${ctx.code}` + (sub ? '/' + sub : ''); },
    update(obj) { return ctx.net.update(ctx.path(), obj); },
    toLobby() { return ctx.net.update(ctx.path('state'), { phase: 'lobby' }); },
    leave: () => leaveRoom(),
  };

  showLoading('接続中…');
  try { ctx.net = await createNet(); } catch (e) { hideLoading(); toast('接続に失敗しました'); console.error(e); return; }
  ctx.uid = ctx.net.uid;
  hideLoading();
  try {
    const m = await Dict.loadMeta();
    $('dict-info').textContent = `辞書: SudachiDict ${m.dict} ${m.version}` + (ctx.net.mode === 'local' ? ' / ローカルテストモード(同じブラウザのタブ間のみ)' : '');
  } catch { $('dict-info').textContent = '辞書(dict/)が見つかりません'; }

  setupTitle();
  setupLobby();
  game.onEnter?.(ctx);
  const q = new URLSearchParams(location.search).get('room');
  if (q) $('in-code').value = q;
  setInterval(() => { if (ctx.room && ctx.code && ctx.isHost() && ctx.room.state?.phase !== 'lobby') game.hostTick?.(ctx); }, 200);

  // ---------- タイトル ----------
  function setupTitle() {
    const me = getProfile();
    $('in-name').value = me.name;
    let avatar = me.avatar;
    const pick = $('avatar-pick');
    AVATARS.forEach((a, i) => {
      const b = document.createElement('button');
      b.textContent = a; b.className = i === avatar ? 'sel' : '';
      b.onclick = () => { avatar = i; [...pick.children].forEach((c, j) => c.classList.toggle('sel', j === i)); };
      pick.appendChild(b);
    });
    const save = () => {
      const name = $('in-name').value.trim();
      if (!name) { $('title-msg').textContent = 'なまえを入力してね'; return null; }
      const p = { name, avatar }; saveProfile(p); $('title-msg').textContent = ''; return p;
    };
    $('btn-create').onclick = async () => {
      const p = save(); if (!p) return;
      showLoading('部屋をつくっています…');
      let c;
      for (let t = 0; t < 20; t++) {
        c = String(1000 + Math.floor(Math.random() * 9000));
        if (!(await ctx.net.get(`rooms/${game.id}/${c}/state`))) break;
      }
      await ctx.net.set(`rooms/${game.id}/${c}`, { createdAt: ctx.net.SERVER_TS, settings: defaults(game), state: { phase: 'lobby', round: 0 } });
      await enterRoom(c, p);
    };
    $('btn-join').onclick = async () => {
      const p = save(); if (!p) return;
      const c = $('in-code').value.trim();
      if (!/^\d{4}$/.test(c)) { $('title-msg').textContent = '部屋番号は4桁です'; return; }
      showLoading('部屋に入っています…');
      const r = await ctx.net.get(`rooms/${game.id}/${c}`);
      if (!r || !r.state) { hideLoading(); $('title-msg').textContent = 'その部屋は見つかりません'; return; }
      const n = Object.entries(r.players || {}).filter(([id, x]) => x.online && id !== ctx.uid).length;
      if (n >= game.maxPlayers) { hideLoading(); $('title-msg').textContent = '満員です'; return; }
      await enterRoom(c, p);
    };
  }

  async function enterRoom(c, p) {
    ctx.code = c;
    const old = await ctx.net.get(ctx.path(`players/${ctx.uid}`));
    await ctx.net.set(ctx.path(`players/${ctx.uid}`), {
      name: p.name, avatar: p.avatar, pts: old?.pts || 0, joined: old?.joined || ctx.net.SERVER_TS, online: true,
    });
    ctx.net.onDisconnectUpdate(ctx.path(`players/${ctx.uid}`), { online: false });
    history.replaceState(null, '', `?room=${c}`);
    if (unsub) unsub();
    unsub = ctx.net.on(ctx.path(), v => onRoom(v));
    hideLoading();
  }

  async function leaveRoom() {
    if (!ctx.code) return;
    const base = ctx.path();
    if (unsub) unsub(); unsub = null;
    ctx.net.cancelDisconnect(`${base}/players/${ctx.uid}`);
    await ctx.net.remove(`${base}/players/${ctx.uid}`);
    const r = await ctx.net.get(`${base}/players`);
    if (!r || !Object.values(r).some(p => p.online)) await ctx.net.remove(base);
    ctx.code = null; ctx.room = null; lastKey = '';
    history.replaceState(null, '', location.pathname);
    document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden'));
    show('scr-title');
  }

  // ---------- 部屋の変化 ----------
  async function onRoom(v) {
    ctx.room = v;
    if (!v || !v.players || !v.players[ctx.uid]) {
      if (ctx.code) { toast('部屋から退出しました'); ctx.code = null; }
      show('scr-title'); return;
    }
    document.body.classList.toggle('is-host', ctx.isHost());
    await ensureDict();
    const st = v.state || { phase: 'lobby' };
    const key = st.phase + ':' + st.round;
    if (key !== lastKey) { lastKey = key; if (st.phase !== 'lobby') game.onPhase?.(ctx, st); }
    if (st.phase === 'lobby') { show('scr-lobby'); renderLobby(); }
    else { show('scr-game'); game.onRoom?.(ctx); }
  }

  async function ensureDict() {
    const r = game.dictRange(ctx.settings);
    const k = JSON.stringify([ctx.cats(), r.min, r.max]);
    if (k === loadedDict) return;
    showLoading('辞書を読み込み中…');
    try { await Dict.ensure(ctx.cats(), r.min, r.max); loadedDict = k; }
    catch (e) { toast('辞書の読み込みに失敗しました'); console.error(e); }
    hideLoading();
  }
  ctx.ensureDict = ensureDict;

  // ---------- ロビー ----------
  function setupLobby() {
    const box = $('settings');
    box.innerHTML = game.settings.map(s => {
      if (s.type === 'cats') {
        return `<div class="set-row col"><span>${esc(s.label)}</span><div class="cats">${Dict.CATS.map(c =>
          `<label><input type="checkbox" data-cat="${c}">${Dict.CAT_LABEL[c]}</label>`).join('')}</div></div>`;
      }
      return `<div class="set-row"><span>${esc(s.label)}</span><select data-key="${s.key}">${s.options.map(([v, l]) =>
        `<option value="${v}">${esc(l)}</option>`).join('')}</select></div>`;
    }).join('');
    const upd = () => {
      if (!ctx.isHost()) return;
      const out = {};
      for (const s of game.settings) {
        if (s.type === 'cats') {
          const c = {};
          box.querySelectorAll('[data-cat]').forEach(el => { c[el.dataset.cat] = el.checked; });
          if (!Object.values(c).some(Boolean)) c.common = true;
          out[s.key] = c;
        } else {
          const v = box.querySelector(`[data-key="${s.key}"]`).value;
          out[s.key] = typeof s.default === 'number' ? +v : v;
        }
      }
      ctx.net.set(ctx.path('settings'), out);
    };
    box.querySelectorAll('select,input').forEach(el => el.onchange = upd);
    $('btn-start').onclick = async () => { if (!ctx.isHost()) return; await ensureDict(); game.onStart(ctx); };
    $('btn-leave').onclick = leaveRoom;
    $('btn-copy').onclick = async () => {
      const url = location.origin + location.pathname + '?room=' + ctx.code;
      try { await navigator.clipboard.writeText(url); toast('コピーしました'); } catch { prompt('招待リンク', url); }
    };
  }

  function renderLobby() {
    $('lobby-code').textContent = ctx.code;
    const h = ctx.hostId(), on = ctx.players().filter(p => p.online);
    $('lobby-count').textContent = `${on.length} / ${game.maxPlayers}人`;
    $('lobby-players').innerHTML = on.map(p =>
      `<div class="lp ${p.id === ctx.uid ? 'me' : ''}"><span class="lp-av">${AVATARS[p.avatar] || '🙂'}</span><span class="lp-name">${esc(p.name)}</span>${p.id === h ? '<span class="host">ホスト</span>' : ''}</div>`).join('');
    const s = ctx.settings, box = $('settings');
    for (const d of game.settings) {
      if (d.type === 'cats') box.querySelectorAll('[data-cat]').forEach(el => { el.checked = !!s.cats?.[el.dataset.cat]; });
      else { const el = box.querySelector(`[data-key="${d.key}"]`); if (el) el.value = s[d.key] ?? d.default; }
    }
    box.classList.toggle('readonly', !ctx.isHost());
    $('btn-start').classList.toggle('hidden', !ctx.isHost());
    $('lobby-note').textContent = ctx.isHost()
      ? (ctx.net.mode === 'local' ? 'ローカルテストモード: このページを別タブで開くと対戦テストできます' : '')
      : 'ホストがゲームを開始するのを待っています…';
    if (ctx.isHost()) for (const p of ctx.players()) if (!p.online) ctx.net.remove(ctx.path(`players/${p.id}`));
  }
  return ctx;
}

function defaults(game) {
  const o = {};
  for (const s of game.settings) o[s.key] = s.type === 'cats' ? { ...Dict.DEFAULT_CATS } : s.default;
  return o;
}

function show(id) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id)); }

function buildDom(game) {
  const app = $('app');
  app.insertAdjacentHTML('afterbegin', `
  <section id="scr-title" class="screen active">
    <a class="back-portal" href="../../">‹ ゲーム一覧</a>
    <div class="title-logo">
      <div class="logo-sub">${esc(game.subtitle || '')}</div>
      <div class="logo-main">${game.title.split(' ').map(w => `<span>${esc(w)}</span>`).join('')}</div>
    </div>
    <div class="card form">
      <label>なまえ</label>
      <input id="in-name" maxlength="10" placeholder="なまえを入力">
      <label>アイコン</label>
      <div id="avatar-pick" class="avatar-pick"></div>
      <button id="btn-create" class="btn big yellow">部屋をつくる</button>
      <div class="join-row">
        <input id="in-code" inputmode="numeric" maxlength="4" placeholder="部屋番号(4桁)">
        <button id="btn-join" class="btn pink">入る</button>
      </div>
      <div id="title-msg" class="msg"></div>
    </div>
    <div class="dict-info" id="dict-info"></div>
  </section>
  <section id="scr-lobby" class="screen">
    <div class="lobby-inner">
      <div class="lobby-head">
        <div>${esc(game.title)} ・ 部屋番号</div>
        <div id="lobby-code" class="code">----</div>
        <button id="btn-copy" class="btn small">招待リンクをコピー</button>
      </div>
      <div class="lobby-cols">
        <div>
          <div class="lobby-sub">参加者 <span id="lobby-count"></span></div>
          <div id="lobby-players" class="lobby-players"></div>
        </div>
        <div>
          <div class="lobby-sub">ルール設定</div>
          <div class="card settings" id="settings"></div>
        </div>
      </div>
      <div id="lobby-note" class="msg note"></div>
      <button id="btn-start" class="btn big yellow">ゲーム開始</button>
      <button id="btn-leave" class="btn small gray">退出する</button>
    </div>
  </section>`);
  app.insertAdjacentHTML('beforeend', `
  <div id="loading" class="loading hidden"><div class="spinner"></div><div id="loading-text">読み込み中…</div></div>
  <div id="toast" class="toast"></div>`);
}
