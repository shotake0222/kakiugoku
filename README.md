# カキウゴク（KAKIUGOKU）

指で描いた線からキャラを誕生させるカメラお絵かきWebサービス。
カメラ映像の上に指先追跡（MediaPipe Hands、端末内処理）で線を描き、線そのものが体になり、色・模様・パーツ・名前・動きまで毎回違うキャラが無限に生まれて動き出す。カメラなし擬似体験（デモ再生）、ホワイトボード、QR/リンクで参加する「みんなで見る／みんなで書く」共同描画、街中・店舗ディスプレイ用のディスプレイモード（サイネージ）にも対応。

- 静的サイト（HTML/CSS/JSのみ、ビルド不要）
- デプロイ先：Cloudflare Pages（shotake0222アカウント）プロジェクト名 `kakiugoku`
- GitHub：shotake0222/kakiugoku（main pushでPages自動デプロイ想定）
- 運営：Straid（屋号）s-takebayashi@straid.jp

## みんなで見る／書く（観覧・共同描画）のKV設定

`functions/api/room.js` が Cloudflare Pages Functions として動きます。**KVバインディング `ROOM_KV` の設定が必要です**（未設定でも本体・デモ・ホワイトボードは壊れず、観覧機能だけ「準備中」表示にフォールバックします）。

設定手順（shotake0222アカウント、Pagesプロジェクト `kakiugoku`）：
1. Cloudflareダッシュボード → Workers & Pages → KV → 名前空間を作成（例：`kakiugoku-rooms`）
2. Pagesプロジェクト `kakiugoku` → Settings → Functions → KV namespace bindings → Production（とPreview）に Variable name `ROOM_KV` = 上の名前空間を追加
3. 再デプロイ（ZIP再アップロード、またはGit連携ならpush）

仕様：
- 送るのはストローク座標とキャラのシードだけ。カメラ映像・写真は送信しない
- イベントはバッチごとに別KVキーへ追記し、1秒ポーリングで差分同期（競合で他人の線を上書きしない）
- ルームTTL約2時間、参加者TTL2分（ハートビートで延長）
- 権限はルーム作成者が「みんなで書く／観覧のみ」を切替可能（作成者トークンで認証、サーバー側でも強制）
- 参加者ごとに色を自動割当、参加人数を表示
- QRコードは `qr.js`（自前実装、外部API不使用）でその場生成

## ディスプレイモード（サイネージ）

`https://kakiugoku.pages.dev/?display=1` で起動。街中・店舗ディスプレイの前に立つ人の指先をカメラで追跡し、その画面上に線を描く全画面モード。

- カメラは設定パネル（⚙）で接続カメラ一覧から選択可能（インカメラ／外付けUSBカメラ／別カメラ、deviceId指定、選択はlocalStorage保存）。表示中は設定パネルを隠せる
- 左右反転（鏡像）で直感通りに描画。カメラ映像は初期値で非表示（線だけ表示）、設定で表示切替可。映像は端末内処理で送信しない
- 人がいない間はアトラクト（デモ再生＋「指をかざして描いてみよう」誘導）、指検出で即描画、無操作（初期45秒）で自動リセット
- QRコード常時表示（みんなで書くルーム。KV未設定時はサイトURLにフォールバック）
- 全画面は最初のタップ／設定パネルのボタンで（ブラウザ仕様上、自動では全画面に入れない）
- 印刷・シート出力：デザインシート（A4印刷/PDF）／キッティングシート（パーツ・色・再現手順）／大判ポスターPNG（長辺3600px）／A4分割タイル印刷（2×2・3×3、ガイド線・番号付き）。ホワイトボード書き込みもデザインシート出力可

## Stripe決済（個人・法人）

- 個人：単発300円/24h・月額480円・年額4,800円。購入で透かしなし動画書き出し・高解像度静止画を解放（初回1本無料）。
- 法人：サイネージ月額19,800円・初期設定29,800円・イベント短期49,800円、店舗9,800円/月、イベント29,800円/日、ホワイトボード980/2,980/9,800円。法人LPからCheckout、請求書払いは相談フォームへ分岐。
- 実装：`functions/api/checkout.js` / `stripe-webhook.js` / `entitlement.js`、共通 `functions/_lib/stripe.js`、クライアント `billing.js`、完了画面 `/checkout/success/`。
- 必要なsecret：`STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`（任意 `TOKEN_SECRET`、`RESEND_API_KEY`、`MAIL_FROM`）。KVは `ROOM_KV` 流用。Webhook URLは `https://kakiugoku.pages.dev/api/stripe-webhook`。
- テスト：`node tests/stripe.test.mjs`
