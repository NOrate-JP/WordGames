#!/usr/bin/env python3
"""
SPRINT SHOUT 判定用辞書ビルダー
SudachiDict から「読み(ひらがな)」の単語リストを作り、dict/ に出力します。

使い方:
  pip install sudachipy sudachidict_core sudachidict_small        # core 版
  python tools/build_dict.py --dict core

  pip install sudachipy sudachidict_full sudachidict_small        # full 版(固有名詞が多い)
  python tools/build_dict.py --dict full

出力:
  dict/common/{n}.txt  一般語(普通名詞・動詞/形容詞の終止形・副詞など)
  dict/proper/{n}.txt  固有名詞(作品名・組織名・商品名・主要な地名など)
  dict/place/{n}.txt   細かい地名(町名・字名など)
  dict/person/{n}.txt  人名(フルネーム・姓・名)
  dict/pool/{n}.txt    出題・おすすめ表示に使うよく使われる語
  dict/meta.json       件数とバージョン
"""
import argparse, json, os, re, sys
from collections import defaultdict
from sudachipy import Dictionary

MIN_LEN, MAX_LEN = 2, 10
KANA = re.compile(r'^[ぁ-ゔー]+$')
BAD_HEAD = set('ーぁぃぅぇぉっゃゅょゎゕゖ')
CATS = ['common', 'proper', 'place', 'person']  # 優先順

def to_hira(s):
    out = []
    for ch in s:
        o = ord(ch)
        if 0x30A1 <= o <= 0x30F4:
            out.append(chr(o - 0x60))
        elif ch == 'ヵ': out.append('か')
        elif ch == 'ヶ': out.append('け')
        else: out.append(ch)
    return ''.join(out)

def classify(p):
    """品詞タプル -> カテゴリ名 or None"""
    a, b, c, d = p[0], p[1], p[2], p[3]
    conj = p[5]
    if a == '名詞':
        if b == '普通名詞': return 'common'
        if b == '固有名詞':
            if c == '人名': return 'person'
            if c == '地名': return 'place'   # 後で主要地名は proper へ
            return 'proper'
        return None
    if a in ('動詞', '形容詞'):
        if b == '非自立可能' and a == '形容詞': return None
        return 'common' if conj.startswith('終止形-一般') else None
    if a in ('代名詞', '形状詞', '副詞', '感動詞', '連体詞'):
        return 'common'
    return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dict', default='core', choices=['core', 'full', 'small'])
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'dict'))
    args = ap.parse_args()

    # 主要地名: UniDic 由来(small 辞書)に載っている地名
    major_places = set()
    try:
        for m in Dictionary(dict='small').entries():
            p = m.part_of_speech()
            if p[0] == '名詞' and p[1] == '固有名詞' and p[2] == '地名':
                major_places.add(to_hira(m.reading_form()))
    except Exception as e:
        print('※ sudachidict_small が無いため主要地名の判定をスキップ:', e, file=sys.stderr)

    words = {}           # reading -> cat (優先順で一番強いもの)
    pool = set()
    rank = {c: i for i, c in enumerate(CATS)}
    dic = Dictionary(dict=args.dict)
    for m in dic.entries():
        r = to_hira(m.reading_form())
        if not (MIN_LEN <= len(r) <= MAX_LEN) or not KANA.match(r) or r[0] in BAD_HEAD:
            continue
        p = m.part_of_speech()
        cat = classify(p)
        if cat is None: continue
        if cat == 'place' and r in major_places: cat = 'proper'
        if r not in words or rank[cat] < rank[words[r]]:
            words[r] = cat
        # 出題プール: 同義語辞書に登録されている一般的な語
        if cat == 'common' and p[0] in ('名詞', '動詞', '形容詞') and m.synonym_group_ids():
            pool.add(r)

    buckets = defaultdict(list)
    for r, c in words.items():
        buckets[(c, len(r))].append(r)
    meta = {'dict': args.dict, 'counts': {}, 'pool': {}}
    for c in CATS + ['pool']:
        os.makedirs(os.path.join(args.out, c), exist_ok=True)
    for c in CATS:
        meta['counts'][c] = {}
        for n in range(MIN_LEN, MAX_LEN + 1):
            lst = sorted(buckets.get((c, n), []))
            meta['counts'][c][n] = len(lst)
            with open(os.path.join(args.out, c, f'{n}.txt'), 'w', encoding='utf-8') as f:
                f.write('\n'.join(lst))
    for n in range(MIN_LEN, MAX_LEN + 1):
        lst = sorted(w for w in pool if len(w) == n)
        meta['pool'][n] = len(lst)
        with open(os.path.join(args.out, 'pool', f'{n}.txt'), 'w', encoding='utf-8') as f:
            f.write('\n'.join(lst))
    try:
        import importlib.metadata as im
        meta['version'] = im.version('sudachidict_' + args.dict)
    except Exception:
        meta['version'] = 'unknown'
    with open(os.path.join(args.out, 'meta.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print(json.dumps(meta, ensure_ascii=False))

if __name__ == '__main__':
    main()
