(function(){
"use strict";
var stage=document.getElementById('stage'),canvas=document.getElementById('draw'),ctx=canvas.getContext('2d');
var video=document.getElementById('cam'),demoBg=document.getElementById('demoBg');
var hud=document.getElementById('hud'),verdict=document.getElementById('verdict');
var creatureEl=document.getElementById('creature'),ring=document.getElementById('fingerRing');
var mainBtn=document.getElementById('mainBtn'),camBtn=document.getElementById('camBtn'),flipBtn=document.getElementById('flipBtn');
var undoBtn=document.getElementById('undoBtn'),clearBtn=document.getElementById('clearBtn');
var changeBtn=document.getElementById('changeBtn'),shareBtn=document.getElementById('shareBtn');
var videoBtn=document.getElementById('videoBtn'),hiresBtn=document.getElementById('hiresBtn');
var widthRange=document.getElementById('widthRange'),swatchesEl=document.getElementById('swatches');
var COLORS=['#e4572e','#1b998b','#7b4ba8','#f2b705','#e5488c','#173f5f','#2e9e4f','#d64541','#3a7bd5','#8a5a2b'];
var color=COLORS[0],strokes=[],current=null,born=null,camStream=null,facing='environment',hands=null,handsBusy=false,fingerStroke=null;
var stopAnim=null;
var mode='life',wbStrokes=[],wbTool='pen',wbImgObj=null;
var BUSINESS=new URLSearchParams(location.search).get('business')==='1';
/* AI補正：個人は強寄り、法人ホワイトボードは図形補正が効く強が初期値 */
var correctLevel='strong',symmetryOn=false,eraserOn=false;
try{
  var savedCorrect=localStorage.getItem('kakiCorrect');
  if(savedCorrect==='off'||savedCorrect==='weak'||savedCorrect==='strong')correctLevel=savedCorrect;
  symmetryOn=localStorage.getItem('kakiSymmetry')==='1';
}catch(e){}
var fingerCb=null,fingerPointCb=null,activityCb=null,mirrorOverride=null,videoVisible=true,currentDeviceId=null;
/* 描画範囲ゲイン: 中央80%（1.25）既定。手が画面端まではみ出さなくても端まで描ける */
var fingerGain=1.25;
try{var savedGain=parseFloat(localStorage.getItem('kakiGain'));
  if([1,1.25,1.45].indexOf(savedGain)>=0)fingerGain=savedGain;}catch(e){}
/* 指フォーカス本数: 通常（スマホ）既定1本、ディスプレイ（サイネージ）既定4本。
   保存キーも分けて、サイネージ側の設定がスマホ側に漏れないようにする */
var IS_DISPLAY=new URLSearchParams(location.search).get('display')==='1';
var fingerCount=IS_DISPLAY?4:1;
try{var savedFingers=parseInt(localStorage.getItem(IS_DISPLAY?'kakiFingersDisplay':'kakiFingers'),10);
  if([1,2,4].indexOf(savedFingers)>=0)fingerCount=savedFingers;}catch(e){}
function noteActivity(kind){if(activityCb)activityCb(kind);}
function isMirrored(){return mirrorOverride!==null?mirrorOverride:facing==='user';}

COLORS.forEach(function(c,i){
  var b=document.createElement('button');b.type='button';b.className='swatch'+(i===0?' sel':'');
  b.style.background=c;b.setAttribute('aria-label','色 '+c);
  b.addEventListener('click',function(){color=c;if(eraserOn)setEraser(false);[].forEach.call(swatchesEl.children,function(x){x.classList.remove('sel')});b.classList.add('sel');toast('色を変えました');if(born)showLife(born.seed);});
  swatchesEl.appendChild(b);
});
function emitKaki(type,detail){try{document.dispatchEvent(new CustomEvent(type,{detail:detail||{}}));}catch(e){}}
function toast(msg){var t=document.createElement('div');t.className='toast';t.textContent=msg;document.body.appendChild(t);setTimeout(function(){t.remove()},2200);}
function resize(){var r=stage.getBoundingClientRect(),d=window.devicePixelRatio||1;canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);redraw();}
window.addEventListener('resize',resize);
function drawStrokeList(x,W,H,list){
  x.lineCap='round';x.lineJoin='round';
  list.forEach(function(s){
    if(s.pts.length<2)return;
    x.globalCompositeOperation=s.tool==='eraser'?'destination-out':'source-over';
    x.globalAlpha=s.tool==='marker'?.35:1;
    x.strokeStyle=s.color;x.lineWidth=s.width*(W/stage.clientWidth)*(s.tool==='marker'?2.2:s.tool==='eraser'?2.6:1);
    x.beginPath();
    if(s.pts.length>2){ /* 中点二次ベジェで曲線を滑らかに */
      x.moveTo(s.pts[0].x*W,s.pts[0].y*H);
      for(var i=1;i<s.pts.length-1;i++){var mx=(s.pts[i].x+s.pts[i+1].x)/2*W,my=(s.pts[i].y+s.pts[i+1].y)/2*H;x.quadraticCurveTo(s.pts[i].x*W,s.pts[i].y*H,mx,my);}
      var lp=s.pts[s.pts.length-1];x.lineTo(lp.x*W,lp.y*H);
    }else s.pts.forEach(function(p,i){var px=p.x*W,py=p.y*H;i?x.lineTo(px,py):x.moveTo(px,py);});
    x.stroke();
  });
  x.globalAlpha=1;x.globalCompositeOperation='source-over';
}
function redraw(){
  updateMainBtn();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  var activeFinger=(typeof ftState!=='undefined'&&ftState&&ftState.fingers)
    ?ftState.fingers.map(function(fs){return fs.stroke;}).filter(function(s){return s&&s!==current;})
    :(fingerStroke&&fingerStroke!==current?[fingerStroke]:[]);
  drawStrokeList(ctx,canvas.width,canvas.height,
    (mode==='board'?wbStrokes:strokes).concat(activeFinger).concat(current?[current]:[]));
  /* 指描画中、直線らしければ始点→現在点の直線ガイドを表示（複数指ぶん） */
  if(typeof ftLineFit==='function'){
    activeFinger.concat(current&&current.finger?[current]:[]).forEach(function(fs2){
      if(!fs2||fs2.pts.length<=6)return;
      var fit=ftLineFit(fs2.pts,stage.clientWidth/Math.max(1,stage.clientHeight));
      if(fit&&fit.linearity>.88&&fit.len>.1&&fit.maxDev<.05){
        ctx.save();ctx.strokeStyle='rgba(23,63,95,.55)';ctx.lineWidth=Math.max(2,canvas.width/300);
        ctx.setLineDash([canvas.width/60,canvas.width/90]);ctx.beginPath();
        ctx.moveTo(fit.p1.x*canvas.width,fit.p1.y*canvas.height);
        ctx.lineTo(fit.p2.x*canvas.width,fit.p2.y*canvas.height);ctx.stroke();ctx.restore();
      }
    });
  }
}
function makeStroke(pt){
  return mode==='board'
    ?{color:color,width:+widthRange.value,tool:wbTool,pts:pt?[pt]:[]}
    :{color:color,width:+widthRange.value,tool:eraserOn?'eraser':undefined,pts:pt?[pt]:[]};
}
function posFromEvent(e){var r=stage.getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};}
/* タッチ/マウスも複数ストローク前提：pointerdownで必ず新規、pointerupで確定。
   描画中の別ポインタ（2本目の指・掌）は無視し、線が誤接続しないようにする */
var activePointerId=null;
canvas.addEventListener('pointerdown',function(e){noteActivity('pointer');if(isViewing&&roomPerm!=='draw')return;if(activePointerId!==null)return;if(demoOn)stopDemo(true);activePointerId=e.pointerId;try{canvas.setPointerCapture(e.pointerId);}catch(err){}current=makeStroke(posFromEvent(e));});
canvas.addEventListener('pointermove',function(e){if(!current||e.pointerId!==activePointerId)return;current.pts.push(posFromEvent(e));redraw();});
/* ---- AI補正：描き終わりに整える（補正前→補正後のモーフ付き） ---- */
function morphStroke(s,from,to,finalPts){
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){s.pts=finalPts;redraw();return;}
  var t0=performance.now();
  (function step(t){
    var k=Math.min(1,((t||t0)-t0)/380),e=1-Math.pow(1-k,3);
    s.pts=from.map(function(p,i){return{x:p.x+(to[i].x-p.x)*e,y:p.y+(to[i].y-p.y)*e};});
    redraw();
    if(k<1)requestAnimationFrame(step);else{s.pts=finalPts;redraw();}
  })(t0);
}
function finishStroke(s){
  var list=mode==='board'?wbStrokes:strokes;
  if(s.finger&&s.tool!=='eraser'&&s.pts.length>2&&typeof ftSmoothPts==='function'){
    var aspF=stage.clientWidth/Math.max(1,stage.clientHeight);
    var straight=(correctLevel==='strong')?ftStraighten(s.pts,aspF):null;
    if(straight){s.rawPts=s.pts;s.corrected=true;s.correctLabel='まっすぐな線';s.pts=straight;
      list.push(s);queueWatch({t:'stroke',mode:mode,stroke:slimStroke(s)});
      return 'まっすぐな線に整えました';}
    s.pts=ftSmoothPts(s.pts);
  }
  if(window.KakiCorrect&&correctLevel!=='off'&&s.tool!=='eraser'&&s.pts.length>2){
    var aspect=stage.clientWidth/Math.max(1,stage.clientHeight);
    var res=window.KakiCorrect.correct(s.pts,s.tool==='marker'?'weak':correctLevel,
      {aspect:aspect,symmetry:symmetryOn,tool:s.tool,finger:!!s.finger});
    if(res.changed){
      s.rawPts=s.pts;s.corrected=true;s.correctLabel=res.label;
      var from=window.KakiCorrect._internals.resample(s.rawPts,80,false);
      var to=window.KakiCorrect._internals.resample(res.pts,80,false);
      s.pts=from;list.push(s);
      queueWatch({t:'stroke',mode:mode,stroke:slimStroke({color:s.color,width:s.width,tool:s.tool,pts:res.pts})});
      morphStroke(s,from,to,res.pts);
      return res.label;
    }
  }
  list.push(s);queueWatch({t:'stroke',mode:mode,stroke:slimStroke(s)});
  return null;
}
/* 描き終わりHUD：線が残っていて描き足せること（複数ストローク可）を明示する */
function strokeCount(){return (mode==='board'?wbStrokes:strokes).filter(function(s){return s.tool!=='eraser';}).length;}
function strokeDoneHud(label,source,tool){
  var n=strokeCount();
  if(tool==='eraser')return '消しゴム1回分を消しました。ひとつ戻すで戻せます。'+(mode==='board'?'描き足せます。':'線'+n+'本が残ってるよ。描き足せる／「キャラ誕生！」');
  if(mode==='board')return (label?'AI補正：'+label+'。':'')+'線'+n+'本。描き足せる／PNG保存・共有・コピー'+(label?'（戻すで補正前へ）':'');
  return (label?'AI補正：'+label+'。線'+n+'本、':'線'+n+'本が残ってるよ。')
    +(source==='finger'?'指を伸ばして描き足せる':'そのまま描き足せる')
    +'／「キャラ誕生！」'+(label?'（戻すで補正前へ）':'');
}
function endPointer(e){
  if(e&&activePointerId!==null&&e.pointerId!==activePointerId)return;
  activePointerId=null;
  if(current&&current.pts.length>1){
    var tool=current.tool,label=finishStroke(current);
    emitKaki('kaki:stroke',{mode:mode});
    hud.textContent=strokeDoneHud(label,'touch',tool);
  }
  current=null;redraw();
}
canvas.addEventListener('pointerup',endPointer);canvas.addEventListener('pointercancel',endPointer);
/* ひとつ戻すはストローク単位：補正済みはまず補正前に戻し、次でそのストロークを削除。
   消しゴムも1回分が1ストロークとして積まれるので、戻すと消した所がそのまま復活する */
undoBtn.addEventListener('click',function(){
  var list=mode==='board'?wbStrokes:strokes,last=list[list.length-1];
  if(!last){toast('戻せる線がありません');return;}
  if(last.corrected&&last.rawPts&&!last.reverted){
    last.pts=last.rawPts;last.reverted=true;
    queueWatch({t:'replace',mode:mode,stroke:slimStroke(last)});
    redraw();toast('補正前に戻しました');hud.textContent='補正前の線に戻しました。もう一度「ひとつ戻す」で線自体を消せます。';
    return;
  }
  var wasEraser=last.tool==='eraser';
  list.pop();queueWatch({t:'undo',mode:mode});redraw();
  toast(wasEraser?'消しゴムを戻しました':'ひとつ戻しました');
  hud.textContent=wasEraser?'消しゴム1回分を戻しました。線'+strokeCount()+'本が残ってるよ。描き足せます。'
    :'線を1本戻しました。残り'+strokeCount()+'本。描き足せます。';
});
/* AI補正UI（操作バー＋ディスプレイ設定） */
function setCorrectLevel(level,announce){
  correctLevel=level;
  try{localStorage.setItem('kakiCorrect',level);}catch(e){}
  [].forEach.call(document.querySelectorAll('.correct-btn[data-correct]'),function(b){
    b.classList.toggle('sel',b.getAttribute('data-correct')===level);
  });
  var sel=document.getElementById('correctSelectDisplay');if(sel)sel.value=level;
  var note=document.getElementById('correctNote');
  if(note)note.textContent=level==='off'?'補正なしでそのまま描けます'
    :level==='weak'?'線の震えだけ整えます':'円は正円、線はまっすぐ、図形まで整えます';
  if(announce)toast('AI補正：'+(level==='off'?'オフ':level==='weak'?'弱（震え除去）':'強（図形まで整える）'));
}
[].forEach.call(document.querySelectorAll('.correct-btn[data-correct]'),function(b){
  b.addEventListener('click',function(){setCorrectLevel(b.getAttribute('data-correct'),true);});
});
var symBtn=document.getElementById('symBtn');
function setSymmetry(on,announce){
  symmetryOn=!!on;
  try{localStorage.setItem('kakiSymmetry',symmetryOn?'1':'0');}catch(e){}
  if(symBtn){symBtn.classList.toggle('sel',symmetryOn);symBtn.setAttribute('aria-pressed',symmetryOn?'true':'false');}
  if(announce)toast(symmetryOn?'左右対称化オン':'左右対称化オフ');
}
if(symBtn)symBtn.addEventListener('click',function(){setSymmetry(!symmetryOn,true);});
var correctSelDisplay=document.getElementById('correctSelectDisplay');
if(correctSelDisplay)correctSelDisplay.addEventListener('change',function(){setCorrectLevel(this.value,true);});
setCorrectLevel(correctLevel,false);setSymmetry(symmetryOn,false);
/* 描画範囲（ゲイン）UI: メニューのボタン＋ディスプレイ設定のセレクト */
function setFingerGain(v,announce){
  if([1,1.25,1.45].indexOf(v)<0)v=1.25;
  fingerGain=v;
  try{localStorage.setItem('kakiGain',String(v));}catch(e){}
  [].forEach.call(document.querySelectorAll('.gain-btn[data-gain]'),function(b){
    b.classList.toggle('sel',parseFloat(b.getAttribute('data-gain'))===v);});
  var gsel=document.getElementById('gainSelectDisplay');if(gsel)gsel.value=String(v);
  if(announce)toast(v===1?'描画範囲：ふつう（映像そのまま）'
    :v===1.25?'描画範囲：広い（中央で動かしても端まで描けます）'
    :'描画範囲：もっと広い（小さく動かして端まで描けます）');
}
[].forEach.call(document.querySelectorAll('.gain-btn[data-gain]'),function(b){
  b.addEventListener('click',function(){setFingerGain(parseFloat(b.getAttribute('data-gain')),true);});
});
var gainSelDisplay=document.getElementById('gainSelectDisplay');
if(gainSelDisplay)gainSelDisplay.addEventListener('change',function(){setFingerGain(parseFloat(this.value),true);});
setFingerGain(fingerGain,false);
/* 指フォーカス本数UI: メニューのボタン＋ディスプレイ設定のセレクト */
function setFingerCount(v,announce){
  v=parseInt(v,10);if([1,2,4].indexOf(v)<0)v=IS_DISPLAY?4:1; /* FT定数初期化前にも呼ばれるため直接判定 */
  var changed=v!==fingerCount;
  fingerCount=v;
  try{localStorage.setItem(IS_DISPLAY?'kakiFingersDisplay':'kakiFingers',String(v));}catch(e){}
  [].forEach.call(document.querySelectorAll('.finger-btn[data-fingers]'),function(b){
    var on=parseInt(b.getAttribute('data-fingers'),10)===v;
    b.classList.toggle('sel',on);b.setAttribute('aria-pressed',on?'true':'false');});
  var fsel=document.getElementById('fingerSelectDisplay');if(fsel)fsel.value=String(v);
  if(changed&&typeof ftState!=='undefined'&&ftState&&ftState.fingers){
    /* 本数外になった指の描画中ストロークは確定して閉じ、カーソルを消す */
    ftState.fingers.forEach(function(fs,idx){
      if(!ftFingerEnabled(idx,v)){finishFingerStroke(fs);fs.seg=ftSegMake();fs.ringEl.hidden=true;}
    });
    redraw();
  }
  if(announce)toast(v===1?'指フォーカス：1本（人差し指だけ）'
    :v===2?'指フォーカス：2本（人差し指＋中指）'
    :'指フォーカス：4本（複数指で一気に描けます）');
}
[].forEach.call(document.querySelectorAll('.finger-btn[data-fingers]'),function(b){
  b.addEventListener('click',function(){setFingerCount(parseInt(b.getAttribute('data-fingers'),10),true);});
});
var fingerSelDisplay=document.getElementById('fingerSelectDisplay');
if(fingerSelDisplay)fingerSelDisplay.addEventListener('change',function(){setFingerCount(parseInt(this.value,10),true);});
setFingerCount(fingerCount,false);
clearBtn.addEventListener('click',function(){queueWatch({t:'clear',mode:mode});resetFingerStates(true);if(mode==='board'){wbStrokes=[];current=null;redraw();hud.textContent='全消ししました。';toast('全消ししました');return;}strokes=[];current=null;born=null;if(stopAnim)stopAnim();creatureEl.style.transform='';creatureEl.className='creature';creatureEl.innerHTML='';verdict.hidden=true;changeBtn.hidden=true;shareBtn.hidden=true;if(videoBtn)videoBtn.hidden=true;if(hiresBtn)hiresBtn.hidden=true;hideSimilar();setBornState(false);redraw();hud.textContent='消しました。もう一度描いてみよう。';});

/* ---- 描く画面UI：誕生ボタンの状態一元化・メニューシート・パレット ---- */
var mainBtnState='';
function hasLifeLine(){ /* analyze()がnullでない条件（非消しゴム線の点数8以上）と等価・早期終了 */
  var n=0;
  if(current&&current.tool!=='eraser')n+=current.pts.length;
  if(typeof ftState!=='undefined'&&ftState&&ftState.fingers)
    ftState.fingers.forEach(function(fs){if(fs.stroke&&fs.stroke!==current&&fs.stroke.tool!=='eraser')n+=fs.stroke.pts.length;});
  for(var i=0;i<strokes.length;i++){if(strokes[i].tool!=='eraser'){n+=strokes[i].pts.length;if(n>=8)return true;}}
  return false;
}
function updateMainBtn(){
  if(!mainBtn)return;
  var st,text;
  if(mode==='board'){st='board';text='PNGで保存';}
  else if(hasLifeLine()){st=born?'again':'ready';text=born?'✨ もう一度誕生！':'✨ キャラ誕生！';}
  else{st='waiting';text='線を描いたら誕生！';}
  if(st===mainBtnState)return;
  mainBtnState=st;
  mainBtn.textContent=text;
  mainBtn.classList.toggle('is-waiting',st==='waiting');
  mainBtn.classList.toggle('is-ready',st==='ready'||st==='again'||st==='board');
  mainBtn.setAttribute('aria-disabled',st==='waiting'?'true':'false');
}
var menuBtn=document.getElementById('menuBtn'),menuSheet=document.getElementById('menuSheet');
if(menuBtn&&menuSheet)menuBtn.addEventListener('click',function(){
  var open=menuSheet.hidden;
  menuSheet.hidden=!open;
  menuBtn.setAttribute('aria-expanded',open?'true':'false');
  menuBtn.classList.toggle('sel',open);
  if(open)menuSheet.scrollIntoView({behavior:'smooth',block:'nearest'});
});
/* カードの×ボタン：タップで消して描く画面に戻る */
document.addEventListener('click',function(e){
  var b=e.target.closest?e.target.closest('[data-card-close]'):null;if(!b)return;
  var t=document.getElementById(b.getAttribute('data-card-close'));if(!t)return;
  t.hidden=true;
  if(t.id==='menuSheet'&&menuBtn){menuBtn.setAttribute('aria-expanded','false');menuBtn.classList.remove('sel');}
});
if(verdict)verdict.addEventListener('click',function(e){
  if(e.target.closest&&e.target.closest('.card-close'))verdict.hidden=true;
});
function syncWidthPresets(){
  [].forEach.call(document.querySelectorAll('.width-btn'),function(b){
    b.classList.toggle('sel',+b.getAttribute('data-w')===+widthRange.value);
  });
}
[].forEach.call(document.querySelectorAll('.width-btn'),function(b){
  b.addEventListener('click',function(){
    widthRange.value=b.getAttribute('data-w');
    syncWidthPresets();
    toast('線の太さ：'+({'3':'細い','7':'ふつう','12':'太い','18':'極太'}[b.getAttribute('data-w')]||b.getAttribute('data-w')));
  });
});
widthRange.addEventListener('input',syncWidthPresets);
syncWidthPresets();
var eraserBtn=document.getElementById('eraserBtn');
function syncEraserBtn(){
  if(!eraserBtn)return;
  eraserBtn.classList.toggle('sel',eraserOn);
  eraserBtn.setAttribute('aria-pressed',eraserOn?'true':'false');
}
function syncWbToolBtns(){
  [['wbPen','pen'],['wbMarker','marker'],['wbEraser','eraser']].forEach(function(pair){
    var el=document.getElementById(pair[0]);
    if(el)el.classList.toggle('sel',wbTool===pair[1]);
  });
}
function setEraser(on){
  eraserOn=!!on;syncEraserBtn();
  if(mode==='board'){wbTool=eraserOn?'eraser':'pen';syncWbToolBtns();}
  toast(eraserOn?'消しゴム：なぞった所が消えます（ひとつ戻すで1回分戻せます）':'ペンに戻りました');
}
if(eraserBtn)eraserBtn.addEventListener('click',function(){setEraser(!eraserOn);});
syncEraserBtn();

/* ---- 形状解析とキャラの判定（マトリクス） ---- */
function lifeStrokes(){return strokes.filter(function(s){return s.tool!=='eraser';});}
function analyze(){
  var src=lifeStrokes();
  var pts=[];src.forEach(function(s){pts=pts.concat(s.pts);});
  if(pts.length<8)return null;
  var xs=pts.map(function(p){return p.x}),ys=pts.map(function(p){return p.y});
  var minX=Math.min.apply(null,xs),maxX=Math.max.apply(null,xs),minY=Math.min.apply(null,ys),maxY=Math.max.apply(null,ys);
  var w=Math.max(.01,maxX-minX),h=Math.max(.01,maxY-minY),aspect=w/h;
  var length=0,closedCount=0,topPts=0,bottomFlat=0;
  src.forEach(function(s){
    var L=0;for(var i=1;i<s.pts.length;i++){L+=Math.hypot(s.pts[i].x-s.pts[i-1].x,s.pts[i].y-s.pts[i-1].y);}
    length+=L;
    var a=s.pts[0],b=s.pts[s.pts.length-1];
    if(L>.08&&Math.hypot(a.x-b.x,a.y-b.y)<.09)closedCount++;
  });
  pts.forEach(function(p){if(p.y<minY+h*.3)topPts++;if(p.y>maxY-h*.12)bottomFlat++;});
  var topRatio=topPts/pts.length,bottomRatio=bottomFlat/pts.length;
  var roundness=Math.min(1,(w*h)/Math.max(.01,length*length/12));
  var closedRatio=src.length?closedCount/src.length:0;
  return{aspect:aspect,w:w,h:h,length:length,nStrokes:src.length,closedRatio:closedRatio,topRatio:topRatio,bottomRatio:bottomRatio,roundness:roundness,area:w*h};
}
var bornSimilar=null;
function showLife(seed,similar){
  var ls=lifeStrokes();
  if(similar&&window.KakiSimilar){
    born=similar.type==='part'
      ?window.KakiSimilar.convertPart(similar.id,similar.strokeIndex,ls,color,seed)
      :window.KakiSimilar.convert(similar.id,ls,color,seed);
    if(!born)born=window.KakiLife.generate(ls,analyze(),color,seed);
    bornSimilar=born.similar||similar;
  }else{
    born=window.KakiLife.generate(ls,analyze(),color,seed);
    bornSimilar=null;
  }
  creatureEl.innerHTML=born.svg;
  creatureEl.className='creature born';
  if(stopAnim)stopAnim();
  stopAnim=window.KakiLife.animate(creatureEl,born);
  updateMainBtn();
  return born;
}
/* ---- 近似キャラ変換：候補は必ず出す（2615カテゴリ） ---- */
var similarBox=document.getElementById('similarBox');
function hideSimilar(){if(similarBox){similarBox.hidden=true;similarBox.innerHTML='';}}
function showSimilar(){
  if(!similarBox||!window.KakiSimilar||mode!=='life'||demoOn)return;
  var cands=window.KakiSimilar.suggest(lifeStrokes());
  var parts=window.KakiSimilar.suggestParts(lifeStrokes());
  if(!cands.length){hideSimilar();return;}
  var top=cands[0];
  var html='<button type="button" class="card-close" data-sim-close="1" aria-label="閉じる" title="閉じる">×</button><p class="sim-title">「'+top.label+'」に似てる！'+top.label+'キャラに変換する？<br>'+
    '<span class="sim-score">近似2615カテゴリ判定・似てる度'+top.score+'</span></p><div class="sim-chips">';
  cands.forEach(function(c,i){
    html+='<button type="button" class="'+(i===0?'sim-main':'')+'" data-sim-cat="'+c.id+'">'+c.label+'に変換 <span class="sim-score">'+c.score+'</span></button>';
  });
  parts.forEach(function(pt){
    html+='<button type="button" class="sim-part" data-sim-part="'+pt.part+'" data-sim-idx="'+pt.strokeIndex+'">部品だけ'+pt.label+'に</button>';
  });
  html+='<button type="button" data-sim-keep="1">このまま</button></div>';
  similarBox.innerHTML=html;similarBox.hidden=false;
  [].forEach.call(similarBox.querySelectorAll('button'),function(b){
    b.addEventListener('click',function(){
      if(b.getAttribute('data-sim-close')){hideSimilar();return;}
      if(b.getAttribute('data-sim-keep')){hideSimilar();toast('このままのキャラでいきます');return;}
      var sim=b.getAttribute('data-sim-cat')
        ?{type:'category',id:b.getAttribute('data-sim-cat')}
        :{type:'part',id:b.getAttribute('data-sim-part'),strokeIndex:+b.getAttribute('data-sim-idx')};
      var life=showLife(born?born.seed:undefined,sim);
      queueWatch({t:'born',seed:life.seed,color:color,strokes:strokes.map(slimStroke),similar:bornSimilar});
      emitKaki('kaki:born',{life:{seed:life.seed,name:life.name,title:life.title,species:life.species,similar:bornSimilar},strokes:lifeStrokes().map(slimStroke),color:color,similar:bornSimilar});
      verdict.hidden=false;verdict.innerHTML=verdictHTML(life,false);
      hud.textContent='「'+life.name+'」に変換しました。図鑑にも登録されます。別のキャラに変えると同じカテゴリで個体差が出ます。';
      toast('「'+life.name+'」に変換！');
      hideSimilar();
    });
  });
}
function verdictHTML(l,again){
  return '<button type="button" class="card-close" aria-label="閉じる" title="閉じる">×</button><b>'+(again?'生まれ変わりました！':'生まれました！')+'「'+l.title+' '+l.name+'」</b> '+l.species+'が'+l.verb+'。<details class="verdict-more"><summary>生成理由・シード</summary>'+l.reasons.join('／')+'<br>キャラの種（シード）#'+l.seed.toString(16)+'</details>';
}
function setBornState(on){document.body.classList.toggle('born-state',!!on);var nb=document.getElementById('nextBar');if(nb)nb.hidden=!on;
  if(on&&!document.body.classList.contains('display-mode')&&!document.body.classList.contains('business-mode')){var st=document.getElementById('stage');if(st)st.scrollIntoView({behavior:'smooth',block:'start'});}}
(function(){var nd=document.getElementById('nextDraw'),nc=document.getElementById('nextChange'),ns=document.getElementById('nextShare');
  if(nd)nd.addEventListener('click',function(){clearBtn.click();var st=document.getElementById('stage');if(st)st.scrollIntoView({behavior:'smooth',block:'start'});});
  if(nc)nc.addEventListener('click',function(){changeBtn.click();});
  if(ns)ns.addEventListener('click',function(){shareBtn.click();});})();
mainBtn.addEventListener('click',function(){noteActivity('main');
  if(mode==='board'){saveBoard('download');return;}
  var f=analyze();
  if(!f){toast('まず線を描いてみよう');hud.textContent='まだ線がありません。画面をなぞるか、指で描いてください。';return;}
  if(demoOn)stopDemo(false);
  var seedParam=parseInt(new URLSearchParams(location.search).get('seed')||'',16);
  var life=showLife(isNaN(seedParam)?undefined:seedParam);
  queueWatch({t:'born',seed:life.seed,color:color,strokes:strokes.map(slimStroke)});
  emitKaki('kaki:born',{life:{seed:life.seed,name:life.name,title:life.title,species:life.species},strokes:lifeStrokes().map(slimStroke),color:color});
  verdict.hidden=false;
  verdict.innerHTML=verdictHTML(life,false);
  changeBtn.hidden=false;shareBtn.hidden=false;if(videoBtn)videoBtn.hidden=false;if(hiresBtn)hiresBtn.hidden=false;hud.textContent='キャラが生まれました。別のキャラにも変えられます。';
  setBornState(true);
  showSimilar();
});
changeBtn.addEventListener('click',function(){
  if(!born)return;var life=showLife(undefined,bornSimilar||undefined);
  queueWatch({t:'born',seed:life.seed,color:color,strokes:strokes.map(slimStroke),similar:bornSimilar});
  emitKaki('kaki:born',{life:{seed:life.seed,name:life.name,title:life.title,species:life.species,similar:bornSimilar},strokes:lifeStrokes().map(slimStroke),color:color,again:true,similar:bornSimilar});
  verdict.hidden=false;verdict.innerHTML=verdictHTML(life,true);
  toast('「'+life.name+'」に生まれ変わりました');
});

/* ---- 証拠写真とX共有 ---- */
function makeEvidence(cb,opts){
  opts=opts||{};var W=opts.width||1200,H=Math.round(W*3/4),bannerH=opts.watermark===false?0:Math.round(H*110/900),c=document.createElement('canvas');c.width=W;c.height=H;var x=c.getContext('2d');
  function finish(){
    // 線画
    x.lineCap='round';x.lineJoin='round';
    lifeStrokes().forEach(function(s){if(s.pts.length<2)return;x.strokeStyle=s.color;x.lineWidth=s.width*2.2;x.beginPath();s.pts.forEach(function(p,i){i?x.lineTo(p.x*W,p.y*(H-bannerH)):x.moveTo(p.x*W,p.y*(H-bannerH));});x.stroke();});
    var img=new Image();
    img.onload=function(){x.drawImage(img,W*.30,H*.34,W*.46,W*.46*190/300);banner();};
    img.onerror=banner;
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(born?born.svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 190"></svg>');
    function banner(){
      if(opts.watermark===false){c.toBlob(function(b){cb(b);},'image/png');return;}
      x.fillStyle='#173f5f';x.fillRect(0,H-110,W,110);
      x.fillStyle='#fff';x.font='bold 44px sans-serif';
      x.fillText('描いた線から「'+(born?born.name:'キャラ')+'」が生まれて動き出した！',36,H-58);
      x.font='30px sans-serif';x.fillStyle='#f2b705';
      x.fillText('カキウゴク kakiugoku.pages.dev',36,H-18);
      c.toBlob(function(b){cb(b);},'image/png');
    }
  }
  if(camStream&&video.videoWidth){
    var vw=video.videoWidth,vh=video.videoHeight,scale=Math.max(W/vw,(H-bannerH)/vh);
    if(isMirrored()){x.save();x.translate(W,0);x.scale(-1,1);}
    x.drawImage(video,(W-vw*scale)/2,((H-bannerH)-vh*scale)/2,vw*scale,vh*scale);
    if(isMirrored())x.restore();
    finish();
  }else{
    var g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#f7e8c9');g.addColorStop(.62,'#f7e8c9');g.addColorStop(.63,'#d9a05b');g.addColorStop(1,'#d9a05b');
    x.fillStyle=g;x.fillRect(0,0,W,H);finish();
  }
}
shareBtn.addEventListener('click',function(){
  if(!born)return;
  makeEvidence(function(blob){
    var file=new File([blob],'kakiugoku.png',{type:'image/png'});
    var text='指で描いた線から「'+born.title+' '+born.name+'」（'+born.species+'）が生まれて動き出した！ #カキウゴク https://kakiugoku.pages.dev/';
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      navigator.share({files:[file],text:text}).catch(function(){});
    }else{
      var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='kakiugoku.png';a.click();
      setTimeout(function(){window.open('https://twitter.com/intent/tweet?text='+encodeURIComponent(text),'_blank');},400);
      toast('証拠写真を保存しました。Xに添付して投稿しよう');
    }
  });
});


/* ---- 動画書き出し・高解像度静止画（Stripe課金で解放、初回1本無料） ---- */
function downloadBlob(blob,name){var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(function(){URL.revokeObjectURL(a.href);},4000);}
async function ensurePaidOrTrial(){
  if(!window.KakiBilling)return true;
  var info=await window.KakiBilling.verify();
  if(info&&info.active)return 'paid';
  if(!window.KakiBilling.trialUsed())return 'trial';
  window.KakiBilling.openPaywall();
  hud.textContent='無料体験は使用済みです。プランを選ぶと透かしなしで書き出せます。';
  return null;
}
function exportVideo(){
  if(!born)return;
  if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){toast('この端末では動画書き出し非対応です。静止画をご利用ください');return;}
  var W=1280,H=960,c=document.createElement('canvas');c.width=W;c.height=H;var x=c.getContext('2d');
  var img=new Image();var ready=false;
  img.onload=function(){ready=true;};
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(born.svg);
  var mime=['video/mp4','video/webm;codecs=vp9','video/webm'].filter(function(m){try{return MediaRecorder.isTypeSupported(m);}catch(e){return false;}})[0];
  if(!mime){toast('この端末では動画書き出し非対応です');return;}
  var rec=new MediaRecorder(c.captureStream(30),{mimeType:mime,videoBitsPerSecond:6000000});
  var chunks=[];rec.ondataavailable=function(e){if(e.data.size)chunks.push(e.data);};
  rec.onstop=function(){
    downloadBlob(new Blob(chunks,{type:mime}),'kakiugoku.'+(mime.indexOf('mp4')>=0?'mp4':'webm'));
    toast('動画を書き出しました');
  };
  var vStrokes=lifeStrokes();
  var totalPts=vStrokes.reduce(function(n,s){return n+s.pts.length;},0)||1;
  var t0=performance.now(),DUR=5200;
  rec.start();
  (function frame(t){
    var k=Math.min(1,((t||t0)-t0)/DUR);
    var g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#f7e8c9');g.addColorStop(.62,'#f7e8c9');g.addColorStop(.63,'#d9a05b');g.addColorStop(1,'#d9a05b');
    x.fillStyle=g;x.fillRect(0,0,W,H);
    // 前半：線を再演、後半：キャラが動く
    var drawK=Math.min(1,k/0.45),budget=Math.floor(totalPts*drawK),used=0;
    x.lineCap='round';x.lineJoin='round';
    vStrokes.forEach(function(s){
      if(used>=budget||s.pts.length<2)return;
      var n=Math.min(s.pts.length,budget-used);used+=s.pts.length;
      x.strokeStyle=s.color;x.lineWidth=s.width*2.4;x.beginPath();
      for(var i=0;i<n;i++){var p=s.pts[i];i?x.lineTo(p.x*W,p.y*H):x.moveTo(p.x*W,p.y*H);}
      x.stroke();
    });
    if(k>0.45&&ready){
      var mk=(k-0.45)/0.55,bob=Math.sin(mk*Math.PI*4)*26,move=Math.sin(mk*Math.PI*2)*120;
      x.drawImage(img,W*0.30+move,H*0.30+bob,W*0.44,W*0.44*190/300);
      x.fillStyle='#173f5f';x.font='bold 46px sans-serif';x.textAlign='center';
      x.fillText('「'+born.title+' '+born.name+'」',W/2,H-56);x.textAlign='left';
    }
    if(k<1)requestAnimationFrame(frame);else rec.stop();
  })(t0);
}
if(videoBtn)videoBtn.addEventListener('click',async function(){
  var gate=await ensurePaidOrTrial();if(!gate)return;
  exportVideo();
  if(gate==='trial'){window.KakiBilling.markTrialUsed();hud.textContent='無料体験の動画を書き出しました。次からは単発300円／月額480円で透かしなし書き出し放題です。';}
});
if(hiresBtn)hiresBtn.addEventListener('click',async function(){
  var gate=await ensurePaidOrTrial();if(!gate)return;
  makeEvidence(function(blob){downloadBlob(blob,'kakiugoku-hires.png');toast('高解像度静止画を保存しました');},{width:2400,watermark:false});
  if(gate==='trial'){window.KakiBilling.markTrialUsed();hud.textContent='無料体験で高解像度静止画を保存しました。';}
});
window.KakiApp={makeEvidence:makeEvidence,exportVideo:exportVideo};

/* ---- カメラと指先追跡 ---- */
function loadScript(src){return new Promise(function(res,rej){var s=document.createElement('script');s.src=src;s.onload=res;s.onerror=rej;document.head.appendChild(s);});}
/* ピント対策（2026-12-30実機指摘「30〜50cmにするとピントが合わない」）:
   対応端末では連続オートフォーカスを要求する。advanced内は任意条件なので
   非対応端末（固定焦点の前面カメラ等）でも起動失敗にはならない。
   解像度も960×720/60fpsから640×480/30fpsへ下げ、AF・露出処理と
   手検出の負荷を減らしてピントの迷い・ブレを抑える（検出モデル入力は
   内部で縮小されるため、指描画の精度はほぼ変わらない）。 */
function cameraVideoConstraints(base){
  return Object.assign({},base,{width:{ideal:640},height:{ideal:480},
    aspectRatio:{ideal:4/3},frameRate:{ideal:30,max:30},
    advanced:[{focusMode:'continuous'}]});
}
async function applyContinuousFocus(track){
  if(!track||!track.applyConstraints)return;
  var caps={};
  try{caps=track.getCapabilities?track.getCapabilities():{};}catch(e){}
  var modes=caps.focusMode;
  if(Array.isArray(modes)&&modes.indexOf('continuous')<0)return;
  try{
    await track.applyConstraints({advanced:[{focusMode:'continuous',pointsOfInterest:[{x:.5,y:.5}]}]});
  }catch(e1){
    try{await track.applyConstraints({advanced:[{focusMode:'continuous'}]});}catch(e2){}
  }
}
async function startCamera(opts){
  opts=opts||{};
  if(opts.facing)facing=opts.facing;
  try{
    if(camStream)camStream.getTracks().forEach(function(t){t.stop()});
    var videoConstraints=cameraVideoConstraints(opts.deviceId
      ?{deviceId:{exact:opts.deviceId}}:{facingMode:facing});
    try{
      camStream=await navigator.mediaDevices.getUserMedia({video:videoConstraints,audio:false});
    }catch(e1){
      if(!opts.deviceId)throw e1;
      /* 保存済みカメラが外れている場合は前面カメラで再試行 */
      camStream=await navigator.mediaDevices.getUserMedia({video:cameraVideoConstraints({facingMode:facing}),audio:false});
    }
    var track=camStream.getVideoTracks()[0];
    await applyContinuousFocus(track);
    var settings=track&&track.getSettings?track.getSettings():{};
    if(settings.facingMode)facing=settings.facingMode;
    currentDeviceId=settings.deviceId||opts.deviceId||null;
    if(currentDeviceId){try{localStorage.setItem('kakiCamDeviceId',currentDeviceId);}catch(e){}}
    video.srcObject=camStream;video.classList.add('on');video.classList.toggle('mirror',isMirrored());
    applyVideoVisibility();
    demoBg.style.display='none';var wb=document.getElementById('wbBg');if(wb)wb.hidden=true;camBtn.textContent='⏹ カメラ停止';flipBtn.hidden=false;var sc=document.getElementById('spaceCta');if(sc)sc.hidden=true;
    hud.textContent='✋ 手のひらをカメラに向けて指を伸ばしてね';
    await startHands();
  }catch(e){
    var denied=e&&(e.name==='NotAllowedError'||e.name==='SecurityError');
    var msg=denied?'カメラ許可が下りていません。ブラウザのアドレスバーのカメラ／サイト設定で許可して、もう一度押してください。アプリ内ブラウザでは許可できない場合があるため、Chrome／Safariで開き直してください。':'カメラを起動できませんでした。Chrome／Safariで開き直すか、別のカメラを選んでください。';
    hud.textContent=msg;
    var sc2=document.getElementById('spaceCta'),note=document.getElementById('spaceCtaNote');
    if(sc2)sc2.hidden=false; if(note)note.textContent=msg;
    toast('カメラ起動に失敗しました');
  }
}
function stopCamera(){
  if(camStream)camStream.getTracks().forEach(function(t){t.stop()});
  camStream=null;video.classList.remove('on');if(mode==='board'){var wb=document.getElementById('wbBg');if(wb)wb.hidden=false;demoBg.style.display='none';}else demoBg.style.display='';camBtn.textContent='📷 カメラで空間に描く';flipBtn.hidden=true;ring.hidden=true;var sc=document.getElementById('spaceCta');if(sc&&mode==='life')sc.hidden=false;
  hud.textContent='📷 カメラを起動して、空間に指をかざして描こう';
}
camBtn.addEventListener('click',function(){if(demoOn)stopDemo(true);camStream?stopCamera():startCamera();});
var spaceCamBtn=document.getElementById('spaceCamBtn');
if(spaceCamBtn)spaceCamBtn.addEventListener('click',function(){if(demoOn)stopDemo(true);if(!camStream)startCamera();});
var touchDrawBtn=document.getElementById('touchDrawBtn');
if(touchDrawBtn)touchDrawBtn.addEventListener('click',function(){if(demoOn)stopDemo(true);var sc=document.getElementById('spaceCta');if(sc)sc.hidden=true;hud.textContent='画面をなぞって描けます。空間に描くときは下のカメラボタンから。';});
flipBtn.addEventListener('click',function(){facing=facing==='environment'?'user':'environment';startCamera({facing:facing});});
function applyVideoVisibility(){
  video.style.opacity=videoVisible?'':'0';
  if(!videoVisible&&camStream&&mode==='life')demoBg.style.display='';
  else if(videoVisible&&camStream)demoBg.style.display='none';
}
async function listCameras(){
  if(!navigator.mediaDevices||!navigator.mediaDevices.enumerateDevices)return[];
  var devices=await navigator.mediaDevices.enumerateDevices();
  return devices.filter(function(d){return d.kind==='videoinput';})
    .map(function(d,i){return{deviceId:d.deviceId,label:d.label||('カメラ '+(i+1))};});
}
async function startHands(){
  try{
    if(!window.Hands){
      await loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js');
    }
    if(!hands){
      hands=new window.Hands({locateFile:function(f){return 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/'+f;}});
      hands.setOptions({maxNumHands:1,modelComplexity:1,minDetectionConfidence:.35,minTrackingConfidence:.45});
      hands.onResults(onHands);
    }
    hud.textContent='✋ 手のひらをカメラに向けて指を伸ばしてね';
    (function loop(){
      if(!camStream)return;
      var step=async function(){
        if(!camStream)return;
        if(!handsBusy&&video.readyState>=2){handsBusy=true;try{await hands.send({image:video});}catch(e){}handsBusy=false;}
        loop();
      };
      if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(step);
      else requestAnimationFrame(step);
    })();
  }catch(e){
    hud.textContent='指先追跡を読み込めませんでした。画面をなぞって描いてください。';
  }
}

/*FT-START*/
/* 指描画v2: 速度適応平滑化(One Euro)再調整＋coverクロップ座標補正＋点列平滑化＋直線判定。
   旧: minCutoff2.5で震えが残り、object-fit:coverのクロップ未補正で映像と線がズレていた。 */
function ftAlpha(cutoff,dt){var tau=1/(2*Math.PI*cutoff);return 1/(1+tau/dt);}
function ftMake(){return{x:null,y:null,dx:0,dy:0,px:0,py:0,t:0};}
function ftFilter(f,rawX,rawY,now){
  if(f.x===null||now-f.t>400){f.x=rawX;f.y=rawY;f.px=rawX;f.py=rawY;f.dx=0;f.dy=0;f.t=now;return{x:ftClamp01(rawX),y:ftClamp01(rawY)};}
  var dt=Math.min(.1,Math.max(1/240,(now-f.t)/1000));f.t=now;
  var aD=ftAlpha(1.0,dt);
  f.dx+=((rawX-f.px)/dt-f.dx)*aD;
  f.dy+=((rawY-f.py)/dt-f.dy)*aD;
  f.px=rawX;f.py=rawY;
  var sp=Math.hypot(f.dx,f.dy);
  var ax=ftAlpha(1.3+18*Math.abs(f.dx),dt),ay=ftAlpha(1.3+18*Math.abs(f.dy),dt);
  f.x+=(rawX-f.x)*ax;f.y+=(rawY-f.y)*ay;
  /* 静止〜低速では先読みなし(震え増幅防止)、高速時のみ16ms先読み */
  var lead=sp>.12?.03:0;
  return{x:ftClamp01(f.x+f.dx*lead),y:ftClamp01(f.y+f.dy*lead)};
}
/* object-fit:coverでクロップされた映像座標→ステージ座標へ変換 */
function ftMapCover(x,y,va,sa){
  if(!va||!sa||Math.abs(va-sa)<.01)return{x:x,y:y};
  if(va>sa){var f=sa/va;return{x:(x-(1-f)/2)/f,y:y};}
  var g=va/sa;return{x:x,y:(y-(1-g)/2)/g};
}
function ftDist(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
/* 画面端まで描くための座標ゲイン（2026-12-30実機指摘「ある程度画面に指が
   映らないと判定されないから端っこの方には描けなくなる」）:
   手全体が映らないとMediaPipeが検出しないため、指先を画面端まで持って
   いく前に検出が切れる。そこで映像中央部（既定ゲイン1.25＝中央80%）を
   描画エリア全体にマップし、手を中央寄りで動かしても端まで届くように
   する。端を超えた分はクランプ＝カーソルが端に張り付く。設定で調整可。 */
var FT_GAIN_DEFAULT=1.25,FT_LOST_GRACE_MS=600,FT_PREDICT_MS=450;
function ftClamp01(v){return Math.min(1,Math.max(0,v));}
function ftGainMap(x,y,gain){
  var g=Math.min(1.6,Math.max(1,gain||FT_GAIN_DEFAULT));
  return{x:ftClamp01(.5+(x-.5)*g),y:ftClamp01(.5+(y-.5)*g)};
}
function ftMapStage(x,y,va,sa,gain){var m=ftMapCover(x,y,va,sa);return ftGainMap(m.x,m.y,gain);}
/* 理想距離（2026-12-30実機指摘「カメラから何センチ離すのが理想？明記して」）:
   スマホから40〜60cmが目安。近すぎるとピントが合わず手も画面からはみ出して検出が切れ、
   遠すぎると指先ランドマークが小さくなってブレる。手首(0)→中指付け根(9)の
   見かけの大きさ（約9cm）から距離を推定する（手の大きさ・画角で前後する目安）。 */
function ftHandSpan(lm,va){
  if(!lm||!lm[0]||!lm[9])return 0;
  var a=va>0?va:4/3;
  return Math.hypot((lm[9].x-lm[0].x)*a,lm[9].y-lm[0].y);
}
function ftDistanceHint(lm,va){
  var span=ftHandSpan(lm,va);
  if(!span)return null;
  var cm=Math.round(8.65/span);
  return{state:span>.24?'near':span<.145?'far':'ok',cm:cm,span:span};
}
/* 複数指同時描画（2026-12-30「複数指判定で一気に描けるとかはいれてもいい」）:
   人差し指・中指・薬指・小指の指先がそれぞれ独立した線になる。
   親指は手のひらを向けると自然に開いて誤描画しやすいため対象外。 */
var FT_FINGERS=[{key:'index',label:'人差し指',base:5,tip:8},
  {key:'middle',label:'中指',base:9,tip:12},
  {key:'ring',label:'薬指',base:13,tip:16},
  {key:'pinky',label:'小指',base:17,tip:20}];
/* 指フォーカス本数（2026-12-30実機指摘「スマホでは複数フォーカスがあることで
   当たってほしい指にフォーカスがいかない。切り替えや本数など選べれば」）:
   1本=人差し指のみ（スマホ既定）／2本=人差し指＋中指／4本=全指（サイネージ向け）。
   本数外の指は判定・描画・カーソルとも無視する。 */
var FT_FINGER_COUNTS=[1,2,4];
function ftFingerCount(v,fallback){
  v=parseInt(v,10);
  return FT_FINGER_COUNTS.indexOf(v)>=0?v:(FT_FINGER_COUNTS.indexOf(fallback)>=0?fallback:1);
}
function ftFingerEnabled(idx,count){return idx<ftFingerCount(count,1);}
/* 検出ロス中の予測継続: 速度を減衰させながら最大FT_PREDICT_MSだけ
   線を伸ばす（端へ向かう途中で検出が切れても端に届く）。累計移動量に
   上限があり、手を下ろした時に線が暴走しない。 */
function ftPredictStep(fs,elapsedMs,dtMs){
  if(!fs||!fs.stroke||!fs.seg||!fs.seg.drawing||elapsedMs>FT_PREDICT_MS)return null;
  var last=fs.stroke.pts[fs.stroke.pts.length-1];if(!last)return null;
  var decay=Math.exp(-elapsedMs/170),dt=Math.min(.05,Math.max(0,dtMs/1000));
  var mx=(fs.f?fs.f.dx:0)*dt*decay,my=(fs.f?fs.f.dy:0)*dt*decay;
  var moved=fs.predMoved||0,stepLen=Math.hypot(mx,my);
  if(stepLen<.0004||moved>=.10)return null;
  if(moved+stepLen>.10){var k=(.10-moved)/stepLen;mx*=k;my*=k;stepLen*=.10-moved>0?k:0;}
  var pt={x:ftClamp01(last.x+mx),y:ftClamp01(last.y+my)};
  fs.predMoved=moved+Math.hypot(pt.x-last.x,pt.y-last.y);
  return pt;
}

/* 指先吸着対策（2026-12-30実機指摘「途中で指の関節にフォーカスがいって描く場所が変わる」）:
   MediaPipeの指先ランドマーク8は不安定で、伸ばしたままでも関節7（時に6）へ
   吸着して末節長 L78 が急に縮む。旧実装は生の lm[8] をそのまま描画点にし、
   伸び判定も lm[8] 依存だったため、吸着＝描画点が関節へ飛ぶ＋曲げ誤判定で
   線が切れる、の二重故障になっていた。
   対策: (1)21点全てOne Euro平滑化で骨格のブレを抑える。
   (2)指の伸びは基節〜中節（5→6→7）の直線性で判定し、伸びているのに
   L78/L67 が学習済み比率より急縮したら吸着とみなし、指軸（6→7）の延長へ
   外挿した真の指先位置に置き換える。比率は正常フレームで個人別に学習。
   (3)手全体が動いていないのに指先だけ跳ぶフレームは外れ値として棄却し
   速度予測位置を使う。曲げた時は補正しない（止める合図を潰さない）。
   補正済み lm[8] を描画判定・描画点・カーソルの全てで使う。 */
function ftLmMake(){var a=[];for(var i=0;i<21;i++)a.push(ftMake());return a;}
function ftLmSmooth(st,lm,now){
  var out=[];
  for(var i=0;i<21;i++){
    var p=lm[i]||{x:0,y:0},f=st[i];
    if(f.x===null||now-f.t>400){f.x=p.x;f.y=p.y;f.px=p.x;f.py=p.y;f.dx=0;f.dy=0;f.t=now;out.push({x:p.x,y:p.y});continue;}
    var dt=Math.min(.1,Math.max(1/240,(now-f.t)/1000));f.t=now;
    var aD=ftAlpha(1.0,dt);
    f.dx+=((p.x-f.px)/dt-f.dx)*aD;f.dy+=((p.y-f.py)/dt-f.dy)*aD;
    f.px=p.x;f.py=p.y;
    /* 指先(8)は吸着を平滑化で引きずらないよう追従を速く、他は震え抑制寄り */
    var isTip=i>=8&&i%4===0,base=isTip?3.2:2.0,beta=isTip?26:14;
    f.x+=(p.x-f.x)*ftAlpha(base+beta*Math.abs(f.dx),dt);
    f.y+=(p.y-f.y)*ftAlpha(base+beta*Math.abs(f.dy),dt);
    out.push({x:f.x,y:f.y});
  }
  return out;
}
function ftTipMake(){return{ratio:.8,prev:null,vx:0,vy:0,t:0,outCnt:0,anchor:null};}
function ftTipReset(st){st.prev=null;st.vx=0;st.vy=0;st.t=0;st.outCnt=0;st.anchor=null;}
function ftTipFix(st,lm,now,base){
  base=base||5;
  var p5=lm[base],p6=lm[base+1],p7=lm[base+2],p8=lm[base+3];
  var ax=p6.x-p5.x,ay=p6.y-p5.y,bx=p7.x-p6.x,by=p7.y-p6.y;
  var la=Math.hypot(ax,ay),lb=Math.hypot(bx,by);
  var cos=(la>1e-6&&lb>1e-6)?(ax*bx+ay*by)/(la*lb):0;
  var straight=cos>.86&&lb>.012; /* 5→6→7がほぼ一直線＝指は伸びている */
  var l78=ftDist(p8,p7),r=lb>1e-6?l78/lb:0;
  var tip={x:p8.x,y:p8.y},snapped=false;
  if(straight){
    var ux=bx/lb,uy=by/lb;
    var expected={x:p7.x+ux*lb*st.ratio,y:p7.y+uy*lb*st.ratio};
    if(r>=.45&&r<=1.2){
      /* 正常フレーム: 末節/中節の比率を個人別に学習し、軸へ軽く寄せて横ブレ除去 */
      st.ratio=Math.min(1,Math.max(.55,st.ratio+(r-st.ratio)*.08));
      tip={x:p8.x*.72+expected.x*.28,y:p8.y*.72+expected.y*.28};
    }else if(r<.62*st.ratio){
      /* 吸着: 指先が関節へ縮んだ。軸延長へ外挿した位置を真の指先とする */
      snapped=true;tip=expected;
    }
  }
  /* 時間的一貫性: 手の付け根(9)がほぼ静止なのに指先だけ跳ぶ＝外れ値 */
  var anchor=lm[base===5?9:0],outlier=false;
  if(st.prev&&now-st.t<120&&now>st.t){
    var dt=(now-st.t)/1000;
    var jump=Math.hypot(tip.x-st.prev.x,tip.y-st.prev.y);
    var anchorMove=st.anchor?Math.hypot(anchor.x-st.anchor.x,anchor.y-st.anchor.y):0;
    if(jump>.10&&anchorMove<.03&&st.outCnt<6){
      outlier=true;st.outCnt++;
      tip={x:st.prev.x+st.vx*dt,y:st.prev.y+st.vy*dt};
    }else st.outCnt=0;
    if(!outlier){
      st.vx+=((tip.x-st.prev.x)/dt-st.vx)*.35;
      st.vy+=((tip.y-st.prev.y)/dt-st.vy)*.35;
    }
  }else{st.vx=0;st.vy=0;st.outCnt=0;}
  st.prev={x:tip.x,y:tip.y};st.t=now;st.anchor={x:anchor.x,y:anchor.y};
  var out=lm.slice();out[base+3]=tip;
  return{lm:out,tip:tip,snapped:snapped,outlier:outlier,straight:straight,ratio:r};
}

/* 描画判定（2026-12-30実機指摘「描画判定が難しい」黄↔赤が行き来し赤に入りにくい）:
   開始と維持で閾値を分けるヒステリシス判定。
   - 開始（drawing）: 人差し指が少しでも伸びていればOK（PIP角度112°超）。
     中指の曲げ条件は廃止（自然に手を広げると描けなかった主因）。
   - 維持（keep）: 多少曲がっても継続（角度92°超）。明確に曲げた時
     （bent: 角度92°以下 or 指先が付け根近くまで縮む）だけ終了候補。
   - ピンチは補助開始。しっかり曲げたらピンチでも継続しない
     （曲げて移動する間の誤接続＝一筆書き化を防ぐ）。 */
function ftDrawing(lm,pinchOn,base){
  base=base||5;
  var primary=base===5;
  var v1x=lm[base].x-lm[base+1].x,v1y=lm[base].y-lm[base+1].y,
      v2x=lm[base+3].x-lm[base+1].x,v2y=lm[base+3].y-lm[base+1].y;
  var cos=(v1x*v2x+v1y*v2y)/Math.max(1e-6,Math.hypot(v1x,v1y)*Math.hypot(v2x,v2y));
  var angle=Math.acos(Math.min(1,Math.max(-1,cos)))*180/Math.PI;
  var ratio=ftDist(lm[base+3],lm[base])/Math.max(.001,ftDist(lm[base+1],lm[base]));
  /* 人差し指は入りやすく（112°開始/92°維持）。他の指は手のひらを見せた
     だけの誤描画を避けるため、しっかり伸ばした時だけ開始（128°/100°）。 */
  var startAngle=primary?112:128,bentAngle=primary?92:100;
  var bent=angle<=bentAngle||ratio<=(primary?.92:1.0);
  var hand=Math.max(.01,ftDist(lm[0],lm[9]));
  var spread=primary?ftDist(lm[8],lm[4])/hand:1;
  var pinch=primary&&!bent&&angle>100&&(pinchOn?spread<.52:spread<.38);
  var start=(angle>startAngle&&ratio>(primary?1.02:1.12))||pinch;
  var keep=!bent||pinch;
  return{drawing:start,keep:keep,pinch:pinch,spread:spread,
    indexExt:angle>startAngle,bent:bent,folded:bent,angle:angle,ratio:ratio};
}
/* ストローク分割の状態機械（DOM非依存・合成入力テスト対象）。
   開始は1フレームで即確定（赤に入りやすく）。終了は「しっかり曲げた」
   状態が6フレーム（約200ms）続いた時だけ確定し、その間は点を追加しない
   ので尾を引かない。カーソル色は状態（drawing）で決まるため、終了猶予中も
   赤のまま＝黄↔赤の行き来（フリッカー）が起きない。
   ジャンプ／検出ロス中の大移動／線末端から遠い再開は接続せず新規（cut）。 */
var FT_ON_FRAMES=1,FT_OFF_FRAMES=6,FT_JUMP=.16,FT_LOST_CONNECT=.08;
function ftSegMake(){return{drawing:false,onCnt:0,offCnt:0,pinchOn:false,lastRaw:null,needCut:false};}
function ftSegStep(seg,lm,pt,opts){
  opts=opts||{};
  var judge=ftDrawing(lm,seg.pinchOn,opts.base);
  seg.pinchOn=judge.pinch;
  var wasDrawing=seg.drawing;
  if(!seg.drawing){
    if(judge.drawing){seg.drawing=true;seg.offCnt=0;}
  }else if(judge.keep){
    seg.offCnt=0;
  }else{
    seg.offCnt++;
    if(seg.offCnt>=FT_OFF_FRAMES){seg.drawing=false;seg.offCnt=0;}
  }
  seg.onCnt=judge.drawing?seg.onCnt+1:0;
  var hasStroke=!!opts.hasStroke,lastPt=opts.lastStrokePt||null;
  var jump=hasStroke&&seg.lastRaw&&ftDist(pt,seg.lastRaw)>FT_JUMP;
  var lostFar=hasStroke&&opts.wasLost&&lastPt&&ftDist(pt,lastPt)>=FT_LOST_CONNECT;
  if(jump||lostFar)seg.needCut=true;
  var out={drawing:seg.drawing,judge:judge,append:false,finish:false,startNew:false,cut:false,resetFilter:false};
  if(seg.drawing&&judge.keep){
    out.append=true;
    var farFromEnd=hasStroke&&lastPt&&ftDist(pt,lastPt)>FT_JUMP;
    if(hasStroke&&(seg.needCut||farFromEnd)){
      out.finish=true;out.startNew=true;out.cut=true;out.resetFilter=true;seg.needCut=false;
    }else if(!hasStroke){
      out.startNew=true;out.resetFilter=true;seg.needCut=false;
    }
  }else if(!seg.drawing&&wasDrawing&&hasStroke){
    out.finish=true;seg.needCut=false;
  }
  seg.lastRaw={x:pt.x,y:pt.y};
  return out;
}
/* 点列平滑化: 間引き→Chaikin2回。端点保持。曲線のガタつき除去 */
function ftSmoothPts(pts){
  if(!pts||pts.length<3)return pts?pts.slice():pts;
  var dec=[pts[0]];
  for(var i=1;i<pts.length-1;i++){if(ftDist(pts[i],dec[dec.length-1])>.0035)dec.push(pts[i]);}
  dec.push(pts[pts.length-1]);
  var cur=dec;
  for(var k=0;k<2;k++){
    var out=[cur[0]];
    for(var j=0;j<cur.length-1;j++){
      var a=cur[j],b=cur[j+1];
      out.push({x:a.x*.75+b.x*.25,y:a.y*.75+b.y*.25});
      out.push({x:a.x*.25+b.x*.75,y:a.y*.25+b.y*.75});
    }
    out.push(cur[cur.length-1]);cur=out;
  }
  return cur;
}
/* 直線らしさ(PCA)と直線化: 震えた直線を始点-終点の直線へ。角度は15°刻みに寄せる */
function ftLineFit(pts,aspect){
  if(!pts||pts.length<4)return null;
  aspect=aspect||1;
  var cx=0,cy=0;pts.forEach(function(p){cx+=p.x*aspect;cy+=p.y;});cx/=pts.length;cy/=pts.length;
  var sxx=0,syy=0,sxy=0;
  pts.forEach(function(p){var dx=p.x*aspect-cx,dy=p.y-cy;sxx+=dx*dx;syy+=dy*dy;sxy+=dx*dy;});
  var theta=.5*Math.atan2(2*sxy,sxx-syy);
  var l1=(sxx+syy)/2+Math.hypot((sxx-syy)/2,sxy),l2=(sxx+syy)/2-Math.hypot((sxx-syy)/2,sxy);
  var linearity=l1>0?1-Math.max(0,l2)/l1:0;
  var ux=Math.cos(theta),uy=Math.sin(theta),mn=1e9,mx=-1e9,maxDev=0;
  pts.forEach(function(p){var dx=p.x*aspect-cx,dy=p.y-cy;var t=dx*ux+dy*uy;if(t<mn)mn=t;if(t>mx)mx=t;
    var dev=Math.abs(-dx*uy+dy*ux);if(dev>maxDev)maxDev=dev;});
  return{linearity:linearity,theta:theta,len:mx-mn,maxDev:maxDev,
    p1:{x:(cx+ux*mn)/aspect,y:cy+uy*mn},p2:{x:(cx+ux*mx)/aspect,y:cy+uy*mx}};
}
function ftStraighten(pts,aspect){
  var fit=ftLineFit(pts,aspect);
  if(!fit||fit.linearity<.86||fit.len<.12||fit.maxDev>.05)return null;
  var step=Math.PI/12,snapped=Math.round(fit.theta/step)*step;
  if(Math.abs(snapped-fit.theta)>.1)return[p1p(fit.p1),p1p(fit.p2)];
  var cx=(fit.p1.x+fit.p2.x)/2* (aspect||1),cy=(fit.p1.y+fit.p2.y)/2;
  var half=fit.len/2,ux=Math.cos(snapped),uy=Math.sin(snapped);
  return[p1p({x:(cx-ux*half)/(aspect||1),y:cy-uy*half}),p1p({x:(cx+ux*half)/(aspect||1),y:cy+uy*half})];
  function p1p(p){return{x:Math.min(1,Math.max(0,p.x)),y:Math.min(1,Math.max(0,p.y))};}
}
/*FT-END*/

var ftState={lostSince:0,lastPredAt:0,lmSm:ftLmMake(),fingers:[]};
/* 指ごとの状態（複数指同時描画）: 人差し指は既存リング、他は小リングを生成 */
FT_FINGERS.forEach(function(def,idx){
  var ringEl=ring;
  if(idx>0){
    ringEl=document.createElement('div');
    ringEl.className='finger-ring finger-ring-sub';ringEl.hidden=true;
    ringEl.setAttribute('aria-hidden','true');stage.appendChild(ringEl);
  }
  ftState.fingers.push({key:def.key,label:def.label,base:def.base,tipIdx:def.tip,
    seg:ftSegMake(),f:ftMake(),tip:ftTipMake(),stroke:null,lastPt:null,ringEl:ringEl,predMoved:0});
});
/* 旧コード互換エイリアス（人差し指） */
ftState.f=ftState.fingers[0].f;ftState.seg=ftState.fingers[0].seg;ftState.tip=ftState.fingers[0].tip;
function syncFingerAlias(){fingerStroke=ftState.fingers[0].stroke;
  ftState.f=ftState.fingers[0].f;ftState.seg=ftState.fingers[0].seg;ftState.tip=ftState.fingers[0].tip;}
function hideFingerRings(){ftState.fingers.forEach(function(fs){fs.ringEl.hidden=true;fs.ringEl.style.opacity='';});}
function resetFingerStates(dropStrokes){
  ftState.fingers.forEach(function(fs){
    fs.seg=ftSegMake();fs.f=ftMake();ftTipReset(fs.tip);fs.lastPt=null;fs.predMoved=0;
    if(dropStrokes)fs.stroke=null;
  });
  ftState.lostSince=0;ftState.lmSm=ftLmMake();syncFingerAlias();
}
function strokeLength(pts){var L=0;for(var i=1;i<pts.length;i++)L+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);return L;}
function finishFingerStroke(fs){
  fs=fs||ftState.fingers[0];
  if(!fs.stroke)return false;
  var s=fs.stroke;fs.stroke=null;
  if(current===s)current=null;
  var done=false;
  /* 手のひらを見せただけの微小ストロークは捨てる（複数指の誤描画対策） */
  if(s.pts.length>1&&strokeLength(s.pts)>=.015){
    var tool=s.tool,flabel=finishStroke(s);
    emitKaki('kaki:stroke',{mode:mode});
    hud.textContent=strokeDoneHud(flabel,'finger',tool);
    done=true;
  }
  syncFingerAlias();redraw();
  return done;
}
function finishAllFingerStrokes(){
  var done=false;
  ftState.fingers.forEach(function(fs){if(finishFingerStroke(fs))done=true;});
  return done;
}
/* 距離バッジ: 手の大きさから推定し、近すぎ/遠すぎの時だけ出す（EMA＋ヒステリシスでチラつき防止） */
var distHintEl=document.getElementById('distHint'),distSpanEma=0,distState='ok';
function updateDistHint(lm,va){
  if(!distHintEl)return;
  if(!lm){distHintEl.hidden=true;distSpanEma=0;distState='ok';return;}
  var d=ftDistanceHint(lm,va);if(!d)return;
  distSpanEma=distSpanEma?distSpanEma*.8+d.span*.2:d.span;
  var span=distSpanEma,cm=Math.round(8.65/span);
  if(distState==='near'&&span<.225)distState='ok';
  else if(distState==='far'&&span>.155)distState='ok';
  else if(span>.24)distState='near';
  else if(span<.14)distState='far';
  if(distState==='ok'){distHintEl.hidden=true;return;}
  distHintEl.hidden=false;
  distHintEl.textContent=distState==='near'
    ?'📏 近すぎかも（約'+cm+'cm）。ピントが合う40〜60cmまで離してね'
    :'📏 遠すぎかも（約'+cm+'cm）。スマホから40〜60cmまで近づけてね';
}
function onHands(res){
  var lm=res.multiHandLandmarks&&res.multiHandLandmarks[0];
  var now=performance.now();
  if(fingerCb)fingerCb(!!lm);
  if(lm)noteActivity('finger');
  if(!lm){
    /* 検出ロス: 600ms猶予＋速度減衰の予測継続（最大450ms・累計0.10まで）。
       端へ向かう途中で手がはみ出して検出が切れても、線が端に届く。
       復帰時に大きく移動していたら ftSegStep 側で接続せず新規に切る */
    var anyStroke=ftState.fingers.some(function(fs,idx){return ftFingerEnabled(idx,fingerCount)&&!!fs.stroke;});
    if(anyStroke&&!ftState.lostSince){ftState.lostSince=now;ftState.lastPredAt=now;
      ftState.fingers.forEach(function(fs){fs.predMoved=0;});}
    if(anyStroke&&now-ftState.lostSince<FT_LOST_GRACE_MS){
      var elapsed=now-ftState.lostSince,dtMs=now-ftState.lastPredAt;ftState.lastPredAt=now;
      var appended=false;
      ftState.fingers.forEach(function(fs,idx){
        if(!ftFingerEnabled(idx,fingerCount)){fs.ringEl.hidden=true;return;}
        fs.ringEl.style.opacity='.35';
        var pt=ftPredictStep(fs,elapsed,dtMs);
        if(pt){fs.stroke.pts.push(pt);fs.lastPt=pt;appended=true;
          fs.ringEl.hidden=false;fs.ringEl.style.left=(pt.x*100)+'%';fs.ringEl.style.top=(pt.y*100)+'%';}
      });
      if(appended)redraw();
      return;
    }
    hideFingerRings();updateDistHint(null);
    var finished=finishAllFingerStrokes();
    resetFingerStates(true);
    if(camStream&&!finished)hud.textContent='✋ 手のひらをカメラに向けて指を伸ばしてね';
    return;
  }
  if(hud.textContent.indexOf('手のひらをカメラに向けて')>=0)
    hud.textContent='☝️ なぞると描けます。端まで描けるので中央で動かしてOK。'+(fingerCount>1?'複数指でも一気に描けます。':'人差し指だけにフォーカスしています（メニューで複数指に切替可）。');
  var wasLost=ftState.lostSince>0;
  ftState.lostSince=0;
  /* 骨格平滑化→指先吸着補正（全指）。補正済み指先を判定・描画・カーソルで共通使用 */
  lm=ftLmSmooth(ftState.lmSm,lm,now);
  var fix=ftTipFix(ftState.tip,lm,now);lm=fix.lm;
  for(var fi=1;fi<Math.min(fingerCount,ftState.fingers.length);fi++){
    var fsx=ftState.fingers[fi];
    lm=ftTipFix(fsx.tip,lm,now,fsx.base).lm;
  }
  var va=video.videoWidth/Math.max(1,video.videoHeight),
      sa=stage.clientWidth/Math.max(1,stage.clientHeight);
  updateDistHint(lm,va);
  ftState.fingers.forEach(function(fs,idx){
    if(!ftFingerEnabled(idx,fingerCount)){fs.ringEl.hidden=true;return;}
    var tip=lm[fs.tipIdx];
    var rawX=isMirrored()?1-tip.x:tip.x,rawY=tip.y;
    /* cover補正＋ゲイン: 中央80%の動きで端まで届く。端ではクランプして張り付く */
    var mapped=ftMapStage(rawX,rawY,va,sa,fingerGain);
    var lastStrokePt=fs.stroke&&fs.stroke.pts.length?fs.stroke.pts[fs.stroke.pts.length-1]:null;
    var step=ftSegStep(fs.seg,lm,mapped,
      {hasStroke:!!fs.stroke,lastStrokePt:lastStrokePt,wasLost:wasLost,base:fs.base});
    if(step.resetFilter)fs.f=ftMake();
    var pt=ftFilter(fs.f,mapped.x,mapped.y,now);
    var x=ftClamp01(pt.x),y=ftClamp01(pt.y);
    fs.ringEl.hidden=false;fs.ringEl.style.opacity='';
    fs.ringEl.style.left=(x*100)+'%';fs.ringEl.style.top=(y*100)+'%';
    fs.ringEl.classList.toggle('drawing',step.drawing); /* 色は状態で決める（猶予中も赤） */
    if(idx===0){
      ring.style.left=(x*100)+'%';
      ring.classList.toggle('drawing',step.drawing);
      if(fingerPointCb)fingerPointCb({x:x,y:y,drawing:step.drawing,pinch:step.judge.pinch,spread:step.judge.spread});
    }
    if(step.finish)finishFingerStroke(fs);
    if(step.append){
      if(!fs.stroke){fs.stroke=makeStroke(null);fs.stroke.finger=true;fs.stroke.fingerKey=fs.key;}
      var pts=fs.stroke.pts,last=pts[pts.length-1];
      if(wasLost&&!step.cut&&last&&Math.hypot(x-last.x,y-last.y)<FT_LOST_CONNECT)
        pts.push({x:(last.x+x)/2,y:(last.y+y)/2});
      if(!last||Math.hypot(x-last.x,y-last.y)>.0018){
        pts.push({x:x,y:y});if(idx===0)current=fs.stroke;redraw();
      }
    }
    fs.lastPt={x:x,y:y};
  });
  syncFingerAlias();
}
/* ---- ホワイトボードモード ---- */
var tabLife=document.getElementById('tabLife'),tabBoard=document.getElementById('tabBoard');
var wbBg=document.getElementById('wbBg'),wbImg=document.getElementById('wbImg'),wbTools=document.getElementById('wbTools');
function setMode(m){
  if(BUSINESS)m='board'; /* 法人モードはホワイトボード固定（キャラ生成の遊び要素を出さない） */
  if(demoOn&&m==='board')stopDemo(true);
  finishAllFingerStrokes(); /* 描画途中の線は旧モード側に確定してから切り替える */
  resetFingerStates(true);
  mode=m;current=null;
  queueWatch({t:'mode',mode:m});
  tabLife.classList.toggle('sel',m==='life');tabBoard.classList.toggle('sel',m==='board');
  wbTools.hidden=m!=='board';
  if(m==='board'){
    if(stopAnim)stopAnim();creatureEl.className='creature';creatureEl.innerHTML='';creatureEl.style.transform='';
    verdict.hidden=true;changeBtn.hidden=true;shareBtn.hidden=true;if(videoBtn)videoBtn.hidden=true;if(hiresBtn)hiresBtn.hidden=true;hideSimilar();
    if(!camStream){wbBg.hidden=false;demoBg.style.display='none';}
    hud.textContent='ホワイトボード：白キャンバスに描けます。写真・資料を背景にもできます。';
  }else{
    wbBg.hidden=true;if(!camStream)demoBg.style.display='';
    if(born){creatureEl.innerHTML=born.svg;creatureEl.className='creature born';if(stopAnim)stopAnim();stopAnim=window.KakiLife.animate(creatureEl,born);verdict.hidden=false;changeBtn.hidden=false;shareBtn.hidden=false;}
    hud.textContent='キャラモード：描いて「キャラ誕生！」を押そう。';
  }
  if(m==='board'&&eraserOn){wbTool='eraser';syncWbToolBtns();}
  redraw();updateMainBtn();toast(m==='board'?'ホワイトボードモード':'キャラモード');
}
tabLife.addEventListener('click',function(){setMode('life');});
tabBoard.addEventListener('click',function(){setMode('board');});
[['wbPen','pen'],['wbMarker','marker'],['wbEraser','eraser']].forEach(function(pair){
  document.getElementById(pair[0]).addEventListener('click',function(){
    wbTool=pair[1];
    eraserOn=pair[1]==='eraser';syncEraserBtn();
    ['wbPen','wbMarker','wbEraser'].forEach(function(id){document.getElementById(id).classList.toggle('sel',id===pair[0]);});
    toast(pair[1]==='pen'?'ペン':pair[1]==='marker'?'マーカー（半透明）':'消しゴム');
  });
});
document.getElementById('wbGrid').addEventListener('click',function(){
  wbBg.classList.toggle('grid');this.classList.toggle('sel',wbBg.classList.contains('grid'));
  queueWatch({t:'grid',on:wbBg.classList.contains('grid')});
  toast(wbBg.classList.contains('grid')?'方眼オン':'方眼オフ');
});
document.getElementById('wbFile').addEventListener('change',function(e){
  var file=e.target.files&&e.target.files[0];if(!file)return;
  var url=URL.createObjectURL(file),img=new Image();
  img.onload=function(){wbImgObj=img;wbImg.src=url;wbImg.hidden=false;wbBg.hidden=false;demoBg.style.display='none';
    hud.textContent='背景に読み込みました。資料や実物の写真に直接書き込めます。';toast('背景を設定しました');};
  img.onerror=function(){toast('画像を読み込めませんでした');};
  img.src=url;
});
function boardBlob(cb){
  var W=1600,H=1200,c=document.createElement('canvas');c.width=W;c.height=H;var x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,W,H);
  if(wbBg.classList.contains('grid')){
    x.strokeStyle='#dbe7ef';x.lineWidth=1;
    for(var gx=0;gx<=W;gx+=56){x.beginPath();x.moveTo(gx,0);x.lineTo(gx,H);x.stroke();}
    for(var gy=0;gy<=H;gy+=56){x.beginPath();x.moveTo(0,gy);x.lineTo(W,gy);x.stroke();}
  }
  function strokesAndDone(){
    var off=document.createElement('canvas');off.width=W;off.height=H;
    drawStrokeList(off.getContext('2d'),W,H,wbStrokes);
    x.drawImage(off,0,0);
    c.toBlob(function(b){cb(b);},'image/png');
  }
  if(camStream&&video.videoWidth){
    var vw=video.videoWidth,vh=video.videoHeight,scale=Math.max(W/vw,H/vh);
    if(isMirrored()){x.save();x.translate(W,0);x.scale(-1,1);}
    x.drawImage(video,(W-vw*scale)/2,(H-vh*scale)/2,vw*scale,vh*scale);
    if(isMirrored())x.restore();
    strokesAndDone();
  }else if(wbImgObj){
    var iw=wbImgObj.naturalWidth,ih=wbImgObj.naturalHeight,sc2=Math.min(W/iw,H/ih);
    x.drawImage(wbImgObj,(W-iw*sc2)/2,(H-ih*sc2)/2,iw*sc2,ih*sc2);
    strokesAndDone();
  }else strokesAndDone();
}
function saveBoard(how){
  boardBlob(function(blob){
    if(!blob){toast('保存に失敗しました');return;}
    if(how==='share'){
      var file=new File([blob],'kakiugoku-board.png',{type:'image/png'});
      if(navigator.canShare&&navigator.canShare({files:[file]})){navigator.share({files:[file],text:'カキウゴク ホワイトボード'}).catch(function(){});return;}
      toast('共有シートが使えないため保存します');
    }
    if(how==='copy'&&navigator.clipboard&&window.ClipboardItem){
      navigator.clipboard.write([new ClipboardItem({'image/png':blob})]).then(function(){toast('クリップボードにコピーしました');}).catch(function(){toast('コピーできませんでした。保存します');downloadBlob(blob);});
      return;
    }
    downloadBlob(blob);
  });
  function downloadBlob(blob){
    var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='kakiugoku-board.png';a.click();
    toast('PNGを保存しました');
  }
}
/* 法人ホワイトボード：近似変換を図形整形として使う */
var wbSimilarBtn=document.getElementById('wbSimilarBtn');
if(wbSimilarBtn)wbSimilarBtn.addEventListener('click',function(){
  if(!window.KakiSimilar){toast('近似変換を読み込み中です');return;}
  var list=wbStrokes.filter(function(s){return s.tool!=='eraser';});
  if(!list.length){toast('まず描いてから近似変換を押してください');return;}
  var cands=window.KakiSimilar.suggest(list);
  if(!cands.length){toast('候補が出ませんでした');return;}
  var f=window.KakiSimilar.features(list);
  var box={x:f.minX,y:f.minY,w:f.w,h:f.h};
  var html='<button type="button" class="card-close" data-wb-close="1" aria-label="閉じる" title="閉じる">×</button><p class="sim-title">「'+cands[0].label+'」に似ています。綺麗な図形に変換しますか？</p><div class="sim-chips">';
  cands.forEach(function(c,i){
    html+='<button type="button" class="'+(i===0?'sim-main':'')+'" data-wb-sim="'+c.id+'">'+c.label+'に変換 <span class="sim-score">'+c.score+'</span></button>';
  });
  html+='<button type="button" data-wb-keep="1">このまま</button></div>';
  similarBox.innerHTML=html;similarBox.hidden=false;
  [].forEach.call(similarBox.querySelectorAll('button'),function(b){
    b.addEventListener('click',function(){
      if(b.getAttribute('data-wb-close')||b.getAttribute('data-wb-keep')){hideSimilar();return;}
      var id=b.getAttribute('data-wb-sim');
      var clean=window.KakiSimilar.outlineStrokes(id,box,color,+widthRange.value);
      if(!clean.length){toast('変換できませんでした');return;}
      wbStrokes=clean;current=null;redraw();
      queueWatch({t:'clear',mode:'board'});
      clean.forEach(function(s){queueWatch({t:'stroke',mode:'board',stroke:slimStroke(s)});});
      hideSimilar();
      var label=(cands.filter(function(c){return c.id===id;})[0]||{}).label||id;
      toast('「'+label+'」の図形に変換しました');
      hud.textContent='近似変換：'+label+'の綺麗な輪郭に整えました。PNG保存・印刷もできます。';
    });
  });
});
document.getElementById('wbSave').addEventListener('click',function(){saveBoard('download');});
document.getElementById('wbShare').addEventListener('click',function(){saveBoard('share');});
document.getElementById('wbCopy').addEventListener('click',function(){saveBoard('copy');});

/* ---- カメラなし擬似体験（デモ再生） ---- */
var demoOn=false,demoGen=0,demoTimer=null,demoIdx=0;
var demoBar=document.getElementById('demoBar'),demoText=document.getElementById('demoText'),demoBtn=document.getElementById('demoBtn');
function demoShapes(kind){
  function line(pts){return pts;}
  function arc(cx,cy,rx,ry,a0,a1,n){var o=[];for(var i=0;i<=n;i++){var a=a0+(a1-a0)*i/n;o.push({x:cx+rx*Math.cos(a),y:cy+ry*Math.sin(a)});}return o;}
  function poly(pts,n){var o=[];for(var i=0;i<pts.length-1;i++){for(var j=0;j<n;j++){var t=j/n;o.push({x:pts[i][0]+(pts[i+1][0]-pts[i][0])*t,y:pts[i][1]+(pts[i+1][1]-pts[i][1])*t});}}o.push({x:pts[pts.length-1][0],y:pts[pts.length-1][1]});return o;}
  if(kind===0)return[ // 車っぽい
    poly([[.16,.62],[.2,.5],[.34,.48],[.42,.34],[.62,.34],[.72,.48],[.86,.52],[.88,.62],[.16,.62]],7),
    arc(.32,.66,.07,.09,0,Math.PI*2,18),arc(.7,.66,.07,.09,0,Math.PI*2,18),
    poly([[.46,.4],[.46,.48],[.6,.48]],5)];
  if(kind===1)return[ // 魚っぽい
    arc(.46,.5,.3,.17,0,Math.PI*2,36),
    poly([[.74,.5],[.9,.34],[.88,.5],[.9,.66],[.74,.5]],6),
    arc(.3,.46,.025,.035,0,Math.PI*2,10)];
  if(kind===2)return[ // ロケットっぽい
    poly([[.5,.14],[.62,.34],[.62,.66],[.38,.66],[.38,.34],[.5,.14]],8),
    arc(.5,.42,.06,.08,0,Math.PI*2,16),
    poly([[.38,.6],[.26,.78],[.4,.74]],6),poly([[.62,.6],[.74,.78],[.6,.74]],6)];
  return[ // 鳥っぽい
    arc(.44,.52,.24,.16,0,Math.PI*2,32),
    poly([[.62,.42],[.8,.3],[.66,.5]],6),
    poly([[.4,.44],[.24,.24],[.3,.5]],6),
    arc(.56,.44,.02,.03,0,Math.PI*2,10)];
}
function demoClear(){
  strokes=[];current=null;born=null;if(stopAnim)stopAnim();
  creatureEl.style.transform='';creatureEl.className='creature';creatureEl.innerHTML='';
  verdict.hidden=true;changeBtn.hidden=true;shareBtn.hidden=true;if(videoBtn)videoBtn.hidden=true;if(hiresBtn)hiresBtn.hidden=true;hideSimilar();redraw();
}
function startDemo(force){
  if(isViewing||mode!=='life')return;
  if(camStream&&!force)return;
  demoOn=true;var gen=++demoGen;updateMainBtn();
  demoBar.classList.add('playing');
  var scd=document.getElementById('spaceCta');if(scd)scd.hidden=true;
  demoText.textContent='▶ デモ';
  demoBtn.textContent='✋ 自分で描く';
  hud.textContent='デモ再生中。画面タップで自分で描けます。';
  (function cycle(){
    if(!demoOn||gen!==demoGen)return;
    demoClear();
    color=COLORS[demoIdx%COLORS.length];
    var shapes=demoShapes(demoIdx%4);demoIdx++;
    var si=0,pi=0,cur=null;
    (function step(){
      if(!demoOn||gen!==demoGen)return;
      if(si>=shapes.length){
        var life=showLife();
        verdict.hidden=false;verdict.innerHTML=verdictHTML(life,false);
        changeBtn.hidden=false;shareBtn.hidden=false;if(videoBtn)videoBtn.hidden=false;if(hiresBtn)hiresBtn.hidden=false;hud.textContent='生まれました！タップで自分で描けます。';
        demoTimer=setTimeout(cycle,4200);
        return;
      }
      if(!cur){cur={color:color,width:7,pts:[]};strokes.push(cur);pi=0;}
      for(var k=0;k<3&&pi<shapes[si].length;k++)cur.pts.push(shapes[si][pi++]);
      redraw();
      if(pi>=shapes[si].length){si++;cur=null;}
      demoTimer=setTimeout(step,34);
    })();
  })();
}
function stopDemo(clear){
  if(!demoOn)return;
  demoOn=false;demoGen++;if(demoTimer)clearTimeout(demoTimer);
  demoBar.classList.remove('playing');
  var scd2=document.getElementById('spaceCta');if(scd2&&!camStream&&mode==='life')scd2.hidden=false;
  demoText.textContent='▶ デモ';
  demoBtn.textContent='▶ 再生';
  if(clear){demoClear();setBornState(false);updateMainBtn();
    hud.textContent='どうぞ描いてみてください。タッチ／マウスで描けます。カメラ起動で指先描画もできます。';}
}
demoBtn.addEventListener('click',function(){demoOn?stopDemo(true):startDemo();});

/* ---- みんなで見る（観覧モード） ---- */
var params=new URLSearchParams(location.search);
var viewRoom=(params.get('room')||'').toUpperCase();
var isViewing=params.get('view')==='1'&&/^[A-Z0-9]{4,10}$/.test(viewRoom);
var watchRoom=null,watchQueue=[],watchTimer=null,watchEventsSent=0,watchFailed=false;
var myPid=(function(){try{var v=sessionStorage.getItem('kakiPid');if(!v){v='p'+Math.random().toString(36).slice(2,12);sessionStorage.setItem('kakiPid',v);}return v;}catch(e){return 'p'+Math.random().toString(36).slice(2,12);}})();
var hostToken=null,isHost=false,roomPerm='draw',participantCount=0,eventCounter=0,syncSince='';
var watchBtn=document.getElementById('watchBtn'),watchBox=document.getElementById('watchBox'),
    watchUrl=document.getElementById('watchUrl'),watchCode=document.getElementById('watchCode'),
    watchMsg=document.getElementById('watchMsg');
function slimStroke(s){
  var pts=s.pts,step=Math.max(1,Math.ceil(pts.length/240)),o=[];
  for(var i=0;i<pts.length;i+=step)o.push({x:Math.round(pts[i].x*1000)/1000,y:Math.round(pts[i].y*1000)/1000});
  var last=pts[pts.length-1];
  if(o.length&&last)o.push({x:Math.round(last.x*1000)/1000,y:Math.round(last.y*1000)/1000});
  return{color:s.color,width:s.width,tool:s.tool||undefined,pts:o};
}
function snapshotEvent(){
  return{t:'snapshot',mode:mode,strokes:strokes.map(slimStroke),wbStrokes:wbStrokes.map(slimStroke),
    grid:wbBg.classList.contains('grid'),
    born:born?{seed:born.seed,color:color,similar:bornSimilar}:null};
}
function queueWatch(ev){
  if(!watchRoom||watchFailed)return;
  if(isViewing&&roomPerm!=='draw')return;
  ev.pid=myPid;ev.id=myPid+'-'+(++eventCounter);
  watchQueue.push(ev);watchEventsSent++;
  if(isHost&&watchEventsSent%100===0){var snap=snapshotEvent();snap.pid=myPid;snap.id=myPid+'-snap'+eventCounter;watchQueue.push(snap);}
  if(watchTimer)return;
  watchTimer=setTimeout(flushWatch,600);
}
function flushWatch(){
  watchTimer=null;
  if(!watchRoom||!watchQueue.length)return;
  var events=watchQueue.splice(0,watchQueue.length);
  fetch('/api/room',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({room:watchRoom,events:events,pid:myPid,hostToken:hostToken||undefined})})
  .then(function(r){if(!r.ok)throw new Error(r.status);})
  .catch(function(){watchUnavailable();});
}
function watchUnavailable(){
  watchFailed=true;watchRoom=null;watchQueue=[];
  watchBox.hidden=true;watchMsg.hidden=false;
  watchMsg.textContent='観覧機能は準備中です（サーバー側のKV設定がまだのため）。描画やホワイトボード自体はそのまま使えます。';
  watchBtn.textContent='👀 みんなで見る（準備中）';
}
function makeRoomCode(){
  var A='ABCDEFGHJKMNPQRSTUVWXYZ23456789',o='';
  var buf=new Uint8Array(6);crypto.getRandomValues(buf);
  for(var i=0;i<6;i++)o+=A[buf[i]%A.length];
  return o;
}
function setPermUI(perm){
  roomPerm=perm;
  document.getElementById('permDraw').classList.toggle('sel',perm==='draw');
  document.getElementById('permView').classList.toggle('sel',perm==='view');
  document.body.classList.toggle('view-only',isViewing&&perm!=='draw');
  updateRoomBanner();
}
function updateRoomBanner(){
  var wc=document.getElementById('watchCount');
  if(wc&&watchRoom)wc.textContent='参加中：'+participantCount+'人（あなた含む）／権限：'+(roomPerm==='draw'?'みんなで書く':'観覧のみ');
  if(isViewing){
    var banner=document.getElementById('viewBanner');
    banner.innerHTML=(roomPerm==='draw'?'✏️ みんなで書く 参加中':'👀 みんなで見る 観覧中')+
      '（ルーム <b>'+viewRoom+'</b>・参加'+participantCount+'人）― '+
      (roomPerm==='draw'?'あなたの線も全員に同期します。色は自動割当です。':'描く人の画面がそのまま映ります。')+
      ' <a href="/">自分だけでも描く</a>';
  }
}
function joinRoom(room){
  return fetch('/api/room',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({room:room,action:'join',pid:myPid,hostToken:hostToken||undefined})})
  .then(function(r){if(!r.ok)throw new Error(r.status);return r.json();})
  .then(function(d){
    participantCount=d.count||participantCount;
    if(d.color){color=d.color;
      [].forEach.call(swatchesEl.children,function(x,i){x.classList.toggle('sel',COLORS[i]===color);});}
    setPermUI(d.perm||roomPerm);
    emitKaki('kaki:qrjoin',{room:room,count:d.count});
    return d;
  });
}
function createWatch(opts){
  var silent=!!(opts&&opts.silent);
  if(isViewing)return Promise.resolve(null);
  if(demoOn&&!silent)stopDemo(false);
  if(watchRoom){if(!silent){watchBox.hidden=false;watchBox.scrollIntoView({behavior:'smooth',block:'nearest'});}return Promise.resolve(watchRoom);}
  watchBtn.disabled=true;watchBtn.textContent='リンクを発行中…';
  var code=makeRoomCode();
  hostToken='h'+Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2);
  return fetch('/api/room',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({room:code,action:'create',perm:roomPerm,hostToken:hostToken})})
  .then(function(r){if(!r.ok)throw new Error(r.status);return r.json();})
  .then(function(){
    isHost=true;watchRoom=code;watchFailed=false;watchEventsSent=0;syncSince='';
    var snap=snapshotEvent();snap.pid=myPid;snap.id=myPid+'-snap0';
    return fetch('/api/room',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({room:code,events:[snap],pid:myPid,hostToken:hostToken})})
    .then(function(r){if(!r.ok)throw new Error(r.status);})
    .then(function(){return joinRoom(code);})
    .then(function(){
      var url=location.origin+'/?room='+code+'&view=1';
      watchUrl.value=url;
      watchCode.textContent='ルームコード：'+code+'（周りの人はQRを読むか、リンクを開くだけ）';
      if(window.KakiQR)window.KakiQR.draw(document.getElementById('watchQr'),url);
      watchBox.hidden=false;watchMsg.hidden=true;
      watchBtn.disabled=false;watchBtn.textContent='✏️ みんなで書く／見る中（ルーム '+code+'）';
      updateRoomBanner();
      if(!silent){toast('リンクを発行しました。QRを見せてください');
      watchBox.scrollIntoView({behavior:'smooth',block:'nearest'});}
      startRoomSync();
      return code;
    });
  })
  .catch(function(){watchBtn.disabled=false;isHost=false;hostToken=null;watchUnavailable();return null;});
}
[['permDraw','draw'],['permView','view']].forEach(function(pair){
  document.getElementById(pair[0]).addEventListener('click',function(){
    if(isViewing){toast('権限はルーム作成者が切り替えます');return;}
    setPermUI(pair[1]);
    toast(pair[1]==='draw'?'参加者はみんなで書けます':'参加者は観覧のみになります');
    if(watchRoom&&isHost){
      fetch('/api/room',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({room:watchRoom,action:'perm',perm:pair[1],hostToken:hostToken})})
      .catch(function(){toast('権限切替に失敗しました');});
    }
  });
});
watchBtn.addEventListener('click',createWatch);
var wbWatchBtn=document.getElementById('wbWatchBtn');
if(wbWatchBtn)wbWatchBtn.addEventListener('click',createWatch);
document.getElementById('watchCopy').addEventListener('click',function(){
  watchUrl.select();
  if(navigator.clipboard)navigator.clipboard.writeText(watchUrl.value).then(function(){toast('観覧リンクをコピーしました');});
  else{document.execCommand('copy');toast('観覧リンクをコピーしました');}
});
document.getElementById('watchShare').addEventListener('click',function(){
  if(navigator.share)navigator.share({title:'カキウゴク みんなで見る',text:'描いてるところを一緒に見よう',url:watchUrl.value}).catch(function(){});
  else toast('共有シートが使えません。コピーしてください');
});

/* 観覧側：ポーリングで差分を受け取る */
function applyWatchEvent(ev){
  if(ev.pid&&ev.pid===myPid)return;
  if(ev.t==='snapshot'){
    strokes=ev.strokes||[];wbStrokes=ev.wbStrokes||[];
    wbBg.classList.toggle('grid',!!ev.grid);
    if(ev.mode&&ev.mode!==mode)setMode(ev.mode);
    if(ev.born&&strokes.length){color=ev.born.color||color;var l=showLife(ev.born.seed,ev.born.similar||undefined);
      verdict.hidden=false;verdict.innerHTML=verdictHTML(l,false);}
    redraw();
  }else if(ev.t==='mode'){
    if(ev.mode!==mode)setMode(ev.mode);
  }else if(ev.t==='stroke'){
    (ev.mode==='board'?wbStrokes:strokes).push(ev.stroke);redraw();
    hud.textContent='観覧中：描いています…';
  }else if(ev.t==='replace'){
    var rlist=ev.mode==='board'?wbStrokes:strokes;
    if(rlist.length)rlist[rlist.length-1]=ev.stroke;redraw();
  }else if(ev.t==='undo'){
    (ev.mode==='board'?wbStrokes:strokes).pop();redraw();
  }else if(ev.t==='clear'){
    if(ev.mode==='board'){wbStrokes=[];}
    else{strokes=[];born=null;if(stopAnim)stopAnim();creatureEl.className='creature';creatureEl.innerHTML='';verdict.hidden=true;}
    redraw();hud.textContent='観覧中：消しました。次が始まります。';
  }else if(ev.t==='grid'){
    wbBg.classList.toggle('grid',!!ev.on);
  }else if(ev.t==='born'){
    strokes=ev.strokes||strokes;color=ev.color||color;
    if(mode!=='life')setMode('life');
    var life=showLife(ev.seed,ev.similar||undefined);
    verdict.hidden=false;verdict.innerHTML=verdictHTML(life,false);
    hud.textContent='観覧中：キャラが生まれました！';
    redraw();
  }
}
function startRoomSync(){
  var misses=0;
  (function poll(){
    var room=isViewing?viewRoom:watchRoom;
    if(!room)return;
    fetch('/api/room?room='+encodeURIComponent(room)+'&since='+encodeURIComponent(syncSince),{cache:'no-store'})
    .then(function(r){if(!r.ok)throw new Error(r.status);return r.json();})
    .then(function(d){
      misses=0;
      (d.events||[]).forEach(applyWatchEvent);
      if(typeof d.seq==='string')syncSince=d.seq;
      if(typeof d.count==='number')participantCount=d.count;
      if(d.perm&&d.perm!==roomPerm){
        setPermUI(d.perm);
        if(isViewing)toast(d.perm==='draw'?'みんなで書けるようになりました':'観覧のみになりました');
      }
      updateRoomBanner();
      setTimeout(poll,1000);
    })
    .catch(function(){
      misses++;
      if(isViewing)hud.textContent=misses>3?'ルームが終了しているか、観覧機能は準備中です。':'ルームに接続中…';
      setTimeout(poll,2000);
    });
  })();
  setInterval(function(){
    var room=isViewing?viewRoom:watchRoom;
    if(!room)return;
    fetch('/api/room',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({room:room,action:'heartbeat',pid:myPid,hostToken:hostToken||undefined})})
    .then(function(r){return r.ok?r.json():null;})
    .then(function(d){if(d&&typeof d.count==='number'){participantCount=d.count;updateRoomBanner();}})
    .catch(function(){});
  },30000);
}
function startViewing(){
  document.body.classList.add('viewing');
  demoBar.hidden=true;
  watchRoom=viewRoom;
  var banner=document.getElementById('viewBanner');
  banner.hidden=false;
  hud.textContent='ルームに接続中…';
  joinRoom(viewRoom)
  .then(function(){
    hud.textContent=roomPerm==='draw'?'みんなで書けます。描いてみよう。':'観覧中：描く人の線がここに映ります。';
  })
  .catch(function(){hud.textContent='ルームが終了しているか、観覧機能は準備中です。';});
  startRoomSync();
}

window.KakiApp={
  startCamera:startCamera,stopCamera:stopCamera,listCameras:listCameras,
  startDemo:startDemo,stopDemo:stopDemo,
  isDemoOn:function(){return demoOn;},
  isBorn:function(){return !!born;},
  hasStrokes:function(){return strokes.length>0||wbStrokes.length>0;},
  clearAll:function(){clearBtn.click();},
  blowLife:function(){mainBtn.click();},
  createWatch:createWatch,
  getWatchUrl:function(){return watchRoom?watchUrl.value:null;},
  getRoomCode:function(){return watchRoom;},
  getDeviceId:function(){return currentDeviceId;},
  getFacing:function(){return facing;},
  isCameraOn:function(){return !!camStream;},
  setVideoVisible:function(v){videoVisible=!!v;applyVideoVisibility();},
  isVideoVisible:function(){return videoVisible;},
  setMirror:function(v){mirrorOverride=(v===null||v===undefined)?null:!!v;video.classList.toggle('mirror',isMirrored());},
  isMirrored:isMirrored,
  onFinger:function(cb){fingerCb=cb;},
  onFingerPoint:function(cb){fingerPointCb=cb;},
  getMode:function(){return mode;},
  toast:toast,
  setExternalStrokes:function(list){
    var clean=(list||[]).filter(function(s){return s&&s.pts&&s.pts.length>1;}).map(function(s){
      return{color:s.color||color,width:s.width||7,tool:s.tool,pts:s.pts};});
    if(mode==='board')wbStrokes=clean;else strokes=clean;
    clean.forEach(function(s){queueWatch({t:'stroke',mode:mode,stroke:slimStroke(s)});});
    redraw();return clean.length;
  },
  onActivity:function(cb){activityCb=cb;},
  setCorrectLevel:setCorrectLevel,getCorrectLevel:function(){return correctLevel;},
  setFingerGain:setFingerGain,getFingerGain:function(){return fingerGain;},
  setFingerCount:setFingerCount,getFingerCount:function(){return fingerCount;},
  getPrintState:function(){return{mode:mode,born:born,strokes:strokes,wbStrokes:wbStrokes,color:color};}
};
updateMainBtn();
resize();
if(BUSINESS){
  document.body.classList.add('business-mode');
  var bb=document.getElementById('businessBar');if(bb)bb.hidden=false;
  demoBar.hidden=true;
  setMode('board');
  hud.textContent='法人モード：ホワイトボードに描けます。QR発行で参加者と共有、印刷・シート出力も使えます。';
}
if(isViewing)startViewing();
else if(!BUSINESS&&params.get('demo')!=='0'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)startDemo();

})();
