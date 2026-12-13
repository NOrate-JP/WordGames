# WORD ARCADE(ことばゲームセンター)

ことば系のオンライン対戦ゲームを集めたサイトです。全ゲームで同じ辞書(SudachiDict から作った読みの一覧)を使います。
サイト名は `games.js` の `SITE` で変えられます。

## フォルダ構成
```
index.html            トップページ(ゲーム一覧)
games.js              サイト名とゲーム一覧の登録
firebase-config.js    Firebase の設定(自分で作る。sample をコピー)
database.rules.json   Realtime Database のルール

common/               全ゲーム共通の部品
  dict.js             辞書の読み込み・検索(has / words / count / pick / normalize)
  net.js              通信(Firebase。設定が無ければローカルテストモード)
  shell.js            タイトル → 部屋作成/参加 → ロビー → ゲーム画面の切り替え、部屋の同期
  keyboard.js         フリック入力のかなキーボード
  base.css            共通デザイン

games/
  sprint-shout/       スプリントシャウト(index.html / game.js / style.css)

dict/                 判定用の単語リスト(共通)
tools/build_dict.py   辞書を作り直すスクリプト
.github/workflows/    GitHub 上で辞書を作り直す Actions
```

## 公開手順
1. Firebase コンソールで Authentication の「匿名」ログインを有効にする
2. Realtime Database のルールに `database.rules.json` の内容を貼る(既存プロジェクトなら `wordGames` の部分だけ追記)
3. `firebase-config.sample.js` をコピーして `firebase-config.js` を作り、設定を貼る(`databaseURL` を忘れずに)
4. GitHub に push して GitHub Pages を有効にする

データは `wordGames/rooms/{ゲームID}/{部屋番号}` にだけ書き込みます。
`firebase-config.js` が無いと「ローカルテストモード」になり、同じブラウザのタブ間で対戦テストができます。

## ゲームの追加方法
1. `games/新しいID/` に `index.html`・`game.js`・`style.css` を作る(スプリントシャウトをコピーして書き換えると早いです)
2. `game.js` で `startShell({ id, title, maxPlayers, settings, dictRange, onEnter, onPhase, onRoom, onStart, hostTick })` を呼ぶ
   - 部屋の作成・参加・ロビー・設定画面・ホスト判定は共通部品が自動でやります
   - 設定項目は `settings` に書くだけでロビーに並びます。`{ key: 'cats', type: 'cats' }` を入れると「判定に使う言葉」の選択が付きます
3. `games.js` の `GAMES` に1件足す → トップページに表示されます

## スプリントシャウトのルール
- お題の例: `□い□□□` → 5文字で2文字目が「い」
- 一番早く正解した人が 1pt、規定ポイント(初期値3pt)を先に取った人の勝ち。最大8人
- 難易度: イージー(3〜5文字、使いやすいひらがなだけ・答えが多いお題) / ノーマル(4〜7文字、全ひらがな) / ハード(5〜9文字、全ひらがな・答えが少ないお題もあり)
- 制限時間の初期値は15秒
- 順位は各自の端末で計った「お題が出てから Shout するまで」の時間。最初の正解が届いてから0.8秒待ち、一番速い人を勝ちにします
- PC は横画面レイアウトになり、キーボードで入力して Enter でも Shout できます

## 辞書について
同梱の `dict/` は SudachiDict core 版 (20261015) から作っています。

| 区分 | 中身 | 初期設定 |
|---|---|---|
| 一般語 | 普通名詞、動詞・形容詞の終止形、副詞など | ON |
| 固有名詞 | 作品名・組織名・商品名・主要な地名など | ON |
| 細かい地名 | 町名・字名・駅名など | OFF |
| 人名 | フルネーム・姓・名 | OFF |

固有名詞を増やしたいときは、GitHub の Actions タブ →「Build dictionary」→ Run workflow(edition: `full`)で作り直せます。
自分のPCで作る場合:
```
pip install sudachipy sudachidict_small sudachidict_full
python tools/build_dict.py --dict full
```

## ライセンス
辞書データは SudachiDict(Works Applications、Apache License 2.0)から作っています。
