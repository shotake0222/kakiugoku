/* カキウゴク 印刷・シート出力
   - デザインシート：キャラ（線画＋生成体）・名前・称号・種別・シード・色パレット・生成日をA4で印刷/PDF
   - キッティングシート：パーツ一覧・色見本・再現用シードと手順を1枚に
   - 大判ポスターPNG：長辺3600px（壁・外壁プリント用）
   - A4分割タイル印刷：2x2/3x3、貼り合わせガイド線・番号付き
   ホワイトボードの書き込みもデザインシート形式で出力可。 */
(function(){
"use strict";
var app=window.KakiApp;
if(!app)return;
var panel=document.getElementById('printPanel');
var stateEl=document.getElementById('printState');
var PART_JA={wheel:'車輪',leg:'脚',fin:'ひれ',wing:'翼',propeller:'回転翼',tail:'尾',antenna:'触角',horn:'角',ear:'耳',arm:'腕',spike:'棘',leaf:'葉'};
var PATTERN_JA={dots:'水玉',stripes:'縞',stars:'星',spots:'まだら',rings:'輪',none:'無地'};

function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function toast(msg){var t=document.createElement('div');t.className='toast';t.textContent=msg;document.body.appendChild(t);setTimeout(function(){t.remove();},2600);}
function today(){var d=new Date();return d.getFullYear()+'年'+(d.getMonth()+1)+'月'+d.getDate()+'日';}
function state(){return app.getPrintState();}
function hasContent(st){return st.mode==='board'?st.wbStrokes.length>0:!!st.born;}

function strokesSVG(strokes,w,h,bg){
  var paths=strokes.filter(function(s){return s.pts.length>1;}).map(function(s){
    var d='M'+s.pts.map(function(p){return (p.x*w).toFixed(1)+' '+(p.y*h).toFixed(1);}).join(' L');
    var alpha=s.tool==='marker'?' opacity="0.35"':'';
    var width=(s.width*(w/640)*(s.tool==='marker'?2.2:1)).toFixed(1);
    return '<path d="'+d+'" fill="none" stroke="'+esc(s.color)+'" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round"'+alpha+'/>';
  }).join('');
  return '<svg viewBox="0 0 '+w+' '+h+'" xmlns="http://www.w3.org/2000/svg" role="img">'
    +(bg?'<rect width="'+w+'" height="'+h+'" fill="'+bg+'"/>':'')+paths+'</svg>';
}
function paletteHTML(colors){
  var items=[['メイン',colors.main],['サブ',colors.sub],['アクセント',colors.acc],['輪郭',colors.dark],['淡色',colors.light]];
  return '<div class="sheet-palette">'+items.map(function(it){
    return '<div class="sheet-swatch"><span style="background:'+esc(it[1])+'"></span><b>'+it[0]+'</b><small>'+esc(it[1])+'</small></div>';
  }).join('')+'</div>';
}
function sheetHead(title,sub){
  return '<div class="sheet-head"><div class="sheet-logo">カキウゴク</div>'
    +'<div><h1>'+esc(title)+'</h1><p>'+esc(sub)+'</p></div>'
    +'<div class="sheet-date">生成日：'+today()+'<br>kakiugoku.pages.dev</div></div>';
}
function designSheetHTML(st){
  if(st.mode==='board'){
    var used={};st.wbStrokes.forEach(function(s){used[s.color]=1;});
    return '<section class="sheet">'+sheetHead('ホワイトボード デザインシート','どこでもホワイトボードの書き込み')
      +'<div class="sheet-board">'+strokesSVG(st.wbStrokes,1200,900,'#ffffff')+'</div>'
      +'<h2>使用カラー</h2><div class="sheet-palette">'
      +Object.keys(used).map(function(c){
          return '<div class="sheet-swatch"><span style="background:'+esc(c)+'"></span><small>'+esc(c)+'</small></div>';
        }).join('')
      +'</div><p class="sheet-note">カキウゴク ホワイトボードモードで作成。会議・現場の書き込みをそのまま印刷・配布できます。</p></section>';
  }
  var l=st.born;
  return '<section class="sheet">'+sheetHead('デザインシート','「'+l.title+' '+l.name+'」')
    +'<div class="sheet-hero"><div class="sheet-creature">'+l.svg+'</div>'
    +'<div class="sheet-meta"><p class="sheet-name">'+esc(l.title)+'<br><strong>'+esc(l.name)+'</strong></p>'
    +'<dl><dt>種別</dt><dd>'+esc(l.species)+'</dd>'
    +'<dt>キャラの種（シード）</dt><dd>#'+l.seed.toString(16)+'</dd>'
    +'<dt>模様／配色</dt><dd>'+esc(PATTERN_JA[l.pattern]||l.pattern)+'／'+esc(l.scheme)+'</dd>'
    +'<dt>生成日</dt><dd>'+today()+'</dd></dl></div></div>'
    +'<h2>元の線画</h2><div class="sheet-line">'+strokesSVG(st.strokes,1200,700,'#fff8ec')+'</div>'
    +'<h2>色パレット</h2>'+paletteHTML(l.colors)
    +'<h2>生成理由</h2><p class="sheet-note">'+esc(l.reasons.join('／'))+'</p>'
    +'<p class="sheet-note">描いた線そのものが体になり、色・模様・パーツ・名前・動きまで毎回違うキャラが無限に生まれます。カキウゴク kakiugoku.pages.dev</p></section>';
}
function kittingSheetHTML(st){
  var l=st.born;
  if(!l)return designSheetHTML(st);
  var counts={};l.parts.forEach(function(k){counts[k]=(counts[k]||0)+1;});
  var partRows=Object.keys(counts).map(function(k){
    return '<tr><td>'+esc(PART_JA[k]||k)+'</td><td>×'+counts[k]+'</td><td>生成パーツ（形状特徴で自動選定）</td></tr>';
  }).join('');
  var url=location.origin+'/?seed='+l.seed.toString(16);
  return '<section class="sheet">'+sheetHead('キッティングシート','「'+l.title+' '+l.name+'」の再現・制作メモ')
    +'<div class="sheet-hero"><div class="sheet-creature">'+l.svg+'</div>'
    +'<div class="sheet-meta"><p class="sheet-name">'+esc(l.title)+'<br><strong>'+esc(l.name)+'</strong></p>'
    +'<dl><dt>種別</dt><dd>'+esc(l.species)+'</dd>'
    +'<dt>キャラの種（シード）</dt><dd>#'+l.seed.toString(16)+'</dd>'
    +'<dt>目</dt><dd>'+l.eyes+'個</dd>'
    +'<dt>模様／配色</dt><dd>'+esc(PATTERN_JA[l.pattern]||l.pattern)+'／'+esc(l.scheme)+'</dd></dl></div></div>'
    +'<h2>パーツ一覧</h2><table class="sheet-table"><thead><tr><th>パーツ</th><th>数</th><th>備考</th></tr></thead><tbody>'
    +partRows+'<tr><td>目</td><td>×'+l.eyes+'</td><td>顔パーツ</td></tr>'
    +'<tr><td>模様（'+esc(PATTERN_JA[l.pattern]||l.pattern)+'）</td><td>1式</td><td>体の表面模様</td></tr></tbody></table>'
    +'<h2>色見本</h2>'+paletteHTML(l.colors)
    +'<h2>再現手順</h2><ol class="sheet-steps">'
    +'<li>カキウゴクを開く：<b>'+esc(url)+'</b>（シード付きURL）</li>'
    +'<li>元の線画（下図）に近い形で線を描く。線の形が近いほど、同じキャラに近づきます。</li>'
    +'<li>「誕生！」を押す。シード #'+l.seed.toString(16)+' で色・パーツ・名前が再現されます。</li>'
    +'<li>印刷・制作時はこのシートの色見本とパーツ一覧を参照してください。</li></ol>'
    +'<h2>元の線画</h2><div class="sheet-line">'+strokesSVG(st.strokes,1200,700,'#fff8ec')+'</div>'
    +'</section>';
}

/* ---- 印刷エリア ---- */
var printArea=document.createElement('div');
printArea.id='printArea';printArea.hidden=true;
document.body.appendChild(printArea);
function doPrint(html){
  printArea.innerHTML=html;
  printArea.hidden=false;
  document.body.classList.add('printing');
  setTimeout(function(){
    window.print();
    setTimeout(function(){
      document.body.classList.remove('printing');
      printArea.hidden=true;printArea.innerHTML='';
    },400);
  },60);
}

/* ---- 大判ポスターPNG（長辺3600px） ---- */
function posterCanvas(st,cb){
  var W=3600,H=2400,c=document.createElement('canvas');c.width=W;c.height=H;
  var x=c.getContext('2d');
  var g=x.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#fff8ec');g.addColorStop(.72,'#f7e8c9');g.addColorStop(.73,'#d9a05b');g.addColorStop(1,'#d9a05b');
  x.fillStyle=g;x.fillRect(0,0,W,H);
  function banner(title,sub){
    x.fillStyle='#173f5f';x.fillRect(0,H-360,W,360);
    x.fillStyle='#fff';x.font='900 150px sans-serif';x.textAlign='center';
    x.fillText(title,W/2,H-190);
    x.fillStyle='#f2b705';x.font='700 84px sans-serif';
    x.fillText(sub,W/2,H-70);
    x.textAlign='left';
  }
  function drawStrokes(strokes,areaH){
    x.lineCap='round';x.lineJoin='round';
    strokes.forEach(function(s){
      if(s.pts.length<2)return;
      x.globalAlpha=s.tool==='marker'?.35:1;
      x.strokeStyle=s.color;x.lineWidth=s.width*7*(s.tool==='marker'?2.2:1);
      x.beginPath();
      s.pts.forEach(function(p,i){i?x.lineTo(p.x*W,p.y*areaH):x.moveTo(p.x*W,p.y*areaH);});
      x.stroke();
    });
    x.globalAlpha=1;
  }
  if(st.mode==='board'){
    x.fillStyle='#fff';x.fillRect(0,0,W,H-360);
    drawStrokes(st.wbStrokes,H-360);
    banner('どこでもホワイトボード','カキウゴク kakiugoku.pages.dev');
    cb(c);return;
  }
  var l=st.born;
  drawStrokes(st.strokes,H-360);
  var img=new Image();
  img.onload=function(){
    var cw=W*.72,ch=cw*190/300;
    x.drawImage(img,(W-cw)/2,(H-360-ch)/2,cw,ch);
    banner('「'+l.title+' '+l.name+'」',l.species+' ／ カキウゴク kakiugoku.pages.dev');
    cb(c);
  };
  img.onerror=function(){banner('「'+l.title+' '+l.name+'」','カキウゴク kakiugoku.pages.dev');cb(c);};
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(l.svg);
}
function downloadPoster(st){
  posterCanvas(st,function(c){
    c.toBlob(function(blob){
      var a=document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download='kakiugoku-poster-3600.png';a.click();
      toast('大判ポスターPNG（3600×2400）を保存しました');
    },'image/png');
  });
}
function tilePrint(st,n){
  posterCanvas(st,function(c){
    var url=c.toDataURL('image/png');
    var pages='';
    for(var r=0;r<n;r++)for(var col=0;col<n;col++){
      pages+='<section class="tile-page">'
        +'<div class="tile-num">'+(r+1)+'-'+(col+1)+' / '+n+'×'+n+'</div>'
        +'<div class="tile-clip"><img src="'+url+'" alt="" style="width:'+(n*100)+'%;height:'+(n*100)+'%;left:'+(-col*100)+'%;top:'+(-r*100)+'%"></div>'
        +'<p class="tile-note">点線で切り取り、番号順に貼り合わせてください（のりしろ約1cm重ね）</p></section>';
    }
    doPrint(pages);
  });
}

/* ---- UI ---- */
function refreshState(){
  var st=state();
  stateEl.textContent=hasContent(st)
    ?(st.mode==='board'?'ホワイトボードの書き込みを出力できます。'
      :'「'+st.born.title+' '+st.born.name+'」を出力できます。')
    :'キャラを誕生させるか、ホワイトボードに描くと出力できます。';
  return st;
}
document.getElementById('printBtn').addEventListener('click',function(){
  panel.hidden=!panel.hidden;
  if(!panel.hidden){refreshState();panel.scrollIntoView({behavior:'smooth',block:'nearest'});}
});
document.getElementById('printClose').addEventListener('click',function(){panel.hidden=true;});
function guard(fn){
  return function(){
    var st=refreshState();
    if(!hasContent(st)){toast('まずキャラを誕生させるか、ホワイトボードに描いてください');return;}
    fn(st);
  };
}
document.getElementById('printDesign').addEventListener('click',guard(function(st){doPrint(designSheetHTML(st));}));
document.getElementById('printKitting').addEventListener('click',guard(function(st){
  if(st.mode==='board'){toast('キッティングシートはキャラモードで使えます。デザインシートで出力します');doPrint(designSheetHTML(st));return;}
  doPrint(kittingSheetHTML(st));
}));
document.getElementById('printPoster').addEventListener('click',guard(downloadPoster));
document.getElementById('printTile').addEventListener('click',guard(function(st){
  tilePrint(st,parseInt(document.getElementById('tileSize').value,10)||2);
}));

/* テスト・再利用用に公開 */
window.KakiPrint={designSheetHTML:designSheetHTML,kittingSheetHTML:kittingSheetHTML,posterCanvas:posterCanvas};
})();
