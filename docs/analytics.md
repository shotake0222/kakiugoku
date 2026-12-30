# カキウゴク GA4・GTM・Search Console 台帳（2026-12-30）

- 対象: https://kakiugoku.pages.dev/（本体・個人LP /lp/・法人LP /business/・法人モード ?business=1）
- アカウント: harahetta222@gmail.com
- 構成: GA4プロパティ1つ＋GTMコンテナ1つ。page_type / audience（personal・business）で個人/法人を区別。
- 実装済み（ソース）: analytics-config.js（ID設定）＋analytics.js（GTM読込＋イベント）を
  本体・lp・business・guide・about・privacy・terms・developers の8ページheadに設置。
  admin / embed / checkout は計測対象外。
- イベント: kaki_born（キャラ誕生）、checkout_click（plan・audience付き）、
  business_lp_view、business_mode_view、contact_form_submit。個人情報・入力・描画は送らない。
- プライバシー: GA4/GTM外部送信を明記済み。

## ブラウザ作業で必要な手順（未実施）
1. GA4プロパティ「カキウゴク」新規作成、ウェブストリーム https://kakiugoku.pages.dev/ → 測定ID G-XXXXXXXXXX 取得。
2. GTMコンテナ「カキウゴク」新規作成 → コンテナID GTM-XXXXXXX 取得。
3. GTMにGoogleタグ（GA4測定ID）＋上記カスタムイベント用GA4イベントタグ・トリガー作成、公開。
4. analytics-config.js の GTM_ID / GA4_ID にID記入 → GitHub push → 自動デプロイ。
5. 本番でGTM発火・GA4リアルタイム（page_view・kaki_born・checkout_click）確認。
6. Search Console: https://kakiugoku.pages.dev/ をURLプレフィックス登録、HTMLタグ所有権確認
   （確認用metaタグをindex.html headへ追加）、sitemap.xml 送信。

## ID記録（作成後に記入）
- GA4測定ID: （未作成）
- GTMコンテナID: （未作成）
- Search Console: （未登録）

## 2027-01-01 独自ドメイン切替時の差替箇所
- analytics-config.js のIDはそのまま使用可（タグ再設置不要）。
- GA4ウェブストリームのURLを新ドメイン（kakiugoku.com候補）へ変更。
- Search Consoleに新ドメインをドメインプロパティで追加、サイトマップ再送信、アドレス変更ツール。
- sitemap.xml / robots.txt / canonical / og:url のドメイン置換（runbook側）。
