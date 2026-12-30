/* カキウゴク キャラが育つ図鑑・対戦・進化・合体
   - app.js の CustomEvent 'kaki:born'（document発火、detail:{life:{seed,name,title,species},strokes,color}）
     を受けて localStorage 'kakiZukan' に自動保存する。UI未表示でも保存されるので、
     トップページでも読み込んでおくこと。
   - UIは window.KakiZukan.mount(el) で任意の要素に生成する（zukan.css が必要）。
   - サムネイル/詳細/バトルの姿は KakiLife.generate(strokes,null,color,seed,{evolution}) で再生成する。
   - DOM/localStorage が無い環境（Nodeテスト等）でも純関数は動くようガードしている。
   - exp稼ぎ防止：「育てる」は1キャラ1日3回まで、同じキャラの再誕生exp+15も1日3回まで。
     対戦の勝者exp+30／敗者exp+8は行動連動として維持。レベル上限99（expもそこで頭打ち）。 */
(function(){
"use strict";

/* ================= 純関数（Nodeテスト対象） ================= */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function hashStr(s){var h=2166136261;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

/* 線画を保存用に間引く（1本最大48点・最大28本・座標3桁） */
function slimStrokes(strokes){
  if(!Array.isArray(strokes))return[];
  return strokes.filter(function(s){return s&&Array.isArray(s.pts)&&s.pts.length>1;}).slice(0,28).map(function(s){
    var pts=s.pts,step=Math.max(1,Math.ceil(pts.length/48)),o=[];
    for(var i=0;i<pts.length;i+=step)o.push({x:Math.round(pts[i].x*1000)/1000,y:Math.round(pts[i].y*1000)/1000});
    var last=pts[pts.length-1];
    if(last&&(o[o.length-1].x!==last.x||o[o.length-1].y!==last.y))o.push({x:Math.round(last.x*1000)/1000,y:Math.round(last.y*1000)/1000});
    return{color:s.color||'#e4572e',width:s.width||6,pts:o};
  });
}
function strokeSignature(strokes){
  return hashStr(strokes.map(function(s){return s.pts.map(function(p){return p.x+','+p.y;}).join(';');}).join('|')).toString(36);
}
function analyzeSlim(strokes){
  var pts=[];(strokes||[]).forEach(function(s){pts=pts.concat(s.pts);});
  if(!pts.length)return{aspect:1,w:.1,h:.1,length:0,nStrokes:0,closedRatio:0,topRatio:0,bottomRatio:0,roundness:0};
  var xs=pts.map(function(p){return p.x;}),ys=pts.map(function(p){return p.y;});
  var minX=Math.min.apply(null,xs),maxX=Math.max.apply(null,xs),minY=Math.min.apply(null,ys),maxY=Math.max.apply(null,ys);
  var w=Math.max(.01,maxX-minX),h=Math.max(.01,maxY-minY),length=0,closed=0;
  strokes.forEach(function(s){
    var L=0;for(var i=1;i<s.pts.length;i++)L+=Math.hypot(s.pts[i].x-s.pts[i-1].x,s.pts[i].y-s.pts[i-1].y);
    length+=L;var a=s.pts[0],b=s.pts[s.pts.length-1];
    if(L>.08&&Math.hypot(a.x-b.x,a.y-b.y)<.09)closed++;
  });
  var top=0,bottom=0;
  pts.forEach(function(p){if(p.y<minY+h*.3)top++;if(p.y>maxY-h*.12)bottom++;});
  return{aspect:w/h,w:w,h:h,length:length,nStrokes:strokes.length,
    closedRatio:strokes.length?closed/strokes.length:0,
    topRatio:top/pts.length,bottomRatio:bottom/pts.length,
    roundness:Math.min(1,(w*h)/Math.max(.01,length*length/12))};
}
function colorSaturation(hex){
  if(!/^#[0-9a-f]{6}$/i.test(hex||''))return 50;
  var n=parseInt(hex.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255;
  var mx=Math.max(r,g,b),mn=Math.min(r,g,b);
  return mx===0?0:Math.round((mx-mn)/mx*100);
}

/* レベル・進化：exp 20*(Lv-1)^2 で次レベル。進化は Lv3/5/8 で段階1/2/3 */
function expForLevel(level){level=Math.max(1,level|0);return 20*(level-1)*(level-1);}
function levelFromExp(exp){return clamp(Math.floor(Math.sqrt(Math.max(0,exp||0)/20))+1,1,99);}
function evolutionForLevel(level){return level>=8?3:level>=5?2:level>=3?1:0;}
var EVOLUTION_NAMES=['幼体','進化体','覚醒体','最終進化体'];
function nextEvolutionLevel(level){var e=evolutionForLevel(level);return e>=3?null:[3,5,8][e];}

/* パラメータ：形状特徴＋シードから決定的に算出（同じ個体は常に同じ値、レベル/進化で成長） */
function paramsFor(entry){
  var f=analyzeSlim(entry.strokes||[]);
  var level=entry.level||levelFromExp(entry.exp||0);
  var evo=evolutionForLevel(level);
  var rnd=mulberry32(((entry.seed|0)^0x51AB3)|0);
  var r1=rnd(),r2=rnd(),r3=rnd(),r4=rnd();
  var grow=(level-1)*2.5+evo*4;
  var speed=clamp(Math.round(16+Math.min(f.aspect,2.5)*11+r1*22+grow),1,150);
  var power=clamp(Math.round(14+Math.min(f.length,3)*9+f.nStrokes*2.2+r2*22+grow),1,150);
  var defense=clamp(Math.round(14+f.closedRatio*26+f.roundness*14+r3*20+grow),1,150);
  var charm=clamp(Math.round(16+f.topRatio*22+colorSaturation(entry.color)*.18+r4*24+(level-1)*2+evo*5),1,150);
  return{speed:speed,power:power,defense:defense,charm:charm,
    hp:Math.round(70+defense*1.1+level*9),level:level,evolution:evo,features:f};
}

/* 季節イベント：月日で判定。イベント期間は育成exp 1.5倍 */
function seasonFor(date){
  var d=date||new Date(),m=d.getMonth()+1,day=d.getDate();
  if((m===1&&day<=7)||(m===12&&day>=29))return{key:'newyear',label:'正月',title:'お正月・初キャラ図鑑',event:true,expMultiplier:1.5};
  if(m===10&&day>=25)return{key:'halloween',label:'ハロウィン',title:'ハロウィン・おばけ図鑑',event:true,expMultiplier:1.5};
  if(m===12&&day>=20&&day<=25)return{key:'christmas',label:'クリスマス',title:'クリスマス・きらめき図鑑',event:true,expMultiplier:1.5};
  if(m>=3&&m<=5)return{key:'spring',label:'春',title:'芽吹きの図鑑',event:false,expMultiplier:1};
  if(m>=6&&m<=8)return{key:'summer',label:'夏',title:'真夏の大図鑑',event:false,expMultiplier:1};
  if(m>=9&&m<=11)return{key:'autumn',label:'秋',title:'実りの図鑑',event:false,expMultiplier:1};
  return{key:'winter',label:'冬',title:'雪あかり図鑑',event:false,expMultiplier:1};
}

/* 合体：2体の線を左右半分ずつに正規化して合成（純関数） */
function placeStrokes(strokes,x0,boxW){
  var f=analyzeSlim(strokes),pts=[];
  strokes.forEach(function(s){pts=pts.concat(s.pts);});
  if(!pts.length)return[];
  var minX=Math.min.apply(null,pts.map(function(p){return p.x;}));
  var minY=Math.min.apply(null,pts.map(function(p){return p.y;}));
  var sc=Math.min(boxW/f.w,.84/f.h);
  var ox=x0+(boxW-f.w*sc)/2,oy=.08+(.84-f.h*sc)/2;
  return strokes.map(function(s){
    return{color:s.color,width:s.width,pts:s.pts.map(function(p){
      return{x:Math.round((ox+(p.x-minX)*sc)*1000)/1000,y:Math.round((oy+(p.y-minY)*sc)*1000)/1000};
    })};
  });
}
function mergeStrokes(aStrokes,bStrokes){
  var left=placeStrokes(slimStrokes(aStrokes),.02,.46);
  var right=placeStrokes(slimStrokes(bStrokes),.52,.46);
  var out=[],i=0;
  while(i<left.length||i<right.length){ /* 交互に入れて上限で切っても両親が残る */
    if(i<left.length)out.push(left[i]);
    if(i<right.length)out.push(right[i]);
    i++;
  }
  return out.slice(0,28);
}
function mixColor(a,b){
  function rgb(h){return/^#[0-9a-f]{6}$/i.test(h||'')?[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]:[228,87,46];}
  var x=rgb(a),y=rgb(b);
  return'#'+x.map(function(v,i){return Math.round((v+y[i])/2).toString(16).padStart(2,'0');}).join('');
}

/* 自動バトル（純関数・シード決定的）：UIは turns を順にアニメーション再生する */
var ATTACK_WORDS=['体当たり','線画アタック','ぐるぐる攻撃','ぴょんぴょんキック','模様ビーム','称号の叫び'];
function simulateBattle(a,b,seed){
  var pa=paramsFor(a),pb=paramsFor(b);
  var rnd=mulberry32((seed==null?hashStr(String(a.id)+String(b.id)):seed)|0);
  var hpA=pa.hp,hpB=pb.hp,turns=[];
  var aFirst=pa.speed!==pb.speed?pa.speed>pb.speed:rnd()<.5;
  for(var t=0;t<30&&hpA>0&&hpB>0;t++){
    var aTurn=(t%2===0)===aFirst;
    var atk=aTurn?pa:pb,def=aTurn?pb:pa;
    var crit=rnd()<.12;
    var dmg=Math.max(1,Math.round((atk.power*.35+rnd()*atk.power*.3-def.defense*.12)*(crit?1.6:1)));
    if(aTurn)hpB=Math.max(0,hpB-dmg);else hpA=Math.max(0,hpA-dmg);
    var atkName=aTurn?a.name:b.name,defName=aTurn?b.name:a.name;
    turns.push({attacker:aTurn?'a':'b',damage:dmg,crit:crit,hpA:hpA,hpB:hpB,
      text:atkName+'の'+ATTACK_WORDS[Math.floor(rnd()*ATTACK_WORDS.length)]+'！ '+defName+'に'+dmg+'ダメージ'+(crit?'（会心！）':'')});
  }
  var aWins=hpA!==hpB?hpA>hpB:(hpA/pa.hp)>=(hpB/pb.hp);
  return{winner:aWins?'a':'b',winnerId:aWins?a.id:b.id,loserId:aWins?b.id:a.id,
    turns:turns,paramsA:pa,paramsB:pb};
}

/* ランダムな野生の相手（図鑑には保存しない） */
function randomWildStrokes(rnd){
  var kind=Math.floor(rnd()*4),pts=[],i,t;
  if(kind===0){for(i=0;i<=16;i++){t=i/16*Math.PI*2;var r=.30+rnd()*.07;pts.push({x:.5+Math.cos(t)*r*(0.9+rnd()*.3),y:.5+Math.sin(t)*r*.8});}}
  else if(kind===1){for(i=0;i<=8;i++)pts.push({x:.15+i*.0875,y:i%2?.28:.72});}
  else if(kind===2){for(i=0;i<=28;i++){t=i/28*Math.PI*5;var rr=.04+i/28*.34;pts.push({x:.5+Math.cos(t)*rr,y:.5+Math.sin(t)*rr*.8});}}
  else{pts=[{x:.12,y:.8},{x:.35,y:.25},{x:.5,y:.55},{x:.68,y:.18},{x:.88,y:.8},{x:.12,y:.8}];}
  var strokes=[{color:'#173f5f',width:6,pts:pts}];
  if(rnd()<.6)strokes.push({color:'#173f5f',width:5,pts:[{x:.3+rnd()*.2,y:.85},{x:.5,y:.62+rnd()*.15},{x:.7+rnd()*.15,y:.85}]});
  return strokes;
}

/* ================= 保存層 ================= */
var STORAGE_KEY='kakiZukan',MAX_ENTRIES=200,memFallback=null;
function storage(){
  try{if(typeof localStorage!=='undefined'){localStorage.getItem(STORAGE_KEY);return localStorage;}}catch(e){}
  return null;
}
function loadAll(){
  var st=storage();
  if(!st)return memFallback?memFallback.slice():[];
  try{var raw=st.getItem(STORAGE_KEY);var arr=raw?JSON.parse(raw):[];return Array.isArray(arr)?arr:[];}
  catch(e){return[];}
}
function saveAll(list){
  var st=storage();
  if(!st){memFallback=list.slice();return;}
  try{st.setItem(STORAGE_KEY,JSON.stringify(list));}
  catch(e){ /* 容量超過時は古い順に半分落として再試行 */
    try{st.setItem(STORAGE_KEY,JSON.stringify(list.slice(-Math.ceil(list.length/2))));}catch(e2){}
  }
}
function syncLevel(entry){entry.level=levelFromExp(entry.exp||0);return entry;}
/* exp日次上限：連打・再誕生の繰り返しで無限に上がらないようにする（日付は端末ローカル日） */
var TRAIN_DAILY_LIMIT=3,REBORN_DAILY_LIMIT=3,MAX_EXP=expForLevel(99);
function dayKey(date){var d=date||new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function dailyCount(entry,kind,date){
  var d=entry&&entry.daily;
  return(d&&d.date===dayKey(date))?(d[kind]|0):0;
}
function bumpDaily(entry,kind,date){
  var key=dayKey(date);
  if(!entry.daily||entry.daily.date!==key)entry.daily={date:key,train:0,reborn:0};
  entry.daily[kind]=(entry.daily[kind]|0)+1;
  return entry.daily[kind];
}
function trainRemaining(entry,date){return Math.max(0,TRAIN_DAILY_LIMIT-dailyCount(entry,'train',date));}
function list(){return loadAll().map(syncLevel);}
function get(id){var l=list();for(var i=0;i<l.length;i++)if(l[i].id===id)return l[i];return null;}

function lifeGen(){
  if(typeof window!=='undefined'&&window.KakiLife)return window.KakiLife;
  if(typeof globalThis!=='undefined'&&globalThis.KakiLife)return globalThis.KakiLife;
  return null;
}
function dispatchUpdated(detail){
  try{if(typeof document!=='undefined'&&typeof CustomEvent!=='undefined')
    document.dispatchEvent(new CustomEvent('kaki:zukan-updated',{detail:detail}));}catch(e){}
}

/* add(input): {life:{seed,name,title,species},strokes,color} でも平坦なentryでも可。
   同じシード＋同じ線は重複登録せず exp+15（1キャラ1日3回まで）。
   戻り値 {entry,isNew,expGained,capped,remaining,leveledUp,evolved} */
function add(input,now){
  if(!input)return null;
  var life=input.life||input;
  var strokes=slimStrokes(input.strokes||life.strokes||[]);
  if(!strokes.length||life.seed==null)return null;
  var sig=strokeSignature(strokes);
  var all=loadAll();
  for(var i=0;i<all.length;i++){
    var simKey=function(x){return x&&x.similar?x.similar.type+':'+x.similar.id:'';};
    if(all[i].seed===life.seed&&simKey(all[i])===simKey(life)&&(all[i].sig===sig||strokeSignature(all[i].strokes||[])===sig)){
      var before=all[i].level||levelFromExp(all[i].exp||0);
      var capped=dailyCount(all[i],'reborn',now)>=REBORN_DAILY_LIMIT;
      if(!capped){bumpDaily(all[i],'reborn',now);
        all[i].exp=Math.min(MAX_EXP,(all[i].exp||0)+15);}
      syncLevel(all[i]);saveAll(all);
      var res={entry:all[i],isNew:false,expGained:capped?0:15,capped:capped,
        remaining:Math.max(0,REBORN_DAILY_LIMIT-dailyCount(all[i],'reborn',now)),
        leveledUp:all[i].level>before,
        evolved:evolutionForLevel(all[i].level)>evolutionForLevel(before)};
      dispatchUpdated(res);return res;
    }
  }
  var entry=syncLevel({
    id:'kz'+Date.now().toString(36)+hashStr(sig+life.seed).toString(36),
    name:life.name||'ななし',title:life.title||'',species:life.species||'',
    seed:life.seed,color:input.color||life.color||'#e4572e',
    strokes:strokes,sig:sig,bornAt:new Date().toISOString(),
    exp:Math.min(MAX_EXP,input.exp||0),level:1,wins:0,losses:0,
    parents:input.parents||null,fused:!!input.fused,similar:life.similar||input.similar||null
  });
  all.push(entry);
  if(all.length>MAX_ENTRIES)all=all.slice(all.length-MAX_ENTRIES);
  saveAll(all);
  var created={entry:entry,isNew:true,leveledUp:false,evolved:false};
  dispatchUpdated(created);return created;
}
function handleBorn(detail){
  var res=add(detail||{});
  if(res&&ui.el){
    ui.msg=res.isNew?('図鑑に「'+res.entry.name+'」を登録しました！')
      :res.capped?('「'+res.entry.name+'」は登録済み。今日はここまで。明日また育てよう')
      :('「'+res.entry.name+'」は登録済み。経験値+15'+(res.evolved?' 進化しました！':res.leveledUp?' レベルアップ！':''));
    if(res.isNew)ui.selectedId=res.entry.id;
    renderAll();
  }
  return res;
}
function gainExp(id,amount){
  var all=loadAll();
  for(var i=0;i<all.length;i++)if(all[i].id===id){
    var from=all[i].level||levelFromExp(all[i].exp||0);
    all[i].exp=clamp((all[i].exp||0)+(amount|0),0,MAX_EXP);syncLevel(all[i]);saveAll(all);
    return{entry:all[i],fromLevel:from,toLevel:all[i].level,
      leveledUp:all[i].level>from,
      fromEvolution:evolutionForLevel(from),toEvolution:evolutionForLevel(all[i].level),
      evolved:evolutionForLevel(all[i].level)>evolutionForLevel(from)};
  }
  return null;
}
/* 育てる：1キャラ1日3回まで（イベント期間はexp1.5倍）。上限到達時はexpを増やさず capped:true */
function train(id,now){
  var all=loadAll();
  for(var i=0;i<all.length;i++)if(all[i].id===id){
    var from=all[i].level||levelFromExp(all[i].exp||0);
    if(dailyCount(all[i],'train',now)>=TRAIN_DAILY_LIMIT){
      return{entry:all[i],capped:true,gained:0,remaining:0,fromLevel:from,toLevel:from,
        leveledUp:false,fromEvolution:evolutionForLevel(from),
        toEvolution:evolutionForLevel(from),evolved:false};
    }
    bumpDaily(all[i],'train',now);
    var gained=Math.round(10*seasonFor(now).expMultiplier);
    all[i].exp=Math.min(MAX_EXP,(all[i].exp||0)+gained);syncLevel(all[i]);saveAll(all);
    return{entry:all[i],capped:false,gained:gained,remaining:trainRemaining(all[i],now),
      fromLevel:from,toLevel:all[i].level,leveledUp:all[i].level>from,
      fromEvolution:evolutionForLevel(from),toEvolution:evolutionForLevel(all[i].level),
      evolved:evolutionForLevel(all[i].level)>evolutionForLevel(from)};
  }
  return null;
}
/* 勝者 exp+30・勝数+1、敗者（図鑑内なら）exp+8・敗数+1。野生相手は保存されない（行動連動のため日次上限なし） */
function recordBattle(winnerId,loserId){
  var all=loadAll(),out={winner:null,loser:null};
  all.forEach(function(e){
    if(e.id===winnerId){e.wins=(e.wins||0)+1;e.exp=Math.min(MAX_EXP,(e.exp||0)+30);syncLevel(e);out.winner=e;}
    if(e.id===loserId){e.losses=(e.losses||0)+1;e.exp=Math.min(MAX_EXP,(e.exp||0)+8);syncLevel(e);out.loser=e;}
  });
  saveAll(all);return out;
}
function remove(id){saveAll(loadAll().filter(function(e){return e.id!==id;}));}
function clear(){saveAll([]);}

/* 合体：左右合成した線で新キャラを生成し図鑑へ。親のexpの1/4を引き継ぐ */
function fuse(idA,idB){
  var a=get(idA),b=get(idB);
  if(!a||!b||idA===idB)return null;
  var strokes=mergeStrokes(a.strokes,b.strokes);
  var color=mixColor(a.color,b.color);
  var seed=((hashStr(String(a.seed)+':'+String(b.seed))^ (Date.now()&0xFFFFFF))>>>0);
  var gen=lifeGen(),name=a.name+'×'+b.name,title='合体した',species='合体種';
  if(gen){var life=gen.generate(strokes,null,color,seed);name=life.name;title=life.title;species=life.species+'（合体）';}
  return add({life:{seed:seed,name:name,title:title,species:species},strokes:strokes,color:color,
    exp:Math.floor(((a.exp||0)+(b.exp||0))/4),parents:[a.id,b.id],fused:true});
}
function randomWild(level){
  var rnd=Math.random,seed=(rnd()*0xFFFFFF)|0;
  var colors=['#e4572e','#1b998b','#e5488c','#f4c542','#4a6fd4','#7b4ad4'];
  var color=colors[Math.floor(rnd()*colors.length)];
  var strokes=randomWildStrokes(rnd);
  var lv=clamp(level||1,1,99);
  var gen=lifeGen(),name='野生のキャラ',title='さまよう',species='野生種';
  if(gen){var life=gen.generate(strokes,null,color,seed);name=life.name;title=life.title;species=life.species;}
  return{id:'wild-'+seed.toString(36),name:name,title:title,species:species,seed:seed,color:color,
    strokes:slimStrokes(strokes),bornAt:new Date().toISOString(),
    exp:expForLevel(lv),level:lv,wins:0,losses:0,wild:true};
}

/* 姿のSVG再生成（KakiLife不在時は線画だけのフォールバック） */
function svgFor(entry){
  if(entry.similar&&typeof window!=='undefined'&&window.KakiSimilar){
    var conv=entry.similar.type==='part'
      ?window.KakiSimilar.convertPart(entry.similar.id,entry.similar.strokeIndex,entry.strokes,entry.color,entry.seed)
      :window.KakiSimilar.convert(entry.similar.id,entry.strokes,entry.color,entry.seed);
    if(conv)return conv.svg;
  }
  var gen=lifeGen();
  if(gen)return gen.generate(entry.strokes,null,entry.color,entry.seed,
    {evolution:evolutionForLevel(entry.level||levelFromExp(entry.exp||0))}).svg;
  var paths=(entry.strokes||[]).map(function(s){
    return'<path d="M'+s.pts.map(function(p){return(p.x*300).toFixed(1)+' '+(p.y*190).toFixed(1);}).join(' L')+
      '" fill="none" stroke="'+esc(entry.color||'#e4572e')+'" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>';
  }).join('');
  return'<svg viewBox="0 0 300 190" xmlns="http://www.w3.org/2000/svg">'+paths+'</svg>';
}

/* ================= 図鑑UI ================= */
var ui={el:null,selectedId:null,picks:[],sort:'new',msg:'',arena:null,battling:false,timers:[],deleteArmId:null,popId:null};

function sortedList(){
  var l=list();
  if(ui.sort==='level')l.sort(function(a,b){return(b.level-a.level)||((b.exp||0)-(a.exp||0));});
  else if(ui.sort==='wins')l.sort(function(a,b){return((b.wins||0)-(a.wins||0))||(b.level-a.level);});
  else l.sort(function(a,b){return String(b.bornAt).localeCompare(String(a.bornAt));});
  return l;
}
function paramBar(label,value){
  return'<div class="kz-param"><span class="kz-param-label">'+label+'</span>'+
    '<span class="kz-bar"><span class="kz-bar-fill" style="width:'+clamp(value/120*100,2,100)+'%"></span></span>'+
    '<span class="kz-param-val">'+value+'</span></div>';
}
function cardHTML(e){
  var pickIdx=ui.picks.indexOf(e.id);
  var evo=evolutionForLevel(e.level);
  return'<article class="kz-card'+(ui.selectedId===e.id?' kz-selected':'')+(pickIdx>=0?' kz-picked':'')+'" data-id="'+esc(e.id)+'" tabindex="0" role="button" aria-label="'+esc(e.name)+'の詳細">'+
    (pickIdx>=0?'<span class="kz-pick-badge">'+(pickIdx+1)+'</span>':'')+
    '<div class="kz-thumb">'+svgFor(e)+'</div>'+
    '<div class="kz-card-name">'+esc(e.name)+'</div>'+
    '<div class="kz-card-meta">Lv.'+e.level+' '+EVOLUTION_NAMES[evo]+' ・ '+ (e.wins||0)+'勝</div>'+
    '<button type="button" class="kz-pick-btn" data-act="pick" data-id="'+esc(e.id)+'">'+(pickIdx>=0?'えらんだ！':'えらぶ')+'</button>'+
    '</article>';
}
function detailHTML(e){
  if(!e)return'';
  var p=paramsFor(e),season=seasonFor();
  var cur=expForLevel(e.level),next=expForLevel(e.level+1);
  var pct=e.level>=99?100:clamp(((e.exp||0)-cur)/Math.max(1,next-cur)*100,0,100);
  var trainLeft=trainRemaining(e);
  var nextEvo=nextEvolutionLevel(e.level);
  var born=e.bornAt?new Date(e.bornAt):null;
  return'<section class="kz-detail'+(ui.popId===e.id?' kz-pop':'')+'" aria-label="詳細">'+'<button type="button" class="card-close kz-close" data-act="closedetail" aria-label="閉じる" title="閉じる">×</button>'+
    '<div class="kz-detail-fig">'+svgFor(e)+'</div>'+
    '<div class="kz-detail-body">'+
    '<h3 class="kz-detail-name">'+esc(e.title)+' '+esc(e.name)+'</h3>'+
    '<p class="kz-detail-species">'+esc(e.species)+' ・ '+EVOLUTION_NAMES[p.evolution]+
      (e.fused?' ・ 合体で誕生':'')+(born?' ・ '+born.getFullYear()+'/'+(born.getMonth()+1)+'/'+born.getDate()+'生まれ':'')+
      ' ・ シード#'+(e.seed>>>0).toString(16)+'</p>'+
    '<div class="kz-level-row"><span class="kz-level">Lv.'+e.level+'</span>'+
      '<span class="kz-bar kz-exp-bar"><span class="kz-bar-fill kz-exp-fill" style="width:'+pct+'%"></span></span>'+
      '<span class="kz-exp-text">exp '+(e.exp||0)+(e.level>=99?' / MAX':' / 次Lv '+next)+'</span></div>'+
    '<p class="kz-evo-note">'+(nextEvo?('Lv.'+nextEvo+'で「'+EVOLUTION_NAMES[p.evolution+1]+'」に進化（パーツ・目・模様が増えます）'):'最終進化体です。王冠が輝いています')+
      ' ・ 戦績 '+(e.wins||0)+'勝'+(e.losses||0)+'敗</p>'+
    paramBar('速さ',p.speed)+paramBar('力',p.power)+paramBar('防御',p.defense)+paramBar('愛嬌',p.charm)+
    '<div class="kz-detail-actions">'+
      (trainLeft>0
        ?'<button type="button" class="kz-btn kz-btn-main" data-act="train" data-id="'+esc(e.id)+'">育てる（exp+'+Math.round(10*season.expMultiplier)+(season.event?'・'+season.label+'ボーナス':'')+'・今日あと'+trainLeft+'回）</button>'
        :'<button type="button" class="kz-btn kz-btn-main" data-act="train" data-id="'+esc(e.id)+'" disabled>今日はここまで。明日また育てよう</button>')+
      '<button type="button" class="kz-btn" data-act="wild" data-id="'+esc(e.id)+'">野生と対戦</button>'+
      '<button type="button" class="kz-btn kz-btn-danger" data-act="delete" data-id="'+esc(e.id)+'">'+(ui.deleteArmId===e.id?'ほんとうに消す？':'図鑑から消す')+'</button>'+
    '</div></div></section>';
}
function fighterHTML(side,entry,hp,maxHp){
  var pct=clamp(hp/Math.max(1,maxHp)*100,0,100);
  return'<div class="kz-fighter" data-side="'+side+'">'+
    '<div class="kz-fighter-fig">'+svgFor(entry)+'</div>'+
    '<div class="kz-fighter-name">'+esc(entry.name)+' <span>Lv.'+(entry.level||1)+'</span></div>'+
    '<div class="kz-hp-bar"><span class="kz-hp-fill'+(pct<=25?' kz-hp-low':'')+'" style="width:'+pct+'%"></span></div>'+
    '<div class="kz-hp-text">HP '+hp+' / '+maxHp+'</div></div>';
}
function arenaHTML(){
  var ar=ui.arena;if(!ar)return'';
  return'<section class="kz-arena" aria-label="対戦">'+'<button type="button" class="card-close kz-close" data-act="closearena" aria-label="閉じる" title="閉じる">×</button>'+
    '<div class="kz-arena-head"><h3>対戦</h3>'+
    (ui.battling?'<button type="button" class="kz-btn kz-btn-small" data-act="skip">スキップ</button>':'')+'</div>'+
    '<div class="kz-arena-stage">'+fighterHTML('a',ar.a,ar.hpA,ar.maxA)+
    '<div class="kz-vs">VS</div>'+fighterHTML('b',ar.b,ar.hpB,ar.maxB)+'</div>'+
    (ar.result?'<p class="kz-battle-result">'+esc(ar.result)+'</p>':'')+
    '<ol class="kz-battle-log">'+ar.log.map(function(t){return'<li>'+esc(t)+'</li>';}).join('')+'</ol>'+
    '</section>';
}
function renderAll(){
  if(!ui.el)return;
  var season=seasonFor(),entries=sortedList();
  var totalWins=entries.reduce(function(s,e){return s+(e.wins||0);},0);
  var selected=ui.selectedId?get(ui.selectedId):null;
  if(!selected&&entries.length){selected=entries[0];ui.selectedId=selected.id;}
  var pickNames=ui.picks.map(function(id){var e=get(id);return e?e.name:'?';});
  var html='<div class="kz-root kz-season-'+season.key+'">'+
    '<header class="kz-head"><div><h2 class="kz-title">'+esc(season.title)+'</h2>'+
    '<p class="kz-head-sub">'+season.label+'の季節 ・ 登録 '+entries.length+'体 ・ 通算 '+totalWins+'勝'+
    (season.event?' ・ '+season.label+'イベント中：育成exp1.5倍':'')+'</p></div>'+
    '<label class="kz-sort">並び順 <select data-act-change="sort" aria-label="並び順">'+
      '<option value="new"'+(ui.sort==='new'?' selected':'')+'>新しい順</option>'+
      '<option value="level"'+(ui.sort==='level'?' selected':'')+'>レベル順</option>'+
      '<option value="wins"'+(ui.sort==='wins'?' selected':'')+'>勝数順</option></select></label></header>'+
    '<p class="kz-guide">キャラを誕生させると自動で図鑑に登録されます。カードをタップで詳細、「えらぶ」を2体選ぶと対戦・合体ができます。育ててLv.3・5・8で進化！「育てる」は1体につき1日3回まで、対戦でもexpが入ります。</p>'+
    (ui.msg?'<p class="kz-msg" role="status">'+esc(ui.msg)+'<button type="button" class="card-close kz-close" data-act="closemsg" aria-label="閉じる" title="閉じる">×</button></p>':'')+
    '<div class="kz-actionbar"><span class="kz-pick-status">'+
      (pickNames.length?('選択中：'+pickNames.map(esc).join(' ＋ ')+(pickNames.length<2?'（あと1体）':'')):'2体えらんで対戦・合体')+'</span>'+
      '<button type="button" class="kz-btn kz-btn-main" data-act="battle2"'+(ui.picks.length===2&&!ui.battling?'':' disabled')+'>2体で対戦</button>'+
      '<button type="button" class="kz-btn" data-act="fuse"'+(ui.picks.length===2&&!ui.battling?'':' disabled')+'>合体する</button>'+
      (ui.picks.length?'<button type="button" class="kz-btn kz-btn-small" data-act="clearpicks">解除</button>':'')+
    '</div>'+
    arenaHTML()+
    (entries.length&&!ui.detailClosed?detailHTML(selected):'')+
    (entries.length
      ?'<div class="kz-grid">'+entries.map(cardHTML).join('')+'</div>'
      :'<div class="kz-empty"><p>まだ図鑑は空っぽです。</p><p>線を描いて「誕生！」を押すと、ここにキャラが集まります。</p></div>')+
    '</div>';
  ui.el.innerHTML=html;
  ui.popId=null;
}
function clearTimers(){ui.timers.forEach(clearTimeout);ui.timers=[];}
function later(fn,ms){ui.timers.push(setTimeout(fn,ms));}

function startBattle(a,b){
  if(ui.battling||!a||!b)return;
  var sim=simulateBattle(a,b,(Date.now()&0xFFFFFF)^hashStr(a.id+b.id));
  ui.arena={a:a,b:b,hpA:sim.paramsA.hp,hpB:sim.paramsB.hp,
    maxA:sim.paramsA.hp,maxB:sim.paramsB.hp,log:['バトル開始！ '+a.name+' vs '+b.name],result:''};
  ui.battling=true;ui.msg='';renderAll();
  var arenaEl=ui.el.querySelector('.kz-arena');
  if(arenaEl&&arenaEl.scrollIntoView)arenaEl.scrollIntoView({behavior:'smooth',block:'nearest'});
  var i=0;
  function applyTurn(turn,animate){
    ui.arena.hpA=turn.hpA;ui.arena.hpB=turn.hpB;ui.arena.log.push(turn.text);
    if(!animate||!ui.el)return;
    var atk=ui.el.querySelector('.kz-fighter[data-side="'+turn.attacker+'"]');
    var def=ui.el.querySelector('.kz-fighter[data-side="'+(turn.attacker==='a'?'b':'a')+'"]');
    if(atk)atk.classList.add(turn.attacker==='a'?'kz-lunge-r':'kz-lunge-l');
    if(def)def.classList.add('kz-hit');
    /* HPバーとログだけ部分更新（全体再描画でアニメーションを消さない） */
    [['a',ui.arena.hpA,ui.arena.maxA],['b',ui.arena.hpB,ui.arena.maxB]].forEach(function(x){
      var f=ui.el.querySelector('.kz-fighter[data-side="'+x[0]+'"] .kz-hp-fill');
      var t=ui.el.querySelector('.kz-fighter[data-side="'+x[0]+'"] .kz-hp-text');
      var pct=clamp(x[1]/Math.max(1,x[2])*100,0,100);
      if(f){f.style.width=pct+'%';f.classList.toggle('kz-hp-low',pct<=25);}
      if(t)t.textContent='HP '+x[1]+' / '+x[2];
    });
    var logEl=ui.el.querySelector('.kz-battle-log');
    if(logEl){var li=document.createElement('li');li.textContent=turn.text;logEl.appendChild(li);logEl.scrollTop=logEl.scrollHeight;}
    later(function(){if(atk)atk.classList.remove('kz-lunge-r','kz-lunge-l');if(def)def.classList.remove('kz-hit');},480);
  }
  function finish(){
    clearTimers();ui.battling=false;
    var winner=sim.winner==='a'?a:b,loser=sim.winner==='a'?b:a;
    var rec=recordBattle(winner.id,loser.id);
    ui.arena.result=winner.name+'の勝ち！ exp+30'+(rec.loser?'／'+loser.name+'もexp+8':'');
    ui.msg=ui.arena.result;
    if(rec.winner&&evolutionForLevel(rec.winner.level)>evolutionForLevel(sim.winner==='a'?a.level:b.level))
      ui.msg+=' '+winner.name+'が進化しました！';
    ui.picks=[];renderAll();
  }
  ui._skipBattle=function(){
    if(!ui.battling)return;
    clearTimers();
    while(i<sim.turns.length)applyTurn(sim.turns[i++],false);
    finish();
  };
  (function step(){
    if(i>=sim.turns.length){later(finish,500);return;}
    applyTurn(sim.turns[i++],true);
    later(step,720);
  })();
}

function onClick(ev){
  var btn=ev.target.closest?ev.target.closest('[data-act]'):null;
  var card=ev.target.closest?ev.target.closest('.kz-card'):null;
  if(btn){
    var act=btn.getAttribute('data-act'),id=btn.getAttribute('data-id');
    if(act==='pick'){
      var idx=ui.picks.indexOf(id);
      if(idx>=0)ui.picks.splice(idx,1);
      else{ui.picks.push(id);if(ui.picks.length>2)ui.picks.shift();}
      ui.msg='';renderAll();return;
    }
    if(act==='train'){
      var res=train(id);
      if(res){ui.popId=id;
        ui.msg=res.capped?'今日はここまで。明日また育てよう'
          :res.evolved?('進化！「'+res.entry.name+'」は'+EVOLUTION_NAMES[res.toEvolution]+'になりました！')
          :res.leveledUp?('レベルアップ！「'+res.entry.name+'」Lv.'+res.toLevel)
          :'「'+res.entry.name+'」を育てました（exp '+(res.entry.exp||0)+'・今日あと'+res.remaining+'回）';
        if(!res.capped&&res.remaining===0)ui.msg+=' 今日はここまで。明日また育てよう';}
      renderAll();return;
    }
    if(act==='wild'){var e=get(id);if(e)startBattle(e,randomWild(Math.max(1,e.level+(Math.random()<.4?1:0))));return;}
    if(act==='battle2'){var a=get(ui.picks[0]),b=get(ui.picks[1]);if(a&&b)startBattle(a,b);return;}
    if(act==='fuse'){
      var fused=fuse(ui.picks[0],ui.picks[1]);
      if(fused){ui.selectedId=fused.entry.id;ui.popId=fused.entry.id;ui.picks=[];
        ui.msg='合体成功！「'+fused.entry.title+' '+fused.entry.name+'」が図鑑に加わりました！';}
      renderAll();return;
    }
    if(act==='clearpicks'){ui.picks=[];renderAll();return;}
    if(act==='closearena'){clearTimers();ui.arena=null;ui.battling=false;renderAll();return;}
    if(act==='closedetail'){ui.detailClosed=true;renderAll();return;}
    if(act==='closemsg'){ui.msg='';renderAll();return;}
    if(act==='skip'){if(ui._skipBattle)ui._skipBattle();return;}
    if(act==='delete'){
      if(ui.deleteArmId!==id){ui.deleteArmId=id;renderAll();return;}
      ui.deleteArmId=null;remove(id);
      ui.picks=ui.picks.filter(function(p){return p!==id;});
      if(ui.selectedId===id)ui.selectedId=null;
      ui.msg='図鑑から消しました。';renderAll();return;
    }
    return;
  }
  if(card){ui.selectedId=card.getAttribute('data-id');ui.deleteArmId=null;ui.detailClosed=false;renderAll();}
}
function onKeydown(ev){
  if((ev.key==='Enter'||ev.key===' ')&&ev.target.classList&&ev.target.classList.contains('kz-card')){
    ev.preventDefault();ui.selectedId=ev.target.getAttribute('data-id');renderAll();
  }
}
function onChange(ev){
  if(ev.target.getAttribute&&ev.target.getAttribute('data-act-change')==='sort'){
    ui.sort=ev.target.value;renderAll();
  }
}

/* mount(el): 図鑑UIを生成。render(container) は別名。戻り値はAPI（チェーン用） */
function mount(el){
  if(!el||typeof document==='undefined')return null;
  if(ui.el&&ui.el!==el)unmount();
  ui.el=el;
  el.removeEventListener('click',onClick);el.addEventListener('click',onClick);
  el.removeEventListener('keydown',onKeydown);el.addEventListener('keydown',onKeydown);
  el.removeEventListener('change',onChange);el.addEventListener('change',onChange);
  renderAll();
  return api;
}
function unmount(){
  clearTimers();ui.battling=false;
  if(ui.el){ui.el.removeEventListener('click',onClick);
    ui.el.removeEventListener('keydown',onKeydown);
    ui.el.removeEventListener('change',onChange);ui.el.innerHTML='';}
  ui.el=null;ui.arena=null;
}

/* kaki:born 購読：app.js は document 発火（bubblesなし）。window発火にも備え二重処理を防ぐ */
var handledEvents=(typeof WeakSet!=='undefined')?new WeakSet():null;
function onBorn(ev){
  if(handledEvents){if(handledEvents.has(ev))return;handledEvents.add(ev);}
  handleBorn(ev.detail||{});
}
if(typeof document!=='undefined')document.addEventListener('kaki:born',onBorn);
if(typeof window!=='undefined')window.addEventListener('kaki:born',onBorn);

var api={list:list,get:get,add:add,handleBorn:handleBorn,gainExp:gainExp,train:train,
  TRAIN_DAILY_LIMIT:TRAIN_DAILY_LIMIT,REBORN_DAILY_LIMIT:REBORN_DAILY_LIMIT,MAX_EXP:MAX_EXP,
  dayKey:dayKey,dailyCount:dailyCount,trainRemaining:trainRemaining,
  recordBattle:recordBattle,fuse:fuse,randomWild:randomWild,remove:remove,clear:clear,
  mount:mount,render:mount,refresh:renderAll,unmount:unmount,svgFor:svgFor,
  paramsFor:paramsFor,seasonFor:seasonFor,
  _pure:{slimStrokes:slimStrokes,strokeSignature:strokeSignature,analyzeSlim:analyzeSlim,
    expForLevel:expForLevel,levelFromExp:levelFromExp,evolutionForLevel:evolutionForLevel,
    nextEvolutionLevel:nextEvolutionLevel,mergeStrokes:mergeStrokes,mixColor:mixColor,
    simulateBattle:simulateBattle,randomWildStrokes:randomWildStrokes,EVOLUTION_NAMES:EVOLUTION_NAMES}};
if(typeof window!=='undefined')window.KakiZukan=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
