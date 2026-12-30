/* カキウゴク 近似キャラ変換エンジン
   描いた線の形状特徴から2615カテゴリの近似を推定し、必ず候補を提案する。
   変換後はユーザーの線の特徴（縦横比・傾き・色・線そのもの）とシードで
   必ず個体差を付ける。テンプレートそのままの同一出力はしない。端末内処理。 */
(function(){
"use strict";
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function hexToHsl(hex){var n=parseInt(String(hex||'#e4572e').slice(1),16);if(isNaN(n))n=0xe4572e;
  var r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,h=0,s=0,d=mx-mn;
  if(d){s=l>.5?d/(2-mx-mn):d/(mx+mn);if(mx===r)h=((g-b)/d+(g<b?6:0));else if(mx===g)h=(b-r)/d+2;else h=(r-g)/d+4;h*=60;}
  return[h,s*100,l*100];}
function hsl(h,s,l){return 'hsl('+(((h%360)+360)%360).toFixed(0)+','+clamp(s,0,100).toFixed(0)+'%,'+clamp(l,0,100).toFixed(0)+'%)';}

/* ---------- 形状特徴 ---------- */
function strokeLen(pts){var L=0;for(var i=1;i<pts.length;i++)L+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);return L;}
function strokeArea(pts){var a=0;for(var i=0;i<pts.length;i++){var p=pts[i],q=pts[(i+1)%pts.length];a+=p.x*q.y-q.x*p.y;}return Math.abs(a/2);}
function resample(pts,n){
  if(pts.length<2)return pts.slice();
  var L=strokeLen(pts),out=[pts[0]],acc=0,step=L/(n-1),prev=pts[0];
  for(var i=1;i<pts.length;i++){
    var d=Math.hypot(pts[i].x-prev.x,pts[i].y-prev.y);
    while(acc+d>=step&&out.length<n-1){
      var t=d?(step-acc)/d:0;
      var np={x:prev.x+(pts[i].x-prev.x)*t,y:prev.y+(pts[i].y-prev.y)*t};
      out.push(np);prev=np;d=Math.hypot(pts[i].x-prev.x,pts[i].y-prev.y);acc=0;
    }
    acc+=d;prev=pts[i];
  }
  out.push(pts[pts.length-1]);return out;
}
function cornersOf(pts){
  var rs=resample(pts,36),c=0;
  for(var i=1;i<rs.length-1;i++){
    var a1=Math.atan2(rs[i].y-rs[i-1].y,rs[i].x-rs[i-1].x);
    var a2=Math.atan2(rs[i+1].y-rs[i].y,rs[i+1].x-rs[i].x);
    var d=Math.abs(a2-a1);if(d>Math.PI)d=2*Math.PI-d;
    if(d>0.45)c++;
  }
  return c;
}
function features(strokes){
  var pts=[];strokes.forEach(function(s){pts=pts.concat(s.pts);});
  if(!pts.length)return null;
  var xs=pts.map(function(p){return p.x}),ys=pts.map(function(p){return p.y});
  var minX=Math.min.apply(null,xs),maxX=Math.max.apply(null,xs),minY=Math.min.apply(null,ys),maxY=Math.max.apply(null,ys);
  var w=Math.max(.01,maxX-minX),h=Math.max(.01,maxY-minY);
  var length=0,closed=0,holes=0,bottomCircles=0,main=null,mainLen=0;
  var diag=0,vert=0,horiz=0,segN=0;
  strokes.forEach(function(s){
    var L=strokeLen(s.pts);length+=L;
    if(L>mainLen){mainLen=L;main=s;}
    var a=s.pts[0],b=s.pts[s.pts.length-1];
    var isClosed=L>.06&&Math.hypot(a.x-b.x,a.y-b.y)<Math.max(.09,L*.14);
    if(isClosed){
      closed++;
      var sx=s.pts.map(function(p){return p.x}),sy=s.pts.map(function(p){return p.y});
      var sw=Math.max.apply(null,sx)-Math.min.apply(null,sx),sh=Math.max.apply(null,sy)-Math.min.apply(null,sy);
      var cy=(Math.max.apply(null,sy)+Math.min.apply(null,sy))/2;
      if(sw<w*.5&&sh<h*.55&&s!==main){holes++;if(cy>minY+h*.55)bottomCircles++;}
    }
    for(var i=1;i<s.pts.length;i++){
      var dx=Math.abs(s.pts[i].x-s.pts[i-1].x),dy=Math.abs(s.pts[i].y-s.pts[i-1].y);
      if(dx+dy<.004)continue;segN++;
      if(dx>dy*2.2)horiz++;else if(dy>dx*2.2)vert++;else diag++;
    }
  });
  var circ=0;
  if(main&&mainLen>0)circ=clamp(4*Math.PI*strokeArea(main.pts)/(mainLen*mainLen),0,1);
  /* 対称性：8x8グリッド占有の左右一致率 */
  var grid={},symHit=0,symTot=0;
  pts.forEach(function(p){
    var gx=clamp(Math.floor((p.x-minX)/w*8),0,7),gy=clamp(Math.floor((p.y-minY)/h*8),0,7);
    grid[gx+','+gy]=1;
  });
  Object.keys(grid).forEach(function(k){
    var g=k.split(','),mx=7-(+g[0]);
    symTot++;if(grid[mx+','+g[1]])symHit++;
  });
  /* 上部プロファイルの山の数 */
  var cols=[9,9,9,9,9,9,9,9,9,9];
  pts.forEach(function(p){
    var gx=clamp(Math.floor((p.x-minX)/w*10),0,9);
    var gy=(p.y-minY)/h;if(gy<cols[gx])cols[gx]=gy;
  });
  var bumps=0;
  for(var ci=1;ci<9;ci++)if(cols[ci]<cols[ci-1]-.06&&cols[ci]<cols[ci+1]-.06)bumps++;
  var top=0,bottom=0,left=0,right=0,cxSum=0,cySum=0;
  pts.forEach(function(p){
    if(p.y<minY+h*.3)top++;if(p.y>maxY-h*.14)bottom++;
    if(p.x<minX+w*.25)left++;if(p.x>maxX-w*.25)right++;
    cxSum+=p.x;cySum+=p.y;
  });
  /* 主軸の傾き（PCA） */
  var mx=cxSum/pts.length,my=cySum/pts.length,sxx=0,syy=0,sxy=0;
  pts.forEach(function(p){sxx+=(p.x-mx)*(p.x-mx);syy+=(p.y-my)*(p.y-my);sxy+=(p.x-mx)*(p.y-my);});
  var tilt=Math.atan2(2*sxy,sxx-syy)/2*180/Math.PI;
  if(tilt>45)tilt-=90;if(tilt<-45)tilt+=90;
  return{aspect:w/h,w:w,h:h,minX:minX,minY:minY,maxX:maxX,maxY:maxY,length:length,
    nStrokes:strokes.length,closedRatio:strokes.length?closed/strokes.length:0,
    circ:circ,corners:main?cornersOf(main.pts):0,sym:symTot?symHit/symTot:0,
    holes:holes,bottomCircles:bottomCircles,bumps:bumps,
    topRatio:top/pts.length,bottomRatio:bottom/pts.length,
    leftRatio:left/pts.length,rightRatio:right/pts.length,
    diagRatio:segN?diag/segN:0,vertRatio:segN?vert/segN:0,horizRatio:segN?horiz/segN:0,
    centroidX:(mx-minX)/w,centroidY:(my-minY)/h,tilt:tilt,
    roundness:clamp((w*h)/Math.max(.01,length*length/12),0,1)};
}

/* ---------- アーキタイプ別プロファイル（近似判定の物差し） ---------- */
/* closed:閉じ具合 circ:円形度 corners:角 sym:対称 holes:小円 bumps:山 top/bottom:質量 diag/vert:線方向 */
var ARCH={
 vehicle:{closed:.7,circ:.35,corners:6,sym:.45,holes:2,bottom:.35,horiz:.4},
 bike:{closed:.5,circ:.3,corners:4,sym:.4,holes:2,bottom:.3,diag:.35},
 train:{closed:.7,circ:.25,corners:5,sym:.5,holes:2,bottom:.3,horiz:.45},
 plane:{closed:.6,circ:.3,corners:6,sym:.4,diag:.35,horiz:.3},
 heli:{closed:.6,circ:.4,corners:4,sym:.4,holes:1,top:.3},
 balloonride:{closed:.8,circ:.7,corners:2,sym:.8,top:.45},
 rocket:{closed:.7,circ:.35,corners:5,sym:.85,holes:1,vert:.35,top:.3},
 ufo:{closed:.8,circ:.5,corners:3,sym:.85,holes:2},
 boat:{closed:.6,circ:.3,corners:5,sym:.5,bottom:.35,horiz:.35},
 sub:{closed:.8,circ:.55,corners:3,sym:.5,holes:2,horiz:.35},
 board:{closed:.3,circ:.15,corners:3,sym:.6,bottom:.4,holes:1,horiz:.5},
 mammal:{closed:.75,circ:.55,corners:4,sym:.7,holes:1,bumps:2,top:.35},
 bird:{closed:.75,circ:.55,corners:4,sym:.6,holes:1,bumps:1},
 fish:{closed:.8,circ:.5,corners:4,sym:.45,holes:1,horiz:.3},
 octopus:{closed:.7,circ:.5,corners:3,sym:.8,bottom:.35,top:.4},
 crab:{closed:.7,circ:.45,corners:5,sym:.85,holes:1},
 shrimp:{closed:.6,circ:.4,corners:5,sym:.4,diag:.35},
 turtle:{closed:.8,circ:.6,corners:3,sym:.7,bottom:.3},
 frog:{closed:.8,circ:.6,corners:3,sym:.85,holes:2,top:.35},
 snake:{closed:.4,circ:.2,corners:3,sym:.4,diag:.4},
 dino:{closed:.7,circ:.4,corners:6,sym:.45,bumps:3,top:.35},
 insect:{closed:.7,circ:.5,corners:4,sym:.85,holes:1,bumps:2},
 snail:{closed:.7,circ:.6,corners:3,sym:.45,holes:1},
 tree:{closed:.6,circ:.45,corners:4,sym:.7,top:.45,vert:.3},
 flower:{closed:.7,circ:.5,corners:5,sym:.75,bumps:3,top:.45},
 leaf:{closed:.8,circ:.45,corners:3,sym:.6,diag:.35},
 mushroom:{closed:.75,circ:.5,corners:3,sym:.85,top:.45},
 acorn:{closed:.85,circ:.65,corners:3,sym:.85,top:.35},
 cactus:{closed:.7,circ:.4,corners:4,sym:.8,vert:.4,bumps:2},
 bamboo:{closed:.4,circ:.2,corners:4,sym:.7,vert:.55},
 grass:{closed:.2,circ:.1,corners:6,sym:.6,bumps:4,vert:.4,diag:.3},
 sun:{closed:.85,circ:.7,corners:8,sym:.9,bumps:4},
 moon:{closed:.85,circ:.45,corners:3,sym:.55},
 star:{closed:.9,circ:.35,corners:10,sym:.85,bumps:3},
 cloud:{closed:.85,circ:.5,corners:4,sym:.7,bumps:3,top:.4},
 rainbow:{closed:.4,circ:.3,corners:2,sym:.9,top:.45},
 snowman:{closed:.85,circ:.7,corners:2,sym:.9,holes:1},
 snowflake:{closed:.4,circ:.3,corners:10,sym:.95,diag:.4},
 rain:{closed:.5,circ:.4,corners:4,sym:.7,bumps:2,bottom:.35,vert:.3},
 lightning:{closed:.7,circ:.2,corners:6,sym:.4,diag:.5,vert:.3},
 wave:{closed:.5,circ:.3,corners:4,sym:.5,bumps:2,horiz:.3},
 mountain:{closed:.7,circ:.3,corners:4,sym:.7,bumps:2,diag:.45,bottom:.35},
 island:{closed:.6,circ:.35,corners:4,sym:.6,bottom:.4,horiz:.35,top:.3},
 waterfall:{closed:.5,circ:.3,corners:4,sym:.7,vert:.45,bottom:.3},
 planet:{closed:.85,circ:.7,corners:2,sym:.9,holes:1},
 comet:{closed:.7,circ:.45,corners:4,sym:.4,diag:.4,holes:1},
 fruit:{closed:.9,circ:.75,corners:2,sym:.85,top:.3},
 banana:{closed:.8,circ:.35,corners:4,sym:.4,diag:.35},
 grapes:{closed:.7,circ:.5,corners:4,sym:.8,holes:4,bumps:3},
 cherry:{closed:.8,circ:.65,corners:2,sym:.6,holes:2},
 pineapple:{closed:.8,circ:.5,corners:5,sym:.85,top:.35,bumps:3},
 carrot:{closed:.8,circ:.3,corners:4,sym:.7,top:.35,vert:.35,diag:.3},
 corn:{closed:.85,circ:.45,corners:3,sym:.85,vert:.4},
 bread:{closed:.85,circ:.55,corners:3,sym:.85,top:.4,bottom:.3},
 croissant:{closed:.8,circ:.4,corners:4,sym:.8,bumps:3},
 cake:{closed:.8,circ:.4,corners:5,sym:.85,top:.35,horiz:.35},
 pudding:{closed:.85,circ:.5,corners:3,sym:.9,top:.35},
 icecream:{closed:.8,circ:.5,corners:4,sym:.85,top:.45,diag:.3},
 donut:{closed:.9,circ:.8,corners:1,sym:.95,holes:1},
 cookie:{closed:.9,circ:.8,corners:2,sym:.9,holes:3},
 candy:{closed:.8,circ:.55,corners:4,sym:.85,holes:1},
 onigiri:{closed:.9,circ:.45,corners:3,sym:.9,diag:.45,bottom:.35},
 sushi:{closed:.8,circ:.5,corners:4,sym:.8,horiz:.35},
 ramen:{closed:.7,circ:.4,corners:4,sym:.85,bottom:.35,horiz:.3,bumps:2},
 burger:{closed:.8,circ:.45,corners:4,sym:.9,horiz:.4,top:.35},
 pizza:{closed:.9,circ:.8,corners:2,sym:.9,holes:3},
 friedegg:{closed:.9,circ:.65,corners:3,sym:.7,holes:1},
 cheese:{closed:.85,circ:.4,corners:4,sym:.6,holes:3,diag:.35},
 umbrella:{closed:.7,circ:.45,corners:4,sym:.9,top:.5,bumps:3},
 hat:{closed:.8,circ:.45,corners:4,sym:.85,top:.4,bottom:.35,horiz:.35},
 shoe:{closed:.85,circ:.4,corners:5,sym:.45,bottom:.4,horiz:.35},
 boot:{closed:.85,circ:.4,corners:5,sym:.5,vert:.35,bottom:.35},
 bag:{closed:.85,circ:.5,corners:4,sym:.85,top:.3},
 clock:{closed:.9,circ:.85,corners:2,sym:.9,holes:1},
 key:{closed:.6,circ:.4,corners:5,sym:.5,holes:1,horiz:.35},
 book:{closed:.9,circ:.35,corners:4,sym:.85,vert:.35,horiz:.3},
 pencil:{closed:.8,circ:.25,corners:4,sym:.8,vert:.5,diag:.3},
 scissors:{closed:.6,circ:.35,corners:5,sym:.7,holes:2,diag:.4},
 ruler:{closed:.9,circ:.2,corners:4,sym:.9,horiz:.55},
 eraser:{closed:.9,circ:.35,corners:4,sym:.9,horiz:.4},
 cup:{closed:.85,circ:.45,corners:4,sym:.8,vert:.3},
 plate:{closed:.9,circ:.6,corners:2,sym:.95,horiz:.4},
 spoon:{closed:.8,circ:.4,corners:3,sym:.85,vert:.45},
 pot:{closed:.85,circ:.45,corners:4,sym:.9,horiz:.35,top:.3},
 kettle:{closed:.85,circ:.55,corners:4,sym:.6,holes:1},
 chair:{closed:.6,circ:.3,corners:6,sym:.6,vert:.4,horiz:.3},
 desk:{closed:.7,circ:.25,corners:5,sym:.85,horiz:.45,vert:.3},
 bed:{closed:.8,circ:.35,corners:5,sym:.6,horiz:.45,bottom:.3},
 lamp:{closed:.8,circ:.45,corners:4,sym:.9,top:.45,vert:.3},
 tv:{closed:.9,circ:.3,corners:4,sym:.9,horiz:.35,vert:.3},
 phone:{closed:.9,circ:.3,corners:4,sym:.9,vert:.45},
 pc:{closed:.85,circ:.3,corners:5,sym:.9,horiz:.35,vert:.3},
 camera:{closed:.9,circ:.4,corners:4,sym:.8,holes:1,bumps:1},
 telephone:{closed:.8,circ:.4,corners:5,sym:.8,bumps:2},
 fridge:{closed:.9,circ:.3,corners:4,sym:.9,vert:.45},
 washer:{closed:.9,circ:.4,corners:4,sym:.9,holes:1},
 fan:{closed:.8,circ:.6,corners:4,sym:.9,holes:1,vert:.3},
 vacuum:{closed:.7,circ:.35,corners:5,sym:.5,diag:.35,holes:1},
 toothbrush:{closed:.8,circ:.25,corners:4,sym:.8,vert:.5},
 glasses:{closed:.8,circ:.45,corners:3,sym:.95,holes:2,horiz:.35},
 balloon:{closed:.9,circ:.7,corners:2,sym:.9,top:.45},
 kite:{closed:.9,circ:.4,corners:4,sym:.9,diag:.45},
 house:{closed:.85,circ:.4,corners:6,sym:.9,bumps:1,top:.35,diag:.3},
 castle:{closed:.8,circ:.3,corners:8,sym:.9,bumps:3,vert:.35},
 tower:{closed:.85,circ:.3,corners:5,sym:.9,vert:.45},
 lighthouse:{closed:.85,circ:.35,corners:4,sym:.9,vert:.45,top:.3},
 bridge:{closed:.6,circ:.25,corners:4,sym:.9,horiz:.45,bumps:1},
 building:{closed:.9,circ:.3,corners:4,sym:.9,vert:.4,holes:3},
 shrine:{closed:.8,circ:.35,corners:6,sym:.9,top:.4,horiz:.35},
 church:{closed:.85,circ:.35,corners:6,sym:.9,vert:.4,bumps:1},
 windmill:{closed:.7,circ:.35,corners:6,sym:.85,diag:.4,vert:.3},
 ferris:{closed:.85,circ:.75,corners:4,sym:.95,holes:3,vert:.3},
 tent:{closed:.85,circ:.35,corners:3,sym:.9,diag:.5,bottom:.35},
 igloo:{closed:.9,circ:.55,corners:2,sym:.9,top:.4,bottom:.35},
 pyramid:{closed:.9,circ:.35,corners:3,sym:.85,diag:.5,bottom:.35},
 gate:{closed:.7,circ:.3,corners:5,sym:.95,vert:.4,horiz:.3},
 well:{closed:.8,circ:.4,corners:5,sym:.9,top:.35},
 postbox:{closed:.9,circ:.4,corners:4,sym:.9,vert:.4},
 guitar:{closed:.85,circ:.5,corners:4,sym:.6,diag:.4,holes:1},
 piano:{closed:.85,circ:.3,corners:5,sym:.7,horiz:.4,vert:.3},
 trumpet:{closed:.8,circ:.35,corners:5,sym:.5,horiz:.45,holes:2},
 drum:{closed:.9,circ:.5,corners:4,sym:.9,horiz:.35},
 bell:{closed:.9,circ:.55,corners:3,sym:.9,top:.4},
 harp:{closed:.85,circ:.4,corners:4,sym:.6,vert:.35,diag:.3},
 flute:{closed:.85,circ:.2,corners:3,sym:.7,horiz:.55,holes:3},
 note:{closed:.8,circ:.45,corners:3,sym:.6,vert:.4,holes:1},
 ball:{closed:.92,circ:.85,corners:2,sym:.95,holes:1},
 racket:{closed:.85,circ:.55,corners:3,sym:.85,diag:.35,vert:.3},
 bat:{closed:.9,circ:.3,corners:3,sym:.85,vert:.45},
 glove:{closed:.85,circ:.5,corners:5,sym:.6,bumps:3},
 ski:{closed:.7,circ:.2,corners:4,sym:.7,horiz:.5,diag:.3},
 surf:{closed:.9,circ:.4,corners:2,sym:.9,vert:.45},
 trophy:{closed:.85,circ:.45,corners:5,sym:.95,top:.4},
 medal:{closed:.85,circ:.65,corners:3,sym:.95,holes:1,top:.3},
 tire:{closed:.92,circ:.85,corners:1,sym:.97,holes:1},
 gear:{closed:.9,circ:.6,corners:12,sym:.95,holes:1,bumps:4},
 wing:{closed:.8,circ:.4,corners:4,sym:.5,diag:.4},
 eye:{closed:.9,circ:.5,corners:2,sym:.95,holes:1},
 heart:{closed:.92,circ:.55,corners:3,sym:.95,bumps:2,top:.4},
 arrow:{closed:.85,circ:.3,corners:7,sym:.8,horiz:.45},
 crown:{closed:.9,circ:.35,corners:7,sym:.95,bumps:3,top:.45},
 ribbon:{closed:.85,circ:.45,corners:5,sym:.95,bumps:2},
 button:{closed:.92,circ:.85,corners:1,sym:.97,holes:2},
 screw:{closed:.85,circ:.4,corners:5,sym:.9,vert:.4},
 spring:{closed:.4,circ:.25,corners:8,sym:.8,diag:.45,vert:.3},
 magnet:{closed:.85,circ:.45,corners:4,sym:.95,vert:.35},
 bulb:{closed:.9,circ:.65,corners:2,sym:.95,top:.45},
 battery:{closed:.9,circ:.3,corners:4,sym:.9,vert:.45},
 robot:{closed:.9,circ:.4,corners:6,sym:.95,bumps:1,vert:.3},
 ghost:{closed:.9,circ:.55,corners:4,sym:.9,bottom:.3},
 angel:{closed:.8,circ:.5,corners:4,sym:.95,bumps:2},
 santa:{closed:.8,circ:.5,corners:4,sym:.85,bumps:1,top:.35},
 shell:{closed:.9,circ:.55,corners:4,sym:.85,bumps:3}
};
function gauss(v,target,sigma){var d=(v-target)/sigma;return Math.exp(-d*d/2);}
function scoreCat(cat,f){
  var p=ARCH[cat[3]]||{};
  var s=0,w=0;
  function add(val,target,sigma,weight){if(target==null)return;s+=gauss(val,target,sigma)*weight;w+=weight;}
  add(Math.log(f.aspect),Math.log(cat[4]),.30,3.4);
  add(f.closedRatio,p.closed,.30,1.4);
  add(f.circ,p.circ,.22,1.8);
  add(f.corners,p.corners,2.1,1.4);
  add(f.sym,p.sym,.26,.9);
  add(f.holes,p.holes,1.05,1.5);
  add(f.bumps,p.bumps,1.15,1.0);
  add(f.topRatio,p.top,.22,.8);
  add(f.bottomRatio,p.bottom,.22,.9);
  add(f.diagRatio,p.diag,.24,.7);
  add(f.vertRatio,p.vert,.24,.7);
  add(f.horizRatio,p.horiz,.24,.7);
  /* 強い手がかりの加点 */
  if(cat[3]==='vehicle'&&f.bottomCircles>=1)s+=3.2;
  if(cat[3]==='vehicle'&&f.bottomCircles>=2)s+=2.6;
  if(cat[3]==='bike'&&f.bottomCircles>=2)s+=1.6;
  if((cat[3]==='tire'||cat[3]==='donut'||cat[3]==='button')&&f.circ>.55&&f.aspect>.75&&f.aspect<1.35)s+=1.6;
  if(cat[3]==='star'&&f.corners>=7&&f.holes===0)s+=2.4;
  if(cat[3]==='heart'&&f.bumps>=1&&f.circ>.3&&f.circ<.75)s+=.5;
  if((cat[3]==='house'||cat[3]==='shrine'||cat[3]==='church')&&f.corners>=3&&f.aspect>.75&&f.aspect<1.7&&f.vertRatio>.25)s+=2.6;
  if(cat[3]==='fish'&&f.holes>=1&&f.aspect>1.2)s+=1.2;
  if(cat[3]==='rocket'&&f.aspect<.8&&f.holes>=1)s+=1.4;
  return w?s/w:0;
}
/* 候補は必ず返す（候補なしを作らない）。上位3件＋確信度 */
function suggest(strokes){
  var f=features(strokes);
  if(!f||f.length<.02)return[];
  var scored=CATS.map(function(c){return{cat:c,score:scoreCat(c,f)};});
  scored.sort(function(a,b){
    if(b.score!==a.score)return b.score-a.score;
    var ax=/^x\d+$/.test(a.cat[0])?1:0,bx=/^x\d+$/.test(b.cat[0])?1:0;
    return ax-bx;
  });
  var seen={},seenArch={},out=[];
  /* 上位3件はアーキタイプを散らす（同系統の亜種で埋まらないように） */
  for(var pass=0;pass<2&&out.length<3;pass++){
    for(var i=0;i<scored.length&&out.length<3;i++){
      var c=scored[i].cat;
      if(seen[c[1]])continue;
      if(pass===0&&seenArch[c[3]])continue;
      seen[c[1]]=1;seenArch[c[3]]=1;
      out.push({id:c[0],label:c[1],genre:c[2],arch:c[3],
        score:Math.round(clamp(scored[i].score,0,1)*100),
        reason:reasonFor(c,f)});
    }
  }
  return out;
}
function reasonFor(c,f){
  var bits=[];
  bits.push('縦横比'+f.aspect.toFixed(2));
  if(f.circ>.55)bits.push('丸みが強い');
  if(f.corners>=7)bits.push('角が多い');
  if(f.holes>=2)bits.push('小さい丸が'+f.holes+'個');
  else if(f.bottomCircles>=1)bits.push('下に丸（タイヤっぽい）');
  if(f.sym>.75)bits.push('左右対称に近い');
  if(f.bumps>=2)bits.push('上の山が'+f.bumps+'つ');
  if(f.closedRatio>=.7)bits.push('閉じた輪郭');
  return bits.join('・');
}
/* ---------- 部品変換の提案 ---------- */
var PARTS=[
 {id:'tire',label:'タイヤ'},
 {id:'eye',label:'目'},
 {id:'wing',label:'翼'},
 {id:'ear',label:'耳'},
 {id:'horn',label:'角'},
 {id:'tail',label:'しっぽ'},
 {id:'propeller',label:'プロペラ'},
 {id:'leaf',label:'葉っぱ'},
 {id:'star',label:'星'}
];
function suggestParts(strokes){
  var f=features(strokes);if(!f||strokes.length<2)return[];
  var out=[];
  strokes.forEach(function(s,idx){
    if(s.pts.length<4)return;
    var xs=s.pts.map(function(p){return p.x}),ys=s.pts.map(function(p){return p.y});
    var minX=Math.min.apply(null,xs),maxX=Math.max.apply(null,xs),minY=Math.min.apply(null,ys),maxY=Math.max.apply(null,ys);
    var sw=maxX-minX,sh=maxY-minY,asp=sw/Math.max(.01,sh);
    var relW=sw/f.w,relH=sh/f.h;
    var cx=(minX+maxX)/2,cy=(minY+maxY)/2;
    var relX=(cx-f.minX)/f.w,relY=(cy-f.minY)/f.h;
    var L=strokeLen(s.pts);
    var closed=L>.05&&Math.hypot(s.pts[0].x-s.pts[s.pts.length-1].x,s.pts[0].y-s.pts[s.pts.length-1].y)<Math.max(.08,L*.16);
    var circ=L>0?clamp(4*Math.PI*strokeArea(s.pts)/(L*L),0,1):0;
    var corners=cornersOf(s.pts);
    function push(id,score){out.push({part:id,label:(PARTS.filter(function(p){return p.id===id;})[0]||{}).label||id,
      strokeIndex:idx,score:Math.round(score*100),
      box:{x:minX,y:minY,w:sw,h:sh}});}
    if(closed&&circ>.45&&asp>.65&&asp<1.5&&relW<.45){
      if(relY>.55)push('tire',.55+circ*.4);
      else if(relY<.45&&relW<.25)push('eye',.5+circ*.4);
      else push('tire',.45+circ*.35);
    }
    if(!closed&&relY<.4&&(relX<.3||relX>.7)&&asp>1.1&&relW>.18)push('wing',.62);
    if(closed&&relY<.3&&corners>=2&&corners<=4&&relW<.35&&relH>.12)push('ear',.6);
    if(!closed&&relY<.25&&asp<.9&&relH>.15)push('horn',.58);
    if(!closed&&(relX<.22||relX>.85)&&relY>.35&&relY<.8&&L>f.length*.12)push('tail',.6);
    if(relY<.22&&asp>1.8&&relW>.3)push('propeller',.66);
    if(closed&&relY<.3&&asp>.5&&asp<1.4&&corners>=2&&relW<.3)push('leaf',.55);
    if(closed&&corners>=6&&relW<.4)push('star',.68);
  });
  out.sort(function(a,b){return b.score-a.score;});
  var seen={},res=[];
  out.forEach(function(o){if(seen[o.part])return;seen[o.part]=1;if(res.length<2)res.push(o);});
  return res;
}
/* カテゴリ表 [id,ラベル,ジャンル,アーキタイプ,理想縦横比,パラメータ] 全2615種 */
var CATS=[["car", "車", "乗り物", "vehicle", 1.9, {"wheels": 2, "win": 2}], ["bus", "バス", "乗り物", "vehicle", 2.1, {"wheels": 2, "win": 4, "boxy": 1}], ["truck", "トラック", "乗り物", "vehicle", 2.0, {"wheels": 2, "win": 1, "cargo": 1}], ["ambulance", "救急車", "乗り物", "vehicle", 1.9, {"wheels": 2, "win": 2, "mark": "cross"}], ["police", "パトカー", "乗り物", "vehicle", 1.9, {"wheels": 2, "win": 2, "mark": "light"}], ["firetruck", "消防車", "乗り物", "vehicle", 2.0, {"wheels": 2, "win": 1, "mark": "ladder"}], ["taxi", "タクシー", "乗り物", "vehicle", 1.9, {"wheels": 2, "win": 2, "mark": "sign"}], ["bike", "バイク", "乗り物", "bike", 1.7, {"wheels": 2}], ["bicycle", "自転車", "乗り物", "bike", 1.6, {"wheels": 2, "thin": 1}], ["tricycle", "三輪車", "乗り物", "bike", 1.4, {"wheels": 3}], ["train", "電車", "乗り物", "train", 2.4, {"win": 4}], ["shinkansen", "新幹線", "乗り物", "train", 2.6, {"win": 5, "nose": 1}], ["monorail", "モノレール", "乗り物", "train", 2.3, {"win": 4, "rail": 1}], ["plane", "飛行機", "乗り物", "plane", 2.0, {}], ["helicopter", "ヘリコプター", "乗り物", "heli", 1.6, {}], ["balloon-ride", "気球", "乗り物", "balloonride", 0.8, {}], ["rocket", "ロケット", "乗り物", "rocket", 0.55, {}], ["ufo", "UFO", "乗り物", "ufo", 1.9, {}], ["ship", "船", "乗り物", "boat", 1.9, {"sail": 0}], ["yacht", "ヨット", "乗り物", "boat", 1.1, {"sail": 1}], ["submarine", "潜水艦", "乗り物", "sub", 2.2, {}], ["boat", "ボート", "乗り物", "boat", 1.8, {"sail": 0, "small": 1}], ["canoe", "カヌー", "乗り物", "boat", 2.4, {"sail": 0, "thin": 1}], ["skateboard", "スケートボード", "乗り物", "board", 2.6, {"wheels": 2}], ["kickboard", "キックボード", "乗り物", "board", 1.2, {"handle": 1}], ["stroller", "ベビーカー", "乗り物", "vehicle", 1.2, {"wheels": 2, "win": 0, "hood": 1}], ["excavator", "ショベルカー", "乗り物", "vehicle", 1.5, {"wheels": 2, "win": 1, "arm": 1}], ["crane", "クレーン車", "乗り物", "vehicle", 1.8, {"wheels": 2, "win": 1, "crane": 1}], ["mixer", "ミキサー車", "乗り物", "vehicle", 2.0, {"wheels": 2, "win": 1, "drum": 1}], ["cat", "猫", "動物", "mammal", 1.0, {"ears": "point", "tail": "long", "whisker": 1}], ["dog", "犬", "動物", "mammal", 1.1, {"ears": "flop", "tail": "up"}], ["rabbit", "うさぎ", "動物", "mammal", 0.8, {"ears": "long", "tail": "round", "teeth": 1}], ["bear", "くま", "動物", "mammal", 1.0, {"ears": "round", "snout": 1}], ["panda", "パンダ", "動物", "mammal", 1.0, {"ears": "round", "patch": 1}], ["fox", "きつね", "動物", "mammal", 1.1, {"ears": "point", "tail": "bushy", "cheek": 1}], ["tanuki", "たぬき", "動物", "mammal", 1.0, {"ears": "round", "tail": "bushy", "mask": 1}], ["deer", "しか", "動物", "mammal", 1.0, {"ears": "side", "antler": 1}], ["elephant", "ぞう", "動物", "mammal", 1.2, {"ears": "big", "trunk": 1}], ["giraffe", "きりん", "動物", "mammal", 0.7, {"ears": "side", "neck": "long", "spots": 1, "horn": 2}], ["lion", "ライオン", "動物", "mammal", 1.0, {"mane": 1, "tail": "tuft"}], ["tiger", "とら", "動物", "mammal", 1.1, {"ears": "round", "stripes": 1}], ["zebra", "しまうま", "動物", "mammal", 1.1, {"ears": "side", "stripes": 1, "mane": "small"}], ["hippo", "かば", "動物", "mammal", 1.3, {"ears": "round", "snout": "big"}], ["monkey", "さる", "動物", "mammal", 1.0, {"ears": "big", "face": "light", "tail": "long"}], ["pig", "ぶた", "動物", "mammal", 1.15, {"ears": "point", "snout": "pig", "tail": "curl"}], ["cow", "うし", "動物", "mammal", 1.15, {"ears": "side", "horn": 2, "spots": 1, "snout": "big"}], ["sheep", "ひつじ", "動物", "mammal", 1.1, {"wool": 1, "ears": "side"}], ["goat", "やぎ", "動物", "mammal", 1.0, {"horn": "curved", "beard": 1, "ears": "side"}], ["horse", "うま", "動物", "mammal", 1.1, {"ears": "point", "mane": "side", "snout": "long"}], ["mouse", "ねずみ", "動物", "mammal", 1.1, {"ears": "big", "tail": "thin", "whisker": 1}], ["squirrel", "りす", "動物", "mammal", 0.95, {"ears": "tuft", "tail": "bushy", "teeth": 1}], ["hedgehog", "はりねずみ", "動物", "mammal", 1.2, {"spikes": 1}], ["penguin", "ペンギン", "動物", "bird", 0.75, {"belly": 1, "beak": "small", "flipper": 1}], ["owl", "ふくろう", "動物", "bird", 0.9, {"eyes": "big", "ears": "tuft"}], ["chick", "ひよこ", "動物", "bird", 1.0, {"beak": "small", "tuft": 1}], ["chicken", "にわとり", "動物", "bird", 1.0, {"beak": "small", "comb": 1, "tail": "up"}], ["duck", "あひる", "動物", "bird", 1.15, {"beak": "flat"}], ["crow", "からす", "動物", "bird", 1.1, {"beak": "long", "tail": "fan"}], ["swallow", "つばめ", "動物", "bird", 1.3, {"beak": "small", "tail": "fork", "wing": "long"}], ["fish", "魚", "動物", "fish", 1.7, {}], ["goldfish", "金魚", "動物", "fish", 1.3, {"tail": "flowy", "eyes": "big"}], ["shark", "サメ", "動物", "fish", 2.0, {"fin": "tri", "teeth": "sharp"}], ["dolphin", "イルカ", "動物", "fish", 2.0, {"beak": "long", "fin": "curve"}], ["whale", "クジラ", "動物", "fish", 1.9, {"spout": 1, "belly": "lines"}], ["octopus", "タコ", "動物", "octopus", 1.0, {"legs": 8}], ["squid", "イカ", "動物", "octopus", 0.7, {"legs": 6, "head": "tri"}], ["crab", "カニ", "動物", "crab", 1.5, {}], ["shrimp", "エビ", "動物", "shrimp", 1.2, {}], ["turtle", "カメ", "動物", "turtle", 1.3, {}], ["frog", "カエル", "動物", "frog", 1.2, {}], ["snake", "ヘビ", "動物", "snake", 1.4, {}], ["crocodile", "ワニ", "動物", "fish", 2.2, {"snout": "long", "teeth": "sharp", "legs": 4}], ["dinosaur", "恐竜", "動物", "dino", 1.4, {}], ["dragon", "ドラゴン", "動物", "dino", 1.3, {"wing": 1, "horn": 2}], ["butterfly", "蝶", "動物", "insect", 1.3, {"wings": 4}], ["bee", "蜂", "動物", "insect", 1.1, {"wings": 2, "stripes": 1, "sting": 1}], ["ladybug", "てんとう虫", "動物", "insect", 1.0, {"shell": "spots"}], ["beetle", "カブトムシ", "動物", "insect", 0.9, {"horn": "big"}], ["stag", "クワガタ", "動物", "insect", 0.9, {"horn": "pincer"}], ["ant", "アリ", "動物", "insect", 1.3, {"segments": 3, "legs": 6}], ["spider", "クモ", "動物", "insect", 1.1, {"legs": 8, "eyes": 4}], ["snail", "カタツムリ", "動物", "snail", 1.3, {}], ["tree", "木", "植物・自然", "tree", 0.8, {"canopy": "round"}], ["pine", "松", "植物・自然", "tree", 0.7, {"canopy": "tri"}], ["sakura", "桜", "植物・自然", "tree", 0.9, {"canopy": "round", "petal": 1}], ["flower", "花", "植物・自然", "flower", 0.8, {"petals": 6}], ["tulip", "チューリップ", "植物・自然", "flower", 0.7, {"petals": "cup"}], ["sunflower", "ひまわり", "植物・自然", "flower", 0.8, {"petals": "many", "center": "big"}], ["rose", "バラ", "植物・自然", "flower", 0.8, {"petals": "spiral"}], ["dandelion", "たんぽぽ", "植物・自然", "flower", 0.8, {"petals": "thin"}], ["leaf", "葉っぱ", "植物・自然", "leaf", 0.8, {}], ["mushroom", "きのこ", "植物・自然", "mushroom", 1.0, {}], ["acorn", "どんぐり", "植物・自然", "acorn", 0.85, {}], ["pinecone", "松ぼっくり", "植物・自然", "acorn", 0.8, {"scales": 1}], ["cactus", "サボテン", "植物・自然", "cactus", 0.8, {}], ["bamboo", "竹", "植物・自然", "bamboo", 0.5, {}], ["grass", "草", "植物・自然", "grass", 1.2, {}], ["sun", "太陽", "植物・自然", "sun", 1.0, {}], ["moon", "月", "植物・自然", "moon", 0.9, {}], ["star", "星", "植物・自然", "star", 1.0, {"points": 5}], ["cloud", "雲", "植物・自然", "cloud", 1.6, {}], ["rainbow", "虹", "植物・自然", "rainbow", 1.5, {}], ["snowman", "雪だるま", "植物・自然", "snowman", 0.75, {}], ["snowflake", "雪の結晶", "植物・自然", "snowflake", 1.0, {}], ["rain", "雨", "植物・自然", "rain", 1.0, {}], ["lightning", "雷", "植物・自然", "lightning", 0.6, {}], ["wave", "波", "植物・自然", "wave", 1.6, {}], ["mountain", "山", "植物・自然", "mountain", 1.5, {}], ["volcano", "火山", "植物・自然", "mountain", 1.4, {"lava": 1}], ["island", "島", "植物・自然", "island", 1.7, {}], ["waterfall", "滝", "植物・自然", "waterfall", 1.0, {}], ["planet", "惑星", "植物・自然", "planet", 1.2, {}], ["saturn", "土星", "植物・自然", "planet", 1.5, {"ring": "big"}], ["comet", "彗星", "植物・自然", "comet", 1.6, {}], ["meteor", "隕石", "植物・自然", "comet", 1.2, {"rock": 1}], ["apple", "りんご", "食べ物", "fruit", 0.95, {"stem": 1, "leaf": 1}], ["banana", "バナナ", "食べ物", "banana", 1.2, {}], ["orange", "みかん", "食べ物", "fruit", 1.0, {"leaf": 1}], ["strawberry", "いちご", "食べ物", "fruit", 0.85, {"seeds": 1, "leaf": "top", "shape": "tri"}], ["grapes", "ぶどう", "食べ物", "grapes", 0.8, {}], ["watermelon", "すいか", "食べ物", "fruit", 1.15, {"stripes": "wave"}], ["melon", "メロン", "食べ物", "fruit", 1.05, {"net": 1, "stem": "curl"}], ["peach", "もも", "食べ物", "fruit", 1.0, {"crease": 1, "leaf": 1}], ["pear", "なし", "食べ物", "fruit", 0.9, {"stem": 1, "shape": "pear"}], ["cherry", "さくらんぼ", "食べ物", "cherry", 1.0, {}], ["lemon", "レモン", "食べ物", "fruit", 1.25, {"shape": "lemon"}], ["pineapple", "パイナップル", "食べ物", "pineapple", 0.75, {}], ["carrot", "にんじん", "食べ物", "carrot", 0.55, {}], ["tomato", "トマト", "食べ物", "fruit", 1.1, {"leaf": "top"}], ["pumpkin", "かぼちゃ", "食べ物", "fruit", 1.2, {"ribs": 1, "stem": 1}], ["corn", "とうもろこし", "食べ物", "corn", 0.6, {}], ["cucumber", "きゅうり", "食べ物", "corn", 0.45, {"plain": 1}], ["eggplant", "なす", "食べ物", "fruit", 0.75, {"shape": "pear", "cap": 1}], ["bread", "パン", "食べ物", "bread", 1.3, {}], ["croissant", "クロワッサン", "食べ物", "croissant", 1.7, {}], ["cake", "ケーキ", "食べ物", "cake", 1.2, {}], ["pudding", "プリン", "食べ物", "pudding", 1.2, {}], ["icecream", "アイス", "食べ物", "icecream", 0.75, {}], ["donut", "ドーナツ", "食べ物", "donut", 1.0, {}], ["cookie", "クッキー", "食べ物", "cookie", 1.0, {}], ["candy", "キャンディ", "食べ物", "candy", 1.8, {}], ["onigiri", "おにぎり", "食べ物", "onigiri", 1.05, {}], ["sushi", "寿司", "食べ物", "sushi", 1.4, {}], ["ramen", "ラーメン", "食べ物", "ramen", 1.5, {}], ["burger", "ハンバーガー", "食べ物", "burger", 1.4, {}], ["pizza", "ピザ", "食べ物", "pizza", 1.0, {}], ["friedegg", "目玉焼き", "食べ物", "friedegg", 1.25, {}], ["cheese", "チーズ", "食べ物", "cheese", 1.4, {}], ["umbrella", "傘", "道具", "umbrella", 1.4, {}], ["hat", "帽子", "道具", "hat", 1.6, {}], ["cap", "キャップ", "道具", "hat", 1.5, {"brim": "front"}], ["shoe", "靴", "道具", "shoe", 1.7, {}], ["sneaker", "スニーカー", "道具", "shoe", 1.8, {"laces": 1}], ["boot", "長靴", "道具", "boot", 0.9, {}], ["bag", "かばん", "道具", "bag", 1.1, {}], ["backpack", "リュック", "道具", "bag", 0.85, {"pocket": 1, "straps": 1}], ["clock", "時計", "道具", "clock", 1.0, {}], ["alarm", "目覚まし時計", "道具", "clock", 1.0, {"bells": 1, "legs": 1}], ["key", "鍵", "道具", "key", 1.8, {}], ["book", "本", "道具", "book", 0.85, {}], ["notebook", "ノート", "道具", "book", 0.8, {"spiral": 1}], ["pencil", "鉛筆", "道具", "pencil", 0.35, {}], ["pen", "ペン", "道具", "pencil", 0.35, {"cap": 1}], ["scissors", "はさみ", "道具", "scissors", 0.7, {}], ["ruler", "定規", "道具", "ruler", 2.4, {}], ["eraser", "消しゴム", "道具", "eraser", 1.7, {}], ["cup", "コップ", "道具", "cup", 0.9, {}], ["mug", "マグカップ", "道具", "cup", 1.0, {"handle": 1}], ["plate", "皿", "道具", "plate", 1.7, {}], ["spoon", "スプーン", "道具", "spoon", 0.4, {}], ["fork", "フォーク", "道具", "spoon", 0.4, {"tines": 1}], ["pot", "鍋", "道具", "pot", 1.3, {}], ["kettle", "やかん", "道具", "kettle", 1.2, {}], ["chair", "椅子", "道具", "chair", 0.85, {}], ["desk", "机", "道具", "desk", 1.6, {}], ["bed", "ベッド", "道具", "bed", 1.9, {}], ["lamp", "ランプ", "道具", "lamp", 0.8, {}], ["tv", "テレビ", "道具", "tv", 1.5, {}], ["phone", "スマホ", "道具", "phone", 0.55, {}], ["pc", "パソコン", "道具", "pc", 1.4, {}], ["camera", "カメラ", "道具", "camera", 1.45, {}], ["telephone", "電話", "道具", "telephone", 1.3, {}], ["fridge", "冷蔵庫", "道具", "fridge", 0.6, {}], ["washer", "洗濯機", "道具", "washer", 0.85, {}], ["fan", "扇風機", "道具", "fan", 0.85, {}], ["vacuum", "掃除機", "道具", "vacuum", 1.5, {}], ["toothbrush", "歯ブラシ", "道具", "toothbrush", 0.35, {}], ["glasses", "メガネ", "道具", "glasses", 2.0, {}], ["sunglasses", "サングラス", "道具", "glasses", 2.0, {"dark": 1}], ["balloon", "風船", "道具", "balloon", 0.8, {}], ["kite", "凧", "道具", "kite", 0.85, {}], ["house", "家", "建物", "house", 1.15, {}], ["castle", "城", "建物", "castle", 1.1, {}], ["tower", "塔", "建物", "tower", 0.6, {}], ["lighthouse", "灯台", "建物", "lighthouse", 0.55, {}], ["bridge", "橋", "建物", "bridge", 2.2, {}], ["building", "ビル", "建物", "building", 0.7, {}], ["school", "学校", "建物", "building", 1.4, {"clock": 1, "wide": 1}], ["hospital", "病院", "建物", "building", 1.1, {"mark": "cross"}], ["station", "駅", "建物", "building", 1.6, {"wide": 1, "sign": 1}], ["shrine", "神社", "建物", "shrine", 1.3, {}], ["temple", "お寺", "建物", "shrine", 1.3, {"roof": "big"}], ["church", "教会", "建物", "church", 0.8, {}], ["windmill", "風車", "建物", "windmill", 0.9, {}], ["ferris", "観覧車", "建物", "ferris", 1.0, {}], ["tent", "テント", "建物", "tent", 1.4, {}], ["igloo", "かまくら", "建物", "igloo", 1.4, {}], ["pyramid", "ピラミッド", "建物", "pyramid", 1.5, {}], ["gate", "門", "建物", "gate", 1.1, {}], ["well", "井戸", "建物", "well", 1.0, {}], ["postbox", "ポスト", "建物", "postbox", 0.7, {}], ["guitar", "ギター", "楽器・スポーツ", "guitar", 0.65, {}], ["piano", "ピアノ", "楽器・スポーツ", "piano", 1.5, {}], ["violin", "バイオリン", "楽器・スポーツ", "guitar", 0.6, {"small": 1, "bow": 1}], ["trumpet", "トランペット", "楽器・スポーツ", "trumpet", 1.9, {}], ["drum", "太鼓", "楽器・スポーツ", "drum", 1.2, {}], ["bell", "鈴", "楽器・スポーツ", "bell", 0.9, {}], ["harp", "ハープ", "楽器・スポーツ", "harp", 0.8, {}], ["flute", "フルート", "楽器・スポーツ", "flute", 2.2, {}], ["note", "音符", "楽器・スポーツ", "note", 0.7, {}], ["soccer", "サッカーボール", "楽器・スポーツ", "ball", 1.0, {"pattern": "pent"}], ["baseball", "野球ボール", "楽器・スポーツ", "ball", 1.0, {"pattern": "stitch"}], ["basketball", "バスケットボール", "楽器・スポーツ", "ball", 1.0, {"pattern": "lines"}], ["tennis", "テニスラケット", "楽器・スポーツ", "racket", 0.6, {}], ["bat", "バット", "楽器・スポーツ", "bat", 0.4, {}], ["glove", "グローブ", "楽器・スポーツ", "glove", 0.9, {}], ["ski", "スキー", "楽器・スポーツ", "ski", 1.8, {}], ["skate", "スケート靴", "楽器・スポーツ", "boot", 1.3, {"blade": 1}], ["surfboard", "サーフボード", "楽器・スポーツ", "surf", 0.45, {}], ["trophy", "トロフィー", "楽器・スポーツ", "trophy", 0.9, {}], ["medal", "メダル", "楽器・スポーツ", "medal", 0.8, {}], ["tire", "タイヤ", "部品・記号", "tire", 1.0, {}], ["gear", "歯車", "部品・記号", "gear", 1.0, {}], ["wing", "翼", "部品・記号", "wing", 1.5, {}], ["eye", "目", "部品・記号", "eye", 1.6, {}], ["heart", "ハート", "部品・記号", "heart", 1.05, {}], ["arrow", "矢印", "部品・記号", "arrow", 1.7, {}], ["crown", "王冠", "部品・記号", "crown", 1.4, {}], ["ribbon", "リボン", "部品・記号", "ribbon", 1.6, {}], ["button", "ボタン", "部品・記号", "button", 1.0, {}], ["screw", "ネジ", "部品・記号", "screw", 0.6, {}], ["spring", "バネ", "部品・記号", "spring", 0.7, {}], ["magnet", "磁石", "部品・記号", "magnet", 1.0, {}], ["bulb", "電球", "部品・記号", "bulb", 0.8, {}], ["battery", "電池", "部品・記号", "battery", 0.55, {}], ["robot", "ロボット", "部品・記号", "robot", 0.9, {}], ["ghost", "おばけ", "部品・記号", "ghost", 0.9, {}], ["angel", "天使", "部品・記号", "angel", 1.0, {}], ["santa", "サンタ", "部品・記号", "santa", 0.9, {}], ["snowrabbit", "雪うさぎ", "部品・記号", "snowman", 0.8, {"ears": "long"}], ["shell", "貝", "部品・記号", "shell", 1.1, {}]];


/* 追加カテゴリ（ジャンル別リストから展開。各カテゴリに固有の色相・エンブレム・縦横比ゆらぎを付与） */
var EXTRA_GROUPS=[["乗り物","vehicle",1.9,"スポーツカー 軽自動車 ワゴン車 オープンカー ピックアップトラック ダンプカー タンクローリー 冷蔵車 郵便車 ごみ収集車 キャンピングカー キッチンカー リムジン 電気自動車 レースカー ゴーカート 雪上車 戦車 装甲車 消防はしご車 スクールバス 観光バス 路線バス 二階建てバス フォークリフト ブルドーザー ロードローラー 高所作業車 馬車 人力車 リヤカー 台車 ベビーカーの兄貴分"],["乗り物","bike",1.6,"原付スクーター 電動キックボード 一輪車 マウンテンバイク ロードバイク 折りたたみ自転車 ママチャリ 子供用自転車 白バイ 宅配バイク セグウェイ"],["乗り物","train",2.4,"蒸気機関車 貨物列車 寝台列車 特急列車 地下鉄 路面電車 リニアモーターカー ケーブルカー ロープウェイ トロリーバス"],["乗り物","plane",2.0,"ジェット機 プロペラ機 戦闘機 輸送機 旅客機 水上飛行機 グライダー ドローン 空飛ぶ車 飛行船"],["乗り物","boat",1.9,"漁船 貨物船 フェリー 客船 豪華客船 ジェットスキー カヤック ゴムボート いかだ 帆船 海賊船 軍艦 空母 巡視船 消防艇"],["乗り物","rocket",0.55,"宇宙船 人工衛星 探査機 月面車 火星探査車 宇宙ステーション"],["動物（哺乳類）","mammal",1.0,"柴犬 秋田犬 ポメラニアン チワワ トイプードル コーギー ビーグル ハスキー パグ シーズー マルチーズ 三毛猫 黒猫 白猫 シャム猫 ペルシャ猫 メインクーン マンチカン ヒョウ チーター ジャガー オオカミ コヨーテ フェネック ツキノワグマ ヒグマ ホッキョクグマ レッサーパンダ アライグマ アナグマ カワウソ ラッコ フェレット スカンク ミーアキャット ハムスター モルモット チンチラ モモンガ シマリス カピバラ ビーバー ヤマアラシ アルマジロ ナマケモノ アリクイ バク サイ ロバ ポニー ラクダ アルパカ ラマ トナカイ ヘラジカ カモシカ イノシシ ゴリラ チンパンジー オランウータン ニホンザル ワオキツネザル コウモリ モグラ コアラ カンガルー ワラビー クオッカ ハイエナ"],["動物（鳥）","bird",1.0,"スズメ ヒバリ ウグイス メジロ シジュウカラ ヒヨドリ ムクドリ カラス カササギ フクロウ ミミズク タカ ワシ ハヤブサ トビ アホウドリ カモメ ツノメドリ コウテイペンギン アデリーペンギン カモ マガモ ハクチョウ ガン ガチョウ シチメンチョウ クジャク キジ ウズラ ダチョウ エミュー キーウィ コウノトリ ツル タンチョウ サギ アオサギ ハト キジバト インコ セキセイインコ オカメインコ オウム ヨウム ブンチョウ カナリア ハクセキレイ ツグミ モズ カワセミ キツツキ フラミンゴ ペリカン"],["動物（魚・海）","fish",1.6,"マグロ カツオ サバ アジ ブリ サンマ イワシ ニシン アユ ヤマメ イワナ ニジマス サケ コイ フナ ウナギ アナゴ ドジョウ ナマズ ピラニア アロワナ グッピー エンゼルフィッシュ ディスカス ベタ メダカ タイ マダイ クロダイ メジナ イシダイ ブダイ ベラ クマノミ ハタ クエ メバル カサゴ ホッケ フグ ハリセンボン マンボウ エイ アカエイ マンタ ジンベエザメ シュモクザメ ホオジロザメ イタチザメ ネコザメ ドチザメ ヒラメ カレイ シタビラメ アンコウ チョウチンアンコウ リュウグウノツカイ クラゲ ミズクラゲ アカクラゲ カツオノエボシ ヒトデ ウニ ナマコ イソギンチャク サンゴ タツノオトシゴ ヨウジウオ"],["動物（虫）","insect",1.1,"モンシロチョウ アゲハチョウ キアゲハ クロアゲハ アサギマダラ シジミチョウ セセリチョウ ガ カイコガ ミツバチ スズメバチ アシナガバチ クマバチ マルハナバチ トンボ アキアカネ シオカラトンボ オニヤンマ ギンヤンマ イトトンボ カマキリ オオカマキリ ハラビロカマキリ バッタ トノサマバッタ ショウリョウバッタ コオロギ スズムシ マツムシ キリギリス ウマオイ ホタル ゲンジボタル ヘイケボタル セミ アブラゼミ ミンミンゼミ ツクツクボウシ ヒグラシ クマゼミ ニイニイゼミ カメムシ アメンボ ミズスマシ ゲンゴロウ タガメ ミズカマキリ コオイムシ シロアリ ハエ 蚊 アブ ブヨ ヌカカ ゴキブリ シミ ダンゴムシ ワラジムシ ムカデ ゲジ ヤスデ サソリ ダニ"],["動物（両生類・爬虫類）","frog",1.2,"アマガエル トノサマガエル ウシガエル ヒキガエル アズマヒキガエル ニホンアマガエル モリアオガエル シュレーゲルアオガエル カジカガエル ツチガエル ヌマガエル ダルマガエル トウキョウダルマガエル ナゴヤダルマガエル オオサンショウウオ サンショウウオ イモリ アカハライモリ ウーパールーパー アホロートル"],["動物（両生類・爬虫類）","snake",1.4,"アオダイショウ シマヘビ ヤマカガシ マムシ ハブ ヒバカリ ジムグリ シロマダラ タカチホヘビ コブラ キングコブラ ボア ニシキヘビ アナコンダ ガラガラヘビ"],["動物（両生類・爬虫類）","turtle",1.3,"クサガメ イシガメ ミドリガメ スッポン ウミガメ アカウミガメ アオウミガメ タイマイ オサガメ リクガメ ゾウガメ ホシガメ ヘルマンリクガメ"],["動物（両生類・爬虫類）","dino",1.4,"ティラノサウルス トリケラトプス ステゴサウルス ブラキオサウルス プテラノドン ヴェロキラプトル スピノサウルス アンキロサウルス パラサウロロフス イグアノドン ディプロドクス アロサウルス カルノタウルス パキケファロサウルス プロトケラトプス マイアサウラ コエロフィシス デイノニクス オヴィラプトル テリジノサウルス トカゲ カナヘビ ニホントカゲ ヤモリ ニホンヤモリ ヒョウモントカゲモドキ カメレオン イグアナ グリーンイグアナ コモドドラゴン オオトカゲ アリゲーター クロコダイル ガビアル カイマン"],["植物","tree",0.8,"イチョウ ケヤキ クスノキ スギ ヒノキ マツ クロマツ アカマツ モミ トウヒ カラマツ シラカバ ブナ ナラ クヌギ コナラ シイ カシ タブノキ ヤマモモ モチノキ サカキ ヒサカキ ネズミモチ トウネズミモチ イヌツゲ ツゲ マサキ トベラ シャリンバイ ハマヒサカキ ヤブツバキ サザンカ ツバキ サルスベリ ハナミズキ ヤマボウシ コブシ モクレン ハクモクレン シモクレン タイサンボク ホオノキ カツラ ポプラ プラタナス ユリノキ トチノキ シナノキ ボダイジュ エノキ ムクノキ アキニレ ハルニレ ニレ ケンポナシ クルミ オニグルミ サワグルミ クリ コナラの木 ミズナラ カシワ アベマキ クヌギの木 シラカシ アラカシ ウバメガシ スダジイ ツブラジイ マテバシイ シリブカガシ イチイ カヤ イヌマキ ナギ コウヤマキ ヒバ アスナロ サワラ ネズコ クロベ"],["植物","flower",0.8,"アジサイ コスモス アサガオ ヒルガオ ユウガオ ヨルガオ フヨウ ムクゲ ハイビスカス ブーゲンビリア サルビア マリーゴールド ペチュニア パンジー ビオラ デイジー ガーベラ カーネーション キク コギク ノギク シオン ヨメナ ユウゼンギク クジャクアスター アスター ストック キンギョソウ デルフィニウム ルピナス ジギタリス ホリホック タチアオイ フウリンソウ カンパニュラ キキョウ リンドウ エゾリンドウ ハルリンドウ フデリンドウ コケリンドウ センブリ アケボノソウ ミツガシワ アサザ ガガブタ ヒツジグサ スイレン ハス オニバス パラグアイオニバス ミズバショウ ザゼンソウ スカンクキャベツ カラー アンスリウム スパティフィラム モンステラ ポトス フィロデンドロン シンゴニウム スキンダプサス エピプレムナム ヘデラ アイビー ワイヤープランツ シュガーバイン グリーンネックレス ピレア ペペロミア カラテア マランタ クテナンテ ストロマンテ ゴエッペルティア"],["植物","leaf",0.8,"モミジ カエデ イロハモミジ オオモミジ ヤマモミジ ハウチワカエデ イタヤカエデ ウリハダカエデ ウリカエデ コミネカエデ ヒナウチワカエデ メグスリノキ チドリノキ ミツデカエデ カジカエデ カラコギカエデ ハナノキ トネリコバノカエデ ネグンドカエデ ギンヨウカエデ"],["植物","mushroom",1.0,"シイタケ マイタケ エリンギ シメジ ブナシメジ ヒラタケ エノキタケ ナメコ マッシュルーム ポルチーニ トリュフ マツタケ ホンシメジ ハタケシメジ ムラサキシメジ コムラサキシメジ シロタモギタケ タモギタケ ヌメリスギタケ チャナメツムタケ クリタケ ナラタケ ユキノシタ"],["植物","grass",1.2,"ススキ オギ ヨシ アシ ガマ ヒメガマ コガマ ミクリ ナガエミクリ ヤマトミクリ オオミクリ ヒメミクリ タマミクリ アブラガヤ シカクイ ホタルイ マツバイ ハリイ ヌマハリイ クログワイ オオクログワイ シログワイ ミズガヤツリ カヤツリグサ ハマスゲ コゴメガヤツリ アゼガヤツリ タマガヤツリ"],["植物","cactus",0.8,"ウチワサボテン 柱サボテン 金鯱 エキノカクタス マミラリア ギムノカリキウム ロフォフォラ アストロフィツム ハオルチア エケベリア セダム グラプトベリア パキフィツム クラッスラ カランコエ アエオニウム コチレドン アドロミスクス"],["食べ物（和食）","sushi",1.4,"握り寿司 巻き寿司 ちらし寿司 いなり寿司 押し寿司 棒寿司 手巻き寿司 軍艦巻き 細巻き 太巻き 恵方巻き 鉄火巻き かっぱ巻き 納豆巻き サーモン寿司 マグロ寿司 エビ寿司 イカ寿司 タコ寿司 ウニ寿司 イクラ寿司 ホタテ寿司 アナゴ寿司 コハダ寿司 サバ寿司 アジ寿司 ハマチ寿司 タイ寿司 ヒラメ寿司 エンガワ寿司 トロ寿司 中トロ寿司 大トロ寿司 赤身寿司 白身寿司 光り物寿司 貝寿司 玉子寿司"],["食べ物（和食）","ramen",1.5,"醤油ラーメン 味噌ラーメン 塩ラーメン 豚骨ラーメン 家系ラーメン 二郎系ラーメン 担々麺 酸辣湯麺 五目そば ワンタン麺 チャーシュー麺 ねぎラーメン もやしラーメン コーンラーメン バターラーメン 辛味噌ラーメン 魚介ラーメン 鶏白湯ラーメン 塩バターラーメン 冷やし中華 つけ麺 油そば まぜそば 焼きそば ソース焼きそば 塩焼きそば 上海焼きそば あんかけ焼きそば 皿うどん チャンポン うどん かけうどん きつねうどん たぬきうどん 天ぷらうどん カレーうどん 鍋焼きうどん 釜揚げうどん ざるうどん ぶっかけうどん 肉うどん 月見うどん わかめうどん そば かけそば もりそば ざるそば 天ざる 鴨南蛮そば 月見そば たぬきそば きつねそば 山菜そば とろろそば 納豆そば おろしそば 冷やしたぬきそば"],["食べ物（和食）","onigiri",1.05,"梅おにぎり 鮭おにぎり ツナマヨおにぎり 明太子おにぎり 昆布おにぎり おかかおにぎり 高菜おにぎり たらこおにぎり いくらおにぎり すじこおにぎり 味噌おにぎり 焼きおにぎり 天むす おこわ 赤飯 栗ご飯 炊き込みご飯 混ぜご飯 ちらしご飯 ひじきご飯 わかめご飯 菜飯 じゃこ飯 しらす丼 親子丼 牛丼 豚丼 カツ丼 天丼 海鮮丼 マグロ丼 サーモン丼 うな丼 穴子丼 中華丼 天津飯 チャーハン ピラフ オムライス ドライカレー ビリヤニ パエリア リゾット"],["食べ物（洋食）","burger",1.4,"チーズバーガー ダブルバーガー ベーコンバーガー フィッシュバーガー チキンバーガー テリヤキバーガー アボカドバーガー マッシュルームバーガー BBQバーガー スパイシーバーガー サンドイッチ たまごサンド ハムサンド ツナサンド カツサンド フルーツサンド BLTサンド クラブハウスサンド ホットドッグ コーンドッグ アメリカンドッグ ピザトースト フレンチトースト ホットケーキ パンケーキ ワッフル クレープ ガレット タコス ブリトー ケサディーヤ ナチョス ホットサンド"],["食べ物（洋食）","pizza",1.0,"マルゲリータピザ ペパロニピザ シーフードピザ テリヤキピザ BBQピザ ベジタブルピザ クアトロフォルマッジ マリナーラピザ ナポリピザ シカゴピザ デトロイトピザ ハワイアンピザ ミックスピザ コーンピザ ツナピザ ベーコンピザ ソーセージピザ マッシュルームピザ オニオンピザ ピーマンピザ"],["食べ物（洋食）","cake",1.2,"ショートケーキ チョコレートケーキ チーズケーキ ベイクドチーズケーキ レアチーズケーキ スフレチーズケーキ モンブラン ティラミス ミルクレープ ロールケーキ シフォンケーキ パウンドケーキ バターケーキ フルーツタルト レモンタルト チョコタルト アップルパイ チェリーパイ パンプキンパイ スイートポテトパイ ミートパイ キッシュ ロレーヌキッシュ ほうれん草キッシュ サーモンキッシュ"],["食べ物（スイーツ）","icecream",0.75,"バニラアイス チョコアイス 抹茶アイス ストロベリーアイス マンゴーアイス レモンシャーベット オレンジシャーベット メロンシャーベット ソフトクリーム バニラソフト チョコソフト 抹茶ソフト ミックスソフト かき氷 いちごかき氷 メロンかき氷 ブルーハワイかき氷 レモンかき氷 抹茶かき氷 宇治金時 しろくまかき氷"],["食べ物（スイーツ）","donut",1.0,"チョコドーナツ ストロベリードーナツ 抹茶ドーナツ ポンデリング オールドファッション フレンチクルーラー エンゼルクリーム カスタードドーナツ あんドーナツ きなこドーナツ シュガードーナツ グレーズドーナツ"],["食べ物（スイーツ）","cookie",1.0,"チョコチップクッキー バタークッキー 抹茶クッキー ココアクッキー アーモンドクッキー オートミールクッキー ジンジャークッキー シュガークッキー スノーボールクッキー フロランタン マカロン フィナンシェ マドレーヌ カヌレ エクレア シュークリーム クリームパフ プロフィットロール パリブレスト サントノーレ ミルフィーユ ナポレオンパイ"],["食べ物（スイーツ）","pudding",1.2,"カスタードプリン 抹茶プリン チョコプリン いちごプリン マンゴープリン 杏仁豆腐 豆腐プリン かぼちゃプリン さつまいもプリン 黒ごまプリン ほうじ茶プリン コーヒープリン ミルクプリン"],["食べ物（和菓子）","bread",1.3,"大福 いちご大福 豆大福 草大福 塩大福 よもぎ大福 桜餅 柏餅 ちまき 団子 みたらし団子 三色団子 草団子 ごま団子 きなこ団子 あんこ団子 羊羹 水羊羹 煉羊羹 栗羊羹 抹茶羊羹 どら焼き 今川焼き 大判焼き 回転焼き たい焼き 人形焼き もなか きんつば ういろう かるかん 蒸しパン あんぱん クリームパン メロンパン チョココロネ カレーパン 焼きそばパン コロッケパン ハムカツパン たまごパン ツナパン コーンパン ベーコンエピ デニッシュ シナモンロール レーズンパン くるみパン チーズパン ガーリックトースト バタートースト ジャムトースト ハニートースト あんバタートースト"],["食べ物（飲み物）","cup",0.9,"コーヒー カフェラテ カプチーノ エスプレッソ アメリカーノ カフェモカ キャラメルラテ 抹茶ラテ ほうじ茶ラテ 紅茶 ミルクティー レモンティー アップルティー ハーブティー カモミールティー ルイボスティー 緑茶 ほうじ茶 玄米茶 麦茶 ウーロン茶 ジャスミン茶 プーアル茶 ココア ホットチョコレート ミルク 豆乳 アーモンドミルク オーツミルク オレンジジュース りんごジュース ぶどうジュース パイナップルジュース マンゴージュース トマトジュース 野菜ジュース レモネード ソーダ コーラ サイダー ジンジャーエール メロンソーダ クリームソーダ コーヒーフロート レモンスカッシュ カルピス ラッシー スムージー バナナスムージー ベリースムージー グリーンスムージー"],["食べ物（野菜・果物）","fruit",1.0,"キウイ マンゴー パパイヤ ドリアン ライチ ランブータン マンゴスチン ドラゴンフルーツ パッションフルーツ アボカド グレープフルーツ ライム すだち かぼす ゆず だいだい ぽんかん デコポン はっさく いよかん きんかん びわ かき あんず すもも プラム ネクタリン ブルーベリー ラズベリー ブラックベリー クランベリー カシス グーズベリー いちじく ざくろ かりん マルメロ なつめ くこの実 さんざし ぐみ やまもも あけび むべ さるなし こくわ またたび"],["食べ物（野菜・果物）","carrot",0.55,"大根 かぶ ごぼう れんこん たけのこ さつまいも じゃがいも 里芋 長芋 山芋 自然薯 菊芋 こんにゃく芋 しょうが にんにく らっきょう エシャレット わけぎ あさつき にら ねぎ 長ねぎ 青ねぎ 玉ねぎ 赤玉ねぎ 紫玉ねぎ 新玉ねぎ"],["食べ物（野菜・果物）","corn",0.6,"ズッキーニ オクラ アスパラガス セロリ パセリ バジル ミント ローズマリー タイム オレガノ パクチー しそ 青じそ 赤じそ みょうが さんしょう わさび からし"],["道具","umbrella",1.4,"日傘 雨傘 折りたたみ傘 長傘 ビニール傘 和傘 番傘 蛇の目傘 パラソル ビーチパラソル"],["道具","hat",1.6,"麦わら帽子 ニット帽 ベレー帽 ハンチング キャスケット 中折れ帽 シルクハット 山高帽 トップハット カウボーイハット サファリハット バケットハット サンバイザー ヘルメット 自転車ヘルメット バイクヘルメット 工事用ヘルメット 野球帽 テニス帽 ゴルフ帽 釣り帽 登山帽 防寒帽 耳当て帽子 フライトキャップ"],["道具","shoe",1.7,"革靴 ローファー スリッポン サンダル ビーチサンダル スポーツサンダル パンプス ハイヒール バレエシューズ 上履き スリッパ ルームシューズ 下駄 草履 雪駄 わらじ 足袋 靴下 ハイソックス くるぶしソックス 五本指ソックス タイツ レギンス スパッツ"],["道具","bag",1.1,"トートバッグ ショルダーバッグ ハンドバッグ クラッチバッグ ボストンバッグ キャリーケース スーツケース リュックサック デイパック ウエストポーチ サコッシュ エコバッグ レジ袋 紙袋 布袋 巾着袋 風呂敷 ランドセル 学生かばん ブリーフケース アタッシュケース 工具箱 裁縫箱 救急箱 薬箱 お弁当箱 重箱 弁当袋 水筒ケース"],["道具","clock",1.0,"掛け時計 置き時計 柱時計 鳩時計 砂時計 日時計 ストップウォッチ 腕時計 懐中時計 スマートウォッチ キッチンタイマー"],["文房具","pencil",0.35,"シャープペンシル 色鉛筆 クレヨン クレパス マーカー 蛍光ペン ボールペン 万年筆 筆ペン サインペン フェルトペン 水性ペン 油性ペン ジェルペン ローラーボールペン ガラスペン つけペン 筆 書道筆 絵筆 水彩筆 アクリル筆 油絵筆 パレットナイフ"],["文房具","book",0.85,"教科書 参考書 辞書 国語辞典 英和辞典 和英辞典 漢和辞典 百科事典 図鑑 動物図鑑 植物図鑑 昆虫図鑑 魚図鑑 鳥図鑑 星図鑑 地図帳 旅行ガイド 料理本 レシピ本 絵本 漫画 雑誌 新聞 チラシ ポスター カレンダー 手帳 日記帳 スケッチブック 画用紙 折り紙 千代紙 和紙"],["文房具","scissors",0.7,"裁ちばさみ 園芸ばさみ 剪定ばさみ キッチンバサミ 鼻毛切りばさみ 爪切り ピンセット 毛抜き カッター ナイフ 包丁 三徳包丁 牛刀 ペティナイフ パン切り包丁 刺身包丁 出刃包丁 菜切り包丁 中華包丁 皮むき器 スライサー おろし金 泡立て器 菜箸 トング フライ返し お玉 しゃもじ 計量スプーン 計量カップ"],["家電","tv",1.5,"液晶テレビ 有機ELテレビ プラズマテレビ ブラウン管テレビ プロジェクター スクリーン モニター ゲーミングモニター タブレット ノートパソコン デスクトップパソコン 一体型パソコン ミニパソコン サーバー ルーター モデム スイッチ プリンター スキャナー 複合機 コピー機 ファックス 電話機 子機 インターホン ドアホン 防犯カメラ 見守りカメラ ペットカメラ ドライブレコーダー アクションカメラ 360度カメラ VRゴーグル ARグラス スマートグラス ワイヤレスイヤホン ヘッドホン スピーカー スマートスピーカー サウンドバー ウーファー アンプ レコードプレーヤー CDプレーヤー ラジオ ポータブルラジオ 防災ラジオ"],["家電","fridge",0.6,"冷凍庫 ワインセラー 冷蔵ショーケース 自動販売機 券売機 ATM レジスター POSレジ ハンディターミナル バーコードリーダー QRコードリーダー ICカードリーダー"],["家電","washer",0.85,"ドラム式洗濯機 縦型洗濯機 二槽式洗濯機 衣類乾燥機 食器洗い乾燥機 食洗機 乾燥機 布団乾燥機 靴乾燥機 除湿機 加湿器 空気清浄機 エアコン サーキュレーター ヒーター ファンヒーター オイルヒーター パネルヒーター こたつ 電気毛布 ホットカーペット 床暖房 給湯器 ボイラー"],["家電","pot",1.3,"炊飯器 電子レンジ オーブンレンジ トースター オーブントースター ホットプレート たこ焼き器 お好み焼き器 ワッフルメーカー サンドメーカー コーヒーメーカー エスプレッソマシン ミキサー ブレンダー フードプロセッサー ジューサー 電気ケトル ポット ジャーポット 圧力鍋 電気圧力鍋 スロークッカー ヨーグルトメーカー ホームベーカリー 製麺機 もちつき機 精米機"],["家具","chair",0.85,"ダイニングチェア オフィスチェア ゲーミングチェア 座椅子 座布団 クッション 抱き枕 枕 まくら 掛け布団 敷き布団 毛布 タオルケット ベッドカバー シーツ マットレス すのこベッド ロフトベッド 二段ベッド ソファベッド リクライニングチェア ロッキングチェア ハンモック ブランコ ベンチ スツール オットマン フットレスト"],["家具","desk",1.6,"ダイニングテーブル ローテーブル コーヒーテーブル サイドテーブル 勉強机 学習机 パソコンデスク スタンディングデスク 折りたたみテーブル アウトドアテーブル ピクニックテーブル 作業台 ワークベンチ 実験台 調理台 キッチンカウンター バーカウンター 受付カウンター"],["家具","bed",1.9,"シングルベッド セミダブルベッド ダブルベッド クイーンベッド キングベッド ベビーベッド 介護ベッド 電動ベッド 折りたたみベッド エアーベッド ソファ 2人掛けソファ 3人掛けソファ L字ソファ カウチソファ リクライニングソファ"],["家具","lamp",0.8,"デスクライト スタンドライト フロアライト ペンダントライト シーリングライト ダウンライト スポットライト ブラケットライト テーブルランプ ベッドサイドランプ ナイトライト センサーライト 懐中電灯 ヘッドライト ランタン LEDランタン オイルランタン ガスランタン キャンドル ろうそく アロマキャンドル"],["建物・場所","house",1.15,"一戸建て 二世帯住宅 平屋 ログハウス ツリーハウス ドームハウス コンテナハウス トレーラーハウス キャンピングトレーラー 移動住宅 仮設住宅 集合住宅 マンション アパート コーポ ハイツ メゾネット ロフト付きアパート シェアハウス ゲストハウス 民宿 旅館 ホテル リゾートホテル ビジネスホテル カプセルホテル ラブホテル モーテル ペンション コテージ バンガロー 山小屋 海の家 温泉旅館 料亭 割烹 居酒屋 バー カフェ 喫茶店 レストラン ファミリーレストラン 回転寿司 ラーメン店 うどん店 そば店 そば屋 パン屋 ケーキ屋 和菓子屋 酒屋 米屋 八百屋 魚屋 肉屋 豆腐屋 花屋 本屋 文房具屋 薬局 ドラッグストア コンビニ スーパーマーケット デパート ショッピングモール アウトレットモール ホームセンター 家具店 家電量販店 スポーツ用品店 釣具店 楽器店 おもちゃ屋 模型店"],["建物・場所","building",0.7,"市役所 区役所 町役場 村役場 県庁 都庁 道庁 府庁 警察署 交番 消防署 郵便局 銀行 信用金庫 証券会社 保険会社 クリニック 歯科医院 眼科 耳鼻科 皮膚科 小児科 内科 外科 整形外科 精神科 産婦人科 泌尿器科 脳神経外科 心臓外科 呼吸器科 消化器科 循環器科 神経内科 リハビリテーション科 放射線科 麻酔科 救急科"],["建物・場所","castle",1.1,"天守閣 櫓 堀 石垣 城壁 要塞 砦 関所 宿場町 城下町 武家屋敷 町家 長屋 蔵 土蔵 米蔵 酒蔵 味噌蔵 醤油蔵"],["建物・場所","tower",0.6,"東京タワー スカイツリー エッフェル塔 ピサの斜塔 時計台 鐘楼 五重塔 三重塔 多宝塔 宝塔 石塔 墓石 慰霊碑 記念碑 銅像 石像 木像 仏像 観音像 地蔵像 狛犬"],["建物・場所","bridge",2.2,"吊り橋 斜張橋 アーチ橋 トラス橋 桁橋 ラーメン橋 浮き橋 沈下橋 木橋 石橋 太鼓橋 反り橋 平橋 歩道橋 陸橋 高架橋 水道橋 aqueduct"],["自然","mountain",1.5,"富士山 高山 低山 丘陵 丘 台地 高原 盆地 谷 峡谷 渓谷 湖 沼 池 貯水池 ダム湖 河川 川 小川 沢 泉 温泉 源泉 間欠泉 噴泉 洞窟 鍾乳洞 風穴 氷穴 溶岩洞 海岸 砂浜 岩礁 岬 半島 離島 無人島 火山島 サンゴ礁 環礁"],["自然","cloud",1.6,"積雲 積乱雲 層雲 層積雲 高積雲 高層雲 巻雲 巻積雲 巻層雲 乱層雲 尾流雲 乳房雲 レンズ雲 笠雲 吊るし雲 飛行機雲 航跡雲"],["自然","wave",1.6,"高波 津波 潮流 海流 黒潮 親潮 リマン海流 対馬海流 黄海暖流 北赤道海流 南赤道海流 赤道反流 ペルー海流 カリフォルニア海流 カナリア海流 ベンゲラ海流 西オーストラリア海流 東オーストラリア海流 ブラジル海流 フォークランド海流 メキシコ湾流 北大西洋海流 ラブラドル海流 東グリーンランド海流 ノルウェー海流"],["宇宙","planet",1.2,"水星 金星 地球 火星 木星 天王星 海王星 冥王星 準惑星 小惑星 流星 流星群 満月 新月 三日月 半月 上弦の月 下弦の月 皆既月食 部分月食 皆既日食 部分日食 金環日食"],["宇宙","star",1.0,"赤色巨星 白色矮星 中性子星 ブラックホール 超新星 変光星 連星 三重星 星団 散開星団 球状星団 銀河 渦巻銀河 楕円銀河 不規則銀河 天の川 アンドロメダ銀河 マゼラン雲 星雲 散光星雲 惑星状星雲 超新星残骸"],["楽器","guitar",0.65,"アコースティックギター エレキギター クラシックギター フラメンコギター 12弦ギター ベース エレキベース ウッドベース コントラバス チェロ フィドル マンドリン ウクレレ バンジョー 三味線 津軽三味線 琵琶 薩摩琵琶 筑前琵琶 琴 箏 十七弦箏 十三弦箏 一弦琴 二弦琴 胡弓 二胡 馬頭琴 モリンホール"],["楽器","piano",1.5,"グランドピアノ アップライトピアノ 電子ピアノ キーボード シンセサイザー オルガン パイプオルガン リードオルガン ハモンドオルガン アコーディオン バンドネオン コンサーティーナ ハーモニカ ブルースハープ クロマチックハーモニカ 複音ハーモニカ"],["楽器","trumpet",1.9,"コルネット フリューゲルホルン ホルン フレンチホルン トロンボーン バストロンボーン ユーフォニアム チューバ スーザフォン サクソフォーン アルトサックス テナーサックス ソプラノサックス バリトンサックス クラリネット バスクラリネット オーボエ イングリッシュホルン ファゴット コントラファゴット ピッコロ アルトフルート バスフルート リコーダー ソプラノリコーダー アルトリコーダー テナーリコーダー バスリコーダー 篠笛 能管 龍笛 高麗笛 神楽笛 尺八 一節切 篳篥 笙 ひちりき"],["楽器","drum",1.2,"スネアドラム バスドラム タムタム フロアタム ハイハット シンバル クラッシュシンバル ライドシンバル チャイナシンバル スプラッシュシンバル 和太鼓 長胴太鼓 桶胴太鼓 締太鼓 平太鼓 団扇太鼓 小鼓 大鼓 銅鑼 鉦鼓 拍子木 木魚 神楽鈴 駅鈴 巫女鈴"],["スポーツ","ball",1.0,"フットサルボール ビーチサッカーボール バレーボール ビーチバレーボール ソフトバレーボール 3x3ボール ハンドボール ドッジボール ラグビーボール アメリカンフットボール オージーフットボール ゲーリックフットボール テニスボール ソフトテニスボール 卓球ボール ピンポン玉 バドミントンシャトル ゴルフボール ソフトボール ティーボール ボウリングボール ビリヤードボール スヌーカーボール ペタンクボール ボッチャボール ゲートボール クロッケーボール"],["スポーツ","racket",0.6,"ソフトテニスラケット バドミントンラケット 卓球ラケット スカッシュラケット ラケットボールラケット パデルラケット ビーチテニスラケット"],["スポーツ","bat",0.4,"野球バット 金属バット 木製バット ソフトボールバット クリケットバット ラクロススティック ホッケースティック アイスホッケースティック フィールドホッケースティック ゴルフクラブ ドライバー フェアウェイウッド ユーティリティ アイアン ウェッジ パター"],["スポーツ","glove",0.9,"野球グローブ ソフトボールグローブ ボクシンググローブ MMAグローブ 空手グローブ 剣道小手 弓道かけ アーチェリーグローブ ゴルフグローブ サイクリンググローブ スキーグローブ スノーボードグローブ 登山グローブ 作業用手袋 軍手 ゴム手袋 ビニール手袋"],["衣服","hat",1.6,"Tシャツ ポロシャツ ワイシャツ ブラウス セーター カーディガン パーカー スウェット トレーナー ジャケット ブレザー スーツ ベスト コート トレンチコート ダウンコート ダウンジャケット マウンテンパーカー レインコート ポンチョ ケープ マント 着物 浴衣 甚平 作務衣 袴 羽織 帯 帯締め 帯揚げ"],["衣服","shoe",1.7,"ジーンズ チノパン スラックス ショートパンツ ハーフパンツ スカート ミニスカート ロングスカート プリーツスカート タイトスカート フレアスカート ワンピース ドレス イブニングドレス ウェディングドレス チャイナドレス サリー アオザイ チマチョゴリ バティック"],["職業キャラ","robot",0.9,"医者 看護師 薬剤師 歯科医 獣医 教師 保育士 介護士 理学療法士 作業療法士 言語聴覚士 臨床検査技師 放射線技師 臨床工学技士 救急救命士 消防士 警察官 自衛官 海上保安官 刑務官 入国審査官 税関職員 郵便配達員 宅配便配達員 新聞配達員 牛乳配達員 料理人 シェフ パティシエ パン職人 寿司職人 そば職人 ラーメン職人 バーテンダー ソムリエ バリスタ ウェイター ウェイトレス ホテルマン コンシェルジュ ベルボーイ ドアマン 清掃員 警備員 交通誘導員 工事作業員 大工 左官 電気工事士 配管工 溶接工 旋盤工 フライス工 機械工 自動車整備士 航空整備士 船舶整備士 鉄道運転士 バス運転手 タクシー運転手 トラック運転手 パイロット 客室乗務員 管制官 船長 航海士 機関士 漁師 農家 酪農家 養鶏家 養蜂家 林業家 猟師"],["妖怪・神話","ghost",0.9,"河童 天狗 雪女 ろくろ首 一反木綿 ぬりかべ べとべとさん あかなめ ぬっぺふほふ 一つ目小僧 三つ目小僧 からかさ小僧 提灯お化け 座敷童子 ざしきわらし こだま 木霊 山姥 やまんば 鬼 赤鬼 青鬼 緑鬼 黄鬼 黒鬼 白鬼 雷神 風神 龍神 水神 山神 田神 竈神 恵比寿 大黒天 毘沙門天 弁財天 福禄寿 寿老人 布袋尊 七福神 稲荷神 狐 霊狐 白狐 九尾の狐 玉藻前 葛の葉 信太森の狐"],["妖怪・神話","angel",1.0,"大天使 ミカエル ガブリエル ラファエル ウリエル 智天使 熾天使 座天使 主天使 力天使 能天使 権天使 守護天使 堕天使 ルシファー サタン ベルゼブブ アスモデウス レヴィアタン マモン ベルフェゴール"],["妖怪・神話","dino",1.4,"ワイバーン ヒドラ キメラ スフィンクス グリフォン ペガサス ユニコーン ケンタウロス ミノタウロス サテュロス ファウヌス メデューサ ゴルゴン セイレーン ハーピー ケルベロス オルトロス ネメアの獅子 エリュマントスの猪 ステュムパリデスの鳥 クレタの牡牛 ディオメデスの馬 ヒッポリュテの帯 ゲリュオンの牛 ヘスペリデスの林檎"],["記号・部品","star",1.0,"五芒星 六芒星 七芒星 八芒星 九芒星 十芒星 十一芒星 十二芒星 ダビデの星 ソロモンの星 ベツレヘムの星 北極星 北斗七星 カシオペア座 オリオン座 さそり座 いて座 やぎ座 みずがめ座 うお座 おひつじ座 おうし座 ふたご座 かに座 しし座 おとめ座 てんびん座 へびつかい座"],["記号・部品","heart",1.05,"赤いハート 青いハート 緑のハート 黄色いハート 紫のハート 黒いハート 白いハート 茶色いハート オレンジのハート ピンクのハート 金のハート 銀のハート 虹色ハート"],["記号・部品","arrow",1.7,"上矢印 下矢印 左矢印 右矢印 右上矢印 左上矢印 右下矢印 左下矢印 両方向矢印 上下矢印 左右矢印 斜め矢印 曲線矢印 円形矢印 リサイクルマーク"],["記号・部品","gear",1.0,"平歯車 はすば歯車 かさ歯車 ウォームギア ラックピニオン 遊星歯車 差動歯車 変速機 トランスミッション クラッチ ブレーキ ディスクブレーキ ドラムブレーキ サスペンション ショックアブソーバー コイルスプリング リーフスプリング トーションバー スタビライザー"],["記号・部品","tire",1.0,"スタッドレスタイヤ 夏タイヤ オールシーズンタイヤ ランフラットタイヤ スペアタイヤ テンパータイヤ 自転車タイヤ バイクタイヤ トラックタイヤ バスタイヤ 航空機タイヤ"],["日用品","cup",0.9,"電動歯ブラシ 歯磨き粉 マウスウォッシュ デンタルフロス 歯間ブラシ 舌ブラシ シャンプー リンス トリートメント ボディソープ 石鹸 ハンドソープ 洗顔料 化粧水 乳液 美容液 クリーム 日焼け止め ファンデーション 口紅 リップクリーム アイシャドウ マスカラ アイライナー チーク ハイライター コンシーラー パウダー クレンジング メイク落とし コットン 綿棒 ティッシュ トイレットペーパー キッチンペーパー ウェットティッシュ 除菌シート マスク 不織布マスク 布マスク ウレタンマスク フェイスシールド ゴーグル"],["日用品","bag",1.1,"タオル バスタオル フェイスタオル ハンドタオル ハンカチ バンダナ スカーフ ストール マフラー 耳当て ネックウォーマー 腹巻き レッグウォーマー アームカバー 雨具 レインブーツ"]];
(function(){var idx=0;EXTRA_GROUPS.forEach(function(gr){
  gr[3].split(' ').forEach(function(label){
    idx++;
    CATS.push(['x'+idx,label,gr[0],gr[1],
      +(gr[2]*(0.95+((idx*37)%11)/100)).toFixed(3),
      {hue:(idx*47)%360,emblem:idx%12,emblemN:1+(idx%5)}]);
  });
});})();

/* ---------- テンプレート描画（パラメトリック・個体差付き） ---------- */
function n1(v){return (+v).toFixed(1);}
function buildSVG(cat,f,baseColor,seed,strokes){
  var rnd=mulberry32(seed);
  function range(a,b){return a+rnd()*(b-a);}
  function pick(a){return a[Math.floor(rnd()*a.length)];}
  function chance(p){return rnd()<p;}
  var base=hexToHsl(baseColor||'#e4572e');
  var hue=base[0]+pick([0,0,0,25,-25,50,-50,110,180])+((cat[5]&&cat[5].hue)||0);
  var sat=range(62,90);
  var c={main:hsl(hue,sat,range(50,62)),sub:hsl(hue+pick([35,-35,120,180]),sat,range(52,66)),
    acc:hsl(hue+pick([60,-60,150,210]),Math.min(95,sat+8),range(55,70)),
    dark:'#173f5f',light:hsl(hue,65,90),white:'#ffffff',pink:'#e5488c'};
  /* ユーザーの線の縦横比を35%混ぜる＝同じカテゴリでも体型が違う */
  var aspect=clamp(Math.exp(Math.log(cat[4])*.65+Math.log(clamp(f.aspect,.25,4))*.35),.3,3.2);
  var W=300,H=190,maxW=238,maxH=138;
  var bw,bh;
  if(maxW/maxH>aspect){bh=maxH;bw=bh*aspect;}else{bw=maxW;bh=bw/aspect;}
  bw*=range(.94,1.02);bh*=range(.94,1.02);
  var x=(W-bw)/2,y=(H-bh)/2+4,cx=W/2,cy=y+bh/2;
  var tilt=clamp(f.tilt,-12,12)*.7+range(-2.5,2.5);
  var pr=cat[5]||{};
  var g={x:x,y:y,w:bw,h:bh,cx:cx,cy:cy,c:c,pr:pr,rnd:rnd,range:range,pick:pick,chance:chance,f:f,cat:cat};
  /* プリミティブ */
  g.E=function(ex,ey,rx,ry,fill,extra){return '<ellipse cx="'+n1(ex)+'" cy="'+n1(ey)+'" rx="'+n1(rx)+'" ry="'+n1(ry)+'" fill="'+fill+'" stroke="'+c.dark+'" stroke-width="3.5" '+(extra||'')+'/>';};
  g.C=function(ex,ey,r,fill,extra){return g.E(ex,ey,r,r,fill,extra);};
  g.R=function(rx,ry,rw,rh,fill,rad,extra){return '<rect x="'+n1(rx)+'" y="'+n1(ry)+'" width="'+n1(rw)+'" height="'+n1(rh)+'" rx="'+n1(rad==null?8:rad)+'" fill="'+fill+'" stroke="'+c.dark+'" stroke-width="3.5" '+(extra||'')+'/>';};
  g.P=function(d,fill,extra){return '<path d="'+d+'" fill="'+(fill||'none')+'" stroke="'+c.dark+'" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" '+(extra||'')+'/>';};
  g.L=function(x1,y1,x2,y2,col,wd){return '<path d="M'+n1(x1)+' '+n1(y1)+' L'+n1(x2)+' '+n1(y2)+'" stroke="'+(col||c.dark)+'" stroke-width="'+(wd||4)+'" stroke-linecap="round" fill="none"/>';};
  g.face=function(fx,fy,s,opts){
    opts=opts||{};var er=Math.max(4.5,s*.09),gap=er*2.5,out='';
    var eyes=opts.eyes||2;
    for(var i=0;i<eyes;i++){
      var ex=fx+(i-(eyes-1)/2)*gap;
      out+='<circle cx="'+n1(ex)+'" cy="'+n1(fy)+'" r="'+n1(er)+'" fill="#fff" stroke="'+c.dark+'" stroke-width="2.5"/>';
      out+='<circle cx="'+n1(ex+er*.25)+'" cy="'+n1(fy)+'" r="'+n1(er*.45)+'" fill="'+c.dark+'"/>';
    }
    var my=fy+er*2.1,mw=s*.16;
    var mouth=opts.mouth||pick(['smile','smile','open','cat','flat']);
    if(mouth==='open')out+='<ellipse cx="'+n1(fx)+'" cy="'+n1(my+3)+'" rx="'+n1(mw*.55)+'" ry="'+n1(mw*.7)+'" fill="'+c.dark+'"/><ellipse cx="'+n1(fx)+'" cy="'+n1(my+mw*.55)+'" rx="'+n1(mw*.3)+'" ry="'+n1(mw*.25)+'" fill="'+c.pink+'"/>';
    else if(mouth==='cat')out+=g.P('M'+n1(fx-mw)+' '+n1(my)+' Q'+n1(fx-mw*.5)+' '+n1(my+mw*.6)+' '+n1(fx)+' '+n1(my)+' Q'+n1(fx+mw*.5)+' '+n1(my+mw*.6)+' '+n1(fx+mw)+' '+n1(my));
    else if(mouth==='flat')out+=g.L(fx-mw*.8,my,fx+mw*.8,my,c.dark,3.5);
    else out+=g.P('M'+n1(fx-mw)+' '+n1(my)+' Q'+n1(fx)+' '+n1(my+mw*.9)+' '+n1(fx+mw)+' '+n1(my));
    if(chance(.7)){
      out+='<circle cx="'+n1(fx-gap-er)+'" cy="'+n1(fy+er*1.6)+'" r="'+n1(er*.85)+'" fill="'+c.pink+'" opacity=".45"/>';
      out+='<circle cx="'+n1(fx+gap+er)+'" cy="'+n1(fy+er*1.6)+'" r="'+n1(er*.85)+'" fill="'+c.pink+'" opacity=".45"/>';
    }
    return out;
  };
  g.wheel=function(wx,wy,r){
    var spokes=pick([3,4,5,6]),s='<g class="kl-spin"><circle cx="'+n1(wx)+'" cy="'+n1(wy)+'" r="'+n1(r)+'" fill="'+c.dark+'"/><circle cx="'+n1(wx)+'" cy="'+n1(wy)+'" r="'+n1(r*.52)+'" fill="#fff"/>';
    for(var i=0;i<spokes;i++){var a=i/spokes*Math.PI*2;s+=g.L(wx,wy,wx+Math.cos(a)*r*.5,wy+Math.sin(a)*r*.5,c.acc,3);}
    return s+'<circle cx="'+n1(wx)+'" cy="'+n1(wy)+'" r="'+n1(r*.18)+'" fill="'+c.acc+'"/></g>';
  };
  g.star=function(sx,sy,r,fill,points){
    points=points||5;var d='';
    for(var i=0;i<points*2;i++){
      var a=-Math.PI/2+i*Math.PI/points,rr=i%2?r*.48:r;
      d+=(i?'L':'M')+n1(sx+Math.cos(a)*rr)+' '+n1(sy+Math.sin(a)*rr);
    }
    return g.P(d+'Z',fill||c.acc);
  };
  g.heart=function(hx,hy,s,fill){
    return g.P('M'+n1(hx)+' '+n1(hy+s*.75)+' C'+n1(hx-s*1.15)+' '+n1(hy)+','+n1(hx-s*.62)+' '+n1(hy-s*.85)+','+n1(hx)+' '+n1(hy-s*.28)+
      ' C'+n1(hx+s*.62)+' '+n1(hy-s*.85)+','+n1(hx+s*1.15)+' '+n1(hy)+','+n1(hx)+' '+n1(hy+s*.75)+'Z',fill||c.pink);
  };
  g.pattern=function(px,py,pw,ph){
    var kind=pick(['dots','stripes','stars','none','dots']);
    var out='';
    if(kind==='dots')for(var i=0;i<7;i++)out+='<circle cx="'+n1(px+range(.12,.88)*pw)+'" cy="'+n1(py+range(.15,.85)*ph)+'" r="'+n1(range(3,7))+'" fill="'+c.acc+'" opacity=".5"/>';
    else if(kind==='stripes')for(var j=0;j<4;j++){var sx=px+pw*(.18+.2*j);out+='<path d="M'+n1(sx)+' '+n1(py+ph*.12)+' L'+n1(sx-pw*.06)+' '+n1(py+ph*.88)+'" stroke="'+c.acc+'" stroke-width="'+n1(range(4,8))+'" opacity=".45" stroke-linecap="round"/>';}
    else if(kind==='stars')for(var k=0;k<4;k++)out+=g.star(px+range(.15,.85)*pw,py+range(.2,.8)*ph,range(5,9),c.acc);
    return out;
  };
  g.accessory=function(ax,ay,s){
    var kind=pick(['bow','star','flower','none','none','heart']);
    if(kind==='bow')return g.P('M'+n1(ax)+' '+n1(ay)+' L'+n1(ax-s)+' '+n1(ay-s*.6)+' L'+n1(ax-s)+' '+n1(ay+s*.6)+'Z',c.pink)+
      g.P('M'+n1(ax)+' '+n1(ay)+' L'+n1(ax+s)+' '+n1(ay-s*.6)+' L'+n1(ax+s)+' '+n1(ay+s*.6)+'Z',c.pink)+g.C(ax,ay,s*.32,c.acc);
    if(kind==='star')return g.star(ax,ay,s,c.acc);
    if(kind==='heart')return g.heart(ax,ay,s*.8,c.pink);
    if(kind==='flower'){
      var out='';for(var i=0;i<5;i++){var a=i/5*Math.PI*2;out+=g.C(ax+Math.cos(a)*s*.62,ay+Math.sin(a)*s*.62,s*.5,c.pink);}
      return out+g.C(ax,ay,s*.42,'#f4c542');
    }
    return '';
  };
  var inner=(BUILDERS[cat[3]]||BUILDERS._generic)(g);
  /* ユーザーの線そのものを模様として重ねる＝指紋。同じカテゴリでも必ず違う */
  var fingerprint='';
  if(strokes&&strokes.length){
    var sc=Math.min(bw*.92/Math.max(.01,f.w),bh*.92/Math.max(.01,f.h));
    var ox=cx-f.w*sc/2,oy=cy-f.h*sc/2;
    fingerprint=strokes.map(function(s){
      if(s.pts.length<2)return '';
      var d='M'+s.pts.map(function(p){return n1(ox+(p.x-f.minX)*sc)+' '+n1(oy+(p.y-f.minY)*sc);}).join(' L');
      return '<path d="'+d+'" fill="none" stroke="'+(chance(.5)?'#ffffff':c.dark)+'" stroke-width="'+n1(range(2.2,3.6))+'" stroke-linecap="round" stroke-linejoin="round" opacity="'+range(.16,.3).toFixed(2)+'"/>';
    }).join('');
  }

  /* カテゴリ固有エンブレム（色相と合わせて見た目を区別） */
  var emblem='';
  if(pr.emblem!=null){
    var ex2=W-34,ey2=H-30,er2=17,ec=c.main,ed=c.dark;
    emblem='<circle cx="'+ex2+'" cy="'+ey2+'" r="'+er2+'" fill="#ffffff" stroke="'+ed+'" stroke-width="3"/>';
    var t=pr.emblem%12,nn=pr.emblemN||3;
    if(t===0)emblem+=g.star(ex2,ey2,11,ec);
    else if(t===1)emblem+=g.heart(ex2,ey2-1,10,ec);
    else if(t===2)emblem+=g.P('M'+(ex2+3)+' '+(ey2-12)+' L'+(ex2-7)+' '+(ey2+2)+' L'+(ex2-1)+' '+(ey2+2)+' L'+(ex2-3)+' '+(ey2+12)+' L'+(ex2+7)+' '+(ey2-2)+' L'+(ex2+1)+' '+(ey2-2)+'Z','#f4c542');
    else if(t===3)emblem+=g.P('M'+(ex2-3)+' '+(ey2-11)+' h6 v8 h8 v6 h-8 v8 h-6 v-8 h-8 v-6 h8Z',ec);
    else if(t===4)emblem+='<circle cx="'+ex2+'" cy="'+ey2+'" r="9" fill="none" stroke="'+ec+'" stroke-width="5"/>';
    else if(t===5)emblem+=g.P('M'+ex2+' '+(ey2-12)+' L'+(ex2+11)+' '+(ey2+9)+' L'+(ex2-11)+' '+(ey2+9)+'Z',ec);
    else if(t===6)emblem+=g.P('M'+ex2+' '+(ey2-12)+' L'+(ex2+11)+' '+ey2+' L'+ex2+' '+(ey2+12)+' L'+(ex2-11)+' '+ey2+'Z',ec);
    else if(t===7){for(var wi=0;wi<nn;wi++)emblem+=g.P('M'+(ex2-11)+' '+(ey2-6+wi*6)+' Q'+(ex2-5)+' '+(ey2-11+wi*6)+' '+ex2+' '+(ey2-6+wi*6)+' T'+(ex2+11)+' '+(ey2-6+wi*6),null);}
    else if(t===8){for(var di=0;di<nn;di++){var da=di/nn*Math.PI*2;emblem+=g.C(ex2+Math.cos(da)*7,ey2+Math.sin(da)*7,3.2,ec,'stroke="none"');}emblem+=g.C(ex2,ey2,3.2,ed,'stroke="none"');}
    else if(t===9){for(var bi=0;bi<nn;bi++)emblem+=g.L(ex2-9+bi*(18/Math.max(1,nn-1||1)),ey2-9,ex2-9+bi*(18/Math.max(1,nn-1||1)),ey2+9,ec,4);}
    else if(t===10)emblem+=g.P('M'+(ex2-10)+' '+ey2+' L'+(ex2-3)+' '+(ey2+8)+' L'+(ex2+11)+' '+(ey2-9),null);
    else emblem+='<circle cx="'+ex2+'" cy="'+ey2+'" r="10" fill="'+ec+'"/><circle cx="'+(ex2+5)+'" cy="'+(ey2-3)+'" r="8" fill="#ffffff"/>';
  }
  var svg='<svg viewBox="0 0 300 190" xmlns="http://www.w3.org/2000/svg"><g transform="rotate('+n1(tilt)+' 150 95)">'+
    inner+fingerprint+emblem+'</g></svg>';
  return{svg:svg,colors:c,tilt:tilt,aspect:aspect};
}

var BUILDERS={
_generic:function(g){var c=g.c;
  return g.E(g.cx,g.cy,g.w/2,g.h/2,c.main)+g.pattern(g.x,g.y,g.w,g.h)+g.face(g.cx,g.cy-g.h*.08,Math.min(g.w,g.h))+g.accessory(g.cx+g.w*.32,g.y+6,13);},

vehicle:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,pr=g.pr,out='';
  var bodyY=y+h*.42,bodyH=h*.4;
  if(pr.cargo)out+=g.R(x+w*.02,y+h*.12,w*.52,h*.62,c.light,6);
  if(pr.drum)out+=g.E(x+w*.3,y+h*.42,w*.3,h*.3,c.sub);
  if(pr.hood)out+=g.P('M'+n1(x+w*.18)+' '+n1(bodyY)+' Q'+n1(x+w*.2)+' '+n1(y+h*.05)+' '+n1(x+w*.62)+' '+n1(y+h*.12)+' L'+n1(x+w*.7)+' '+n1(bodyY)+'Z',c.sub);
  else if(!pr.cargo&&!pr.drum){
    var cabX=pr.boxy?x+w*.06:x+w*.24,cabW=pr.boxy?w*.86:w*.5;
    out+=g.P('M'+n1(cabX)+' '+n1(bodyY+4)+' L'+n1(cabX+w*.07)+' '+n1(y+h*.1)+' Q'+n1(cabX+w*.1)+' '+n1(y+h*.02)+' '+n1(cabX+w*.2)+' '+n1(y+h*.02)+
      ' L'+n1(cabX+cabW-w*.14)+' '+n1(y+h*.02)+' Q'+n1(cabX+cabW-w*.04)+' '+n1(y+h*.05)+' '+n1(cabX+cabW)+' '+n1(bodyY+4)+'Z',c.main);
    var win=pr.win||2;
    for(var i=0;i<win;i++){
      var wx=cabX+w*.1+(cabW-w*.2)*(win===1?.18:i/win),ww=(cabW-w*.2)/win-w*.035;
      out+=g.R(wx,y+h*.12,ww,h*.24,c.light,5);
    }
  }else{
    out+=g.R(x+w*.58,y+h*.24,w*.36,h*.5,c.main,8)+g.R(x+w*.64,y+h*.3,w*.24,h*.2,c.light,5);
  }
  out+=g.R(x,y+h*.4,w,h*.42,c.main,pr.boxy?8:16);
  out+=g.pattern(x,y+h*.4,w,h*.42);
  out+=g.C(x+w*.94,y+h*.56,Math.max(4,h*.07),'#f4c542');
  out+=g.face(x+w*g.range(.55,.72),y+h*.58,Math.min(w,h)*.62,{mouth:'smile'});
  if(pr.mark==='cross')out+=g.P('M'+n1(x+w*.3)+' '+n1(y+h*.48)+' h'+n1(w*.05)+' v'+n1(-h*.07)+' h'+n1(w*.04)+' v'+n1(h*.07)+' h'+n1(w*.05)+' v'+n1(h*.08)+' h'+n1(-w*.05)+' v'+n1(h*.07)+' h'+n1(-w*.04)+' v'+n1(-h*.07)+' h'+n1(-w*.05)+'Z','#e5484d');
  if(pr.mark==='light')out+=g.R(x+w*.42,y-h*.02,w*.16,h*.13,c.pink,5)+g.R(x+w*.42,y-h*.02,w*.08,h*.13,'#3a7bd5',5);
  if(pr.mark==='sign')out+=g.R(x+w*.44,y-h*.03,w*.14,h*.14,'#f4c542',4);
  if(pr.mark==='ladder')out+=g.L(x+w*.15,y+h*.3,x+w*.75,y+h*.08,c.dark,5)+g.L(x+w*.15,y+h*.4,x+w*.75,y+h*.18,c.dark,5);
  if(pr.arm)out+=g.P('M'+n1(x+w*.6)+' '+n1(y+h*.35)+' L'+n1(x+w*.92)+' '+n1(y+h*.05)+' L'+n1(x+w*.98)+' '+n1(y+h*.3),null)+g.P('M'+n1(x+w*.88)+' '+n1(y+h*.28)+' h'+n1(w*.12)+' l'+n1(-w*.03)+' '+n1(h*.16)+' h'+n1(-w*.09)+'Z',c.acc);
  if(pr.crane)out+=g.L(x+w*.35,y+h*.4,x+w*.35,y-h*.05,c.dark,6)+g.L(x+w*.35,y-h*.05,x+w*.95,y+h*.08,c.dark,5)+g.L(x+w*.9,y+h*.07,x+w*.9,y+h*.3,c.dark,3)+g.R(x+w*.85,y+h*.3,w*.1,h*.12,c.acc,3);
  var nw=pr.wheels||2;
  for(var j=0;j<nw;j++)out+=g.wheel(x+w*(nw===2?(j?.78:.22):(.18+.32*j)),y+h*.84,Math.min(w,h)*g.range(.15,.19));
  return out+g.accessory(x+w*.12,y+h*.3,11);},
bike:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  var wy=y+h*.8,wr=Math.min(w,h)*.24;
  out+=g.wheel(x+w*.2,wy,wr)+g.wheel(x+w*.82,wy,wr);
  if(g.pr.wheels===3)out+=g.wheel(x+w*.5,wy,wr*.8);
  if(g.pr.thin){
    out+=g.P('M'+n1(x+w*.2)+' '+n1(wy)+' L'+n1(x+w*.46)+' '+n1(y+h*.38)+' L'+n1(x+w*.82)+' '+n1(wy)+' L'+n1(x+w*.52)+' '+n1(wy)+' L'+n1(x+w*.46)+' '+n1(y+h*.38)+' M'+n1(x+w*.52)+' '+n1(wy)+' L'+n1(x+w*.68)+' '+n1(y+h*.34));
    out+=g.L(x+w*.4,y+h*.34,x+w*.52,y+h*.34,c.dark,6)+g.L(x+w*.62,y+h*.3,x+w*.76,y+h*.26,c.dark,5);
  }else{
    out+=g.P('M'+n1(x+w*.2)+' '+n1(wy)+' Q'+n1(x+w*.42)+' '+n1(y+h*.34)+' '+n1(x+w*.62)+' '+n1(y+h*.42)+' L'+n1(x+w*.82)+' '+n1(wy),null);
    out+=g.E(x+w*.5,y+h*.55,w*.2,h*.17,c.main);
    out+=g.L(x+w*.68,y+h*.4,x+w*.8,y+h*.22,c.dark,6)+g.L(x+w*.72,y+h*.2,x+w*.86,y+h*.18,c.dark,5);
    out+=g.R(x+w*.3,y+h*.3,w*.2,h*.1,c.dark,5);
  }
  out+=g.face(x+w*.52,y+h*.5,Math.min(w,h)*.6);
  return out;},
train:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  out+=g.R(x,y+h*.18,w,h*.58,c.main,g.pr.nose?34:14);
  out+=g.R(x,y+h*.62,w,h*.14,c.sub,6);
  var win=g.pr.win||4;
  for(var i=0;i<win;i++)out+=g.R(x+w*(.07+.82*i/win),y+h*.28,w*.82/win-w*.03,h*.24,c.light,6);
  out+=g.C(x+w*.93,y+h*.55,Math.max(4,h*.07),'#f4c542');
  out+=g.face(x+w*.5,y+h*.55,Math.min(w,h)*.7);
  for(var j=0;j<4;j++)out+=g.wheel(x+w*(.14+.24*j),y+h*.86,Math.min(w,h)*.13);
  if(g.pr.rail)out+=g.R(x+w*.05,y+h*.94,w*.9,7,c.dark,3);
  return out;},
plane:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  out+=g.P('M'+n1(x+w*.5)+' '+n1(y+h*.42)+' L'+n1(x+w*.28)+' '+n1(y+h*.95)+' L'+n1(x+w*.44)+' '+n1(y+h*.95)+' L'+n1(x+w*.62)+' '+n1(y+h*.55)+'Z',c.sub);
  out+=g.E(g.cx,g.cy,w/2,h*.24,c.main);
  out+=g.P('M'+n1(x+w*.1)+' '+n1(g.cy)+' L'+n1(x+w*.02)+' '+n1(y+h*.12)+' L'+n1(x+w*.2)+' '+n1(y+h*.16)+' L'+n1(x+w*.26)+' '+n1(g.cy)+'Z',c.acc);
  for(var i=0;i<5;i++)out+=g.C(x+w*(.55+.08*i),g.cy-h*.06,Math.max(3.5,h*.05),c.light);
  out+=g.face(x+w*.82,g.cy+h*.04,Math.min(w,h)*.62);
  return out+g.accessory(x+w*.14,y+h*.2,11);},
heli:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  out+='<g class="kl-spin"><ellipse cx="'+n1(g.cx)+'" cy="'+n1(y+4)+'" rx="'+n1(w*.52)+'" ry="7" fill="'+c.acc+'" opacity=".85"/></g>';
  out+=g.L(g.cx,y+6,g.cx,y+h*.22,c.dark,6);
  out+=g.E(x+w*.42,g.cy+h*.08,w*.34,h*.32,c.main);
  out+=g.E(x+w*.5,g.cy,w*.2,h*.2,c.light);
  out+=g.P('M'+n1(x+w*.68)+' '+n1(g.cy)+' L'+n1(x+w*.98)+' '+n1(g.cy-h*.16)+' L'+n1(x+w*.98)+' '+n1(g.cy+h*.2)+'Z',c.sub);
  out+=g.L(x+w*.2,y+h*.92,x+w*.62,y+h*.92,c.dark,6);
  out+=g.face(x+w*.44,g.cy+h*.14,Math.min(w,h)*.66);
  return out;},
balloonride:function(g){var c=g.c,out='';
  out+=g.E(g.cx,g.y+g.h*.36,g.w*.48,g.h*.36,c.main);
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.04)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.36)+' '+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.68),null);
  out+=g.P('M'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.04)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.36)+' '+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.68),null);
  out+=g.L(g.cx-g.w*.24,g.y+g.h*.66,g.cx-g.w*.16,g.y+g.h*.84,c.dark,3);
  out+=g.L(g.cx+g.w*.24,g.y+g.h*.66,g.cx+g.w*.16,g.y+g.h*.84,c.dark,3);
  out+=g.R(g.cx-g.w*.2,g.y+g.h*.82,g.w*.4,g.h*.16,c.sub,5);
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.8);
  return out;},
rocket:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(y)+' Q'+n1(x+w*.92)+' '+n1(y+h*.3)+' '+n1(x+w*.82)+' '+n1(y+h*.78)+' L'+n1(x+w*.18)+' '+n1(y+h*.78)+' Q'+n1(x+w*.08)+' '+n1(y+h*.3)+' '+n1(g.cx)+' '+n1(y)+'Z',c.main);
  out+=g.C(g.cx,y+h*.4,w*.2,c.light)+g.C(g.cx,y+h*.4,w*.2,'none');
  out+=g.P('M'+n1(x+w*.2)+' '+n1(y+h*.62)+' L'+n1(x-w*.12)+' '+n1(y+h*.92)+' L'+n1(x+w*.24)+' '+n1(y+h*.86)+'Z',c.acc);
  out+=g.P('M'+n1(x+w*.8)+' '+n1(y+h*.62)+' L'+n1(x+w*1.12)+' '+n1(y+h*.92)+' L'+n1(x+w*.76)+' '+n1(y+h*.86)+'Z',c.acc);
  out+=g.P('M'+n1(g.cx-w*.16)+' '+n1(y+h*.8)+' Q'+n1(g.cx)+' '+n1(y+h*1.18)+' '+n1(g.cx+w*.16)+' '+n1(y+h*.8)+'Z','#f4a259');
  out+=g.face(g.cx,y+h*.58,Math.min(w,h)*.9);
  return out;},
ufo:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  out+=g.E(g.cx,y+h*.36,w*.26,h*.3,c.light);
  out+=g.E(g.cx,y+h*.62,w/2,h*.26,c.main);
  for(var i=0;i<5;i++)out+=g.C(x+w*(.16+.17*i),y+h*.66,Math.max(4,h*.07),i%2?c.acc:'#f4c542');
  out+=g.P('M'+n1(g.cx-w*.18)+' '+n1(y+h*.82)+' L'+n1(g.cx-w*.3)+' '+n1(y+h*1.05)+' L'+n1(g.cx+w*.3)+' '+n1(y+h*1.05)+' L'+n1(g.cx+w*.18)+' '+n1(y+h*.82)+'Z',c.acc,'opacity=".35"');
  out+=g.face(g.cx,y+h*.34,Math.min(w,h)*.8);
  return out;},
boat:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  if(g.pr.sail){
    out+=g.L(g.cx,y,g.cx,y+h*.72,c.dark,6);
    out+=g.P('M'+n1(g.cx+6)+' '+n1(y+h*.06)+' L'+n1(g.cx+6)+' '+n1(y+h*.66)+' L'+n1(x+w*.92)+' '+n1(y+h*.66)+'Z',c.light);
    out+=g.P('M'+n1(g.cx-6)+' '+n1(y+h*.16)+' L'+n1(g.cx-6)+' '+n1(y+h*.66)+' L'+n1(x+w*.16)+' '+n1(y+h*.66)+'Z',c.acc);
  }else if(!g.pr.small&&!g.pr.thin){
    out+=g.R(x+w*.34,y+h*.22,w*.3,h*.3,c.light,6);
    out+=g.R(x+w*.62,y+h*.1,w*.09,h*.24,c.dark,4);
    out+=g.C(x+w*.665,y+h*.04,9,'#ffffff','opacity=".8"')+g.C(x+w*.72,y-h*.04,12,'#ffffff','opacity=".6"');
  }
  out+=g.P('M'+n1(x)+' '+n1(y+h*.66)+' L'+n1(x+w)+' '+n1(y+h*.66)+' L'+n1(x+w*.86)+' '+n1(y+h*.94)+' L'+n1(x+w*.16)+' '+n1(y+h*.94)+'Z',c.main);
  out+=g.pattern(x+w*.1,y+h*.66,w*.8,h*.26);
  out+=g.face(g.cx,y+h*.78,Math.min(w,h)*.62);
  out+=g.P('M'+n1(x+w*.05)+' '+n1(y+h*1.02)+' q'+n1(w*.12)+' '+n1(-h*.09)+' '+n1(w*.24)+' 0 q'+n1(w*.12)+' '+n1(h*.09)+' '+n1(w*.24)+' 0 q'+n1(w*.12)+' '+n1(-h*.09)+' '+n1(w*.24)+' 0',null);
  return out;},
sub:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  out+=g.E(g.cx,g.cy+h*.08,w/2,h*.34,c.main);
  out+=g.R(g.cx-w*.12,y+h*.08,w*.24,h*.26,c.sub,8)+g.L(g.cx,y+h*.1,g.cx+w*.14,y+h*.02,c.dark,6);
  for(var i=0;i<4;i++)out+=g.C(x+w*(.24+.16*i),g.cy+h*.06,Math.max(5,h*.09),c.light);
  out+=g.P('M'+n1(x+w*.02)+' '+n1(g.cy)+' L'+n1(x-w*.06)+' '+n1(g.cy-h*.26)+' L'+n1(x+w*.1)+' '+n1(g.cy+h*.02)+'Z',c.acc);
  out+=g.face(x+w*.82,g.cy+h*.16,Math.min(w,h)*.6);
  return out;},
board:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  if(g.pr.handle){
    out+=g.L(x+w*.72,y+h*.1,x+w*.6,y+h*.82,c.dark,7)+g.L(x+w*.6,y+h*.12,x+w*.86,y+h*.12,c.dark,7);
    out+=g.R(x+w*.08,y+h*.8,w*.62,h*.1,c.main,10);
    out+=g.wheel(x+w*.18,y+h*.97,Math.min(w,h)*.13)+g.wheel(x+w*.6,y+h*.97,Math.min(w,h)*.13);
    out+=g.face(x+w*.4,y+h*.55,Math.min(w,h)*.8);
  }else{
    out+=g.R(x,y+h*.55,w,h*.16,c.main,18)+g.pattern(x,y+h*.55,w,h*.16);
    out+=g.wheel(x+w*.24,y+h*.84,Math.min(w,h)*.2)+g.wheel(x+w*.76,y+h*.84,Math.min(w,h)*.2);
    out+=g.face(g.cx,y+h*.36,Math.min(w,h)*.9);
  }
  return out;},
mammal:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,pr=g.pr,out='';
  var headR=Math.min(w,h)*.42,hx=g.cx,hy=y+h*.52;
  if(pr.neck==='long'){hy=y+h*.3;headR=Math.min(w,h)*.34;
    out+=g.P('M'+n1(hx-headR*.5)+' '+n1(hy)+' L'+n1(hx-headR*.35)+' '+n1(y+h)+' L'+n1(hx+headR*.75)+' '+n1(y+h)+' L'+n1(hx+headR*.55)+' '+n1(hy)+'Z',c.main);
    if(pr.spots)for(var si=0;si<5;si++)out+=g.C(hx+g.range(-.3,.45)*headR,hy+g.range(.4,1.7)*headR,g.range(6,13),c.sub,'opacity=".7"');
  }
  if(pr.mane===1)out+=g.C(hx,hy,headR*1.28,c.acc);
  if(pr.wool){for(var wi=0;wi<9;wi++){var wa=wi/9*Math.PI*2;out+=g.C(hx+Math.cos(wa)*headR*.92,hy+Math.sin(wa)*headR*.92,headR*.34,c.light);}}
  if(pr.spikes){for(var pi=0;pi<11;pi++){var pa=Math.PI*(.05+.9*pi/10);
    out+=g.P('M'+n1(hx+Math.cos(pa)*headR*.85)+' '+n1(hy-Math.sin(pa)*headR*.85)+' L'+n1(hx+Math.cos(pa)*headR*1.3)+' '+n1(hy-Math.sin(pa)*headR*1.3)+' L'+n1(hx+Math.cos(pa+.28)*headR*.85)+' '+n1(hy-Math.sin(pa+.28)*headR*.85)+'Z',c.sub);}}
  /* 耳 */
  var earY=hy-headR*.78;
  if(pr.ears==='point'||pr.ears==='tuft'){
    out+=g.P('M'+n1(hx-headR*.78)+' '+n1(earY+headR*.3)+' L'+n1(hx-headR*.95)+' '+n1(earY-headR*.55)+' L'+n1(hx-headR*.2)+' '+n1(earY-headR*.05)+'Z',c.main);
    out+=g.P('M'+n1(hx+headR*.78)+' '+n1(earY+headR*.3)+' L'+n1(hx+headR*.95)+' '+n1(earY-headR*.55)+' L'+n1(hx+headR*.2)+' '+n1(earY-headR*.05)+'Z',c.main);
  }else if(pr.ears==='long'){
    out+=g.E(hx-headR*.42,hy-headR*1.35,headR*.24,headR*.85,c.main,'transform="rotate(-10 '+n1(hx-headR*.42)+' '+n1(hy-headR*1.35)+')"');
    out+=g.E(hx+headR*.42,hy-headR*1.35,headR*.24,headR*.85,c.main,'transform="rotate(10 '+n1(hx+headR*.42)+' '+n1(hy-headR*1.35)+')"');
    out+=g.E(hx-headR*.42,hy-headR*1.35,headR*.11,headR*.55,c.pink);
    out+=g.E(hx+headR*.42,hy-headR*1.35,headR*.11,headR*.55,c.pink);
  }else if(pr.ears==='flop'){
    out+=g.E(hx-headR*.92,hy-headR*.25,headR*.3,headR*.62,c.sub,'transform="rotate(14 '+n1(hx-headR*.92)+' '+n1(hy)+')"');
    out+=g.E(hx+headR*.92,hy-headR*.25,headR*.3,headR*.62,c.sub,'transform="rotate(-14 '+n1(hx+headR*.92)+' '+n1(hy)+')"');
  }else if(pr.ears==='big'){
    var er2=pr.trunk?headR*.62:headR*.42;
    out+=g.C(hx-headR*.95,hy-headR*.3,er2,c.main)+g.C(hx+headR*.95,hy-headR*.3,er2,c.main);
    out+=g.C(hx-headR*.95,hy-headR*.3,er2*.55,c.pink)+g.C(hx+headR*.95,hy-headR*.3,er2*.55,c.pink);
  }else if(pr.ears==='side'){
    out+=g.E(hx-headR*1.02,hy-headR*.45,headR*.36,headR*.18,c.main,'transform="rotate(-24 '+n1(hx-headR)+' '+n1(hy)+')"');
    out+=g.E(hx+headR*1.02,hy-headR*.45,headR*.36,headR*.18,c.main,'transform="rotate(24 '+n1(hx+headR)+' '+n1(hy)+')"');
  }else if(pr.ears==='round'){
    out+=g.C(hx-headR*.72,earY,headR*.3,pr.patch?c.dark:c.main)+g.C(hx+headR*.72,earY,headR*.3,pr.patch?c.dark:c.main);
    out+=g.C(hx-headR*.72,earY,headR*.15,c.pink)+g.C(hx+headR*.72,earY,headR*.15,c.pink);
  }
  if(pr.antler){
    [-1,1].forEach(function(sgn){
      out+=g.P('M'+n1(hx+sgn*headR*.45)+' '+n1(earY)+' Q'+n1(hx+sgn*headR*.85)+' '+n1(earY-headR*.7)+' '+n1(hx+sgn*headR*.7)+' '+n1(earY-headR*1.15),null);
      out+=g.L(hx+sgn*headR*.68,earY-headR*.5,hx+sgn*headR*1.02,earY-headR*.72,c.dark,4);
    });
  }
  if(pr.horn===2||pr.horn==='curved'){
    [-1,1].forEach(function(sgn){
      out+=g.P('M'+n1(hx+sgn*headR*.4)+' '+n1(earY+4)+' Q'+n1(hx+sgn*headR*.95)+' '+n1(earY-headR*.5)+' '+n1(hx+sgn*headR*.62)+' '+n1(earY-headR*.72)+' Q'+n1(hx+sgn*headR*.5)+' '+n1(earY-headR*.25)+' '+n1(hx+sgn*headR*.62)+' '+n1(earY+6)+'Z',c.light);
    });
  }
  if(pr.mane==='side')out+=g.P('M'+n1(hx+headR*.2)+' '+n1(hy-headR)+' Q'+n1(hx+headR*1.15)+' '+n1(hy-headR*.2)+' '+n1(hx+headR*.7)+' '+n1(hy+headR*.9)+' L'+n1(hx+headR*.35)+' '+n1(hy+headR*.4)+'Z',c.sub);
  /* 顔 */
  out+=g.E(hx,hy,headR,headR*.92,c.main);
  if(pr.patch){out+=g.E(hx-headR*.42,hy-headR*.18,headR*.3,headR*.38,c.dark,'transform="rotate(-18 '+n1(hx-headR*.42)+' '+n1(hy)+')"');
    out+=g.E(hx+headR*.42,hy-headR*.18,headR*.3,headR*.38,c.dark,'transform="rotate(18 '+n1(hx+headR*.42)+' '+n1(hy)+')"');}
  if(pr.mask)out+=g.E(hx,hy-headR*.12,headR*.82,headR*.42,c.dark,'opacity=".85"');
  if(pr.face==='light')out+=g.E(hx,hy+headR*.08,headR*.72,headR*.62,c.light);
  if(pr.cheek)out+=g.P('M'+n1(hx-headR)+' '+n1(hy+headR*.1)+' Q'+n1(hx)+' '+n1(hy+headR*1.05)+' '+n1(hx+headR)+' '+n1(hy+headR*.1)+' Q'+n1(hx)+' '+n1(hy+headR*.55)+' '+n1(hx-headR)+' '+n1(hy+headR*.1)+'Z',c.light);
  if(pr.stripes)for(var ti=0;ti<5;ti++){var tx=hx-headR*.7+ti*headR*.35;
    out+='<path d="M'+n1(tx)+' '+n1(hy-headR*.88)+' q'+n1(headR*.08)+' '+n1(headR*.3)+' 0 '+n1(headR*.55)+'" stroke="'+c.dark+'" stroke-width="4" fill="none" opacity=".55" stroke-linecap="round"/>';}
  if(pr.spots&&pr.neck!=='long')for(var spi=0;spi<5;spi++)out+=g.C(hx+g.range(-.75,.75)*headR,hy+g.range(-.7,.6)*headR,g.range(6,14),c.sub,'opacity=".65"');
  if(pr.trunk)out+=g.P('M'+n1(hx)+' '+n1(hy+headR*.25)+' Q'+n1(hx+headR*.1)+' '+n1(hy+headR*1.05)+' '+n1(hx+headR*.55)+' '+n1(hy+headR*1.1),null)+
    '<path d="M'+n1(hx-headR*.16)+' '+n1(hy+headR*.2)+' Q'+n1(hx-headR*.05)+' '+n1(hy+headR*.95)+' '+n1(hx+headR*.5)+' '+n1(hy+headR*1.02)+'" stroke="'+c.main+'" stroke-width="'+n1(headR*.34)+'" fill="none" stroke-linecap="round"/>';
  if(pr.snout==='pig')out+=g.E(hx,hy+headR*.38,headR*.34,headR*.26,c.pink)+g.C(hx-headR*.13,hy+headR*.38,3.5,c.dark)+g.C(hx+headR*.13,hy+headR*.38,3.5,c.dark);
  else if(pr.snout==='big')out+=g.E(hx,hy+headR*.42,headR*.52,headR*.34,c.light)+g.C(hx-headR*.2,hy+headR*.4,4,c.dark)+g.C(hx+headR*.2,hy+headR*.4,4,c.dark);
  else if(pr.snout==='long')out+=g.E(hx,hy+headR*.5,headR*.42,headR*.52,c.light)+g.C(hx-headR*.15,hy+headR*.72,4,c.dark)+g.C(hx+headR*.15,hy+headR*.72,4,c.dark);
  else if(pr.snout)out+=g.E(hx,hy+headR*.42,headR*.4,headR*.3,c.light)+g.E(hx,hy+headR*.3,headR*.14,headR*.1,c.dark);
  if(pr.beard)out+=g.P('M'+n1(hx-headR*.2)+' '+n1(hy+headR*.75)+' L'+n1(hx)+' '+n1(hy+headR*1.25)+' L'+n1(hx+headR*.2)+' '+n1(hy+headR*.75)+'Z',c.light);
  if(pr.teeth)out+=g.R(hx-headR*.14,hy+headR*.52,headR*.28,headR*.3,'#fff',3)+g.L(hx,hy+headR*.52,hx,hy+headR*.82,c.dark,2.5);
  out+=g.face(hx,hy-headR*.18,headR*1.5,{mouth:pr.snout?'smile':undefined});
  if(pr.whisker){[-1,1].forEach(function(sgn){for(var wi2=0;wi2<3;wi2++)
    out+=g.L(hx+sgn*headR*.55,hy+headR*(.25+wi2*.14),hx+sgn*headR*1.25,hy+headR*(.12+wi2*.2),c.dark,2.5);});}
  /* しっぽ */
  if(pr.tail==='long')out+='<path class="kl-wag" d="M'+n1(hx+headR*.9)+' '+n1(hy+headR*.6)+' Q'+n1(hx+headR*1.7)+' '+n1(hy+headR*.2)+' '+n1(hx+headR*1.55)+' '+n1(hy-headR*.7)+'" stroke="'+c.sub+'" stroke-width="8" fill="none" stroke-linecap="round"/>';
  if(pr.tail==='bushy')out+=g.E(hx+headR*1.25,hy+headR*.35,headR*.42,headR*.72,c.sub,'transform="rotate(24 '+n1(hx+headR*1.25)+' '+n1(hy)+')"')+g.E(hx+headR*1.42,hy-headR*.18,headR*.3,headR*.34,c.light);
  if(pr.tail==='round')out+=g.C(hx+headR*1.05,hy+headR*.75,headR*.3,c.light);
  if(pr.tail==='curl')out+='<path d="M'+n1(hx+headR*.95)+' '+n1(hy+headR*.5)+' q'+n1(headR*.45)+' '+n1(-headR*.1)+' '+n1(headR*.3)+' '+n1(-headR*.42)+' q'+n1(-headR*.12)+' '+n1(-headR*.26)+' '+n1(-headR*.34)+' '+n1(-headR*.1)+'" stroke="'+c.pink+'" stroke-width="5" fill="none" stroke-linecap="round"/>';
  if(pr.tail==='thin')out+='<path class="kl-wag" d="M'+n1(hx+headR*.9)+' '+n1(hy+headR*.7)+' Q'+n1(hx+headR*1.8)+' '+n1(hy+headR*.9)+' '+n1(hx+headR*1.9)+' '+n1(hy+headR*.1)+'" stroke="'+c.pink+'" stroke-width="5" fill="none" stroke-linecap="round"/>';
  if(pr.tail==='up')out+='<path class="kl-wag" d="M'+n1(hx+headR*.9)+' '+n1(hy+headR*.55)+' Q'+n1(hx+headR*1.45)+' '+n1(hy)+' '+n1(hx+headR*1.3)+' '+n1(hy-headR*.55)+'" stroke="'+c.sub+'" stroke-width="9" fill="none" stroke-linecap="round"/>';
  if(pr.tail==='tuft')out+='<path class="kl-wag" d="M'+n1(hx+headR*1.05)+' '+n1(hy+headR*.7)+' Q'+n1(hx+headR*1.7)+' '+n1(hy+headR*.5)+' '+n1(hx+headR*1.6)+' '+n1(hy-headR*.2)+'" stroke="'+c.main+'" stroke-width="7" fill="none" stroke-linecap="round"/>'+g.C(hx+headR*1.6,hy-headR*.28,headR*.2,c.acc);
  return out+g.accessory(hx-headR*.55,hy-headR*.95,12);},
bird:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,pr=g.pr,out='';
  var bx=g.cx,by=g.cy+h*.06,br=Math.min(w,h)*.4;
  if(pr.tail==='fork')out+=g.P('M'+n1(bx-br*.7)+' '+n1(by+br*.5)+' L'+n1(bx-br*1.7)+' '+n1(by+br*1.15)+' L'+n1(bx-br*.95)+' '+n1(by+br*.75)+' L'+n1(bx-br*1.55)+' '+n1(by+br*.35)+'Z',c.sub);
  else if(pr.tail==='up')out+=g.P('M'+n1(bx-br*.75)+' '+n1(by)+' Q'+n1(bx-br*1.6)+' '+n1(by-br*1.1)+' '+n1(bx-br*1.15)+' '+n1(by-br*.15)+' Q'+n1(bx-br*.95)+' '+n1(by+br*.35)+' '+n1(bx-br*.6)+' '+n1(by+br*.45)+'Z',c.sub);
  else if(pr.tail==='fan')out+=g.P('M'+n1(bx-br*.8)+' '+n1(by+br*.3)+' L'+n1(bx-br*1.75)+' '+n1(by+br*.95)+' L'+n1(bx-br*.7)+' '+n1(by+br*.85)+'Z',c.sub);
  out+=g.E(bx,by,br*1.08,br,c.main);
  if(pr.belly)out+=g.E(bx,by+br*.28,br*.66,br*.68,c.light);
  /* 翼 */
  out+='<path class="kl-flap" d="M'+n1(bx-br*.25)+' '+n1(by-br*.35)+' Q'+n1(bx-br*1.25)+' '+n1(by-br*.75)+' '+n1(bx-br*1.05)+' '+n1(by+br*.45)+' Q'+n1(bx-br*.45)+' '+n1(by+br*.4)+' '+n1(bx-br*.25)+' '+n1(by-br*.35)+'Z" fill="'+c.sub+'" stroke="'+c.dark+'" stroke-width="3.5"/>';
  if(pr.flipper)out+='<path class="kl-flap" d="M'+n1(bx+br*.75)+' '+n1(by-br*.2)+' Q'+n1(bx+br*1.35)+' '+n1(by+br*.35)+' '+n1(bx+br*.8)+' '+n1(by+br*.75)+' Q'+n1(bx+br*.55)+' '+n1(by+br*.2)+' '+n1(bx+br*.75)+' '+n1(by-br*.2)+'Z" fill="'+c.sub+'" stroke="'+c.dark+'" stroke-width="3.5"/>';
  if(pr.comb){for(var i=0;i<3;i++)out+=g.C(bx-br*.25+i*br*.3,by-br*1.02,br*.2,'#e5484d');}
  if(pr.tuft)out+=g.P('M'+n1(bx)+' '+n1(by-br)+' q'+n1(br*.1)+' '+n1(-br*.45)+' '+n1(br*.42)+' '+n1(-br*.5),null)+g.P('M'+n1(bx-br*.15)+' '+n1(by-br*.95)+' q'+n1(-br*.05)+' '+n1(-br*.42)+' '+n1(br*.2)+' '+n1(-br*.55),null);
  if(pr.ears==='tuft'){out+=g.P('M'+n1(bx-br*.72)+' '+n1(by-br*.72)+' L'+n1(bx-br*.85)+' '+n1(by-br*1.25)+' L'+n1(bx-br*.3)+' '+n1(by-br*.9)+'Z',c.main);
    out+=g.P('M'+n1(bx+br*.72)+' '+n1(by-br*.72)+' L'+n1(bx+br*.85)+' '+n1(by-br*1.25)+' L'+n1(bx+br*.3)+' '+n1(by-br*.9)+'Z',c.main);}
  /* くちばし */
  var beakY=by-br*.08;
  if(pr.beak==='flat')out+=g.E(bx+br*.72,beakY+br*.14,br*.42,br*.2,'#f4a259');
  else if(pr.beak==='long')out+=g.P('M'+n1(bx+br*.62)+' '+n1(beakY)+' L'+n1(bx+br*1.5)+' '+n1(beakY+br*.22)+' L'+n1(bx+br*.6)+' '+n1(beakY+br*.3)+'Z',c.dark);
  else out+=g.P('M'+n1(bx+br*.55)+' '+n1(beakY)+' L'+n1(bx+br*1.02)+' '+n1(beakY+br*.18)+' L'+n1(bx+br*.52)+' '+n1(beakY+br*.34)+'Z','#f4a259');
  if(pr.eyes==='big'){
    out+=g.C(bx-br*.36,by-br*.3,br*.34,'#fff')+g.C(bx+br*.36,by-br*.3,br*.34,'#fff');
    out+=g.C(bx-br*.36,by-br*.3,br*.16,c.dark)+g.C(bx+br*.36,by-br*.3,br*.16,c.dark);
    out+=g.P('M'+n1(bx-br*.16)+' '+n1(by+br*.28)+' Q'+n1(bx)+' '+n1(by+br*.44)+' '+n1(bx+br*.16)+' '+n1(by+br*.28),null);
  }else out+=g.face(bx+br*.08,by-br*.34,br*1.35,{mouth:'smile'});
  out+=g.L(bx-br*.3,by+br*.95,bx-br*.3,by+br*1.22,'#f4a259',5)+g.L(bx+br*.3,by+br*.95,bx+br*.3,by+br*1.22,'#f4a259',5);
  return out+g.accessory(bx-br*.6,by-br*.95,11);},
fish:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,pr=g.pr,out='';
  var bx=g.cx-w*.06,by=g.cy;
  if(pr.tail==='flowy')out+='<path class="kl-flap" d="M'+n1(bx-w*.34)+' '+n1(by)+' Q'+n1(x-w*.04)+' '+n1(by-h*.52)+' '+n1(x+w*.06)+' '+n1(by-h*.1)+' Q'+n1(x-w*.02)+' '+n1(by+h*.1)+' '+n1(x+w*.08)+' '+n1(by+h*.52)+' Q'+n1(bx-w*.2)+' '+n1(by+h*.3)+' '+n1(bx-w*.34)+' '+n1(by)+'Z" fill="'+c.acc+'" stroke="'+c.dark+'" stroke-width="3.5" opacity=".9"/>';
  else out+='<path class="kl-flap" d="M'+n1(bx-w*.36)+' '+n1(by)+' L'+n1(x+w*.02)+' '+n1(by-h*.4)+' Q'+n1(x+w*.1)+' '+n1(by)+' '+n1(x+w*.02)+' '+n1(by+h*.4)+'Z" fill="'+c.sub+'" stroke="'+c.dark+'" stroke-width="3.5"/>';
  out+=g.E(bx,by,w*.4,h*.36,c.main);
  if(pr.belly==='lines')for(var i=0;i<3;i++)out+=g.P('M'+n1(bx-w*.3)+' '+n1(by+h*(.12+.1*i))+' Q'+n1(bx)+' '+n1(by+h*(.22+.1*i))+' '+n1(bx+w*.32)+' '+n1(by+h*(.1+.1*i)),null);
  if(pr.fin==='tri')out+=g.P('M'+n1(bx-w*.05)+' '+n1(by-h*.32)+' L'+n1(bx+w*.08)+' '+n1(by-h*.62)+' L'+n1(bx+w*.16)+' '+n1(by-h*.3)+'Z',c.sub);
  if(pr.fin==='curve')out+=g.P('M'+n1(bx-w*.08)+' '+n1(by-h*.3)+' Q'+n1(bx+w*.06)+' '+n1(by-h*.6)+' '+n1(bx+w*.18)+' '+n1(by-h*.28)+'Z',c.sub);
  out+='<path class="kl-flap" d="M'+n1(bx+w*.02)+' '+n1(by+h*.18)+' Q'+n1(bx-w*.14)+' '+n1(by+h*.52)+' '+n1(bx+w*.14)+' '+n1(by+h*.42)+' Q'+n1(bx+w*.12)+' '+n1(by+h*.22)+' '+n1(bx+w*.02)+' '+n1(by+h*.18)+'Z" fill="'+c.acc+'" stroke="'+c.dark+'" stroke-width="3"/>';
  if(pr.spout)out+=g.P('M'+n1(bx+w*.05)+' '+n1(by-h*.36)+' q'+n1(-w*.06)+' '+n1(-h*.3)+' '+n1(-w*.16)+' '+n1(-h*.34),null)+g.P('M'+n1(bx+w*.1)+' '+n1(by-h*.36)+' q'+n1(w*.02)+' '+n1(-h*.34)+' '+n1(w*.12)+' '+n1(-h*.4),null)+g.C(bx-w*.12,by-h*.74,5,c.sub)+g.C(bx+w*.24,by-h*.8,6,c.sub);
  if(pr.snout==='long')out+=g.P('M'+n1(bx+w*.3)+' '+n1(by-h*.14)+' L'+n1(bx+w*.62)+' '+n1(by+h*.02)+' L'+n1(bx+w*.3)+' '+n1(by+h*.2)+'Z',c.main);
  if(pr.legs)for(var li=0;li<4;li++)out+=g.L(bx-w*.28+li*w*.18,by+h*.3,bx-w*.3+li*w*.18,by+h*.52,c.dark,6);
  if(pr.teeth==='sharp'){var td='M'+n1(bx+w*.18)+' '+n1(by+h*.16);
    for(var ti=0;ti<4;ti++)td+=' l'+n1(w*.045)+' '+n1(h*.09)+' l'+n1(w*.045)+' '+n1(-h*.09);
    out+=g.P(td+'Z','#fff');}
  out+=g.pattern(bx-w*.34,by-h*.3,w*.6,h*.55);
  out+=g.face(bx+w*.2,by-h*.1,Math.min(w,h)*.78,{eyes:pr.eyes==='big'?2:2});
  return out;},
octopus:function(g){var c=g.c,out='',legs=g.pr.legs||8;
  for(var i=0;i<legs;i++){
    var lx=g.cx-g.w*.36+g.w*.72*(legs===1?.5:i/(legs-1));
    out+='<path class="kl-wag" style="animation-delay:'+(i*.14).toFixed(2)+'s" d="M'+n1(lx)+' '+n1(g.y+g.h*.62)+' q'+n1(g.range(-14,14))+' '+n1(g.h*.2)+' '+n1(g.range(-10,10))+' '+n1(g.h*.36)+'" stroke="'+c.main+'" stroke-width="'+n1(Math.min(g.w,g.h)*.11)+'" fill="none" stroke-linecap="round"/>';
  }
  if(g.pr.head==='tri')out+=g.P('M'+n1(g.cx)+' '+n1(g.y)+' Q'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.34)+' '+n1(g.x+g.w*.82)+' '+n1(g.y+g.h*.66)+' L'+n1(g.x+g.w*.18)+' '+n1(g.y+g.h*.66)+' Q'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.34)+' '+n1(g.cx)+' '+n1(g.y)+'Z',c.main);
  else out+=g.E(g.cx,g.y+g.h*.38,g.w*.44,g.h*.38,c.main);
  out+=g.pattern(g.x+g.w*.15,g.y+g.h*.08,g.w*.7,g.h*.5);
  out+=g.face(g.cx,g.y+g.h*.36,Math.min(g.w,g.h)*.95);
  return out+g.accessory(g.cx+g.w*.34,g.y+g.h*.1,12);},
crab:function(g){var c=g.c,out='';
  [-1,1].forEach(function(sgn){
    for(var i=0;i<3;i++)out+=g.P('M'+n1(g.cx+sgn*g.w*.3)+' '+n1(g.cy+g.h*.14)+' L'+n1(g.cx+sgn*g.w*.52)+' '+n1(g.cy+g.h*(.2+.16*i)),null);
    out+=g.C(g.cx+sgn*g.w*.46,g.cy-g.h*.3,g.h*.2,c.main);
    out+=g.P('M'+n1(g.cx+sgn*g.w*.46)+' '+n1(g.cy-g.h*.48)+' L'+n1(g.cx+sgn*g.w*.6)+' '+n1(g.cy-g.h*.62)+' L'+n1(g.cx+sgn*g.w*.52)+' '+n1(g.cy-g.h*.34)+'Z',c.sub);
  });
  out+=g.E(g.cx,g.cy,g.w*.36,g.h*.3,c.main);
  out+=g.L(g.cx-g.w*.12,g.cy-g.h*.26,g.cx-g.w*.14,g.cy-g.h*.48,c.dark,4);
  out+=g.L(g.cx+g.w*.12,g.cy-g.h*.26,g.cx+g.w*.14,g.cy-g.h*.48,c.dark,4);
  out+=g.C(g.cx-g.w*.14,g.cy-g.h*.52,8,'#fff')+g.C(g.cx+g.w*.14,g.cy-g.h*.52,8,'#fff');
  out+=g.C(g.cx-g.w*.14,g.cy-g.h*.52,3.6,c.dark)+g.C(g.cx+g.w*.14,g.cy-g.h*.52,3.6,c.dark);
  out+=g.face(g.cx,g.cy+g.h*.02,Math.min(g.w,g.h)*.7,{eyes:1});
  return out;},
shrimp:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.85)+' '+n1(g.y+g.h*.2)+' Q'+n1(g.x+g.w*.2)+' '+n1(g.y)+' '+n1(g.x+g.w*.14)+' '+n1(g.y+g.h*.55)+' Q'+n1(g.x+g.w*.1)+' '+n1(g.y+g.h*.95)+' '+n1(g.x+g.w*.52)+' '+n1(g.y+g.h*.92)+' L'+n1(g.x+g.w*.44)+' '+n1(g.y+g.h*.68)+' Q'+n1(g.x+g.w*.3)+' '+n1(g.y+g.h*.6)+' '+n1(g.x+g.w*.42)+' '+n1(g.y+g.h*.38)+' Q'+n1(g.x+g.w*.6)+' '+n1(g.y+g.h*.2)+' '+n1(g.x+g.w*.85)+' '+n1(g.y+g.h*.2)+'Z',c.main);
  for(var i=0;i<4;i++)out+=g.P('M'+n1(g.x+g.w*(.3+.1*i))+' '+n1(g.y+g.h*(.14+.05*i))+' q'+n1(-g.w*.05)+' '+n1(g.h*.22)+' '+n1(g.w*.02)+' '+n1(g.h*.4),null);
  out+=g.P('M'+n1(g.x+g.w*.85)+' '+n1(g.y+g.h*.2)+' L'+n1(g.x+g.w*1.02)+' '+n1(g.y+g.h*.02)+' L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.34)+'Z',c.acc);
  out+=g.L(g.x+g.w*.8,g.y+g.h*.24,g.x+g.w*1.05,g.y-g.h*.06,c.dark,3);
  out+=g.face(g.x+g.w*.66,g.y+g.h*.36,Math.min(g.w,g.h)*.7);
  return out;},
turtle:function(g){var c=g.c,out='';
  out+=g.C(g.x+g.w*.88,g.cy-g.h*.08,g.h*.17,c.sub);
  out+=g.E(g.cx-g.w*.04,g.cy,g.w*.42,g.h*.34,c.main);
  out+=g.E(g.cx-g.w*.04,g.cy,g.w*.3,g.h*.24,c.sub);
  for(var i=0;i<5;i++)out+=g.C(g.cx-g.w*.04+Math.cos(i/5*6.28)*g.w*.17,g.cy+Math.sin(i/5*6.28)*g.h*.13,g.h*.09,c.acc,'opacity=".7"');
  [-.3,.24].forEach(function(off){out+=g.E(g.cx+off*g.w,g.cy+g.h*.36,g.w*.11,g.h*.1,c.sub);});
  out+=g.face(g.x+g.w*.88,g.cy-g.h*.1,g.h*.55,{eyes:1});
  return out;},
frog:function(g){var c=g.c,out='';
  out+=g.E(g.cx,g.cy+g.h*.1,g.w*.44,g.h*.36,c.main);
  out+=g.E(g.cx,g.cy+g.h*.24,g.w*.3,g.h*.22,c.light);
  [-1,1].forEach(function(sgn){
    out+=g.C(g.cx+sgn*g.w*.24,g.y+g.h*.16,g.h*.15,'#fff');
    out+=g.C(g.cx+sgn*g.w*.24,g.y+g.h*.16,g.h*.07,c.dark);
    out+=g.E(g.cx+sgn*g.w*.42,g.cy+g.h*.4,g.w*.14,g.h*.1,c.sub);
  });
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.cy+g.h*.06)+' Q'+n1(g.cx)+' '+n1(g.cy+g.h*.3)+' '+n1(g.cx+g.w*.2)+' '+n1(g.cy+g.h*.06),null);
  out+=g.C(g.cx-g.w*.3,g.cy+g.h*.14,9,c.pink,'opacity=".5"')+g.C(g.cx+g.w*.3,g.cy+g.h*.14,9,c.pink,'opacity=".5"');
  return out+g.accessory(g.cx,g.y+g.h*.02,12);},
snake:function(g){var c=g.c,out='';
  out+='<path d="M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.85)+' Q'+n1(g.x+g.w*.5)+' '+n1(g.y+g.h*.55)+' '+n1(g.x+g.w*.28)+' '+n1(g.y+g.h*.42)+' Q'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.28)+' '+n1(g.x+g.w*.42)+' '+n1(g.y+g.h*.22)+' L'+n1(g.x+g.w*.72)+' '+n1(g.y+g.h*.2)+'" stroke="'+c.main+'" stroke-width="'+n1(g.h*.24)+'" fill="none" stroke-linecap="round"/>';
  out+='<path d="M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.85)+' Q'+n1(g.x+g.w*.5)+' '+n1(g.y+g.h*.55)+' '+n1(g.x+g.w*.28)+' '+n1(g.y+g.h*.42)+' Q'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.28)+' '+n1(g.x+g.w*.42)+' '+n1(g.y+g.h*.22)+'" stroke="'+c.acc+'" stroke-width="'+n1(g.h*.07)+'" fill="none" stroke-linecap="round" stroke-dasharray="2 16" opacity=".8"/>';
  out+=g.E(g.x+g.w*.8,g.y+g.h*.2,g.w*.17,g.h*.15,c.main);
  out+=g.L(g.x+g.w*.95,g.y+g.h*.22,g.x+g.w*1.08,g.y+g.h*.22,c.pink,4);
  out+=g.L(g.x+g.w*1.08,g.y+g.h*.22,g.x+g.w*1.14,g.y+g.h*.15,c.pink,3)+g.L(g.x+g.w*1.08,g.y+g.h*.22,g.x+g.w*1.14,g.y+g.h*.29,c.pink,3);
  out+=g.face(g.x+g.w*.8,g.y+g.h*.16,g.h*.6,{eyes:1});
  return out;},
dino:function(g){var c=g.c,x=g.x,y=g.y,w=g.w,h=g.h,out='';
  out+=g.P('M'+n1(x+w*.06)+' '+n1(y+h*.78)+' Q'+n1(x+w*.02)+' '+n1(y+h*.4)+' '+n1(x+w*.34)+' '+n1(y+h*.36)+' L'+n1(x+w*.6)+' '+n1(y+h*.3)+' Q'+n1(x+w*.66)+' '+n1(y+h*.06)+' '+n1(x+w*.84)+' '+n1(y+h*.1)+' Q'+n1(x+w*1.0)+' '+n1(y+h*.16)+' '+n1(x+w*.94)+' '+n1(y+h*.34)+' L'+n1(x+w*.78)+' '+n1(y+h*.42)+' L'+n1(x+w*.8)+' '+n1(y+h*.78)+'Z',c.main);
  for(var i=0;i<4;i++){var sx=x+w*(.18+.13*i);
    out+=g.P('M'+n1(sx)+' '+n1(y+h*.36)+' L'+n1(sx+w*.05)+' '+n1(y+h*.14)+' L'+n1(sx+w*.11)+' '+n1(y+h*.34)+'Z',c.acc);}
  if(g.pr.wing)out+='<path class="kl-flap" d="M'+n1(x+w*.42)+' '+n1(y+h*.4)+' Q'+n1(x+w*.18)+' '+n1(y-h*.08)+' '+n1(x+w*.04)+' '+n1(y+h*.14)+' Q'+n1(x+w*.26)+' '+n1(y+h*.3)+' '+n1(x+w*.42)+' '+n1(y+h*.4)+'Z" fill="'+c.sub+'" stroke="'+c.dark+'" stroke-width="3.5"/>';
  if(g.pr.horn){out+=g.P('M'+n1(x+w*.74)+' '+n1(y+h*.12)+' L'+n1(x+w*.68)+' '+n1(y-h*.08)+' L'+n1(x+w*.84)+' '+n1(y+h*.06)+'Z',c.light);
    out+=g.P('M'+n1(x+w*.88)+' '+n1(y+h*.14)+' L'+n1(x+w*.9)+' '+n1(y-h*.04)+' L'+n1(x+w*.98)+' '+n1(y+h*.12)+'Z',c.light);}
  out+=g.E(x+w*.5,y+h*.6,w*.17,h*.2,c.light);
  out+=g.L(x+w*.3,y+h*.78,x+w*.3,y+h*.96,c.dark,9)+g.L(x+w*.66,y+h*.78,x+w*.66,y+h*.96,c.dark,9);
  var td='M'+n1(x+w*.8)+' '+n1(y+h*.36);
  for(var ti=0;ti<3;ti++)td+=' l'+n1(w*.04)+' '+n1(h*.07)+' l'+n1(w*.04)+' '+n1(-h*.07);
  out+=g.P(td+'Z','#fff');
  out+=g.face(x+w*.82,y+h*.2,Math.min(w,h)*.62,{eyes:1,mouth:'smile'});
  return out;},
insect:function(g){var c=g.c,pr=g.pr,out='';
  if(pr.wings===4){
    [-1,1].forEach(function(sgn){
      out+='<path class="kl-flap" d="M'+n1(g.cx)+' '+n1(g.cy-g.h*.1)+' Q'+n1(g.cx+sgn*g.w*.55)+' '+n1(g.y-g.h*.06)+' '+n1(g.cx+sgn*g.w*.5)+' '+n1(g.cy+g.h*.05)+' Q'+n1(g.cx+sgn*g.w*.25)+' '+n1(g.cy+g.h*.12)+' '+n1(g.cx)+' '+n1(g.cy+g.h*.05)+'Z" fill="'+c.acc+'" stroke="'+c.dark+'" stroke-width="3" opacity=".85"/>';
      out+='<path class="kl-flap" d="M'+n1(g.cx)+' '+n1(g.cy+g.h*.08)+' Q'+n1(g.cx+sgn*g.w*.48)+' '+n1(g.cy+g.h*.12)+' '+n1(g.cx+sgn*g.w*.4)+' '+n1(g.y+g.h*.96)+' Q'+n1(g.cx+sgn*g.w*.16)+' '+n1(g.cy+g.h*.34)+' '+n1(g.cx)+' '+n1(g.cy+g.h*.2)+'Z" fill="'+c.sub+'" stroke="'+c.dark+'" stroke-width="3" opacity=".8"/>';
    });
  }else if(pr.wings===2){
    [-1,1].forEach(function(sgn){
      out+='<ellipse class="kl-flap" cx="'+n1(g.cx+sgn*g.w*.3)+'" cy="'+n1(g.y+g.h*.22)+'" rx="'+n1(g.w*.26)+'" ry="'+n1(g.h*.14)+'" fill="#ffffff" stroke="'+c.dark+'" stroke-width="3" opacity=".75" transform="rotate('+(sgn*-24)+' '+n1(g.cx+sgn*g.w*.3)+' '+n1(g.y+g.h*.22)+')"/>';
    });
  }
  if(pr.legs){[-1,1].forEach(function(sgn){var nl=pr.legs/2;
    for(var i=0;i<nl;i++)out+=g.P('M'+n1(g.cx+sgn*g.w*.16)+' '+n1(g.cy+g.h*(i*.14-.1))+' L'+n1(g.cx+sgn*g.w*.52)+' '+n1(g.cy+g.h*(i*.2-.06)),null);});}
  if(pr.segments===3){
    out+=g.C(g.cx-g.w*.3,g.cy+g.h*.06,g.h*.2,c.main)+g.C(g.cx,g.cy,g.h*.24,c.main)+g.C(g.cx+g.w*.3,g.cy-g.h*.04,g.h*.27,c.main);
  }else if(pr.shell==='spots'){
    out+=g.C(g.cx,g.cy,g.h*.42,c.main);
    out+=g.L(g.cx,g.y+g.h*.1,g.cx,g.y+g.h*.92,c.dark,4);
    for(var si=0;si<6;si++)out+=g.C(g.cx+g.range(-.55,.55)*g.h*.62,g.cy+g.range(-.55,.55)*g.h*.62,g.range(5,9),c.dark,'opacity=".8"');
  }else{
    out+=g.E(g.cx,g.cy+g.h*.06,g.w*.3,g.h*.4,c.main);
    if(pr.stripes)for(var ti=0;ti<3;ti++)out+='<path d="M'+n1(g.cx-g.w*.28)+' '+n1(g.cy+g.h*(ti*.18-.08))+' Q'+n1(g.cx)+' '+n1(g.cy+g.h*(ti*.18+.02))+' '+n1(g.cx+g.w*.28)+' '+n1(g.cy+g.h*(ti*.18-.08))+'" stroke="'+c.dark+'" stroke-width="7" fill="none" opacity=".6"/>';
  }
  if(pr.horn==='big')out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.12)+' Q'+n1(g.cx+g.w*.06)+' '+n1(g.y-g.h*.22)+' '+n1(g.cx+g.w*.3)+' '+n1(g.y-g.h*.16),null)+
    '<path d="M'+n1(g.cx)+' '+n1(g.y+g.h*.14)+' Q'+n1(g.cx+g.w*.05)+' '+n1(g.y-g.h*.18)+' '+n1(g.cx+g.w*.27)+' '+n1(g.y-g.h*.13)+'" stroke="'+c.dark+'" stroke-width="9" fill="none" stroke-linecap="round"/>';
  if(pr.horn==='pincer'){[-1,1].forEach(function(sgn){
    out+='<path d="M'+n1(g.cx+sgn*g.w*.1)+' '+n1(g.y+g.h*.14)+' Q'+n1(g.cx+sgn*g.w*.34)+' '+n1(g.y-g.h*.14)+' '+n1(g.cx+sgn*g.w*.2)+' '+n1(g.y-g.h*.3)+'" stroke="'+c.dark+'" stroke-width="9" fill="none" stroke-linecap="round"/>';});}
  if(pr.sting)out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.92)+' L'+n1(g.cx-g.w*.07)+' '+n1(g.y+g.h*.72)+' L'+n1(g.cx+g.w*.07)+' '+n1(g.y+g.h*.72)+'Z',c.dark);
  out+=g.L(g.cx-g.w*.1,g.y+g.h*.14,g.cx-g.w*.3,g.y-g.h*.08,c.dark,3.5)+g.L(g.cx+g.w*.1,g.y+g.h*.14,g.cx+g.w*.3,g.y-g.h*.08,c.dark,3.5);
  out+=g.C(g.cx-g.w*.32,g.y-g.h*.1,6,c.acc)+g.C(g.cx+g.w*.32,g.y-g.h*.1,6,c.acc);
  out+=g.face(g.cx,g.cy-g.h*.08,Math.min(g.w,g.h)*.85,{eyes:pr.eyes||2});
  return out;},
snail:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.1)+' '+n1(g.y+g.h*.88)+' L'+n1(g.x+g.w*.86)+' '+n1(g.y+g.h*.88)+' Q'+n1(g.x+g.w*.98)+' '+n1(g.y+g.h*.88)+' '+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.6)+' L'+n1(g.x+g.w*.8)+' '+n1(g.y+g.h*.44)+' L'+n1(g.x+g.w*.66)+' '+n1(g.y+g.h*.7)+' L'+n1(g.x+g.w*.3)+' '+n1(g.y+g.h*.72)+'Z',c.sub);
  out+=g.C(g.x+g.w*.36,g.y+g.h*.44,g.h*.36,c.main);
  out+='<path d="M'+n1(g.x+g.w*.36)+' '+n1(g.y+g.h*.44)+' m'+n1(-g.h*.05)+' 0 a'+n1(g.h*.05)+' '+n1(g.h*.05)+' 0 1 1 '+n1(g.h*.1)+' 0 a'+n1(g.h*.13)+' '+n1(g.h*.13)+' 0 1 1 '+n1(-g.h*.26)+' 0 a'+n1(g.h*.22)+' '+n1(g.h*.22)+' 0 1 1 '+n1(g.h*.44)+' 0" fill="none" stroke="'+c.dark+'" stroke-width="3.5"/>';
  out+=g.L(g.x+g.w*.82,g.y+g.h*.46,g.x+g.w*.78,g.y+g.h*.16,c.dark,4)+g.L(g.x+g.w*.9,g.y+g.h*.48,g.x+g.w*.94,g.y+g.h*.18,c.dark,4);
  out+=g.C(g.x+g.w*.78,g.y+g.h*.13,7,'#fff')+g.C(g.x+g.w*.95,g.y+g.h*.15,7,'#fff');
  out+=g.C(g.x+g.w*.78,g.y+g.h*.13,3,c.dark)+g.C(g.x+g.w*.95,g.y+g.h*.15,3,c.dark);
  out+=g.face(g.x+g.w*.84,g.y+g.h*.62,g.h*.55,{eyes:1});
  return out;}
};
Object.assign(BUILDERS,{
tree:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.09)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.05)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx+g.w*.05)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx+g.w*.09)+' '+n1(g.y+g.h)+'Z','#8a5a2b');
  if(g.pr.canopy==='tri'){
    for(var i=0;i<3;i++){var ty=g.y+g.h*(.02+.2*i),tw=g.w*(.34+.16*i);
      out+=g.P('M'+n1(g.cx)+' '+n1(ty)+' L'+n1(g.cx+tw)+' '+n1(ty+g.h*.34)+' L'+n1(g.cx-tw)+' '+n1(ty+g.h*.34)+'Z',c.main);}
  }else{
    for(var j=0;j<7;j++){var a=j/7*Math.PI*2;
      out+=g.C(g.cx+Math.cos(a)*g.w*.3,g.y+g.h*.34+Math.sin(a)*g.h*.2,g.w*.24,c.main);}
    out+=g.C(g.cx,g.y+g.h*.32,g.w*.3,c.main);
    if(g.pr.petal)for(var k=0;k<8;k++)out+=g.C(g.cx+g.range(-.42,.42)*g.w,g.y+g.h*g.range(.1,.55),g.range(4,8),c.pink,'opacity=".85"');
    else for(var m=0;m<5;m++)out+=g.C(g.cx+g.range(-.4,.4)*g.w,g.y+g.h*g.range(.12,.52),6,c.acc);
  }
  out+=g.face(g.cx,g.y+g.h*.36,Math.min(g.w,g.h)*.8);
  return out;},
flower:function(g){var c=g.c,out='',fy=g.y+g.h*.3;
  out+=g.P('M'+n1(g.cx)+' '+n1(fy)+' Q'+n1(g.cx+g.w*.08)+' '+n1(g.y+g.h*.66)+' '+n1(g.cx)+' '+n1(g.y+g.h),null)+
    '<path d="M'+n1(g.cx)+' '+n1(fy)+' Q'+n1(g.cx+g.w*.08)+' '+n1(g.y+g.h*.66)+' '+n1(g.cx)+' '+n1(g.y+g.h)+'" stroke="#2e9e4f" stroke-width="6" fill="none" stroke-linecap="round"/>';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.72)+' Q'+n1(g.cx-g.w*.42)+' '+n1(g.y+g.h*.58)+' '+n1(g.cx-g.w*.46)+' '+n1(g.y+g.h*.82)+' Q'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.9)+' '+n1(g.cx)+' '+n1(g.y+g.h*.72)+'Z','#2e9e4f');
  if(g.pr.petals==='cup'){
    out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(fy-g.h*.22)+' Q'+n1(g.cx-g.w*.34)+' '+n1(fy+g.h*.2)+' '+n1(g.cx)+' '+n1(fy+g.h*.24)+' Q'+n1(g.cx+g.w*.34)+' '+n1(fy+g.h*.2)+' '+n1(g.cx+g.w*.3)+' '+n1(fy-g.h*.22)+' L'+n1(g.cx+g.w*.14)+' '+n1(fy-g.h*.08)+' L'+n1(g.cx)+' '+n1(fy-g.h*.24)+' L'+n1(g.cx-g.w*.14)+' '+n1(fy-g.h*.08)+'Z',c.main);
  }else if(g.pr.petals==='spiral'){
    out+=g.C(g.cx,fy,g.w*.36,c.main);
    out+='<path d="M'+n1(g.cx)+' '+n1(fy)+' m-4 0 a4 4 0 1 1 8 0 a10 10 0 1 1 -20 0 a18 18 0 1 1 36 0 a27 27 0 1 1 -54 0" fill="none" stroke="'+c.dark+'" stroke-width="3" opacity=".55"/>';
  }else{
    var n=g.pr.petals==='many'?14:g.pr.petals==='thin'?16:(g.pr.petals||6);
    for(var i=0;i<n;i++){var a=i/n*Math.PI*2;
      out+=g.E(g.cx+Math.cos(a)*g.w*.32,fy+Math.sin(a)*g.h*.2,g.w*.17,g.h*.1,c.main,'transform="rotate('+n1(a*180/Math.PI)+' '+n1(g.cx+Math.cos(a)*g.w*.32)+' '+n1(fy+Math.sin(a)*g.h*.2)+')"');}
    out+=g.C(g.cx,fy,g.pr.center==='big'?g.w*.26:g.w*.19,g.pr.center==='big'?'#8a5a2b':'#f4c542');
  }
  out+=g.face(g.cx,fy,Math.min(g.w,g.h)*.62);
  return out;},
leaf:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y)+' Q'+n1(g.x+g.w)+' '+n1(g.y+g.h*.3)+' '+n1(g.cx+g.w*.1)+' '+n1(g.y+g.h*.86)+' Q'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.62)+' '+n1(g.cx)+' '+n1(g.y)+'Z',c.main);
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx+g.w*.06)+' '+n1(g.y+g.h*.5)+' '+n1(g.cx+g.w*.02)+' '+n1(g.y+g.h),null);
  out+=g.face(g.cx+g.w*.05,g.y+g.h*.42,Math.min(g.w,g.h)*.7);
  return out;},
mushroom:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.2,g.y+g.h*.5,g.w*.4,g.h*.48,c.light,14);
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.x+g.w*.06)+' '+n1(g.y)+' '+n1(g.cx)+' '+n1(g.y)+' Q'+n1(g.x+g.w*.94)+' '+n1(g.y)+' '+n1(g.x+g.w)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.64)+' '+n1(g.x)+' '+n1(g.y+g.h*.52)+'Z',c.main);
  for(var i=0;i<5;i++)out+=g.C(g.cx+g.range(-.38,.38)*g.w,g.y+g.h*g.range(.14,.42),g.range(5,11),'#ffffff','opacity=".9"');
  out+=g.face(g.cx,g.y+g.h*.72,Math.min(g.w,g.h)*.7);
  return out;},
acorn:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.34)+' Q'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.82)+' '+n1(g.cx)+' '+n1(g.y+g.h)+' Q'+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.82)+' '+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.34)+'Z',c.main);
  out+=g.P('M'+n1(g.cx-g.w*.44)+' '+n1(g.y+g.h*.36)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.02)+' '+n1(g.cx+g.w*.44)+' '+n1(g.y+g.h*.36)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.5)+' '+n1(g.cx-g.w*.44)+' '+n1(g.y+g.h*.36)+'Z',c.sub);
  if(g.pr.scales)for(var i=0;i<4;i++)out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*(.48+.13*i))+' Q'+n1(g.cx)+' '+n1(g.y+g.h*(.58+.13*i))+' '+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*(.48+.13*i)),null);
  out+=g.L(g.cx,g.y+g.h*.1,g.cx+g.w*.14,g.y-g.h*.06,c.dark,5);
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.72);
  return out;},
cactus:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.2,g.y,g.w*.4,g.h,'#2e9e4f',g.w*.2);
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.42)+' h'+n1(-g.w*.22)+' v'+n1(-g.h*.2),null)+
    '<path d="M'+n1(g.cx-g.w*.18)+' '+n1(g.y+g.h*.42)+' h'+n1(-g.w*.2)+' v'+n1(-g.h*.18)+'" stroke="#2e9e4f" stroke-width="'+n1(g.w*.17)+'" fill="none" stroke-linecap="round"/>';
  out+='<path d="M'+n1(g.cx+g.w*.18)+' '+n1(g.y+g.h*.55)+' h'+n1(g.w*.2)+' v'+n1(-g.h*.22)+'" stroke="#2e9e4f" stroke-width="'+n1(g.w*.17)+'" fill="none" stroke-linecap="round"/>';
  out+=g.accessory(g.cx,g.y+2,13);
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.8);
  return out;},
bamboo:function(g){var c=g.c,out='';
  [-.22,.16].forEach(function(off,idx){
    var bx=g.cx+off*g.w,bh=g.h*(idx?.82:1),by=g.y+g.h-bh;
    out+=g.R(bx-g.w*.13,by,g.w*.26,bh,'#2e9e4f',10);
    for(var i=1;i<4;i++)out+=g.L(bx-g.w*.13,by+bh*i/4,bx+g.w*.13,by+bh*i/4,c.dark,3.5);
    out+=g.P('M'+n1(bx)+' '+n1(by+6)+' Q'+n1(bx+g.w*.42)+' '+n1(by-g.h*.08)+' '+n1(bx+g.w*.5)+' '+n1(by+g.h*.08)+' Q'+n1(bx+g.w*.2)+' '+n1(by+g.h*.1)+' '+n1(bx)+' '+n1(by+6)+'Z','#57b25e');
  });
  out+=g.face(g.cx-g.w*.22,g.y+g.h*.42,Math.min(g.w,g.h)*.66);
  return out;},
grass:function(g){var c=g.c,out='';
  for(var i=0;i<9;i++){var gx=g.x+g.w*(.06+.11*i),gh=g.h*g.range(.55,1);
    out+=g.P('M'+n1(gx-g.w*.045)+' '+n1(g.y+g.h)+' Q'+n1(gx+g.range(-14,14))+' '+n1(g.y+g.h-gh*.6)+' '+n1(gx+g.range(-20,20))+' '+n1(g.y+g.h-gh)+' Q'+n1(gx+g.w*.05)+' '+n1(g.y+g.h-gh*.55)+' '+n1(gx+g.w*.045)+' '+n1(g.y+g.h)+'Z',i%2?'#2e9e4f':'#57b25e');}
  out+=g.face(g.cx,g.y+g.h*.68,Math.min(g.w,g.h)*.8);
  return out;},
sun:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.34;
  for(var i=0;i<12;i++){var a=i/12*Math.PI*2;
    out+=g.L(g.cx+Math.cos(a)*r*1.12,g.cy+Math.sin(a)*r*1.12,g.cx+Math.cos(a)*r*1.5,g.cy+Math.sin(a)*r*1.5,'#f4a259',7);}
  out+=g.C(g.cx,g.cy,r,'#f4c542');
  out+=g.face(g.cx,g.cy,r*1.7);
  return out;},
moon:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.44;
  out+=g.P('M'+n1(g.cx+r*.62)+' '+n1(g.cy-r)+' A'+n1(r)+' '+n1(r)+' 0 1 0 '+n1(g.cx+r*.62)+' '+n1(g.cy+r)+' A'+n1(r*.78)+' '+n1(r*.78)+' 0 1 1 '+n1(g.cx+r*.62)+' '+n1(g.cy-r)+'Z','#f4c542');
  out+=g.star(g.cx+r*.72,g.cy-r*.62,13,c.acc)+g.star(g.cx+r*.9,g.cy+r*.3,9,c.acc);
  out+=g.face(g.cx-r*.28,g.cy,r*1.25,{mouth:'cat'});
  return out;},
star:function(g){var c=g.c,out='';
  out+=g.star(g.cx,g.cy,Math.min(g.w,g.h)*.5,'#f4c542',g.pr.points||5);
  out+=g.face(g.cx,g.cy+4,Math.min(g.w,g.h)*.72);
  return out+g.accessory(g.cx+g.w*.3,g.y+8,11);},
cloud:function(g){var c=g.c,out='';
  out+=g.E(g.cx-g.w*.24,g.cy+g.h*.08,g.w*.28,g.h*.3,'#ffffff');
  out+=g.E(g.cx+g.w*.05,g.cy-g.h*.1,g.w*.32,g.h*.38,'#ffffff');
  out+=g.E(g.cx+g.w*.3,g.cy+g.h*.1,g.w*.24,g.h*.26,'#ffffff');
  out+=g.R(g.cx-g.w*.44,g.cy+g.h*.06,g.w*.88,g.h*.3,'#ffffff',g.h*.15);
  out+=g.face(g.cx,g.cy+g.h*.08,Math.min(g.w,g.h)*.85);
  return out;},
rainbow:function(g){var c=g.c,out='',cols=['#e5484d','#f4a259','#f4c542','#57b25e','#3a7bd5','#7b4ba8'];
  for(var i=0;i<cols.length;i++){
    var r=g.w*.48-i*g.h*.09;
    out+='<path d="M'+n1(g.cx-r)+' '+n1(g.y+g.h*.92)+' A'+n1(r)+' '+n1(r*.82)+' 0 0 1 '+n1(g.cx+r)+' '+n1(g.y+g.h*.92)+'" fill="none" stroke="'+cols[i]+'" stroke-width="'+n1(g.h*.085)+'"/>';
  }
  out+=BUILDERS.cloud({x:g.x-g.w*.06,y:g.y+g.h*.62,w:g.w*.42,h:g.h*.4,cx:g.x+g.w*.15,cy:g.y+g.h*.82,c:c,pr:{},range:g.range,pick:g.pick,chance:g.chance,
    E:g.E,C:g.C,R:g.R,P:g.P,L:g.L,face:function(){return '';},star:g.star,heart:g.heart,pattern:g.pattern,accessory:function(){return '';},wheel:g.wheel});
  out+=g.face(g.cx,g.y+g.h*.52,Math.min(g.w,g.h)*.8);
  return out;},
snowman:function(g){var c=g.c,out='';
  if(g.pr.ears==='long'){
    out+=g.E(g.cx-g.w*.16,g.y+g.h*.1,g.w*.1,g.h*.16,'#ffffff','transform="rotate(-10 '+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.1)+')"');
    out+=g.E(g.cx+g.w*.16,g.y+g.h*.1,g.w*.1,g.h*.16,'#ffffff','transform="rotate(10 '+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.1)+')"');
  }
  out+=g.C(g.cx,g.y+g.h*.72,g.w*.42,'#ffffff');
  out+=g.C(g.cx,g.y+g.h*.34,g.w*.3,'#ffffff');
  out+=g.R(g.cx-g.w*.3,g.y+g.h*.5,g.w*.6,g.h*.09,c.pink,8);
  out+=g.C(g.cx,g.y+g.h*.68,5,c.dark)+g.C(g.cx,g.y+g.h*.8,5,c.dark);
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.36)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.42)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.44)+'Z','#f4a259');
  out+=g.face(g.cx-g.w*.06,g.y+g.h*.3,Math.min(g.w,g.h)*.66,{mouth:'smile'});
  return out;},
snowflake:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.48;
  for(var i=0;i<6;i++){var a=i/6*Math.PI*2,ex=g.cx+Math.cos(a)*r,ey=g.cy+Math.sin(a)*r;
    out+=g.L(g.cx,g.cy,ex,ey,c.sub,6);
    [-.6,.6].forEach(function(off){
      var bx=g.cx+Math.cos(a)*r*.62,by=g.cy+Math.sin(a)*r*.62;
      out+=g.L(bx,by,bx+Math.cos(a+off)*r*.3,by+Math.sin(a+off)*r*.3,c.sub,5);
    });
  }
  out+=g.C(g.cx,g.cy,r*.3,'#ffffff');
  out+=g.face(g.cx,g.cy,r*.95);
  return out;},
rain:function(g){var c=g.c,out='';
  out+=BUILDERS.cloud(Object.assign({},g,{y:g.y,h:g.h*.55,cy:g.y+g.h*.3,face:function(){return '';} }));
  for(var i=0;i<6;i++){var rx=g.x+g.w*(.14+.14*i);
    out+=g.L(rx,g.y+g.h*.62,rx-g.w*.05,g.y+g.h*.86,'#3a7bd5',6);}
  out+=g.face(g.cx,g.y+g.h*.3,Math.min(g.w,g.h)*.75);
  return out;},
lightning:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx+g.w*.22)+' '+n1(g.y)+' L'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.55)+' L'+n1(g.cx-g.w*.02)+' '+n1(g.y+g.h*.55)+' L'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h)+' L'+n1(g.cx+g.w*.38)+' '+n1(g.y+g.h*.4)+' L'+n1(g.cx+g.w*.04)+' '+n1(g.y+g.h*.4)+'Z','#f4c542');
  out+=g.face(g.cx,g.y+g.h*.44,Math.min(g.w,g.h)*.7);
  return out;},
wave:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h*.92)+' L'+n1(g.x)+' '+n1(g.y+g.h*.55)+' Q'+n1(g.x+g.w*.3)+' '+n1(g.y+g.h*.1)+' '+n1(g.x+g.w*.62)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.x+g.w*.95)+' '+n1(g.y+g.h*.24)+' '+n1(g.x+g.w*.9)+' '+n1(g.y+g.h*.5)+' Q'+n1(g.x+g.w*.78)+' '+n1(g.y+g.h*.34)+' '+n1(g.x+g.w*.66)+' '+n1(g.y+g.h*.48)+' Q'+n1(g.x+g.w*.8)+' '+n1(g.y+g.h*.66)+' '+n1(g.x+g.w)+' '+n1(g.y+g.h*.72)+' L'+n1(g.x+g.w)+' '+n1(g.y+g.h*.92)+'Z','#3a7bd5');
  out+=g.C(g.x+g.w*.66,g.y+g.h*.2,10,'#ffffff')+g.C(g.x+g.w*.82,g.y+g.h*.3,8,'#ffffff')+g.C(g.x+g.w*.5,g.y+g.h*.14,7,'#ffffff');
  out+=g.face(g.x+g.w*.4,g.y+g.h*.58,Math.min(g.w,g.h)*.85);
  return out;},
mountain:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.14)+' L'+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.44)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.26)+' L'+n1(g.x+g.w)+' '+n1(g.y+g.h)+'Z',c.sub);
  out+=g.P('M'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.14)+' L'+n1(g.cx+g.w*.02)+' '+n1(g.y+g.h*.3)+' L'+n1(g.cx-g.w*.06)+' '+n1(g.y+g.h*.36)+' L'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.28)+' L'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.34)+'Z','#ffffff');
  if(g.pr.lava){
    out+=g.P('M'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.14)+' q'+n1(g.w*.04)+' '+n1(g.h*.3)+' '+n1(-g.w*.02)+' '+n1(g.h*.52),'#e5484d');
    out+='<path d="M'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.16)+' q'+n1(g.w*.05)+' '+n1(g.h*.28)+' '+n1(-g.w*.01)+' '+n1(g.h*.5)+'" stroke="#e5484d" stroke-width="8" fill="none" stroke-linecap="round"/>';
    out+=g.C(g.cx-g.w*.1,g.y+g.h*.02,9,'#9aa5b1','opacity=".8"')+g.C(g.cx+g.w*.02,g.y-g.h*.08,12,'#9aa5b1','opacity=".6"');
  }
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.85);
  return out;},
island:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h*.78)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.44)+' '+n1(g.x+g.w)+' '+n1(g.y+g.h*.78)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.96)+' '+n1(g.x)+' '+n1(g.y+g.h*.78)+'Z','#f4d58a');
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx+g.w*.05)+' '+n1(g.y+g.h*.3)+' '+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.14),null)+
    '<path d="M'+n1(g.cx)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx+g.w*.05)+' '+n1(g.y+g.h*.3)+' '+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.14)+'" stroke="#8a5a2b" stroke-width="8" fill="none" stroke-linecap="round"/>';
  for(var i=0;i<5;i++){var a=Math.PI*(.05+.22*i);
    out+='<path d="M'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.14)+' Q'+n1(g.cx+g.w*.16+Math.cos(a)*g.w*.3)+' '+n1(g.y+g.h*.14-Math.sin(a)*g.h*.24)+' '+n1(g.cx+g.w*.16+Math.cos(a)*g.w*.42)+' '+n1(g.y+g.h*.14-Math.sin(a)*g.h*.1+g.h*.14)+'" stroke="#2e9e4f" stroke-width="7" fill="none" stroke-linecap="round"/>';}
  out+=g.P('M'+n1(g.x+g.w*.04)+' '+n1(g.y+g.h*.94)+' q'+n1(g.w*.12)+' '+n1(-g.h*.08)+' '+n1(g.w*.24)+' 0 q'+n1(g.w*.12)+' '+n1(g.h*.08)+' '+n1(g.w*.24)+' 0 q'+n1(g.w*.12)+' '+n1(-g.h*.08)+' '+n1(g.w*.24)+' 0',null);
  out+=g.face(g.cx-g.w*.18,g.y+g.h*.68,Math.min(g.w,g.h)*.7);
  return out;},
waterfall:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h)+' L'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h)+'Z',c.sub);
  out+=g.P('M'+n1(g.x+g.w)+' '+n1(g.y+g.h)+' L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h)+'Z',c.sub);
  out+=g.R(g.cx-g.w*.16,g.y+g.h*.18,g.w*.32,g.h*.72,'#7fc8e8',6);
  for(var i=0;i<3;i++)out+=g.L(g.cx-g.w*.08+i*g.w*.08,g.y+g.h*.26,g.cx-g.w*.08+i*g.w*.08,g.y+g.h*.82,'#ffffff',4);
  out+=g.E(g.cx,g.y+g.h*.94,g.w*.34,g.h*.09,'#7fc8e8');
  out+=g.face(g.cx,g.y+g.h*.5,Math.min(g.w,g.h)*.66);
  return out;},
planet:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.36;
  if(g.pr.ring==='big')out+=g.E(g.cx,g.cy,g.w*.52,g.h*.17,'none','stroke="'+c.acc+'" stroke-width="10" transform="rotate(-14 '+n1(g.cx)+' '+n1(g.cy)+')"');
  out+=g.C(g.cx,g.cy,r,c.main);
  out+=g.P('M'+n1(g.cx-r)+' '+n1(g.cy-r*.3)+' Q'+n1(g.cx)+' '+n1(g.cy-r*.05)+' '+n1(g.cx+r)+' '+n1(g.cy-r*.3),null);
  out+=g.C(g.cx-r*.45,g.cy+r*.4,r*.16,c.sub,'opacity=".7"')+g.C(g.cx+r*.5,g.cy+r*.55,r*.12,c.sub,'opacity=".7"');
  if(g.pr.ring!=='big')out+=g.E(g.cx,g.cy,g.w*.5,g.h*.15,'none','stroke="'+c.acc+'" stroke-width="7" transform="rotate(-14 '+n1(g.cx)+' '+n1(g.cy)+')"');
  out+=g.face(g.cx,g.cy-r*.08,r*1.5);
  return out;},
comet:function(g){var c=g.c,out='';
  if(g.pr.rock){
    out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.22)+' L'+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.12)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.44)+' L'+n1(g.cx+g.w*.12)+' '+n1(g.y+g.h*.74)+' L'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h*.66)+' L'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.4)+'Z','#9aa5b1');
    out+=g.C(g.cx-g.w*.08,g.y+g.h*.38,9,'#7d8794')+g.C(g.cx+g.w*.12,g.y+g.h*.56,7,'#7d8794');
  }else{
    out+=g.star(g.cx+g.w*.18,g.y+g.h*.34,g.h*.3,'#f4c542');
    out+=g.C(g.cx+g.w*.18,g.y+g.h*.34,g.h*.17,c.main);
  }
  for(var i=0;i<3;i++)out+='<path d="M'+n1(g.cx+g.w*.02)+' '+n1(g.y+g.h*(.24+.12*i))+' Q'+n1(g.x+g.w*.24)+' '+n1(g.y+g.h*(.3+.14*i))+' '+n1(g.x+g.w*.02)+' '+n1(g.y+g.h*(.42+.16*i))+'" stroke="'+c.acc+'" stroke-width="'+n1(7-i*1.5)+'" fill="none" stroke-linecap="round" opacity="'+(0.85-i*.22)+'"/>';
  out+=g.face(g.cx+g.w*.1,g.y+g.h*.42,Math.min(g.w,g.h)*.7);
  return out;},
fruit:function(g){var c=g.c,pr=g.pr,out='';
  var shape=pr.shape;
  if(shape==='tri')out+=g.P('M'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.24)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.1)+' '+n1(g.cx+g.w*.4)+' '+n1(g.y+g.h*.24)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.72)+' '+n1(g.cx)+' '+n1(g.y+g.h)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.72)+' '+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.24)+'Z',c.main);
  else if(shape==='pear')out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.2)+' '+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.cx+g.w*.52)+' '+n1(g.y+g.h*.72)+' '+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.92)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*1.02)+' '+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.92)+' Q'+n1(g.cx-g.w*.52)+' '+n1(g.y+g.h*.72)+' '+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h*.2)+' '+n1(g.cx)+' '+n1(g.y+g.h*.16)+'Z',c.main);
  else if(shape==='lemon')out+=g.P('M'+n1(g.x)+' '+n1(g.cy)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.08)+' '+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.14)+' Q'+n1(g.x+g.w)+' '+n1(g.cy)+' '+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.86)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.92)+' '+n1(g.x)+' '+n1(g.cy)+'Z',c.main);
  else out+=g.E(g.cx,g.cy+g.h*.06,g.w*.44,g.h*.42,c.main);
  if(pr.ribs)for(var i=-1;i<=1;i++)out+=g.P('M'+n1(g.cx+i*g.w*.22)+' '+n1(g.y+g.h*.14)+' Q'+n1(g.cx+i*g.w*.34)+' '+n1(g.cy)+' '+n1(g.cx+i*g.w*.22)+' '+n1(g.y+g.h*.92),null);
  if(pr.stripes==='wave')for(var j=-1;j<=1;j++)out+='<path d="M'+n1(g.cx+j*g.w*.24)+' '+n1(g.y+g.h*.16)+' q'+n1(g.w*.08)+' '+n1(g.h*.2)+' 0 '+n1(g.h*.38)+' q'+n1(-g.w*.08)+' '+n1(g.h*.18)+' 0 '+n1(g.h*.34)+'" stroke="#2e7d4f" stroke-width="6" fill="none" opacity=".65"/>';
  if(pr.net)for(var k=0;k<4;k++){out+=g.P('M'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*(.28+.18*k))+' Q'+n1(g.cx)+' '+n1(g.y+g.h*(.38+.18*k))+' '+n1(g.cx+g.w*.4)+' '+n1(g.y+g.h*(.28+.18*k)),null);
    out+=g.P('M'+n1(g.cx-g.w*.28+k*g.w*.19)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.cx-g.w*.2+k*g.w*.19)+' '+n1(g.cy)+' '+n1(g.cx-g.w*.28+k*g.w*.19)+' '+n1(g.y+g.h*.9),null);}
  if(pr.crease)out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.2)+' Q'+n1(g.cx+g.w*.06)+' '+n1(g.cy)+' '+n1(g.cx)+' '+n1(g.y+g.h*.9),null);
  if(pr.seeds)for(var s=0;s<9;s++)out+=g.E(g.cx+g.range(-.3,.3)*g.w,g.y+g.h*g.range(.34,.82),3,5,'#fff3c9');
  if(pr.cap)out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.3)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.02)+' '+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.3)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.44)+' '+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.3)+'Z','#2e9e4f');
  if(pr.leaf==='top'){for(var lf=0;lf<5;lf++){var la=Math.PI*(.1+.2*lf);
    out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx+Math.cos(la)*g.w*.4)+' '+n1(g.y+g.h*.2-Math.sin(la)*g.h*.18)+' L'+n1(g.cx+Math.cos(la+.3)*g.w*.24)+' '+n1(g.y+g.h*.2-Math.sin(la+.3)*g.h*.1)+'Z','#2e9e4f');}}
  if(pr.stem||pr.leaf===1){
    out+=g.L(g.cx,g.y+g.h*.18,g.cx+g.w*.06,g.y+g.h*.02,'#8a5a2b',6);
    if(pr.leaf===1)out+=g.P('M'+n1(g.cx+g.w*.05)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx+g.w*.42)+' '+n1(g.y-g.h*.1)+' '+n1(g.cx+g.w*.46)+' '+n1(g.y+g.h*.12)+' Q'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.2)+' '+n1(g.cx+g.w*.05)+' '+n1(g.y+g.h*.06)+'Z','#2e9e4f');
  }
  if(pr.stem==='curl')out+='<path d="M'+n1(g.cx)+' '+n1(g.y+g.h*.16)+' q'+n1(g.w*.16)+' '+n1(-g.h*.14)+' '+n1(g.w*.3)+' '+n1(-g.h*.06)+'" stroke="#8a5a2b" stroke-width="6" fill="none" stroke-linecap="round"/>';
  out+=g.face(g.cx,g.cy+g.h*.04,Math.min(g.w,g.h)*.82);
  return out;},
banana:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.14)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.x+g.w*.2)+' '+n1(g.y+g.h*.86)+' '+n1(g.x+g.w*.86)+' '+n1(g.y+g.h*.9)+' Q'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.9)+' '+n1(g.x+g.w*.9)+' '+n1(g.y+g.h*.8)+' Q'+n1(g.x+g.w*.42)+' '+n1(g.y+g.h*.72)+' '+n1(g.x+g.w*.34)+' '+n1(g.y+g.h*.12)+'Z','#f4c542');
  out+=g.P('M'+n1(g.x+g.w*.24)+' '+n1(g.y+g.h*.2)+' Q'+n1(g.x+g.w*.34)+' '+n1(g.y+g.h*.7)+' '+n1(g.x+g.w*.78)+' '+n1(g.y+g.h*.8),null);
  out+=g.face(g.x+g.w*.44,g.y+g.h*.52,Math.min(g.w,g.h)*.72);
  return out;},
grapes:function(g){var c=g.c,out='';
  out+=g.L(g.cx,g.y+g.h*.16,g.cx+g.w*.1,g.y,'#8a5a2b',6);
  out+=g.P('M'+n1(g.cx+g.w*.06)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx+g.w*.48)+' '+n1(g.y-g.h*.08)+' '+n1(g.cx+g.w*.5)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.22)+' '+n1(g.cx+g.w*.06)+' '+n1(g.y+g.h*.06)+'Z','#2e9e4f');
  var rows=[3,4,3,2,1];
  rows.forEach(function(n,r){
    for(var i=0;i<n;i++){
      var gx=g.cx+(i-(n-1)/2)*g.w*.27,gy=g.y+g.h*(.3+r*.16);
      out+=g.C(gx,gy,g.w*.15,c.main);
      out+=g.C(gx-g.w*.05,gy-g.h*.04,g.w*.045,'#ffffff','opacity=".65"');
    }
  });
  out+=g.face(g.cx,g.y+g.h*.5,Math.min(g.w,g.h)*.7);
  return out;},
cherry:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx-g.w*.1)+' '+n1(g.y+g.h*.3)+' '+n1(g.cx-g.w*.26)+' '+n1(g.y+g.h*.62),null);
  out+=g.P('M'+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.34)+' '+n1(g.cx+g.w*.28)+' '+n1(g.y+g.h*.56),null);
  out+=g.P('M'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.08)+' Q'+n1(g.cx+g.w*.56)+' '+n1(g.y-g.h*.06)+' '+n1(g.cx+g.w*.54)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.2)+' '+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.08)+'Z','#2e9e4f');
  out+=g.C(g.cx-g.w*.26,g.y+g.h*.76,g.w*.24,c.main)+g.C(g.cx+g.w*.28,g.y+g.h*.72,g.w*.26,c.main);
  out+=g.C(g.cx-g.w*.34,g.y+g.h*.68,6,'#ffffff','opacity=".7"')+g.C(g.cx+g.w*.2,g.y+g.h*.64,6,'#ffffff','opacity=".7"');
  out+=g.face(g.cx+g.w*.28,g.y+g.h*.72,Math.min(g.w,g.h)*.55,{eyes:1});
  return out;},
pineapple:function(g){var c=g.c,out='';
  for(var i=0;i<5;i++){var a=Math.PI*(.08+.21*i);
    out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+Math.cos(a)*g.w*.44)+' '+n1(g.y+g.h*.24-Math.sin(a)*g.h*.26)+' L'+n1(g.cx+Math.cos(a+.32)*g.w*.2)+' '+n1(g.y+g.h*.24-Math.sin(a+.32)*g.h*.12)+'Z','#2e9e4f');}
  out+=g.E(g.cx,g.y+g.h*.62,g.w*.4,g.h*.38,'#f4c542');
  for(var j=-2;j<=2;j++){
    out+=g.L(g.cx+j*g.w*.16-g.w*.14,g.y+g.h*.3,g.cx+j*g.w*.16+g.w*.14,g.y+g.h*.94,c.dark,2.5);
    out+=g.L(g.cx+j*g.w*.16+g.w*.14,g.y+g.h*.3,g.cx+j*g.w*.16-g.w*.14,g.y+g.h*.94,c.dark,2.5);
  }
  out+=g.face(g.cx,g.y+g.h*.6,Math.min(g.w,g.h)*.78);
  return out;},
carrot:function(g){var c=g.c,out='';
  for(var i=0;i<3;i++){var a=Math.PI*(.2+.3*i);
    out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.24)+' Q'+n1(g.cx+Math.cos(a)*g.w*.5)+' '+n1(g.y+g.h*.24-Math.sin(a)*g.h*.3)+' '+n1(g.cx+Math.cos(a)*g.w*.62)+' '+n1(g.y+g.h*.24-Math.sin(a)*g.h*.16)+' Q'+n1(g.cx+Math.cos(a)*g.w*.24)+' '+n1(g.y+g.h*.24-Math.sin(a)*g.h*.08)+' '+n1(g.cx)+' '+n1(g.y+g.h*.24)+'Z','#2e9e4f');}
  out+=g.P('M'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.26)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.16)+' '+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.26)+' L'+n1(g.cx+g.w*.06)+' '+n1(g.y+g.h)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*1.04)+' '+n1(g.cx-g.w*.06)+' '+n1(g.y+g.h)+'Z','#f4a259');
  for(var j=0;j<3;j++)out+=g.L(g.cx-g.w*(.2-.05*j),g.y+g.h*(.44+.16*j),g.cx+g.w*(.12-.03*j),g.y+g.h*(.44+.16*j),c.dark,3.5);
  out+=g.face(g.cx,g.y+g.h*.48,Math.min(g.w,g.h)*.7);
  return out;},
corn:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.3,g.y+g.h*.06,g.w*.6,g.h*.8,g.pr.plain?'#57b25e':'#f4c542',g.w*.3);
  if(!g.pr.plain)for(var i=0;i<5;i++)for(var j=0;j<4;j++)
    out+=g.C(g.cx-g.w*.18+j*g.w*.12,g.y+g.h*(.16+.15*i),g.w*.055,'#f7d774','stroke="none"');
  else for(var k=0;k<4;k++)out+=g.C(g.cx+g.range(-.2,.2)*g.w,g.y+g.h*g.range(.16,.78),4,'#2e7d4f','stroke="none"');
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx-g.w*.62)+' '+n1(g.y+g.h*.86)+' '+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.86)+'Z','#2e9e4f');
  out+=g.P('M'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx+g.w*.62)+' '+n1(g.y+g.h*.86)+' '+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.86)+'Z','#57b25e');
  out+=g.face(g.cx,g.y+g.h*.42,Math.min(g.w,g.h)*.78);
  return out;},
bread:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.92)+' L'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.42)+' Q'+n1(g.x)+' '+n1(g.y+g.h*.1)+' '+n1(g.cx)+' '+n1(g.y+g.h*.08)+' Q'+n1(g.x+g.w)+' '+n1(g.y+g.h*.1)+' '+n1(g.x+g.w*.92)+' '+n1(g.y+g.h*.42)+' L'+n1(g.x+g.w*.92)+' '+n1(g.y+g.h*.92)+'Z','#e8b06a');
  out+=g.P('M'+n1(g.x+g.w*.18)+' '+n1(g.y+g.h*.86)+' L'+n1(g.x+g.w*.18)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.2)+' '+n1(g.x+g.w*.82)+' '+n1(g.y+g.h*.44)+' L'+n1(g.x+g.w*.82)+' '+n1(g.y+g.h*.86)+'Z','#f7e3bc');
  out+=g.face(g.cx,g.y+g.h*.56,Math.min(g.w,g.h)*.85);
  return out;},
croissant:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h*.72)+' Q'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.2)+' '+n1(g.cx)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.2)+' '+n1(g.x+g.w)+' '+n1(g.y+g.h*.72)+' Q'+n1(g.x+g.w*.82)+' '+n1(g.y+g.h*.6)+' '+n1(g.x+g.w*.72)+' '+n1(g.y+g.h*.86)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.7)+' '+n1(g.x+g.w*.28)+' '+n1(g.y+g.h*.86)+' Q'+n1(g.x+g.w*.18)+' '+n1(g.y+g.h*.6)+' '+n1(g.x)+' '+n1(g.y+g.h*.72)+'Z','#e8a04c');
  [-.28,0,.28].forEach(function(off){
    out+=g.P('M'+n1(g.cx+off*g.w)+' '+n1(g.y+g.h*.2)+' Q'+n1(g.cx+off*g.w*1.15)+' '+n1(g.y+g.h*.52)+' '+n1(g.cx+off*g.w)+' '+n1(g.y+g.h*.8),null);});
  out+=g.face(g.cx,g.y+g.h*.5,Math.min(g.w,g.h)*.8);
  return out;},
cake:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.06,g.y+g.h*.52,g.w*.88,g.h*.4,c.light,8);
  out+=g.R(g.x+g.w*.16,g.y+g.h*.26,g.w*.68,g.h*.3,c.main,8);
  out+=g.P('M'+n1(g.x+g.w*.16)+' '+n1(g.y+g.h*.3)+' q'+n1(g.w*.09)+' '+n1(g.h*.16)+' '+n1(g.w*.17)+' 0 q'+n1(g.w*.09)+' '+n1(g.h*.2)+' '+n1(g.w*.17)+' 0 q'+n1(g.w*.09)+' '+n1(g.h*.16)+' '+n1(g.w*.17)+' 0 q'+n1(g.w*.09)+' '+n1(g.h*.2)+' '+n1(g.w*.17)+' 0 L'+n1(g.x+g.w*.84)+' '+n1(g.y+g.h*.24)+' L'+n1(g.x+g.w*.16)+' '+n1(g.y+g.h*.24)+'Z','#ffffff');
  out+=g.C(g.cx,g.y+g.h*.16,g.h*.11,'#e5484d')+g.L(g.cx,g.y+g.h*.08,g.cx+g.w*.05,g.y,'#2e9e4f',4);
  out+=g.E(g.cx,g.y+g.h*.97,g.w*.52,g.h*.07,c.sub);
  out+=g.face(g.cx,g.y+g.h*.68,Math.min(g.w,g.h)*.8);
  return out;},
pudding:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+g.w*.42)+' '+n1(g.y+g.h*.86)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.96)+' '+n1(g.cx-g.w*.42)+' '+n1(g.y+g.h*.86)+'Z','#f7d774');
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.44)+' q'+n1(-g.w*.09)+' '+n1(g.h*.12)+' '+n1(-g.w*.17)+' 0 q'+n1(-g.w*.09)+' '+n1(g.h*.16)+' '+n1(-g.w*.17)+' 0 q'+n1(-g.w*.09)+' '+n1(g.h*.12)+' '+n1(-g.w*.17)+' 0 q'+n1(-g.w*.08)+' '+n1(g.h*.14)+' '+n1(-g.w*.16)+' 0Z','#b06a2c');
  out+=g.C(g.cx,g.y+g.h*.14,g.h*.09,'#e5484d');
  out+=g.E(g.cx,g.y+g.h*.97,g.w*.52,g.h*.07,c.sub);
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.78);
  return out;},
icecream:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.44)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.44)+' L'+n1(g.cx)+' '+n1(g.y+g.h)+'Z','#e8b06a');
  out+=g.L(g.cx-g.w*.2,g.y+g.h*.56,g.cx+g.w*.08,g.y+g.h*.8,c.dark,2.5)+g.L(g.cx+g.w*.2,g.y+g.h*.56,g.cx-g.w*.08,g.y+g.h*.8,c.dark,2.5);
  out+=g.C(g.cx,g.y+g.h*.3,g.w*.38,c.main);
  out+=g.C(g.cx-g.w*.3,g.y+g.h*.44,g.w*.16,c.main)+g.C(g.cx+g.w*.3,g.y+g.h*.44,g.w*.16,c.main);
  out+=g.pattern(g.cx-g.w*.3,g.y+g.h*.02,g.w*.6,g.h*.4);
  out+=g.face(g.cx,g.y+g.h*.3,Math.min(g.w,g.h)*.72);
  return out;},
donut:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.46;
  out+=g.C(g.cx,g.cy,r,'#e8b06a');
  out+=g.P('M'+n1(g.cx-r)+' '+n1(g.cy)+' A'+n1(r)+' '+n1(r)+' 0 0 1 '+n1(g.cx+r)+' '+n1(g.cy)+
    ' q'+n1(-r*.24)+' '+n1(r*.34)+' '+n1(-r*.48)+' '+n1(r*.1)+' q'+n1(-r*.26)+' '+n1(r*.3)+' '+n1(-r*.52)+' '+n1(r*.06)+
    ' q'+n1(-r*.26)+' '+n1(r*.28)+' '+n1(-r*.52)+' '+n1(r*.02)+' q'+n1(-r*.24)+' '+n1(r*.3)+' '+n1(-r*.48)+' '+n1(-r*.14)+'Z',c.pink);
  for(var i=0;i<10;i++){var a=g.range(0,6.28),rr=r*g.range(.45,.85);
    out+=g.L(g.cx+Math.cos(a)*rr,g.cy+Math.sin(a)*rr*.8,g.cx+Math.cos(a)*rr+7,g.cy+Math.sin(a)*rr*.8+3,g.pick([c.acc,c.sub,'#ffffff','#f4c542']),4);}
  out+=g.C(g.cx,g.cy,r*.34,'#fff8ec');
  out+=g.face(g.cx,g.cy+r*.52,r*.95,{eyes:2});
  return out;},
cookie:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.46;
  out+=g.C(g.cx,g.cy,r,'#e0a55c');
  for(var i=0;i<9;i++){var a=g.range(0,6.28),rr=r*g.range(.2,.82);
    out+=g.C(g.cx+Math.cos(a)*rr,g.cy+Math.sin(a)*rr,g.range(4,8),'#6b4226','stroke="none"');}
  out+=g.face(g.cx,g.cy,r*1.05);
  return out;},
candy:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.cy)+' L'+n1(g.x)+' '+n1(g.cy-g.h*.34)+' L'+n1(g.x+g.w*.06)+' '+n1(g.cy)+' L'+n1(g.x)+' '+n1(g.cy+g.h*.34)+'Z',c.acc);
  out+=g.P('M'+n1(g.cx+g.w*.2)+' '+n1(g.cy)+' L'+n1(g.x+g.w)+' '+n1(g.cy-g.h*.34)+' L'+n1(g.x+g.w*.94)+' '+n1(g.cy)+' L'+n1(g.x+g.w)+' '+n1(g.cy+g.h*.34)+'Z',c.acc);
  out+=g.C(g.cx,g.cy,g.h*.42,c.main);
  out+='<path d="M'+n1(g.cx)+' '+n1(g.cy)+' m-4 0 a4 4 0 1 1 8 0 a11 11 0 1 1 -22 0 a19 19 0 1 1 38 0" fill="none" stroke="#ffffff" stroke-width="5" opacity=".8"/>';
  out+=g.face(g.cx,g.cy+g.h*.1,Math.min(g.w,g.h)*.72,{eyes:1});
  return out;},
onigiri:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx+g.w*.1)+' '+n1(g.y)+' '+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.16)+' L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.82)+' Q'+n1(g.x+g.w)+' '+n1(g.y+g.h*.96)+' '+n1(g.x+g.w*.84)+' '+n1(g.y+g.h*.96)+' L'+n1(g.x+g.w*.16)+' '+n1(g.y+g.h*.96)+' Q'+n1(g.x)+' '+n1(g.y+g.h*.96)+' '+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.82)+' L'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.cx-g.w*.1)+' '+n1(g.y)+' '+n1(g.cx)+' '+n1(g.y+g.h*.06)+'Z','#ffffff');
  out+=g.R(g.cx-g.w*.17,g.y+g.h*.6,g.w*.34,g.h*.36,'#1f3d2b',4);
  out+=g.face(g.cx,g.y+g.h*.42,Math.min(g.w,g.h)*.78);
  return out;},
sushi:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.1,g.y+g.h*.46,g.w*.8,g.h*.44,'#ffffff',g.h*.2);
  out+=g.P('M'+n1(g.x+g.w*.04)+' '+n1(g.y+g.h*.5)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.08)+' '+n1(g.x+g.w*.96)+' '+n1(g.y+g.h*.5)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.66)+' '+n1(g.x+g.w*.04)+' '+n1(g.y+g.h*.5)+'Z',c.main);
  out+=g.P('M'+n1(g.x+g.w*.2)+' '+n1(g.y+g.h*.42)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.2)+' '+n1(g.x+g.w*.8)+' '+n1(g.y+g.h*.42),null);
  out+=g.face(g.cx,g.y+g.h*.68,Math.min(g.w,g.h)*.78);
  return out;},
ramen:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.44)+' L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.x+g.w*.88)+' '+n1(g.y+g.h*.9)+' '+n1(g.cx)+' '+n1(g.y+g.h*.92)+' Q'+n1(g.x+g.w*.12)+' '+n1(g.y+g.h*.9)+' '+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.44)+'Z',c.main);
  out+=g.E(g.cx,g.y+g.h*.44,g.w*.44,g.h*.13,'#f7d774');
  for(var i=0;i<4;i++)out+=g.P('M'+n1(g.x+g.w*(.24+.16*i))+' '+n1(g.y+g.h*.4)+' q'+n1(g.w*.05)+' '+n1(-g.h*.14)+' '+n1(g.w*.1)+' 0',null);
  out+=g.C(g.cx-g.w*.22,g.y+g.h*.4,g.h*.11,'#ffffff')+g.C(g.cx-g.w*.22,g.y+g.h*.4,g.h*.055,'#f4a259');
  out+=g.C(g.cx+g.w*.24,g.y+g.h*.4,g.h*.1,c.pink);
  out+=g.P('M'+n1(g.cx+g.w*.1)+' '+n1(g.y+g.h*.3)+' q'+n1(g.w*.04)+' '+n1(-g.h*.18)+' '+n1(-g.w*.02)+' '+n1(-g.h*.3),null);
  out+=g.face(g.cx,g.y+g.h*.68,Math.min(g.w,g.h)*.8);
  return out;},
burger:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.42)+' Q'+n1(g.x+g.w*.12)+' '+n1(g.y+g.h*.06)+' '+n1(g.cx)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.x+g.w*.88)+' '+n1(g.y+g.h*.06)+' '+n1(g.x+g.w*.92)+' '+n1(g.y+g.h*.42)+'Z','#e8b06a');
  for(var i=0;i<7;i++)out+=g.E(g.cx+g.range(-.34,.34)*g.w,g.y+g.h*g.range(.14,.32),5,3,'#fff3c9');
  out+=g.P('M'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.46)+' q'+n1(g.w*.11)+' '+n1(g.h*.14)+' '+n1(g.w*.22)+' 0 q'+n1(g.w*.11)+' '+n1(g.h*.14)+' '+n1(g.w*.22)+' 0 q'+n1(g.w*.11)+' '+n1(g.h*.14)+' '+n1(g.w*.22)+' 0 q'+n1(g.w*.11)+' '+n1(g.h*.14)+' '+n1(g.w*.22)+' 0 L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.42)+' L'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.42)+'Z','#57b25e');
  out+=g.R(g.x+g.w*.1,g.y+g.h*.56,g.w*.8,g.h*.14,'#8a5a2b',8);
  out+=g.P('M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.74)+' L'+n1(g.x+g.w*.92)+' '+n1(g.y+g.h*.74)+' Q'+n1(g.x+g.w*.88)+' '+n1(g.y+g.h*.96)+' '+n1(g.cx)+' '+n1(g.y+g.h*.96)+' Q'+n1(g.x+g.w*.12)+' '+n1(g.y+g.h*.96)+' '+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.74)+'Z','#e8b06a');
  out+=g.face(g.cx,g.y+g.h*.3,Math.min(g.w,g.h)*.72);
  return out;},
pizza:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.46;
  out+=g.C(g.cx,g.cy,r,'#e8b06a');
  out+=g.C(g.cx,g.cy,r*.86,'#f4c542');
  for(var i=0;i<6;i++){var a=g.range(0,6.28),rr=r*g.range(.25,.68);
    out+=g.C(g.cx+Math.cos(a)*rr,g.cy+Math.sin(a)*rr,r*.16,'#e5484d');}
  for(var j=0;j<5;j++)out+=g.E(g.cx+g.range(-.6,.6)*r,g.cy+g.range(-.6,.6)*r,7,4,'#2e9e4f');
  out+=g.face(g.cx,g.cy,r*1.0);
  return out;},
friedegg:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.44)+' '+n1(g.cy)+' Q'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.08)+' '+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.14)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y)+' '+n1(g.cx+g.w*.42)+' '+n1(g.cy-g.h*.1)+' Q'+n1(g.cx+g.w*.52)+' '+n1(g.cy+g.h*.24)+' '+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.9)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h)+' '+n1(g.cx-g.w*.44)+' '+n1(g.cy)+'Z','#ffffff');
  out+=g.C(g.cx+g.w*.04,g.cy,g.h*.24,'#f4a259');
  out+=g.C(g.cx-g.w*.04,g.cy-g.h*.08,g.h*.07,'#ffffff','opacity=".75"');
  out+=g.face(g.cx+g.w*.04,g.cy+g.h*.02,g.h*.62,{eyes:1});
  return out;},
cheese:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.78)+' L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.78)+' L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.34)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.06)+' '+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.78)+'Z','#f4c542');
  out+=g.C(g.cx-g.w*.18,g.y+g.h*.62,g.h*.11,'#e0a92e')+g.C(g.cx+g.w*.24,g.y+g.h*.56,g.h*.14,'#e0a92e')+g.C(g.cx+g.w*.02,g.y+g.h*.4,g.h*.08,'#e0a92e');
  out+=g.face(g.cx+g.w*.05,g.y+g.h*.6,Math.min(g.w,g.h)*.72);
  return out;}
});
Object.assign(BUILDERS,{
umbrella:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.x+g.w*.04)+' '+n1(g.y)+' '+n1(g.cx)+' '+n1(g.y)+' Q'+n1(g.x+g.w*.96)+' '+n1(g.y)+' '+n1(g.x+g.w)+' '+n1(g.y+g.h*.52)+
    ' q'+n1(-g.w*.125)+' '+n1(-g.h*.14)+' '+n1(-g.w*.25)+' 0 q'+n1(-g.w*.125)+' '+n1(-g.h*.14)+' '+n1(-g.w*.25)+' 0 q'+n1(-g.w*.125)+' '+n1(-g.h*.14)+' '+n1(-g.w*.25)+' 0 q'+n1(-g.w*.125)+' '+n1(-g.h*.14)+' '+n1(-g.w*.25)+' 0Z',c.main);
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.04)+' Q'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.28)+' '+n1(g.cx-g.w*.25)+' '+n1(g.y+g.h*.5),null);
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.04)+' Q'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.28)+' '+n1(g.cx+g.w*.25)+' '+n1(g.y+g.h*.5),null);
  out+='<path d="M'+n1(g.cx)+' '+n1(g.y+g.h*.5)+' V'+n1(g.y+g.h*.88)+' q0 '+n1(g.h*.14)+' '+n1(-g.w*.12)+' '+n1(g.h*.12)+'" stroke="'+c.dark+'" stroke-width="6" fill="none" stroke-linecap="round"/>';
  out+=g.face(g.cx,g.y+g.h*.3,Math.min(g.w,g.h)*.8);
  return out;},
hat:function(g){var c=g.c,out='';
  if(g.pr.brim==='front'){
    out+=g.P('M'+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.08)+' '+n1(g.cx)+' '+n1(g.y+g.h*.08)+' Q'+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.08)+' '+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.62)+'Z',c.main);
    out+=g.E(g.cx+g.w*.3,g.y+g.h*.64,g.w*.3,g.h*.1,c.sub);
  }else{
    out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.66)+' L'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h*.12)+' Q'+n1(g.cx)+' '+n1(g.y)+' '+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.12)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.66)+'Z',c.main);
    out+=g.R(g.cx-g.w*.3,g.y+g.h*.5,g.w*.6,g.h*.14,c.acc,4);
    out+=g.E(g.cx,g.y+g.h*.7,g.w*.5,g.h*.13,c.main);
  }
  out+=g.face(g.cx,g.y+g.h*.38,Math.min(g.w,g.h)*.72);
  return out;},
shoe:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.9)+' L'+n1(g.x+g.w*.1)+' '+n1(g.y+g.h*.3)+' Q'+n1(g.x+g.w*.12)+' '+n1(g.y+g.h*.16)+' '+n1(g.x+g.w*.26)+' '+n1(g.y+g.h*.2)+' L'+n1(g.x+g.w*.44)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.x+g.w*.66)+' '+n1(g.y+g.h*.6)+' '+n1(g.x+g.w*.9)+' '+n1(g.y+g.h*.68)+' Q'+n1(g.x+g.w)+' '+n1(g.y+g.h*.74)+' '+n1(g.x+g.w*.96)+' '+n1(g.y+g.h*.9)+'Z',c.main);
  out+=g.R(g.x+g.w*.04,g.y+g.h*.86,g.w*.94,g.h*.13,'#ffffff',8);
  if(g.pr.laces)for(var i=0;i<3;i++)out+=g.L(g.x+g.w*(.3+.09*i),g.y+g.h*(.34+.09*i),g.x+g.w*(.42+.09*i),g.y+g.h*(.28+.09*i),'#ffffff',5);
  out+=g.face(g.x+g.w*.62,g.y+g.h*.62,Math.min(g.w,g.h)*.66);
  return out;},
boot:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.06)+' L'+n1(g.cx+g.w*.18)+' '+n1(g.y+g.h*.06)+' L'+n1(g.cx+g.w*.18)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx+g.w*.52)+' '+n1(g.y+g.h*.72)+' '+n1(g.cx+g.w*.5)+' '+n1(g.y+g.h*.9)+' L'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.9)+'Z',c.main);
  out+=g.R(g.cx-g.w*.36,g.y,g.w*.6,g.h*.14,c.sub,6);
  out+=g.R(g.cx-g.w*.36,g.y+g.h*.86,g.w*.92,g.h*.12,c.dark,6);
  if(g.pr.blade)out+=g.P('M'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*1.02)+' L'+n1(g.cx+g.w*.62)+' '+n1(g.y+g.h*1.02)+' L'+n1(g.cx+g.w*.52)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.94)+'Z','#c9d4de');
  out+=g.face(g.cx-g.w*.05,g.y+g.h*.42,Math.min(g.w,g.h)*.72);
  return out;},
bag:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h*.26)+' Q'+n1(g.cx-g.w*.22)+' '+n1(g.y)+' '+n1(g.cx)+' '+n1(g.y)+' Q'+n1(g.cx+g.w*.22)+' '+n1(g.y)+' '+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.26),null);
  out+=g.R(g.x+g.w*.08,g.y+g.h*.24,g.w*.84,g.h*.72,c.main,16);
  out+=g.pattern(g.x+g.w*.08,g.y+g.h*.24,g.w*.84,g.h*.72);
  if(g.pr.pocket)out+=g.R(g.cx-g.w*.24,g.y+g.h*.56,g.w*.48,g.h*.32,c.sub,12);
  if(g.pr.straps){out+=g.R(g.x+g.w*.2,g.y+g.h*.24,g.w*.1,g.h*.72,c.dark,4);out+=g.R(g.x+g.w*.7,g.y+g.h*.24,g.w*.1,g.h*.72,c.dark,4);}
  out+=g.face(g.cx,g.y+g.h*.52,Math.min(g.w,g.h)*.82);
  return out;},
clock:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.4;
  if(g.pr.bells){
    out+=g.C(g.cx-r*.85,g.cy-r*.85,r*.34,c.acc)+g.C(g.cx+r*.85,g.cy-r*.85,r*.34,c.acc);
    out+=g.L(g.cx-r*.6,g.cy+r*.8,g.cx-r*.85,g.cy+r*1.2,c.dark,7)+g.L(g.cx+r*.6,g.cy+r*.8,g.cx+r*.85,g.cy+r*1.2,c.dark,7);
  }
  out+=g.C(g.cx,g.cy,r,c.main)+g.C(g.cx,g.cy,r*.86,'#ffffff');
  for(var i=0;i<12;i++){var a=i/12*Math.PI*2;
    out+=g.C(g.cx+Math.cos(a)*r*.72,g.cy+Math.sin(a)*r*.72,i%3?2.5:4.5,c.dark,'stroke="none"');}
  var ha=g.range(0,6.28),ma=g.range(0,6.28);
  out+=g.L(g.cx,g.cy,g.cx+Math.cos(ha)*r*.45,g.cy+Math.sin(ha)*r*.45,c.dark,7);
  out+=g.L(g.cx,g.cy,g.cx+Math.cos(ma)*r*.66,g.cy+Math.sin(ma)*r*.66,c.pink,5);
  out+=g.face(g.cx,g.cy+r*.42,r*.95,{eyes:1});
  return out;},
key:function(g){var c=g.c,out='';
  out+=g.C(g.x+g.w*.2,g.cy,g.h*.36,c.main)+g.C(g.x+g.w*.2,g.cy,g.h*.18,'#fff8ec');
  out+=g.R(g.x+g.w*.34,g.cy-g.h*.09,g.w*.56,g.h*.18,c.main,8);
  out+=g.R(g.x+g.w*.68,g.cy+g.h*.06,g.w*.09,g.h*.3,c.main,4);
  out+=g.R(g.x+g.w*.84,g.cy+g.h*.06,g.w*.09,g.h*.38,c.main,4);
  out+=g.face(g.x+g.w*.2,g.cy,g.h*.8,{eyes:1});
  return out;},
book:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.1,g.y+g.h*.06,g.w*.8,g.h*.88,c.main,8);
  out+=g.R(g.x+g.w*.2,g.y+g.h*.06,g.w*.7,g.h*.88,'#ffffff',6);
  out+=g.L(g.x+g.w*.2,g.y+g.h*.06,g.x+g.w*.2,g.y+g.h*.94,c.dark,4);
  if(g.pr.spiral)for(var i=0;i<6;i++)out+=g.C(g.x+g.w*.12,g.y+g.h*(.16+.14*i),6,'none','stroke="'+c.dark+'" stroke-width="3"');
  for(var j=0;j<4;j++)out+=g.L(g.x+g.w*.34,g.y+g.h*(.62+.09*j),g.x+g.w*.78,g.y+g.h*(.62+.09*j),c.sub,4);
  out+=g.face(g.cx+g.w*.05,g.y+g.h*.38,Math.min(g.w,g.h)*.78);
  return out;},
pencil:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.84)+' L'+n1(g.cx)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.84)+'Z',g.pr.cap?c.sub:'#f4c542');
  out+=g.P('M'+n1(g.cx-g.w*.09)+' '+n1(g.y+g.h*.92)+' L'+n1(g.cx)+' '+n1(g.y+g.h)+' L'+n1(g.cx+g.w*.09)+' '+n1(g.y+g.h*.92)+'Z',c.dark);
  out+=g.R(g.cx-g.w*.2,g.y+g.h*.06,g.w*.4,g.h*.14,g.pr.cap?c.main:c.pink,5);
  if(g.pr.cap)out+=g.R(g.cx+g.w*.2,g.y+g.h*.1,g.w*.08,g.h*.3,c.dark,4);
  out+=g.face(g.cx,g.y+g.h*.48,Math.min(g.w,g.h)*.9);
  return out;},
scissors:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y)+' L'+n1(g.cx+g.w*.38)+' '+n1(g.y+g.h*.06)+' L'+n1(g.cx+g.w*.02)+' '+n1(g.y+g.h*.56)+'Z','#c9d4de');
  out+=g.P('M'+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx-g.w*.3)+' '+n1(g.y)+' L'+n1(g.cx-g.w*.38)+' '+n1(g.y+g.h*.06)+' L'+n1(g.cx-g.w*.02)+' '+n1(g.y+g.h*.56)+'Z','#c9d4de');
  out+=g.C(g.cx,g.y+g.h*.52,6,c.dark);
  out+=g.E(g.cx-g.w*.26,g.y+g.h*.78,g.w*.2,g.h*.17,'none','stroke="'+c.main+'" stroke-width="9"');
  out+=g.E(g.cx+g.w*.26,g.y+g.h*.78,g.w*.2,g.h*.17,'none','stroke="'+c.main+'" stroke-width="9"');
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
ruler:function(g){var c=g.c,out='';
  out+=g.R(g.x,g.cy-g.h*.24,g.w,g.h*.48,'#f7d774',8);
  for(var i=0;i<=10;i++){var rx=g.x+g.w*(.05+.09*i);
    out+=g.L(rx,g.cy-g.h*.24,rx,g.cy-g.h*(i%5?.1:.02),c.dark,3);}
  out+=g.face(g.cx,g.cy+g.h*.08,Math.min(g.w,g.h)*.95,{eyes:2});
  return out;},
eraser:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.06,g.y+g.h*.22,g.w*.88,g.h*.56,'#ffffff',12);
  out+=g.R(g.x+g.w*.3,g.y+g.h*.22,g.w*.44,g.h*.56,c.main,6);
  out+=g.face(g.cx,g.cy,Math.min(g.w,g.h)*.85);
  return out;},
cup:function(g){var c=g.c,out='';
  if(g.pr.handle)out+=g.P('M'+n1(g.cx+g.w*.32)+' '+n1(g.y+g.h*.36)+' Q'+n1(g.cx+g.w*.66)+' '+n1(g.y+g.h*.4)+' '+n1(g.cx+g.w*.6)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx+g.w*.54)+' '+n1(g.y+g.h*.8)+' '+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.76),null)+
    '<path d="M'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.38)+' Q'+n1(g.cx+g.w*.62)+' '+n1(g.y+g.h*.42)+' '+n1(g.cx+g.w*.56)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx+g.w*.5)+' '+n1(g.y+g.h*.76)+' '+n1(g.cx+g.w*.28)+' '+n1(g.y+g.h*.74)+'" stroke="'+c.main+'" stroke-width="10" fill="none"/>';
  out+=g.P('M'+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.18)+' L'+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.18)+' L'+n1(g.cx+g.w*.28)+' '+n1(g.y+g.h*.92)+' Q'+n1(g.cx)+' '+n1(g.y+g.h)+' '+n1(g.cx-g.w*.28)+' '+n1(g.y+g.h*.92)+'Z',c.main);
  out+=g.E(g.cx,g.y+g.h*.18,g.w*.36,g.h*.07,'#b06a2c');
  out+=g.pattern(g.cx-g.w*.3,g.y+g.h*.3,g.w*.6,g.h*.5);
  out+=g.face(g.cx,g.y+g.h*.56,Math.min(g.w,g.h)*.78);
  return out;},
plate:function(g){var c=g.c,out='';
  out+=g.E(g.cx,g.cy,g.w*.5,g.h*.42,'#ffffff');
  out+=g.E(g.cx,g.cy,g.w*.36,g.h*.28,c.light);
  out+=g.face(g.cx,g.cy,Math.min(g.w,g.h)*.9);
  return out;},
spoon:function(g){var c=g.c,out='';
  if(g.pr.tines){
    for(var i=0;i<4;i++)out+=g.R(g.cx-g.w*.24+i*g.w*.14,g.y,g.w*.08,g.h*.3,'#c9d4de',4);
    out+=g.P('M'+n1(g.cx-g.w*.28)+' '+n1(g.y+g.h*.26)+' L'+n1(g.cx+g.w*.28)+' '+n1(g.y+g.h*.26)+' L'+n1(g.cx+g.w*.08)+' '+n1(g.y+g.h*.46)+' L'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.46)+'Z','#c9d4de');
  }else out+=g.E(g.cx,g.y+g.h*.22,g.w*.34,g.h*.22,'#c9d4de');
  out+=g.R(g.cx-g.w*.08,g.y+g.h*.4,g.w*.16,g.h*.58,c.main,8);
  out+=g.face(g.cx,g.y+g.h*.22,Math.min(g.w,g.h)*.8,{eyes:1});
  return out;},
pot:function(g){var c=g.c,out='';
  out+=g.L(g.x+g.w*.04,g.y+g.h*.44,g.x+g.w*.16,g.y+g.h*.44,c.dark,8)+g.L(g.x+g.w*.84,g.y+g.h*.44,g.x+g.w*.96,g.y+g.h*.44,c.dark,8);
  out+=g.R(g.x+g.w*.14,g.y+g.h*.34,g.w*.72,g.h*.58,c.main,14);
  out+=g.E(g.cx,g.y+g.h*.34,g.w*.36,g.h*.1,c.sub);
  out+=g.C(g.cx,g.y+g.h*.24,g.h*.08,c.dark);
  out+=g.P('M'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.14)+' q'+n1(g.w*.05)+' '+n1(-g.h*.1)+' 0 '+n1(-g.h*.18),null);
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.8);
  return out;},
kettle:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.34)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.02)+' '+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.34),null);
  out+=g.E(g.cx,g.y+g.h*.64,g.w*.38,g.h*.34,c.main);
  out+=g.P('M'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.5)+' L'+n1(g.cx+g.w*.58)+' '+n1(g.y+g.h*.3)+' L'+n1(g.cx+g.w*.62)+' '+n1(g.y+g.h*.44)+' L'+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.64)+'Z',c.sub);
  out+=g.C(g.cx,g.y+g.h*.3,g.h*.08,c.dark);
  out+=g.face(g.cx-g.w*.04,g.y+g.h*.64,Math.min(g.w,g.h)*.78);
  return out;},
chair:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.34,g.y,g.w*.68,g.h*.5,c.main,12);
  out+=g.R(g.cx-g.w*.42,g.y+g.h*.5,g.w*.84,g.h*.14,c.sub,8);
  out+=g.L(g.cx-g.w*.32,g.y+g.h*.64,g.cx-g.w*.36,g.y+g.h,c.dark,8)+g.L(g.cx+g.w*.32,g.y+g.h*.64,g.cx+g.w*.36,g.y+g.h,c.dark,8);
  out+=g.face(g.cx,g.y+g.h*.26,Math.min(g.w,g.h)*.78);
  return out;},
desk:function(g){var c=g.c,out='';
  out+=g.R(g.x,g.y+g.h*.34,g.w,g.h*.14,c.main,6);
  out+=g.R(g.x+g.w*.04,g.y+g.h*.48,g.w*.1,g.h*.48,c.sub,4)+g.R(g.x+g.w*.86,g.y+g.h*.48,g.w*.1,g.h*.48,c.sub,4);
  out+=g.R(g.x+g.w*.62,g.y+g.h*.48,g.w*.3,g.h*.3,c.light,5);
  out+=g.C(g.x+g.w*.77,g.y+g.h*.63,5,c.dark);
  out+=g.R(g.cx-g.w*.16,g.y+g.h*.08,g.w*.32,g.h*.26,'#ffffff',4);
  out+=g.face(g.cx,g.y+g.h*.64,Math.min(g.w,g.h)*.8,{eyes:2});
  return out;},
bed:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.04,g.y+g.h*.18,g.w*.1,g.h*.66,c.sub,6);
  out+=g.R(g.x+g.w*.1,g.y+g.h*.5,g.w*.86,g.h*.3,'#ffffff',10);
  out+=g.R(g.x+g.w*.36,g.y+g.h*.5,g.w*.6,g.h*.3,c.main,10);
  out+=g.R(g.x+g.w*.14,g.y+g.h*.38,g.w*.24,g.h*.2,'#ffffff',10);
  out+=g.pattern(g.x+g.w*.36,g.y+g.h*.5,g.w*.6,g.h*.3);
  out+=g.face(g.x+g.w*.62,g.y+g.h*.64,Math.min(g.w,g.h)*.72);
  return out;},
lamp:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.08)+' L'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.08)+' L'+n1(g.cx+g.w*.42)+' '+n1(g.y+g.h*.46)+' L'+n1(g.cx-g.w*.42)+' '+n1(g.y+g.h*.46)+'Z','#f7d774');
  out+=g.L(g.cx,g.y+g.h*.46,g.cx,g.y+g.h*.88,c.dark,7);
  out+=g.E(g.cx,g.y+g.h*.94,g.w*.3,g.h*.07,c.sub);
  for(var i=0;i<5;i++){var a=Math.PI*(.15+.17*i);
    out+=g.L(g.cx+Math.cos(a)*g.w*.46,g.y+g.h*.3+Math.sin(a)*g.h*.1,g.cx+Math.cos(a)*g.w*.56,g.y+g.h*.3+Math.sin(a)*g.h*.16,'#f4a259',5);}
  out+=g.face(g.cx,g.y+g.h*.3,Math.min(g.w,g.h)*.72);
  return out;},
tv:function(g){var c=g.c,out='';
  out+=g.L(g.cx,g.y+g.h*.16,g.cx-g.w*.26,g.y,c.dark,5)+g.L(g.cx,g.y+g.h*.16,g.cx+g.w*.26,g.y,c.dark,5);
  out+=g.R(g.x+g.w*.04,g.y+g.h*.16,g.w*.92,g.h*.68,c.dark,14);
  out+=g.R(g.x+g.w*.1,g.y+g.h*.22,g.w*.8,g.h*.56,c.light,10);
  out+=g.P('M'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.36)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.5)+' L'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.64)+'Z',c.pink);
  out+=g.L(g.cx-g.w*.2,g.y+g.h*.92,g.cx+g.w*.2,g.y+g.h*.92,c.dark,7);
  out+=g.face(g.cx-g.w*.26,g.y+g.h*.5,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
phone:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.34,g.y,g.w*.68,g.h,c.dark,18);
  out+=g.R(g.cx-g.w*.28,g.y+g.h*.07,g.w*.56,g.h*.8,c.light,10);
  out+=g.C(g.cx,g.y+g.h*.93,g.w*.07,'#ffffff');
  out+=g.face(g.cx,g.y+g.h*.44,Math.min(g.w,g.h)*.95);
  return out;},
pc:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.1,g.y+g.h*.06,g.w*.8,g.h*.62,c.dark,10);
  out+=g.R(g.x+g.w*.15,g.y+g.h*.11,g.w*.7,g.h*.52,c.light,7);
  out+=g.P('M'+n1(g.x+g.w*.02)+' '+n1(g.y+g.h*.86)+' L'+n1(g.x+g.w*.14)+' '+n1(g.y+g.h*.7)+' L'+n1(g.x+g.w*.86)+' '+n1(g.y+g.h*.7)+' L'+n1(g.x+g.w*.98)+' '+n1(g.y+g.h*.86)+'Z',c.sub);
  out+=g.face(g.cx,g.y+g.h*.37,Math.min(g.w,g.h)*.8);
  return out;},
camera:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.16,g.y+g.h*.1,g.w*.32,g.h*.16,c.dark,6);
  out+=g.R(g.x+g.w*.04,g.y+g.h*.24,g.w*.92,g.h*.62,c.main,16);
  out+=g.C(g.cx,g.y+g.h*.55,g.h*.24,c.dark)+g.C(g.cx,g.y+g.h*.55,g.h*.15,'#7fc8e8')+g.C(g.cx-g.h*.05,g.y+g.h*.48,g.h*.05,'#ffffff');
  out+=g.C(g.x+g.w*.84,g.y+g.h*.36,g.h*.06,'#f4c542');
  out+=g.face(g.x+g.w*.2,g.y+g.h*.58,Math.min(g.w,g.h)*.6,{eyes:1});
  return out;},
telephone:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.12)+' '+n1(g.y+g.h*.3)+' Q'+n1(g.cx)+' '+n1(g.y)+' '+n1(g.x+g.w*.88)+' '+n1(g.y+g.h*.3)+' L'+n1(g.x+g.w*.78)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.3)+' '+n1(g.x+g.w*.22)+' '+n1(g.y+g.h*.52)+'Z',c.main);
  out+=g.R(g.x+g.w*.16,g.y+g.h*.56,g.w*.68,g.h*.34,c.sub,14);
  out+=g.C(g.cx,g.y+g.h*.73,g.h*.13,'#ffffff');
  out+=g.face(g.cx,g.y+g.h*.36,Math.min(g.w,g.h)*.7);
  return out;},
fridge:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.36,g.y,g.w*.72,g.h,c.light,12);
  out+=g.L(g.cx-g.w*.36,g.y+g.h*.34,g.cx+g.w*.36,g.y+g.h*.34,c.dark,4);
  out+=g.L(g.cx+g.w*.24,g.y+g.h*.14,g.cx+g.w*.24,g.y+g.h*.28,c.dark,6);
  out+=g.L(g.cx+g.w*.24,g.y+g.h*.42,g.cx+g.w*.24,g.y+g.h*.62,c.dark,6);
  out+=g.C(g.cx-g.w*.18,g.y+g.h*.2,8,c.pink)+g.star(g.cx-g.w*.1,g.y+g.h*.52,10,c.acc);
  out+=g.face(g.cx-g.w*.06,g.y+g.h*.68,Math.min(g.w,g.h)*.85);
  return out;},
washer:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.1,g.y,g.w*.8,g.h,c.light,14);
  out+=g.C(g.cx,g.y+g.h*.58,g.w*.3,c.dark)+g.C(g.cx,g.y+g.h*.58,g.w*.23,'#7fc8e8');
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.66)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.5)+' '+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.66)+' L'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.8)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.9)+' '+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.8)+'Z','#ffffff','opacity=".8"');
  out+=g.C(g.x+g.w*.24,g.y+g.h*.14,7,c.pink)+g.R(g.x+g.w*.56,g.y+g.h*.08,g.w*.26,g.h*.11,c.sub,5);
  out+=g.face(g.cx,g.y+g.h*.58,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
fan:function(g){var c=g.c,out='';
  out+=g.C(g.cx,g.y+g.h*.36,g.w*.42,'none','stroke="'+c.dark+'" stroke-width="4"');
  for(var i=0;i<3;i++){var a=i/3*Math.PI*2+g.range(0,1);
    out+='<path class="kl-spin" d="M'+n1(g.cx)+' '+n1(g.y+g.h*.36)+' Q'+n1(g.cx+Math.cos(a)*g.w*.34)+' '+n1(g.y+g.h*.36+Math.sin(a)*g.h*.3)+' '+n1(g.cx+Math.cos(a+.7)*g.w*.3)+' '+n1(g.y+g.h*.36+Math.sin(a+.7)*g.h*.26)+' Q'+n1(g.cx+Math.cos(a+.35)*g.w*.14)+' '+n1(g.y+g.h*.36+Math.sin(a+.35)*g.h*.12)+' '+n1(g.cx)+' '+n1(g.y+g.h*.36)+'Z" fill="'+c.sub+'" stroke="'+c.dark+'" stroke-width="3" opacity=".9"/>';}
  out+=g.C(g.cx,g.y+g.h*.36,g.w*.11,c.main);
  out+=g.L(g.cx,g.y+g.h*.72,g.cx,g.y+g.h*.92,c.dark,8);
  out+=g.E(g.cx,g.y+g.h*.96,g.w*.3,g.h*.06,c.sub);
  out+=g.face(g.cx,g.y+g.h*.36,Math.min(g.w,g.h)*.55,{eyes:1});
  return out;},
vacuum:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.9)+' L'+n1(g.x+g.w*.5)+' '+n1(g.y+g.h*.9)+' L'+n1(g.x+g.w*.44)+' '+n1(g.y+g.h*.62)+' L'+n1(g.x+g.w*.12)+' '+n1(g.y+g.h*.62)+'Z',c.main);
  out+=g.L(g.x+g.w*.34,g.y+g.h*.64,g.x+g.w*.78,g.y+g.h*.14,c.dark,8);
  out+=g.L(g.x+g.w*.7,g.y+g.h*.1,g.x+g.w*.9,g.y+g.h*.1,c.dark,8);
  out+=g.wheel(g.x+g.w*.2,g.y+g.h*.94,Math.min(g.w,g.h)*.14)+g.wheel(g.x+g.w*.44,g.y+g.h*.94,Math.min(g.w,g.h)*.14);
  out+=g.face(g.x+g.w*.28,g.y+g.h*.74,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
toothbrush:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.09,g.y+g.h*.24,g.w*.18,g.h*.76,c.main,9);
  out+=g.R(g.cx-g.w*.16,g.y,g.w*.32,g.h*.26,'#ffffff',8);
  for(var i=0;i<3;i++)out+=g.L(g.cx-g.w*.08+i*g.w*.08,g.y+g.h*.05,g.cx-g.w*.08+i*g.w*.08,g.y+g.h*.2,c.sub,4);
  out+=g.face(g.cx,g.y+g.h*.56,Math.min(g.w,g.h)*.95);
  return out;},
glasses:function(g){var c=g.c,out='';
  var fill=g.pr.dark?c.dark:'rgba(127,200,232,.45)';
  out+=g.R(g.x+g.w*.04,g.cy-g.h*.3,g.w*.4,g.h*.6,fill,g.h*.28);
  out+=g.R(g.x+g.w*.56,g.cy-g.h*.3,g.w*.4,g.h*.6,fill,g.h*.28);
  out+=g.L(g.x+g.w*.44,g.cy-g.h*.12,g.x+g.w*.56,g.cy-g.h*.12,c.dark,7);
  out+=g.L(g.x+g.w*.04,g.cy-g.h*.18,g.x-g.w*.04,g.cy-g.h*.3,c.dark,6)+g.L(g.x+g.w*.96,g.cy-g.h*.18,g.x+g.w*1.04,g.cy-g.h*.3,c.dark,6);
  if(!g.pr.dark)out+=g.face(g.cx,g.cy+g.h*.05,Math.min(g.w,g.h)*1.05);
  else out+=g.P('M'+n1(g.cx-g.w*.1)+' '+n1(g.cy+g.h*.52)+' Q'+n1(g.cx)+' '+n1(g.cy+g.h*.68)+' '+n1(g.cx+g.w*.1)+' '+n1(g.cy+g.h*.52),null);
  return out;},
balloon:function(g){var c=g.c,out='';
  out+=g.E(g.cx,g.y+g.h*.34,g.w*.42,g.h*.34,c.main);
  out+=g.E(g.cx-g.w*.16,g.y+g.h*.2,g.w*.12,g.h*.1,'#ffffff','opacity=".65"');
  out+=g.P('M'+n1(g.cx-g.w*.07)+' '+n1(g.y+g.h*.68)+' L'+n1(g.cx+g.w*.07)+' '+n1(g.y+g.h*.68)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.78)+'Z',c.sub);
  out+='<path class="kl-wag" d="M'+n1(g.cx)+' '+n1(g.y+g.h*.78)+' q'+n1(g.w*.16)+' '+n1(g.h*.1)+' 0 '+n1(g.h*.22)+'" stroke="'+c.dark+'" stroke-width="3.5" fill="none"/>';
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.82);
  return out;},
kite:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y)+' L'+n1(g.x+g.w*.92)+' '+n1(g.y+g.h*.4)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.84)+' L'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.4)+'Z',c.main);
  out+=g.L(g.cx,g.y,g.cx,g.y+g.h*.84,c.dark,3)+g.L(g.x+g.w*.08,g.y+g.h*.4,g.x+g.w*.92,g.y+g.h*.4,c.dark,3);
  out+='<path class="kl-wag" d="M'+n1(g.cx)+' '+n1(g.y+g.h*.84)+' q'+n1(g.w*.2)+' '+n1(g.h*.08)+' '+n1(g.w*.06)+' '+n1(g.h*.18)+'" stroke="'+c.dark+'" stroke-width="3.5" fill="none"/>';
  out+=g.face(g.cx,g.y+g.h*.4,Math.min(g.w,g.h)*.72);
  return out;},
house:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h*.42)+' L'+n1(g.cx)+' '+n1(g.y)+' L'+n1(g.x+g.w)+' '+n1(g.y+g.h*.42)+' L'+n1(g.x+g.w*.9)+' '+n1(g.y+g.h*.42)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.12)+' L'+n1(g.x+g.w*.1)+' '+n1(g.y+g.h*.42)+'Z',c.sub);
  out+=g.R(g.x+g.w*.14,g.y+g.h*.4,g.w*.72,g.h*.58,c.light,6);
  out+=g.R(g.cx-g.w*.11,g.y+g.h*.62,g.w*.22,g.h*.36,c.main,8)+g.C(g.cx+g.w*.06,g.y+g.h*.8,4,'#f4c542');
  out+=g.R(g.x+g.w*.22,g.y+g.h*.52,g.w*.16,g.h*.18,'#7fc8e8',4)+g.R(g.x+g.w*.62,g.y+g.h*.52,g.w*.16,g.h*.18,'#7fc8e8',4);
  out+=g.R(g.x+g.w*.72,g.y+g.h*.08,g.w*.1,g.h*.2,c.dark,3);
  out+=g.face(g.cx,g.y+g.h*.52,Math.min(g.w,g.h)*.62,{eyes:1});
  return out;},
castle:function(g){var c=g.c,out='';
  [-.36,0,.36].forEach(function(off,idx){
    var tx=g.cx+off*g.w,th=g.h*(idx===1?.92:.72),ty=g.y+g.h-th;
    out+=g.R(tx-g.w*.14,ty,g.w*.28,th,c.light,5);
    for(var i=0;i<3;i++)out+=g.R(tx-g.w*.14+i*g.w*.1,ty-g.h*.07,g.w*.07,g.h*.08,c.light,2);
    out+=g.P('M'+n1(tx)+' '+n1(ty-g.h*.07)+' L'+n1(tx)+' '+n1(ty-g.h*.24)+' L'+n1(tx+g.w*.16)+' '+n1(ty-g.h*.18)+' L'+n1(tx)+' '+n1(ty-g.h*.12)+'Z',c.pink);
    out+=g.R(tx-g.w*.05,ty+g.h*.16,g.w*.1,g.h*.16,'#7fc8e8',5);
  });
  out+=g.R(g.x+g.w*.06,g.y+g.h*.62,g.w*.88,g.h*.36,c.light,5);
  out+=g.P('M'+n1(g.cx-g.w*.12)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.12)+' '+n1(g.y+g.h*.78)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.64)+' '+n1(g.cx+g.w*.12)+' '+n1(g.y+g.h*.78)+' L'+n1(g.cx+g.w*.12)+' '+n1(g.y+g.h)+'Z',c.dark);
  out+=g.face(g.cx,g.y+g.h*.44,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
tower:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h)+'Z',c.light);
  out+=g.P('M'+n1(g.cx-g.w*.26)+' '+n1(g.y+g.h*.26)+' L'+n1(g.cx)+' '+n1(g.y)+' L'+n1(g.cx+g.w*.26)+' '+n1(g.y+g.h*.26)+'Z',c.sub);
  for(var i=0;i<3;i++)out+=g.R(g.cx-g.w*.08,g.y+g.h*(.36+.2*i),g.w*.16,g.h*.13,'#7fc8e8',6);
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.8,{eyes:1});
  return out;},
lighthouse:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.26)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.26)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.26)+' L'+n1(g.cx+g.w*.26)+' '+n1(g.y+g.h)+'Z','#ffffff');
  out+=g.P('M'+n1(g.cx-g.w*.21)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx+g.w*.21)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.72)+' L'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h*.72)+'Z',c.pink);
  out+=g.R(g.cx-g.w*.18,g.y+g.h*.1,g.w*.36,g.h*.16,'#f4c542',5);
  out+=g.P('M'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h*.12)+' L'+n1(g.cx)+' '+n1(g.y)+' L'+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.12)+'Z',c.dark);
  out+=g.P('M'+n1(g.cx+g.w*.18)+' '+n1(g.y+g.h*.18)+' L'+n1(g.cx+g.w*.72)+' '+n1(g.y+g.h*.02)+' L'+n1(g.cx+g.w*.72)+' '+n1(g.y+g.h*.34)+'Z','#f7d774','opacity=".55"');
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.8,{eyes:1});
  return out;},
bridge:function(g){var c=g.c,out='';
  out+=g.R(g.x,g.y+g.h*.52,g.w,g.h*.12,c.sub,6);
  out+=g.P('M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.9)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.34)+' '+n1(g.x+g.w*.92)+' '+n1(g.y+g.h*.9),null);
  for(var i=0;i<7;i++){var bx=g.x+g.w*(.14+.12*i);
    out+=g.L(bx,g.y+g.h*.52,bx,g.y+g.h*.78,c.dark,4);}
  out+=g.R(g.x+g.w*.04,g.y+g.h*.86,g.w*.12,g.h*.14,c.dark,3)+g.R(g.x+g.w*.84,g.y+g.h*.86,g.w*.12,g.h*.14,c.dark,3);
  out+=g.P('M'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.98)+' q'+n1(g.w*.11)+' '+n1(-g.h*.07)+' '+n1(g.w*.22)+' 0 q'+n1(g.w*.11)+' '+n1(g.h*.07)+' '+n1(g.w*.22)+' 0 q'+n1(g.w*.11)+' '+n1(-g.h*.07)+' '+n1(g.w*.22)+' 0 q'+n1(g.w*.11)+' '+n1(g.h*.07)+' '+n1(g.w*.22)+' 0',null);
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.95);
  return out;},
building:function(g){var c=g.c,out='';
  var bw=g.pr.wide?g.w*.92:g.w*.62,bx=g.cx-bw/2;
  out+=g.R(bx,g.y+g.h*.08,bw,g.h*.92,c.light,6);
  var cols=g.pr.wide?5:3,rows=4;
  for(var r=0;r<rows;r++)for(var col=0;col<cols;col++)
    out+=g.R(bx+bw*(.1+.8*col/cols),g.y+g.h*(.18+.16*r),bw*.8/cols-bw*.04,g.h*.1,g.chance(.25)?'#f7d774':'#7fc8e8',3);
  if(g.pr.clock){out+=g.C(g.cx,g.y+g.h*.02,g.h*.11,'#ffffff');out+=g.L(g.cx,g.y+g.h*.02,g.cx,g.y-g.h*.05,c.dark,4);out+=g.L(g.cx,g.y+g.h*.02,g.cx+g.h*.06,g.y+g.h*.04,c.dark,4);}
  if(g.pr.mark==='cross'){out+=g.P('M'+n1(g.cx-g.w*.05)+' '+n1(g.y)+' h'+n1(g.w*.035)+' v'+n1(-g.h*.06)+' h'+n1(g.w*.03)+' v'+n1(g.h*.06)+' h'+n1(g.w*.035)+' v'+n1(g.h*.07)+' h'+n1(-g.w*.035)+' v'+n1(g.h*.06)+' h'+n1(-g.w*.03)+' v'+n1(-g.h*.06)+' h'+n1(-g.w*.035)+'Z','#e5484d');}
  if(g.pr.sign)out+=g.R(g.cx-g.w*.2,g.y-g.h*.02,g.w*.4,g.h*.12,c.main,6);
  out+=g.R(g.cx-bw*.11,g.y+g.h*.78,bw*.22,g.h*.22,c.dark,5);
  out+=g.face(g.cx,g.y+g.h*.58,Math.min(g.w,g.h)*.7,{eyes:1});
  return out;},
shrine:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.y+g.h*.34)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*(g.pr.roof==='big'?.02:.12))+' '+n1(g.x+g.w)+' '+n1(g.y+g.h*.34)+' L'+n1(g.x+g.w*.9)+' '+n1(g.y+g.h*.42)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.2)+' '+n1(g.x+g.w*.1)+' '+n1(g.y+g.h*.42)+'Z',c.dark);
  out+=g.R(g.x+g.w*.18,g.y+g.h*.42,g.w*.64,g.h*.5,c.light,4);
  out+=g.R(g.x+g.w*.18,g.y+g.h*.42,g.w*.09,g.h*.5,'#c0392b',3)+g.R(g.x+g.w*.73,g.y+g.h*.42,g.w*.09,g.h*.5,'#c0392b',3);
  out+=g.R(g.cx-g.w*.14,g.y+g.h*.56,g.w*.28,g.h*.36,c.dark,4);
  out+=g.L(g.cx,g.y+g.h*.42,g.cx,g.y+g.h*.56,c.dark,4)+g.C(g.cx,g.y+g.h*.6,7,'#f4c542');
  out+=g.face(g.cx,g.y+g.h*.5,Math.min(g.w,g.h)*.6,{eyes:1});
  return out;},
church:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.34,g.y+g.h*.44,g.w*.68,g.h*.54,c.light,5);
  out+=g.P('M'+n1(g.cx-g.w*.42)+' '+n1(g.y+g.h*.46)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.24)+' L'+n1(g.cx+g.w*.42)+' '+n1(g.y+g.h*.46)+'Z',c.sub);
  out+=g.R(g.cx-g.w*.13,g.y+g.h*.1,g.w*.26,g.h*.34,c.light,4);
  out+=g.P('M'+n1(g.cx-g.w*.18)+' '+n1(g.y+g.h*.12)+' L'+n1(g.cx)+' '+n1(g.y-g.h*.04)+' L'+n1(g.cx+g.w*.18)+' '+n1(g.y+g.h*.12)+'Z',c.dark);
  out+=g.L(g.cx,g.y-g.h*.16,g.cx,g.y-g.h*.02,c.dark,5)+g.L(g.cx-g.w*.07,g.y-g.h*.11,g.cx+g.w*.07,g.y-g.h*.11,c.dark,5);
  out+=g.P('M'+n1(g.cx-g.w*.1)+' '+n1(g.y+g.h*.98)+' L'+n1(g.cx-g.w*.1)+' '+n1(g.y+g.h*.72)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.6)+' '+n1(g.cx+g.w*.1)+' '+n1(g.y+g.h*.72)+' L'+n1(g.cx+g.w*.1)+' '+n1(g.y+g.h*.98)+'Z',c.dark);
  out+=g.C(g.cx,g.y+g.h*.54,g.w*.11,'#7fc8e8');
  out+=g.face(g.cx,g.y+g.h*.82,Math.min(g.w,g.h)*.62,{eyes:1});
  return out;},
windmill:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.13)+' '+n1(g.y+g.h*.34)+' L'+n1(g.cx+g.w*.13)+' '+n1(g.y+g.h*.34)+' L'+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h)+'Z',c.light);
  out+=g.P('M'+n1(g.cx-g.w*.18)+' '+n1(g.y+g.h*.36)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx+g.w*.18)+' '+n1(g.y+g.h*.36)+'Z',c.sub);
  var hubY=g.y+g.h*.3;
  out+='<g class="kl-spin">';
  for(var i=0;i<4;i++){var a=i*Math.PI/2+.5;
    out+=g.P('M'+n1(g.cx)+' '+n1(hubY)+' L'+n1(g.cx+Math.cos(a)*g.w*.46)+' '+n1(hubY+Math.sin(a)*g.h*.34)+' L'+n1(g.cx+Math.cos(a+.42)*g.w*.4)+' '+n1(hubY+Math.sin(a+.42)*g.h*.3)+'Z',c.acc);}
  out+='</g>'+g.C(g.cx,hubY,9,c.dark);
  out+=g.R(g.cx-g.w*.09,g.y+g.h*.72,g.w*.18,g.h*.28,c.dark,6);
  out+=g.face(g.cx,g.y+g.h*.58,Math.min(g.w,g.h)*.72,{eyes:1});
  return out;},
ferris:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.4,cy=g.y+g.h*.44;
  out+=g.L(g.cx,cy,g.cx-g.w*.3,g.y+g.h,c.dark,8)+g.L(g.cx,cy,g.cx+g.w*.3,g.y+g.h,c.dark,8);
  out+='<g class="kl-spin"><circle cx="'+n1(g.cx)+'" cy="'+n1(cy)+'" r="'+n1(r)+'" fill="none" stroke="'+c.sub+'" stroke-width="6"/>';
  for(var i=0;i<8;i++){var a=i/8*Math.PI*2;
    out+=g.L(g.cx,cy,g.cx+Math.cos(a)*r,cy+Math.sin(a)*r,c.sub,3.5);
    out+=g.C(g.cx+Math.cos(a)*r,cy+Math.sin(a)*r,r*.17,g.pick([c.main,c.acc,c.pink,'#f4c542']));}
  out+='</g>'+g.C(g.cx,cy,r*.18,c.main);
  out+=g.face(g.cx,cy,r*.85,{eyes:1});
  return out;},
tent:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.08)+' L'+n1(g.x+g.w)+' '+n1(g.y+g.h*.94)+' L'+n1(g.x)+' '+n1(g.y+g.h*.94)+'Z',c.main);
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.34)+' L'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.94)+'Z',c.dark);
  out+=g.L(g.cx,g.y+g.h*.08,g.cx,g.y-g.h*.06,c.dark,4)+g.P('M'+n1(g.cx)+' '+n1(g.y-g.h*.06)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.01)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.08)+'Z',c.pink);
  out+=g.face(g.cx-g.w*.26,g.y+g.h*.66,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
igloo:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.04)+' '+n1(g.y+g.h*.9)+' A'+n1(g.w*.46)+' '+n1(g.h*.72)+' 0 0 1 '+n1(g.x+g.w*.96)+' '+n1(g.y+g.h*.9)+'Z','#eef6fb');
  out+=g.P('M'+n1(g.x+g.w*.12)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.44)+' '+n1(g.x+g.w*.88)+' '+n1(g.y+g.h*.62),null);
  out+=g.P('M'+n1(g.x+g.w*.24)+' '+n1(g.y+g.h*.38)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.24)+' '+n1(g.x+g.w*.76)+' '+n1(g.y+g.h*.38),null);
  out+=g.P('M'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.9)+' L'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.68)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.56)+' '+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.68)+' L'+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.9)+'Z',c.dark);
  out+=g.face(g.cx+g.w*.26,g.y+g.h*.62,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
pyramid:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.1)+' L'+n1(g.x+g.w)+' '+n1(g.y+g.h*.94)+' L'+n1(g.x)+' '+n1(g.y+g.h*.94)+'Z','#e8c87a');
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.1)+' L'+n1(g.x+g.w)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx+g.w*.1)+' '+n1(g.y+g.h*.94)+'Z','#d9a94f');
  for(var i=0;i<3;i++)out+=g.L(g.cx-g.w*(.18+.13*i),g.y+g.h*(.44+.17*i),g.cx+g.w*(.2+.13*i),g.y+g.h*(.44+.17*i),c.dark,2.5);
  out+=g.C(g.x+g.w*.88,g.y+g.h*.16,g.h*.11,'#f4c542');
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.8);
  return out;},
gate:function(g){var c=g.c,out='';
  out+=g.R(g.x+g.w*.1,g.y+g.h*.16,g.w*.12,g.h*.82,'#c0392b',4)+g.R(g.x+g.w*.78,g.y+g.h*.16,g.w*.12,g.h*.82,'#c0392b',4);
  out+=g.P('M'+n1(g.x-g.w*.02)+' '+n1(g.y+g.h*.2)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.02)+' '+n1(g.x+g.w*1.02)+' '+n1(g.y+g.h*.2)+' L'+n1(g.x+g.w*.96)+' '+n1(g.y+g.h*.32)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.16)+' '+n1(g.x+g.w*.04)+' '+n1(g.y+g.h*.32)+'Z','#c0392b');
  out+=g.R(g.x+g.w*.06,g.y+g.h*.44,g.w*.88,g.h*.09,'#c0392b',4);
  out+=g.R(g.cx-g.w*.05,g.y+g.h*.3,g.w*.1,g.h*.16,'#c0392b',3);
  out+=g.face(g.cx,g.y+g.h*.68,Math.min(g.w,g.h)*.85);
  return out;},
well:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.34)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.06)+' L'+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.34)+' L'+n1(g.x+g.w*.84)+' '+n1(g.y+g.h*.42)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.18)+' L'+n1(g.x+g.w*.16)+' '+n1(g.y+g.h*.42)+'Z',c.sub);
  out+=g.L(g.x+g.w*.2,g.y+g.h*.4,g.x+g.w*.2,g.y+g.h*.9,c.dark,8)+g.L(g.x+g.w*.8,g.y+g.h*.4,g.x+g.w*.8,g.y+g.h*.9,c.dark,8);
  out+=g.L(g.x+g.w*.2,g.y+g.h*.48,g.x+g.w*.8,g.y+g.h*.48,c.dark,7);
  out+=g.L(g.cx,g.y+g.h*.48,g.cx,g.y+g.h*.68,c.dark,3.5);
  out+=g.P('M'+n1(g.cx-g.w*.13)+' '+n1(g.y+g.h*.68)+' L'+n1(g.cx+g.w*.13)+' '+n1(g.y+g.h*.68)+' L'+n1(g.cx+g.w*.09)+' '+n1(g.y+g.h*.86)+' L'+n1(g.cx-g.w*.09)+' '+n1(g.y+g.h*.86)+'Z',c.main);
  out+=g.R(g.x+g.w*.12,g.y+g.h*.88,g.w*.76,g.h*.1,'#9aa5b1',5);
  out+=g.face(g.cx,g.y+g.h*.78,Math.min(g.w,g.h)*.55,{eyes:1});
  return out;},
postbox:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.34,g.y+g.h*.12,g.w*.68,g.h*.8,'#c0392b',14);
  out+=g.E(g.cx,g.y+g.h*.14,g.w*.34,g.h*.12,'#c0392b');
  out+=g.R(g.cx-g.w*.2,g.y+g.h*.3,g.w*.4,g.h*.07,c.dark,4);
  out+=g.R(g.cx-g.w*.16,g.y+g.h*.46,g.w*.32,g.h*.16,'#ffffff',4);
  out+=g.face(g.cx,g.y+g.h*.74,Math.min(g.w,g.h)*.78);
  return out;},
guitar:function(g){var c=g.c,out='';
  out+='<g transform="rotate(24 '+n1(g.cx)+' '+n1(g.cy)+')">';
  out+=g.C(g.cx,g.y+g.h*.72,g.w*.42,c.main);
  out+=g.C(g.cx,g.y+g.h*.46,g.w*.3,c.main);
  out+=g.C(g.cx,g.y+g.h*.58,g.w*.16,c.dark);
  out+=g.R(g.cx-g.w*.07,g.y+g.h*.02,g.w*.14,g.h*.44,'#8a5a2b',4);
  out+=g.R(g.cx-g.w*.11,g.y-g.h*.04,g.w*.22,g.h*.1,c.dark,5);
  if(g.pr.bow)out+=g.L(g.cx-g.w*.5,g.y+g.h*.9,g.cx+g.w*.42,g.y+g.h*.2,c.dark,4);
  out+='</g>';
  out+=g.face(g.cx,g.y+g.h*.76,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
piano:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.66)+' L'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.3)+' Q'+n1(g.x+g.w*.7)+' '+n1(g.y+g.h*.08)+' '+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.34)+' Q'+n1(g.x+g.w*.98)+' '+n1(g.y+g.h*.58)+' '+n1(g.x+g.w*.8)+' '+n1(g.y+g.h*.66)+'Z',c.dark);
  out+=g.R(g.x+g.w*.06,g.y+g.h*.62,g.w*.72,g.h*.14,'#ffffff',4);
  for(var i=0;i<9;i++)out+=g.R(g.x+g.w*(.1+.075*i),g.y+g.h*.62,g.w*.04,g.h*.09,c.dark,2);
  out+=g.L(g.x+g.w*.14,g.y+g.h*.76,g.x+g.w*.14,g.y+g.h*.96,c.dark,8)+g.L(g.x+g.w*.72,g.y+g.h*.76,g.x+g.w*.72,g.y+g.h*.96,c.dark,8);
  out+=g.face(g.cx,g.y+g.h*.42,Math.min(g.w,g.h)*.72);
  return out;},
trumpet:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.62)+' '+n1(g.cy-g.h*.1)+' L'+n1(g.x+g.w*.98)+' '+n1(g.cy-g.h*.42)+' L'+n1(g.x+g.w*.98)+' '+n1(g.cy+g.h*.42)+' L'+n1(g.x+g.w*.62)+' '+n1(g.cy+g.h*.1)+'Z','#f4c542');
  out+=g.R(g.x+g.w*.08,g.cy-g.h*.09,g.w*.56,g.h*.18,'#f4c542',8);
  for(var i=0;i<3;i++){out+=g.R(g.x+g.w*(.3+.11*i),g.cy-g.h*.34,g.w*.06,g.h*.3,'#e0a92e',4);
    out+=g.C(g.x+g.w*(.33+.11*i),g.cy-g.h*.38,g.w*.045,'#ffffff');}
  out+=g.P('M'+n1(g.x+g.w*.14)+' '+n1(g.cy+g.h*.08)+' Q'+n1(g.x+g.w*.34)+' '+n1(g.cy+g.h*.42)+' '+n1(g.x+g.w*.58)+' '+n1(g.cy+g.h*.1),null);
  out+=g.face(g.x+g.w*.42,g.cy+g.h*.02,Math.min(g.w,g.h)*.8,{eyes:1});
  return out;},
drum:function(g){var c=g.c,out='';
  out+=g.L(g.cx-g.w*.3,g.y+g.h*.3,g.cx-g.w*.52,g.y+g.h*.02,c.dark,6)+g.C(g.cx-g.w*.54,g.y,8,c.acc);
  out+=g.L(g.cx+g.w*.3,g.y+g.h*.3,g.cx+g.w*.52,g.y+g.h*.02,c.dark,6)+g.C(g.cx+g.w*.54,g.y,8,c.acc);
  out+=g.P('M'+n1(g.cx-g.w*.44)+' '+n1(g.y+g.h*.34)+' L'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.9)+' Q'+n1(g.cx)+' '+n1(g.y+g.h)+' '+n1(g.cx+g.w*.4)+' '+n1(g.y+g.h*.9)+' L'+n1(g.cx+g.w*.44)+' '+n1(g.y+g.h*.34)+'Z',c.main);
  out+=g.E(g.cx,g.y+g.h*.34,g.w*.44,g.h*.13,'#ffffff');
  out+=g.P('M'+n1(g.cx-g.w*.42)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.78)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.78)+' L'+n1(g.cx+g.w*.42)+' '+n1(g.y+g.h*.52),null);
  out+=g.face(g.cx,g.y+g.h*.68,Math.min(g.w,g.h)*.75,{eyes:1});
  return out;},
bell:function(g){var c=g.c,out='';
  out+=g.C(g.cx,g.y+g.h*.1,g.w*.1,c.acc);
  out+=g.P('M'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.cx-g.w*.42)+' '+n1(g.y+g.h*.4)+' '+n1(g.cx-g.w*.44)+' '+n1(g.y+g.h*.78)+' L'+n1(g.cx+g.w*.44)+' '+n1(g.y+g.h*.78)+' Q'+n1(g.cx+g.w*.42)+' '+n1(g.y+g.h*.4)+' '+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.16)+'Z','#f4c542');
  out+=g.R(g.cx-g.w*.44,g.y+g.h*.72,g.w*.88,g.h*.1,'#e0a92e',6);
  out+=g.C(g.cx,g.y+g.h*.92,g.w*.11,c.dark);
  out+=g.face(g.cx,g.y+g.h*.52,Math.min(g.w,g.h)*.78);
  return out;},
harp:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.96)+' L'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.1)+' Q'+n1(g.cx+g.w*.44)+' '+n1(g.y+g.h*.04)+' '+n1(g.cx+g.w*.4)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.78)+' '+n1(g.cx+g.w*.1)+' '+n1(g.y+g.h*.96)+'Z','none','stroke="#e0a92e" stroke-width="13"');
  for(var i=0;i<5;i++){var sx=g.cx-g.w*.2+i*g.w*.13;
    out+=g.L(sx,g.y+g.h*(.14+.05*i),sx,g.y+g.h*.92,c.sub,2.5);}
  out+=g.face(g.cx-g.w*.05,g.y+g.h*.58,Math.min(g.w,g.h)*.72,{eyes:1});
  return out;},
flute:function(g){var c=g.c,out='';
  out+='<g transform="rotate(-8 '+n1(g.cx)+' '+n1(g.cy)+')">';
  out+=g.R(g.x,g.cy-g.h*.13,g.w,g.h*.26,'#c9d4de',g.h*.13);
  out+=g.R(g.x+g.w*.08,g.cy-g.h*.13,g.w*.06,g.h*.26,c.dark,3);
  for(var i=0;i<6;i++)out+=g.C(g.x+g.w*(.34+.1*i),g.cy,g.h*.07,c.dark);
  out+='</g>';
  out+=g.face(g.cx,g.cy+g.h*.34,Math.min(g.w,g.h)*.95,{eyes:2});
  return out;},
note:function(g){var c=g.c,out='';
  out+=g.E(g.cx-g.w*.16,g.y+g.h*.84,g.w*.24,g.h*.14,c.main,'transform="rotate(-18 '+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.84)+')"');
  out+=g.L(g.cx+g.w*.05,g.y+g.h*.82,g.cx+g.w*.05,g.y+g.h*.1,c.main,9);
  out+=g.P('M'+n1(g.cx+g.w*.05)+' '+n1(g.y+g.h*.1)+' Q'+n1(g.cx+g.w*.52)+' '+n1(g.y+g.h*.18)+' '+n1(g.cx+g.w*.44)+' '+n1(g.y+g.h*.48)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.3)+' '+n1(g.cx+g.w*.05)+' '+n1(g.y+g.h*.34)+'Z',c.main);
  out+=g.face(g.cx-g.w*.16,g.y+g.h*.84,Math.min(g.w,g.h)*.62,{eyes:1});
  return out;},
ball:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.46;
  out+=g.C(g.cx,g.cy,r,g.pr.pattern==='lines'?'#f4a259':'#ffffff');
  if(g.pr.pattern==='pent'){
    out+=g.P('M'+n1(g.cx)+' '+n1(g.cy-r*.34)+' L'+n1(g.cx+r*.32)+' '+n1(g.cy-r*.1)+' L'+n1(g.cx+r*.2)+' '+n1(g.cy+r*.28)+' L'+n1(g.cx-r*.2)+' '+n1(g.cy+r*.28)+' L'+n1(g.cx-r*.32)+' '+n1(g.cy-r*.1)+'Z',c.dark);
    for(var i=0;i<5;i++){var a=-Math.PI/2+i/5*Math.PI*2;
      out+=g.L(g.cx+Math.cos(a)*r*.34,g.cy+Math.sin(a)*r*.34,g.cx+Math.cos(a)*r*.92,g.cy+Math.sin(a)*r*.92,c.dark,3.5);}
  }else if(g.pr.pattern==='stitch'){
    out+=g.P('M'+n1(g.cx-r*.62)+' '+n1(g.cy-r*.78)+' Q'+n1(g.cx-r*.2)+' '+n1(g.cy)+' '+n1(g.cx-r*.62)+' '+n1(g.cy+r*.78),null);
    out+=g.P('M'+n1(g.cx+r*.62)+' '+n1(g.cy-r*.78)+' Q'+n1(g.cx+r*.2)+' '+n1(g.cy)+' '+n1(g.cx+r*.62)+' '+n1(g.cy+r*.78),null);
    for(var j=0;j<5;j++){var sy=g.cy-r*.56+j*r*.28;
      out+=g.L(g.cx-r*.44,sy,g.cx-r*.3,sy+r*.12,'#e5484d',3.5);
      out+=g.L(g.cx+r*.44,sy,g.cx+r*.3,sy+r*.12,'#e5484d',3.5);}
  }else{
    out+=g.L(g.cx-r,g.cy,g.cx+r,g.cy,c.dark,4);
    out+=g.L(g.cx,g.cy-r,g.cx,g.cy+r,c.dark,4);
    out+=g.P('M'+n1(g.cx-r*.72)+' '+n1(g.cy-r*.7)+' Q'+n1(g.cx-r*.2)+' '+n1(g.cy)+' '+n1(g.cx-r*.72)+' '+n1(g.cy+r*.7),null);
    out+=g.P('M'+n1(g.cx+r*.72)+' '+n1(g.cy-r*.7)+' Q'+n1(g.cx+r*.2)+' '+n1(g.cy)+' '+n1(g.cx+r*.72)+' '+n1(g.cy+r*.7),null);
  }
  out+=g.face(g.cx,g.cy+r*.42,r*.95,{eyes:2});
  return out;},
racket:function(g){var c=g.c,out='';
  out+='<g transform="rotate(18 '+n1(g.cx)+' '+n1(g.cy)+')">';
  out+=g.E(g.cx,g.y+g.h*.34,g.w*.4,g.h*.34,'none','stroke="'+c.main+'" stroke-width="9"');
  for(var i=-2;i<=2;i++){
    out+=g.L(g.cx+i*g.w*.15,g.y+g.h*.08,g.cx+i*g.w*.15,g.y+g.h*.6,c.sub,2.5);
    out+=g.L(g.cx-g.w*.36,g.y+g.h*(.34+i*.11),g.cx+g.w*.36,g.y+g.h*(.34+i*.11),c.sub,2.5);
  }
  out+=g.L(g.cx,g.y+g.h*.66,g.cx,g.y+g.h*.98,c.dark,11);
  out+='</g>';
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.72);
  return out;},
bat:function(g){var c=g.c,out='';
  out+='<g transform="rotate(16 '+n1(g.cx)+' '+n1(g.cy)+')">';
  out+=g.P('M'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx)+' '+n1(g.y)+' '+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.06)+' L'+n1(g.cx+g.w*.09)+' '+n1(g.y+g.h*.78)+' L'+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.86)+' L'+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.86)+' L'+n1(g.cx-g.w*.09)+' '+n1(g.y+g.h*.78)+'Z','#e8b06a');
  out+='</g>';
  out+=g.face(g.cx,g.y+g.h*.36,Math.min(g.w,g.h)*.9);
  return out;},
glove:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.96)+' L'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.cx-g.w*.42)+' '+n1(g.y+g.h*.12)+' '+n1(g.cx-g.w*.12)+' '+n1(g.y+g.h*.1)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.06)+' '+n1(g.cx+g.w*.38)+' '+n1(g.y+g.h*.34)+' L'+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.96)+'Z','#b06a2c');
  out+=g.E(g.cx+g.w*.34,g.y+g.h*.56,g.w*.17,g.h*.22,'#b06a2c','transform="rotate(-24 '+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.56)+')"');
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.3)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*.52)+' '+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.3),null);
  out+=g.R(g.cx-g.w*.36,g.y+g.h*.82,g.w*.72,g.h*.14,'#8a5a2b',5);
  out+=g.face(g.cx,g.y+g.h*.56,Math.min(g.w,g.h)*.78);
  return out;},
ski:function(g){var c=g.c,out='';
  [-.16,.16].forEach(function(off){
    out+=g.P('M'+n1(g.x+g.w*.04)+' '+n1(g.cy+off*g.h)+' L'+n1(g.x+g.w*.86)+' '+n1(g.cy+off*g.h)+' Q'+n1(g.x+g.w)+' '+n1(g.cy+off*g.h)+' '+n1(g.x+g.w*.98)+' '+n1(g.cy+off*g.h-g.h*.22)+' L'+n1(g.x+g.w*.88)+' '+n1(g.cy+off*g.h-g.h*.06)+' L'+n1(g.x+g.w*.04)+' '+n1(g.cy+off*g.h-g.h*.06)+'Z',c.main);
  });
  out+=g.R(g.cx-g.w*.12,g.cy-g.h*.3,g.w*.24,g.h*.2,c.dark,6);
  out+=g.face(g.cx,g.cy-g.h*.44,Math.min(g.w,g.h)*.95);
  return out;},
surf:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y)+' Q'+n1(g.cx+g.w*.44)+' '+n1(g.y+g.h*.3)+' '+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.86)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h)+' '+n1(g.cx)+' '+n1(g.y+g.h)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h)+' '+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.86)+' Q'+n1(g.cx-g.w*.44)+' '+n1(g.y+g.h*.3)+' '+n1(g.cx)+' '+n1(g.y)+'Z',c.main);
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.06)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.94),null);
  out+=g.pattern(g.cx-g.w*.3,g.y+g.h*.2,g.w*.6,g.h*.6);
  out+=g.face(g.cx,g.y+g.h*.42,Math.min(g.w,g.h)*.95);
  return out;},
trophy:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.12)+' L'+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.12)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.52)+' '+n1(g.cx)+' '+n1(g.y+g.h*.56)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.52)+' '+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.12)+'Z','#f4c542');
  out+=g.P('M'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.18)+' Q'+n1(g.cx-g.w*.62)+' '+n1(g.y+g.h*.22)+' '+n1(g.cx-g.w*.5)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.54)+' '+n1(g.cx-g.w*.26)+' '+n1(g.y+g.h*.5),null);
  out+=g.P('M'+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.18)+' Q'+n1(g.cx+g.w*.62)+' '+n1(g.y+g.h*.22)+' '+n1(g.cx+g.w*.5)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.cx+g.w*.4)+' '+n1(g.y+g.h*.54)+' '+n1(g.cx+g.w*.26)+' '+n1(g.y+g.h*.5),null);
  out+=g.R(g.cx-g.w*.08,g.y+g.h*.56,g.w*.16,g.h*.2,'#e0a92e',4);
  out+=g.R(g.cx-g.w*.3,g.y+g.h*.76,g.w*.6,g.h*.16,c.dark,6);
  out+=g.star(g.cx,g.y+g.h*.32,g.h*.13,c.acc);
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.66,{eyes:1});
  return out;},
medal:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.3)+' '+n1(g.y)+' L'+n1(g.cx-g.w*.06)+' '+n1(g.y)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.42)+' L'+n1(g.cx-g.w*.24)+' '+n1(g.y+g.h*.42)+'Z',c.pink);
  out+=g.P('M'+n1(g.cx+g.w*.3)+' '+n1(g.y)+' L'+n1(g.cx+g.w*.06)+' '+n1(g.y)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.42)+' L'+n1(g.cx+g.w*.24)+' '+n1(g.y+g.h*.42)+'Z',c.sub);
  out+=g.C(g.cx,g.y+g.h*.66,g.w*.36,'#f4c542');
  out+=g.star(g.cx,g.y+g.h*.66,g.w*.2,c.acc);
  out+=g.face(g.cx,g.y+g.h*.72,Math.min(g.w,g.h)*.6,{eyes:1});
  return out;},
tire:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.46;
  out+='<g class="kl-spin"><circle cx="'+n1(g.cx)+'" cy="'+n1(g.cy)+'" r="'+n1(r)+'" fill="'+c.dark+'"/>';
  for(var i=0;i<12;i++){var a=i/12*Math.PI*2;
    out+=g.L(g.cx+Math.cos(a)*r*.82,g.cy+Math.sin(a)*r*.82,g.cx+Math.cos(a)*r*.97,g.cy+Math.sin(a)*r*.97,'#3d4a5c',6);}
  out+='<circle cx="'+n1(g.cx)+'" cy="'+n1(g.cy)+'" r="'+n1(r*.58)+'" fill="#ffffff"/>';
  for(var j=0;j<5;j++){var a2=j/5*Math.PI*2;
    out+=g.L(g.cx,g.cy,g.cx+Math.cos(a2)*r*.54,g.cy+Math.sin(a2)*r*.54,c.acc,8);}
  out+='<circle cx="'+n1(g.cx)+'" cy="'+n1(g.cy)+'" r="'+n1(r*.2)+'" fill="'+c.main+'"/></g>';
  out+=g.face(g.cx,g.cy,r*.8,{eyes:1});
  return out;},
gear:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.4,teeth=9;
  var d='';
  for(var i=0;i<teeth;i++){
    var a0=i/teeth*Math.PI*2,a1=a0+Math.PI/teeth*.55,a2=a0+Math.PI/teeth,a3=a0+Math.PI/teeth*1.55;
    d+=(i?'L':'M')+n1(g.cx+Math.cos(a0)*r)+' '+n1(g.cy+Math.sin(a0)*r)+
      ' L'+n1(g.cx+Math.cos(a0)*r*1.22)+' '+n1(g.cy+Math.sin(a0)*r*1.22)+
      ' L'+n1(g.cx+Math.cos(a1)*r*1.22)+' '+n1(g.cy+Math.sin(a1)*r*1.22)+
      ' L'+n1(g.cx+Math.cos(a2)*r)+' '+n1(g.cy+Math.sin(a2)*r)+
      ' L'+n1(g.cx+Math.cos(a3)*r)+' '+n1(g.cy+Math.sin(a3)*r);
  }
  out+='<g class="kl-spin">'+g.P(d+'Z',c.sub)+'</g>';
  out+=g.C(g.cx,g.cy,r*.42,'#fff8ec');
  out+=g.face(g.cx,g.cy,r*.85,{eyes:1});
  return out;},
wing:function(g){var c=g.c,out='';
  out+='<path class="kl-flap" d="M'+n1(g.x+g.w*.1)+' '+n1(g.y+g.h*.84)+' Q'+n1(g.x+g.w*.16)+' '+n1(g.y+g.h*.16)+' '+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.x+g.w*.72)+' '+n1(g.y+g.h*.34)+' '+n1(g.x+g.w*.78)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.x+g.w*.56)+' '+n1(g.y+g.h*.5)+' '+n1(g.x+g.w*.58)+' '+n1(g.y+g.h*.7)+' Q'+n1(g.x+g.w*.34)+' '+n1(g.y+g.h*.66)+' '+n1(g.x+g.w*.3)+' '+n1(g.y+g.h*.9)+'Z" fill="'+c.light+'" stroke="'+c.dark+'" stroke-width="3.5"/>';
  out+=g.P('M'+n1(g.x+g.w*.18)+' '+n1(g.y+g.h*.78)+' Q'+n1(g.x+g.w*.44)+' '+n1(g.y+g.h*.4)+' '+n1(g.x+g.w*.8)+' '+n1(g.y+g.h*.18),null);
  out+=g.face(g.x+g.w*.44,g.y+g.h*.58,Math.min(g.w,g.h)*.72,{eyes:1});
  return out;},
eye:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.cy)+' Q'+n1(g.cx)+' '+n1(g.y-g.h*.14)+' '+n1(g.x+g.w)+' '+n1(g.cy)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*1.14)+' '+n1(g.x)+' '+n1(g.cy)+'Z','#ffffff');
  out+=g.C(g.cx,g.cy,g.h*.34,c.sub)+g.C(g.cx,g.cy,g.h*.18,c.dark)+g.C(g.cx-g.h*.07,g.cy-g.h*.09,g.h*.06,'#ffffff');
  for(var i=0;i<5;i++){var lx=g.x+g.w*(.18+.16*i);
    out+=g.L(lx,g.y+g.h*.2,lx-g.w*.03,g.y+g.h*.04,c.dark,4);}
  out+=g.P('M'+n1(g.cx-g.w*.1)+' '+n1(g.y+g.h*.88)+' Q'+n1(g.cx)+' '+n1(g.y+g.h)+' '+n1(g.cx+g.w*.1)+' '+n1(g.y+g.h*.88),null);
  return out;},
heart:function(g){var c=g.c,out='';
  out+=g.heart(g.cx,g.cy,Math.min(g.w,g.h)*.46,c.pink);
  out+=g.E(g.cx-g.w*.2,g.cy-g.h*.2,g.w*.1,g.h*.07,'#ffffff','opacity=".65" transform="rotate(-24 '+n1(g.cx-g.w*.2)+' '+n1(g.cy-g.h*.2)+')"');
  out+=g.face(g.cx,g.cy,Math.min(g.w,g.h)*.8);
  return out;},
arrow:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x)+' '+n1(g.cy-g.h*.16)+' L'+n1(g.x+g.w*.58)+' '+n1(g.cy-g.h*.16)+' L'+n1(g.x+g.w*.58)+' '+n1(g.cy-g.h*.42)+' L'+n1(g.x+g.w)+' '+n1(g.cy)+' L'+n1(g.x+g.w*.58)+' '+n1(g.cy+g.h*.42)+' L'+n1(g.x+g.w*.58)+' '+n1(g.cy+g.h*.16)+' L'+n1(g.x)+' '+n1(g.cy+g.h*.16)+'Z',c.main);
  out+=g.face(g.x+g.w*.36,g.cy,Math.min(g.w,g.h)*.85,{eyes:2});
  return out;},
crown:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.x+g.w*.08)+' '+n1(g.y+g.h*.86)+' L'+n1(g.x+g.w*.04)+' '+n1(g.y+g.h*.3)+' L'+n1(g.x+g.w*.3)+' '+n1(g.y+g.h*.56)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.14)+' L'+n1(g.x+g.w*.7)+' '+n1(g.y+g.h*.56)+' L'+n1(g.x+g.w*.96)+' '+n1(g.y+g.h*.3)+' L'+n1(g.x+g.w*.92)+' '+n1(g.y+g.h*.86)+'Z','#f4c542');
  out+=g.C(g.x+g.w*.04,g.y+g.h*.26,g.h*.08,c.pink)+g.C(g.cx,g.y+g.h*.1,g.h*.09,c.pink)+g.C(g.x+g.w*.96,g.y+g.h*.26,g.h*.08,c.pink);
  out+=g.R(g.x+g.w*.08,g.y+g.h*.74,g.w*.84,g.h*.12,'#e0a92e',5);
  out+=g.C(g.cx,g.y+g.h*.6,g.h*.1,c.pink);
  out+=g.face(g.cx,g.y+g.h*.62,Math.min(g.w,g.h)*.7,{eyes:1});
  return out;},
ribbon:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.cy)+' L'+n1(g.x)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.x-g.w*.04)+' '+n1(g.cy)+' '+n1(g.x)+' '+n1(g.y+g.h*.84)+'Z',c.pink);
  out+=g.P('M'+n1(g.cx)+' '+n1(g.cy)+' L'+n1(g.x+g.w)+' '+n1(g.y+g.h*.16)+' Q'+n1(g.x+g.w*1.04)+' '+n1(g.cy)+' '+n1(g.x+g.w)+' '+n1(g.y+g.h*.84)+'Z',c.pink);
  out+=g.P('M'+n1(g.cx-g.w*.08)+' '+n1(g.cy+g.h*.14)+' L'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h)+' L'+n1(g.cx-g.w*.02)+' '+n1(g.y+g.h*.88)+' L'+n1(g.cx+g.w*.04)+' '+n1(g.y+g.h)+' L'+n1(g.cx+g.w*.08)+' '+n1(g.cy+g.h*.14)+'Z',c.sub);
  out+=g.C(g.cx,g.cy,g.h*.2,c.acc);
  out+=g.face(g.cx,g.cy,Math.min(g.w,g.h)*.55,{eyes:1});
  return out;},
button:function(g){var c=g.c,out='',r=Math.min(g.w,g.h)*.46;
  out+=g.C(g.cx,g.cy,r,c.main);
  out+=g.C(g.cx,g.cy,r*.78,'none','stroke="#ffffff" stroke-width="3" stroke-dasharray="5 6" opacity=".8"');
  [[-.2,-.2],[.2,-.2],[-.2,.2],[.2,.2]].forEach(function(o){
    out+=g.C(g.cx+o[0]*r*1.4,g.cy+o[1]*r*1.4,r*.09,c.dark,'stroke="none"');});
  out+=g.face(g.cx,g.cy+r*.42,r*.9,{eyes:1});
  return out;},
screw:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.34,g.y,g.w*.68,g.h*.2,c.sub,8);
  out+=g.L(g.cx-g.w*.2,g.y+g.h*.1,g.cx+g.w*.2,g.y+g.h*.1,c.dark,7);
  out+=g.P('M'+n1(g.cx-g.w*.2)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx)+' '+n1(g.y+g.h)+'Z','#c9d4de');
  for(var i=0;i<4;i++){var sy=g.y+g.h*(.34+.16*i),sw=g.w*(.19-.04*i);
    out+=g.L(g.cx-sw,sy,g.cx+sw,sy+g.h*.07,c.dark,4);}
  out+=g.face(g.cx,g.y+g.h*.44,Math.min(g.w,g.h)*.8,{eyes:1});
  return out;},
spring:function(g){var c=g.c,out='',d='M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.08);
  for(var i=0;i<6;i++){
    d+=' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*(.08+.14*i+.07))+' L'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*(.08+.14*(i+1)));
  }
  out+='<path d="'+d+'" stroke="'+c.sub+'" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
  out+=g.face(g.cx,g.y+g.h*.5,Math.min(g.w,g.h)*.85,{eyes:2});
  return out;},
magnet:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.42)+' A'+n1(g.w*.36)+' '+n1(g.h*.36)+' 0 0 1 '+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.42)+' L'+n1(g.cx+g.w*.36)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx+g.w*.12)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx+g.w*.12)+' '+n1(g.y+g.h*.44)+' A'+n1(g.w*.12)+' '+n1(g.h*.14)+' 0 0 0 '+n1(g.cx-g.w*.12)+' '+n1(g.y+g.h*.44)+' L'+n1(g.cx-g.w*.12)+' '+n1(g.y+g.h*.94)+'Z',c.pink);
  out+=g.R(g.cx-g.w*.36,g.y+g.h*.78,g.w*.24,g.h*.16,'#ffffff',3)+g.R(g.cx+g.w*.12,g.y+g.h*.78,g.w*.24,g.h*.16,'#ffffff',3);
  out+=g.face(g.cx,g.y+g.h*.3,Math.min(g.w,g.h)*.72,{eyes:2});
  return out;},
bulb:function(g){var c=g.c,out='';
  for(var i=0;i<8;i++){var a=i/8*Math.PI*2;
    if(Math.sin(a)>.55)continue;
    out+=g.L(g.cx+Math.cos(a)*g.w*.46,g.y+g.h*.36+Math.sin(a)*g.h*.34,g.cx+Math.cos(a)*g.w*.56,g.y+g.h*.36+Math.sin(a)*g.h*.42,'#f4a259',6);}
  out+=g.C(g.cx,g.y+g.h*.36,g.w*.4,'#f7d774');
  out+=g.P('M'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.66)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.66)+' L'+n1(g.cx+g.w*.13)+' '+n1(g.y+g.h*.9)+' L'+n1(g.cx-g.w*.13)+' '+n1(g.y+g.h*.9)+'Z','#9aa5b1');
  out+=g.L(g.cx-g.w*.15,g.y+g.h*.76,g.cx+g.w*.15,g.y+g.h*.76,c.dark,4)+g.L(g.cx-g.w*.14,g.y+g.h*.84,g.cx+g.w*.14,g.y+g.h*.84,c.dark,4);
  out+=g.face(g.cx,g.y+g.h*.36,Math.min(g.w,g.h)*.82);
  return out;},
battery:function(g){var c=g.c,out='';
  out+=g.R(g.cx-g.w*.14,g.y,g.w*.28,g.h*.08,c.dark,4);
  out+=g.R(g.cx-g.w*.34,g.y+g.h*.08,g.w*.68,g.h*.9,c.light,12);
  out+=g.R(g.cx-g.w*.34,g.y+g.h*.44,g.w*.68,g.h*.54,c.main,10);
  out+=g.P('M'+n1(g.cx+g.w*.08)+' '+n1(g.y+g.h*.2)+' L'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx+g.w*.02)+' '+n1(g.y+g.h*.52)+' L'+n1(g.cx-g.w*.08)+' '+n1(g.y+g.h*.8)+' L'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.46)+' L'+n1(g.cx)+' '+n1(g.y+g.h*.46)+'Z','#f4c542');
  out+=g.face(g.cx,g.y+g.h*.7,Math.min(g.w,g.h)*.8,{eyes:1});
  return out;},
robot:function(g){var c=g.c,out='';
  out+=g.L(g.cx,g.y+g.h*.14,g.cx,g.y+g.h*.02,c.dark,5)+g.C(g.cx,g.y,g.h*.06,c.pink);
  out+=g.R(g.cx-g.w*.36,g.y+g.h*.14,g.w*.72,g.h*.46,c.light,16);
  out+=g.R(g.cx-g.w*.28,g.y+g.h*.22,g.w*.56,g.h*.3,c.dark,12);
  out+=g.C(g.cx-g.w*.13,g.y+g.h*.36,g.h*.055,'#7fe8d8','stroke="none"')+g.C(g.cx+g.w*.13,g.y+g.h*.36,g.h*.055,'#7fe8d8','stroke="none"');
  out+=g.L(g.cx-g.w*.1,g.y+g.h*.47,g.cx+g.w*.1,g.y+g.h*.47,'#7fe8d8',4);
  out+=g.R(g.cx-g.w*.3,g.y+g.h*.62,g.w*.6,g.h*.3,c.main,12);
  out+=g.C(g.cx,g.y+g.h*.76,g.h*.08,c.acc);
  out+='<path class="kl-wag" d="M'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.68)+' Q'+n1(g.cx-g.w*.56)+' '+n1(g.y+g.h*.6)+' '+n1(g.cx-g.w*.54)+' '+n1(g.y+g.h*.42)+'" stroke="'+c.sub+'" stroke-width="11" fill="none" stroke-linecap="round"/>';
  out+='<path class="kl-wag" d="M'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.68)+' Q'+n1(g.cx+g.w*.56)+' '+n1(g.y+g.h*.76)+' '+n1(g.cx+g.w*.52)+' '+n1(g.y+g.h*.92)+'" stroke="'+c.sub+'" stroke-width="11" fill="none" stroke-linecap="round"/>';
  out+=g.C(g.cx-g.w*.34,g.y+g.h*.38,g.h*.07,c.acc)+g.C(g.cx+g.w*.34,g.y+g.h*.38,g.h*.07,c.acc);
  return out;},
ghost:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.94)+' L'+n1(g.cx-g.w*.4)+' '+n1(g.y+g.h*.4)+' Q'+n1(g.cx-g.w*.4)+' '+n1(g.y)+' '+n1(g.cx)+' '+n1(g.y)+' Q'+n1(g.cx+g.w*.4)+' '+n1(g.y)+' '+n1(g.cx+g.w*.4)+' '+n1(g.y+g.h*.4)+' L'+n1(g.cx+g.w*.4)+' '+n1(g.y+g.h*.94)+
    ' l'+n1(-g.w*.13)+' '+n1(-g.h*.12)+' l'+n1(-g.w*.14)+' '+n1(g.h*.12)+' l'+n1(-g.w*.13)+' '+n1(-g.h*.12)+' l'+n1(-g.w*.13)+' '+n1(g.h*.12)+' l'+n1(-g.w*.13)+' '+n1(-g.h*.12)+' l'+n1(-g.w*.14)+' '+n1(g.h*.12)+'Z','#f2f4ff');
  out+=g.face(g.cx,g.y+g.h*.4,Math.min(g.w,g.h)*.85,{mouth:'open'});
  return out;},
angel:function(g){var c=g.c,out='';
  [-1,1].forEach(function(sgn){
    out+='<path class="kl-flap" d="M'+n1(g.cx+sgn*g.w*.16)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.cx+sgn*g.w*.62)+' '+n1(g.y+g.h*.14)+' '+n1(g.cx+sgn*g.w*.54)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.cx+sgn*g.w*.34)+' '+n1(g.y+g.h*.46)+' '+n1(g.cx+sgn*g.w*.3)+' '+n1(g.y+g.h*.66)+' Q'+n1(g.cx+sgn*g.w*.2)+' '+n1(g.y+g.h*.56)+' '+n1(g.cx+sgn*g.w*.16)+' '+n1(g.y+g.h*.44)+'Z" fill="#ffffff" stroke="'+c.dark+'" stroke-width="3.5"/>';
  });
  out+=g.E(g.cx,g.y+g.h*.1,g.w*.24,g.h*.06,'none','stroke="#f4c542" stroke-width="6"');
  out+=g.C(g.cx,g.y+g.h*.34,g.w*.24,'#ffe3c2');
  out+=g.P('M'+n1(g.cx-g.w*.14)+' '+n1(g.y+g.h*.54)+' L'+n1(g.cx+g.w*.14)+' '+n1(g.y+g.h*.54)+' L'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.96)+' L'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.96)+'Z','#ffffff');
  out+=g.face(g.cx,g.y+g.h*.34,Math.min(g.w,g.h)*.66);
  return out;},
santa:function(g){var c=g.c,out='';
  out+=g.C(g.cx,g.y+g.h*.44,g.w*.34,'#ffe3c2');
  out+=g.P('M'+n1(g.cx-g.w*.36)+' '+n1(g.y+g.h*.4)+' Q'+n1(g.cx-g.w*.3)+' '+n1(g.y+g.h*.02)+' '+n1(g.cx+g.w*.06)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.cx+g.w*.42)+' '+n1(g.y+g.h*.1)+' '+n1(g.cx+g.w*.48)+' '+n1(g.y+g.h*.3)+' Q'+n1(g.cx+g.w*.3)+' '+n1(g.y+g.h*.24)+' '+n1(g.cx+g.w*.2)+' '+n1(g.y+g.h*.36)+'Z','#c0392b');
  out+=g.C(g.cx+g.w*.5,g.y+g.h*.32,g.w*.1,'#ffffff');
  out+=g.R(g.cx-g.w*.38,g.y+g.h*.34,g.w*.76,g.h*.12,'#ffffff',g.h*.06);
  out+=g.P('M'+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.cx)+' '+n1(g.y+g.h*1.02)+' '+n1(g.cx+g.w*.34)+' '+n1(g.y+g.h*.52)+' Q'+n1(g.cx+g.w*.16)+' '+n1(g.y+g.h*.68)+' '+n1(g.cx)+' '+n1(g.y+g.h*.62)+' Q'+n1(g.cx-g.w*.16)+' '+n1(g.y+g.h*.68)+' '+n1(g.cx-g.w*.34)+' '+n1(g.y+g.h*.52)+'Z','#ffffff');
  out+=g.C(g.cx,g.y+g.h*.56,g.w*.09,'#e5488c');
  out+=g.face(g.cx,g.y+g.h*.44,Math.min(g.w,g.h)*.7,{mouth:'smile'});
  return out;},
shell:function(g){var c=g.c,out='';
  out+=g.P('M'+n1(g.cx)+' '+n1(g.y+g.h*.94)+' L'+n1(g.x+g.w*.06)+' '+n1(g.y+g.h*.44)+' Q'+n1(g.x+g.w*.1)+' '+n1(g.y+g.h*.08)+' '+n1(g.cx)+' '+n1(g.y+g.h*.06)+' Q'+n1(g.x+g.w*.9)+' '+n1(g.y+g.h*.08)+' '+n1(g.x+g.w*.94)+' '+n1(g.y+g.h*.44)+'Z',c.main);
  for(var i=0;i<5;i++){var a=Math.PI*(.12+.19*i);
    out+=g.L(g.cx,g.y+g.h*.9,g.cx+Math.cos(a)*g.w*.46,g.y+g.h*.9-Math.sin(a)*g.h*.78,c.dark,3);}
  out+=g.C(g.cx,g.y+g.h*.9,g.h*.09,c.acc);
  out+=g.face(g.cx,g.y+g.h*.52,Math.min(g.w,g.h)*.72);
  return out;}
});

/* ---------- 変換：life互換オブジェクトを返す ---------- */
var MOVE_BY_ARCH={vehicle:'run',bike:'run',train:'run',plane:'fly',heli:'fly',rocket:'fly',ufo:'drift',boat:'swim',sub:'swim',board:'run',
 fish:'swim',octopus:'swim',crab:'wave',shrimp:'swim',turtle:'drift',frog:'hop',snake:'wave',bird:'fly',insect:'fly',snail:'drift',
 mammal:'hop',dino:'run',balloonride:'drift',ball:'bounce',tire:'spin',gear:'spin',star:'drift',sun:'drift',moon:'drift',
 cloud:'drift',rainbow:'drift',snowflake:'spin',comet:'fly',planet:'drift',ghost:'drift',angel:'fly',wing:'fly',spring:'bounce'};
var MOVE_WORD={run:'疾走種',fly:'飛行種',swim:'遊泳種',hop:'跳躍種',spin:'回転種',drift:'漂流種',bounce:'反発種',wave:'波動種'};
var NAME_SYL=['ポ','ル','タ','ミ','ク','ラ','ノ','セ','リ','ユ','カ','モ','チ','ワ','ソ','ヒ','ヌ','ケ','ロ','ピ','プ','ペ','ボ','ド','ゴ','ズ','バ','ビ','ガ','ギ','グ','ザ','ジ','ダ','パ','モコ','フワ','キラ','ポヨ','ピコ','モチ','ユラ','コロ','サラ','トル','ミル','ハル','ユキ','ソラ','ウミ','ホシ','ツキ','カゼ','ユメ','モリ'];
var TITLES=['疾走する','漂う','跳ねる','回る','泳ぐ','舞う','うたう','光る','笑う','駆ける','揺れる','瞬く','転がる','浮かぶ','踊る','囁く','跳ぶ','流れる'];
function catById(id){for(var i=0;i<CATS.length;i++)if(CATS[i][0]===id)return CATS[i];return null;}
function convert(id,strokes,baseColor,seed){
  var cat=catById(id);if(!cat)return null;
  var f=features(strokes);if(!f)return null;
  if(seed==null)seed=(Math.random()*0xFFFFFF)|0;
  var built=buildSVG(cat,f,baseColor,seed,strokes);
  var rnd=mulberry32((seed^0x5EED)|0);
  function pick(a){return a[Math.floor(rnd()*a.length)];}
  var move=MOVE_BY_ARCH[cat[3]]||pick(['hop','drift','wave','bounce']);
  var motion={type:move,word:MOVE_WORD[move],
    ax:.1+rnd()*.2,ay:.03+rnd()*.13,wx:.5+rnd()*1.1,wy:.7+rnd()*1.5,
    phx:rnd()*6.28,phy:rnd()*6.28,rot:(2+rnd()*12)*(rnd()<.5?1:-1),
    squash:.03+rnd()*.1,speed:.7+rnd()*1.1,
    spin:move==='spin'?.6+rnd()*(rnd()<.5?1:-1):0};
  var name=cat[1]+'の'+pick(NAME_SYL)+pick(NAME_SYL)+(rnd()<.4?pick(NAME_SYL):'');
  return{seed:seed,name:name,title:pick(TITLES),
    species:cat[1]+'キャラ（'+cat[2]+'・'+MOVE_WORD[move]+'）',
    svg:built.svg,motion:motion,parts:[],pattern:'similar',scheme:'similar',
    reasons:['近似変換：'+cat[1]+'（'+reasonFor(cat,f)+'）',
      'あなたの線の縦横比'+f.aspect.toFixed(2)+'・傾き'+Math.round(f.tilt)+'°・色を個体差に反映',
      '描いた線そのものを模様として重ねた世界に1つの'+cat[1]+'キャラ'],
    features:f,evolution:0,colors:built.colors,eyes:2,
    verb:MOVE_WORD[move].replace('種','')+'し始めました',
    similar:{type:'category',id:cat[0],label:cat[1]}};
}
/* 部品変換：対象ストロークを綺麗な部品に置き換え、残りは通常生成 */
function partSVG(partId,box,f,baseColor,seed){
  var rnd=mulberry32(seed||1);
  var c={main:baseColor||'#e4572e',sub:'#1b998b',acc:'#f2b705',dark:'#173f5f',light:'#dceef7',pink:'#e5488c',white:'#fff'};
  /* 300x190座標へ写像（life.jsと同じ正規化） */
  var pad=34,W=300,H=190;
  var sc=Math.min((W-pad*2)/f.w,(H-pad*2)/f.h);
  var ox=(W-f.w*sc)/2,oy=(H-f.h*sc)/2;
  var bx=ox+(box.x-f.minX)*sc,by=oy+(box.y-f.minY)*sc,bw=Math.max(18,box.w*sc),bh=Math.max(18,box.h*sc);
  var cx=bx+bw/2,cy=by+bh/2;
  var g={x:bx,y:by,w:bw,h:bh,cx:cx,cy:cy,c:c,pr:{},rnd:rnd,
    range:function(a,b){return a+rnd()*(b-a);},pick:function(a){return a[Math.floor(rnd()*a.length)];},
    chance:function(p){return rnd()<p;},f:f};
  /* buildSVG内のプリミティブを再利用するため最小限を複製 */
  g.E=function(ex,ey,rx,ry,fill,extra){return '<ellipse cx="'+n1(ex)+'" cy="'+n1(ey)+'" rx="'+n1(rx)+'" ry="'+n1(ry)+'" fill="'+fill+'" stroke="'+c.dark+'" stroke-width="3.5" '+(extra||'')+'/>';};
  g.C=function(ex,ey,r,fill,extra){return g.E(ex,ey,r,r,fill,extra);};
  g.R=function(rx,ry,rw,rh,fill,rad,extra){return '<rect x="'+n1(rx)+'" y="'+n1(ry)+'" width="'+n1(rw)+'" height="'+n1(rh)+'" rx="'+n1(rad==null?8:rad)+'" fill="'+fill+'" stroke="'+c.dark+'" stroke-width="3.5" '+(extra||'')+'/>';};
  g.P=function(d,fill,extra){return '<path d="'+d+'" fill="'+(fill||'none')+'" stroke="'+c.dark+'" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" '+(extra||'')+'/>';};
  g.L=function(x1,y1,x2,y2,col,wd){return '<path d="M'+n1(x1)+' '+n1(y1)+' L'+n1(x2)+' '+n1(y2)+'" stroke="'+(col||c.dark)+'" stroke-width="'+(wd||4)+'" stroke-linecap="round" fill="none"/>';};
  g.face=function(){return '';};
  g.pattern=function(){return '';};
  g.accessory=function(){return '';};
  g.wheel=function(wx,wy,r){return '<g class="kl-spin"><circle cx="'+n1(wx)+'" cy="'+n1(wy)+'" r="'+n1(r)+'" fill="'+c.dark+'"/><circle cx="'+n1(wx)+'" cy="'+n1(wy)+'" r="'+n1(r*.52)+'" fill="#fff"/><path d="M'+n1(wx-r*.5)+' '+n1(wy)+' H'+n1(wx+r*.5)+' M'+n1(wx)+' '+n1(wy-r*.5)+' V'+n1(wy+r*.5)+'" stroke="'+c.acc+'" stroke-width="3"/><circle cx="'+n1(wx)+'" cy="'+n1(wy)+'" r="'+n1(r*.18)+'" fill="'+c.acc+'"/></g>';};
  g.star=function(sx,sy,r,fill){var d='';for(var i=0;i<10;i++){var a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.48:r;d+=(i?'L':'M')+n1(sx+Math.cos(a)*rr)+' '+n1(sy+Math.sin(a)*rr);}return g.P(d+'Z',fill||c.acc);};
  g.heart=function(hx,hy,s,fill){return g.P('M'+n1(hx)+' '+n1(hy+s*.75)+' C'+n1(hx-s*1.15)+' '+n1(hy)+','+n1(hx-s*.62)+' '+n1(hy-s*.85)+','+n1(hx)+' '+n1(hy-s*.28)+' C'+n1(hx+s*.62)+' '+n1(hy-s*.85)+','+n1(hx+s*1.15)+' '+n1(hy)+','+n1(hx)+' '+n1(hy+s*.75)+'Z',fill||c.pink);};
  if(partId==='tire')return g.wheel(cx,cy,Math.min(bw,bh)/2);
  if(partId==='eye')return BUILDERS.eye(g);
  if(partId==='wing')return BUILDERS.wing(g);
  if(partId==='star')return g.star(cx,cy,Math.min(bw,bh)/2,c.acc);
  if(partId==='leaf')return BUILDERS.leaf(g);
  if(partId==='ear')return g.P('M'+n1(bx)+' '+n1(by+bh)+' L'+n1(cx)+' '+n1(by)+' L'+n1(bx+bw)+' '+n1(by+bh)+'Z',c.main)+
    g.P('M'+n1(cx-bw*.18)+' '+n1(by+bh*.82)+' L'+n1(cx)+' '+n1(by+bh*.34)+' L'+n1(cx+bw*.18)+' '+n1(by+bh*.82)+'Z',c.pink);
  if(partId==='horn')return g.P('M'+n1(bx)+' '+n1(by+bh)+' Q'+n1(bx+bw*.2)+' '+n1(by)+' '+n1(bx+bw*.85)+' '+n1(by+bh*.1)+' Q'+n1(bx+bw*.5)+' '+n1(by+bh*.5)+' '+n1(bx+bw)+' '+n1(by+bh)+'Z',c.light);
  if(partId==='tail')return '<path class="kl-wag" d="M'+n1(bx)+' '+n1(by+bh*.8)+' Q'+n1(cx)+' '+n1(by-bh*.2)+' '+n1(bx+bw)+' '+n1(by+bh*.3)+'" stroke="'+c.sub+'" stroke-width="'+n1(Math.max(6,bh*.22))+'" fill="none" stroke-linecap="round"/><circle cx="'+n1(bx+bw)+' cy="'+n1(by+bh*.3)+'" r="'+n1(Math.max(5,bh*.16))+'" fill="'+c.acc+'"/>';
  if(partId==='propeller')return '<g class="kl-spin"><ellipse cx="'+n1(cx)+'" cy="'+n1(cy)+'" rx="'+n1(bw/2)+'" ry="'+n1(Math.max(5,bh*.22))+'" fill="'+c.acc+'" opacity=".9"/><ellipse cx="'+n1(cx)+'" cy="'+n1(cy)+'" rx="'+n1(Math.max(5,bw*.12))+'" ry="'+n1(bh/2)+'" fill="'+c.sub+'" opacity=".75"/></g><circle cx="'+n1(cx)+'" cy="'+n1(cy)+'" r="'+n1(Math.max(4,bh*.16))+'" fill="'+c.dark+'"/>';
  return g.star(cx,cy,Math.min(bw,bh)/2,c.acc);
}
function convertPart(partId,strokeIndex,strokes,baseColor,seed){
  var f=features(strokes);if(!f)return null;
  if(seed==null)seed=(Math.random()*0xFFFFFF)|0;
  var target=strokes[strokeIndex];
  if(!target)return null;
  var xs=target.pts.map(function(p){return p.x}),ys=target.pts.map(function(p){return p.y});
  var box={x:Math.min.apply(null,xs),y:Math.min.apply(null,ys),
    w:Math.max.apply(null,xs)-Math.min.apply(null,xs),
    h:Math.max.apply(null,ys)-Math.min.apply(null,ys)};
  var rest=strokes.filter(function(s,i){return i!==strokeIndex;});
  var label=(PARTS.filter(function(p){return p.id===partId;})[0]||{}).label||partId;
  var life;
  if(rest.length&&window.KakiLife){
    life=window.KakiLife.generate(rest,null,baseColor,seed);
    /* 残りの線で正規化が変わるため、部品位置は全体の特徴で写像し直す */
    var part=partSVG(partId,box,f,baseColor,seed);
    life.svg=life.svg.replace('</svg>',part+'</svg>');
  }else{
    life=convert(partId==='tire'?'tire':partId==='eye'?'eye':partId==='wing'?'wing':partId==='star'?'star':partId==='leaf'?'leaf':'star',
      strokes,baseColor,seed);
    if(!life)return null;
  }
  life.species=life.species+'（'+label+'変換）';
  life.reasons=(life.reasons||[]).concat(['部品変換：似ていた線を綺麗な'+label+'に置き換え']);
  life.similar={type:'part',id:partId,label:label,strokeIndex:strokeIndex};
  return life;
}
/* 法人ホワイトボード用：カテゴリの綺麗な輪郭線（ストローク） */
function outlineStrokes(id,box,color,width){
  var cat=catById(id);if(!cat)return[];
  box=box||{x:.18,y:.2,w:.64,h:.6};
  var cx=box.x+box.w/2,cy=box.y+box.h/2;
  function pts(list){return list.map(function(p){return{x:box.x+p[0]*box.w,y:box.y+p[1]*box.h};});}
  function ellipse(n){var o=[];for(var i=0;i<=n;i++){var a=i/n*Math.PI*2;o.push([.5+Math.cos(a)*.48,.5+Math.sin(a)*.46]);}return o;}
  function star(n){var o=[];for(var i=0;i<=n*2;i++){var a=-Math.PI/2+i*Math.PI/n,r=i%2?.22:.48;o.push([.5+Math.cos(a)*r,.5+Math.sin(a)*r]);}return o;}
  var arch=cat[3],shapes=[];
  if(arch==='star'||arch==='snowflake')shapes=[star(5)];
  else if(arch==='heart')shapes=[pts([[.5,.92],[.08,.5],[.16,.14],[.5,.3],[.84,.14],[.92,.5],[.5,.92]])];
  else if(arch==='house'||arch==='shrine'||arch==='church')shapes=[pts([[.04,.44],[.5,.04],[.96,.44],[.86,.44],[.86,.96],[.14,.96],[.14,.44],[.04,.44]]),pts([[.4,.96],[.4,.64],[.6,.64],[.6,.96]])];
  else if(arch==='vehicle'||arch==='train'||arch==='boat'||arch==='sub')shapes=[pts([[.04,.72],[.08,.44],[.3,.4],[.42,.18],[.66,.18],[.8,.4],[.96,.46],[.96,.72],[.04,.72]]),
    ellipse(20).map(function(p){return[.22+p[0]*.16-.08,.8+p[1]*.16-.08];}),
    ellipse(20).map(function(p){return[.78+p[0]*.16-.08,.8+p[1]*.16-.08];})];
  else if(arch==='tree'||arch==='flower'||arch==='mushroom')shapes=[ellipse(24).map(function(p){return[.5+(p[0]-.5)*.8,.34+(p[1]-.5)*.62];}),pts([[.5,.62],[.5,.98]])];
  else if(arch==='arrow')shapes=[pts([[.02,.36],[.58,.36],[.58,.12],[.98,.5],[.58,.88],[.58,.64],[.02,.64],[.02,.36]])];
  else if(arch==='mountain'||arch==='tent'||arch==='pyramid'||arch==='onigiri')shapes=[pts([[.02,.96],[.5,.06],[.98,.96],[.02,.96]])];
  else if(cat[4]>=1.5)shapes=[pts([[.03,.3],[.97,.3],[.97,.74],[.03,.74],[.03,.3]])];
  else if(cat[4]<=.65)shapes=[pts([[.3,.03],[.7,.03],[.7,.97],[.3,.97],[.3,.03]])];
  else shapes=[ellipse(28)];
  return shapes.map(function(s){
    return{color:color||'#173f5f',width:width||5,tool:'pen',
      pts:Array.isArray(s[0])?pts(s):s};
  });
}
var KakiSimilar={suggest:suggest,suggestParts:suggestParts,convert:convert,
  convertPart:convertPart,outlineStrokes:outlineStrokes,features:features,
  categories:CATS.map(function(c){return{id:c[0],label:c[1],genre:c[2],arch:c[3]};}),
  parts:PARTS};
if(typeof window!=='undefined')window.KakiSimilar=KakiSimilar;
if(typeof module!=='undefined'&&module.exports)module.exports=KakiSimilar;
})();
