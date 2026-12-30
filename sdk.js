/* カキウゴク SDK — 他サイトへの組み込み用
 *
 * 使い方1（scriptタグを置くだけ。その位置にiframeが入る）:
 *   <script src="https://kakiugoku.pages.dev/sdk.js" data-kakiugoku
 *           data-theme="pop" data-height="480"></script>
 *   data-theme: "pop" | "calm"（省略時 pop）
 *   data-height: iframeの高さpx（省略時 480）
 *   data-width: iframeの幅（省略時 "100%"。数値はpx）
 *   data-color: 初期ペン色 "#e4572e" 形式（任意）
 *   data-on-born: キャラ誕生時に呼ぶグローバル関数名（任意。引数は life）
 *
 * 使い方2（JavaScriptから）:
 *   <script src="https://kakiugoku.pages.dev/sdk.js"></script>
 *   <div id="kaki"></div>
 *   <script>
 *     var kaki = KakiugokuSDK.create("#kaki", {
 *       theme: "calm", height: 480,
 *       onBorn: function (life) { console.log(life.name, life.seed); },
 *       onReady: function () {}
 *     });
 *     kaki.clear(); kaki.blow(); kaki.setTheme("pop"); kaki.destroy();
 *   </script>
 *
 * postMessage 仕様:
 *   親 → iframe: {type:"kaki:clear"} / {type:"kaki:blow", seed?, color?} / {type:"kaki:theme", theme}
 *   iframe → 親: {type:"kaki:ready", theme} / {type:"kaki:born", life:{name,title,species,seed}, color}
 * 受信側は event.source が自分のiframeであることと type を確認する（originは緩やかに扱う）。
 */
(function () {
  "use strict";
  var VERSION = "1.0.0";
  var DEFAULT_BASE = "https://kakiugoku.pages.dev";

  function scriptBase() {
    var s = document.currentScript;
    if (s && s.src) {
      try { return new URL(s.src).origin; } catch (e) { /* fallthrough */ }
    }
    return DEFAULT_BASE;
  }
  var BASE = scriptBase();

  function validTheme(t) { return t === "calm" ? "calm" : "pop"; }
  function validColor(c) {
    return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null;
  }
  function clampHeight(h) {
    var n = parseInt(h, 10);
    if (!isFinite(n)) return 480;
    return Math.max(240, Math.min(1200, n));
  }
  function widthCss(w) {
    if (w == null || w === "") return "100%";
    if (typeof w === "number") return Math.max(200, Math.min(2000, w)) + "px";
    var s = String(w);
    return /^\d+$/.test(s) ? s + "px" : s; // "100%" 等はそのまま
  }

  function create(el, opts) {
    opts = opts || {};
    var container = typeof el === "string" ? document.querySelector(el) : el;
    if (!container) throw new Error("KakiugokuSDK.create: element not found: " + el);

    var base = (opts.baseUrl || BASE).replace(/\/+$/, "");
    var theme = validTheme(opts.theme);
    var color = validColor(opts.color);
    var src = base + "/embed/?theme=" + theme + (color ? "&color=" + encodeURIComponent(color) : "");

    var iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.title = "カキウゴク — 描いた線からキャラが生まれる";
    iframe.loading = "lazy";
    iframe.setAttribute("allow", "clipboard-write");
    iframe.style.cssText =
      "display:block;width:" + widthCss(opts.width) + ";height:" + clampHeight(opts.height) + "px;" +
      "max-width:100%;border:0;border-radius:16px;background:transparent;";

    var ready = false;
    var queue = [];
    var destroyed = false;

    function send(msg) {
      if (destroyed) return;
      if (!ready || !iframe.contentWindow) { queue.push(msg); return; }
      iframe.contentWindow.postMessage(msg, base);
    }

    function onMessage(ev) {
      if (destroyed || ev.source !== iframe.contentWindow) return;
      var d = ev.data;
      if (!d || typeof d.type !== "string") return;
      if (d.type === "kaki:ready") {
        ready = true;
        var pending = queue.splice(0, queue.length);
        pending.forEach(function (m) { iframe.contentWindow.postMessage(m, base); });
        if (typeof opts.onReady === "function") opts.onReady();
        dispatch("kaki:ready", d);
      } else if (d.type === "kaki:born") {
        if (typeof opts.onBorn === "function") opts.onBorn(d.life || {}, d);
        dispatch("kaki:born", d);
      }
    }
    function dispatch(type, detail) {
      try { container.dispatchEvent(new CustomEvent(type, { detail: detail, bubbles: true })); } catch (e) { /* 古い環境は無視 */ }
    }
    window.addEventListener("message", onMessage);
    container.appendChild(iframe);

    return {
      iframe: iframe,
      clear: function () { send({ type: "kaki:clear" }); },
      blow: function (blowOpts) {
        blowOpts = blowOpts || {};
        var msg = { type: "kaki:blow" };
        if (blowOpts.seed != null) msg.seed = blowOpts.seed;
        var c = validColor(blowOpts.color);
        if (c) msg.color = c;
        send(msg);
      },
      setTheme: function (t) {
        theme = validTheme(t);
        send({ type: "kaki:theme", theme: theme });
      },
      destroy: function () {
        destroyed = true;
        window.removeEventListener("message", onMessage);
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      },
    };
  }

  function autoInit() {
    var scripts = document.querySelectorAll("script[data-kakiugoku]");
    Array.prototype.forEach.call(scripts, function (s) {
      if (s.getAttribute("data-kakiugoku-done")) return;
      s.setAttribute("data-kakiugoku-done", "1");
      var holder = document.createElement("div");
      holder.className = "kakiugoku-embed";
      if (s.parentNode) s.parentNode.insertBefore(holder, s.nextSibling);
      var onBornName = s.getAttribute("data-on-born");
      create(holder, {
        theme: s.getAttribute("data-theme"),
        height: s.getAttribute("data-height"),
        width: s.getAttribute("data-width"),
        color: s.getAttribute("data-color"),
        onBorn: onBornName
          ? function (life, detail) {
              var fn = window[onBornName];
              if (typeof fn === "function") fn(life, detail);
            }
          : null,
      });
    });
  }

  window.KakiugokuSDK = { create: create, autoInit: autoInit, version: VERSION };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoInit);
  } else {
    autoInit();
  }
})();
