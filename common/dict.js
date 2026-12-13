// 全ゲーム共通の辞書モジュール
// dict/{カテゴリ}/{文字数}.txt に「ひらがなの読み」が1行1語で入っています。
const BASE = new URL('../dict/', import.meta.url);
export const CATS = ['common', 'proper', 'place', 'person'];
export const CAT_LABEL = { common: '一般語', proper: '固有名詞', place: '細かい地名', person: '人名' };
export const DEFAULT_CATS = { common: true, proper: true, place: false, person: false };

const lists = {};   // "cat/len" -> string[]
const sets = {};    // "cat/len" -> Set
const pools = {};   // len -> string[]   よく使われる語(出題・おすすめ表示用)
let meta = null;

async function fetchList(path) {
  const res = await fetch(new URL(path, BASE), { cache: 'force-cache' });
  if (!res.ok) throw new Error('辞書の読み込みに失敗: ' + path);
  const t = await res.text();
  return t ? t.split('\n') : [];
}

export async function loadMeta() {
  if (meta) return meta;
  const res = await fetch(new URL('meta.json', BASE), { cache: 'no-cache' });
  meta = await res.json();
  return meta;
}

/** 有効なカテゴリ名の配列 ({common:true,...} → ['common',...]) */
export function catList(obj) { return CATS.filter(k => obj?.[k]); }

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

/** 辞書に載っているか */
export function has(word, cats) {
  const n = [...word].length;
  return cats.some(c => sets[`${c}/${n}`]?.has(word));
}

/** len 文字の単語を列挙 */
export function* words(len, cats) {
  for (const c of cats) yield* (lists[`${c}/${len}`] || []);
}

/** よく使われる語(読み込み済みの文字数のみ) */
export function pool(len) { return pools[len] || []; }

/** 条件に合う単語を数える(limit で打ち切り) */
export function count(len, cats, pred, limit = Infinity) {
  let n = 0;
  for (const w of words(len, cats)) if (pred(w) && ++n >= limit) break;
  return n;
}

function rand(n) { return Math.floor(Math.random() * n); }
function sample(arr, k) {
  const a = arr.slice(), out = [];
  while (a.length && out.length < k) out.push(...a.splice(rand(a.length), 1));
  return out;
}

/** 条件に合う単語をランダムに k 個。よく使われる語を優先 */
export function pick(len, cats, pred, k = 1, exclude = []) {
  const ex = new Set(exclude);
  const ok = w => pred(w) && !ex.has(w);
  let out = sample(pool(len).filter(w => ok(w) && has(w, cats)), k);
  if (out.length < k) {
    out.forEach(w => ex.add(w));
    const rest = [];
    for (const w of words(len, cats)) if (ok(w)) rest.push(w);
    out = out.concat(sample(rest, k - out.length));
  }
  return out;
}

/** 入力の正規化: カタカナ→ひらがな、ひらがな・長音以外を除去 */
export function normalize(s) {
  return [...(s || '')].map(ch => {
    const o = ch.codePointAt(0);
    if (o >= 0x30A1 && o <= 0x30F4) return String.fromCodePoint(o - 0x60);
    if ('－-～〜'.includes(ch)) return 'ー';
    return ch;
  }).filter(ch => /[ぁ-ゔー]/.test(ch)).join('');
}
