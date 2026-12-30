/* カキウゴク サイネージ計測クライアント
   window.KakiMetrics.track(type, seconds) で /api/metrics へ送信する。
   type: 'draw'（描画）/ 'born'（キャラの誕生）/ 'qr'（QR参加）/ 'session'（滞在秒数）
   displayId は URL ?displayId= か localStorage 'kakiDisplayId'（無ければ 'default'）。
   本体イベント kaki:stroke / kaki:born / kaki:qrjoin を購読して自動送信する。
   個人情報は送らない。送信失敗しても本体を壊さない（全て握りつぶす）。 */
(function () {
  "use strict";
  var TYPES = { draw: 1, born: 1, qr: 1, session: 1 };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var displayId = "default";
  try {
    var q = new URLSearchParams(location.search).get("displayId");
    if (q && /^[A-Za-z0-9_-]{1,40}$/.test(q)) { displayId = q; lsSet("kakiDisplayId", q); }
    else {
      var saved = lsGet("kakiDisplayId");
      if (saved && /^[A-Za-z0-9_-]{1,40}$/.test(saved)) displayId = saved;
    }
  } catch (e) {}

  function send(payload) {
    try {
      var body = JSON.stringify(payload);
      if (navigator.sendBeacon) {
        var blob = new Blob([body], { type: "application/json" });
        if (navigator.sendBeacon("/api/metrics", blob)) return;
      }
      fetch("/api/metrics", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: body,
        keepalive: true,
      }).catch(function () {});
    } catch (e) { /* 計測失敗で本体を止めない */ }
  }

  /* 描画は頻度が高いので5秒分をまとめて count で送る */
  var pendingDraw = 0;
  var drawTimer = null;
  function flushDraw() {
    if (drawTimer) { clearTimeout(drawTimer); drawTimer = null; }
    if (pendingDraw > 0) {
      var n = Math.min(pendingDraw, 100);
      pendingDraw -= n;
      send({ displayId: displayId, type: "draw", count: n });
      if (pendingDraw > 0) flushDraw();
    }
  }

  function track(type, seconds) {
    try {
      if (!TYPES[type]) return;
      if (type === "draw") {
        pendingDraw++;
        if (!drawTimer) drawTimer = setTimeout(flushDraw, 5000);
        return;
      }
      var payload = { displayId: displayId, type: type };
      if (type === "session") {
        var s = Math.round(Number(seconds) || 0);
        if (s <= 0) return;
        payload.seconds = Math.min(s, 86400);
      }
      send(payload);
    } catch (e) {}
  }

  /* 本体イベント購読 */
  try {
    document.addEventListener("kaki:stroke", function () { track("draw"); });
    document.addEventListener("kaki:born", function () { track("born"); });
    document.addEventListener("kaki:qrjoin", function () { track("qr"); });
  } catch (e) {}

  /* セッション時間：表示中区間を visibilitychange / pagehide で送る（二重送信なし） */
  var segmentStart = (document.visibilityState === "hidden") ? null : Date.now();
  function flushSession() {
    flushDraw();
    if (segmentStart == null) return;
    var sec = (Date.now() - segmentStart) / 1000;
    segmentStart = null;
    if (sec >= 1) track("session", sec);
  }
  try {
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") flushSession();
      else if (segmentStart == null) segmentStart = Date.now();
    });
    window.addEventListener("pagehide", flushSession);
  } catch (e) {}

  window.KakiMetrics = {
    track: track,
    flush: flushSession,
    getDisplayId: function () { return displayId; },
    setDisplayId: function (id) {
      if (id && /^[A-Za-z0-9_-]{1,40}$/.test(id)) { displayId = id; lsSet("kakiDisplayId", id); }
      return displayId;
    },
  };
})();
