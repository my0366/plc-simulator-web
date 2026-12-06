import type {Contact, Program, RuntimeState} from './model';
import {expandOperandSignals, isValidBit3Dest} from './model';

type ChartResult={durationMs:number;times:number[];signals:string[];values:boolean[][]};
type Dependencies={
  getProgram:()=>Program;
  getSignals:()=>string[];
  setSignals:(signals:string[])=>void;
  state:RuntimeState;
  runScan:(dt:number,dry?:boolean)=>void;
  runtimeReset:(keepX:boolean)=>void;
  snapshot:()=>()=>void;
  save:()=>void;
};

type Layout={
  left:number;
  right:number;
  top:number;
  bottom:number;
  rowHeight:number;
  gap:number;
  plotWidth:number;
  width:number;
  height:number;
  xCount:number;
  cellCount:number;
  durationSec:number;
  stepMs:number;
  signals:string[];
};

const $=(id:string):any=>document.getElementById(id);

function formatSec(ms:number):string{
  const sec=ms/1000;
  return Number(sec.toFixed(1))+'s';
}

export function createTimeChart({getProgram,getSignals,setSignals,state,runScan,runtimeReset,snapshot,save}:Dependencies){
  let chartResult:ChartResult|null=null;
  let chartDirty=true;
  let layout:Layout|null=null;
  let hoverTimeMs:number|null=null;
  let dragging:{addr:string;val:'0'|'1';lastCell:number}|null=null;

  const stepEl=$('chartStep') as HTMLSelectElement;
  const durEl=$('chartDur') as HTMLSelectElement;
  const showInternalEl=$('showInternal') as HTMLInputElement;
  const canvas=$('cv') as HTMLCanvasElement;
  const dialog=$('chartDialog') as HTMLDialogElement;

  function getStepMs():number{
    const val=Number(stepEl?.value)||500;
    return val===1000?1000:500;
  }

  function getDurationSec():number{
    const val=Number(durEl?.value)||20;
    return Math.min(30,Math.max(5,val));
  }

  function getCellCount():number{
    return Math.max(1,Math.round((getDurationSec()*1000)/getStepMs()));
  }

  function syncControlsFromProgram():void{
    const scn=getProgram().scn;
    if(stepEl&&(scn.step===500||scn.step===1000))stepEl.value=String(scn.step);
  }

  function buildSignals():void{
    const signals=new Set<string>();
    const addContact=(c:Contact)=>{
      if(c.t==='CMP'){
        if(c.s1)expandOperandSignals(c.s1).forEach(s=>signals.add(s));
        if(c.s2)expandOperandSignals(c.s2).forEach(s=>signals.add(s));
      }else if(c.a){
        signals.add(c.a);
      }
    };
    getProgram().rungs.forEach(rung=>{
      rung.cols.forEach(column=>column.forEach(addContact));
      (rung.br||[]).forEach(branch=>branch.cs.forEach(addContact));
      if(rung.out){
        if(rung.out.args){
          rung.out.args.forEach(arg=>{
            expandOperandSignals(arg).forEach(s=>signals.add(s));
          });
          if((rung.out.t==='CMP'||rung.out.t==='CMPP'||rung.out.t==='ZCP'||rung.out.t==='ZCPP')&&isValidBit3Dest(rung.out.a)){
            const g=rung.out.a[0],n=Number(rung.out.a.slice(1));
            signals.add(g+n);signals.add(g+(n+1));signals.add(g+(n+2));
          }
        }else if(rung.out.a&&rung.out.a[0]!=='D'){
          signals.add(rung.out.a);
        }
      }
    });
    const order='XYMTC';
    setSignals([...signals].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0])||Number(a.slice(1))-Number(b.slice(1))));
  }

  function visibleSignals():string[]{
    const all=getSignals();
    if(showInternalEl?.checked)return all;
    return all.filter(addr=>addr[0]==='X'||addr[0]==='Y');
  }

  function getWave(addr:string,cellCount:number):string{
    const raw=getProgram().scn.X[addr]||'';
    if(raw.length>=cellCount)return raw.slice(0,cellCount);
    return raw.padEnd(cellCount,'0');
  }

  function setWaveRange(addr:string,fromCell:number,toCell:number,val:'0'|'1'):boolean{
    const cellCount=getCellCount();
    const chars=getWave(addr,cellCount).split('');
    const start=Math.max(0,Math.min(fromCell,toCell));
    const end=Math.min(cellCount-1,Math.max(fromCell,toCell));
    let changed=false;
    for(let i=start;i<=end;i++){
      if(chars[i]!==val){chars[i]=val;changed=true;}
    }
    if(changed){
      getProgram().scn.X[addr]=chars.join('');
      save();
    }
    return changed;
  }

  function simulate():void{
    const signals=visibleSignals();
    if(!signals.length){chartResult=null;return;}
    const durationSec=getDurationSec();
    const durationMs=durationSec*1000;
    const stepMs=getStepMs();
    const cellCount=getCellCount();
    const scanStep=50;
    const xAddresses=getSignals().filter(addr=>addr[0]==='X');
    const waves:Record<string,string>={};
    for(const addr of xAddresses)waves[addr]=getWave(addr,cellCount);

    const restore=snapshot();
    const times:number[]=[];
    const values:boolean[][]=[];
    try{
      runtimeReset(false);
      state.scans=0;
      state.t=0;
      const setInputs=(cellIdx:number):boolean=>{
        let changed=false;
        for(const addr of xAddresses){
          const idx=Number(addr.slice(1));
          const next=waves[addr][cellIdx]==='1';
          if(state.X[idx]!==next){state.X[idx]=next;changed=true;}
        }
        return changed;
      };
      setInputs(0);
      runScan(0,true);
      times.push(0);
      values.push(signals.map(addr=>addr[0]==='X'?!!state.xs[Number(addr.slice(1))]:!!state.bits[addr]));

      for(let elapsed=scanStep;elapsed<=durationMs;elapsed+=scanStep){
        runScan(scanStep,true);
        if(elapsed<durationMs&&elapsed%stepMs===0){
          const cellIdx=Math.min(cellCount-1,Math.floor(elapsed/stepMs));
          if(setInputs(cellIdx))runScan(0,true);
        }
        times.push(elapsed);
        values.push(signals.map(addr=>addr[0]==='X'?!!state.xs[Number(addr.slice(1))]:!!state.bits[addr]));
      }
    }finally{
      restore();
    }
    chartResult={durationMs,times,signals,values};
  }

  function rowTopY(lay:Layout,rowIndex:number):number{
    const extra=lay.xCount>0&&rowIndex>=lay.xCount?lay.gap:0;
    return lay.top+rowIndex*lay.rowHeight+extra;
  }

  function updateHint():void{
    const hint=$('chartHint');
    if(!hint)return;
    if(!chartResult||!chartResult.signals.length){
      hint.textContent='래더에 X 접점과 Y 코일을 추가하면 타임차트에서 바로 비교할 수 있습니다.';
      return;
    }
    if(hoverTimeMs!==null){
      const idx=Math.max(0,Math.min(chartResult.times.length-1,Math.round(hoverTimeMs/50)));
      const tSec=(chartResult.times[idx]/1000).toFixed(2).replace(/\.?0+$/,'')||'0';
      const active=chartResult.signals.filter((_,sIdx)=>chartResult!.values[idx][sIdx]);
      hint.textContent=`시각 ${tSec}초 · ON 신호: ${active.length?active.join(', '):'없음'}`;
      return;
    }
    hint.textContent='파란색 X 행의 칸을 클릭하거나 드래그해서 ON 구간을 칠하세요. 아래 Y 출력과 유지시간이 즉시 계산됩니다.';
  }

  function drawChart():void{
    chartDirty=false;
    if(!chartResult)simulate();
    const signals=visibleSignals();
    const hasData=!!chartResult&&signals.length>0;
    $('chartEmpty').hidden=hasData;
    canvas.hidden=!hasData;
    updateHint();
    if(!hasData||!chartResult)return;

    const wrap=canvas.parentElement as HTMLElement;
    const dpr=window.devicePixelRatio||1;
    const durationSec=getDurationSec();
    const stepMs=getStepMs();
    const cellCount=getCellCount();
    const xCount=signals.filter(addr=>addr[0]==='X').length;
    const gap=xCount>0&&xCount<signals.length?12:0;

    const left=132,right=24,top=30,bottom=30,rowHeight=46;
    const available=Math.max(320,(wrap.clientWidth||900)-28);
    const plotWidth=Math.max(cellCount*24,available-left-right);
    const width=left+plotWidth+right;
    const height=top+signals.length*rowHeight+gap+bottom;

    layout={left,right,top,bottom,rowHeight,gap,plotWidth,width,height,xCount,cellCount,durationSec,stepMs,signals};

    if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){
      canvas.width=Math.round(width*dpr);
      canvas.height=Math.round(height*dpr);
      canvas.style.width=width+'px';
      canvas.style.height=height+'px';
    }
    canvas.style.touchAction='none';

    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);

    const style=getComputedStyle(document.documentElement);
    const tok=(name:string)=>style.getPropertyValue(name).trim();
    const line=tok('--line'),ink=tok('--ink'),secondary=tok('--ink-2'),muted=tok('--panel-2');
    const colors:Record<string,string>={X:tok('--in'),Y:tok('--live'),M:tok('--warn'),T:tok('--warn'),C:tok('--warn')};
    const mono=tok('--mono'),sans=tok('--sans');
    const xAtMs=(ms:number)=>left+plotWidth*(ms/chartResult!.durationMs);
    const cellWidth=plotWidth/cellCount;
    const plotBottom=top+signals.length*rowHeight+gap;

    // Subtle editable background on X rows
    if(xCount>0){
      ctx.fillStyle=muted;
      ctx.globalAlpha=0.45;
      ctx.fillRect(left,top,plotWidth,xCount*rowHeight);
      ctx.globalAlpha=1;
    }

    // Sub-grid lines (stepMs) and 1-second grid lines
    ctx.font='500 11px '+mono;
    ctx.textAlign='center';
    ctx.textBaseline='alphabetic';
    for(let cell=0;cell<=cellCount;cell++){
      const ms=cell*stepMs;
      const isWholeSec=ms%1000===0;
      const x=Math.round(xAtMs(ms))+0.5;
      ctx.strokeStyle=line;
      ctx.globalAlpha=isWholeSec?0.9:0.35;
      ctx.lineWidth=1;
      ctx.beginPath();
      ctx.moveTo(x,top-6);
      ctx.lineTo(x,plotBottom);
      ctx.stroke();
      ctx.globalAlpha=1;
      if(isWholeSec){
        ctx.fillStyle=secondary;
        ctx.fillText(`${ms/1000}s`,x,plotBottom+18);
      }
    }

    // Divider between X inputs and outputs
    if(gap>0){
      const divY=top+xCount*rowHeight+gap/2;
      ctx.strokeStyle=line;
      ctx.lineWidth=1.5;
      ctx.setLineDash([4,4]);
      ctx.beginPath();
      ctx.moveTo(0,divY);
      ctx.lineTo(width,divY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const tags=getProgram().tags;

    signals.forEach((addr,rowIdx)=>{
      const y=rowTopY(layout!,rowIdx);
      const high=y+11;
      const low=y+rowHeight-9;
      const color=colors[addr[0]]||ink;

      // Row bottom border
      ctx.strokeStyle=line;
      ctx.lineWidth=1;
      ctx.beginPath();
      ctx.moveTo(0,y+rowHeight-0.5);
      ctx.lineTo(width,y+rowHeight-0.5);
      ctx.stroke();

      // Left label: address + tag
      ctx.textAlign='left';
      ctx.fillStyle=addr[0]==='X'?colors.X:ink;
      ctx.font='600 12px '+mono;
      ctx.fillText(addr,10,y+rowHeight/2+4);
      const tag=tags[addr];
      if(tag){
        ctx.fillStyle=secondary;
        ctx.font='400 11px '+sans;
        ctx.fillText(tag,48,y+rowHeight/2+4,left-54);
      }

      // Compute contiguous ON segments for shading & duration labels
      const runs:{startMs:number;endMs:number}[]=[];
      let runStart:number|null=null;
      const samples=chartResult!.values;
      const times=chartResult!.times;
      for(let i=0;i<samples.length;i++){
        const on=samples[i][rowIdx];
        if(on&&runStart===null)runStart=times[i];
        else if(!on&&runStart!==null){runs.push({startMs:runStart,endMs:times[i]});runStart=null;}
      }
      if(runStart!==null)runs.push({startMs:runStart,endMs:chartResult!.durationMs});

      // Shaded fill under ON blocks
      ctx.fillStyle=color;
      ctx.globalAlpha=addr[0]==='X'?0.18:0.15;
      for(const run of runs){
        const x1=xAtMs(run.startMs);
        const x2=Math.max(x1+2,xAtMs(run.endMs));
        ctx.fillRect(x1,high,x2-x1,low-high);
      }
      ctx.globalAlpha=1;

      // Crisp waveform stroke
      ctx.strokeStyle=color;
      ctx.lineWidth=2.5;
      ctx.lineJoin='round';
      ctx.beginPath();
      for(let i=0;i<samples.length;i++){
        const x=xAtMs(times[i]);
        const level=samples[i][rowIdx]?high:low;
        if(i===0)ctx.moveTo(x,level);
        else{
          const prev=samples[i-1][rowIdx];
          const prevY=prev?high:low;
          ctx.lineTo(x,prevY);
          if(prev!==samples[i][rowIdx])ctx.lineTo(x,level);
        }
      }
      ctx.stroke();

      // Duration labels on ON blocks
      ctx.textAlign='center';
      ctx.font='600 10px '+mono;
      for(const run of runs){
        const durMs=run.endMs-run.startMs;
        const x1=xAtMs(run.startMs);
        const x2=xAtMs(run.endMs);
        const midX=(x1+x2)/2;
        if(durMs<=50){
          ctx.fillStyle=color;
          ctx.fillText('↑',x1+2,high-2);
        }else{
          const label=formatSec(durMs);
          ctx.fillStyle=ink;
          if(x2-x1>=28)ctx.fillText(label,midX,(high+low)/2+3.5);
          else ctx.fillText(label,midX,high-2);
        }
      }

      // Subtle cell highlight ticks on X rows for easier clicking
      if(addr[0]==='X'){
        ctx.strokeStyle=colors.X;
        ctx.globalAlpha=0.14;
        ctx.lineWidth=1;
        for(let c=1;c<cellCount;c++){
          const cx=Math.round(left+c*cellWidth)+0.5;
          ctx.beginPath();
          ctx.moveTo(cx,y+4);
          ctx.lineTo(cx,y+rowHeight-4);
          ctx.stroke();
        }
        ctx.globalAlpha=1;
      }
    });

    // Hover crosshair
    if(hoverTimeMs!==null){
      const hx=Math.round(xAtMs(hoverTimeMs))+0.5;
      ctx.strokeStyle=ink;
      ctx.globalAlpha=0.45;
      ctx.lineWidth=1;
      ctx.setLineDash([3,3]);
      ctx.beginPath();
      ctx.moveTo(hx,top-6);
      ctx.lineTo(hx,plotBottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha=1;
    }
  }

  function pointerToHit(event:PointerEvent):{rowIdx:number;cellIdx:number;timeMs:number;inPlot:boolean}|null{
    if(!layout)return null;
    const rect=canvas.getBoundingClientRect();
    const px=event.clientX-rect.left;
    const py=event.clientY-rect.top;
    const inPlot=px>=layout.left&&px<=layout.left+layout.plotWidth;
    const relX=Math.max(0,Math.min(layout.plotWidth,px-layout.left));
    const cellIdx=Math.max(0,Math.min(layout.cellCount-1,Math.floor((relX/layout.plotWidth)*layout.cellCount)));
    const timeMs=Math.round((relX/layout.plotWidth)*(layout.durationSec*1000));
    let rowIdx=-1;
    for(let i=0;i<layout.signals.length;i++){
      const topY=rowTopY(layout,i);
      if(py>=topY&&py<topY+layout.rowHeight){rowIdx=i;break;}
    }
    return {rowIdx,cellIdx,timeMs,inPlot};
  }

  canvas.addEventListener('pointerdown',(event:PointerEvent)=>{
    const hit=pointerToHit(event);
    if(!hit||!layout||!hit.inPlot||hit.rowIdx<0||hit.rowIdx>=layout.xCount)return;
    event.preventDefault();
    const addr=layout.signals[hit.rowIdx];
    const current=getWave(addr,layout.cellCount)[hit.cellIdx]==='1';
    const nextVal:'0'|'1'=current?'0':'1';
    dragging={addr,val:nextVal,lastCell:hit.cellIdx};
    try{canvas.setPointerCapture(event.pointerId);}catch(_){}
    if(setWaveRange(addr,hit.cellIdx,hit.cellIdx,nextVal)){
      simulate();
      drawChart();
    }
  });

  canvas.addEventListener('pointermove',(event:PointerEvent)=>{
    const hit=pointerToHit(event);
    if(!hit||!layout){canvas.style.cursor='default';return;}
    const onXRow=hit.inPlot&&hit.rowIdx>=0&&hit.rowIdx<layout.xCount;
    canvas.style.cursor=dragging||onXRow?'pointer':'crosshair';
    hoverTimeMs=hit.inPlot?hit.timeMs:null;
    if(dragging){
      const changed=setWaveRange(dragging.addr,dragging.lastCell,hit.cellIdx,dragging.val);
      dragging.lastCell=hit.cellIdx;
      if(changed)simulate();
    }
    drawChart();
  });

  const endDrag=()=>{dragging=null;};
  canvas.addEventListener('pointerup',endDrag);
  canvas.addEventListener('pointercancel',endDrag);
  canvas.addEventListener('pointerleave',()=>{
    dragging=null;
    hoverTimeMs=null;
    drawChart();
  });

  function recomputeAndDraw():void{
    chartDirty=true;
    simulate();
    if(dialog.open)drawChart();
  }

  function drawIfDirty():void{
    if(chartDirty&&dialog.open)drawChart();
  }

  function programChanged():void{
    buildSignals();
    syncControlsFromProgram();
    chartResult=null;
    chartDirty=true;
    if(dialog.open){
      simulate();
      drawChart();
    }
  }

  stepEl?.addEventListener('change',()=>{
    getProgram().scn.step=getStepMs();
    save();
    recomputeAndDraw();
  });
  durEl?.addEventListener('change',recomputeAndDraw);
  showInternalEl?.addEventListener('change',recomputeAndDraw);
  $('bClearWave')?.addEventListener('click',()=>{
    const xMap=getProgram().scn.X;
    for(const key of Object.keys(xMap))xMap[key]='';
    save();
    recomputeAndDraw();
  });
  $('bChart').addEventListener('click',()=>{
    syncControlsFromProgram();
    simulate();
    if(!dialog.open)dialog.showModal();
    requestAnimationFrame(drawChart);
  });
  $('bChartClose').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',(event:MouseEvent)=>{if(event.target===dialog)dialog.close();});
  window.addEventListener('resize',()=>{if(dialog.open)drawChart();});
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{if(dialog.open)drawChart();});

  return {buildSignals,programChanged,drawChart,drawIfDirty};
}
