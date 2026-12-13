# SPRINT SHOUT

文字数と「◯文字目がこの文字」というお題に当てはまる言葉を、早撃ちで Shout するオンライン対戦ゲームです。
答えの判定には SudachiDict(形態素解析用の辞書)から作った読みの一覧を使います。

## 遊び方
- お題の例: `□い□□□` → 5文字で2文字目が「い」(あいさいか、たいじょう など)
- 一番早く正解を出した人が 1pt、規定ポイント(初期値3pt)を先に取った人の勝ち
- まちがえても何度でも Shout できます(0.7秒だけ入力できなくなります)
- 順位は「お題が出てから Shout を押すまで」を各自の端末で計った時間で決めます。通信の速さで不利にならないよう、最初の正解が届いてから0.8秒待って、一番速い人を勝ちにします

## ファイル構成
```
index.html / style.css
js/app.js        画面とゲーム進行
js/dict.js       辞書の読み込みと判定
js/keyboard.js   フリック入力キーボード
js/net.js        Firebase 通信(設定が無ければローカルテストモード)
dict/            判定用の単語リスト(SudachiDict から生成済み)
tools/build_dict.py              辞書を作り直すスクリプト
.github/workflows/build-dict.yml GitHub 上で辞書を作り直す Actions
firebase-config.sample.js        Firebase 設定のひな形
database.rules.json              Realtime Database のルール
```

## 公開手順
1. Firebase コンソールで、Authentication の「匿名」ログインを有効にする
2. Realtime Database を作り、`database.rules.json` の内容をルールに貼る
   (既存のプロジェクトに相乗りする場合は `sprintShout` の部分だけ追記すればOK。データは `sprintShout/` 以下にしか書きません)
3. `firebase-config.sample.js` をコピーして `firebase-config.js` を作り、設定を貼る(`databaseURL` を忘れずに)
4. GitHub に push して、GitHub Pages を有効にする

`firebase-config.js` が無い状態で開くと「ローカルテストモード」になります。同じブラウザでタブを複数開けば、Firebase なしで対戦の動作確認ができます。

## 辞書について
同梱の `dict/` は **SudachiDict core 版 (20261015)** から作っています。

| 区分 | 中身 | 初期設定 |
|---|---|---|
| 一般語 | 普通名詞、動詞・形容詞の終止形、副詞など | ON |
| 固有名詞 | 作品名・組織名・商品名・主要な地名など | ON |
| 細かい地名 | 町名・字名・駅名など | OFF |
| 人名 | フルネーム・姓・名 | OFF |

部屋の設定で、どの区分を答えとして認めるか切り替えられます。

### 固有名詞をもっと増やしたいとき(full 版)
core 版には「ちいかわ」「ぼっちざろっく」のような新しめの固有名詞が入っていません。full 版にすると入ります。

- **GitHub で作る(おすすめ)**: リポジトリの Actions タブ →「Build dictionary」→ Run workflow(edition は `full`)。数分で `dict/` が更新されてコミットされます
- **自分のPCで作る**:
  ```
  pip install sudachipy sudachidict_small sudachidict_full
  python tools/build_dict.py --dict full
  ```

SudachiDict は数か月ごとに更新されるので、同じ手順で作り直せば新語が増えます。

## ライセンス
辞書データは SudachiDict(Works Applications、Apache License 2.0)から作っています。
