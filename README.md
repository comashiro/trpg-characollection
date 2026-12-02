# TRPGキャラ保管庫

複数のTRPGシステムのキャラクターを1か所で管理するためのサイトです。
自分と身内で使う前提で、ログインしたメンバー同士はお互いのキャラを見られ、編集は自分のキャラだけできます。

- キャラ名・ふりがな・画像
- システム名＋キャラシートURL（いあきゃら、キャラクター保管所など）を「＋ システムを追加」でいくつでも登録
- 年齢・性別・職業・身長・出身/所属・一言紹介・ステータス（生存/ロスト/引退など）
- 自由タグ・通過シナリオ・メモ・イメージカラー・公開/非公開・登録日/更新日
- プレイヤー別・システム別・ステータス別の絞り込み、キーワード検索
- ホームのカードにはシステム名・キャラ名・メモ・PL名を表示。システム名のボタンを押すと、そのシステムのキャラシートへ移動
- 「個室」：自分だけに見えるキャラのまとめ置き場。他プレイヤーのキャラも入れられ、個室ページ右下の「＋」から追加

構成：GitHub Pages（画面）＋ Supabase（ログイン・データベース・画像保存）。どちらも無料枠で動きます。

---

## セットアップ手順

### 1. Supabase のプロジェクトを作る
1. https://supabase.com にアクセスし、GitHubアカウントなどでサインアップします。
2. 「New project」を押し、名前（例：`trpg-chara`）、データベースのパスワード、リージョン（`Northeast Asia (Tokyo)` がおすすめ）を決めて作成します。
3. 作成が終わるまで1〜2分待ちます。

### 2. テーブルと権限を作る（SQLを1回実行するだけ）
1. 左メニューの「SQL Editor」を開きます。
2. このリポジトリの [`supabase/schema.sql`](supabase/schema.sql) の中身を全部コピーして貼り付けます。
3. 右下の「Run」を押します。「Success」と出ればOKです。

これで次のものが作られます。
- `profiles`：プレイヤー名（ログインユーザー1人につき1つ）
- `characters`：キャラクター情報
- `character-images`：キャラ画像の保存場所
- 権限ルール：ログインした人は全員のキャラを閲覧可（非公開キャラは本人のみ）。登録・編集・削除は自分のキャラだけ。

> **すでに初期版を使っていて、あとから更新した場合**：`supabase/migrations/002_sheets_and_rooms.sql` の中身を SQL Editor に貼り付けて「Run」してください（複数システムと個室用の追加分です）。

### 3. 接続情報を `config.js` に書く
1. Supabase の左メニュー「Project Settings」→「API」（または「Data API」）を開きます。
2. 「Project URL」と「anon public」キー（新しい画面では「Publishable key」）をコピーします。
3. このリポジトリの `config.js` を開き、次の2行を書き換えて保存（コミット）します。
   ```js
   export const SUPABASE_URL = "https://xxxxxxxx.supabase.co";
   export const SUPABASE_ANON_KEY = "eyJhbGciOi...（または sb_publishable_...）";
   ```
   > anon / publishable キーは公開されても大丈夫なキーです。**service_role / secret キーは絶対に書かないでください。**

GitHub の画面上で編集する場合は、`config.js` を開いて右上の鉛筆アイコン → 書き換え → 「Commit changes」で保存できます。

### 4. ログインの設定
1. Supabase の「Authentication」→「URL Configuration」を開きます。
2. 「Site URL」に公開したサイトのURL（例：`https://<GitHubユーザー名>.github.io/<リポジトリ名>/`）を入れて保存します。確認メールのリンクがここに戻ってくるようになります。
3. （任意）身内だけに限定したい場合：
   - 「Authentication」→「Sign In / Providers」で **Allow new users to sign up をオフ** にします。
   - 「Authentication」→「Users」→「Invite user」から、仲間のメールアドレスを招待します。
   - 最初は全員が登録し終わってからオフにする、という使い方でもOKです。
4. （任意）確認メールが面倒な場合は「Sign In / Providers」→「Email」の **Confirm email** をオフにすると、登録してすぐ使えます。

### 5. GitHub Pages で公開する
1. GitHub のこのリポジトリで「Settings」→「Pages」を開きます。
2. 「Build and deployment」の Source を「Deploy from a branch」、Branch を `main` / `/(root)` にして「Save」。
3. 1〜2分後、ページ上部に表示されるURL（`https://<ユーザー名>.github.io/<リポジトリ名>/`）でサイトが開けます。

### 6. 使い始める
1. サイトを開き「新規登録」からメールアドレスとパスワードを登録します。
2. 初回ログイン時にプレイヤー名を決めます（あとから右上の👤で変更可）。
3. 右上の「＋ キャラ登録」からキャラを追加します。
4. 仲間にはサイトのURLを送り、同じように登録してもらいます。

---

## よくある質問

**Q. 画像は誰でも見られますか？**
画像ファイル自体はURLを知っていれば見られる設定です（表示を速く・簡単にするため）。キャラ情報の一覧や詳細はログインした人しか見られません。

**Q. 個室はほかの人に見えますか？**
見えません。個室の名前も、どのキャラが入っているかも、作った本人にしか表示されません（データベースの権限で制限しています）。他プレイヤーの公開キャラを自分の個室に入れても、相手には通知も表示もされません。

**Q. システム名の入力はどうなっていますか？**
最初の1件は記入式です。一度登録されたシステム名（誰が登録したものでも）は、次から選択肢に出ます。新しいシステムを使うときは、選択肢の最後の「＋ 新しいシステムを入力…」を選ぶと記入欄が出ます。

**Q. ステータスの種類を変えたい**
`app.js` の先頭にある `STATUSES` を編集してください。

**Q. 項目を追加したい**
`supabase/schema.sql` に列を足して SQL Editor で `alter table public.characters add column ...` を実行し、`app.js` のフォーム（`openForm`）と保存処理（`saveChara`）に項目を追加します。

## ファイル構成
```
index.html          画面の骨組み
style.css           見た目
app.js              動き（ログイン・一覧・登録・編集）
config.js           Supabase 接続情報（ここだけ書き換える）
supabase/schema.sql Supabase 初期設定SQL（全部入り）
supabase/migrations/ あとから追加した分のSQL
```
