/* カキウゴク計測（GA4/GTM）。個人情報・入力内容・描画内容は送らない。
   イベント: kaki_born / checkout_click(plan,audience) / business_lp_view /
             business_mode_view / contact_form_submit / page_view(GTM側) */
(function () {
  var cfg = window.KAKI_ANALYTICS || {};
  window.dataLayer = window.dataLayer || [];
  function push(obj) { window.dataLayer.push(obj); }

  var path = location.pathname;
  var params = new URLSearchParams(location.search);
  var isBusiness = path.indexOf("/business") === 0 || params.get("business") === "1";
  var pageType = isBusiness ? "business"
    : path.indexOf("/lp") === 0 ? "personal_lp"
    : path === "/" ? "app" : "content";
  push({ page_type: pageType, audience: isBusiness ? "business" : "personal" });

  if (cfg.GTM_ID) {
    (function (w, d, s, l, i) {
      w[l] = w[l] || []; w[l].push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
      var f = d.getElementsByTagName(s)[0], j = d.createElement(s), dl = l !== "dataLayer" ? "&l=" + l : "";
      j.async = true; j.src = "https://www.googletagmanager.com/gtm.js?id=" + i + dl;
      f.parentNode.insertBefore(j, f);
    })(window, document, "script", "dataLayer", cfg.GTM_ID);
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (path.indexOf("/business") === 0) push({ event: "business_lp_view" });
    if (params.get("business") === "1") push({ event: "business_mode_view" });

    document.addEventListener("kaki:born", function () {
      push({ event: "kaki_born", audience: isBusiness ? "business" : "personal" });
    });

    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("[data-checkout-plan]");
      if (!btn) return;
      var plan = btn.getAttribute("data-checkout-plan") || "";
      push({
        event: "checkout_click",
        plan: plan,
        audience: plan.indexOf("biz_") === 0 ? "business" : "personal"
      });
    }, true);

    document.addEventListener("submit", function (e) {
      var form = e.target;
      if (form && form.action && form.action.indexOf("formspree.io") !== -1) {
        push({ event: "contact_form_submit", audience: "business" });
      }
    }, true);
  });
})();
