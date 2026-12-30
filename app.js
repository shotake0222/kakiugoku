(function(){
"use strict";
var stage=document.getElementById('stage'),canvas=document.getElementById('draw'),ctx=canvas.getContext('2d');
var video=document.getElementById('cam'),demoBg=document.getElementById('demoBg');
var hud=document.getElementById('hud'),verdict=document.getElementById('verdict');
var creatureEl=document.getElementById('creature'),ring=document.getElementById('fingerRing');
var mainBtn=document.getElementById('mainBtn'),camBtn=document.getElementById('camBtn'),flipBtn=document.getElementById('flipBtn');
var undoBtn=document.getElementById('undoBtn'),clearBtn=document.getElementById('clearBtn');
var changeBtn=document.getElementById('changeBtn'),shareBtn=document.getElementById('shareBtn');
var widthRange=document.getElementById('widthRange'),swatchesEl=document.getElementById('swatches');
var COLORS=['#e4572e','#173f5f','#1b998b','#f2b705','#7b4ba8','#e5488c','#222222'];
var color=COLORS[0],strokes=[],current=null,born=null,camStream=null,facing='environment',hands=null,handsBusy=false,fingerStroke=null;
var stopAnim=null;
var mode='life',wbStrokes=[],wbTool='pen',wbImgObj=null;

COLORS.forEach(function(c,i){
  var b=document.createElement('button');b.type='button';b.className='swatch'+(i===0?' sel':'');
  b.style.background=c;b.setAttribute('aria-label','色 '+c);
  b.addEventListener('click',function(){color=c;[].forEach.call(swatchesEl.children,function(x){x.classList.remove('sel')});b.classList.add('sel');toast('色を変えました');if(born)showLife(born.seed);});
  swatchesEl.appendChild(b);
});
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
    x.beginPath();s.pts.forEach(function(p,i){var px=p.x*W,py=p.y*H;i?x.lineTo(px,py):x.moveTo(px,py);});x.stroke();
  });
  x.globalAlpha=1;x.globalCompositeOperation='source-over';
}
function redraw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  drawStrokeList(ctx,canvas.width,canvas.height,(mode==='board'?wbStrokes:strokes).concat(current?[current]:[]));
}
function makeStroke(pt){
  return mode==='board'
    ?{color:color,width:+widthRange.value,tool:wbTool,pts:pt?[pt]:[]}
    :{color:color,width:+widthRange.value,pts:pt?[pt]:[]};
}
function posFromEvent(e){var r=stage.getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};}
canvas.addEventListener('pointerdown',function(e){canvas.setPointerCapture(e.pointerId);current=makeStroke(posFromEvent(e));});
canvas.addEventListener('pointermove',function(e){if(!current)return;current.pts.push(posFromEvent(e));redraw();});
function endPointer(){if(current&&current.pts.length>1){(mode==='board'?wbStrokes:strokes).push(current);hud.textContent=mode==='board'?'描けました。PNG保存・共有・コピーができます。':'描けました。「命を吹き込む」を押してみよう。';}current=null;redraw();}
canvas.addEventListener('pointerup',endPointer);canvas.addEventListener('pointercancel',endPointer);
undoBtn.addEventListener('click',function(){(mode==='board'?wbStrokes:strokes).pop();redraw();toast('ひとつ戻しました');});
clearBtn.addEventListener('click',function(){if(mode==='board'){wbStrokes=[];current=null;redraw();hud.textContent='全消ししました。';toast('全消ししました');return;}strokes=[];current=null;born=null;if(stopAnim)stopAnim();creatureEl.style.transform='';creatureEl.className='creature';creatureEl.innerHTML='';verdict.hidden=true;changeBtn.hidden=true;shareBtn.hidden=true;mainBtn.textContent='命を吹き込む';redraw();hud.textContent='消しました。もう一度描いてみよう。';});

/* ---- 形状解析と命の判定（マトリクス） ---- */
function analyze(){
  var pts=[];strokes.forEach(function(s){pts=pts.concat(s.pts);});
  if(pts.length<8)return null;
  var xs=pts.map(function(p){return p.x}),ys=pts.map(function(p){return p.y});
  var minX=Math.min.apply(null,xs),maxX=Math.max.apply(null,xs),minY=Math.min.apply(null,ys),maxY=Math.max.apply(null,ys);
  var w=Math.max(.01,maxX-minX),h=Math.max(.01,maxY-minY),aspect=w/h;
  var length=0,closedCount=0,topPts=0,bottomFlat=0;
  strokes.forEach(function(s){
    var L=0;for(var i=1;i<s.pts.length;i++){L+=Math.hypot(s.pts[i].x-s.pts[i-1].x,s.pts[i].y-s.pts[i-1].y);}
    length+=L;
    var a=s.pts[0],b=s.pts[s.pts.length-1];
    if(L>.08&&Math.hypot(a.x-b.x,a.y-b.y)<.09)closedCount++;
  });
  pts.forEach(function(p){if(p.y<minY+h*.3)topPts++;if(p.y>maxY-h*.12)bottomFlat++;});
  var topRatio=topPts/pts.length,bottomRatio=bottomFlat/pts.length;
  var roundness=Math.min(1,(w*h)/Math.max(.01,length*length/12));
  var closedRatio=strokes.length?closedCount/strokes.length:0;
  return{aspect:aspect,w:w,h:h,length:length,nStrokes:strokes.length,closedRatio:closedRatio,topRatio:topRatio,bottomRatio:bottomRatio,roundness:roundness,area:w*h};
}
function showLife(seed){
  born=window.KakiLife.generate(strokes,analyze(),color,seed);
  creatureEl.innerHTML=born.svg;
  creatureEl.className='creature born';
  if(stopAnim)stopAnim();
  stopAnim=window.KakiLife.animate(creatureEl,born);
  return born;
}
function verdictHTML(l,again){
  return '<b>'+(again?'生まれ変わりました！':'生まれました！')+'「'+l.title+' '+l.name+'」</b> '+l.species+'が'+l.verb+'。<br>生成理由：'+l.reasons.join('／')+'<br>命の種（シード）#'+l.seed.toString(16)+' ― 同じ線でも「別の命に変える」で無限に生まれ直します。';
}
mainBtn.addEventListener('click',function(){
  if(mode==='board'){saveBoard('download');return;}
  var f=analyze();
  if(!f){toast('まず線を描いてみよう');hud.textContent='まだ線がありません。画面をなぞるか、指で描いてください。';return;}
  var life=showLife();
  verdict.hidden=false;
  verdict.innerHTML=verdictHTML(life,false);
  changeBtn.hidden=false;shareBtn.hidden=false;mainBtn.textContent='もう一度、命を吹き込む';
  hud.textContent='命が吹き込まれました。別の命にも変えられます。';
});
changeBtn.addEventListener('click',function(){
  if(!born)return;var life=showLife();
  verdict.innerHTML=verdictHTML(life,true);
  toast('「'+life.name+'」に生まれ変わりました');
});

/* ---- 証拠写真とX共有 ---- */
function makeEvidence(cb){
  var W=1200,H=900,c=document.createElement('canvas');c.width=W;c.height=H;var x=c.getContext('2d');
  function finish(){
    // 線画
    x.lineCap='round';x.lineJoin='round';
    strokes.forEach(function(s){if(s.pts.length<2)return;x.strokeStyle=s.color;x.lineWidth=s.width*2.2;x.beginPath();s.pts.forEach(function(p,i){i?x.lineTo(p.x*W,p.y*(H-110)):x.moveTo(p.x*W,p.y*(H-110));});x.stroke();});
    var img=new Image();
    img.onload=function(){x.drawImage(img,W*.30,H*.34,W*.46,W*.46*190/300);banner();};
    img.onerror=banner;
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(born?born.svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 190"></svg>');
    function banner(){
      x.fillStyle='#173f5f';x.fillRect(0,H-110,W,110);
      x.fillStyle='#fff';x.font='bold 44px sans-serif';
      x.fillText('描いた線から「'+(born?born.name:'命')+'」が生まれて動き出した！',36,H-58);
      x.font='30px sans-serif';x.fillStyle='#f2b705';
      x.fillText('カキウゴク kakiugoku.pages.dev',36,H-18);
      c.toBlob(function(b){cb(b);},'image/png');
    }
  }
  if(camStream&&video.videoWidth){
    var vw=video.videoWidth,vh=video.videoHeight,scale=Math.max(W/vw,(H-110)/vh);
    if(facing==='user'){x.save();x.translate(W,0);x.scale(-1,1);}
    x.drawImage(video,(W-vw*scale)/2,((H-110)-vh*scale)/2,vw*scale,vh*scale);
    if(facing==='user')x.restore();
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

/* ---- カメラと指先追跡 ---- */
function loadScript(src){return new Promise(function(res,rej){var s=document.createElement('script');s.src=src;s.onload=res;s.onerror=rej;document.head.appendChild(s);});}
async function startCamera(){
  try{
    if(camStream)camStream.getTracks().forEach(function(t){t.stop()});
    camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:1280},height:{ideal:960}},audio:false});
    video.srcObject=camStream;video.classList.add('on');video.classList.toggle('mirror',facing==='user');
    demoBg.style.display='none';var wb=document.getElementById('wbBg');if(wb)wb.hidden=true;camBtn.textContent='カメラ停止';flipBtn.hidden=false;
    hud.textContent='指先追跡を準備中…';
    await startHands();
  }catch(e){
    hud.textContent='カメラを起動できませんでした。許可を確認するか、Chrome/Safariで開き直してください。デモ背景ではそのまま描けます。';
    toast('カメラ起動に失敗しました');
  }
}
function stopCamera(){
  if(camStream)camStream.getTracks().forEach(function(t){t.stop()});
  camStream=null;video.classList.remove('on');if(mode==='board'){var wb=document.getElementById('wbBg');if(wb)wb.hidden=false;demoBg.style.display='none';}else demoBg.style.display='';camBtn.textContent='カメラ起動';flipBtn.hidden=true;ring.hidden=true;
  hud.textContent='デモ背景です。タッチ／マウスで描けます。';
}
camBtn.addEventListener('click',function(){camStream?stopCamera():startCamera();});
flipBtn.addEventListener('click',function(){facing=facing==='environment'?'user':'environment';startCamera();});
async function startHands(){
  try{
    if(!window.Hands){
      await loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js');
    }
    if(!hands){
      hands=new window.Hands({locateFile:function(f){return 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/'+f;}});
      hands.setOptions({maxNumHands:1,modelComplexity:0,minDetectionConfidence:.6,minTrackingConfidence:.5});
      hands.onResults(onHands);
    }
    hud.textContent='人差し指を立てて動かすと描けます。指を曲げると線が切れます。';
    (async function loop(){
      if(!camStream)return;
      if(!handsBusy&&video.readyState>=2){handsBusy=true;try{await hands.send({image:video});}catch(e){}handsBusy=false;}
      requestAnimationFrame(loop);
    })();
  }catch(e){
    hud.textContent='指先追跡を読み込めませんでした。画面をなぞって描いてください。';
  }
}
function onHands(res){
  var lm=res.multiHandLandmarks&&res.multiHandLandmarks[0];
  if(!lm){ring.hidden=true;if(fingerStroke){(mode==='board'?wbStrokes:strokes).push(fingerStroke);fingerStroke=null;current=null;redraw();}return;}
  var tip=lm[8],pip=lm[6],midTip=lm[12],midPip=lm[10],thumb=lm[4];
  var x=facing==='user'?1-tip.x:tip.x,y=tip.y;
  var indexUp=tip.y<pip.y-.02,middleDown=midTip.y>midPip.y-.01;
  var pinch=Math.hypot(tip.x-thumb.x,tip.y-thumb.y)<.055;
  var drawing=(indexUp&&middleDown)||pinch;
  ring.hidden=false;ring.style.left=(x*100)+'%';ring.style.top=(y*100)+'%';
  ring.classList.toggle('drawing',drawing);
  if(drawing){
    if(!fingerStroke)fingerStroke=makeStroke(null);
    fingerStroke.pts.push({x:x,y:y});current=fingerStroke;redraw();
  }else if(fingerStroke){
    if(fingerStroke.pts.length>1){(mode==='board'?wbStrokes:strokes).push(fingerStroke);hud.textContent=mode==='board'?'描けました。PNG保存できます。':'描けました。「命を吹き込む」を押してみよう。';}
    fingerStroke=null;current=null;redraw();
  }
}
/* ---- ホワイトボードモード ---- */
var tabLife=document.getElementById('tabLife'),tabBoard=document.getElementById('tabBoard');
var wbBg=document.getElementById('wbBg'),wbImg=document.getElementById('wbImg'),wbTools=document.getElementById('wbTools');
function setMode(m){
  mode=m;current=null;
  tabLife.classList.toggle('sel',m==='life');tabBoard.classList.toggle('sel',m==='board');
  wbTools.hidden=m!=='board';
  if(m==='board'){
    if(stopAnim)stopAnim();creatureEl.className='creature';creatureEl.innerHTML='';creatureEl.style.transform='';
    verdict.hidden=true;changeBtn.hidden=true;shareBtn.hidden=true;
    if(!camStream){wbBg.hidden=false;demoBg.style.display='none';}
    mainBtn.textContent='PNGで保存';
    hud.textContent='ホワイトボード：白キャンバスに描けます。写真・資料を背景にもできます。';
  }else{
    wbBg.hidden=true;if(!camStream)demoBg.style.display='';
    mainBtn.textContent=born?'もう一度、命を吹き込む':'命を吹き込む';
    if(born){creatureEl.innerHTML=born.svg;creatureEl.className='creature born';if(stopAnim)stopAnim();stopAnim=window.KakiLife.animate(creatureEl,born);verdict.hidden=false;changeBtn.hidden=false;shareBtn.hidden=false;}
    hud.textContent='命モード：描いて「命を吹き込む」を押そう。';
  }
  redraw();toast(m==='board'?'ホワイトボードモード':'命モード');
}
tabLife.addEventListener('click',function(){setMode('life');});
tabBoard.addEventListener('click',function(){setMode('board');});
[['wbPen','pen'],['wbMarker','marker'],['wbEraser','eraser']].forEach(function(pair){
  document.getElementById(pair[0]).addEventListener('click',function(){
    wbTool=pair[1];
    ['wbPen','wbMarker','wbEraser'].forEach(function(id){document.getElementById(id).classList.toggle('sel',id===pair[0]);});
    toast(pair[1]==='pen'?'ペン':pair[1]==='marker'?'マーカー（半透明）':'消しゴム');
  });
});
document.getElementById('wbGrid').addEventListener('click',function(){
  wbBg.classList.toggle('grid');this.classList.toggle('sel',wbBg.classList.contains('grid'));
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
    if(facing==='user'){x.save();x.translate(W,0);x.scale(-1,1);}
    x.drawImage(video,(W-vw*scale)/2,(H-vh*scale)/2,vw*scale,vh*scale);
    if(facing==='user')x.restore();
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
document.getElementById('wbSave').addEventListener('click',function(){saveBoard('download');});
document.getElementById('wbShare').addEventListener('click',function(){saveBoard('share');});
document.getElementById('wbCopy').addEventListener('click',function(){saveBoard('copy');});

resize();
})();
