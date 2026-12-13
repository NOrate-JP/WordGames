import { createNet } from './net.js';
import * as Dict from './dict.js';
import { createKeyboard, modChar } from './keyboard.js';

const $ = id => document.getElementById(id);
const AVATARS = ['👶', '🧑‍🎨', '😺', '🦊', '🐸', '🤖', '👻', '🐼', '🦁', '🐙', '🍙', '⭐'];
const BADGE = ['#f3df3c', '#9a6ad8', '#ef7fa6', '#f08a3c', '#4fb6e8', '#7cc35a'];
const MAX_PLAYERS = 6;
const COUNTDOWN_MS = 3600;   // ラウンド開始までのカウントダウン
const GRACE_MS = 800;        // 最初の正解が届いてから他の人の正解を待つ時間(端末の計測時間で順位を決める)
const RESULT_MS = 5200;      // 結果表示の時間
const DEFAULT_SETTINGS = { win: 3, time: 30, min: 3, max: 7, diff: 25, cats: { common: true, proper: true, place: false, person: false } };

let net, uid, code = null, room = null, unsub = null;
let loaded = '';             // 読み込み済み辞書のキー
let me = { name: localStorage.getItem('ssName') || '', avatar: +(localStorage.getItem('ssAvatar') || 0) };

// ---------- 起動 ----------
init();
async function init() {
  showLoading('接続中…');
  try { net = await createNet(); } catch (e) { hideLoading(); toast('接続に失敗しました'); console.error(e); return; }
  uid = net.uid;
  hideLoading();
  try {
    const m = await Dict.loadMeta();
    $('dict-info').textContent = `辞書: SudachiDict ${m.dict} ${m.version}` + (net.mode === 'local' ? ' / ローカルテストモード(タブ間のみ)' : '');
  } catch { $('dict-info').textContent = '辞書(dict/)が見つかりません'; }
  setupTitle();
  setupLobby();
  setupGame();
  const q = new URLSearchParams(location.search).get('room');
  if (q) $('in-code').value = q;
  setInterval(hostTick, 200);
  requestAnimationFrame(frame);
}

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
}
function showLoading(t) { $('loading-text').textContent = t; $('loading').classList.remove('hidden'); }
function hideLoading() { $('loading').classList.add('hidden'); }
let toastTimer;
function toast(t, ms = 1800) {
  const el = $('toast'); el.textContent = t; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- タイトル ----------
function setupTitle() {
  $('in-name').value = me.name;
  const pick = $('avatar-pick');
  AVATARS.forEach((a, i) => {
    const b = document.createElement('button');
    b.textContent = a; b.className = i === me.avatar ? 'sel' : '';
    b.onclick = () => { me.avatar = i; [...pick.children].forEach((c, j) => c.classList.toggle('sel', j === i)); };
    pick.appendChild(b);
  });
  $('btn-create').onclick = async () => {
    if (!saveMe()) return;
    showLoading('部屋をつくっています…');
    let c;
    for (let t = 0; t < 20; t++) {
      c = String(1000 + Math.floor(Math.random() * 9000));
      if (!(await net.get(`rooms/${c}/state`))) break;
    }
    await net.set(`rooms/${c}`, {
      createdAt: net.SERVER_TS,
      settings: DEFAULT_SETTINGS,
      state: { phase: 'lobby', round: 0 },
    });
    await enterRoom(c);
  };
  $('btn-join').onclick = async () => {
    if (!saveMe()) return;
    const c = $('in-code').value.trim();
    if (!/^\d{4}$/.test(c)) return msg('title-msg', '部屋番号は4桁です');
    showLoading('部屋に入っています…');
    const r = await net.get(`rooms/${c}`);
    if (!r || !r.state) { hideLoading(); return msg('title-msg', 'その部屋は見つかりません'); }
    const ps = Object.entries(r.players || {}).filter(([id, p]) => p.online && id !== uid);
    if (ps.length >= MAX_PLAYERS) { hideLoading(); return msg('title-msg', '満員です'); }
    await enterRoom(c);
  };
}
function msg(id, t) { $(id).textContent = t; }
function saveMe() {
  me.name = $('in-name').value.trim();
  if (!me.name) { msg('title-msg', 'なまえを入力してね'); return false; }
  localStorage.setItem('ssName', me.name); localStorage.setItem('ssAvatar', me.avatar);
  msg('title-msg', '');
  return true;
}

async function enterRoom(c) {
  code = c;
  const old = await net.get(`rooms/${c}/players/${uid}`);
  await net.set(`rooms/${c}/players/${uid}`, {
    name: me.name, avatar: me.avatar, pts: old?.pts || 0, joined: old?.joined || net.SERVER_TS, online: true,
  });
  net.onDisconnectUpdate(`rooms/${c}/players/${uid}`, { online: false });
  history.replaceState(null, '', `?room=${c}`);
  if (unsub) unsub();
  unsub = net.on(`rooms/${c}`, v => onRoom(v));
  hideLoading();
}

async function leaveRoom() {
  if (!code) return;
  const c = code;
  if (unsub) unsub(); unsub = null;
  net.cancelDisconnect(`rooms/${c}/players/${uid}`);
  await net.remove(`rooms/${c}/players/${uid}`);
  const r = await net.get(`rooms/${c}/players`);
  if (!r || !Object.values(r).some(p => p.online)) await net.remove(`rooms/${c}`);
  code = null; room = null;
  history.replaceState(null, '', location.pathname);
  $('menu').classList.add('hidden'); $('final').classList.add('hidden');
  show('scr-title');
}

// ---------- 部屋の状態 ----------
function players() {
  return Object.entries(room?.players || {}).map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => (a.joined || 0) - (b.joined || 0));
}
function hostId() { const on = players().filter(p => p.online); return on[0]?.id; }
function isHost() { return hostId() === uid; }
function cats() { const c = room?.settings?.cats || {}; return Dict.CATS.filter(k => c[k]); }

let lastPhaseKey = '';
async function onRoom(v) {
  room = v;
  if (!v || !v.players || !v.players[uid]) {
    if (code) { toast('部屋から退出しました'); code = null; }
    show('scr-title'); return;
  }
  document.body.classList.toggle('is-host', isHost());
  await ensureDict();
  const st = v.state || { phase: 'lobby' };
  const key = st.phase + ':' + st.round;
  if (key !== lastPhaseKey) { lastPhaseKey = key; onPhaseChange(st); }
  if (st.phase === 'lobby') { show('scr-lobby'); renderLobby(); }
  else { show('scr-game'); renderGame(); }
}

async function ensureDict() {
  const s = room.settings || DEFAULT_SETTINGS;
  const k = JSON.stringify([cats(), s.min, s.max]);
  if (k === loaded) return;
  showLoading('辞書を読み込み中…');
  try { await Dict.ensure(cats(), s.min, s.max); loaded = k; }
  catch (e) { toast('辞書の読み込みに失敗しました'); console.error(e); }
  hideLoading();
}

// ---------- ロビー ----------
function setupLobby() {
  const fill = (id, arr, fmt) => { $(id).innerHTML = arr.map(v => `<option value="${v}">${fmt(v)}</option>`).join(''); };
  fill('set-win', [1, 2, 3, 4, 5, 7, 10], v => v + 'pt 先取');
  fill('set-time', [15, 20, 30, 45, 60, 90], v => v + '秒');
  fill('set-min', [2, 3, 4, 5, 6, 7, 8, 9, 10], v => v + '文字');
  fill('set-max', [2, 3, 4, 5, 6, 7, 8, 9, 10], v => v + '文字');
  const upd = () => {
    if (!isHost()) return;
    let min = +$('set-min').value, max = +$('set-max').value;
    if (min > max) [min, max] = [max, min];
    const c = {};
    document.querySelectorAll('[data-cat]').forEach(el => { c[el.dataset.cat] = el.checked; });
    if (!Object.values(c).some(Boolean)) c.common = true;
    net.set(`rooms/${code}/settings`, { win: +$('set-win').value, time: +$('set-time').value, min, max, diff: +$('set-diff').value, cats: c });
  };
  ['set-win', 'set-time', 'set-min', 'set-max', 'set-diff'].forEach(id => $(id).onchange = upd);
  document.querySelectorAll('[data-cat]').forEach(el => el.onchange = upd);
  $('btn-start').onclick = startGame;
  $('btn-leave').onclick = leaveRoom;
  $('btn-copy').onclick = async () => {
    const url = location.origin + location.pathname + '?room=' + code;
    try { await navigator.clipboard.writeText(url); toast('コピーしました'); } catch { prompt('招待リンク', url); }
  };
}

function renderLobby() {
  $('lobby-code').textContent = code;
  const h = hostId();
  $('lobby-players').innerHTML = players().filter(p => p.online).map((p, i) =>
    `<div class="lp ${p.id === uid ? 'me' : ''}"><span class="avatar" style="width:36px;height:36px;font-size:20px">${AVATARS[p.avatar] || '🙂'}</span>${esc(p.name)}${p.id === h ? '<span class="host">ホスト</span>' : ''}</div>`).join('');
  const s = room.settings || DEFAULT_SETTINGS;
  $('set-win').value = s.win; $('set-time').value = s.time; $('set-min').value = s.min; $('set-max').value = s.max; $('set-diff').value = s.diff;
  document.querySelectorAll('[data-cat]').forEach(el => { el.checked = !!s.cats?.[el.dataset.cat]; });
  $('settings').classList.toggle('readonly', !isHost());
  $('btn-start').classList.toggle('hidden', !isHost());
  $('lobby-note').textContent = isHost() ? (net.mode === 'local' ? 'ローカルテストモード: このページを別タブで開くと対戦テストできます' : '') : 'ホストがゲームを開始するのを待っています…';
  // 抜けた人の掃除(ホストのみ)
  if (isHost()) for (const p of players()) if (!p.online) net.remove(`rooms/${code}/players/${p.id}`);
}

async function startGame() {
  if (!isHost()) return;
  await ensureDict();
  const upd = {};
  for (const p of players()) upd[`players/${p.id}/pts`] = 0;
  upd.shouts = null;
  await net.update(`rooms/${code}`, upd);
  await newRound(1);
}

// ---------- ホストの進行 ----------
let acting = '';
async function newRound(round) {
  const s = room.settings;
  const p = Dict.genPattern({ minLen: s.min, maxLen: s.max, cats: cats(), minCand: s.diff });
  acting = 'play:' + round;
  await net.update(`rooms/${code}`, {
    state: { phase: 'play', round, startAt: net.serverNow() + COUNTDOWN_MS, p, winner: null, sugg: null },
    [`shouts/${round - 1}`]: null,
  });
}

function hostTick() {
  if (!room || !code || !isHost()) return;
  const st = room.state; if (!st) return;
  const key = st.phase + ':' + st.round;
  if (acting === key + ':done') return;
  const now = net.serverNow();
  if (st.phase === 'play') {
    const list = Object.values(room.shouts?.[st.round] || {})
      .filter(s => s.ok && s.at && !Dict.judge(s.word, st.p, cats()));   // ホスト側でも判定し直す
    if (list.length) {
      const first = Math.min(...list.map(s => s.at));
      if (now - first >= GRACE_MS) {
        list.sort((a, b) => a.ms - b.ms || a.at - b.at);
        return finishRound(st, list[0]);
      }
    } else if (now > st.startAt + room.settings.time * 1000) {
      return finishRound(st, null);
    }
  } else if (st.phase === 'result') {
    if (st.resultAt && now > st.resultAt + RESULT_MS) {
      acting = key + ':done';
      const champ = players().find(p => (p.pts || 0) >= room.settings.win);
      if (champ) net.update(`rooms/${code}/state`, { phase: 'end', champ: champ.id });
      else newRound(st.round + 1);
    }
  }
}

async function finishRound(st, win) {
  acting = st.phase + ':' + st.round + ':done';
  const upd = {
    'state/phase': 'result',
    'state/winner': win ? { uid: win.uid, word: win.word, ms: win.ms } : null,
    'state/sugg': Dict.suggestions(st.p, cats(), win ? [win.word] : [], 2),
    'state/resultAt': net.SERVER_TS,
  };
  if (win) upd[`players/${win.uid}/pts`] = (room.players[win.uid]?.pts || 0) + 1;
  await net.update(`rooms/${code}`, upd);
}

// ---------- ゲーム画面 ----------
let kb, revealAt = 0, roundLocal = -1, lockUntil = 0, solved = false;
const seenShout = new Map();   // shoutId -> 受信時刻

function setupGame() {
  const inp = $('in-word');
  const coarse = matchMedia('(pointer: coarse)').matches;
  inp.readOnly = coarse;   // スマホは専用キーボード、PCは普通に入力もできる
  kb = createKeyboard($('keyboard'), {
    onChar: (ch, replace) => {
      let a = [...inp.value];
      if (replace) a.pop();
      if (a.length < maxLen()) a.push(ch);
      setInput(a.join(''));
    },
    onDel: () => setInput([...inp.value].slice(0, -1).join('')),
    onMod: () => {
      const a = [...inp.value]; const m = a.length && modChar(a.at(-1));
      if (m) { a[a.length - 1] = m; setInput(a.join('')); }
    },
  });
  let composing = false;
  inp.addEventListener('compositionstart', () => composing = true);
  inp.addEventListener('compositionend', () => { composing = false; setInput(inp.value); });
  inp.addEventListener('input', () => { if (!composing) setInput(inp.value); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); shout(); } });
  $('btn-shout').onclick = shout;
  $('btn-menu').onclick = () => $('menu').classList.remove('hidden');
  $('btn-menu-close').onclick = () => $('menu').classList.add('hidden');
  $('btn-menu-leave').onclick = leaveRoom;
  $('btn-menu-lobby').onclick = () => { $('menu').classList.add('hidden'); net.update(`rooms/${code}/state`, { phase: 'lobby' }); };
  $('btn-again').onclick = () => startGame();
}
function maxLen() { return room?.state?.p?.len || 10; }
function setInput(v) {
  const s = [...Dict.normalize(v)].slice(0, maxLen()).join('');
  const inp = $('in-word');
  if (inp.value !== s) inp.value = s;
  const n = [...s].length, L = room?.state?.p?.len || 0;
  $('counter').textContent = `(${n}/${L})`;
  $('counter').classList.toggle('full', L && n === L);
  $('input-msg').textContent = '';
}

function onPhaseChange(st) {
  $('banners').innerHTML = '';
  $('final').classList.add('hidden');
  if (st.phase === 'play') {
    roundLocal = st.round; revealAt = 0; solved = false; lockUntil = 0;
    setInput('');
    $('countdown').textContent = '';
  }
  if (st.phase === 'result') {
    const w = st.winner;
    if (w) {
      document.querySelector(`.row[data-id="${w.uid}"]`)?.classList.add('pop');
      if (w.uid === uid) toast('1pt ゲット！', 1200);
    } else toast('時間切れ！', 1400);
    const caps = ['もあるよ!', 'とかどう？'];
    $('banners').innerHTML = (st.sugg || []).map((s, i) => `<div class="banner"><b>${esc(s)}</b><small>${caps[i] || ''}</small></div>`).join('');
  }
  if (st.phase === 'end') {
    const ps = players().sort((a, b) => (b.pts || 0) - (a.pts || 0));
    const c = room.players[st.champ];
    $('final-winner').textContent = (AVATARS[c?.avatar] || '') + ' ' + (c?.name || '');
    $('final-rank').innerHTML = ps.map((p, i) => `<div><span>${i + 1}. ${esc(p.name)}</span><span>${p.pts || 0}pt</span></div>`).join('');
    $('final').classList.remove('hidden');
  }
}

function renderGame() {
  const st = room.state, s = room.settings;
  $('g-info').textContent = `ROUND ${st.round} ・ ${s.win}pt先取 ・ 部屋${code}`;
  // プレイヤー行
  const shouts = Object.entries(room.shouts?.[st.round] || {});
  const now = Date.now();
  for (const [id] of shouts) if (!seenShout.has(id)) seenShout.set(id, now);
  const lastShout = {};
  for (const [id, sh] of shouts) {
    const t = seenShout.get(id);
    if (!lastShout[sh.uid] || t >= lastShout[sh.uid].t) lastShout[sh.uid] = { ...sh, t };
  }
  const html = players().map((p, i) => {
    const win = st.winner && st.winner.uid === p.id && st.phase !== 'play';
    const ms = win ? st.winner.ms : null;
    let bub = '';
    if (st.phase === 'result' || st.phase === 'end') {
      if (win) bub = `<div class="bubble shout"><span>${esc(st.winner.word)}</span></div>`;
      else if (st.phase === 'result') bub = `<div class="bubble think">・・・。</div>`;
    } else if (lastShout[p.id] && now - lastShout[p.id].t < 2200) {
      const sh = lastShout[p.id];
      bub = `<div class="bubble shout ${sh.ok ? '' : 'ng'}"><span>${esc(sh.word)}</span>${sh.ok ? '' : '<b class="x">✕</b>'}</div>`;
    }
    const digits = ms == null ? ['', '', '', ''] : fmtMs(ms);
    return `<div class="row ${p.id === uid ? 'me' : ''} ${p.online ? '' : 'offline'}" data-id="${p.id}">
      <div class="plate"><div class="avatar">${AVATARS[p.avatar] || '🙂'}<i class="badge" style="background:${BADGE[i % BADGE.length]}"></i></div>
        <div class="pname">${esc(p.name)}</div><div class="ppt">${p.pts || 0}<small>pt</small></div>${bub}</div>
      <div class="ptime ${ms != null ? 'win' : ''}"><div class="cell">${digits[0]}</div><div class="cell">${digits[1]}</div><i class="dot"></i><div class="cell">${digits[2]}</div><div class="cell">${digits[3]}</div></div>
    </div>`;
  }).join('');
  if ($('rows').dataset.html !== html) {
    const popped = [...document.querySelectorAll('.row.pop')].map(r => r.dataset.id);
    $('rows').innerHTML = html; $('rows').dataset.html = html;
    popped.forEach(id => document.querySelector(`.row[data-id="${id}"]`)?.classList.add('pop'));
  }
  renderTiles();
  $('counter').textContent = `(${[...$('in-word').value].length}/${st.p?.len || 0})`;
}

function fmtMs(ms) {
  const sec = Math.min(99, Math.floor(ms / 1000)), cs = Math.floor((ms % 1000) / 10);
  const a = String(sec).padStart(2, '0'), b = String(cs).padStart(2, '0');
  return [a[0], a[1], b[0], b[1]];
}

let tilesKey = '';
function renderTiles() {
  const st = room.state;
  if (!st.p) return;
  const started = revealAt > 0 || net.serverNow() >= st.startAt;
  const showWord = (st.phase === 'result' || st.phase === 'end') && st.winner ? [...st.winner.word] : null;
  const key = JSON.stringify([st.round, st.phase, started, showWord]);
  if (key === tilesKey) return;
  tilesKey = key;
  const el = $('tiles');
  if (!started && st.phase === 'play') { el.innerHTML = ''; return; }
  let h = '';
  for (let i = 0; i < st.p.len; i++) {
    const ch = showWord ? showWord[i] : (i === st.p.pos ? st.p.ch : '');
    const cls = ['tile'];
    if (i === st.p.pos) cls.push('hint');
    if (ch === 'ー') cls.push('bar');
    if (showWord) cls.push('flip');
    h += `<div class="${cls.join(' ')}" style="animation-delay:${showWord ? i * 0.05 : 0}s">${ch === 'ー' ? '<span></span>' : esc(ch)}</div>`;
  }
  el.innerHTML = h;
}

// 毎フレーム: カウントダウン・タイムバー・吹き出しの消去
function frame() {
  requestAnimationFrame(frame);
  if (!room || !code || !room.state || room.state.phase === 'lobby') return;
  const st = room.state, now = net.serverNow();
  const cd = $('countdown');
  if (st.phase === 'play') {
    const left = st.startAt - now;
    if (left > 0) {
      const n = Math.ceil(left / 1000);
      const t = n > 3 ? '' : String(n);
      if (cd.textContent !== t) { cd.textContent = t; cd.className = 'countdown'; }
      $('timebar-fill').style.transform = 'scaleX(1)';
    } else {
      if (!revealAt) {
        revealAt = performance.now();
        cd.textContent = 'SHOUT!'; cd.className = 'countdown go';
        renderTiles();
      }
      const r = 1 - (now - st.startAt) / (room.settings.time * 1000);
      $('timebar-fill').style.transform = `scaleX(${Math.max(0, r)})`;
    }
  } else {
    if (cd.textContent) cd.textContent = '';
  }
  const playing = st.phase === 'play' && revealAt && !solved;
  $('btn-shout').disabled = !playing || performance.now() < lockUntil;
  $('keyboard').classList.toggle('locked', !playing);
  // 吹き出しの表示期限切れを反映
  if (st.phase === 'play' && (++frameCount % 15 === 0)) renderGame();
}
let frameCount = 0;

async function shout() {
  const st = room?.state;
  if (!st || st.phase !== 'play' || !revealAt || solved || performance.now() < lockUntil) return;
  const word = Dict.normalize($('in-word').value);
  if (!word) return;
  const ms = Math.round(performance.now() - revealAt);
  const why = Dict.judge(word, st.p, cats());
  await net.push(`rooms/${code}/shouts/${st.round}`, { uid, word, ms, ok: !why, at: net.SERVER_TS });
  if (why) {
    $('input-msg').textContent = why;
    lockUntil = performance.now() + 700;
  } else {
    solved = true;
  }
}

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
