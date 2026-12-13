// 判定用辞書(dict/ 以下の単語リスト)の読み込みと検索
const BASE = './dict/';
export const CATS = ['common', 'proper', 'place', 'person'];
export const CAT_LABEL = { common: '一般語', proper: '固有名詞', place: '細かい地名', person: '人名' };

const lists = {};   // key "cat/len" -> string[]
const sets = {};    // key "cat/len" -> Set
const pools = {};   // len -> string[]
let meta = null;

async function fetchList(path) {
  const res = await fetch(BASE + path, { cache: 'force-cache' });
  if (!res.ok) throw new Error('辞書の読み込みに失敗: ' + path);
  const t = await res.text();
  return t ? t.split('\n') : [];
}

export async function loadMeta() {
  if (meta) return meta;
  const res = await fetch(BASE + 'meta.json', { cache: 'no-cache' });
  meta = await res.json();
  return meta;
}

/** 必要なカテゴリ・文字数のリストを読み込む */
export async function ensure(cats, minLen, maxLen) {
  const jobs = [];
  for (let n = minLen; n <= maxLen; n++) {
    if (!pools[n]) jobs.push(fetchList(`pool/${n}.txt`).then(a => { pools[n] = a; }));
    for (const c of cats) {
      const k = `${c}/${n}`;
      if (!lists[k]) jobs.push(fetchList(`${k}.txt`).then(a => { lists[k] = a; sets[k] = new Set(a); }));
    }
  }
  await Promise.all(jobs);
}

export function has(word, cats) {
  const n = [...word].length;
  return cats.some(c => sets[`${c}/${n}`]?.has(word));
}

/** パターンに合う単語を数える(上限で打ち切り) */
export function countMatches(len, pos, ch, cats, limit = Infinity) {
  let cnt = 0;
  for (const c of cats) {
    const a = lists[`${c}/${len}`] || [];
    for (const w of a) if (w[pos] === ch && ++cnt >= limit) return cnt;
  }
  return cnt;
}

function rand(n) { return Math.floor(Math.random() * n); }

/** 出題パターンを作る: よく使う語からランダムに1つ選び、その1文字を指定にする */
export function genPattern({ minLen, maxLen, cats, minCand }) {
  let best = null;
  for (let t = 0; t < 300; t++) {
    const len = minLen + rand(maxLen - minLen + 1);
    const pool = pools[len];
    if (!pool || !pool.length) continue;
    const w = pool[rand(pool.length)];
    const pos = rand(len);
    const ch = w[pos];
    if ('ぁぃぅぇぉゎ'.includes(ch)) continue;           // 小さい母音は出さない
    if ((ch === 'ー' || 'ゃゅょっ'.includes(ch)) && Math.random() < 0.6) continue;
    const cnt = countMatches(len, pos, ch, cats, minCand);
    if (cnt >= minCand) return { len, pos, ch };
    if (!best || cnt > best.cnt) best = { len, pos, ch, cnt };
  }
  return best ? { len: best.len, pos: best.pos, ch: best.ch } : { len: 3, pos: 0, ch: 'あ' };
}

/** 「〇〇もあるよ!」用の別解を k 個 */
export function suggestions({ len, pos, ch }, cats, exclude = [], k = 2) {
  const ex = new Set(exclude);
  const pick = (arr) => {
    const m = arr.filter(w => w[pos] === ch && !ex.has(w));
    const out = [];
    while (m.length && out.length < k) out.push(...m.splice(rand(m.length), 1));
    return out;
  };
  let out = pick((pools[len] || []).filter(w => has(w, cats)));
  if (out.length < k) {
    out.forEach(w => ex.add(w));
    const rest = [];
    for (const c of cats) rest.push(...(lists[`${c}/${len}`] || []));
    out = out.concat(pick(rest).slice(0, k - out.length));
  }
  return out;
}

/** 入力の正規化: カタカナ→ひらがな、それ以外の文字を除去 */
export function normalize(s) {
  return [...(s || '')].map(ch => {
    const o = ch.codePointAt(0);
    if (o >= 0x30A1 && o <= 0x30F4) return String.fromCodePoint(o - 0x60);
    if (ch === '－' || ch === '-' || ch === '～' || ch === '〜') return 'ー';
    return ch;
  }).filter(ch => /[ぁ-ゔー]/.test(ch)).join('');
}

/** 判定。ok なら null、だめなら理由の文字列 */
export function judge(word, p, cats) {
  const a = [...word];
  if (a.length !== p.len) return `${p.len}文字で答えてね`;
  if (a[p.pos] !== p.ch) return `${p.pos + 1}文字目は「${p.ch}」`;
  if (!has(word, cats)) return '辞書にない言葉です';
  return null;
}
