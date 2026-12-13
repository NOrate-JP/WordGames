// 12キー(フリック/トグル入力)のかなキーボード
const ROWS = {
  あ: ['あ', 'い', 'う', 'え', 'お'], か: ['か', 'き', 'く', 'け', 'こ'], さ: ['さ', 'し', 'す', 'せ', 'そ'],
  た: ['た', 'ち', 'つ', 'て', 'と'], な: ['な', 'に', 'ぬ', 'ね', 'の'], は: ['は', 'ひ', 'ふ', 'へ', 'ほ'],
  ま: ['ま', 'み', 'む', 'め', 'も'], や: ['や', '', 'ゆ', '', 'よ'], ら: ['ら', 'り', 'る', 'れ', 'ろ'],
  わ: ['わ', 'を', 'ん', 'ー', ''],
};
// ゛゜小 キーで順番に切り替える
const MOD_CYCLES = [
  'かが', 'きぎ', 'くぐ', 'けげ', 'こご', 'さざ', 'しじ', 'すず', 'せぜ', 'そぞ', 'ただ', 'ちぢ', 'つっづ', 'てで', 'とど',
  'はばぱ', 'ひびぴ', 'ふぶぷ', 'へべぺ', 'ほぼぽ', 'あぁ', 'いぃ', 'うぅゔ', 'えぇ', 'おぉ', 'やゃ', 'ゆゅ', 'よょ', 'わゎ',
];
const MOD = {};
for (const c of MOD_CYCLES) for (let i = 0; i < c.length; i++) MOD[c[i]] = c[(i + 1) % c.length];

const LAYOUT = [
  ['→', 'あ', 'か', 'さ', '⌫'],
  ['', 'た', 'な', 'は', ''],
  ['', 'ま', 'や', 'ら', ''],
  ['', '゛゜小', 'わ', 'ー', ''],
];
// 方向: 0=タップ 1=左 2=上 3=右 4=下
const GUIDE_POS = [[50, 50], [0, 50], [50, 0], [100, 50], [50, 100]];

export function modChar(ch) { return MOD[ch] || null; }

/**
 * @param {HTMLElement} el
 * @param {{onChar:(ch:string, replace:boolean)=>void, onDel:()=>void, onMod:()=>void}} h
 */
export function createKeyboard(el, h) {
  el.innerHTML = '';
  let lastKey = null, lastTime = 0, cycleIdx = 0;
  for (const row of LAYOUT) {
    for (const k of row) {
      const b = document.createElement('div');
      b.className = 'key' + (k === '' ? ' empty' : '') + (['→', '⌫', '゛゜小'].includes(k) ? ' side' : '');
      if (k === '⌫') b.innerHTML = '<svg width="30" height="22" viewBox="0 0 30 22"><path d="M9 2h18v18H9L2 11z" fill="none" stroke="#333" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 7l8 8M22 7l-8 8" stroke="#333" stroke-width="2.2"/></svg>';
      else if (k === '゛゜小') b.innerHTML = '<span style="font-size:15px">゛゜小</span>';
      else b.textContent = k;
      if (k === '→') b.style.color = '#888';
      if (k) bind(b, k);
      el.appendChild(b);
    }
  }

  function bind(b, k) {
    let sx = 0, sy = 0, dir = 0, guide = null, active = false;
    const chars = ROWS[k];
    const start = (x, y) => {
      active = true; sx = x; sy = y; dir = 0; b.classList.add('down');
      if (chars) {
        guide = document.createElement('div');
        guide.className = 'flick-guide';
        chars.forEach((c, i) => {
          if (!c) return;
          const d = document.createElement('div');
          d.textContent = c;
          d.style.left = `calc(${GUIDE_POS[i][0]}% - 25px)`;
          d.style.top = `calc(${GUIDE_POS[i][1]}% - 25px)`;
          if (i === 0) d.classList.add('on');
          guide.appendChild(d);
        });
      }
    };
    const move = (x, y) => {
      if (!active || !chars) return;
      const dx = x - sx, dy = y - sy;
      let nd = 0;
      if (Math.hypot(dx, dy) > 22) {
        nd = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 3) : (dy < 0 ? 2 : 4);
        if (!chars[nd]) nd = 0;
      }
      if (nd && guide && !guide.parentNode) b.appendChild(guide);
      dir = nd;
      if (guide) [...guide.children].forEach((d, i) => d.classList.toggle('on', d.textContent === chars[dir]));
    };
    const end = () => {
      if (!active) return;
      active = false; b.classList.remove('down');
      if (guide) guide.remove();
      const now = Date.now();
      if (k === '⌫') { h.onDel(); lastKey = null; return; }
      if (k === '゛゜小') { h.onMod(); lastKey = null; return; }
      if (k === '→') { lastKey = null; return; }
      if (dir) { h.onChar(chars[dir], false); lastKey = null; return; }
      // タップ: 同じキーを続けて押すと次の文字へ(トグル入力)
      const cyc = chars.filter(Boolean);
      if (lastKey === k && now - lastTime < 900) {
        cycleIdx = (cycleIdx + 1) % cyc.length;
        h.onChar(cyc[cycleIdx], true);
      } else {
        cycleIdx = 0;
        h.onChar(cyc[0], false);
      }
      lastKey = k; lastTime = now;
    };
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); start(e.clientX, e.clientY); });
    b.addEventListener('pointermove', e => move(e.clientX, e.clientY));
    b.addEventListener('pointerup', e => { e.preventDefault(); end(); });
    b.addEventListener('pointercancel', () => { active = false; b.classList.remove('down'); if (guide) guide.remove(); });
  }
  return { resetCycle() { lastKey = null; } };
}
