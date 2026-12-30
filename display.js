/* カキウゴク ディスプレイモード（サイネージ）
   ?display=1 で起動。街中・店舗ディスプレイの前に立つ人の指先を
   インカメラ／外付けUSBカメラ／別カメラで追跡し、その画面上に描く。
   - 全画面表示（Fullscreen API、最初のタップでも全画面化）
   - アトラクト：人がいない間は擬似体験デモをループ＋誘導表示
   - 指検出で即描画モード、無操作で自動リセットして次の人へ
   - QR常時表示（みんなで書くルーム。KV未設定時はサイトURLにフォールバック）
   - カメラ映像は初期値で非表示（線だけ）。設定パネルで切替・カメラ選択 */
(function(){
"use strict";
var params=new URLSearchParams(location.search);
if(params.get('display')!=='1')return;
var app=window.KakiApp;
if(!app)return;

document.body.classList.add('display-mode');
if(params.get('business')==='1'){
  document.body.classList.add('business-mode');
  var am=document.querySelector('.attract-main'),as=document.querySelector('.attract-sub');
  if(am)am.textContent='指をかざして描いてみてください';
  if(as)as.textContent='描いた線がこの画面に表示されます';
}
var ui=document.getElementById('displayUI');
var attract=document.getElementById('attract');
var qrCanvas=document.getElementById('displayQr');
var qrLabel=document.getElementById('displayQrLabel');
var settingsBtn=document.getElementById('displaySettingsBtn');
var settings=document.getElementById('displaySettings');
var camSelect=document.getElementById('camSelect');
var videoToggle=document.getElementById('videoToggle');
var mirrorToggle=document.getElementById('mirrorToggle');
var idleSelect=document.getElementById('idleSelect');
ui.hidden=false;

var idleSec=45;
try{
  var savedIdle=parseInt(localStorage.getItem('kakiDisplayIdle')||'',10);
  if(savedIdle>=15&&savedIdle<=300){idleSec=savedIdle;idleSelect.value=String(savedIdle);}
}catch(e){}
var lastActivity=Date.now();
var personPresent=false;

function lsGet(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function lsSet(k,v){try{localStorage.setItem(k,v);}catch(e){}}

/* ---- サイネージCMS設定（/api/cms） ----
   ディスプレイIDは ?displayId= か localStorage 'kakiDisplayId'（無ければ default）。
   誘導文・サブ文・テーマ色・ロゴ文字・稼働時間を適用し、5分ごとに再取得して
   管理画面からの「一括配信」を再読み込みなしで反映する。
   取得失敗・未設定時は現行動作のまま（何も変えない）。 */
var cmsDisplayId='default';
(function(){
  var q=params.get('displayId');
  if(q&&/^[A-Za-z0-9_-]{1,40}$/.test(q)){cmsDisplayId=q;lsSet('kakiDisplayId',q);}
  else{
    var saved=lsGet('kakiDisplayId');
    if(saved&&/^[A-Za-z0-9_-]{1,40}$/.test(saved))cmsDisplayId=saved;
  }
})();
var cmsCfg=null;
var cmsClosed=false;
function cmsInHours(cfg){
  if(!cfg||cfg.enabled===false)return false;
  var open=cfg.openTime||'',close=cfg.closeTime||'';
  if(!open||!close||open===close)return true; /* 未設定・同時刻は終日稼働 */
  var now=new Date();
  var cur=('0'+now.getHours()).slice(-2)+':'+('0'+now.getMinutes()).slice(-2);
  if(open<close)return cur>=open&&cur<close;
  return cur>=open||cur<close; /* 深夜跨ぎ（例 18:00〜02:00） */
}
function cmsApplyTexts(){
  var am=document.querySelector('.attract-main'),as=document.querySelector('.attract-sub');
  if(cmsClosed){
    if(am)am.textContent='本日の受付は終了しました';
    if(as)as.textContent='またのお越しをお待ちしております';
  }else if(cmsCfg){
    if(am&&cmsCfg.attractMain)am.textContent=cmsCfg.attractMain;
    if(as&&cmsCfg.attractSub)as.textContent=cmsCfg.attractSub;
  }
}
function cmsCheckClosed(){
  if(!cmsCfg)return;
  var closed=!cmsInHours(cmsCfg);
  if(closed!==cmsClosed){
    cmsClosed=closed;
    cmsApplyTexts();
    var qrCard=document.getElementById('displayQrCard');
    if(qrCard)qrCard.style.display=cmsClosed?'none':'';
    if(cmsClosed){
      attract.hidden=false;
      if(app.isDemoOn())app.stopDemo(true);
    }else if(!personPresent){
      startAttract();
    }
  }else if(cmsClosed){
    attract.hidden=false; /* 終了中は誘導表示を出し続ける */
    if(app.isDemoOn())app.stopDemo(true);
  }
}
function cmsApply(cfg){
  /* CMS未保存（全体設定なし・このディスプレイ未登録）なら現行表示を維持 */
  if(!cfg||(!cfg.found&&!cfg.updatedAt))return;
  cmsCfg=cfg;
  if(cfg.themeColor&&/^#[0-9a-fA-F]{6}$/.test(cfg.themeColor)){
    document.documentElement.style.setProperty('--accent',cfg.themeColor);
    document.documentElement.style.setProperty('--kaki-theme',cfg.themeColor);
    attract.style.background=cfg.themeColor;
  }
  if(cfg.logoText){
    var badge=document.getElementById('cmsLogo');
    if(!badge){
      badge=document.createElement('div');
      badge.id='cmsLogo';
      badge.style.cssText='font-size:clamp(14px,2vw,22px);font-weight:900;letter-spacing:.12em;opacity:.92;margin-bottom:6px';
      attract.insertBefore(badge,attract.firstChild);
    }
    badge.textContent=cfg.logoText;
    var logo=document.querySelector('.logo');
    if(logo){
      for(var i=0;i<logo.childNodes.length;i++){
        if(logo.childNodes[i].nodeType===3){logo.childNodes[i].nodeValue=cfg.logoText;break;}
      }
    }
  }
  cmsClosed=!cmsInHours(cfg);
  cmsApplyTexts();
  var qrCard=document.getElementById('displayQrCard');
  if(qrCard)qrCard.style.display=cmsClosed?'none':'';
  if(cmsClosed){
    attract.hidden=false;
    if(app.isDemoOn())app.stopDemo(true);
  }
}
function cmsRefresh(){
  return fetch('/api/cms?display='+encodeURIComponent(cmsDisplayId),{cache:'no-store'})
    .then(function(r){return r.ok?r.json():null;})
    .then(function(cfg){if(cfg&&cfg.ok)cmsApply(cfg);})
    .catch(function(){/* 取得失敗時は現行動作 */});
}
cmsRefresh();
setInterval(cmsRefresh,5*60*1000); /* 一括配信の反映 */
setInterval(cmsCheckClosed,10000); /* 稼働時間の開始・終了を検知 */
window.KakiDisplayCms={
  displayId:cmsDisplayId,
  refresh:cmsRefresh,
  getConfig:function(){return cmsCfg;},
  isClosed:function(){return cmsClosed;}
};

/* ---- 初期設定：映像なし（プライバシー配慮）・鏡像オン ---- */
var savedVideo=lsGet('kakiDisplayVideo');
videoToggle.checked=savedVideo==='1';
app.setVideoVisible(videoToggle.checked);
var savedMirror=lsGet('kakiDisplayMirror');
mirrorToggle.checked=savedMirror!=='0';
app.setMirror(mirrorToggle.checked);

/* ---- QR常時表示 ---- */
function drawQr(url,label){
  if(window.KakiQR&&url){
    try{window.KakiQR.draw(qrCanvas,url);}catch(e){}
  }
  if(label)qrLabel.textContent=label;
}
drawQr(location.origin+'/','スマホで続きを描く／みんなで書く');
/* みんなで書くルームを発行してQRを差し替え（失敗時はサイトURLのまま） */
app.createWatch({silent:true}).then(function(code){
  var url=app.getWatchUrl();
  if(code&&url)drawQr(url,'スマホで続きを描く／みんなで書く（ルーム '+code+'）');
  /* createWatchがデモを止めていたらアトラクトを再開 */
  if(!personPresent&&!app.isDemoOn()&&!app.isBorn())startAttract();
}).catch(function(){});

/* ---- アトラクト／リセット ---- */
function startAttract(){
  attract.hidden=false;
  if(!app.isDemoOn())app.startDemo(true);
}
function resetForNext(){
  app.clearAll();
  lastActivity=Date.now();
  startAttract();
}
startAttract();

app.onActivity(function(){lastActivity=Date.now();});
app.onFinger(function(present){
  if(present){
    lastActivity=Date.now();
    if(!personPresent){
      personPresent=true;
      attract.hidden=true;
      if(app.isDemoOn())app.stopDemo(true); /* デモの線を消して本人の描画へ */
    }
  }else{
    personPresent=false;
  }
});
/* タッチ／マウス操作も活動として数える */
['pointerdown','pointermove','keydown'].forEach(function(ev){
  document.addEventListener(ev,function(e){
    lastActivity=Date.now();
    if(ev==='pointerdown'&&e.target&&e.target.id==='draw')attract.hidden=true;
  },{passive:true});
});
setInterval(function(){
  if(cmsClosed)return; /* CMS稼働時間外は終了表示のまま */
  if(settings.hidden===false)return; /* 設定中はリセットしない */
  var idleFor=(Date.now()-lastActivity)/1000;
  if(idleFor>=idleSec){
    if(app.isBorn()||app.hasStrokes()||!app.isDemoOn())resetForNext();
    else{attract.hidden=false;lastActivity=Date.now();}
  }
},1000);

/* ---- カメラ選択（インカメ／外付けUSB／別カメラ） ---- */
function refreshCameraList(){
  return app.listCameras().then(function(cams){
    var current=app.getDeviceId()||lsGet('kakiCamDeviceId')||'';
    camSelect.innerHTML='';
    var auto=document.createElement('option');
    auto.value='';auto.textContent='前面カメラ（自動）';
    camSelect.appendChild(auto);
    cams.forEach(function(c){
      var o=document.createElement('option');
      o.value=c.deviceId;o.textContent=c.label;
      camSelect.appendChild(o);
    });
    camSelect.value=[].some.call(camSelect.options,function(o){return o.value===current;})?current:'';
    return cams;
  }).catch(function(){return[];});
}
function startSelectedCamera(){
  var deviceId=camSelect.value||lsGet('kakiCamDeviceId')||undefined;
  return app.startCamera({deviceId:deviceId,facing:'user'}).then(function(){
    app.setVideoVisible(videoToggle.checked);
    app.setMirror(mirrorToggle.checked);
    return refreshCameraList();
  });
}
camSelect.addEventListener('change',function(){
  lastActivity=Date.now();
  if(camSelect.value)lsSet('kakiCamDeviceId',camSelect.value);
  startSelectedCamera();
});
document.getElementById('camRefresh').addEventListener('click',function(){
  refreshCameraList();
});
videoToggle.addEventListener('change',function(){
  app.setVideoVisible(videoToggle.checked);
  lsSet('kakiDisplayVideo',videoToggle.checked?'1':'0');
});
mirrorToggle.addEventListener('change',function(){
  app.setMirror(mirrorToggle.checked);
  lsSet('kakiDisplayMirror',mirrorToggle.checked?'1':'0');
});
idleSelect.addEventListener('change',function(){
  idleSec=parseInt(idleSelect.value,10)||45;
  lsSet('kakiDisplayIdle',String(idleSec));
  lastActivity=Date.now();
});

/* カメラ自動起動（サイネージ端末では許可済み想定。失敗時は設定から再試行） */
refreshCameraList().then(startSelectedCamera);

/* ---- 設定パネル開閉 ---- */
settingsBtn.addEventListener('click',function(){
  settings.hidden=!settings.hidden;
  lastActivity=Date.now();
  if(!settings.hidden)refreshCameraList();
});
document.getElementById('displayCloseSettings').addEventListener('click',function(){
  settings.hidden=true;lastActivity=Date.now();
});

/* ---- 全画面 ---- */
function goFullscreen(){
  var el=document.documentElement;
  if(document.fullscreenElement)return;
  if(el.requestFullscreen)el.requestFullscreen().catch(function(){});
}
document.getElementById('fullscreenBtn').addEventListener('click',goFullscreen);
/* 最初のタップ／クリックで全画面化（ブラウザ仕様上、自動では入れない） */
document.addEventListener('pointerdown',function once(){
  document.removeEventListener('pointerdown',once);
  goFullscreen();
});
window.addEventListener('resize',function(){/* canvas再描画はapp.js側 */});
})();
