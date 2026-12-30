/* カキウゴク計測設定（2026-12-30）
   GA4プロパティ・GTMコンテナ作成後、GTM_IDにコンテナID（GTM-XXXXXXX）を入れるだけで全ページ計測開始。
   GA4測定ID（G-XXXXXXXXXX）はGTM側のGoogleタグに設定する。
   独自ドメイン切替時（2027-01-01）: このファイルのIDはそのまま使える。GA4データストリームのURLと
   Search Consoleプロパティを新ドメインへ差替・追加すること。 */
window.KAKI_ANALYTICS = {
  GTM_ID: "GTM-5RP3SJHB",      /* 例: "GTM-XXXXXXX" */
  GA4_ID: "G-ET9P7XDL18"       /* 記録用。例: "G-XXXXXXXXXX"（GTM経由で発火） */
};
