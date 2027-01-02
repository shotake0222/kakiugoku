/* カキウゴク Stripe課金クライアント
   [data-checkout-plan] ボタンでCheckoutへ。購入トークンはlocalStorage保持。
   window.KakiBilling: checkout(plan) / verify() / isPaid() / openPaywall() / claim() */
(function(){
"use strict";
var TOKEN_KEY="kakiEntitlementToken", INFO_KEY="kakiEntitlementInfo", TRIAL_KEY="kakiFreeVideoUsed";
var PLANS={
  personal_pass:{label:"24時間",price:"300円",desc:"今日の1台を残したいとき"},
  personal_monthly:{label:"月額",price:"480円／月",desc:"おもちゃ箱も入れ放題",reco:true},
  personal_annual:{label:"年額",price:"4,800円／年",desc:"月額と同じ内容で2か月分お得"}
};
function toast(msg){var t=document.createElement("div");t.className="toast";t.textContent=msg;document.body.appendChild(t);setTimeout(function(){t.remove();},2600);}
function getToken(){try{return localStorage.getItem(TOKEN_KEY)||"";}catch(e){return "";}}
function getInfo(){try{return JSON.parse(localStorage.getItem(INFO_KEY)||"null");}catch(e){return null;}}
function save(token,info){try{if(token)localStorage.setItem(TOKEN_KEY,token);if(info)localStorage.setItem(INFO_KEY,JSON.stringify(info));}catch(e){}}
function isPaidLocal(){var i=getInfo();return !!(i&&i.active&&i.expiresAt>Date.now()/1000&&getToken());}
function trialUsed(){try{return localStorage.getItem(TRIAL_KEY)==="1";}catch(e){return false;}}
function markTrialUsed(){try{localStorage.setItem(TRIAL_KEY,"1");}catch(e){}}

async function checkout(plan,btn){
  if(btn){btn.disabled=true;btn.dataset.label=btn.textContent;btn.textContent="決済ページへ移動中…";}
  try{
    var res=await fetch("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({plan:plan})});
    var data=await res.json().catch(function(){return{};});
    if(!res.ok||!data.url)throw new Error(data.message||"決済ページを作成できませんでした");
    location.href=data.url;
  }catch(e){
    toast(e.message||"決済に進めませんでした");
    if(btn){btn.disabled=false;btn.textContent=btn.dataset.label||"購入する";}
  }
}
async function verify(){
  var token=getToken();if(!token)return null;
  try{
    var res=await fetch("/api/entitlement?token="+encodeURIComponent(token));
    if(!res.ok){save(null,{active:false});return null;}
    var info=await res.json();save(null,info);renderStatus();return info;
  }catch(e){return getInfo();}
}
async function claim(){
  var q=new URLSearchParams(location.search);
  var sessionId=q.get("session_id"),magic=q.get("magic");
  if(magic){
    var r1=await fetch("/api/entitlement?magic="+encodeURIComponent(magic));
    var d1=await r1.json().catch(function(){return{};});
    if(r1.ok&&d1.token){save(d1.token,d1.entitlement);return d1;}
    throw new Error("復旧リンクが無効か期限切れです");
  }
  if(sessionId){
    var r2=await fetch("/api/checkout?session_id="+encodeURIComponent(sessionId));
    var d2=await r2.json().catch(function(){return{};});
    if(r2.ok&&d2.paid){if(d2.token)save(d2.token,d2.entitlement);else if(d2.entitlement)save(null,d2.entitlement);return d2;}
    throw new Error("支払いを確認できませんでした。完了メールを確認のうえ、時間をおいて再度開いてください");
  }
  return null;
}
function fmtDate(sec){var d=new Date(sec*1000);return d.getFullYear()+"/"+(d.getMonth()+1)+"/"+d.getDate();}
function renderStatus(){
  var info=getInfo(),paid=isPaidLocal();
  document.querySelectorAll("[data-billing-status]").forEach(function(el){
    el.textContent=paid?("購入済み："+(PLANS[info.plan]?PLANS[info.plan].label:info.plan)+"（"+fmtDate(info.expiresAt)+"まで有効）")
      :(trialUsed()?"描いて遊ぶのは無料です":"描いて遊ぶのは無料です");
  });
}
function openPaywall(){
  closePaywall();
  var wrap=document.createElement("div");wrap.className="paywall";wrap.id="kakiPaywall";
  wrap.setAttribute("role","dialog");wrap.setAttribute("aria-label","プラン選択");
  var cards=Object.keys(PLANS).map(function(id){
    var p=PLANS[id];
    return '<button type="button" class="paywall-plan'+(p.reco?" reco":"")+'" data-checkout-plan="'+id+'">'
      +(p.reco?'<span class="paywall-badge">おすすめ</span>':"")
      +"<b>"+p.label+"</b><span class=\"paywall-price\">"+p.price+"</span><small>"+p.desc+"</small></button>";
  }).join("");
  wrap.innerHTML='<div class="paywall-box"><button type="button" class="paywall-close" aria-label="閉じる">×</button>'
    +"<h2>スタジオパス</h2>"
    +"<p>描いて遊ぶのはずっと無料です。スタジオパスでは、名前の入らない高画質の動画、ペーパークラフトの印刷、3Dプリント用データ、おもちゃ箱（60体まで）が使えます。</p>"
    +'<div class="paywall-grid">'+cards+"</div>"
    +'<p class="paywall-note">決済はStripe（カード等）。価格は税込。'
    +'<a href="/terms/#tokushoho">特定商取引法に基づく表示・返金について</a></p>'
    +'<form class="paywall-restore"><label>購入済みの復旧（メール）<input type="email" name="email" placeholder="購入時のメールアドレス"></label>'
    +'<button type="submit">復旧リンクを送る</button></form></div>';
  document.body.appendChild(wrap);
  wrap.addEventListener("click",function(e){if(e.target===wrap||e.target.classList.contains("paywall-close"))closePaywall();});
  wrap.querySelector(".paywall-restore").addEventListener("submit",async function(e){
    e.preventDefault();
    var email=e.target.email.value;
    await fetch("/api/entitlement",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:email})}).catch(function(){});
    toast("購入記録がある場合は、復旧リンクをメールで送ります");
  });
}
function closePaywall(){var w=document.getElementById("kakiPaywall");if(w)w.remove();}
document.addEventListener("click",function(e){
  var btn=e.target.closest("[data-checkout-plan]");
  if(btn){e.preventDefault();checkout(btn.getAttribute("data-checkout-plan"),btn);}
});
window.KakiBilling={checkout:checkout,verify:verify,claim:claim,isPaid:isPaidLocal,openPaywall:openPaywall,
  trialUsed:trialUsed,markTrialUsed:markTrialUsed,getInfo:getInfo,renderStatus:renderStatus};
document.addEventListener("DOMContentLoaded",function(){renderStatus();if(getToken())verify();});
})();
