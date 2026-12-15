// @ts-nocheck
// The renderer still uses dynamic DOM templates; its model types are being migrated incrementally.
import {createLadderEngine, SEG_TABLE} from './legacy/engine';
import {EXAMPLES} from './legacy/examples';
import {parseInstructionList, parseSingleCommand} from './legacy/ilParser';
import {cloneExample, validateProgram} from './legacy/programData';
import {createTimeChart} from './legacy/timeChart';
import type {Program, RuntimeState} from './legacy/model';
import {ADDRESS_COUNTS as GN, FUNC_OUTPUT_SPEC, groupAddresses, GROUPS, MAX_PARALLEL_OUTS, MAX_RUNG_COUNT as MAXR, OUTPUT_TYPES as OUT_ALLOWED, SM_RELAYS} from './legacy/model';
(function(){
'use strict';
const $=(id:string):any=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));

let prog:Program={rungs:[],tags:{},xmode:[],scn:{step:500,X:{}}};
const ST:RuntimeState={run:true,live:false,scans:0,t:0,X:Array(8).fill(false),xs:Array(8).fill(false),bits:{},regs:{},acc:{},cnt:{},sel:null,pt:[],hold:[]};
let SIGS:string[]=[];
const engine=createLadderEngine(()=>prog,ST,()=>SIGS);
const {readWord,runScan,runtimeReset,snapshot:snapState}=engine;

/* ---------- persistence ---------- */
const KEY='plc-ladder-sim-v1';
const hhmm=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());};
function setSaveState(t){const el=$('saveState');if(el)el.textContent=t;}
function snapshot(){return JSON.stringify({format:'plc-ladder-sim',version:1,savedAt:new Date().toISOString(),rungs:prog.rungs,tags:prog.tags,xmode:prog.xmode,scn:prog.scn},(key,v)=>key[0]==='_'?undefined:v,2);}
function save(){
  try{localStorage.setItem(KEY,JSON.stringify(prog,(key,v)=>key[0]==='_'?undefined:v));setSaveState('이 브라우저에 자동 저장됨 · '+hhmm());}
  catch(e){setSaveState('브라우저 저장을 쓸 수 없습니다. 파일로 저장해 두세요.');}
}
function loadSaved(){try{const s=localStorage.getItem(KEY);if(s)return validateProgram(JSON.parse(s));}catch(e){}return null;}
function cloneEx(id){return cloneExample(EXAMPLES[id]);}

/* ---------- svg builders ---------- */
function contactLabel(c){
  if(c.t==='CMP')return `비교 ${c.op} ${c.s1} ${c.s2}`;
  return c.t==='NC'?'b접점':c.t==='P'?'상승엣지':c.t==='F'?'하강엣지':'a접점';
}
function ldOp(c){return c.t==='CMP'?'LD'+c.op:c.t==='NC'?'LDI':c.t==='P'?'LDP':c.t==='F'?'LDF':'LD';}
function andOp(c){return c.t==='CMP'?'AND'+c.op:c.t==='NC'?'ANI':c.t==='P'?'ANDP':c.t==='F'?'ANDF':'AND';}
function orOp(c){return c.t==='CMP'?'OR'+c.op:c.t==='NC'?'ORI':c.t==='P'?'ORP':c.t==='F'?'ORF':'OR';}
function contactArg(c){return c.t==='CMP'?`${c.s1} ${c.s2}`:c.a;}
function contactBody(c,W){
  const m=W/2;
  if(c.t==='CMP'){
    let s=`<line class="w wa" x1="0" y1="28" x2="8" y2="28"/><line class="w wb" x1="${W-8}" y1="28" x2="${W}" y2="28"/>`;
    s+=`<path class="sym slash" d="M 14 14 L 8 14 L 8 42 L 14 42"/><path class="sym slash" d="M ${W-14} 14 L ${W-8} 14 L ${W-8} 42 L ${W-14} 42"/>`;
    s+=`<text class="addr" x="24" y="32" text-anchor="middle">${esc(c.op)}</text>`;
    s+=`<text class="addr" x="${Math.round(W*0.47)}" y="32" text-anchor="middle">${esc(c.s1)}</text>`;
    s+=`<text class="addr" x="${Math.round(W*0.77)}" y="32" text-anchor="middle">${esc(c.s2)}</text>`;
    s+=`<text class="tg2 cv1" x="${Math.round(W*0.47)}" y="50" text-anchor="middle"></text>`;
    s+=`<text class="tg2 cv2" x="${Math.round(W*0.77)}" y="50" text-anchor="middle"></text>`;
    return s;
  }
  let s=`<line class="w wa" x1="0" y1="28" x2="${m-7}" y2="28"/><line class="w wb" x1="${m+7}" y1="28" x2="${W}" y2="28"/>`;
  s+=`<line class="sym" x1="${m-7}" y1="17" x2="${m-7}" y2="39"/><line class="sym" x1="${m+7}" y1="17" x2="${m+7}" y2="39"/>`;
  if(c.t==='NC')s+=`<line class="sym slash" x1="${m-12}" y1="40" x2="${m+12}" y2="16"/>`;
  else if(c.t==='P')s+=`<line class="sym slash" x1="${m}" y1="36" x2="${m}" y2="20"/><polyline class="sym slash" points="${m-4},25 ${m},20 ${m+4},25"/>`;
  else if(c.t==='F')s+=`<line class="sym slash" x1="${m}" y1="20" x2="${m}" y2="36"/><polyline class="sym slash" points="${m-4},31 ${m},36 ${m+4},31"/>`;
  const sub=prog.tags[c.a]||SM_RELAYS[c.a]||contactLabel(c);
  return s+`<text class="addr" x="${m}" y="11" text-anchor="middle">${c.a}</text><text class="tg2" x="${m}" y="52" text-anchor="middle">${esc(sub)}</text>`;
}
function contactSVG(c,n,i,W){
  W=W||84;const H=56;
  let s=`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">`;
  if(n>1){
    const y1=i>0?0:28,y2=i<n-1?H:28;
    s+=`<line class="w vl" x1="1" x2="1" y1="${y1}" y2="${y2}"/><line class="w vr" x1="${W-1}" x2="${W-1}" y1="${y1}" y2="${y2}"/>`;
  }
  return s+contactBody(c,W)+'</svg>';
}
function brSVG(c,W,first,last,up){
  let s=`<svg viewBox="0 0 ${W} 56" width="${W}" height="56" aria-hidden="true">`;
  if(first)s+=`<line class="w vl" x1="1" x2="1" y1="${-up}" y2="28"/>`;
  if(last)s+=`<line class="w vr" x1="${W-1}" x2="${W-1}" y1="${-up}" y2="28"/>`;
  return s+contactBody(c,W)+'</svg>';
}
function outSVG(o,n,i){
  const W=160,H=56;
  let s=`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">`;
  if(n>1){
    const y1=i>0?0:28,y2=i<n-1?H:28;
    s+=`<line class="w vl" x1="1" x2="1" y1="${y1}" y2="${y2}"/><line class="w vr" x1="${W-1}" x2="${W-1}" y1="${y1}" y2="${y2}"/>`;
  }
  if(o.t==='TON'||o.t==='CTU'){
    s+=`<line class="w wo" x1="0" y1="28" x2="28" y2="28"/><line class="w wo" x1="132" y1="28" x2="${W}" y2="28"/>`;
    s+=`<rect class="osym box" x="28" y="5" width="104" height="46" rx="3"/>`;
    s+=`<text class="addr" x="80" y="21" text-anchor="middle">${o.t} ${o.a}${o.pr?' '+o.pr:''}</text><text class="dyn" x="80" y="41" text-anchor="middle"></text>`;
  }else if(FUNC_OUTPUT_SPEC[o.t]){
    s+=`<line class="w wo" x1="0" y1="28" x2="14" y2="28"/><line class="w wo" x1="146" y1="28" x2="${W}" y2="28"/>`;
    s+=`<rect class="osym box" x="14" y="6" width="132" height="44" rx="3"/>`;
    s+=`<text class="addr" x="80" y="23" text-anchor="middle">${esc(o.t)}</text><text class="dyn" x="80" y="40" text-anchor="middle">${esc((o.args||[]).join(' '))}</text>`;
  }else{
    s+=`<line class="w wo" x1="0" y1="28" x2="63" y2="28"/><line class="w wo" x1="97" y1="28" x2="${W}" y2="28"/>`;
    s+=`<path class="osym" d="M 70 14 Q 56 28 70 42"/><path class="osym" d="M 90 14 Q 104 28 90 42"/>`;
    const L=o.t==='SET'?'S':o.t==='RST'?'R':o.t==='PLS'?'↑':o.t==='PLF'?'↓':'';
    if(L)s+=`<text class="otxt" x="80" y="32" text-anchor="middle">${L}</text>`;
    s+=`<text class="addr" x="80" y="11" text-anchor="middle">${o.a}</text><text class="tg2" x="80" y="52" text-anchor="middle">${esc(prog.tags[o.a]||o.t)}</text>`;
  }
  return s+'</svg>';
}
function dynText(o){
  const pre=o.pr?Math.max(0,ST.regs[o.pr]||0):o.p;
  if(o.t==='TON')return `${((ST.acc[o.a]||0)/1000).toFixed(1)} / ${(pre/10).toFixed(1)}s`;
  if(o.t==='CTU')return `${ST.cnt[o.a]||0} / ${pre}`;
  return '';
}

/* ---------- ladder render ---------- */
const div=c=>{const d=document.createElement('div');d.className=c;return d;};
function renderLadder(){
  const host=$('rungs');host.textContent='';
  if(!prog.rungs.length){host.innerHTML='<p class="empty">렁이 없습니다. 위의 “+ 렁 추가”로 시작하세요.</p>';return;}
  prog.rungs.forEach((r,ri)=>{
    const sec=document.createElement('section');sec.className='rung';
    sec.innerHTML=`<div class="rung-h"><span class="no">R${ri+1}</span>
      <button type="button" class="note${r.note?'':' none'}" data-act="note" data-r="${ri}" aria-label="행 ${ri+1} 설명 편집">${r.note?esc(r.note):'설명 추가'}</button>
      <div class="acts">
        <button type="button" class="btn sm" data-act="up" data-r="${ri}" aria-label="렁 ${ri+1} 위로"${ri===0?' disabled':''}>▲</button>
        <button type="button" class="btn sm" data-act="down" data-r="${ri}" aria-label="렁 ${ri+1} 아래로"${ri===prog.rungs.length-1?' disabled':''}>▼</button>
        <button type="button" class="btn sm danger" data-act="del" data-r="${ri}">삭제</button>
      </div></div>`;
    const body=div('rung-b'),wrap=div('rungbox'),row=div('rungrow');
    const brs=r.br||[];
    const colW=r.cols.map(col=>col.some(c=>c.t==='CMP')?136:84);
    brs.slice().sort((a,b)=>a.to-b.to).forEach(b=>{
      let tot=0;for(let i=0;i<=b.to;i++)tot+=colW[i];
      const need=b.cs.reduce((sum,c)=>sum+(c.t==='CMP'?136:84),0);
      if(need>tot)colW[b.to]+=need-tot;
    });
    const outs=r.outs||[];
    const rowH=Math.max(56,...r.cols.map(c=>c.length*56),outs.length*56);
    const ui={rail:div('rail'),cols:[],br:[],fill:div('fill'),outs:[]};
    row.append(ui.rail);
    r.cols.forEach((col,ci)=>{
      const cd=div('col'),cells=[];
      col.forEach((c,ki)=>{
        const b=document.createElement('button');b.type='button';b.className='cell';
        b.dataset.k='c';b.dataset.r=ri;b.dataset.ci=ci;b.dataset.ki=ki;
        b.style.width=colW[ci]+'px';
        b.setAttribute('aria-label',`렁 ${ri+1} ${c.t==='CMP'?contactLabel(c):c.a+' '+contactLabel(c)}`);
        b.innerHTML=contactSVG(c,col.length,ki,colW[ci]);
        cells.push({c,wa:b.querySelector('.wa'),wb:b.querySelector('.wb'),vl:b.querySelector('.vl'),vr:b.querySelector('.vr'),syms:b.querySelectorAll('.sym'),cv1:b.querySelector('.cv1'),cv2:b.querySelector('.cv2')});
        cd.append(b);
      });
      ui.cols.push(cells);row.append(cd);
    });
    row.append(ui.fill);
    const oc=div('col outcol');
    if(outs.length){
      outs.forEach((o,oi)=>{
        const ob=document.createElement('button');ob.type='button';ob.className='cell out';
        ob.dataset.k='o';ob.dataset.r=ri;ob.dataset.oi=oi;
        ob.setAttribute('aria-label',`행 ${ri+1} 출력 ${outs.length>1?(oi+1)+' ':''}${o.t} ${o.args?o.args.join(' '):o.a}`);
        ob.innerHTML=outSVG(o,outs.length,oi);
        ui.outs.push({o,wires:ob.querySelectorAll('.wo'),vl:ob.querySelector('.vl'),vr:ob.querySelector('.vr'),syms:ob.querySelectorAll('.osym'),dyn:ob.querySelector('.dyn')});
        oc.append(ob);
      });
    }else{
      const ob=document.createElement('button');ob.type='button';ob.className='cell out';
      ob.dataset.k='o';ob.dataset.r=ri;ob.dataset.oi=0;
      ob.setAttribute('aria-label',`행 ${ri+1} 출력 비어 있음`);
      ob.innerHTML='<svg viewBox="0 0 160 56" width="160" height="56" aria-hidden="true"><rect class="ph" x="22" y="10" width="116" height="36" rx="4"/><text class="tg2" x="80" y="32" text-anchor="middle">OUT Y20 처럼 입력</text></svg>';
      oc.append(ob);
    }
    row.append(oc);
    const rr=div('rail');row.append(rr);
    wrap.append(row);
    brs.forEach((b,bi)=>{
      let W=0;for(let i=0;i<=b.to;i++)W+=colW[i];
      const n=b.cs.length,sw=W/n,up=rowH-28+bi*56;
      const brow=div('brow'),cells=[];
      b.cs.forEach((c,ki)=>{
        const bt=document.createElement('button');bt.type='button';bt.className='cell';
        bt.dataset.k='b';bt.dataset.r=ri;bt.dataset.bi=bi;bt.dataset.ki=ki;
        bt.style.width=sw+'px';
        bt.setAttribute('aria-label',`행 ${ri+1} 병렬 가지 ${bi+1} ${ki+1}번째 ${c.t==='CMP'?contactLabel(c):c.a+' '+contactLabel(c)}`);
        bt.innerHTML=brSVG(c,sw,ki===0,ki===n-1,up);
        cells.push({c,wa:bt.querySelector('.wa'),wb:bt.querySelector('.wb'),vl:bt.querySelector('.vl'),vr:bt.querySelector('.vr'),syms:bt.querySelectorAll('.sym'),cv1:bt.querySelector('.cv1'),cv2:bt.querySelector('.cv2')});
        brow.append(bt);
      });
      wrap.append(brow);ui.br.push(cells);
    });
    body.append(wrap);sec.append(body);host.append(sec);
    r._ui=ui;
  });
}
function updateCmpVals(o){
  if(o.c.t!=='CMP')return;
  if(o.cv1)o.cv1.textContent=o.c.s1&&!/^[KH]/.test(o.c.s1)?String(readWord(o.c.s1)):'';
  if(o.cv2)o.cv2.textContent=o.c.s2&&!/^[KH]/.test(o.c.s2)?String(readWord(o.c.s2)):'';
}
function updateFlow(){
  const live=ST.live;
  prog.rungs.forEach(r=>{
    const ui=r._ui;if(!ui)return;
    const ok=live&&!!r._e;
    ui.rail.classList.toggle('on',live);
    ui.cols.forEach((cells,ci)=>{
      const ein=ok&&r._e[ci],eout=ok&&r._eo[ci];
      cells.forEach(o=>{
        o.wa.classList.toggle('on',!!ein);
        o.wb.classList.toggle('on',!!(ein&&o.c._v));
        if(o.vl)o.vl.classList.toggle('on',!!ein);
        if(o.vr)o.vr.classList.toggle('on',!!eout);
        o.syms.forEach(s=>s.classList.toggle('closed',!!(ok&&o.c._v)));
        updateCmpVals(o);
      });
    });
    (r.br||[]).forEach((b,bi)=>{
      const cells=ui.br&&ui.br[bi];if(!cells)return;
      cells.forEach((o,ki)=>{
        const inn=!!(ok&&b._in&&b._in[ki]);
        o.wa.classList.toggle('on',inn);
        o.wb.classList.toggle('on',inn&&!!o.c._v);
        if(o.vl)o.vl.classList.toggle('on',!!ok);
        if(o.vr)o.vr.classList.toggle('on',!!(ok&&b._v));
        o.syms.forEach(s=>s.classList.toggle('closed',!!(ok&&o.c._v)));
        updateCmpVals(o);
      });
    });
    const cond=!!(ok&&r._cond);
    ui.fill.classList.toggle('on',cond);
    ui.outs.forEach(ou=>{
      const o=ou.o;
      const lit=(o.t==='TON'||o.t==='CTU'||o.t==='PLS'||o.t==='PLF')?(live&&!!ST.bits[o.a]):cond;
      ou.wires.forEach(w=>w.classList.toggle('on',cond));
      if(ou.vl)ou.vl.classList.toggle('on',cond);
      if(ou.vr)ou.vr.classList.toggle('on',cond);
      ou.syms.forEach(s=>s.classList.toggle('closed',lit));
      if(ou.dyn&&(o.t==='TON'||o.t==='CTU'))ou.dyn.textContent=dynText(o);
    });
  });
}

/* ---------- selection & editor ---------- */
function applySel(){
  const s=ST.sel;
  document.querySelectorAll('#rungs .cell').forEach(b=>{
    let on=false;
    if(s){
      if(s.k==='c')on=b.dataset.k==='c'&&+b.dataset.r===s.r&&+b.dataset.ci===s.ci&&+b.dataset.ki===s.ki;
      else if(s.k==='b')on=b.dataset.k==='b'&&+b.dataset.r===s.r&&+b.dataset.bi===s.bi&&+b.dataset.ki===s.ki;
      else on=b.dataset.k==='o'&&+b.dataset.r===s.r&&+(b.dataset.oi||0)===(s.oi||0);
    }
    b.classList.toggle('sel',on);
  });
  updateCmdHint();
}
function addrOptions(allowed,cur){
  let h='';
  for(const [g,label,min,max] of GROUPS){
    if(!allowed.includes(g))continue;
    h+=`<optgroup label="${label} ${g}">`;
    for(let i=min;i<=max;i++){const a=g+i,tg=prog.tags[a];h+=`<option value="${a}"${a===cur?' selected':''}>${a}${tg?' · '+esc(tg):''}</option>`;}
    h+='</optgroup>';
  }
  return h;
}
function validSel(){
  const s=ST.sel;if(!s)return;
  const r=prog.rungs[s.r];
  if(!r){ST.sel=null;return;}
  if(s.k==='c'&&!(r.cols[s.ci]&&r.cols[s.ci][s.ki]))ST.sel=null;
  if(s.k==='b'&&!(r.br&&r.br[s.bi]&&r.br[s.bi].cs[s.ki]))ST.sel={k:'o',r:s.r,oi:0};
  if(s.k==='o'){
    const maxOi=Math.max(0,(r.outs||[]).length-1);
    if((s.oi||0)>maxOi)s.oi=maxOi;
  }
}
function normBr(r){
  r.outs=r.outs||[];
  r.br=(r.br||[]).filter(b=>b&&b.cs&&b.cs.length);
  if(!r.cols.length){
    if(r.br.length)r.cols=r.br[0].cs.slice(0,6).map(c=>[c]);
    r.br=[];return;
  }
  r.br.forEach(b=>{b.to=Math.max(0,Math.min(r.cols.length-1,b.to|0));});
}
function selFromCell(c){
  const d=c.dataset;
  if(d.k==='c')return {k:'c',r:+d.r,ci:+d.ci,ki:+d.ki};
  if(d.k==='b')return {k:'b',r:+d.r,bi:+d.bi,ki:+d.ki};
  return {k:'o',r:+d.r,oi:+(d.oi||0)};
}
function setOutType(o,t){
  const prev=o.t;o.t=t;
  const al=OUT_ALLOWED[t];
  if(!al.includes(o.a[0]))o.a=al[0]==='T'?'T0':al[0]==='C'?'C0':'Y20';
  if(t==='TON'&&prev!=='TON')o.p=30;
  if(t==='CTU'&&prev!=='CTU')o.p=5;
}

/* ---------- io panel & 7-segment display ---------- */
const IO={x:[],y:[],m:[]};
const SEG7={digits:[]};
function digitSVG(ox){
  return `<g transform="translate(${ox},0)">
    <polygon class="seg7-seg" data-s="0" points="10,4 42,4 37,10 15,10"/>
    <polygon class="seg7-seg" data-s="1" points="44,6 44,36 38,32 38,11"/>
    <polygon class="seg7-seg" data-s="2" points="44,40 44,70 38,65 38,44"/>
    <polygon class="seg7-seg" data-s="3" points="10,72 42,72 37,66 15,66"/>
    <polygon class="seg7-seg" data-s="4" points="8,40 8,70 14,65 14,44"/>
    <polygon class="seg7-seg" data-s="5" points="8,6 8,36 14,32 14,11"/>
    <polygon class="seg7-seg" data-s="6" points="10,38 15,34 37,34 42,38 37,42 15,42"/>
    <circle class="seg7-seg" data-s="7" cx="52" cy="69" r="3.5"/>
  </g>`;
}
function renderSeg7(){
  const box=$('seg7Box');if(!box)return;
  box.innerHTML=`<svg viewBox="0 0 126 78" aria-hidden="true">${digitSVG(4)}${digitSVG(66)}</svg>`;
  SEG7.digits=[...box.querySelectorAll('g')].map(g=>[...g.querySelectorAll('.seg7-seg')]);
}
function setSeg7Digit(digitIdx,mask){
  const segs=SEG7.digits[digitIdx];if(!segs)return;
  segs.forEach(el=>{
    const bit=Number(el.dataset.s);
    el.classList.toggle('on',Boolean((mask>>bit)&1));
  });
}
function updateSeg7(){
  const mode=$('seg7Mode')?.value||'bcd';
  const info=$('seg7Info');
  const y=i=>ST.bits['Y'+(20+i)]?1:0;
  if(mode==='direct'){
    const mask=y(0)|(y(1)<<1)|(y(2)<<2)|(y(3)<<3)|(y(4)<<4)|(y(5)<<5)|(y(6)<<6)|(y(7)<<7);
    setSeg7Digit(0,0);
    setSeg7Digit(1,mask);
    if(info)info.textContent='직접 구동 · Y20–Y26 (a–g) · Y27 (DP)';
  }else{
    const ones=y(0)|(y(1)<<1)|(y(2)<<2)|(y(3)<<3);
    const tens=y(4)|(y(5)<<1)|(y(6)<<2)|(y(7)<<3);
    setSeg7Digit(0,tens<=9?SEG_TABLE[tens]:0);
    setSeg7Digit(1,ones<=9?SEG_TABLE[ones]:0);
    if(info)info.textContent=`BCD: ${tens<=9?tens:'-'}${ones<=9?ones:'-'} · Y24–Y27 | Y20–Y23`;
  }
}
$('seg7Mode')?.addEventListener('change',updateSeg7);
renderSeg7();

function renderIO(){
  let h='';
  for(let i=0;i<8;i++){
    const m=prog.xmode[i];
    h+=`<div class="xc"><button type="button" class="xin" data-i="${i}" data-mode="${m}" aria-pressed="false" aria-label="입력 X${i}"><span class="ad">X${i}</span><span class="sw"><i></i></span><span class="tg">${esc(prog.tags['X'+i]||'')}</span></button><button type="button" class="mode" data-i="${i}" aria-label="X${i} 동작 방식 바꾸기">${m==='push'?'푸시':'유지'}</button></div>`;
  }
  $('xin').innerHTML=h;
  h='';
  for(const addr of groupAddresses('Y'))h+=`<div class="lamp" data-addr="${addr}"><span class="bulb"></span><span class="ad">${addr}</span><span class="tg">${esc(prog.tags[addr]||'')}</span></div>`;
  $('yout').innerHTML=h;
  h='';
  for(let i=0;i<GN.M;i++)h+=`<span class="mdot" title="M${i}"><i></i>M${i}</span>`;
  $('mrel').innerHTML=h;
  IO.x=[...$('xin').querySelectorAll('.xin')];
  IO.y=[...$('yout').querySelectorAll('.lamp')];
  IO.m=[...$('mrel').querySelectorAll('.mdot')];
}
function updateIO(){
  IO.x.forEach((el,i)=>{const on=ST.X[i];el.classList.toggle('on',on);el.setAttribute('aria-pressed',on?'true':'false');});
  IO.y.forEach(el=>el.classList.toggle('on',!!ST.bits[el.dataset.addr]));
  IO.m.forEach((el,i)=>el.classList.toggle('on',!!ST.bits['M'+i]));
  updateSeg7();
}
function press(i){ST.hold[i]=true;ST.X[i]=true;ST.pt[i]=performance.now();updateIO();refresh();}
function release(i){
  if(!ST.hold[i])return;ST.hold[i]=false;
  const wait=Math.max(0,120-(performance.now()-ST.pt[i]));
  setTimeout(()=>{if(!ST.hold[i]){ST.X[i]=false;updateIO();refresh();}},wait);
}
const xin=$('xin');
xin.addEventListener('pointerdown',e=>{
  const b=e.target.closest('.xin');if(!b)return;
  const i=+b.dataset.i;if(prog.xmode[i]!=='push')return;
  e.preventDefault();try{b.setPointerCapture(e.pointerId);}catch(_){}
  press(i);
});
['pointerup','pointercancel','lostpointercapture'].forEach(ev=>xin.addEventListener(ev,e=>{
  const b=e.target.closest('.xin');if(b)release(+b.dataset.i);
}));
xin.addEventListener('keydown',e=>{
  const b=e.target.closest('.xin');if(!b)return;
  const i=+b.dataset.i;
  if(prog.xmode[i]==='push'&&(e.key===' '||e.key==='Enter')){e.preventDefault();if(!e.repeat)press(i);}
});
xin.addEventListener('keyup',e=>{
  const b=e.target.closest('.xin');if(!b)return;
  const i=+b.dataset.i;
  if(prog.xmode[i]==='push'&&(e.key===' '||e.key==='Enter')){e.preventDefault();release(i);}
});
xin.addEventListener('click',e=>{
  const m=e.target.closest('.mode');
  if(m){
    const i=+m.dataset.i;prog.xmode[i]=prog.xmode[i]==='push'?'toggle':'push';
    ST.X[i]=false;ST.hold[i]=false;save();renderIO();refresh();return;
  }
  const b=e.target.closest('.xin');if(!b)return;
  const i=+b.dataset.i;
  if(prog.xmode[i]==='push')return;
  ST.X[i]=!ST.X[i];updateIO();refresh();
});

/* ---------- timers, counters & D registers panel ---------- */
let MEM=[],DREGS=[];
function collectUsedD(){
  const used=new Set();
  const add=s=>{if(typeof s==='string'&&/^D\d+$/.test(s))used.add(s);};
  prog.rungs.forEach(r=>{
    r.cols.forEach(col=>col.forEach(c=>{if(c.t==='CMP'){add(c.s1);add(c.s2);}}));
    (r.br||[]).forEach(b=>b.cs.forEach(c=>{if(c.t==='CMP'){add(c.s1);add(c.s2);}}));
    (r.outs||[]).forEach(o=>{
      add(o.a);
      if(o.pr)add(o.pr);
      if(o.args)o.args.forEach(add);
    });
  });
  return [...used].sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)));
}
function renderMem(){
  const seen={},list=[];
  prog.rungs.forEach(r=>(r.outs||[]).forEach(o=>{if((o.t==='TON'||o.t==='CTU')&&!seen[o.a]){seen[o.a]=1;list.push(o);}}));
  list.sort((a,b)=>a.a<b.a?-1:1);
  $('memSec').hidden=!list.length;
  const host=$('mem');host.textContent='';MEM=[];
  list.forEach(o=>{
    const row=div('mr');
    row.innerHTML=`<span>${o.a}</span><span class="bar"><i></i></span><span class="v"></span>`;
    host.append(row);
    MEM.push({o,row,bar:row.querySelector('i'),v:row.querySelector('.v')});
  });

  const dList=collectUsedD();
  $('regSec').hidden=!dList.length;
  const rHost=$('regs');rHost.textContent='';DREGS=[];
  dList.forEach(addr=>{
    const row=div('dreg');
    row.innerHTML=`<b>${addr}</b><span class="dv">0</span><span class="dhx">H0000</span>`;
    rHost.append(row);
    DREGS.push({addr,dv:row.querySelector('.dv'),dhx:row.querySelector('.dhx')});
  });
}
function updateMem(){
  MEM.forEach(m=>{
    const o=m.o,rawPre=o.pr?Math.max(0,ST.regs[o.pr]||0):o.p;
    let cur,pre;
    if(o.t==='TON'){cur=(ST.acc[o.a]||0)/1000;pre=rawPre/10;m.v.textContent=cur.toFixed(1)+' / '+pre.toFixed(1)+'s';}
    else{cur=ST.cnt[o.a]||0;pre=rawPre;m.v.textContent=cur+' / '+pre;}
    m.bar.style.width=Math.max(0,Math.min(100,pre>0?cur/pre*100:100))+'%';
    m.row.classList.toggle('done',!!ST.bits[o.a]);
  });
  DREGS.forEach(d=>{
    const val=ST.regs[d.addr]||0;
    d.dv.textContent=String(val);
    d.dhx.textContent='H'+(val&0xffff).toString(16).toUpperCase().padStart(4,'0');
  });
}

/* ---------- commit / refresh ---------- */
function refresh(){
  updateFlow();updateIO();updateMem();chart.drawIfDirty();
  $('scanCnt').textContent='SCAN '+ST.scans;
  $('led').classList.toggle('on',ST.run);
}
const chart=createTimeChart({getProgram:()=>prog,getSignals:()=>SIGS,setSignals:signals=>{SIGS=signals;},state:ST,runScan,runtimeReset,snapshot:snapState,save});
function commit(reset){
  prog.rungs.forEach(normBr);
  record();
  if(reset!==false)runtimeReset(true);
  validSel();chart.programChanged();renderLadder();applySel();renderIO();renderMem();renderIL();save();refresh();
}

/* ---------- instruction list (GX Works2 리스트 표시 형식) ---------- */
function ilLines(){
  const out=[];
  prog.rungs.forEach((r,ri)=>{
    const L=[];
    r.cols.forEach((col,ci)=>{
      col.forEach((c,ki)=>{
        let op;
        if(ci===0||col.length>1)op=ki===0?ldOp(c):orOp(c);
        else op=andOp(c);
        L.push([op,contactArg(c)]);
      });
      if(ci>0&&col.length>1)L.push(['ANB','']);
      (r.br||[]).forEach(b=>{
        if(b.to!==ci)return;
        if(b.cs.length===1){const c=b.cs[0];L.push([orOp(c),contactArg(c)]);}
        else{
          b.cs.forEach((c,ki)=>L.push([ki===0?ldOp(c):andOp(c),contactArg(c)]));
          L.push(['ORB','']);
        }
      });
    });
    const outs=r.outs||[];
    if(outs.length){
      if(!r.cols.length)L.push(['LD','SM400']);
      outs.forEach(o=>{
        if(o.t==='TON'||o.t==='CTU')L.push(['OUT',o.a+' '+(o.pr||'K'+o.p)]);
        else if(FUNC_OUTPUT_SPEC[o.t])L.push([o.t,(o.args||[]).join(' ')]);
        else L.push([o.t,o.a]);
      });
    }
    out.push({n:ri+1,note:r.note,L});
  });
  return out;
}
function ilText(){
  const t=[];
  ilLines().forEach(b=>{
    t.push('; R'+b.n+(b.note?' '+b.note:''));
    b.L.forEach(([op,a])=>t.push((op.padEnd(5)+a).trimEnd()));
  });
  t.push('END');
  return t.join('\n');
}
function renderIL(){
  const host=$('il');
  const blocks=ilLines();
  let h='';
  blocks.forEach(b=>{
    h+=`<div class="ilr"><div class="c">R${b.n}${b.note?' · '+esc(b.note):''}</div>`;
    b.L.forEach(([op,a])=>{h+=`<div class="ill"><b>${esc(op)}</b><span>${esc(a)}</span></div>`;});
    h+='</div>';
  });
  h+='<div class="ilr"><div class="ill"><b>END</b><span></span></div></div>';
  host.innerHTML=h;
}
function loadProgram(p){
  prog=p;ST.sel=null;ST.hold.fill(false);
  setEdit(false);$('cmd').value='';
  runtimeReset(false);ST.scans=0;
  commit(false);
}
let pending=null;
function askReplace(label,p){
  if(!prog.rungs.length){loadProgram(p);return;}
  pending=p;
  $('banMsg').textContent=`현재 프로그램을 “${label}”(으)로 바꿉니다. 저장하지 않은 내용은 사라집니다.`;
  $('banner').hidden=false;$('banOk').focus();
}
$('banOk').addEventListener('click',()=>{const p=pending;pending=null;$('banner').hidden=true;if(p)loadProgram(p);});
$('banNo').addEventListener('click',()=>{pending=null;$('banner').hidden=true;});

/* ---------- 파일 저장 / 열기 / 리스트 복사 ---------- */
async function copyText(text){
  try{await navigator.clipboard.writeText(text);return true;}catch(_){return false;}
}
$('bSave').addEventListener('click',async()=>{
  const data=snapshot(),d=new Date(),p=n=>String(n).padStart(2,'0');
  const name=`ladder-${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  let dl=null;
  try{dl=window.claude&&window.claude.use?await window.claude.use('downloads'):null;}catch(_){}
  if(dl){
    try{await dl.save({filename:name,data});setSaveState('파일로 저장함 · '+hhmm());}
    catch(err){setSaveState(err&&err.code==='declined'?'파일 저장을 취소했습니다.':'파일 저장에 실패했습니다. 잠시 후 다시 시도하세요.');}
  }else{
    const ok=await copyText(data);
    setSaveState(ok?'파일 저장을 쓸 수 없어 프로그램 내용을 클립보드에 복사했습니다.':'파일 저장을 쓸 수 없습니다. 브라우저 자동 저장만 사용됩니다.');
  }
});
$('bOpen').addEventListener('click',()=>$('fOpen').click());
$('fOpen').addEventListener('change',e=>{
  const f=e.target.files&&e.target.files[0];e.target.value='';
  if(!f)return;
  if(f.size>2000000){setSaveState('파일이 너무 큽니다.');return;}
  const rd=new FileReader();
  rd.onload=()=>{
    let p=null;
    try{p=validateProgram(JSON.parse(String(rd.result)));}catch(_){}
    if(!p){setSaveState('이 도구에서 저장한 .json 파일이 아니거나 내용을 읽을 수 없습니다.');return;}
    askReplace(f.name,p);
  };
  rd.onerror=()=>setSaveState('파일을 읽지 못했습니다.');
  rd.readAsText(f);
});
$('bCopyIL').addEventListener('click',async()=>{
  const b=$('bCopyIL'),ok=await copyText(ilText());
  if(!ok){const r=document.createRange();r.selectNodeContents($('il'));const s=getSelection();s.removeAllRanges();s.addRange(r);}
  b.textContent=ok?'복사됨':'선택됨, 직접 복사하세요';
  setTimeout(()=>{b.textContent='리스트 복사';},1800);
});

/* ---------- ladder events ---------- */
const newRung=()=>({note:'',cols:[[{t:'NO',a:'X0'}]],outs:[{t:'OUT',a:'Y20',p:0}]});
$('rungs').addEventListener('click',e=>{
  const cell=e.target.closest('.cell');
  if(cell){
    ST.sel=selFromCell(cell);
    setEdit(false);$('cmd').value='';
    applySel();return;
  }
  const b=e.target.closest('[data-act]');if(!b||b.disabled)return;
  const ri=+b.dataset.r,r=prog.rungs[ri],act=b.dataset.act;
  if(act==='note'){ST.sel={k:'o',r:ri,oi:0};applySel();openDlg('note');return;}
  if(act==='del'){prog.rungs.splice(ri,1);ST.sel=null;}
  else if(act==='up'&&ri>0){[prog.rungs[ri-1],prog.rungs[ri]]=[prog.rungs[ri],prog.rungs[ri-1]];ST.sel=null;}
  else if(act==='down'&&ri<prog.rungs.length-1){[prog.rungs[ri+1],prog.rungs[ri]]=[prog.rungs[ri],prog.rungs[ri+1]];ST.sel=null;}
  commit();
});
$('rungs').addEventListener('dblclick',e=>{
  const cell=e.target.closest('.cell');if(!cell)return;
  ST.sel=selFromCell(cell);
  applySel();openDlg('edit');
});
$('rungs').addEventListener('input',e=>{
  const n=e.target.closest('.note');if(!n)return;
  const r=prog.rungs[+n.dataset.r];if(r){r.note=n.value;save();}
});
$('bAddRung').addEventListener('click',()=>addRung(prog.rungs.length));
/* ---------- 되돌리기 / 다시 실행 ---------- */
const REPL=(key,v)=>key[0]==='_'?undefined:v;
let lastSnap='',undoS=[],redoS=[],restoring=false;
function ser(){return JSON.stringify({rungs:prog.rungs,tags:prog.tags},REPL);}
function updateUndoBtns(){$('bUndo').disabled=!undoS.length;$('bRedo').disabled=!redoS.length;}
function record(){
  if(restoring)return;
  const s=ser();
  if(s!==lastSnap){
    if(lastSnap){undoS.push(lastSnap);if(undoS.length>100)undoS.shift();}
    redoS=[];lastSnap=s;
  }
  updateUndoBtns();
}
function restore(s){
  let o;try{o=JSON.parse(s);}catch(_){return;}
  const p=validateProgram({rungs:o.rungs,tags:o.tags,xmode:prog.xmode,scn:prog.scn});
  if(!p)return;
  prog=p;lastSnap=s;restoring=true;
  try{commit(true);}finally{restoring=false;}
  updateUndoBtns();
}
function undo(){
  if(!undoS.length)return say('되돌릴 작업이 없습니다.',true);
  redoS.push(lastSnap);restore(undoS.pop());say('되돌렸습니다.');
}
function redo(){
  if(!redoS.length)return say('다시 실행할 작업이 없습니다.',true);
  undoS.push(lastSnap);restore(redoS.pop());say('다시 실행했습니다.');
}
$('bUndo').addEventListener('click',undo);
$('bRedo').addEventListener('click',redo);

/* ---------- 입력 모달 (GX Works2식 명령어 입력) ---------- */
const dlg=$('dlg'),cmd=$('cmd');
let cmdHist=[],cmdPos=-1,dlgMode='add';
function setEdit(on){ST.edit=!!on;}
function say(msg,isErr){
  const el=dlg.open?$('dlgMsg'):$('cmdStat');
  el.textContent=msg;el.classList.toggle('err',!!isErr);
  return false;
}
function where(){
  const s=ST.sel;if(!s)return '';
  const r=prog.rungs[s.r];if(!r)return '';
  if(s.k==='o')return `행 ${s.r+1} · 출력${(r.outs||[]).length>1?' '+((s.oi||0)+1):''}`;
  if(s.k==='b')return `행 ${s.r+1} · 병렬 가지 ${s.bi+1}의 ${s.ki+1}번째 접점`;
  return `행 ${s.r+1} · ${s.ci+1}번째 접점${r.cols[s.ci].length>1?' · 병렬 '+(s.ki+1):''}`;
}
function updateCmdHint(){
  const el=$('cmdStat');
  el.classList.remove('err');
  const w=where();
  el.textContent=w?`현재 위치: ${w} — Enter 수정 · 영문자/기호 입력 · ⌘/Ctrl+Enter 행 추가 · ⌘/Ctrl+Z 되돌리기`:'접점이나 코일을 선택하거나, ⌘/Ctrl+Enter로 행을 추가하세요.';
}
function cellText(s){
  const r=prog.rungs[s.r];
  if(s.k==='o'){
    const o=(r.outs||[])[s.oi||0];if(!o)return '';
    if(o.t==='TON'||o.t==='CTU')return `OUT ${o.a} ${o.pr||'K'+o.p}`;
    if(FUNC_OUTPUT_SPEC[o.t])return `${o.t} ${(o.args||[]).join(' ')}`;
    return `${o.t} ${o.a}`;
  }
  if(s.k==='b'){
    const b=r.br[s.bi],c=b.cs[s.ki];
    const op=b.cs.length===1?orOp(c):s.ki===0?ldOp(c):andOp(c);
    return op+' '+contactArg(c);
  }
  const c=r.cols[s.ci][s.ki];
  let op;
  if(s.ci===0||r.cols[s.ci].length>1)op=s.ki===0?ldOp(c):orOp(c);
  else op=andOp(c);
  return op+' '+contactArg(c);
}
function focusSelCell(){
  const el=document.querySelector('#rungs .cell.sel');
  if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'nearest',inline:'nearest'});}
}
function configDlg(mode,init){
  dlgMode=mode;setEdit(mode==='edit');
  const s=ST.sel,w=where();
  const badge=$('dlgBadge');
  badge.textContent=mode==='edit'?'수정':mode==='note'?'설명':'추가';
  badge.classList.toggle('edit',mode!=='add');
  $('dlgOk').textContent=mode==='add'?'입력':'적용';
  cmd.classList.toggle('plain',mode==='note');
  $('dlgRef').hidden=mode==='note';
  if(mode==='note'){
    $('dlgTitle').textContent=`행 ${s.r+1} 설명`;
    cmd.placeholder='이 행이 하는 일을 적어 두세요';
    cmd.maxLength=60;
    cmd.value=prog.rungs[s.r].note;
    $('dlgHint').textContent='Enter로 적용합니다. 설명은 명령어 리스트에도 표시됩니다.';
  }else{
    $('dlgTitle').textContent=(mode==='edit'?'수정':'명령어 입력')+(w?' · '+w:'');
    cmd.placeholder='예) LD X0, LD>= T0 K20, BCD D0 K2Y20';
    cmd.removeAttribute('maxlength');
    cmd.value=mode==='edit'?cellText(s):(init||'');
    $('dlgHint').textContent=mode==='edit'?'Enter로 적용하면 창이 닫힙니다.':'Enter로 입력하면 창이 열린 채 다음 명령어를 받습니다. 명령어는 영문 입력 상태에서 입력하세요.';
  }
}
function openDlg(mode,init){
  if(mode!=='add'&&!ST.sel)return say('먼저 접점이나 코일을 선택하세요.',true);
  configDlg(mode,init);
  $('dlgMsg').textContent='';$('dlgMsg').classList.remove('err');
  if(!dlg.open)dlg.showModal();
  cmd.focus();
  if(mode==='add')cmd.setSelectionRange(cmd.value.length,cmd.value.length);else cmd.select();
}
function execCmd(text){
  const c=parseSingleCommand(text);
  if(c.err)return say(c.err,true);
  if(!prog.rungs.length){
    prog.rungs.push({note:'',cols:[],br:[],outs:[]});ST.sel={k:'o',r:0,oi:0};
  }
  let s=ST.sel;
  if(!s){s={k:'o',r:prog.rungs.length-1,oi:0};ST.sel=s;}
  const r=prog.rungs[s.r];
  r.br=r.br||[];
  r.outs=r.outs||[];
  const edit=ST.edit;
  let msg='';
  if(c.kind==='block'){
    if(c.op!=='ORB')return say('단일 입력 창에서는 ORB만 지원합니다. ANB는 “리스트로 작성”에서 사용할 수 있습니다.',true);
    if(edit)return say('ORB는 새로 입력할 때만 쓸 수 있습니다.',true);
    if(s.k!=='b')return say('ORB는 LD로 시작한 병렬 가지 뒤에서 입력합니다. 예: LD X0 → AND X1 → LD X2 → AND X3 → ORB → OUT Y20',true);
    ST.sel={k:'o',r:s.r,oi:0};
    msg='ORB: 병렬 가지를 합쳤습니다. 이어서 AND 계열 또는 출력을 입력하세요.';
  }else if(c.kind==='o'){
    if(edit){
      if(s.k!=='o')return say('접점 위치에서는 LD/AND/OR 계열로 수정합니다. 출력을 바꾸려면 출력 칸을 선택하세요.',true);
      const oi=s.oi||0;
      if(r.outs.length)r.outs[oi]=c.output;
      else r.outs.push(c.output);
      ST.sel={k:'o',r:s.r,oi:Math.min(oi,r.outs.length-1)};
      msg=`행 ${s.r+1} 출력을 ${cellText(ST.sel)}(으)로 수정했습니다.`+(c.usedDefaultPreset?` 설정값은 기본 K${c.output.p}입니다.`:'');
    }else{
      if(r.outs.length>=MAX_PARALLEL_OUTS)return say(`출력은 한 행에 최대 ${MAX_PARALLEL_OUTS}개까지 병렬로 넣을 수 있습니다.`,true);
      const at=s.k==='o'&&r.outs.length?Math.min((s.oi||0)+1,r.outs.length):r.outs.length;
      r.outs.splice(at,0,c.output);
      ST.sel={k:'o',r:s.r,oi:at};
      msg=(r.outs.length>1?`행 ${s.r+1}에 출력 ${cellText(ST.sel)}을(를) 병렬로 추가했습니다.`:`행 ${s.r+1} 출력을 ${cellText(ST.sel)}(으)로 설정했습니다.`)+(c.usedDefaultPreset?` 설정값은 기본 K${c.output.p}입니다.`:'');
    }
  }else{
    const ct=c.contact,op=c.op,label=op+' '+contactArg(ct),last=r.cols.length-1;
    const role=c.role==='AUTO'?(r.cols.length?'AND':'LD'):c.role;
    if(edit){
      if(s.k==='c')r.cols[s.ci][s.ki]=ct;
      else if(s.k==='b')r.br[s.bi].cs[s.ki]=ct;
      else return say('출력 칸에서는 출력/응용 명령어(OUT/MOV/BCD/+/- 등)로 수정합니다.',true);
      msg=`행 ${s.r+1} 접점을 ${label}(으)로 수정했습니다.`;
    }else if(role==='LD'){
      if(!r.cols.length){r.cols.push([ct]);ST.sel={k:'c',r:s.r,ci:0,ki:0};msg=`행 ${s.r+1}에 ${label}를 추가했습니다.`;}
      else{
        if(r.br.length>=4)return say('병렬 가지는 한 행에 4개까지 만들 수 있습니다.',true);
        r.br.push({to:last,cs:[ct]});ST.sel={k:'b',r:s.r,bi:r.br.length-1,ki:0};
        msg=`${label}로 병렬 가지를 시작했습니다. AND 계열로 이어 붙이고 ORB로 합치세요.`;
      }
    }else if(role==='AND'){
      if(!r.cols.length)return say(`${op} 앞에 LD 계열로 첫 접점을 먼저 입력하세요.`,true);
      if(s.k==='b'){
        const b=r.br[s.bi];
        if(b.cs.length>=6)return say('병렬 가지 안의 직렬 접점은 6개까지 넣을 수 있습니다.',true);
        b.cs.splice(s.ki+1,0,ct);ST.sel={k:'b',r:s.r,bi:s.bi,ki:s.ki+1};
        msg=`${label}를 병렬 가지 안에 직렬로 추가했습니다. 끝나면 ORB를 입력하세요.`;
      }else{
        if(r.cols.length>=6)return say('직렬 접점은 한 행에 6개까지 넣을 수 있습니다.',true);
        const at=s.k==='c'?s.ci+1:r.cols.length;
        r.cols.splice(at,0,[ct]);
        r.br.forEach(b=>{if(b.to>=at)b.to++;});
        ST.sel={k:'c',r:s.r,ci:at,ki:0};
        msg=`${label}를 직렬로 추가했습니다.`;
      }
    }else{
      if(!r.cols.length)return say(`${op} 앞에 LD 계열로 첫 접점을 먼저 입력하세요.`,true);
      if(s.k==='b')return say('병렬 가지 안에서는 OR을 쓸 수 없습니다. 먼저 ORB로 가지를 합치세요.',true);
      const wholeRow=last>=1&&(s.k==='o'||s.ci===last);
      if(wholeRow){
        if(r.br.length>=4)return say('병렬 가지는 한 행에 4개까지 만들 수 있습니다.',true);
        r.br.push({to:last,cs:[ct]});ST.sel={k:'o',r:s.r,oi:0};
        msg=`${label}를 지금까지의 접점 전체와 병렬로 추가했습니다.`;
      }else{
        const ci=s.k==='c'?s.ci:last;
        const col=r.cols[ci];
        if(col.length>=4)return say('병렬 접점은 한 칸에 4개까지 넣을 수 있습니다.',true);
        const at=s.k==='c'?s.ki+1:col.length;
        col.splice(at,0,ct);ST.sel={k:'c',r:s.r,ci,ki:at};
        msg=`${label}를 병렬로 추가했습니다.`;
      }
    }
  }
  if(cmdHist[cmdHist.length-1]!==text.trim())cmdHist.push(text.trim());
  if(cmdHist.length>50)cmdHist.shift();
  cmdPos=-1;
  setEdit(false);
  commit();
  say(msg);
  return true;
}
function addRung(at){
  if(prog.rungs.length>=MAXR)return say(`행은 최대 ${MAXR}개까지 만들 수 있습니다.`,true);
  prog.rungs.splice(at,0,{note:'',cols:[],br:[],outs:[]});
  ST.sel={k:'o',r:at,oi:0};
  commit();
  if(dlg.open&&dlgMode!=='note'){configDlg('add');cmd.focus();}
  else openDlg('add');
  say(`행 ${at+1}을 추가했습니다. LD X0 처럼 입력하세요.`);
  const el=document.querySelector('#rungs .cell.sel');if(el)el.scrollIntoView({block:'nearest'});
}
function deleteSel(){
  const s=ST.sel;if(!s)return;
  const r=prog.rungs[s.r];if(!r)return;
  r.br=r.br||[];
  r.outs=r.outs||[];
  if(s.k==='o'){
    const oi=s.oi||0;
    if(r.outs.length)r.outs.splice(oi,1);
    ST.sel={k:'o',r:s.r,oi:Math.max(0,Math.min(oi,r.outs.length-1))};
  }else if(s.k==='b'){
    const b=r.br[s.bi];
    if(b){
      b.cs.splice(s.ki,1);
      if(!b.cs.length){
        r.br.splice(s.bi,1);
        ST.sel=r.cols.length?{k:'c',r:s.r,ci:Math.min(b.to,r.cols.length-1),ki:0}:{k:'o',r:s.r,oi:0};
      }else ST.sel={k:'b',r:s.r,bi:s.bi,ki:Math.min(s.ki,b.cs.length-1)};
    }
  }else{
    const col=r.cols[s.ci];col.splice(s.ki,1);
    if(!col.length){r.cols.splice(s.ci,1);r.br.forEach(b=>{if(b.to>=s.ci)b.to--;});}
    if(r.cols.length){const ci=Math.min(s.ci,r.cols.length-1);ST.sel={k:'c',r:s.r,ci,ki:0};}
    else ST.sel={k:'o',r:s.r,oi:0};
  }
  setEdit(false);commit();say('삭제했습니다. 되돌리려면 ⌘/Ctrl+Z.');focusSelCell();
}
function deleteRung(){
  const s=ST.sel;if(!s)return;
  prog.rungs.splice(s.r,1);
  ST.sel=prog.rungs.length?{k:'o',r:Math.min(s.r,prog.rungs.length-1),oi:0}:null;
  setEdit(false);commit();say(`행 ${s.r+1}을 삭제했습니다. 되돌리려면 ⌘/Ctrl+Z.`);focusSelCell();
}
function moveCursor(dir){
  let s=ST.sel;
  if(!s){if(!prog.rungs.length)return;s={k:'o',r:0,oi:0};}
  const R=prog.rungs;let n=null;
  const first=i=>R[i].cols.length?{k:'c',r:i,ci:0,ki:0}:{k:'o',r:i,oi:0};
  const brs=(R[s.r].br||[]);
  const outs=(R[s.r].outs||[]);
  if(s.k==='b'){
    const b=brs[s.bi];
    if(!b)return;
    if(dir==='right')n=s.ki<b.cs.length-1?{k:'b',r:s.r,bi:s.bi,ki:s.ki+1}:{k:'o',r:s.r,oi:0};
    else if(dir==='left')n=s.ki>0?{k:'b',r:s.r,bi:s.bi,ki:s.ki-1}:null;
    else if(dir==='up')n=s.bi>0?{k:'b',r:s.r,bi:s.bi-1,ki:Math.min(s.ki,brs[s.bi-1].cs.length-1)}:{k:'c',r:s.r,ci:Math.min(s.ki,R[s.r].cols.length-1),ki:0};
    else if(dir==='down')n=s.bi<brs.length-1?{k:'b',r:s.r,bi:s.bi+1,ki:Math.min(s.ki,brs[s.bi+1].cs.length-1)}:(s.r<R.length-1?first(s.r+1):null);
  }else if(dir==='right'){
    if(s.k==='c')n=s.ci<R[s.r].cols.length-1?{k:'c',r:s.r,ci:s.ci+1,ki:Math.min(s.ki,R[s.r].cols[s.ci+1].length-1)}:{k:'o',r:s.r,oi:0};
  }else if(dir==='left'){
    if(s.k==='o'&&R[s.r].cols.length){const ci=R[s.r].cols.length-1;n={k:'c',r:s.r,ci,ki:0};}
    else if(s.k==='c'&&s.ci>0)n={k:'c',r:s.r,ci:s.ci-1,ki:Math.min(s.ki,R[s.r].cols[s.ci-1].length-1)};
  }else if(dir==='down'){
    if(s.k==='o'&&(s.oi||0)<outs.length-1)n={k:'o',r:s.r,oi:(s.oi||0)+1};
    else if(s.k==='c'&&s.ki<R[s.r].cols[s.ci].length-1)n={k:'c',r:s.r,ci:s.ci,ki:s.ki+1};
    else if(s.k==='c'&&brs.length)n={k:'b',r:s.r,bi:0,ki:Math.min(s.ci,brs[0].cs.length-1)};
    else if(s.r<R.length-1)n=s.k==='o'?{k:'o',r:s.r+1,oi:0}:first(s.r+1);
  }else if(dir==='up'){
    if(s.k==='o'&&(s.oi||0)>0)n={k:'o',r:s.r,oi:(s.oi||0)-1};
    else if(s.k==='c'&&s.ki>0)n={k:'c',r:s.r,ci:s.ci,ki:s.ki-1};
    else if(s.r>0)n=s.k==='o'?{k:'o',r:s.r-1,oi:Math.max(0,(R[s.r-1].outs||[]).length-1)}:first(s.r-1);
  }
  if(!n)return;
  ST.sel=n;applySel();focusSelCell();
}

$('dlgForm').addEventListener('submit',e=>{
  e.preventDefault();
  if(dlgMode==='note'){
    const s=ST.sel;
    if(s&&prog.rungs[s.r]){prog.rungs[s.r].note=cmd.value.trim().slice(0,60);commit(false);}
    dlg.close();return;
  }
  const ok=execCmd(cmd.value);
  if(!ok)return;
  if(dlgMode==='edit'){dlg.close();return;}
  cmd.value='';
  const w=where();
  $('dlgTitle').textContent='명령어 입력'+(w?' · '+w:'');
  cmd.focus();
});
$('dlgCancel').addEventListener('click',()=>dlg.close());
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close();});
dlg.addEventListener('close',()=>{
  setEdit(false);cmd.value='';updateCmdHint();
  if(ST.sel)focusSelCell();
});
cmd.addEventListener('keydown',e=>{
  const mod=e.metaKey||e.ctrlKey,cmdMode=dlgMode!=='note';
  if(e.isComposing||e.key==='Process')return;
  if(cmdMode&&mod&&e.code==='KeyZ'&&!cmd.value.trim()){e.preventDefault();if(e.shiftKey)redo();else undo();return;}
  if(cmdMode&&mod&&e.code==='KeyY'){e.preventDefault();redo();return;}
  if(cmdMode&&(e.key==='ArrowUp'||e.key==='ArrowDown')&&!mod&&!e.altKey&&!e.shiftKey&&cmdHist.length){
    e.preventDefault();
    if(e.key==='ArrowUp')cmdPos=cmdPos<0?cmdHist.length-1:Math.max(0,cmdPos-1);
    else cmdPos=cmdPos<0?-1:(cmdPos+1>=cmdHist.length?-1:cmdPos+1);
    cmd.value=cmdPos<0?'':cmdHist[cmdPos];
  }
});
$('bInput').addEventListener('click',()=>openDlg('add'));
$('bEditSel').addEventListener('click',()=>openDlg('edit'));
$('bDelSel').addEventListener('click',()=>{if(ST.sel)deleteSel();else say('먼저 삭제할 접점이나 코일을 선택하세요.',true);});
document.addEventListener('keydown',e=>{
  const mod=e.metaKey||e.ctrlKey,t=e.target,tag=t&&t.tagName;
  const typing=tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA';
  if(mod&&e.key==='Enter'){
    e.preventDefault();
    if(ilDlg.open){$('ilForm').requestSubmit();return;}
    if(dlg.open&&dlgMode==='note')return;
    addRung(ST.sel?ST.sel.r+1:prog.rungs.length);
    return;
  }
  if(typing)return;
  if(mod&&e.code==='KeyZ'){e.preventDefault();if(e.shiftKey)redo();else undo();return;}
  if(mod&&e.code==='KeyY'){e.preventDefault();redo();return;}
  if(dlg.open||ilDlg.open)return;
  if(mod&&(e.key==='Backspace'||e.key==='Delete')){e.preventDefault();deleteRung();return;}
  if(mod||e.altKey)return;
  const onCell=t&&t.classList&&t.classList.contains('cell');
  if(onCell){
    const dir={ArrowRight:'right',ArrowLeft:'left',ArrowDown:'down',ArrowUp:'up'}[e.key];
    if(dir){e.preventDefault();moveCursor(dir);return;}
    if(e.key==='Enter'&&ST.sel){e.preventDefault();openDlg('edit');return;}
    if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();deleteSel();return;}
  }
  if((t===document.body||onCell)&&(/^Key[A-Z]$/.test(e.code)&&!e.shiftKey||['<','>','=','+','-','*','/'].includes(e.key))){
    e.preventDefault();
    openDlg('add',/^Key[A-Z]$/.test(e.code)?e.code.slice(3):e.key);
  }
});

/* ---------- 명령어 리스트로 래더 작성 모달 ---------- */
const ilDlg=$('ilDialog'),ilInput=$('ilInput'),ilMsg=$('ilMsg');
function openILDlg(){
  ilMsg.textContent='';ilMsg.classList.remove('err');
  if(!ilInput.value.trim()&&prog.rungs.length)ilInput.value=ilText();
  if(!ilDlg.open)ilDlg.showModal();
  ilInput.focus();
}
$('bImportIL').addEventListener('click',openILDlg);
$('bImportILTop').addEventListener('click',openILDlg);
$('bLoadCurIL').addEventListener('click',()=>{
  ilInput.value=ilText();
  ilMsg.textContent='현재 래더의 명령어 리스트를 불러왔습니다.';
  ilMsg.classList.remove('err');
  ilInput.focus();
});
$('ilCancel').addEventListener('click',()=>ilDlg.close());
ilDlg.addEventListener('click',e=>{if(e.target===ilDlg)ilDlg.close();});
$('ilForm').addEventListener('submit',e=>{
  e.preventDefault();
  const parsed=parseInstructionList(ilInput.value);
  if(parsed.error){
    ilMsg.textContent=parsed.error;
    ilMsg.classList.add('err');
    return;
  }
  const validated=validateProgram({rungs:parsed.rungs,tags:prog.tags,xmode:prog.xmode,scn:prog.scn});
  if(!validated){
    ilMsg.textContent='래더 구조 검증에 실패했습니다. 명령어를 다시 확인해 주세요.';
    ilMsg.classList.add('err');
    return;
  }
  prog=validated;
  ST.sel=prog.rungs.length?{k:'o',r:0,oi:0}:null;
  setEdit(false);
  commit(true);
  ilDlg.close();
  say(`명령어 리스트로 ${prog.rungs.length}개 행의 래더를 작성했습니다. 되돌리려면 ⌘/Ctrl+Z.`);
});

/* ---------- header controls ---------- */
function setRun(run){
  ST.run=run;
  $('bRun').setAttribute('aria-pressed',run?'true':'false');
  $('bStop').setAttribute('aria-pressed',run?'false':'true');
  $('bStep').disabled=run;
  if(!run){
    for(const addr of groupAddresses('Y'))ST.bits[addr]=false;
    ST.live=false;
  }
  last=performance.now();
  refresh();
}
$('bRun').addEventListener('click',()=>setRun(true));
$('bStop').addEventListener('click',()=>setRun(false));
$('bStep').addEventListener('click',()=>{if(!ST.run){runScan(100);refresh();}});
$('bReset').addEventListener('click',()=>{
  ST.hold.fill(false);runtimeReset(false);ST.scans=0;
  if(!ST.run){for(const addr of groupAddresses('Y'))ST.bits[addr]=false;}
  refresh();
});
(function(){
  const sel=$('exSel');
  sel.innerHTML='<option value="">예제 불러오기…</option>'+Object.keys(EXAMPLES).map(id=>`<option value="${id}">${esc(EXAMPLES[id].name)}</option>`).join('');
  sel.addEventListener('change',()=>{
    const id=sel.value;sel.value='';
    if(id&&EXAMPLES[id])askReplace(EXAMPLES[id].name,cloneEx(id));
  });
})();

/* ---------- main loop ---------- */
let last=performance.now();
setInterval(()=>{
  const now=performance.now(),dt=Math.min(now-last,250);last=now;
  if(!ST.run)return;
  runScan(dt);refresh();
},50);

/* ---------- init ---------- */
prog=loadSaved()||cloneEx('selfhold');
runtimeReset(false);
commit(false);
})();
