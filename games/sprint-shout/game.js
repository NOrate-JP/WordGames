// SPRINT SHOUT: 文字数と「◯文字目がこの文字」に合う言葉を早撃ちで Shout する
import { startShell, AVATARS, BADGE, esc } from '../../common/shell.js';
import * as Dict from '../../common/dict.js';
import { createKeyboard, modChar } from '../../common/keyboard.js';

const $ = id => document.getElementById(id);
const COUNTDOWN_MS = 3600;   // ラウンド開始までのカウントダウン
const GRACE_MS = 800;        // 最初の正解が届いてから他の人の正解を待つ時間(端末で計った時間で順位を決める)
const RESULT_MS = 5200;      // 結果表示の時間

// 難易度: 文字数の範囲 / 出てくる指定文字 / 答えの最低数
const EASY_CHARS = 'あいうえおかきくけこさしすせそたちつてとなにのはひふほまみむめもやゆよらりるれろわ';
const DIFF = {
  easy:   { min: 3, max: 5, minCand: 80, chars: EASY_CHARS },
  normal: { min: 4, max: 7, minCand: 25, chars: null },
  hard:   { min: 5, max: 9, minCand: 6,  chars: null },
};
const diffOf = s => DIFF[s?.diff] || DIFF.normal;

const game = {
  id: 'sprint-shout',
  title: 'SPRINT SHOUT',
  subtitle: '早撃ち ことばバトル',
  maxPlayers: 8,
  settings: [
    { key: 'diff', label: '難易度', type: 'select', default: 'normal',
      options: [['easy', 'イージー(3〜5文字)'], ['normal', 'ノーマル(4〜7文字)'], ['hard', 'ハード(5〜9文字)']] },
    { key: 'win', label: '勝利ポイント', type: 'select', default: 3, options: [1, 2, 3, 4, 5, 7, 10].map(v => [v, v + 'pt 先取']) },
    { key: 'time', label: '制限時間', type: 'select', default: 15, options: [10, 15, 20, 30, 45, 60].map(v => [v, v + '秒']) },
    { key: 'cats', label: '判定に使う言葉', type: 'cats' },
  ],
  dictRange: s => ({ min: diffOf(s).min, max: diffOf(s).max }),
  onEnter, onPhase, onRoom: render, onStart: startGame, hostTick,
};
let ctx = null;

// ---------- 出題 ----------
function genPattern(s, cats) {
  const d = diffOf(s);
  let best = null;
  for (let t = 0; t < 400; t++) {
    const len = d.min + Math.floor(Math.random() * (d.max - d.min + 1));
    const pool = Dict.pool(len);
    if (!pool.length) continue;
    const w = pool[Math.floor(Math.random() * pool.length)];
    const pos = Math.floor(Math.random() * len);
    const ch = w[pos];
    if (d.chars && !d.chars.includes(ch)) continue;
    const cnt = Dict.count(len, cats, x => x[pos] === ch, d.minCand);
    if (cnt >= d.minCand) return { len, pos, ch };
    if (!best || cnt > best.cnt) best = { len, pos, ch, cnt };
  }
  return best ? { len: best.len, pos: best.pos, ch: best.ch } : { len: d.min, pos: 0, ch: 'か' };
}

function judge(word, p, cats) {
  const a = [...word];
  if (a.length !== p.len) return `${p.len}文字で答えてね`;
  if (a[p.pos] !== p.ch) return `${p.pos + 1}文字目は「${p.ch}」`;
  if (!Dict.has(word, cats)) return '辞書にない言葉です';
  return null;
}

// ---------- ホストの進行 ----------
let acting = '';
async function startGame(c) {
  const upd = { shouts: null };
  for (const p of c.players()) upd[`players/${p.id}/pts`] = 0;
  await c.update(upd);
  await newRound(c, 1);
}

async function newRound(c, round) {
  const p = genPattern(c.settings, c.cats());
  acting = 'play:' + round;
  await c.update({
    state: { phase: 'play', round, startAt: c.net.serverNow() + COUNTDOWN_MS, p, winner: null, sugg: null },
    [`shouts/${round - 1}`]: null,
  });
}

function hostTick(c) {
  const st = c.room.state; if (!st) return;
  const key = st.phase + ':' + st.round;
  if (acting === key + ':done') return;
  const now = c.net.serverNow();
  if (st.phase === 'play') {
    const list = Object.values(c.room.shouts?.[st.round] || {})
      .filter(s => s.ok && s.at && !judge(s.word, st.p, c.cats()));   // ホストでも判定し直す
    if (list.length) {
      const first = Math.min(...list.map(s => s.at));
      if (now - first >= GRACE_MS) {
        list.sort((a, b) => a.ms - b.ms || a.at - b.at);
        finishRound(c, st, list[0]);
      }
    } else if (now > st.startAt + c.settings.time * 1000) {
      finishRound(c, st, null);
    }
  } else if (st.phase === 'result') {
    if (st.resultAt && now > st.resultAt + RESULT_MS) {
      acting = key + ':done';
      const champ = c.players().find(p => (p.pts || 0) >= c.settings.win);
      if (champ) c.net.update(c.path('state'), { phase: 'end', champ: champ.id });
      else newRound(c, st.round + 1);
    }
  }
}

async function finishRound(c, st, win) {
  acting = st.phase + ':' + st.round + ':done';
  const { len, pos, ch } = st.p;
  const upd = {
    'state/phase': 'result',
    'state/winner': win ? { uid: win.uid, word: win.word, ms: win.ms } : null,
    'state/sugg': Dict.pick(len, c.cats(), w => w[pos] === ch, 2, win ? [win.word] : []),
    'state/resultAt': c.net.SERVER_TS,
  };
  if (win) upd[`players/${win.uid}/pts`] = (c.room.players[win.uid]?.pts || 0) + 1;
  await c.update(upd);
}

// ---------- 画面 ----------
let revealAt = 0, lockUntil = 0, solved = false;
const seenShout = new Map();
const coarse = matchMedia('(pointer: coarse)').matches;

function onEnter(c) {
  ctx = c;
  const inp = $('in-word');
  inp.readOnly = coarse;   // スマホは専用キーボード、PCは普通に入力もできる
  createKeyboard($('keyboard'), {
    onChar: (ch, replace) => {
      const a = [...inp.value];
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
  $('btn-menu-leave').onclick = () => c.leave();
  $('btn-menu-lobby').onclick = () => { $('menu').classList.add('hidden'); c.toLobby(); };
  $('btn-final-lobby').onclick = () => c.toLobby();
  $('btn-again').onclick = () => startGame(c);
  requestAnimationFrame(frame);
}

function maxLen() { return ctx?.room?.state?.p?.len || 10; }
function setInput(v) {
  const s = [...Dict.normalize(v)].slice(0, maxLen()).join('');
  const inp = $('in-word');
  if (inp.value !== s) inp.value = s;
  updateCounter();
  $('input-msg').textContent = '';
}
function updateCounter() {
  const n = [...$('in-word').value].length, L = ctx?.room?.state?.p?.len || 0;
  $('counter').textContent = `(${n}/${L})`;
  $('counter').classList.toggle('full', !!L && n === L);
}

function onPhase(c, st) {
  $('banners').innerHTML = '';
  $('final').classList.add('hidden');
  if (st.phase === 'play') {
    revealAt = 0; solved = false; lockUntil = 0; tilesKey = '';
    $('in-word').value = ''; $('input-msg').textContent = ''; $('countdown').textContent = '';
  }
  if (st.phase === 'result') {
    const w = st.winner;
    if (w) {
      document.querySelector(`.row[data-id="${w.uid}"]`)?.classList.add('pop');
      if (w.uid === c.uid) c.toast('1pt ゲット！', 1200);
    } else c.toast('時間切れ！', 1400);
    const caps = ['もあるよ!', 'とかどう？'];
    $('banners').innerHTML = (st.sugg || []).map((s, i) => `<div class="banner"><b>${esc(s)}</b><small>${caps[i] || ''}</small></div>`).join('');
  }
  if (st.phase === 'end') {
    const ps = c.players().sort((a, b) => (b.pts || 0) - (a.pts || 0));
    const ch = c.room.players[st.champ];
    $('final-winner').textContent = (AVATARS[ch?.avatar] || '') + ' ' + (ch?.name || '');
    $('final-rank').innerHTML = ps.map((p, i) => `<div><span>${i + 1}. ${esc(p.name)}</span><span>${p.pts || 0}pt</span></div>`).join('');
    $('final').classList.remove('hidden');
  }
}

function render(c = ctx) {
  const st = c.room.state, s = c.settings;
  const dl = { easy: 'イージー', normal: 'ノーマル', hard: 'ハード' }[s.diff] || '';
  $('g-info').textContent = `R${st.round} ・ ${dl} ・ ${s.win}pt先取 ・ 部屋${c.code}`;
  const shouts = Object.entries(c.room.shouts?.[st.round] || {});
  const now = Date.now();
  for (const [id] of shouts) if (!seenShout.has(id)) seenShout.set(id, now);
  const last = {};
  for (const [id, sh] of shouts) {
    const t = seenShout.get(id);
    if (!last[sh.uid] || t >= last[sh.uid].t) last[sh.uid] = { ...sh, t };
  }
  const ps = c.players();
  const html = ps.map((p, i) => {
    const win = st.winner && st.winner.uid === p.id && st.phase !== 'play';
    let bub = '';
    if (st.phase === 'result' || st.phase === 'end') {
      if (win) bub = `<div class="bubble shout"><span>${esc(st.winner.word)}</span></div>`;
      else if (st.phase === 'result') bub = `<div class="bubble think">・・・。</div>`;
    } else if (last[p.id] && now - last[p.id].t < 2200) {
      const sh = last[p.id];
      bub = `<div class="bubble shout ${sh.ok ? '' : 'ng'}"><span>${esc(sh.word)}</span>${sh.ok ? '' : '<b class="x">✕</b>'}</div>`;
    }
    const d = win ? fmtMs(st.winner.ms) : ['', '', '', ''];
    return `<div class="row ${p.id === c.uid ? 'me' : ''} ${p.online ? '' : 'offline'}" data-id="${p.id}">
      <div class="plate"><div class="avatar">${AVATARS[p.avatar] || '🙂'}<i class="badge" style="background:${BADGE[i % BADGE.length]}"></i></div>
        <div class="pname">${esc(p.name)}</div><div class="ppt">${p.pts || 0}<small>pt</small></div>${bub}</div>
      <div class="ptime ${win ? 'win' : ''}"><div class="cell">${d[0]}</div><div class="cell">${d[1]}</div><i class="dot"></i><div class="cell">${d[2]}</div><div class="cell">${d[3]}</div></div>
    </div>`;
  }).join('');
  const rows = $('rows');
  rows.classList.toggle('many', ps.length > 5);
  if (rows.dataset.html !== html) {
    const popped = [...document.querySelectorAll('.row.pop')].map(r => r.dataset.id);
    rows.innerHTML = html; rows.dataset.html = html;
    popped.forEach(id => document.querySelector(`.row[data-id="${id}"]`)?.classList.add('pop'));
  }
  renderTiles(c);
  updateCounter();
}

function fmtMs(ms) {
  const sec = Math.min(99, Math.floor(ms / 1000)), cs = Math.floor((ms % 1000) / 10);
  const a = String(sec).padStart(2, '0'), b = String(cs).padStart(2, '0');
  return [a[0], a[1], b[0], b[1]];
}

let tilesKey = '';
function renderTiles(c) {
  const st = c.room.state;
  if (!st.p) return;
  const started = revealAt > 0 || c.net.serverNow() >= st.startAt;
  const word = (st.phase === 'result' || st.phase === 'end') && st.winner ? [...st.winner.word] : null;
  const key = JSON.stringify([st.round, st.phase, started, word]);
  if (key === tilesKey) return;
  tilesKey = key;
  const el = $('tiles');
  el.style.setProperty('--n', st.p.len);
  if (!started && st.phase === 'play') { el.innerHTML = ''; return; }
  let h = '';
  for (let i = 0; i < st.p.len; i++) {
    const ch = word ? word[i] : (i === st.p.pos ? st.p.ch : '');
    const cls = ['tile'];
    if (i === st.p.pos) cls.push('hint');
    if (ch === 'ー') cls.push('bar');
    if (word) cls.push('flip');
    h += `<div class="${cls.join(' ')}" style="animation-delay:${word ? i * 0.05 : 0}s">${ch === 'ー' ? '<span></span>' : esc(ch)}</div>`;
  }
  el.innerHTML = h;
}

let frameCount = 0;
function frame() {
  requestAnimationFrame(frame);
  const c = ctx;
  if (!c || !c.room || !c.code || !c.room.state || c.room.state.phase === 'lobby') return;
  const st = c.room.state, now = c.net.serverNow();
  const cd = $('countdown');
  if (st.phase === 'play') {
    const left = st.startAt - now;
    if (left > 0) {
      const n = Math.ceil(left / 1000), t = n > 3 ? '' : String(n);
      if (cd.textContent !== t) { cd.textContent = t; cd.className = 'countdown'; }
      $('timebar-fill').style.transform = 'scaleX(1)';
    } else {
      if (!revealAt) {
        revealAt = performance.now();
        cd.textContent = 'SHOUT!'; cd.className = 'countdown go';
        renderTiles(c);
        if (!coarse) $('in-word').focus();
      }
      const r = 1 - (now - st.startAt) / (c.settings.time * 1000);
      $('timebar-fill').style.transform = `scaleX(${Math.max(0, r)})`;
    }
  } else if (cd.textContent) cd.textContent = '';
  const playing = st.phase === 'play' && revealAt && !solved;
  $('btn-shout').disabled = !playing || performance.now() < lockUntil;
  $('keyboard').classList.toggle('locked', !playing);
  if (st.phase === 'play' && ++frameCount % 15 === 0) render(c);   // 吹き出しの表示期限
}

async function shout() {
  const c = ctx, st = c?.room?.state;
  if (!st || st.phase !== 'play' || !revealAt || solved || performance.now() < lockUntil) return;
  const word = Dict.normalize($('in-word').value);
  if (!word) return;
  const ms = Math.round(performance.now() - revealAt);
  const why = judge(word, st.p, c.cats());
  await c.net.push(c.path(`shouts/${st.round}`), { uid: c.uid, word, ms, ok: !why, at: c.net.SERVER_TS });
  if (why) { $('input-msg').textContent = why; lockUntil = performance.now() + 700; }
  else solved = true;
}

// 起動(すべての定義のあとで)
ctx = await startShell(game);
