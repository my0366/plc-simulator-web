import type {Branch, CmpOp, Contact, ContactType, Output, OutputType, Rung} from './model';
import {
  addressRangeText,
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
  normalizeOperand,
  OUTPUT_TYPES,
  SM_LIST
} from './model';

type Block={cols:Contact[][];br:Branch[]};

const CONTACT_OPS:Record<string,{role:'LD'|'AND'|'OR';t:ContactType}>={
  LD:{role:'LD',t:'NO'},LDI:{role:'LD',t:'NC'},LDP:{role:'LD',t:'P'},LDF:{role:'LD',t:'F'},
  AND:{role:'AND',t:'NO'},ANI:{role:'AND',t:'NC'},ANDP:{role:'AND',t:'P'},ANDF:{role:'AND',t:'F'},
  OR:{role:'OR',t:'NO'},ORI:{role:'OR',t:'NC'},ORP:{role:'OR',t:'P'},ORF:{role:'OR',t:'F'}
};

const OUTPUT_OPS:Record<string,OutputType>={
  OUT:'OUT',SET:'SET',RST:'RST',PLS:'PLS',PLF:'PLF',TON:'TON',CTU:'CTU'
};

const CONCAT_RE=/^(LDI|LDP|LDF|LD|ANI|ANDP|ANDF|AND|ORI|ORP|ORF|OR|OUT|SET|RST|PLS|PLF|TON|CTU)(SM\d+|[XYMTCD]\d+)$/;
const CMP_CONCAT_RE=/^((?:LD|AND|OR)?(?:<>|>=|<=|=|>|<))([A-Z0-9-].*)$/;
const ARITH_CONCAT_RE=/^([+\-*/]P?)(K-?\d+|H[0-9A-F]+|K[1-4][XYM]\d+|[XYMTCD]\d+)$/;
const CMP_CONTACT_RE=/^(LD|AND|OR)(=|<>|>=|<=|>|<)$/;
const CMP_OP_SET=new Set<string>(CMP_OPS);
const ARITH_ALIAS:Record<string,string>={
  ADD:'+',ADDP:'+P',SUB:'-',SUBP:'-P',MUL:'*',MULP:'*P',DIV:'/',DIVP:'/P'
};

export type ParsedCommand=
  |{err:string}
  |{err?:undefined;kind:'block';op:'ORB'|'ANB'}
  |{err?:undefined;kind:'c';role:'LD'|'AND'|'OR'|'AUTO';op:string;contact:Contact}
  |{err?:undefined;kind:'o';op:string;output:Output;usedDefaultPreset?:boolean};

function cloneBlock(block:Block):Block{
  return {
    cols:block.cols.map(col=>col.map(c=>({...c}))),
    br:block.br.map(b=>({to:b.to,cs:b.cs.map(c=>({...c}))}))
  };
}

function isSimpleSeries(block:Block):boolean{
  return block.br.length===0&&block.cols.length>0&&block.cols.every(col=>col.length===1);
}

export function parseSingleCommand(text:string):ParsedCommand{
  const tokens=text.trim().toUpperCase().replace(/[,]+/g,' ').split(/\s+/).filter(Boolean);
  if(!tokens.length)return {err:'명령어를 입력하세요. 예: LD X0'};

  // Support "LD >= T0 K20" as well as "LD>= T0 K20"
  if((tokens[0]==='LD'||tokens[0]==='AND'||tokens[0]==='OR')&&tokens[1]&&CMP_OP_SET.has(tokens[1])){
    tokens.splice(0,2,tokens[0]+tokens[1]);
  }
  // Support no-space forms like "<=K20 D0", "LD<=K20 D0", "+K5 D0", "+PK5 D0"
  if(!CMP_OP_SET.has(tokens[0])&&!CMP_CONTACT_RE.test(tokens[0])){
    const cmpConcat=CMP_CONCAT_RE.exec(tokens[0]);
    if(cmpConcat){
      tokens.splice(0,1,cmpConcat[1],cmpConcat[2]);
    }else{
      const arithConcat=ARITH_CONCAT_RE.exec(tokens[0]);
      if(arithConcat)tokens.splice(0,1,arithConcat[1],arithConcat[2]);
    }
  }

  let op=tokens[0];
  if(op==='ORB'||op==='ANB'){
    if(tokens.length>1)return {err:`${op}는 주소 없이 단독으로 입력합니다.`};
    return {kind:'block',op};
  }

  // Bare comparison contact (GX Works2 direct entry): "<= K30 T0", ">= K80 T0", "= D0 K5"
  if(CMP_OP_SET.has(op)){
    if(tokens.length!==3)return {err:`${op} 뒤에 비교 대상 2개가 필요합니다. 예: ${op} K30 T0`};
    const s1=normalizeOperand(tokens[1]);
    const s2=normalizeOperand(tokens[2]);
    if(!isValidWordSource(s1))return {err:`“${tokens[1]}”은 비교할 수 없는 값/디바이스입니다. (D0~D15, T0~T15, C0~C15, K상수, H상수, K1X0 등)`};
    if(!isValidWordSource(s2))return {err:`“${tokens[2]}”은 비교할 수 없는 값/디바이스입니다. (D0~D15, T0~T15, C0~C15, K상수, H상수, K1X0 등)`};
    return {kind:'c',role:'AUTO',op,contact:{t:'CMP',a:'',op:op as CmpOp,s1,s2}};
  }

  // Comparison contact: LD=, AND>=, OR<, etc.
  const cmpMatch=CMP_CONTACT_RE.exec(op);
  if(cmpMatch){
    const role=cmpMatch[1] as 'LD'|'AND'|'OR';
    const cmpOp=cmpMatch[2] as CmpOp;
    if(tokens.length!==3)return {err:`${op} 뒤에 비교 대상 2개가 필요합니다. 예: ${op} K30 T0`};
    const s1=normalizeOperand(tokens[1]);
    const s2=normalizeOperand(tokens[2]);
    if(!isValidWordSource(s1))return {err:`“${tokens[1]}”은 비교할 수 없는 값/디바이스입니다. (D0~D15, T0~T15, C0~C15, K상수, H상수, K1X0 등)`};
    if(!isValidWordSource(s2))return {err:`“${tokens[2]}”은 비교할 수 없는 값/디바이스입니다. (D0~D15, T0~T15, C0~C15, K상수, H상수, K1X0 등)`};
    return {kind:'c',role,op,contact:{t:'CMP',a:'',op:cmpOp,s1,s2}};
  }

  // Functional output instructions: MOV, BCD, BIN, SEG, INC, DEC, +, -, *, /, CMP, ZCP (+ P suffix)
  if(ARITH_ALIAS[op])op=ARITH_ALIAS[op];
  const funcSpec=FUNC_OUTPUT_SPEC[op];
  if(funcSpec){
    const given=tokens.length-1;
    const expected=given===funcSpec.args.length
      ?funcSpec.args
      :(funcSpec.altArgs&&given===funcSpec.altArgs.length?funcSpec.altArgs:null);
    if(!expected){
      const sample=op.startsWith('INC')||op.startsWith('DEC')?`${op} D0`
        :op.startsWith('+')||op.startsWith('-')?`${op} K1 D0 또는 ${op} D0 K1 D2`
        :op.startsWith('*')||op.startsWith('/')?`${op} D0 K2 D2`
        :op.startsWith('CMP')?`${op} D0 K10 M0`
        :op.startsWith('ZCP')?`${op} K10 K20 D0 M0`
        :`${op} D0 K2Y20`;
      const countTxt=funcSpec.altArgs?`${funcSpec.args.length}개 또는 ${funcSpec.altArgs.length}개`:`${funcSpec.args.length}개`;
      return {err:`${op}는 피연산자 ${countTxt}가 필요합니다. 예: ${sample}`};
    }
    const args:string[]=[];
    for(let i=0;i<expected.length;i++){
      const raw=tokens[i+1];
      const norm=normalizeOperand(raw);
      const kind=expected[i];
      if(kind==='src'&&!isValidWordSource(norm)){
        return {err:`“${raw}”은 올바른 소스(S)가 아닙니다. (D0~D15, T/C, K상수, H상수, K1X0/K2Y20 등)`};
      }
      if(kind==='dst'&&!isValidWordDest(norm)){
        return {err:`“${raw}”은 저장 대상(D)으로 쓸 수 없습니다. (D0~D15, K1Y20/K2Y20, K1M0 등)`};
      }
      if(kind==='bit3'&&!isValidBit3Dest(norm)){
        return {err:`“${raw}”은 3비트 출력 대상으로 쓸 수 없습니다. (M0~M13 또는 Y20~Y27)`};
      }
      args.push(norm);
    }
    return {kind:'o',op,output:{t:op as OutputType,a:args[args.length-1],p:0,args}};
  }

  // Concatenated op + address like LDX0, LDSM400, OUTY20
  let arg1=tokens[1],arg2=tokens[2];
  const concat=CONCAT_RE.exec(op);
  if(concat&&!arg1){op=concat[1];arg1=concat[2];}

  // Bit contacts: LD/LDI/LDP/LDF, AND/ANI/ANDP/ANDF, OR/ORI/ORP/ORF
  const contactInfo=CONTACT_OPS[op];
  if(contactInfo){
    if(!arg1)return {err:`${op} 뒤에 주소가 필요합니다. 예: ${op} X0`};
    if(arg2)return {err:'접점 명령어에는 설정값을 쓸 수 없습니다.'};
    const addr=normalizeOperand(arg1);
    if(/^SM\d+$/.test(addr)){
      if(!isValidSM(addr))return {err:`${addr}는 지원하지 않는 특수 릴레이입니다. (${SM_LIST.join(', ')})`};
      return {kind:'c',role:contactInfo.role,op,contact:{t:contactInfo.t,a:addr}};
    }
    if(!/^[XYMTCD]\d+$/.test(addr))return {err:`“${arg1}”은 올바른 주소가 아닙니다.`};
    if(addr[0]==='D')return {err:'데이터 레지스터(D)는 비트 접점으로 쓸 수 없습니다. <= K20 D0처럼 비교 접점을 쓰세요.'};
    if(!isValidBitAddress(addr))return {err:`${addr}는 범위를 벗어났습니다. ${addressRangeText(addr[0])}만 쓸 수 있습니다.`};
    return {kind:'c',role:contactInfo.role,op,contact:{t:contactInfo.t,a:addr}};
  }

  // Standard coil outputs: OUT, SET, RST, PLS, PLF, TON, CTU
  const outBase=OUTPUT_OPS[op];
  if(outBase){
    if(!arg1)return {err:`${op} 뒤에 주소가 필요합니다. 예: ${op} Y20`};
    const addr=normalizeOperand(arg1);
    if(/^SM\d+$/.test(addr))return {err:'특수 릴레이(SM)는 읽기 전용 접점이므로 출력할 수 없습니다.'};
    if(!/^[XYMTCD]\d+$/.test(addr))return {err:`“${arg1}”은 올바른 주소가 아닙니다.`};
    if(!isValidAddress(addr))return {err:`${addr}는 범위를 벗어났습니다. ${addressRangeText(addr[0])}만 쓸 수 있습니다.`};
    let outType:OutputType=outBase;
    if(outType==='OUT'){
      if(addr[0]==='T')outType='TON';
      else if(addr[0]==='C')outType='CTU';
    }
    if(!OUTPUT_TYPES[outType].includes(addr[0])){
      return {err:`${op} ${addr}는 사용할 수 없습니다. ${addr[0]==='X'?'입력(X)에는 출력할 수 없습니다.':'이 명령어로 쓸 수 있는 주소가 아닙니다.'}`};
    }
    let preset=0,presetReg:string|undefined,usedDefaultPreset=false;
    if(arg2){
      if(outType!=='TON'&&outType!=='CTU')return {err:'설정값(K/D)은 타이머(T)와 카운터(C)에만 쓸 수 있습니다.'};
      const norm2=normalizeOperand(arg2);
      if(isValidAddress(norm2)&&!isValidSM(norm2)&&norm2[0]==='D'){
        presetReg=norm2;
      }else{
        const mk=/^K?(\d+)$/.exec(arg2);
        if(!mk)return {err:'설정값은 K30 또는 D0처럼 입력합니다.'};
        preset=Math.min(Number(mk[1]),36000);
      }
    }else if(outType==='TON'){
      preset=30;usedDefaultPreset=true;
    }else if(outType==='CTU'){
      preset=5;usedDefaultPreset=true;
    }
    const output:Output=presetReg?{t:outType,a:addr,p:0,pr:presetReg}:{t:outType,a:addr,p:preset};
    return {kind:'o',op,output,usedDefaultPreset};
  }

  return {err:`“${op}”는 알 수 없는 명령어입니다. LD/AND/OR 계열, 비교(<= K30 T0 등), OUT/SET/RST/PLS/PLF, +/-/*///MOV/BCD/BIN/SEG/INC/DEC/CMP/ZCP를 쓸 수 있습니다.`};
}

export type ParseILResult={rungs:Rung[];error?:undefined}|{rungs?:undefined;error:string};

export function parseInstructionList(text:string):ParseILResult{
  const lines=text.split(/\r?\n/);
  const rungs:Rung[]=[];
  let stack:Block[]=[];
  let hasOutput=false;
  let pendingNote='';

  const fail=(lineNo:number,raw:string,msg:string):ParseILResult=>({
    error:`${lineNo}번째 줄 (${raw.trim()}): ${msg}`
  });

  for(let idx=0;idx<lines.length;idx++){
    const lineNo=idx+1;
    const rawLine=lines[idx].trim();
    if(!rawLine)continue;

    const withoutStep=rawLine.replace(/^\d+\s+(?=(?:;|\/\/|#|[A-Za-z=<>+\-*\/]))/,'');
    if(withoutStep.startsWith(';')||withoutStep.startsWith('//')||withoutStep.startsWith('#')){
      const cleaned=withoutStep.replace(/^(;|\/\/|#)+\s*/,'').replace(/^R\d+\s*[·:]?\s*/i,'').trim();
      if(cleaned)pendingNote=cleaned.slice(0,60);
      continue;
    }

    const codeOnly=withoutStep.replace(/(;|\/\/).*$/,'').trim();
    if(!codeOnly)continue;

    const firstToken=codeOnly.toUpperCase().split(/\s+/)[0];
    if(firstToken==='END'||firstToken==='FEND')break;

    const parsed=parseSingleCommand(codeOnly);
    if(parsed.err!==undefined)return fail(lineNo,rawLine,parsed.err);

    if(parsed.kind==='block'){
      if(hasOutput)return fail(lineNo,rawLine,`출력 뒤에 ${parsed.op}를 쓸 수 없습니다.`);
      if(stack.length<2)return fail(lineNo,rawLine,`${parsed.op}로 합칠 블록이 부족합니다.`);
      const right=stack.pop()!;
      const left=stack[stack.length-1];
      if(parsed.op==='ANB'){
        if(right.br.length>0)return fail(lineNo,rawLine,'ANB 오른쪽 블록에 병렬 가지가 있어 변환할 수 없습니다.');
        if(left.cols.length+right.cols.length>6)return fail(lineNo,rawLine,'한 행의 직렬 접점은 최대 6개까지 가능합니다.');
        left.cols.push(...right.cols);
      }else{
        if(left.cols.length===1&&left.br.length===0&&right.cols.length===1&&right.br.length===0&&left.cols[0].length+right.cols[0].length<=4){
          left.cols[0].push(...right.cols[0]);
        }else if(isSimpleSeries(right)&&left.cols.length>0){
          if(left.br.length>=4)return fail(lineNo,rawLine,'한 행의 병렬 가지는 최대 4개까지 가능합니다.');
          if(right.cols.length>6)return fail(lineNo,rawLine,'병렬 가지의 직렬 접점은 최대 6개까지 가능합니다.');
          left.br.push({to:left.cols.length-1,cs:right.cols.map(col=>col[0])});
        }else if(isSimpleSeries(left)&&right.cols.length>0){
          if(right.br.length>=4)return fail(lineNo,rawLine,'한 행의 병렬 가지는 최대 4개까지 가능합니다.');
          if(left.cols.length>6)return fail(lineNo,rawLine,'병렬 가지의 직렬 접점은 최대 6개까지 가능합니다.');
          right.br.push({to:right.cols.length-1,cs:left.cols.map(col=>col[0])});
          stack[stack.length-1]=right;
        }else{
          return fail(lineNo,rawLine,'이 ORB 중첩 구조는 래더 편집기에서 지원하지 않습니다.');
        }
      }
      continue;
    }

    if(parsed.kind==='c'){
      const ct=parsed.contact;
      const role=parsed.role==='AUTO'?(hasOutput||!stack.length?'LD':'AND'):parsed.role;
      if(role==='LD'){
        if(hasOutput){stack=[];hasOutput=false;}
        stack.push({cols:[[ct]],br:[]});
      }else if(role==='AND'){
        if(hasOutput)return fail(lineNo,rawLine,`출력 뒤에 ${parsed.op}를 쓰려면 먼저 LD 계열 명령어로 새 행을 시작하세요.`);
        if(!stack.length)return fail(lineNo,rawLine,`${parsed.op} 앞에 LD 계열 명령어가 필요합니다.`);
        const top=stack[stack.length-1];
        if(top.cols.length>=6)return fail(lineNo,rawLine,'한 행의 직렬 접점은 최대 6개까지 가능합니다.');
        top.cols.push([ct]);
      }else{
        if(hasOutput)return fail(lineNo,rawLine,`출력 뒤에 ${parsed.op}를 쓰려면 먼저 LD 계열 명령어로 새 행을 시작하세요.`);
        if(!stack.length)return fail(lineNo,rawLine,`${parsed.op} 앞에 LD 계열 명령어가 필요합니다.`);
        const top=stack[stack.length-1];
        if(!top.cols.length)return fail(lineNo,rawLine,'접점 없이 OR 계열 명령어를 쓸 수 없습니다.');
        if(top.cols.length===1&&top.br.length===0&&top.cols[0].length<4){
          top.cols[0].push(ct);
        }else{
          if(top.br.length>=4)return fail(lineNo,rawLine,'한 행의 병렬 가지는 최대 4개까지 가능합니다.');
          top.br.push({to:top.cols.length-1,cs:[ct]});
        }
      }
      continue;
    }

    // Output (consecutive outputs under the same condition become parallel outputs on one rung)
    if(!stack.length)return fail(lineNo,rawLine,'출력 명령어 앞에 LD 계열 접점(또는 LD SM400)이 필요합니다.');
    if(stack.length>1)return fail(lineNo,rawLine,'출력 전에 열려 있는 블록이 있습니다. ORB 또는 ANB를 확인하세요.');
    if(hasOutput&&rungs.length&&rungs[rungs.length-1].outs.length<MAX_PARALLEL_OUTS){
      rungs[rungs.length-1].outs.push(parsed.output);
    }else{
      if(rungs.length>=MAX_RUNG_COUNT)return fail(lineNo,rawLine,`행은 최대 ${MAX_RUNG_COUNT}개까지 만들 수 있습니다.`);
      const cloned=cloneBlock(stack[0]);
      rungs.push({note:pendingNote,cols:cloned.cols,br:cloned.br,outs:[parsed.output]});
      pendingNote='';
      hasOutput=true;
    }
  }

  if(!hasOutput&&stack.length>0){
    if(stack.length>1)return {error:'열려 있는 블록이 닫히지 않았습니다. ORB 또는 ANB를 확인하세요.'};
    if(rungs.length>=MAX_RUNG_COUNT)return {error:`행은 최대 ${MAX_RUNG_COUNT}개까지 만들 수 있습니다.`};
    const cloned=cloneBlock(stack[0]);
    rungs.push({note:pendingNote,cols:cloned.cols,br:cloned.br,outs:[]});
  }

  if(!rungs.length)return {error:'변환할 명령어가 없습니다. 예: LD X0 / OUT Y20'};
  return {rungs};
}
