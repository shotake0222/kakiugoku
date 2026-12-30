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
