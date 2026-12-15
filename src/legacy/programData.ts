import type {Branch, CmpOp, Contact, ContactType, Example, Output, OutputType, Program, Rung} from './model';
import {
  CMP_OPS,
  FUNC_OUTPUT_SPEC,
  isValidAddress,
  isValidBit3Dest,
  isValidBitAddress,
  isValidSM,
  isValidWordDest,
  isValidWordSource,
  MAX_PARALLEL_OUTS,
  MAX_RUNG_COUNT,
  OUTPUT_TYPES,
  SCAN_COLUMNS
} from './model';

const VALID_CONTACT_TYPES=new Set<ContactType>(['NO','NC','P','F','CMP']);
const VALID_CMP_OPS=new Set<CmpOp>(CMP_OPS);

function validateContact(contact:any):Contact|null{
  if(!contact||!VALID_CONTACT_TYPES.has(contact.t))return null;
  if(contact.t==='CMP'){
    if(!VALID_CMP_OPS.has(contact.op)||!isValidWordSource(contact.s1)||!isValidWordSource(contact.s2))return null;
    return {t:'CMP',a:'',op:contact.op,s1:contact.s1,s2:contact.s2};
  }
  if(!isValidBitAddress(contact.a))return null;
  return {t:contact.t,a:contact.a};
}

function validateOutput(candidate:any):Output|null{
  if(!candidate||typeof candidate.t!=='string')return null;
  const spec=FUNC_OUTPUT_SPEC[candidate.t];
  if(spec){
    if(!Array.isArray(candidate.args))return null;
    const expected=candidate.args.length===spec.args.length
      ?spec.args
      :(spec.altArgs&&candidate.args.length===spec.altArgs.length?spec.altArgs:null);
    if(!expected)return null;
    const args:string[]=[];
    for(let i=0;i<expected.length;i++){
      const kind=expected[i],val=candidate.args[i];
      if(kind==='src'&&!isValidWordSource(val))return null;
      if(kind==='dst'&&!isValidWordDest(val))return null;
      if(kind==='bit3'&&!isValidBit3Dest(val))return null;
      args.push(val);
    }
    return {t:candidate.t as OutputType,a:args[args.length-1],p:0,args};
  }
  if(!OUTPUT_TYPES[candidate.t]||isValidSM(candidate.a)||!isValidAddress(candidate.a)||!OUTPUT_TYPES[candidate.t].includes(candidate.a[0]))return null;
  const out:Output={t:candidate.t as OutputType,a:candidate.a,p:Math.max(0,Math.min(36000,parseInt(candidate.p,10)||0))};
  if((out.t==='TON'||out.t==='CTU')&&candidate.pr){
    if(isValidSM(candidate.pr)||!isValidAddress(candidate.pr)||candidate.pr[0]!=='D')return null;
    out.pr=candidate.pr;
  }
  return out;
}

/** Validate and normalize saved or imported ladder data before it enters the runtime. */
export function validateProgram(value:any):Program|null{
  if(!value||!Array.isArray(value.rungs)||value.rungs.length>MAX_RUNG_COUNT)return null;
  const rungs:Rung[]=[];
  for(const source of value.rungs){
    if(!source||!Array.isArray(source.cols)||source.cols.length>6)return null;
    const columns:Contact[][]=[];
    for(const column of source.cols){
      if(!Array.isArray(column)||!column.length||column.length>4)return null;
      const contacts:Contact[]=[];
      for(const contact of column){
        const valid=validateContact(contact);
        if(!valid)return null;
        contacts.push(valid);
      }
      columns.push(contacts);
    }
    const branches:Branch[]=[];
    if(Array.isArray(source.br)&&columns.length){
      if(source.br.length>4)return null;
      for(const branch of source.br){
        if(!branch||!Array.isArray(branch.cs)||!branch.cs.length||branch.cs.length>6)return null;
        const contacts:Contact[]=[];
        for(const contact of branch.cs){
          const valid=validateContact(contact);
          if(!valid)return null;
          contacts.push(valid);
        }
        branches.push({to:Math.max(0,Math.min(columns.length-1,parseInt(branch.to,10)||0)),cs:contacts});
      }
    }
    const outs:Output[]=[];
    if(Array.isArray(source.outs)){
      if(source.outs.length>MAX_PARALLEL_OUTS)return null;
      for(const candidate of source.outs){
        const valid=validateOutput(candidate);
        if(!valid)return null;
        outs.push(valid);
      }
    }else if(source.out){
      const valid=validateOutput(source.out);
      if(!valid)return null;
      outs.push(valid);
    }
    rungs.push({note:String(source.note||'').slice(0,60),cols:columns,br:branches,outs} as Rung);
  }
  const tags:Record<string,string>={};
  if(value.tags&&typeof value.tags==='object')for(const address in value.tags)if(isValidAddress(address))tags[address]=String(value.tags[address]).slice(0,8);
  const xmode=Array.from({length:8},(_,index)=>(value.xmode&&value.xmode[index]==='push'?'push':'toggle') as 'push'|'toggle');
  const scn={step:500,X:{} as Record<string,string>};
  if(value.scn&&typeof value.scn==='object'){
    if([100,200,500,1000].includes(+value.scn.step))scn.step=+value.scn.step;
    if(value.scn.X&&typeof value.scn.X==='object')for(const address in value.scn.X){
      if(/^X[0-7]$/.test(address)&&typeof value.scn.X[address]==='string')scn.X[address]=value.scn.X[address].replace(/[^01]/g,'0').slice(0,Math.max(SCAN_COLUMNS,60));
    }
  }
  return {rungs,tags,xmode,scn};
}

export function cloneExample(example:Example):Program|null{
  return validateProgram(JSON.parse(JSON.stringify({rungs:example.rungs,tags:example.tags,xmode:example.xmode,scn:example.scn})));
}
