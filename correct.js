/* カキウゴク AI補正エンジン（端末内幾何解析・外部APIなし）
   円→正円、直線スナップ、四角・三角・ハート・星・矢印の整形、
   線の震え除去、輪郭クローズ、左右対称化、角の丸み統一。
   入力 pts は正規化座標 {x:0..1,y:0..1}。aspect=画面の幅/高さ。 */
(function(global){
"use strict";
function dist(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
function clone(pts){return pts.map(function(p){return{x:p.x,y:p.y};});}
function dedupe(pts){
  var o=[];pts.forEach(function(p){if(!o.length||dist(o[o.length-1],p)>1e-4)o.push({x:p.x,y:p.y});});
  return o;
}
function pathLen(pts){var L=0;for(var i=1;i<pts.length;i++)L+=dist(pts[i-1],pts[i]);return L;}
function resample(pts,n,closed){
  var src=closed?pts.concat([pts[0]]):pts;
  var L=pathLen(src);if(L<1e-6)return clone(pts);
  var step=L/(closed?n:n-1),o=[{x:src[0].x,y:src[0].y}],acc=0,prev=src[0];
  for(var i=1;i<src.length&&o.length<n;i++){
    var cur=src[i],d=dist(prev,cur);
    while(acc+d>=step&&o.length<n){
      var t=d<1e-9?0:(step-acc)/d;
      var np={x:prev.x+(cur.x-prev.x)*t,y:prev.y+(cur.y-prev.y)*t};
      o.push(np);prev=np;d=dist(prev,cur);acc=0;
    }
    acc+=d;prev=cur;
  }
  while(o.length<n)o.push({x:src[src.length-1].x,y:src[src.length-1].y});
  return o;
}
function smooth(pts,passes,closed){
  var cur=clone(pts);
  for(var k=0;k<passes;k++){
    var o=[];
    for(var i=0;i<cur.length;i++){
      if(!closed&&(i===0||i===cur.length-1)){o.push(cur[i]);continue;}
      var a=cur[(i-1+cur.length)%cur.length],b=cur[i],c=cur[(i+1)%cur.length];
      o.push({x:(a.x+2*b.x+c.x)/4,y:(a.y+2*b.y+c.y)/4});
    }
    cur=o;
  }
  return cur;
}
function bbox(pts){
  var xs=pts.map(function(p){return p.x}),ys=pts.map(function(p){return p.y});
  var minX=Math.min.apply(null,xs),maxX=Math.max.apply(null,xs);
  var minY=Math.min.apply(null,ys),maxY=Math.max.apply(null,ys);
  return{minX:minX,maxX:maxX,minY:minY,maxY:maxY,w:maxX-minX,h:maxY-minY,
    cx:(minX+maxX)/2,cy:(minY+maxY)/2};
}
function centroid(pts){
  var sx=0,sy=0;pts.forEach(function(p){sx+=p.x;sy+=p.y;});
  return{x:sx/pts.length,y:sy/pts.length};
}
/* 主成分（直線らしさ・向き） */
function pca(pts){
  var c=centroid(pts),sxx=0,syy=0,sxy=0;
  pts.forEach(function(p){var dx=p.x-c.x,dy=p.y-c.y;sxx+=dx*dx;syy+=dy*dy;sxy+=dx*dy;});
  var theta=.5*Math.atan2(2*sxy,sxx-syy);
  var l1=(sxx+syy)/2+Math.sqrt(Math.pow((sxx-syy)/2,2)+sxy*sxy);
  var l2=Math.max(0,(sxx+syy)/2-Math.sqrt(Math.pow((sxx-syy)/2,2)+sxy*sxy));
  return{c:c,theta:theta,linearity:l1>0?1-l2/l1:0,
    rms:Math.sqrt(l2/Math.max(1,pts.length))};
}
/* Ramer-Douglas-Peucker 簡略化（角の検出） */
function rdp(pts,eps){
  if(pts.length<3)return clone(pts);
  var a=pts[0],b=pts[pts.length-1],dmax=0,idx=0;
  var dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1e-9;
  for(var i=1;i<pts.length-1;i++){
    var d=Math.abs(dy*pts[i].x-dx*pts[i].y+b.x*a.y-b.y*a.x)/len;
    if(d>dmax){dmax=d;idx=i;}
  }
  if(dmax>eps){
    var left=rdp(pts.slice(0,idx+1),eps),right=rdp(pts.slice(idx),eps);
    return left.slice(0,-1).concat(right);
  }
  return[a,b];
}
function angleAt(a,b,c){
  var v1={x:a.x-b.x,y:a.y-b.y},v2={x:c.x-b.x,y:c.y-b.y};
  var d=(v1.x*v2.x+v1.y*v2.y)/((Math.hypot(v1.x,v1.y)*Math.hypot(v2.x,v2.y))||1e-9);
  return Math.acos(Math.max(-1,Math.min(1,d)))*180/Math.PI;
}
function roundedPoly(verts,r,nPer){
  /* 角の丸みを統一した閉多角形 */
  var o=[],n=verts.length;
  for(var i=0;i<n;i++){
    var prev=verts[(i-1+n)%n],v=verts[i],next=verts[(i+1)%n];
    var d1=dist(prev,v),d2=dist(v,next),rr=Math.min(r,d1*.32,d2*.32);
    var p1={x:v.x+(prev.x-v.x)/d1*rr,y:v.y+(prev.y-v.y)/d1*rr};
    var p2={x:v.x+(next.x-v.x)/d2*rr,y:v.y+(next.y-v.y)/d2*rr};
    o.push(p1);
    for(var k=1;k<=nPer;k++){
      var t=k/(nPer+1),mt=1-t;
      o.push({x:mt*mt*p1.x+2*mt*t*v.x+t*t*p2.x,y:mt*mt*p1.y+2*mt*t*v.y+t*t*p2.y});
    }
    o.push(p2);
  }
  o.push({x:o[0].x,y:o[0].y});
  return o;
}
function straightEdges(verts,closed){
  var o=[],seq=closed?verts.concat([verts[0]]):verts;
  for(var i=0;i<seq.length-1;i++){
    var a=seq[i],b=seq[i+1],n=Math.max(2,Math.round(dist(a,b)/.012));
    for(var k=0;k<n;k++)o.push({x:a.x+(b.x-a.x)*k/n,y:a.y+(b.y-a.y)*k/n});
  }
  o.push({x:seq[seq.length-1].x,y:seq[seq.length-1].y});
  return o;
}
function ellipsePts(cx,cy,rx,ry,n){
  var o=[];for(var i=0;i<=n;i++){var a=i/n*Math.PI*2;o.push({x:cx+rx*Math.cos(a),y:cy+ry*Math.sin(a)});}
  return o;
}
function heartPts(bb){
  var raw=[];
  for(var i=0;i<=72;i++){
    var t=i/72*Math.PI*2;
    var x=16*Math.pow(Math.sin(t),3);
    var y=13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t);
    raw.push({x:x,y:-y});
  }
  var rb=bbox(raw);
  return raw.map(function(p){
    return{x:bb.minX+(p.x-rb.minX)/rb.w*bb.w,y:bb.minY+(p.y-rb.minY)/rb.h*bb.h};
  });
}
function starPts(bb,rot){
  var cx=bb.cx,cy=bb.cy,R=Math.max(bb.w,bb.h)/2,r=R*.42,o=[];
  for(var i=0;i<=10;i++){
    var a=rot-Math.PI/2+i*Math.PI/5,rad=i%2?r:R;
    o.push({x:cx+rad*Math.cos(a)*Math.min(1,bb.w/Math.max(bb.w,bb.h)*1.15),
            y:cy+rad*Math.sin(a)*Math.min(1,bb.h/Math.max(bb.w,bb.h)*1.15)});
  }
  return straightEdges(o.slice(0,10),true);
}
function selfIntersections(pts){
  function seg(a,b,c,d){
    function cr(o,p,q){return(p.x-o.x)*(q.y-o.y)-(p.y-o.y)*(q.x-o.x);}
    var d1=cr(c,d,a),d2=cr(c,d,b),d3=cr(a,b,c),d4=cr(a,b,d);
    return((d1>0)!==(d2>0))&&((d3>0)!==(d4>0));
  }
  var s=resample(pts,Math.min(60,pts.length),false),cnt=0;
  for(var i=0;i<s.length-1;i++)for(var j=i+2;j<s.length-1;j++){
    if(i===0&&j===s.length-2)continue;
    if(seg(s[i],s[i+1],s[j],s[j+1]))cnt++;
  }
  return cnt;
}
function symmetrize(pts,closed){
  var bb=bbox(pts),axis=bb.cx,n=pts.length,o=[];
  for(var i=0;i<n;i++){
    var a=pts[i],b=pts[(n-1-i+n)%n];
    var mx=2*axis-b.x;
    o.push({x:(a.x+mx)/2,y:(a.y+b.y)/2});
  }
  return o;
}
function roughness(pts){
  if(pts.length<3)return 0;
  var s=0;for(var i=1;i<pts.length-1;i++){
    s+=Math.abs(angleAt(pts[i-1],pts[i],pts[i+1])-180);
  }
  return s/(pts.length-2);
}

/* メイン補正。level: 'off'|'weak'|'strong'、opts:{aspect,symmetry,tool} */
function correct(rawPts,level,opts){
  opts=opts||{};
  var aspect=opts.aspect||4/3;
  var raw=dedupe(rawPts||[]);
  if(level==='off'||raw.length<3||opts.tool==='eraser')
    return{pts:clone(rawPts||[]),kind:'none',label:'',changed:false};
  /* 幾何計算は縦横比を戻した座標系で行う */
  var pts=raw.map(function(p){return{x:p.x*aspect,y:p.y};});
  var bb=bbox(pts),diag=Math.hypot(bb.w,bb.h),L=pathLen(pts);
  if(diag<.015||L<.02)return{pts:clone(rawPts),kind:'none',label:'',changed:false};
  var endGap=dist(pts[0],pts[pts.length-1]);
  var closed=endGap<Math.max(.05,diag*.22)&&L>diag*1.15;
  var work=resample(pts,Math.min(160,Math.max(40,pts.length)),closed);
  work=smooth(work,(level==='weak'?2:3)+(opts.finger?2:0),closed);
  var out=null,kind='smooth',label='線の震えを整えました';

  if(level==='strong'){
    var pc=pca(work);
    var simple;
    if(closed){
      /* 閉曲線は始点から最も遠い点で2分割して簡略化（始点=終点の退化回避） */
      var farI=0,farD=-1;
      work.forEach(function(p,i){var d=dist(p,work[0]);if(d>farD){farD=d;farI=i;}});
      var h1=rdp(work.slice(0,farI+1),diag*.045);
      var h2=rdp(work.slice(farI).concat([work[0]]),diag*.045);
      simple=h1.slice(0,-1).concat(h2.slice(0,-1));
    }else simple=rdp(work,diag*.045);
    var verts=simple.slice();
    if(closed&&verts.length>1&&dist(verts[0],verts[verts.length-1])<diag*.08)verts.pop();
    /* 角らしい頂点だけ残す */
    if(closed&&verts.length>=3){
      verts=verts.filter(function(v,i){
        var a=verts[(i-1+verts.length)%verts.length],c=verts[(i+1)%verts.length];
        return angleAt(a,v,c)<158;
      });
    }
    var inter=selfIntersections(work);

    /* 星：自己交差が多い（五芒星）か、角が10前後で半径が交互 */
    var c0=centroid(work);
    var radii=verts.map(function(v){return dist(v,c0);});
    var alt=0;
    if(verts.length>=8&&verts.length<=12){
      for(var i=1;i<radii.length;i++)if((radii[i]-radii[i-1])*(radii[i%radii.length]-radii[i])<0)alt++;
    }
    if(closed&&(inter>=4||alt>=6)){
      out=starPts(bb,0);kind='star';label='星の形に整えました';
    }
    /* ハート：上中央にくぼみ、下が尖る */
    if(!out&&closed&&bb.w>diag*.35){
      var topBand=work.filter(function(p){return p.y<bb.minY+bb.h*.32;});
      var centerTop=topBand.filter(function(p){return Math.abs(p.x-bb.cx)<bb.w*.14;});
      var lobeTop=topBand.filter(function(p){return Math.abs(p.x-bb.cx)>bb.w*.24;});
      var bottomPt=work.reduce(function(m,p){return p.y>m.y?p:m;},work[0]);
      if(centerTop.length&&lobeTop.length){
        var notchY=Math.min.apply(null,centerTop.map(function(p){return p.y;}));
        var lobeY=Math.min.apply(null,lobeTop.map(function(p){return p.y;}));
        if(notchY>lobeY+bb.h*.018&&Math.abs(bottomPt.x-bb.cx)<bb.w*.22){
          out=heartPts(bb);kind='heart';label='ハートの形に整えました';
        }
      }
    }
    /* 円・楕円：中心からの距離のばらつきが小さい */
    if(!out&&closed&&verts.length>=6){
      var rs=work.map(function(p){
        return Math.hypot((p.x-bb.cx)/(bb.w/2||1e-9),(p.y-bb.cy)/(bb.h/2||1e-9));
      });
      var mean=rs.reduce(function(s,v){return s+v;},0)/rs.length;
      var sd=Math.sqrt(rs.reduce(function(s,v){return s+(v-mean)*(v-mean);},0)/rs.length);
      if(sd<.16&&mean>.75&&mean<1.3){
        var ratio=bb.w/Math.max(bb.h,1e-9);
        if(ratio>.78&&ratio<1.28){
          var R=(bb.w+bb.h)/4;
          out=ellipsePts(bb.cx,bb.cy,R,R,72);kind='circle';label='正円に整えました';
        }else{
          out=ellipsePts(bb.cx,bb.cy,bb.w/2,bb.h/2,72);kind='ellipse';label='きれいな楕円に整えました';
        }
      }
    }
    /* 三角 */
    if(!out&&closed&&verts.length===3){
      var v=verts.slice().sort(function(a,b){return a.y-b.y;});
      var apex=v[0],base=[v[1],v[2]].sort(function(a,b){return a.x-b.x;});
      var baseY=(base[0].y+base[1].y)/2;
      var tri;
      if(Math.abs(base[0].y-base[1].y)<bb.h*.22){
        /* 底辺を水平に、頂点を中央寄せ（整った三角） */
        var apexX=apex.x+(bb.cx-apex.x)*.65;
        tri=[{x:apexX,y:bb.minY},{x:bb.maxX,y:baseY},{x:bb.minX,y:baseY}];
      }else tri=verts;
      out=roundedPoly(tri,diag*.035,4);kind='triangle';label='三角に整えました';
    }
    /* 四角：長方形スナップ */
    if(!out&&closed&&verts.length===4){
      var angs=verts.map(function(v,i){
        return angleAt(verts[(i+3)%4],v,verts[(i+1)%4]);
      });
      var rightish=angs.every(function(a){return a>62&&a<118;});
      if(rightish){
        /* 辺の向きが水平・垂直に近いなら軸平行の長方形へ */
        var edgeAng=Math.atan2(verts[1].y-verts[0].y,verts[1].x-verts[0].x)*180/Math.PI;
        var dev=Math.abs(((edgeAng%90)+90)%90);dev=Math.min(dev,90-dev);
        if(dev<16){
          var rect=[{x:bb.minX,y:bb.minY},{x:bb.maxX,y:bb.minY},
                    {x:bb.maxX,y:bb.maxY},{x:bb.minX,y:bb.maxY}];
          out=roundedPoly(rect,diag*.03,4);
        }else{
          out=roundedPoly(verts,diag*.03,4);
        }
        kind='rect';label='四角に整えました';
      }else{
        out=roundedPoly(verts,diag*.03,4);kind='polygon';label='輪郭を整えました';
      }
    }
    /* 矢印：軸＋先端の返し（法人ホワイトボード用） */
    if(!out&&!closed&&verts.length>=3&&verts.length<=6){
      var tipIdx=-1;
      for(var j=1;j<verts.length-1;j++){
        if(angleAt(verts[j-1],verts[j],verts[j+1])<70&&
           dist(verts[j],verts[0])>diag*.55){tipIdx=j;break;}
      }
      if(tipIdx>0&&verts.length-tipIdx>=2){
        var tip=verts[tipIdx],tail=verts[0];
        var dir={x:tip.x-tail.x,y:tip.y-tail.y},dl=Math.hypot(dir.x,dir.y)||1e-9;
        dir={x:dir.x/dl,y:dir.y/dl};
        var perp={x:-dir.y,y:dir.x};
        var headLen=Math.min(dl*.32,diag*.3),headW=headLen*.55;
        var back={x:tip.x-dir.x*headLen,y:tip.y-dir.y*headLen};
        var b1={x:back.x+perp.x*headW,y:back.y+perp.y*headW};
        var b2={x:back.x-perp.x*headW,y:back.y-perp.y*headW};
        out=straightEdges([tail,tip,b1,tip,b2],false);
        kind='arrow';label='矢印に整えました';
      }
    }
    /* 直線：主成分の直線性が高ければまっすぐに（水平/垂直/45°スナップ） */
    if(!out&&!closed&&pc.linearity>(opts.finger?.90:.965)&&L>diag*(opts.finger?.65:.8)){
      var a=work[0],b=work[work.length-1];
      var ang=Math.atan2(b.y-a.y,b.x-a.x);
      var snaps=[0,Math.PI/4,Math.PI/2,3*Math.PI/4,Math.PI,-Math.PI/4,-Math.PI/2,-3*Math.PI/4];
      var best=ang,bestD=1e9;
      snaps.forEach(function(s){var d=Math.abs(ang-s);if(d<bestD){bestD=d;best=s;}});
      var useAng=bestD<(opts.finger?.30:.21)?best:ang;
      var len=dist(a,b),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      var p1={x:mid.x-Math.cos(useAng)*len/2,y:mid.y-Math.sin(useAng)*len/2};
      var p2={x:mid.x+Math.cos(useAng)*len/2,y:mid.y+Math.sin(useAng)*len/2};
      out=straightEdges([p1,p2],false);
      kind='line';
      label=bestD<(opts.finger?.30:.21)&&(Math.abs(Math.sin(best))<.01||Math.abs(Math.cos(best))<.01)
        ?'まっすぐな線に整えました（水平・垂直スナップ）':'まっすぐな線に整えました';
    }
    /* その他の閉じた形：輪郭クローズ＋角の丸み統一 */
    if(!out&&closed&&verts.length>=3&&verts.length<=9){
      out=roundedPoly(verts,diag*.035,4);kind='polygon';label='輪郭を閉じて整えました';
    }
    if(!out){
      out=work;
      if(closed){out=out.concat([{x:out[0].x,y:out[0].y}]);label='輪郭を閉じて、線の震えを整えました';}
    }
  }else{
    out=work;
    if(closed)out=out.concat([{x:out[0].x,y:out[0].y}]);
  }

  if(opts.symmetry&&(kind==='smooth'||kind==='polygon'||kind==='heart'||kind==='circle'||kind==='ellipse')){
    out=symmetrize(resample(out,Math.min(140,out.length),closed),closed);
    if(closed)out=out.concat([{x:out[0].x,y:out[0].y}]);
    label+='（左右対称）';
  }
  var result=out.map(function(p){
    return{x:Math.min(1,Math.max(0,p.x/aspect)),y:Math.min(1,Math.max(0,p.y))};
  });
  return{pts:result,kind:kind,label:label,changed:true,
    roughnessBefore:roughness(pts),roughnessAfter:roughness(out)};
}
var api={correct:correct,_internals:{resample:resample,smooth:smooth,rdp:rdp,roughness:roughness}};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
global.KakiCorrect=api;
})(typeof window!=='undefined'?window:globalThis);
