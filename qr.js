/* カキウゴク QRコード生成（自前実装・外部依存なし）
   バイトモード / 誤り訂正レベルM / バージョン1〜6（最大106バイト）。
   観覧リンクのURLをその場でQR化するために同梱。外部API・画像サービス不使用。 */
(function(){
"use strict";
/* GF(256) */
var EXP=new Array(512),LOG=new Array(256);
(function(){var x=1;for(var i=0;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&0x100)x^=0x11d;}for(var i=255;i<512;i++)EXP[i]=EXP[i-255];})();
function gmul(a,b){return(a&&b)?EXP[LOG[a]+LOG[b]]:0;}
function rsDivisor(n){
  var result=new Array(n-1).fill(0);result.push(1);
  var root=1;
  for(var i=0;i<n;i++){
    for(var j=0;j<result.length;j++){
      result[j]=gmul(result[j],root);
      if(j+1<result.length)result[j]^=result[j+1];
    }
    root=gmul(root,2);
  }
  return result;
}
function rsEC(data,ecLen){
  var divisor=rsDivisor(ecLen),res=new Array(ecLen).fill(0);
  data.forEach(function(b){
    var factor=b^res.shift();res.push(0);
    for(var i=0;i<ecLen;i++)res[i]^=gmul(divisor[i],factor);
  });
  return res;
}
/* version: [総コードワード, EC/ブロック, [ブロック毎データCW...], 配置中心, 余りビット] */
var TABLE={
  1:[26,10,[16],[],0],
  2:[44,16,[28],[6,18],7],
  3:[70,26,[44],[6,22],7],
  4:[100,18,[32,32],[6,26],7],
  5:[134,24,[43,43],[6,30],7],
  6:[172,16,[27,27,27,27],[6,34],7]
};
function encode(text){
  var bytes=[].slice.call(new TextEncoder().encode(text));
  var version=0;
  for(var v=1;v<=6;v++){
    var dataCW=TABLE[v][2].reduce(function(a,b){return a+b;},0);
    if(4+8+bytes.length*8<=dataCW*8){version=v;break;}
  }
  if(!version)throw new Error('QR: text too long');
  var spec=TABLE[version],ecLen=spec[1],blockSizes=spec[2];
  var dataCWTotal=blockSizes.reduce(function(a,b){return a+b;},0);
  /* ビット列：モード0100 + 長さ8bit + データ */
  var bits=[];
  function push(val,len){for(var i=len-1;i>=0;i--)bits.push((val>>i)&1);}
  push(4,4);push(bytes.length,8);
  bytes.forEach(function(b){push(b,8);});
  var cap=dataCWTotal*8;
  push(0,Math.min(4,cap-bits.length));
  while(bits.length%8)bits.push(0);
  var pads=[0xEC,0x11],pi=0;
  while(bits.length<cap){push(pads[pi++%2],8);}
  var dataCW=[];
  for(var i=0;i<bits.length;i+=8){
    var byte=0;for(var j=0;j<8;j++)byte=(byte<<1)|bits[i+j];
    dataCW.push(byte);
  }
  /* ブロック分割 + EC + インターリーブ */
  var blocks=[],offset=0;
  blockSizes.forEach(function(sz){
    var d=dataCW.slice(offset,offset+sz);offset+=sz;
    blocks.push({data:d,ec:rsEC(d,ecLen)});
  });
  var finalCW=[];
  var maxData=Math.max.apply(null,blockSizes);
  for(var i=0;i<maxData;i++)blocks.forEach(function(b){if(i<b.data.length)finalCW.push(b.data[i]);});
  for(var i=0;i<ecLen;i++)blocks.forEach(function(b){finalCW.push(b.ec[i]);});
  var finalBits=[];
  finalCW.forEach(function(b){for(var i=7;i>=0;i--)finalBits.push((b>>i)&1);});
  for(var i=0;i<spec[4];i++)finalBits.push(0);
  return buildMatrix(version,spec[3],finalBits);
}
function buildMatrix(version,alignCenters,bits){
  var size=version*4+17;
  var m=[],reserved=[];
  for(var y=0;y<size;y++){m.push(new Array(size).fill(0));reserved.push(new Array(size).fill(false));}
  function set(x,y,val){if(x>=0&&x<size&&y>=0&&y<size){m[y][x]=val;reserved[y][x]=true;}}
  function finder(cx,cy){
    for(var dy=-4;dy<=4;dy++)for(var dx=-4;dx<=4;dx++){
      var dist=Math.max(Math.abs(dx),Math.abs(dy));
      set(cx+dx,cy+dy,(dist!==2&&dist!==4)?1:0);
    }
  }
  finder(3,3);finder(size-4,3);finder(3,size-4);
  /* タイミング */
  for(var i=8;i<size-8;i++){set(i,6,i%2===0?1:0);set(6,i,i%2===0?1:0);}
  /* 配置パターン */
  alignCenters.forEach(function(cy){
    alignCenters.forEach(function(cx){
      if((cx===6&&cy===6)||(cx===6&&cy===size-7)||(cx===size-7&&cy===6))return;
      for(var dy=-2;dy<=2;dy++)for(var dx=-2;dx<=2;dx++)
        set(cx+dx,cy+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1?1:0);
    });
  });
  /* フォーマット情報の予約 + ダークモジュール */
  for(var i=0;i<9;i++){if(!reserved[8][i])set(i,8,0);if(!reserved[i][8])set(8,i,0);}
  for(var i=0;i<8;i++){set(size-1-i,8,0);set(8,size-1-i,0);}
  set(8,size-8,1);
  /* データ配置（マスク0: (x+y)%2===0 で反転） */
  var bitIdx=0,up=true;
  for(var x=size-1;x>0;x-=2){
    if(x===6)x=5;
    for(var k=0;k<size;k++){
      var y=up?size-1-k:k;
      for(var dx=0;dx<2;dx++){
        var xx=x-dx;
        if(reserved[y][xx])continue;
        var bit=bitIdx<bits.length?bits[bitIdx++]:0;
        if((xx+y)%2===0)bit^=1;
        m[y][xx]=bit;reserved[y][xx]=true;
      }
    }
    up=!up;
  }
  /* フォーマット情報（ECレベルM=00, マスク0） */
  var fmtData=0; /* 00 000 */
  var rem=fmtData;
  for(var i=0;i<10;i++)rem=(rem<<1)^(((rem>>9)&1)?0x537:0);
  var fmt=((fmtData<<10)|rem)^0x5412;
  function fmtBit(i){return (fmt>>i)&1;}
  for(var i=0;i<15;i++){
    var bit=fmtBit(14-i);
    /* 左上：行8と列8 */
    if(i<6)m[8][i]=bit;
    else if(i===6)m[8][7]=bit;
    else if(i===7)m[8][8]=bit;
    else if(i===8)m[7][8]=bit;
    else m[14-i][8]=bit;
    /* 右上・左下の複製 */
    if(i<8)m[8][size-1-i]=bit;
    else m[size-15+i][8]=bit;
  }
  m[size-8][8]=1;
  return m;
}
function draw(canvas,text){
  var m=encode(text),size=m.length,quiet=4,total=size+quiet*2;
  var scale=Math.max(4,Math.floor(264/total));
  canvas.width=total*scale;canvas.height=total*scale;
  var ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#173f5f';
  for(var y=0;y<size;y++)for(var x=0;x<size;x++)
    if(m[y][x])ctx.fillRect((x+quiet)*scale,(y+quiet)*scale,scale,scale);
  return canvas;
}
window.KakiQR={encode:encode,draw:draw};
})();
