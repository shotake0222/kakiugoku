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
var MOTIFS=['car','plane','fish','bird','house','flower','rocket'];
var NAMES={car:'車',plane:'飛行機',fish:'魚',bird:'鳥',house:'家',flower:'花',rocket:'ロケット'};
var VERBS={car:'走り出しました',plane:'飛び立ちました',fish:'泳ぎ出しました',bird:'羽ばたき始めました',house:'明かりが灯りました',flower:'花が開きました',rocket:'発射しました'};

COLORS.forEach(function(c,i){
  var b=document.createElement('button');b.type='button';b.className='swatch'+(i===0?' sel':'');
  b.style.background=c;b.setAttribute('aria-label','色 '+c);
  b.addEventListener('click',function(){color=c;[].forEach.call(swatchesEl.children,function(x){x.classList.remove('sel')});b.classList.add('sel');toast('色を変えました');if(born)showCreature(born.motif);});
  swatchesEl.appendChild(b);
});
function toast(msg){var t=document.createElement('div');t.className='toast';t.textContent=msg;document.body.appendChild(t);setTimeout(function(){t.remove()},2200);}
function resize(){var r=stage.getBoundingClientRect(),d=window.devicePixelRatio||1;canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);redraw();}
window.addEventListener('resize',resize);
function redraw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);ctx.lineCap='round';ctx.lineJoin='round';
  strokes.concat(current?[current]:[]).forEach(function(s){
    if(s.pts.length<2)return;ctx.strokeStyle=s.color;ctx.lineWidth=s.width*(canvas.width/stage.clientWidth);
    ctx.beginPath();s.pts.forEach(function(p,i){var x=p.x*canvas.width,y=p.y*canvas.height;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();
  });
}
function posFromEvent(e){var r=stage.getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};}
canvas.addEventListener('pointerdown',function(e){canvas.setPointerCapture(e.pointerId);current={color:color,width:+widthRange.value,pts:[posFromEvent(e)]};});
canvas.addEventListener('pointermove',function(e){if(!current)return;current.pts.push(posFromEvent(e));redraw();});
function endPointer(){if(current&&current.pts.length>1){strokes.push(current);hud.textContent='描けました。「命を吹き込む」を押してみよう。';}current=null;redraw();}
canvas.addEventListener('pointerup',endPointer);canvas.addEventListener('pointercancel',endPointer);
undoBtn.addEventListener('click',function(){strokes.pop();redraw();toast('ひとつ戻しました');});
clearBtn.addEventListener('click',function(){strokes=[];current=null;born=null;creatureEl.className='creature';creatureEl.innerHTML='';verdict.hidden=true;changeBtn.hidden=true;shareBtn.hidden=true;mainBtn.textContent='命を吹き込む';redraw();hud.textContent='消しました。もう一度描いてみよう。';});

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
function judge(f){
  var s={car:0,plane:0,fish:0,bird:0,house:0,flower:0,rocket:0},why={car:[],plane:[],fish:[],bird:[],house:[],flower:[],rocket:[]};
  function add(m,n,r){s[m]+=n;if(r)why[m].push(r);}
  if(f.aspect>1.7){add('car',4,'横に長い形');add('plane',3,'横に長い形');add('fish',2,'横長の輪郭');}
  else if(f.aspect>1.25){add('car',2,'やや横長');add('fish',3,'やや横長');add('bird',1,'');}
  else if(f.aspect<.62){add('rocket',6,'縦に伸びた形');add('flower',1,'');}
  else if(f.aspect<.85){add('house',3,'家らしい縦横比');add('flower',2,'縦の茎らしい形');add('rocket',1,'');}
  else{add('house',3,'ほぼ正方形の収まり');add('flower',2,'丸く収まった形');}
  if(f.bottomRatio>.22){add('car',3,'下辺が平ら');add('house',2,'土台が平ら');}
  if(f.topRatio>.42){add('bird',3,'上部に張り出し');add('plane',1,'');}
  if(f.closedRatio>=.5){add('fish',1,'閉じた輪郭');add('house',1,'閉じた輪郭');}
  if(f.nStrokes>=4){add('flower',7,'線が多く花びららしい');add('house',1,'線が多い');}
  if(f.closedRatio>=.5&&f.aspect>1.35&&f.aspect<2.3)add('fish',3,'楕円に近い閉じた輪郭');
  else if(f.nStrokes===1){add('bird',1,'一筆の軽い線');}
  if(f.roundness>.55&&f.aspect>=.85&&f.aspect<=1.6){add('fish',1,'丸みが強い');add('flower',1,'丸みが強い');}
  if(f.length>2.2){add('plane',2,'長く伸びる線');add('bird',1,'');}
  if(f.aspect>1.25&&f.topRatio>.3)add('plane',2,'翼らしい膨らみ');
  if(f.aspect<.85&&f.topRatio>.35)add('rocket',2,'先端が尖る気配');
  var best=MOTIFS.slice().sort(function(a,b){return s[b]-s[a];})[0];
  return{motif:best,scores:s,why:why[best].filter(Boolean).slice(0,3)};
}

/* ---- 命イラスト（SVGテンプレート） ---- */
function creatureSVG(m,c){
  var dark='#173f5f',sun='#f2b705';
  var body={
  car:'<path d="M20 118 L34 84 Q38 74 52 72 L86 44 Q94 36 108 36 L168 36 Q182 36 194 48 L222 72 L262 80 Q278 84 278 100 L278 118 Q278 128 266 128 L246 128 A26 26 0 0 0 194 128 L104 128 A26 26 0 0 0 52 128 L32 128 Q20 128 20 118Z" fill="'+c+'"/><path d="M96 66 L116 46 L150 46 L150 66Z M160 46 L186 46 L206 66 L160 66Z" fill="#bfe3ea"/><circle cx="78" cy="128" r="24" fill="'+dark+'"/><circle class="wheel" cx="78" cy="128" r="10" fill="#fff"/><circle cx="220" cy="128" r="24" fill="'+dark+'"/><circle class="wheel" cx="220" cy="128" r="10" fill="#fff"/><circle cx="266" cy="96" r="7" fill="'+sun+'"/>',
  plane:'<path d="M14 96 Q90 66 210 58 L272 40 Q292 34 290 52 Q288 72 252 84 L150 104 L196 140 Q206 150 192 152 L140 150 L96 116 L44 122 Q16 124 14 96Z" fill="'+c+'"/><path class="wing" d="M120 84 L84 34 Q78 22 94 26 L150 62Z" fill="'+dark+'"/><path d="M30 92 L8 58 L38 62 L52 86Z" fill="'+dark+'"/><circle cx="238" cy="62" r="7" fill="#fff"/><circle cx="212" cy="68" r="6" fill="#fff"/><circle cx="188" cy="74" r="6" fill="#fff"/>',
  fish:'<path d="M30 90 Q110 26 196 52 Q252 68 252 90 Q252 112 196 128 Q110 154 30 90Z" fill="'+c+'"/><path d="M238 90 L292 52 Q300 90 292 128Z" fill="'+dark+'"/><path class="wing" d="M128 96 Q104 128 140 132 Q158 112 146 94Z" fill="'+sun+'"/><circle cx="76" cy="80" r="9" fill="#fff"/><circle cx="78" cy="80" r="4.5" fill="'+dark+'"/><path d="M44 100 Q58 108 72 100" stroke="'+dark+'" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="36" cy="52" r="7" fill="#bfe3ea"/><circle cx="20" cy="34" r="5" fill="#bfe3ea"/>',
  bird:'<path d="M60 118 Q52 66 118 50 Q176 36 214 66 L258 52 L226 88 Q238 132 184 148 Q104 168 60 118Z" fill="'+c+'"/><path class="wing" d="M118 92 Q76 44 34 40 Q66 96 108 116Z" fill="'+dark+'"/><path d="M76 140 L34 168 L88 162Z" fill="'+dark+'"/><circle cx="196" cy="74" r="8" fill="#fff"/><circle cx="198" cy="74" r="4" fill="'+dark+'"/><path d="M120 152 l-4 18 M146 152 l2 18" stroke="'+sun+'" stroke-width="6" stroke-linecap="round"/>',
  house:'<path d="M40 92 L150 22 L260 92 L238 92 L238 168 L62 168 L62 92Z" fill="'+c+'"/><rect x="128" y="112" width="44" height="56" rx="6" fill="'+dark+'"/><rect x="82" y="104" width="32" height="32" rx="4" fill="'+sun+'"/><rect x="188" y="104" width="32" height="32" rx="4" fill="'+sun+'"/><rect x="196" y="34" width="26" height="44" fill="'+dark+'"/><circle cx="212" cy="24" r="11" fill="#fff" opacity=".9"/><circle cx="228" cy="10" r="8" fill="#fff" opacity=".7"/>',
  flower:'<path d="M150 178 Q142 128 150 96" stroke="#1b998b" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M148 142 Q104 128 92 96 Q134 96 148 128Z" fill="#1b998b"/><g fill="'+c+'"><ellipse cx="150" cy="34" rx="24" ry="34"/><ellipse cx="104" cy="58" rx="32" ry="22" transform="rotate(-32 104 58)"/><ellipse cx="196" cy="58" rx="32" ry="22" transform="rotate(32 196 58)"/><ellipse cx="116" cy="94" rx="28" ry="20" transform="rotate(28 116 94)"/><ellipse cx="184" cy="94" rx="28" ry="20" transform="rotate(-28 184 94)"/></g><circle cx="150" cy="66" r="24" fill="'+sun+'"/><circle cx="142" cy="62" r="3.5" fill="'+dark+'"/><circle cx="158" cy="62" r="3.5" fill="'+dark+'"/><path d="M140 74 Q150 82 160 74" stroke="'+dark+'" stroke-width="4" fill="none" stroke-linecap="round"/>',
  rocket:'<path d="M150 6 Q196 52 192 122 L108 122 Q104 52 150 6Z" fill="'+c+'"/><circle cx="150" cy="70" r="22" fill="#bfe3ea" stroke="'+dark+'" stroke-width="6"/><path d="M108 100 Q70 138 76 172 L110 146Z M192 100 Q230 138 224 172 L190 146Z" fill="'+dark+'"/><path d="M128 122 Q150 186 172 122 Q160 140 150 132 Q140 140 128 122Z" fill="'+sun+'"/><path d="M138 140 Q150 178 162 140 Q150 152 138 140Z" fill="#e4572e"/>'
  }[m];
  return '<svg viewBox="0 0 300 190" xmlns="http://www.w3.org/2000/svg">'+body+'</svg>';
}
function showCreature(m){
  creatureEl.innerHTML=creatureSVG(m,color);
  creatureEl.className='creature born anim-'+m;
}
mainBtn.addEventListener('click',function(){
  var f=analyze();
  if(!f){toast('まず線を描いてみよう');hud.textContent='まだ線がありません。画面をなぞるか、指で描いてください。';return;}
  var j=judge(f);born={motif:j.motif,why:j.why,features:f};
  showCreature(j.motif);
  verdict.hidden=false;
  verdict.innerHTML='<b>'+NAMES[j.motif]+'が生まれました！</b> '+VERBS[j.motif]+'。<br>判定理由：'+(j.why.join('、')||'線の雰囲気')+'（線'+f.nStrokes+'本・縦横比'+f.aspect.toFixed(2)+'）';
  changeBtn.hidden=false;shareBtn.hidden=false;mainBtn.textContent='もう一度、命を吹き込む';
  hud.textContent='命が吹き込まれました。別の命にも変えられます。';
});
changeBtn.addEventListener('click',function(){
  if(!born)return;var i=MOTIFS.indexOf(born.motif);born.motif=MOTIFS[(i+1)%MOTIFS.length];
  showCreature(born.motif);
  verdict.innerHTML='<b>'+NAMES[born.motif]+'に生まれ変わりました！</b> '+VERBS[born.motif]+'。';
  toast(NAMES[born.motif]+'に変えました');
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
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(creatureSVG(born?born.motif:'car',color));
    function banner(){
      x.fillStyle='#173f5f';x.fillRect(0,H-110,W,110);
      x.fillStyle='#fff';x.font='bold 44px sans-serif';
      x.fillText('描いた線が'+(born?NAMES[born.motif]:'命')+'になって動き出した！',36,H-58);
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
    var text='指で描いた線が'+NAMES[born.motif]+'になって動き出した！ #カキウゴク https://kakiugoku.pages.dev/';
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
    demoBg.style.display='none';camBtn.textContent='カメラ停止';flipBtn.hidden=false;
    hud.textContent='指先追跡を準備中…';
    await startHands();
  }catch(e){
    hud.textContent='カメラを起動できませんでした。許可を確認するか、Chrome/Safariで開き直してください。デモ背景ではそのまま描けます。';
    toast('カメラ起動に失敗しました');
  }
}
function stopCamera(){
  if(camStream)camStream.getTracks().forEach(function(t){t.stop()});
  camStream=null;video.classList.remove('on');demoBg.style.display='';camBtn.textContent='カメラ起動';flipBtn.hidden=true;ring.hidden=true;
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
  if(!lm){ring.hidden=true;if(fingerStroke){strokes.push(fingerStroke);fingerStroke=null;redraw();}return;}
  var tip=lm[8],pip=lm[6],midTip=lm[12],midPip=lm[10],thumb=lm[4];
  var x=facing==='user'?1-tip.x:tip.x,y=tip.y;
  var indexUp=tip.y<pip.y-.02,middleDown=midTip.y>midPip.y-.01;
  var pinch=Math.hypot(tip.x-thumb.x,tip.y-thumb.y)<.055;
  var drawing=(indexUp&&middleDown)||pinch;
  ring.hidden=false;ring.style.left=(x*100)+'%';ring.style.top=(y*100)+'%';
  ring.classList.toggle('drawing',drawing);
  if(drawing){
    if(!fingerStroke)fingerStroke={color:color,width:+widthRange.value,pts:[]};
    fingerStroke.pts.push({x:x,y:y});current=fingerStroke;redraw();
  }else if(fingerStroke){
    if(fingerStroke.pts.length>1){strokes.push(fingerStroke);hud.textContent='描けました。「命を吹き込む」を押してみよう。';}
    fingerStroke=null;current=null;redraw();
  }
}
resize();
})();
