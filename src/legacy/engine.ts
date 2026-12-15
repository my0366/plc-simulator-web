import type {Contact, Program, Rung, RuntimeState} from './model';
import {FUNC_OUTPUT_SPEC, parseDigitBitDevice} from './model';

/** 7-segment bit patterns for 0..F (bit0=a, bit1=b, bit2=c, bit3=d, bit4=e, bit5=f, bit6=g). */
export const SEG_TABLE=[
  0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,
  0x7f,0x6f,0x77,0x7c,0x39,0x5e,0x79,0x71
] as const;

function toInt16(n:number):number{
  return ((n|0)<<16)>>16;
}

/** Runtime for one PLC scan cycle. UI code owns the program and state objects. */
export function createLadderEngine(getProgram:()=>Program,state:RuntimeState,getSignals:()=>string[]){
  let history:{t:number;n:number;b:boolean[]}[]=[];

  function read(address:string):boolean{
    if(address.startsWith('SM')){
      switch(address){
        case 'SM400':return true;
        case 'SM401':return false;
        case 'SM402':return state.scans===1;
        case 'SM403':return state.scans>1;
        case 'SM410':return Math.floor(state.t/50)%2===0;
        case 'SM411':return Math.floor(state.t/100)%2===0;
        case 'SM412':return Math.floor(state.t/500)%2===0;
        case 'SM413':return Math.floor(state.t/1000)%2===0;
        default:return false;
      }
    }
    const group=address[0],index=Number(address.slice(1));
    if(group==='X')return !!state.xs[index];
    return !!state.bits[address];
  }

  function readWord(operand:string):number{
    if(!operand)return 0;
    const kBit=parseDigitBitDevice(operand);
    if(kBit){
      let val=0;
      for(let i=0;i<kBit.bits;i++){
        if(read(kBit.group+(kBit.start+i)))val|=(1<<i);
      }
      return toInt16(val);
    }
    if(operand[0]==='K')return toInt16(Number(operand.slice(1))||0);
    if(operand[0]==='H')return toInt16(parseInt(operand.slice(1),16)||0);
    if(operand[0]==='D')return toInt16(state.regs[operand]||0);
    if(operand[0]==='T')return toInt16(Math.floor((state.acc[operand]||0)/100));
    if(operand[0]==='C')return toInt16(state.cnt[operand]||0);
    return 0;
  }

  function writeWord(operand:string,value:number):void{
    const v16=toInt16(value);
    const kBit=parseDigitBitDevice(operand);
    if(kBit){
      const raw=v16&0xffff;
      for(let i=0;i<kBit.bits;i++){
        state.bits[kBit.group+(kBit.start+i)]=Boolean((raw>>i)&1);
      }
      return;
    }
    if(operand[0]==='D'){
      state.regs[operand]=v16;
    }
  }

  function evalContact(contact:Contact):boolean{
    if(contact.t==='CMP'){
      const v1=readWord(contact.s1||'K0');
      const v2=readWord(contact.s2||'K0');
      switch(contact.op){
        case '=':return v1===v2;
        case '<>':return v1!==v2;
        case '>':return v1>v2;
        case '>=':return v1>=v2;
        case '<':return v1<v2;
        case '<=':return v1<=v2;
        default:return false;
      }
    }
    const value=read(contact.a);
    const prev=!!contact._prev;
    contact._prev=value;
    switch(contact.t){
      case 'NC':return !value;
      case 'P':return value&&!prev;
      case 'F':return !value&&prev;
      default:return value;
    }
  }

  function applyOutput(rung:Rung,dt:number):void{
    const outputs=rung.outs||[];
    const condition=!!rung._cond;
    const prev=!!rung._prev;
    for(const output of outputs){
      const address=output.a;
      const funcSpec=FUNC_OUTPUT_SPEC[output.t];
      if(funcSpec){
        const fire=funcSpec.pulse?(condition&&!prev):condition;
        if(!fire)continue;
        const args=output.args||[];
        const base=output.t.endsWith('P')&&output.t!=='CMP'&&output.t!=='ZCP'
          ?output.t.slice(0,-1)
          :(output.t==='CMPP'?'CMP':output.t==='ZCPP'?'ZCP':output.t);
        switch(base){
          case 'MOV':
            writeWord(args[1],readWord(args[0]));
            break;
          case 'BCD':{
            const v=readWord(args[0]);
            if(v>=0&&v<=9999){
              const bcd=((Math.floor(v/1000)%10)<<12)|((Math.floor(v/100)%10)<<8)|((Math.floor(v/10)%10)<<4)|(v%10);
              writeWord(args[1],bcd);
            }
            break;
          }
          case 'BIN':{
            const raw=readWord(args[0])&0xffff;
            const n0=raw&0xf,n1=(raw>>4)&0xf,n2=(raw>>8)&0xf,n3=(raw>>12)&0xf;
            if(n0<=9&&n1<=9&&n2<=9&&n3<=9){
              writeWord(args[1],n3*1000+n2*100+n1*10+n0);
            }
            break;
          }
          case 'SEG':{
            const nibble=readWord(args[0])&0xf;
            writeWord(args[1],SEG_TABLE[nibble]);
            break;
          }
          case 'INC':
            writeWord(args[0],readWord(args[0])+1);
            break;
          case 'DEC':
            writeWord(args[0],readWord(args[0])-1);
            break;
          case '+':
            if(args.length===2)writeWord(args[1],readWord(args[1])+readWord(args[0]));
            else writeWord(args[2],readWord(args[0])+readWord(args[1]));
            break;
          case '-':
            if(args.length===2)writeWord(args[1],readWord(args[1])-readWord(args[0]));
            else writeWord(args[2],readWord(args[0])-readWord(args[1]));
            break;
          case '*':{
            const prod=readWord(args[0])*readWord(args[1]);
            writeWord(args[2],prod&0xffff);
            if(args[2][0]==='D'){
              const next=Number(args[2].slice(1))+1;
              if(next<=15)writeWord('D'+next,(prod>>16)&0xffff);
            }
            break;
          }
          case '/':{
            const divisor=readWord(args[1]);
            if(divisor!==0){
              const dividend=readWord(args[0]);
              writeWord(args[2],Math.trunc(dividend/divisor));
              if(args[2][0]==='D'){
                const next=Number(args[2].slice(1))+1;
                if(next<=15)writeWord('D'+next,dividend%divisor);
              }
            }
            break;
          }
          case 'CMP':{
            const v1=readWord(args[0]),v2=readWord(args[1]);
            const dst=args[2],g=dst[0],n=Number(dst.slice(1));
            state.bits[g+n]=v1>v2;
            state.bits[g+(n+1)]=v1===v2;
            state.bits[g+(n+2)]=v1<v2;
            break;
          }
          case 'ZCP':{
            const v1=readWord(args[0]),v2=readWord(args[1]),vs=readWord(args[2]);
            const dst=args[3],g=dst[0],n=Number(dst.slice(1));
            state.bits[g+n]=vs<v1;
            state.bits[g+(n+1)]=vs>=v1&&vs<=v2;
            state.bits[g+(n+2)]=vs>v2;
            break;
          }
        }
        continue;
      }

      switch(output.t){
        case 'OUT':state.bits[address]=condition;break;
        case 'SET':if(condition)state.bits[address]=true;break;
        case 'RST':
          if(condition){
            if(address[0]==='D')state.regs[address]=0;
            else{
              state.bits[address]=false;
              if(address[0]==='C')state.cnt[address]=0;
              if(address[0]==='T')state.acc[address]=0;
            }
          }
          break;
        case 'PLS':state.bits[address]=condition&&!prev;break;
        case 'PLF':state.bits[address]=!condition&&prev;break;
        case 'TON':{
          const preset=output.pr?Math.max(0,readWord(output.pr)):output.p;
          const limit=preset*100;
          if(condition)state.acc[address]=Math.min((state.acc[address]||0)+dt,limit);
          else state.acc[address]=0;
          state.bits[address]=condition&&state.acc[address]>=limit;
          break;
        }
        case 'CTU':{
          const preset=output.pr?Math.max(0,readWord(output.pr)):output.p;
          if(condition&&!prev)state.cnt[address]=Math.min((state.cnt[address]||0)+1,9999);
          state.bits[address]=(state.cnt[address]||0)>=preset;
          break;
        }
      }
    }
    rung._prev=condition;
  }

  function sample():void{
    const signals=getSignals();if(!signals.length)return;
    history.push({t:state.t,n:state.scans,b:signals.map(read)});
    while(history.length>240)history.shift();
  }

  function runScan(dt:number,dry=false,trace?:(rungIndex:number)=>void):void{
    const program=getProgram();
    state.xs=state.X.slice();state.scans++;
    for(const [rungIndex,rung] of program.rungs.entries()){
      let energized=true;rung._e=[];rung._eo=[];
      rung.cols.forEach((column,columnIndex)=>{
        rung._e![columnIndex]=energized;
        let any=false;
        for(const contact of column){
          contact._v=evalContact(contact);
          if(contact._v)any=true;
        }
        energized=energized&&any;
        if(rung.br)for(const branch of rung.br){
          if(branch.to!==columnIndex)continue;
          let value=true;const branchInputs:boolean[]=[];branch._in=branchInputs;
          for(const contact of branch.cs){
            branchInputs.push(value);
            contact._v=evalContact(contact);value=value&&!!contact._v;
          }
          branch._v=value;energized=energized||value;
        }
        rung._eo![columnIndex]=energized;
      });
      rung._cond=energized;applyOutput(rung,dt);trace?.(rungIndex);
    }
    state.t+=dt;state.live=true;
    if(!dry)sample();
  }

  function runtimeReset(keepX:boolean):void{
    const program=getProgram();
    state.bits={};state.regs={};state.acc={};state.cnt={};state.t=0;state.live=false;history=[];
    if(!keepX){state.X.fill(false);state.xs.fill(false);}
    for(const rung of program.rungs){
      rung._prev=false;rung._e=undefined;rung._eo=undefined;rung._cond=false;
      for(const column of rung.cols)for(const contact of column){contact._v=false;contact._prev=false;}
      for(const branch of (rung.br||[])){branch._v=false;branch._in=[];for(const contact of branch.cs){contact._v=false;contact._prev=false;}}
    }
  }

  function snapshot(){
    const program=getProgram();
    const saved={bits:{...state.bits},regs:{...state.regs},acc:{...state.acc},cnt:{...state.cnt},xs:state.xs.slice(),X:state.X.slice(),t:state.t,scans:state.scans,live:state.live,history:history.slice()};
    const rungState=program.rungs.map(rung=>({prev:rung._prev,e:rung._e,eo:rung._eo,cond:rung._cond,
      contacts:rung.cols.map(column=>column.map(contact=>({v:contact._v,prev:contact._prev}))),
      branches:(rung.br||[]).map(branch=>({v:branch._v,inputs:branch._in,contacts:branch.cs.map(contact=>({v:contact._v,prev:contact._prev}))}))}));
    return function restore():void{
      state.bits=saved.bits;state.regs=saved.regs;state.acc=saved.acc;state.cnt=saved.cnt;state.xs=saved.xs;state.t=saved.t;state.scans=saved.scans;state.live=saved.live;
      history=saved.history;for(let i=0;i<state.X.length;i++)state.X[i]=saved.X[i];
      program.rungs.forEach((rung,index)=>{
        const savedRung=rungState[index];rung._prev=savedRung.prev;rung._e=savedRung.e;rung._eo=savedRung.eo;rung._cond=savedRung.cond;
        rung.cols.forEach((column,columnIndex)=>column.forEach((contact,contactIndex)=>{
          contact._v=savedRung.contacts[columnIndex][contactIndex].v;
          contact._prev=savedRung.contacts[columnIndex][contactIndex].prev;
        }));
        (rung.br||[]).forEach((branch,branchIndex)=>{
          const savedBranch=savedRung.branches[branchIndex];branch._v=savedBranch.v;branch._in=savedBranch.inputs;
          branch.cs.forEach((contact,contactIndex)=>{
            contact._v=savedBranch.contacts[contactIndex].v;
            contact._prev=savedBranch.contacts[contactIndex].prev;
          });
        });
      });
    };
  }

  return {read,readWord,runScan,runtimeReset,snapshot};
}
