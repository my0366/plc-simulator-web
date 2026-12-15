export type CmpOp='='|'<>'|'>'|'>='|'<'|'<=';
export type ContactType='NO'|'NC'|'P'|'F'|'CMP';
export type Contact={t:ContactType;a:string;op?:CmpOp;s1?:string;s2?:string;_v?:boolean;_prev?:boolean};
export type OutputType=
  |'OUT'|'SET'|'RST'|'PLS'|'PLF'|'TON'|'CTU'
  |'MOV'|'MOVP'|'BCD'|'BCDP'|'BIN'|'BINP'|'SEG'|'SEGP'
  |'INC'|'INCP'|'DEC'|'DECP'
  |'+'|'+P'|'-'|'-P'|'*'|'*P'|'/'|'/P'
  |'CMP'|'CMPP'|'ZCP'|'ZCPP';
export type Output={t:OutputType;a:string;p:number;pr?:string;args?:string[]};
export type Branch={to:number;cs:Contact[];_v?:boolean;_in?:boolean[]};
export type Rung={note:string;cols:Contact[][];br?:Branch[];outs:Output[];out?:Output|null;_prev?:boolean;_e?:boolean[];_eo?:boolean[];_cond?:boolean;_ui?:any};
export type ScanConfig={step:number;X:Record<string,string>};
export type Program={rungs:Rung[];tags:Record<string,string>;xmode:('push'|'toggle')[];scn:ScanConfig};
export type Selection={k:'c';r:number;ci:number;ki:number}|{k:'b';r:number;bi:number;ki:number}|{k:'o';r:number;oi:number}|null;
export type RuntimeState={run:boolean;live:boolean;scans:number;t:number;X:boolean[];xs:boolean[];bits:Record<string,boolean>;regs:Record<string,number>;acc:Record<string,number>;cnt:Record<string,number>;sel:Selection;pt:number[];hold:boolean[]};
export type Example={name:string;tags:Record<string,string>;xmode:('push'|'toggle')[];rungs:Array<Omit<Rung,'outs'>&{outs?:Output[]}>;scn:ScanConfig};

export const SM_RELAYS:Record<string,string>={
  SM400:'항상ON',
  SM401:'항상OFF',
  SM402:'초기1스캔',
  SM403:'초기OFF',
  SM410:'0.1초클럭',
  SM411:'0.2초클럭',
  SM412:'1초클럭',
  SM413:'2초클럭'
};
export const SM_LIST=Object.keys(SM_RELAYS);

export const ADDRESS_RANGES:Record<string,{min:number;max:number}>={
  X:{min:0,max:7},
  Y:{min:20,max:29},
  M:{min:0,max:15},
  T:{min:0,max:15},
  C:{min:0,max:15},
  D:{min:0,max:15}
};
export const GROUPS=[
  ['X','입력',0,7],
  ['Y','출력',20,29],
  ['M','내부 릴레이',0,15],
  ['T','타이머',0,15],
  ['C','카운터',0,15],
  ['D','데이터 레지스터',0,15]
] as const;
export const ADDRESS_COUNTS:Record<string,number>={X:8,Y:10,M:16,T:16,C:16,D:16};
export const OUTPUT_TYPES:Record<string,string>={OUT:'YM',SET:'YM',RST:'YMTCD',PLS:'YM',PLF:'YM',TON:'T',CTU:'C'};
export const CMP_OPS:readonly CmpOp[]=['=','<>','>','>=','<','<='];
export type FuncArgKind='src'|'dst'|'bit3';
export const FUNC_OUTPUT_SPEC:Record<string,{args:FuncArgKind[];altArgs?:FuncArgKind[];pulse?:boolean}>={
  MOV:{args:['src','dst']},MOVP:{args:['src','dst'],pulse:true},
  BCD:{args:['src','dst']},BCDP:{args:['src','dst'],pulse:true},
  BIN:{args:['src','dst']},BINP:{args:['src','dst'],pulse:true},
  SEG:{args:['src','dst']},SEGP:{args:['src','dst'],pulse:true},
  INC:{args:['dst']},INCP:{args:['dst'],pulse:true},
  DEC:{args:['dst']},DECP:{args:['dst'],pulse:true},
  '+':{args:['src','dst'],altArgs:['src','src','dst']},'+P':{args:['src','dst'],altArgs:['src','src','dst'],pulse:true},
  '-':{args:['src','dst'],altArgs:['src','src','dst']},'-P':{args:['src','dst'],altArgs:['src','src','dst'],pulse:true},
  '*':{args:['src','src','dst']},'*P':{args:['src','src','dst'],pulse:true},
  '/':{args:['src','src','dst']},'/P':{args:['src','src','dst'],pulse:true},
  CMP:{args:['src','src','bit3']},CMPP:{args:['src','src','bit3'],pulse:true},
  ZCP:{args:['src','src','src','bit3']},ZCPP:{args:['src','src','src','bit3'],pulse:true}
};
export const MAX_RUNG_COUNT=40;
export const MAX_PARALLEL_OUTS=6;
export const SCAN_COLUMNS=40;

export function isValidSM(address:unknown):address is string{
  return typeof address==='string'&&Object.prototype.hasOwnProperty.call(SM_RELAYS,address);
}

export function isValidAddress(address:unknown):address is string{
  if(typeof address!=='string')return false;
  if(isValidSM(address))return true;
  const match=/^([XYMTCD])(\d+)$/.exec(address);
  if(!match)return false;
  const range=ADDRESS_RANGES[match[1]];
  const num=Number(match[2]);
  return !!range&&String(num)===match[2]&&num>=range.min&&num<=range.max;
}

export function isValidBitAddress(address:unknown):address is string{
  if(isValidSM(address))return true;
  return isValidAddress(address)&&address[0]!=='D';
}

export function parseDigitBitDevice(operand:string):{digits:number;group:'X'|'Y'|'M';start:number;bits:number}|null{
  const match=/^K([1-4])([XYM])(\d+)$/.exec(operand);
  if(!match)return null;
  const digits=Number(match[1]);
  const group=match[2] as 'X'|'Y'|'M';
  const start=Number(match[3]);
  if(String(start)!==match[3])return null;
  const bits=digits*4;
  const range=ADDRESS_RANGES[group];
  if(!range||start<range.min||start+bits-1>range.max)return null;
  return {digits,group,start,bits};
}

export function normalizeOperand(raw:string):string{
  const up=raw.trim().toUpperCase();
  const sm=/^SM(\d+)$/.exec(up);
  if(sm)return `SM${Number(sm[1])}`;
  const kBit=/^K0*([1-4])([XYM])(\d+)$/.exec(up);
  if(kBit)return `K${kBit[1]}${kBit[2]}${Number(kBit[3])}`;
  const kConst=/^K(-?\d+)$/.exec(up);
  if(kConst)return `K${Number(kConst[1])}`;
  const hConst=/^H([0-9A-F]+)$/.exec(up);
  if(hConst)return `H${hConst[1]}`;
  const dev=/^([XYMTCD])(\d+)$/.exec(up);
  if(dev)return `${dev[1]}${Number(dev[2])}`;
  return up;
}

export function isValidWordSource(operand:unknown):operand is string{
  if(typeof operand!=='string')return false;
  const kConst=/^K(-?\d+)$/.exec(operand);
  if(kConst){const n=Number(kConst[1]);return n>=-32768&&n<=32767;}
  if(/^H[0-9A-F]{1,4}$/.test(operand))return true;
  if(isValidAddress(operand)&&!isValidSM(operand)&&(operand[0]==='D'||operand[0]==='T'||operand[0]==='C'))return true;
  return !!parseDigitBitDevice(operand);
}

export function isValidWordDest(operand:unknown):operand is string{
  if(typeof operand!=='string')return false;
  if(isValidAddress(operand)&&!isValidSM(operand)&&operand[0]==='D')return true;
  const kBit=parseDigitBitDevice(operand);
  return !!kBit&&(kBit.group==='Y'||kBit.group==='M');
}

export function isValidBit3Dest(operand:unknown):operand is string{
  if(!isValidAddress(operand)||isValidSM(operand))return false;
  if(operand[0]!=='M'&&operand[0]!=='Y')return false;
  const start=Number(operand.slice(1));
  const range=ADDRESS_RANGES[operand[0]];
  return start+2<=range.max;
}

export function expandOperandSignals(operand:string):string[]{
  const kBit=parseDigitBitDevice(operand);
  if(kBit){
    const out:string[]=[];
    for(let i=0;i<kBit.bits;i++)out.push(kBit.group+(kBit.start+i));
    return out;
  }
  if(isValidBitAddress(operand)&&!isValidSM(operand))return [operand];
  return [];
}

export function addressRangeText(group:string):string{
  if(group==='SM')return SM_LIST.join(', ');
  const range=ADDRESS_RANGES[group];
  return range?`${group}${range.min}~${group}${range.max}`:'';
}

export function groupAddresses(group:string):string[]{
  const range=ADDRESS_RANGES[group];
  if(!range)return [];
  const list:string[]=[];
  for(let i=range.min;i<=range.max;i++)list.push(group+i);
  return list;
}
