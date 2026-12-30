/* カキウゴク Proスタジオ ― 空間上のProcreate級プロ描画
   ブラシ/レイヤー/カラー/変形/図形/テキスト/ガイド/履歴/タイムラプス/書き出し。
   キャラ生成・AI補正・共同描画・印刷とは、合成ストロークを既存アプリへ渡して連携する。 */
(function(){
"use strict";
/* ---------- 純粋コア（Nodeテスト可能） ---------- */
function clamp(v,a,b){return Math.min(b,Math.max(a,v));}
function uid(p){return (p||'id')+Math.random().toString(36).slice(2,9);}
function pressureFromVelocity(v,base){ /* 速度が速いほど細く薄く（筆圧シミュレーション） */
  var p=clamp(1.15-v*2.4,.22,1);return base==null?p:clamp(base*.55+p*.45,.15,1);
}
function pointInPolygon(pt,poly){
  var inside=false;
  for(var i=0,j=poly.length-1;i<poly.length;j=i++){
    var xi=poly[i].x,yi=poly[i].y,xj=poly[j].x,yj=poly[j].y;
    if(((yi>pt.y)!==(yj>pt.y))&&(pt.x<(xj-xi)*(pt.y-yi)/(yj-yi)+xi))inside=!inside;
  }
  return inside;
}
function opCenter(op){
  if(op.kind==='stroke'&&op.pts.length){
    var sx=0,sy=0;op.pts.forEach(function(p){sx+=p.x;sy+=p.y;});
    return{x:sx/op.pts.length,y:sy/op.pts.length};
  }
  if(op.kind==='shape'||op.kind==='gradient')return{x:(op.x1+op.x2)/2,y:(op.y1+op.y2)/2};
  return{x:op.x||.5,y:op.y||.5};
}
function transformOp(op,m){ /* m:{dx,dy,scale,rot,flipX,flipY,cx,cy} */
  var c={x:m.cx==null?.5:m.cx,y:m.cy==null?.5:m.cy},s=m.scale||1,r=m.rot||0;
  var cos=Math.cos(r),sin=Math.sin(r);
  function T(p){
    var x=(p.x-c.x)*(m.flipX?-1:1)*s,y=(p.y-c.y)*(m.flipY?-1:1)*s;
    return{x:c.x+x*cos-y*sin+(m.dx||0),y:c.y+x*sin+y*cos+(m.dy||0)};
  }
  var o=JSON.parse(JSON.stringify(op));
  if(o.kind==='stroke')o.pts=o.pts.map(function(p){var q=T(p);q.p=p.p;return q;});
  else if(o.kind==='shape'||o.kind==='gradient'){var a=T({x:o.x1,y:o.y1}),b=T({x:o.x2,y:o.y2});o.x1=a.x;o.y1=a.y;o.x2=b.x;o.y2=b.y;if(o.size)o.size*=s;}
  else if(o.x!=null){var q2=T(o);o.x=q2.x;o.y=q2.y;if(o.size&&o.kind==='text')o.size*=s;}
  return o;
}
function symmetryPoints(p,mode){
  var out=[p];
  if(mode==='lr'||mode==='quad'||mode==='radial8')out.push({x:1-p.x,y:p.y,p:p.p});
  if(mode==='ud'||mode==='quad'||mode==='radial8')out.push({x:p.x,y:1-p.y,p:p.p});
  if(mode==='quad'||mode==='radial8')out.push({x:1-p.x,y:1-p.y,p:p.p});
  if(mode==='radial8'){
    out.push({x:p.y,y:p.x,p:p.p},{x:1-p.y,y:p.x,p:p.p},{x:p.y,y:1-p.x,p:p.p},{x:1-p.y,y:1-p.x,p:p.p});
  }
  return out;
}
function snapPoint(p,grid,angleFrom){
  var q={x:p.x,y:p.y,p:p.p};
  if(grid>0){q.x=Math.round(q.x/grid)*grid;q.y=Math.round(q.y/grid)*grid;}
  if(angleFrom){ /* 15度刻みの角度スナップ（定規） */
    var dx=q.x-angleFrom.x,dy=q.y-angleFrom.y,len=Math.hypot(dx,dy);
    if(len>0){var a=Math.round(Math.atan2(dy,dx)/(Math.PI/12))*(Math.PI/12);
      q.x=angleFrom.x+Math.cos(a)*len;q.y=angleFrom.y+Math.sin(a)*len;}
  }
  return q;
}
function floodFillPixels(data,W,H,sx,sy,rgba,tol){
  sx=Math.floor(sx);sy=Math.floor(sy);
  if(sx<0||sy<0||sx>=W||sy>=H)return 0;
  var i0=(sy*W+sx)*4,target=[data[i0],data[i0+1],data[i0+2],data[i0+3]];
  if(Math.abs(target[0]-rgba[0])<=tol&&Math.abs(target[1]-rgba[1])<=tol&&
     Math.abs(target[2]-rgba[2])<=tol&&Math.abs(target[3]-rgba[3])<=tol)return 0;
  var seen=new Uint8Array(W*H),stack=[[sx,sy]],filled=0;
  while(stack.length){
    var cur=stack.pop(),x=cur[0],y=cur[1];
    if(x<0||y<0||x>=W||y>=H||seen[y*W+x])continue;
    var i=(y*W+x)*4;
    if(Math.abs(data[i]-target[0])>tol||Math.abs(data[i+1]-target[1])>tol||
       Math.abs(data[i+2]-target[2])>tol||Math.abs(data[i+3]-target[3])>tol)continue;
    seen[y*W+x]=1;data[i]=rgba[0];data[i+1]=rgba[1];data[i+2]=rgba[2];data[i+3]=rgba[3];filled++;
    stack.push([x+1,y],[x-1,y],[x,y+1],[x,y-1]);
  }
  return filled;
}
function hexToRgba(hex,alpha){
  var m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return[0,0,0,255];
  var n=parseInt(m[1],16);return[(n>>16)&255,(n>>8)&255,n&255,Math.round(255*(alpha==null?1:alpha))];
}
function shapePolyline(shape,x1,y1,x2,y2){
  var pts=[],i,a;
  if(shape==='line'||shape==='arrow'){
    pts=[{x:x1,y:y1},{x:x2,y:y2}];
    if(shape==='arrow'){
      var ang=Math.atan2(y2-y1,x2-x1),L=.045;
      pts.push({x:x2-Math.cos(ang-.45)*L,y:y2-Math.sin(ang-.45)*L},{x:x2,y:y2},
               {x:x2-Math.cos(ang+.45)*L,y:y2-Math.sin(ang+.45)*L});
    }
  }else if(shape==='rect'||shape==='bubble'){
    pts=[{x:x1,y:y1},{x:x2,y:y1},{x:x2,y:y2},{x:x1,y:y2},{x:x1,y:y1}];
    if(shape==='bubble')pts.push({x:(x1+x2)/2,y:y2},{x:(x1+x2)/2-.05,y:y2+.07},{x:(x1+x2)/2+.06,y:y2});
  }else if(shape==='ellipse'){
    for(i=0;i<=40;i++){a=i/40*Math.PI*2;
      pts.push({x:(x1+x2)/2+Math.cos(a)*Math.abs(x2-x1)/2,y:(y1+y2)/2+Math.sin(a)*Math.abs(y2-y1)/2});}
  }else if(shape==='triangle'){
    pts=[{x:(x1+x2)/2,y:y1},{x:x2,y:y2},{x:x1,y:y2},{x:(x1+x2)/2,y:y1}];
  }
  return pts;
}
function makeHistory(limit){
  var undoStack=[],redoStack=[];
  return{
    push:function(snap){undoStack.push(snap);if(undoStack.length>(limit||50))undoStack.shift();redoStack=[];},
    undo:function(cur){if(!undoStack.length)return null;redoStack.push(cur);return undoStack.pop();},
    redo:function(cur){if(!redoStack.length)return null;undoStack.push(cur);return redoStack.pop();},
    canUndo:function(){return undoStack.length>0;},
    canRedo:function(){return redoStack.length>0;}
  };
}
var Core={clamp:clamp,pressureFromVelocity:pressureFromVelocity,pointInPolygon:pointInPolygon,
  opCenter:opCenter,transformOp:transformOp,symmetryPoints:symmetryPoints,snapPoint:snapPoint,
  floodFillPixels:floodFillPixels,hexToRgba:hexToRgba,shapePolyline:shapePolyline,makeHistory:makeHistory};
if(typeof module!=='undefined'&&module.exports){module.exports=Core;}
if(typeof document==='undefined')return;

/* ---------- UI ---------- */
var stage=document.getElementById('stage');if(!stage)return;
var BRUSHES=[
  {id:'pen',label:'ペン',ico:'🖊'},{id:'pencil',label:'鉛筆',ico:'✏️'},
  {id:'marker',label:'マーカー',ico:'🖍'},{id:'water',label:'水彩',ico:'💧'},
  {id:'air',label:'エア',ico:'💨'},{id:'calli',label:'カリグ',ico:'🖌'},
  {id:'neon',label:'ネオン',ico:'✨'},{id:'eraser',label:'消しゴム',ico:'🧽'}];
var TOOLS=[
  {id:'lasso',label:'投げ縄',ico:'⭕'},{id:'move',label:'移動',ico:'✋'},
  {id:'fill',label:'塗りつぶし',ico:'🪣'},{id:'gradient',label:'グラデ',ico:'🌈'},
  {id:'eyedrop',label:'スポイト',ico:'💉'},{id:'text',label:'テキスト',ico:'T'},
  {id:'shape-line',label:'直線',ico:'╱'},{id:'shape-ellipse',label:'円',ico:'○'},
  {id:'shape-rect',label:'四角',ico:'□'},{id:'shape-arrow',label:'矢印',ico:'➜'},
  {id:'shape-bubble',label:'吹き出し',ico:'💬'}];
var PALETTE=['#173f5f','#e4572e','#1b998b','#7b4ba8','#f2b705','#e5488c','#2e9e4f','#3a7bd5','#8a5a2b','#111111','#ffffff','#ff6b6b'];
function newLayer(name,bg){return{id:uid('L'),name:name,visible:true,opacity:1,bg:bg||null,photo:null,ops:[]};}
var S={
  on:false,tool:'pen',color:'#e4572e',color2:'#3a7bd5',size:9,opacity:1,hardness:.8,
  layers:[newLayer('背景','white'),newLayer('レイヤー1')],active:null,
  guides:{grid:false,horizon:false,sym:'off',ruler:false},
  view:{zoom:1,panX:0,panY:0,rot:0},canvasSize:{w:1600,h:1200},
  selected:[],recent:[],history:makeHistory(60),timelapseTimer:null
};
S.active=S.layers[1].id;
function activeLayer(){return S.layers.filter(function(l){return l.id===S.active;})[0]||S.layers[S.layers.length-1];}
function toast(m){if(window.KakiApp&&KakiApp.toast)KakiApp.toast(m);}
function snapshot(){return JSON.stringify({layers:S.layers,active:S.active,canvasSize:S.canvasSize});}
function restore(snap){
  var d=JSON.parse(snap);S.layers=d.layers;S.active=d.active;S.canvasSize=d.canvasSize||S.canvasSize;
  S.selected=[];buildLayerCanvases();renderAll();renderPanel();
}
function pushHistory(){S.history.push(snapshot());updateUndoBtns();}

/* DOM構築 */
var toggle=document.createElement('button');
toggle.type='button';toggle.className='pro-toggle';toggle.id='proToggle';
toggle.textContent='🎨 Proスタジオ ― 空間上のProcreate級の描画を開く';
var actionBar=document.querySelector('.action-bar');
if(actionBar)actionBar.insertBefore(toggle,actionBar.firstChild);
var stack=document.createElement('div');stack.className='pro-stack';stack.hidden=true;
var view=document.createElement('div');view.className='pro-view';stack.appendChild(view);
var guideCanvas=document.createElement('canvas');guideCanvas.className='pro-guide';
var ui=document.createElement('div');ui.className='pro-ui';ui.hidden=true;
stage.appendChild(stack);stage.appendChild(ui);
var layerCanvases={};
function buildLayerCanvases(){
  view.innerHTML='';layerCanvases={};
  S.layers.forEach(function(l){
    var c=document.createElement('canvas');c.dataset.layer=l.id;view.appendChild(c);layerCanvases[l.id]=c;
  });
  view.appendChild(guideCanvas);resizeCanvases();applyView();
}
function resizeCanvases(){
  var r=stage.getBoundingClientRect(),d=Math.min(2,window.devicePixelRatio||1);
  [].forEach.call(view.querySelectorAll('canvas'),function(c){
    c.width=Math.max(2,Math.round(r.width*d));c.height=Math.max(2,Math.round(r.height*d));
  });
}
window.addEventListener('resize',function(){if(S.on){resizeCanvases();renderAll();}});
function applyView(){
  view.style.transform='translate('+S.view.panX+'px,'+S.view.panY+'px) rotate('+S.view.rot+'rad) scale('+S.view.zoom+')';
}

/* ---------- 描画レンダリング ---------- */
function drawStrokeOp(x,W,H,op,upto){
  var pts=upto?op.pts.slice(0,upto):op.pts;if(pts.length<1)return;
  var scale=W/stage.clientWidth;
  x.save();x.lineCap='round';x.lineJoin='round';
  var baseAlpha=op.opacity==null?1:op.opacity;
  if(op.brush==='eraser')x.globalCompositeOperation='destination-out';
  if(op.brush==='neon'){x.shadowColor=op.color;x.shadowBlur=18*scale;}
  if(op.brush==='water'){x.shadowColor=op.color;x.shadowBlur=(1-op.hardness)*14*scale+3;}
  for(var i=1;i<pts.length;i++){
    var a=pts[i-1],b=pts[i],p=b.p==null?.8:b.p;
    var w=op.size*scale*(op.brush==='marker'?2.3:op.brush==='eraser'?2.4:1);
    var alpha=baseAlpha;
    if(op.brush==='pencil'){w*=.55+.45*p;alpha*=.35+.5*p;}
    else if(op.brush==='marker')alpha*=.4;
    else if(op.brush==='water')alpha*=.22+.3*p;
    else if(op.brush==='calli'){
      var ang=Math.atan2(b.y-a.y,b.x-a.x);
      w*=.35+Math.abs(Math.sin(ang-Math.PI/4))*1.5;alpha*=.92;
    }else w*=.45+.75*p;
    x.globalAlpha=clamp(alpha,0,1);x.strokeStyle=op.color;x.lineWidth=Math.max(.6,w);
    x.beginPath();x.moveTo(a.x*W,a.y*H);x.lineTo(b.x*W,b.y*H);x.stroke();
    if(op.brush==='air'){
      x.globalAlpha=clamp(baseAlpha*.16,0,1);x.fillStyle=op.color;
      for(var k=0;k<14;k++){
        var rr=(Math.random()**1.6)*op.size*2.6*scale,th=Math.random()*Math.PI*2;
        x.beginPath();x.arc(b.x*W+Math.cos(th)*rr,b.y*H+Math.sin(th)*rr,1.4*scale,0,7);x.fill();
      }
    }
    if(op.brush==='pencil'){ /* 紙の質感：微細な粒 */
      x.globalAlpha=.18;x.fillStyle=op.color;
      for(var j=0;j<5;j++){x.fillRect(b.x*W+(Math.random()-.5)*w,b.y*H+(Math.random()-.5)*w,1.2,1.2);}
    }
  }
  if(pts.length===1){x.globalAlpha=baseAlpha;x.fillStyle=op.color;
    x.beginPath();x.arc(pts[0].x*W,pts[0].y*H,op.size*scale/2,0,7);x.fill();}
  x.restore();
}
function drawShapeOp(x,W,H,op){
  var pts=shapePolyline(op.shape,op.x1,op.y1,op.x2,op.y2);
  x.save();x.globalAlpha=op.opacity==null?1:op.opacity;
  if(op.fill){
    x.beginPath();pts.forEach(function(p,i){i?x.lineTo(p.x*W,p.y*H):x.moveTo(p.x*W,p.y*H);});x.closePath();
    if(op.grad){var g=x.createLinearGradient(op.x1*W,op.y1*H,op.x2*W,op.y2*H);
      g.addColorStop(0,op.color);g.addColorStop(1,op.grad);x.fillStyle=g;}
    else x.fillStyle=op.color;
    x.fill();
  }
  drawStrokeOp(x,W,H,{brush:'pen',color:op.color,size:op.size||6,opacity:op.opacity,pts:pts});
  x.restore();
}
function renderLayer(l,uptoOps,uptoPts){
  var c=layerCanvases[l.id];if(!c)return;
  var x=c.getContext('2d'),W=c.width,H=c.height;
  x.clearRect(0,0,W,H);
  c.style.opacity=l.visible?l.opacity:0;
  if(l.bg==='white'){x.fillStyle='#fff';x.fillRect(0,0,W,H);}
  if(l.bg==='grid'){
    x.fillStyle='#fff';x.fillRect(0,0,W,H);x.strokeStyle='#dbe7ef';x.lineWidth=1;
    for(var gx=0;gx<=W;gx+=W/20){x.beginPath();x.moveTo(gx,0);x.lineTo(gx,H);x.stroke();}
    for(var gy=0;gy<=H;gy+=H/15){x.beginPath();x.moveTo(0,gy);x.lineTo(W,gy);x.stroke();}
  }
  if(l.bg==='photo'&&l.photo&&l._img){x.drawImage(l._img,0,0,W,H);}
  var ops=uptoOps==null?l.ops:l.ops.slice(0,uptoOps);
  ops.forEach(function(op,i){
    var up=(uptoOps!=null&&i===uptoOps-1)?uptoPts:null;
    if(op.kind==='stroke')drawStrokeOp(x,W,H,op,up);
    else if(op.kind==='shape')drawShapeOp(x,W,H,op);
    else if(op.kind==='gradient'){
      x.save();x.globalAlpha=op.opacity==null?.85:op.opacity;
      var g=x.createLinearGradient(op.x1*W,op.y1*H,op.x2*W,op.y2*H);
      g.addColorStop(0,op.color);g.addColorStop(1,op.color2);x.fillStyle=g;x.fillRect(0,0,W,H);x.restore();
    }else if(op.kind==='text'){
      x.save();x.globalAlpha=op.opacity==null?1:op.opacity;x.fillStyle=op.color;
      x.font='bold '+(op.size*(W/stage.clientWidth))+'px sans-serif';
      x.fillText(op.text,op.x*W,op.y*H);x.restore();
    }else if(op.kind==='fill'){
      try{
        var img=x.getImageData(0,0,W,H);
        floodFillPixels(img.data,W,H,op.x*W,op.y*H,hexToRgba(op.color,op.opacity),42);
        x.putImageData(img,0,0);
      }catch(e){}
    }
  });
  if(S.selected.length&&l.id===S.active){
    x.save();x.strokeStyle='#e5488c';x.setLineDash([6,4]);x.lineWidth=2;
    l.ops.forEach(function(op){
      if(S.selected.indexOf(op.id)<0)return;
      var ctr=opCenter(op);
      x.strokeRect(ctr.x*W-42,ctr.y*H-42,84,84);
    });x.restore();
  }
}
function renderGuides(){
  var c=guideCanvas,x=c.getContext('2d'),W=c.width,H=c.height;
  x.clearRect(0,0,W,H);if(!S.on)return;
  x.save();x.strokeStyle='rgba(59,123,213,.45)';x.lineWidth=1;
  if(S.guides.grid){
    for(var gx=0;gx<=W;gx+=W/20){x.beginPath();x.moveTo(gx,0);x.lineTo(gx,H);x.stroke();}
    for(var gy=0;gy<=H;gy+=H/15){x.beginPath();x.moveTo(0,gy);x.lineTo(W,gy);x.stroke();}
  }
  if(S.guides.horizon){x.strokeStyle='rgba(228,87,46,.7)';x.beginPath();x.moveTo(0,H/2);x.lineTo(W,H/2);x.stroke();}
  if(S.guides.sym!=='off'){
    x.strokeStyle='rgba(123,75,168,.75)';x.setLineDash([8,5]);
    if(S.guides.sym==='lr'||S.guides.sym==='quad'||S.guides.sym==='radial8'){
      x.beginPath();x.moveTo(W/2,0);x.lineTo(W/2,H);x.stroke();}
    if(S.guides.sym==='ud'||S.guides.sym==='quad'||S.guides.sym==='radial8'){
      x.beginPath();x.moveTo(0,H/2);x.lineTo(W,H/2);x.stroke();}
    if(S.guides.sym==='radial8'){
      x.beginPath();x.moveTo(0,0);x.lineTo(W,H);x.moveTo(W,0);x.lineTo(0,H);x.stroke();}
  }
  x.restore();
}
function renderAll(){S.layers.forEach(function(l){renderLayer(l);});renderGuides();}

/* ---------- UI構築 ---------- */
var toolsEl=document.createElement('div');toolsEl.className='pro-tools';
var slidersEl=document.createElement('div');slidersEl.className='pro-sliders';
var topEl=document.createElement('div');topEl.className='pro-top';
var panel=document.createElement('div');panel.className='pro-panel';panel.hidden=true;
var badge=document.createElement('div');badge.className='pro-badge';badge.textContent='Proスタジオ';
ui.appendChild(toolsEl);ui.appendChild(slidersEl);ui.appendChild(topEl);ui.appendChild(panel);ui.appendChild(badge);
var toolBtns={};
BRUSHES.concat(TOOLS).forEach(function(t){
  var b=document.createElement('button');b.type='button';b.dataset.tool=t.id;
  b.innerHTML='<span class="ico">'+t.ico+'</span>'+t.label;
  b.addEventListener('click',function(){setTool(t.id);});
  toolsEl.appendChild(b);toolBtns[t.id]=b;
});
function setTool(id){
  S.tool=id;
  Object.keys(toolBtns).forEach(function(k){toolBtns[k].classList.toggle('sel',k===id);});
  badge.textContent='Pro：'+((BRUSHES.concat(TOOLS).filter(function(t){return t.id===id;})[0]||{}).label||id);
  if(id==='text')openPanel('text');
}
function slider(label,min,max,val,fn){
  var lab=document.createElement('label');lab.textContent=label;
  var inp=document.createElement('input');inp.type='range';inp.min=min;inp.max=max;inp.value=val;
  inp.addEventListener('input',function(){fn(+inp.value);});
  lab.appendChild(inp);slidersEl.appendChild(lab);return inp;
}
slider('太さ',1,40,S.size,function(v){S.size=v;});
slider('濃さ',5,100,100,function(v){S.opacity=v/100;});
slider('硬さ',0,100,80,function(v){S.hardness=v/100;});
var undoBtn,redoBtn;
function topBtn(label,fn){
  var b=document.createElement('button');b.type='button';b.textContent=label;
  b.addEventListener('click',fn);topEl.appendChild(b);return b;
}
undoBtn=topBtn('↩ 戻す',function(){var s=S.history.undo(snapshot());if(s){restore(s);toast('戻しました');}updateUndoBtns();});
redoBtn=topBtn('↪ 進む',function(){var s=S.history.redo(snapshot());if(s){restore(s);toast('進めました');}updateUndoBtns();});
function updateUndoBtns(){undoBtn.disabled=!S.history.canUndo();redoBtn.disabled=!S.history.canRedo();}
topBtn('🎨 色',function(){openPanel('color');});
topBtn('▦ レイヤー',function(){openPanel('layers');});
topBtn('✥ 変形',function(){openPanel('transform');});
topBtn('⌖ ガイド',function(){openPanel('guides');});
topBtn('▶ タイムラプス',function(){openPanel('timelapse');});
topBtn('⬇ 書き出し',function(){openPanel('export');});
topBtn('✕ 閉じる',function(){setOn(false);});
updateUndoBtns();

/* ---------- パネル ---------- */
var panelKind=null;
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;}
function pBtn(parent,label,fn,sel){
  var b=el('button',sel?'sel':'',label);b.type='button';
  b.addEventListener('click',fn);parent.appendChild(b);return b;
}
function openPanel(kind){
  if(panelKind===kind&&!panel.hidden){panel.hidden=true;panelKind=null;return;}
  panelKind=kind;panel.hidden=false;renderPanel();
}
function renderPanel(){
  if(panel.hidden||!panelKind)return;
  panel.innerHTML='';
  var head=el('div','row');head.appendChild(el('h3',null,
    {color:'カラー',layers:'レイヤー',transform:'選択・変形',guides:'ガイド・キャンバス',
     timelapse:'タイムラプス',export:'書き出し',text:'テキスト'}[panelKind]||''));
  pBtn(head,'✕',function(){panel.hidden=true;panelKind=null;});
  panel.appendChild(head);
  if(panelKind==='color')panelColor();
  else if(panelKind==='layers')panelLayers();
  else if(panelKind==='transform')panelTransform();
  else if(panelKind==='guides')panelGuides();
  else if(panelKind==='timelapse')panelTimelapse();
  else if(panelKind==='export')panelExport();
  else if(panelKind==='text')panelText();
}
function setColor(c){
  S.color=c;
  if(S.recent.indexOf(c)<0){S.recent.unshift(c);S.recent=S.recent.slice(0,10);}
  badge.textContent='Pro：色 '+c;renderPanel();
}
function panelColor(){
  var wrap=el('div','pro-wheel');
  var wheel=document.createElement('canvas');wheel.width=150;wheel.height=150;
  var wx=wheel.getContext('2d');
  for(var a=0;a<360;a+=2){
    wx.fillStyle='hsl('+a+',85%,55%)';wx.beginPath();
    wx.moveTo(75,75);wx.arc(75,75,72,a*Math.PI/180,(a+3)*Math.PI/180);wx.fill();
  }
  wx.fillStyle='#fff';wx.beginPath();wx.arc(75,75,34,0,7);wx.fill();
  wx.fillStyle=S.color;wx.beginPath();wx.arc(75,75,26,0,7);wx.fill();
  wheel.addEventListener('pointerdown',function(e){
    var r=wheel.getBoundingClientRect(),dx=e.clientX-r.left-75,dy=e.clientY-r.top-75;
    var hue=(Math.atan2(dy,dx)*180/Math.PI+360)%360;
    var tmp=document.createElement('canvas').getContext('2d');
    tmp.fillStyle='hsl('+hue+',85%,55%)';setColor(tmp.fillStyle);
  });
  wrap.appendChild(wheel);
  var right=el('div');
  right.appendChild(el('p','pro-note','カラーホイールをタップ。グラデーションの終点色も選べます。'));
  var row=el('div','row');
  var c1=document.createElement('input');c1.type='color';c1.value=S.color;
  c1.addEventListener('input',function(){setColor(c1.value);});
  var c2=document.createElement('input');c2.type='color';c2.value=S.color2;
  c2.addEventListener('input',function(){S.color2=c2.value;toast('グラデーション終点色');});
  row.appendChild(el('span',null,'主色'));row.appendChild(c1);
  row.appendChild(el('span',null,'終点'));row.appendChild(c2);
  pBtn(row,'スポイト',function(){setTool('eyedrop');panel.hidden=true;});
  right.appendChild(row);
  var sw=el('div','pro-swatches');
  PALETTE.concat(S.recent).forEach(function(c){
    var b=el('button','pro-sw');b.type='button';b.style.background=c;b.title=c;
    b.addEventListener('click',function(){setColor(c);});sw.appendChild(b);
  });
  right.appendChild(sw);wrap.appendChild(right);panel.appendChild(wrap);
}
function panelLayers(){
  var row=el('div','row');
  pBtn(row,'＋ レイヤー追加',function(){
    pushHistory();var l=newLayer('レイヤー'+S.layers.length);
    S.layers.push(l);S.active=l.id;buildLayerCanvases();renderAll();renderPanel();toast('レイヤーを追加');
  });
  pBtn(row,'下と結合',function(){
    var i=S.layers.findIndex(function(l){return l.id===S.active;});
    if(i<=0){toast('結合できる下レイヤーがありません');return;}
    pushHistory();
    S.layers[i-1].ops=S.layers[i-1].ops.concat(S.layers[i].ops);
    S.layers.splice(i,1);S.active=S.layers[i-1].id;
    buildLayerCanvases();renderAll();renderPanel();toast('レイヤーを結合');
  });
  var bgSel=document.createElement('select');
  [['white','背景：白'],['grid','背景：方眼'],['photo','背景：写真'],['none','背景：なし']].forEach(function(o){
    var op=document.createElement('option');op.value=o[0];op.textContent=o[1];bgSel.appendChild(op);
  });
  bgSel.value=S.layers[0].bg||'none';
  bgSel.addEventListener('change',function(){
    pushHistory();S.layers[0].bg=bgSel.value==='none'?null:bgSel.value;
    if(bgSel.value==='photo')toast('写真ファイルを選んでください');
    renderAll();
  });
  row.appendChild(bgSel);
  var file=document.createElement('input');file.type='file';file.accept='image/*';
  file.addEventListener('change',function(){
    var f=file.files[0];if(!f)return;
    var img=new Image();img.onload=function(){
      pushHistory();S.layers[0].bg='photo';S.layers[0].photo=img.src;S.layers[0]._img=img;
      renderAll();toast('背景写真を設定');
    };img.src=URL.createObjectURL(f);
  });
  row.appendChild(file);panel.appendChild(row);
  S.layers.slice().reverse().forEach(function(l){
    var d=el('div','pro-layer'+(l.id===S.active?' sel':''));
    pBtn(d,l.visible?'👁':'🚫',function(){l.visible=!l.visible;renderAll();renderPanel();});
    var nm=el('span','nm',l.name+(l.bg?'（背景）':''));d.appendChild(nm);
    var op=document.createElement('input');op.type='range';op.min=0;op.max=100;op.value=l.opacity*100;
    op.title='不透明度';op.addEventListener('input',function(){l.opacity=op.value/100;renderLayer(l);});
    d.appendChild(op);
    pBtn(d,'選択',function(){S.active=l.id;renderPanel();toast(l.name+'を選択');});
    pBtn(d,'↑',function(){moveLayer(l.id,1);});
    pBtn(d,'↓',function(){moveLayer(l.id,-1);});
    pBtn(d,'削除',function(){
      if(S.layers.length<=1){toast('最後のレイヤーは消せません');return;}
      pushHistory();S.layers=S.layers.filter(function(x){return x.id!==l.id;});
      if(S.active===l.id)S.active=S.layers[S.layers.length-1].id;
      buildLayerCanvases();renderAll();renderPanel();
    });
    panel.appendChild(d);
  });
  panel.appendChild(el('p','pro-note','描画は選択中レイヤーに入ります。キャラ生成は表示中レイヤーの合成から行われます。'));
}
function moveLayer(id,dir){
  var i=S.layers.findIndex(function(l){return l.id===id;}),j=i+dir;
  if(j<0||j>=S.layers.length)return;
  pushHistory();var t=S.layers[i];S.layers[i]=S.layers[j];S.layers[j]=t;
  buildLayerCanvases();renderAll();renderPanel();
}
function selectedOps(){
  var l=activeLayer();
  return l.ops.filter(function(op){return S.selected.indexOf(op.id)>=0;});
}
function applyTransform(m,label){
  var ops=selectedOps();
  if(!ops.length){toast('まず投げ縄で選択してください');return;}
  var cs=ops.map(opCenter);
  var cx=cs.reduce(function(a,c){return a+c.x;},0)/cs.length;
  var cy=cs.reduce(function(a,c){return a+c.y;},0)/cs.length;
  pushHistory();
  var l=activeLayer();
  l.ops=l.ops.map(function(op){
    return S.selected.indexOf(op.id)>=0?transformOp(op,Object.assign({cx:cx,cy:cy},m)):op;
  });
  renderAll();toast(label||'変形しました');
}
var clipboard=[];
function panelTransform(){
  panel.appendChild(el('p','pro-note','投げ縄ツールで囲むと選択できます。選択中：'+S.selected.length+'件。移動ツールでドラッグ移動もできます。'));
  var row=el('div','row');
  pBtn(row,'拡大＋',function(){applyTransform({scale:1.15},'拡大');});
  pBtn(row,'縮小−',function(){applyTransform({scale:.87},'縮小');});
  pBtn(row,'回転↻',function(){applyTransform({rot:Math.PI/12},'回転');});
  pBtn(row,'回転↺',function(){applyTransform({rot:-Math.PI/12},'回転');});
  pBtn(row,'左右反転',function(){applyTransform({flipX:true},'左右反転');});
  pBtn(row,'上下反転',function(){applyTransform({flipY:true},'上下反転');});
  panel.appendChild(row);
  var row2=el('div','row');
  pBtn(row2,'コピー',function(){
    clipboard=JSON.parse(JSON.stringify(selectedOps()));
    toast(clipboard.length?clipboard.length+'件コピー':'選択がありません');
  });
  pBtn(row2,'貼り付け',function(){
    if(!clipboard.length){toast('コピーがありません');return;}
    pushHistory();
    var news=clipboard.map(function(op){
      var o=transformOp(op,{dx:.04,dy:.04,cx:.5,cy:.5});o.id=uid('op');return o;
    });
    activeLayer().ops=activeLayer().ops.concat(news);
    S.selected=news.map(function(o){return o.id;});
    renderAll();renderPanel();toast('貼り付けました');
  });
  pBtn(row2,'選択を削除',function(){
    if(!S.selected.length)return;pushHistory();
    var l=activeLayer();
    l.ops=l.ops.filter(function(op){return S.selected.indexOf(op.id)<0;});
    S.selected=[];renderAll();renderPanel();toast('削除しました');
  });
  pBtn(row2,'選択解除',function(){S.selected=[];renderAll();renderPanel();});
  panel.appendChild(row2);
}
function panelGuides(){
  var row=el('div','row');
  pBtn(row,'方眼',function(){S.guides.grid=!S.guides.grid;renderGuides();renderPanel();},S.guides.grid);
  pBtn(row,'水平線',function(){S.guides.horizon=!S.guides.horizon;renderGuides();renderPanel();},S.guides.horizon);
  pBtn(row,'定規スナップ',function(){S.guides.ruler=!S.guides.ruler;renderPanel();
    toast(S.guides.ruler?'グリッド＋15度スナップ オン':'スナップ オフ');},S.guides.ruler);
  panel.appendChild(row);
  var row2=el('div','row');row2.appendChild(el('span',null,'対称ガイド'));
  [['off','なし'],['lr','左右'],['ud','上下'],['quad','4分割'],['radial8','放射8']].forEach(function(o){
    pBtn(row2,o[1],function(){S.guides.sym=o[0];renderGuides();renderPanel();},S.guides.sym===o[0]);
  });
  panel.appendChild(row2);
  var row3=el('div','row');row3.appendChild(el('span',null,'キャンバス'));
  [[1200,900],[1600,1200],[2400,1800],[1080,1080]].forEach(function(sz){
    pBtn(row3,sz[0]+'×'+sz[1],function(){
      S.canvasSize={w:sz[0],h:sz[1]};toast('キャンバス '+sz[0]+'×'+sz[1]);renderPanel();
    },S.canvasSize.w===sz[0]&&S.canvasSize.h===sz[1]);
  });
  panel.appendChild(row3);
  var row4=el('div','row');row4.appendChild(el('span',null,'表示'));
  pBtn(row4,'ズーム＋',function(){S.view.zoom=clamp(S.view.zoom*1.2,.4,4);applyView();});
  pBtn(row4,'ズーム−',function(){S.view.zoom=clamp(S.view.zoom/1.2,.4,4);applyView();});
  pBtn(row4,'回転↻',function(){S.view.rot+=Math.PI/12;applyView();});
  pBtn(row4,'リセット',function(){S.view={zoom:1,panX:0,panY:0,rot:0};applyView();});
  panel.appendChild(row4);
  panel.appendChild(el('p','pro-note','ピンチでズーム、移動ツールでパンもできます。'));
}
function panelText(){
  var row=el('div','row');
  var inp=document.createElement('input');inp.type='text';inp.placeholder='入れる文字';inp.id='proTextInput';
  var sz=document.createElement('select');
  [18,28,42,64].forEach(function(v){var o=document.createElement('option');o.value=v;o.textContent=v+'px';sz.appendChild(o);});
  sz.value='42';
  row.appendChild(inp);row.appendChild(sz);
  pBtn(row,'キャンバスをタップして配置',function(){
    S.pendingText={text:inp.value||'テキスト',size:+sz.value};
    setTool('text');panel.hidden=true;toast('置きたい場所をタップ');
  });
  panel.appendChild(row);
  panel.appendChild(el('p','pro-note','文字の色は主色、濃さは右スライダーで調整できます。'));
}
function panelTimelapse(){
  var row=el('div','row');
  pBtn(row,'▶ 再生',function(){playTimelapse(false);});
  pBtn(row,'⬇ 動画書き出し(WebM)',function(){playTimelapse(true);});
  pBtn(row,'■ 停止',function(){stopTimelapse();renderAll();});
  panel.appendChild(row);
  panel.appendChild(el('p','pro-note','描画過程を最初から再生します。動画書き出しは再生しながら録画します（対応ブラウザのみ）。'));
}
function panelExport(){
  var row=el('div','row');
  pBtn(row,'PNG書き出し',function(){exportImage('png');});
  pBtn(row,'JPG書き出し',function(){exportImage('jpg');});
  pBtn(row,'レイヤーJSON保存',function(){exportJSON();});
  var file=document.createElement('input');file.type='file';file.accept='.json,application/json';
  file.addEventListener('change',function(){
    var f=file.files[0];if(!f)return;
    f.text().then(function(t){
      try{pushHistory();restore(t);toast('レイヤーを読み込みました');}
      catch(e){toast('JSONを読み込めませんでした');}
    });
  });
  row.appendChild(file);panel.appendChild(row);
  panel.appendChild(el('p','pro-note','PNG/JPGは表示中レイヤーの合成。JSONは再編集用にレイヤーを保持します。デザインシート・印刷は下の「印刷・シート出力」から（合成結果が渡ります）。'));
}

/* ---------- ポインタ操作 ---------- */
var drawing=null,lastPt=null,lastTime=0,pointers={},pinchDist=0;
function stagePoint(clientX,clientY){
  var r=stage.getBoundingClientRect();
  var x=clientX-r.left-r.width/2-S.view.panX,y=clientY-r.top-r.height/2-S.view.panY;
  var cos=Math.cos(-S.view.rot),sin=Math.sin(-S.view.rot);
  var ux=(x*cos-y*sin)/S.view.zoom,uy=(x*sin+y*cos)/S.view.zoom;
  return{x:clamp(ux/r.width+.5,-.2,1.2),y:clamp(uy/r.height+.5,-.2,1.2)};
}
function beginDraw(pt,pressure){
  pushHistory();
  var tool=S.tool;
  if(tool==='text'){
    var t=S.pendingText||{text:'テキスト',size:42};
    activeLayer().ops.push({id:uid('op'),kind:'text',text:t.text,size:t.size,
      color:S.color,opacity:S.opacity,x:pt.x,y:pt.y});
    renderAll();toast('テキストを配置');drawing=null;return;
  }
  if(tool==='fill'){
    activeLayer().ops.push({id:uid('op'),kind:'fill',color:S.color,opacity:S.opacity,x:pt.x,y:pt.y});
    renderAll();toast('塗りつぶしました');drawing=null;return;
  }
  if(tool==='eyedrop'){
    var c=compositeCanvas(400,300),x=c.getContext('2d');
    var d=x.getImageData(clamp(Math.floor(pt.x*400),0,399),clamp(Math.floor(pt.y*300),0,299),1,1).data;
    var hex='#'+[d[0],d[1],d[2]].map(function(v){return v.toString(16).padStart(2,'0');}).join('');
    setColor(hex);toast('色を取得 '+hex);drawing=null;return;
  }
  if(tool==='lasso'){drawing={kind:'lasso',pts:[pt]};return;}
  if(tool==='move'){drawing={kind:'pan',start:pt,view:Object.assign({},S.view),moved:false};return;}
  if(tool.indexOf('shape-')===0||tool==='gradient'){
    drawing={kind:tool==='gradient'?'gradient':'shape',shape:tool.replace('shape-',''),
      x1:pt.x,y1:pt.y,x2:pt.x,y2:pt.y};return;
  }
  var brush=tool;
  drawing={kind:'stroke',ops:symmetryPoints(pt,S.guides.sym).map(function(p){
    var op={id:uid('op'),kind:'stroke',brush:brush,color:S.color,size:S.size,
      opacity:S.opacity,hardness:S.hardness,pts:[{x:p.x,y:p.y,p:pressure||.8}]};
    activeLayer().ops.push(op);return op;
  })};
  lastPt=pt;lastTime=performance.now();
}
function moveDraw(pt,pressure,clientDX,clientDY){
  if(!drawing)return;
  if(drawing.kind==='pan'){
    if(S.selected.length){
      var dx=pt.x-drawing.start.x,dy=pt.y-drawing.start.y;
      if(Math.abs(dx)+Math.abs(dy)>.002&&!drawing.moved){drawing.moved=true;}
      if(drawing.moved){
        var l=activeLayer();
        l.ops=l.ops.map(function(op){
          return S.selected.indexOf(op.id)>=0?transformOp(op,{dx:dx,dy:dy,cx:.5,cy:.5}):op;
        });
        drawing.start=pt;renderAll();
      }
    }else{
      S.view.panX+=clientDX||0;S.view.panY+=clientDY||0;applyView();
    }
    return;
  }
  if(drawing.kind==='lasso'){drawing.pts.push(pt);drawLassoPreview();return;}
  if(drawing.kind==='shape'||drawing.kind==='gradient'){
    var q=S.guides.ruler?snapPoint(pt,0,{x:drawing.x1,y:drawing.y1}):pt;
    drawing.x2=q.x;drawing.y2=q.y;renderAll();drawShapePreview();return;
  }
  if(drawing.kind==='stroke'){
    var now=performance.now(),dt=Math.max(8,now-lastTime);
    var vel=lastPt?Math.hypot(pt.x-lastPt.x,pt.y-lastPt.y)/(dt/1000):0;
    var p=pressureFromVelocity(vel,pressure);
    var q2=S.guides.ruler?snapPoint(pt,1/40,null):pt;
    symmetryPoints(q2,S.guides.sym).forEach(function(sp,i){
      if(drawing.ops[i])drawing.ops[i].pts.push({x:sp.x,y:sp.y,p:p});
    });
    lastPt=pt;lastTime=now;renderLayer(activeLayer());
  }
}
function endDraw(){
  if(!drawing)return;
  if(drawing.kind==='lasso'){
    var poly=drawing.pts;
    S.selected=activeLayer().ops.filter(function(op){
      return pointInPolygon(opCenter(op),poly);
    }).map(function(op){return op.id;});
    renderAll();toast(S.selected.length?S.selected.length+'件を選択':'選択なし');
    if(S.selected.length)openPanel('transform');
  }else if(drawing.kind==='shape'){
    activeLayer().ops.push({id:uid('op'),kind:'shape',shape:drawing.shape,
      color:S.color,grad:S.color2,size:S.size,opacity:S.opacity,fill:true,
      x1:drawing.x1,y1:drawing.y1,x2:drawing.x2,y2:drawing.y2});
    renderAll();toast('図形を配置');
  }else if(drawing.kind==='gradient'){
    activeLayer().ops.push({id:uid('op'),kind:'gradient',color:S.color,color2:S.color2,
      opacity:S.opacity,x1:drawing.x1,y1:drawing.y1,x2:drawing.x2,y2:drawing.y2});
    renderAll();toast('グラデーション塗り');
  }else if(drawing.kind==='stroke'){
    /* AI補正連携：既存の補正レベルに従う */
    var level=window.KakiApp&&KakiApp.getCorrectLevel?KakiApp.getCorrectLevel():'off';
    if(window.KakiCorrect&&level!=='off'){
      drawing.ops.forEach(function(op){
        if(op.brush==='eraser'||op.pts.length<4)return;
        var res=KakiCorrect.correct(op.pts,op.brush==='marker'?'weak':level,
          {aspect:stage.clientWidth/Math.max(1,stage.clientHeight),tool:op.brush});
        if(res.changed)op.pts=res.pts.map(function(p){return{x:p.x,y:p.y,p:.85};});
      });
    }
    renderAll();
  }
  drawing=null;syncToApp(false);
}
function drawLassoPreview(){
  renderAll();
  var c=layerCanvases[S.active],x=c.getContext('2d');
  x.save();x.strokeStyle='#e5488c';x.setLineDash([5,4]);x.lineWidth=2;x.beginPath();
  drawing.pts.forEach(function(p,i){i?x.lineTo(p.x*c.width,p.y*c.height):x.moveTo(p.x*c.width,p.y*c.height);});
  x.stroke();x.restore();
}
function drawShapePreview(){
  var c=layerCanvases[S.active],x=c.getContext('2d');
  if(drawing.kind==='gradient'){
    x.save();x.globalAlpha=.7;
    var g=x.createLinearGradient(drawing.x1*c.width,drawing.y1*c.height,drawing.x2*c.width,drawing.y2*c.height);
    g.addColorStop(0,S.color);g.addColorStop(1,S.color2);x.fillStyle=g;x.fillRect(0,0,c.width,c.height);x.restore();
  }else{
    drawShapeOp(x,c.width,c.height,{shape:drawing.shape,color:S.color,grad:S.color2,
      size:S.size,opacity:.85,fill:true,x1:drawing.x1,y1:drawing.y1,x2:drawing.x2,y2:drawing.y2});
  }
}
stack.addEventListener('pointerdown',function(e){
  if(!S.on)return;
  stack.setPointerCapture(e.pointerId);
  pointers[e.pointerId]={x:e.clientX,y:e.clientY};
  if(Object.keys(pointers).length===2){
    var ps=Object.values(pointers);
    pinchDist=Math.hypot(ps[0].x-ps[1].x,ps[0].y-ps[1].y);drawing=null;return;
  }
  beginDraw(stagePoint(e.clientX,e.clientY),e.pressure>0?e.pressure:null);
});
stack.addEventListener('pointermove',function(e){
  if(!S.on||!pointers[e.pointerId])return;
  var prev=pointers[e.pointerId];
  pointers[e.pointerId]={x:e.clientX,y:e.clientY};
  if(Object.keys(pointers).length===2){
    var ps=Object.values(pointers),d=Math.hypot(ps[0].x-ps[1].x,ps[0].y-ps[1].y);
    if(pinchDist>0){S.view.zoom=clamp(S.view.zoom*d/pinchDist,.4,4);applyView();}
    pinchDist=d;return;
  }
  moveDraw(stagePoint(e.clientX,e.clientY),e.pressure>0?e.pressure:null,
    e.clientX-prev.x,e.clientY-prev.y);
});
function pointerEnd(e){
  delete pointers[e.pointerId];
  if(Object.keys(pointers).length===0)endDraw();
}
stack.addEventListener('pointerup',pointerEnd);
stack.addEventListener('pointercancel',pointerEnd);
stack.addEventListener('wheel',function(e){
  if(!S.on)return;e.preventDefault();
  S.view.zoom=clamp(S.view.zoom*(e.deltaY<0?1.1:.9),.4,4);applyView();
},{passive:false});
document.addEventListener('keydown',function(e){
  if(!S.on)return;
  if((e.metaKey||e.ctrlKey)&&e.key==='z'){e.preventDefault();(e.shiftKey?redoBtn:undoBtn).click();}
});

/* 指先描画（カメラ）連携 */
if(window.KakiApp&&KakiApp.onFingerPoint){
  var fingerActive=false;
  KakiApp.onFingerPoint(function(f){
    if(!S.on)return;
    var pt={x:f.x,y:f.y};
    if(f.drawing&&!fingerActive){fingerActive=true;beginDraw(pt,clamp(1.2-f.spread*4,.3,1));}
    else if(f.drawing&&fingerActive){moveDraw(pt,clamp(1.2-f.spread*4,.3,1),0,0);}
    else if(!f.drawing&&fingerActive){fingerActive=false;endDraw();}
  });
}

/* ---------- 合成・書き出し・連携 ---------- */
function compositeCanvas(W,H){
  var c=document.createElement('canvas');c.width=W;c.height=H;
  var x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,W,H);
  S.layers.forEach(function(l){
    if(!l.visible)return;
    var tmp=document.createElement('canvas');tmp.width=W;tmp.height=H;
    var keep=layerCanvases[l.id];
    layerCanvases[l.id]=tmp;renderLayer(l);layerCanvases[l.id]=keep;
    x.save();x.globalAlpha=l.opacity;x.drawImage(tmp,0,0);x.restore();
  });
  return c;
}
function download(blob,name){
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
}
function exportImage(kind){
  var c=compositeCanvas(S.canvasSize.w,S.canvasSize.h);
  c.toBlob(function(b){
    if(b){download(b,'kakiugoku-pro.'+(kind==='jpg'?'jpg':'png'));toast(kind.toUpperCase()+'を書き出しました');}
  },kind==='jpg'?'image/jpeg':'image/png',.92);
}
function exportJSON(){
  download(new Blob([snapshot()],{type:'application/json'}),'kakiugoku-layers.json');
  toast('レイヤーJSONを保存しました');
}
function flattenStrokes(){
  var out=[];
  S.layers.forEach(function(l){
    if(!l.visible||l.bg)return;
    l.ops.forEach(function(op){
      if(op.kind==='stroke'&&op.brush!=='eraser')
        out.push({color:op.color,width:op.size,tool:op.brush==='marker'?'marker':undefined,pts:op.pts});
      else if(op.kind==='shape')
        out.push({color:op.color,width:op.size||6,
          pts:shapePolyline(op.shape,op.x1,op.y1,op.x2,op.y2)});
    });
  });
  return out;
}
function syncToApp(announce){
  if(!window.KakiApp||!KakiApp.setExternalStrokes)return;
  var n=KakiApp.setExternalStrokes(flattenStrokes());
  if(announce)toast('全レイヤー合成（'+n+'ストローク）を渡しました');
  return n;
}
/* キャラを誕生させる／印刷の直前に合成を渡す */
['mainBtn','printBtn','shareBtn'].forEach(function(id){
  var b=document.getElementById(id);
  if(b)b.addEventListener('click',function(){if(S.on)syncToApp(false);},true);
});

/* ---------- タイムラプス ---------- */
function stopTimelapse(){if(S.timelapseTimer){clearTimeout(S.timelapseTimer);S.timelapseTimer=null;}}
function playTimelapse(record){
  stopTimelapse();
  var seq=[];
  S.layers.forEach(function(l){if(!l.bg)l.ops.forEach(function(op){seq.push({layer:l,op:op});});});
  if(!seq.length){toast('再生する描画がありません');return;}
  var recorder=null,chunks=[];
  if(record){
    try{
      var c=compositeCanvas(960,720);
      /* 録画用に合成キャンバスを裏で更新する簡易方式：表示キャンバスを録画 */
      var top=layerCanvases[S.active];
      var stream=top.captureStream(30);
      recorder=new MediaRecorder(stream,{mimeType:'video/webm'});
      recorder.ondataavailable=function(e){if(e.data.size)chunks.push(e.data);};
      recorder.onstop=function(){
        download(new Blob(chunks,{type:'video/webm'}),'kakiugoku-timelapse.webm');
        toast('タイムラプス動画を書き出しました');
      };
      recorder.start();
    }catch(e){toast('このブラウザは動画書き出し非対応です。再生のみ行います');recorder=null;}
  }
  toast('タイムラプス再生中');
  var counts={};S.layers.forEach(function(l){counts[l.id]=0;});
  var idx=0;
  (function step(){
    if(idx>=seq.length){
      renderAll();toast('タイムラプス完了');
      if(recorder&&recorder.state!=='inactive')recorder.stop();
      return;
    }
    var item=seq[idx];
    counts[item.layer.id]++;
    S.layers.forEach(function(l){
      if(l.bg)renderLayer(l);
      else renderLayer(l,counts[l.id],idx===seq.length-1?null:null);
    });
    idx++;
    S.timelapseTimer=setTimeout(step,Math.max(60,2600/seq.length));
  })();
}

/* ---------- 起動/終了 ---------- */
function setOn(on){
  S.on=on;
  stack.hidden=!on;ui.hidden=!on;
  stage.classList.toggle('pro-on',on);
  toggle.classList.toggle('on',on);
  toggle.textContent=on?'🎨 Proスタジオを閉じる（描画は保持）':'🎨 Proスタジオ ― 空間上のProcreate級の描画を開く';
  if(on){
    buildLayerCanvases();renderAll();setTool(S.tool);
    toast('Proスタジオ：左ツール・右スライダーで描けます');
  }else{
    stopTimelapse();syncToApp(true);panel.hidden=true;panelKind=null;
  }
}
toggle.addEventListener('click',function(){setOn(!S.on);});
window.KakiPro={core:Core,state:S,setOn:setOn,syncToApp:syncToApp,
  flattenStrokes:flattenStrokes,compositeCanvas:compositeCanvas};
})();
