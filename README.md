# カキウゴク（KAKIUGOKU）

指で描いた線に命を吹き込むカメラお絵かきWebサービス。
カメラ映像の上に指先追跡（MediaPipe Hands、端末内処理）で線を描き、線そのものが体になり、色・模様・パーツ・名前・動きまで毎回違う命が無限に生まれて動き出す。カメラなし擬似体験（デモ再生）、ホワイトボード、QR/リンクで参加する「みんなで見る／みんなで書く」共同描画にも対応。

- 静的サイト（HTML/CSS/JSのみ、ビルド不要）
- デプロイ先：Cloudflare Pages（shotake0222アカウント）プロジェクト名 `kakiugoku`
- GitHub：shotake0222/kakiugoku（main pushでPages自動デプロイ想定）
- 運営：Straid（屋号）info@straid.jp

## みんなで見る／書く（観覧・共同描画）のKV設定

`functions/api/room.js` が Cloudflare Pages Functions として動きます。**KVバインディング `ROOM_KV` の設定が必要です**（未設定でも本体・デモ・ホワイトボードは壊れず、観覧機能だけ「準備中」表示にフォールバックします）。

設定手順（shotake0222アカウント、Pagesプロジェクト `kakiugoku`）：
1. Cloudflareダッシュボード → Workers & Pages → KV → 名前空間を作成（例：`kakiugoku-rooms`）
2. Pagesプロジェクト `kakiugoku` → Settings → Functions → KV namespace bindings → Production（とPreview）に Variable name `ROOM_KV` = 上の名前空間を追加
3. 再デプロイ（ZIP再アップロード、またはGit連携ならpush）

仕様：
- 送るのはストローク座標と命のシードだけ。カメラ映像・写真は送信しない
- イベントはバッチごとに別KVキーへ追記し、1秒ポーリングで差分同期（競合で他人の線を上書きしない）
- ルームTTL約2時間、参加者TTL2分（ハートビートで延長）
- 権限はルーム作成者が「みんなで書く／観覧のみ」を切替可能（作成者トークンで認証、サーバー側でも強制）
- 参加者ごとに色を自動割当、参加人数を表示
- QRコードは `qr.js`（自前実装、外部API不使用）でその場生成
