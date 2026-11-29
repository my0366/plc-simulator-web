export type ContactType='NO'|'NC'|'P'|'F';
export type Contact={t:ContactType;a:string;_v?:boolean;_prev?:boolean};
export type OutputType='OUT'|'SET'|'RST'|'PLS'|'PLF'|'TON'|'CTU';
export type Output={t:OutputType;a:string;p:number};
export type Branch={to:number;cs:Contact[];_v?:boolean;_in?:boolean[]};
export type Rung={note:string;cols:Contact[][];br?:Branch[];out?:Output|null;_prev?:boolean;_e?:boolean[];_eo?:boolean[];_cond?:boolean;_ui?:any};
export type ScanConfig={step:number;X:Record<string,string>};
export type Program={rungs:Rung[];tags:Record<string,string>;xmode:('push'|'toggle')[];scn:ScanConfig};
export type Selection={k:'c';r:number;ci:number;ki:number}|{k:'b';r:number;bi:number;ki:number}|{k:'o';r:number}|null;
export type RuntimeState={run:boolean;live:boolean;scans:number;t:number;X:boolean[];xs:boolean[];bits:Record<string,boolean>;acc:Record<string,number>;cnt:Record<string,number>;sel:Selection;pt:number[];hold:boolean[]};
export type Example={name:string;tags:Record<string,string>;xmode:('push'|'toggle')[];rungs:Rung[];scn:ScanConfig};

export const ADDRESS_RANGES:Record<string,{min:number;max:number}>={
  X:{min:0,max:7},
  Y:{min:20,max:29},
  M:{min:0,max:15},
  T:{min:0,max:15},
  C:{min:0,max:15}
};
export const GROUPS=[
  ['X','입력',0,7],
  ['Y','출력',20,29],
  ['M','내부 릴레이',0,15],
  ['T','타이머',0,15],
  ['C','카운터',0,15]
] as const;
export const ADDRESS_COUNTS:Record<string,number>={X:8,Y:10,M:16,T:16,C:16};
export const OUTPUT_TYPES:Record<string,string>={OUT:'YM',SET:'YM',RST:'YMTC',PLS:'YM',PLF:'YM',TON:'T',CTU:'C'};
export const MAX_RUNG_COUNT=40;
export const SCAN_COLUMNS=40;

export function isValidAddress(address:unknown):address is string{
  if(typeof address!=='string')return false;
  const match=/^([XYMTC])(\d+)$/.exec(address);
  if(!match)return false;
  const range=ADDRESS_RANGES[match[1]];
  const num=Number(match[2]);
  return !!range&&String(num)===match[2]&&num>=range.min&&num<=range.max;
}

export function addressRangeText(group:string):string{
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
