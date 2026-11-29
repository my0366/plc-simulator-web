import type {Branch, Contact, ContactType, Output, OutputType, Rung} from './model';
import {addressRangeText, isValidAddress, MAX_RUNG_COUNT, OUTPUT_TYPES} from './model';

type Block={cols:Contact[][];br:Branch[]};

const CONTACT_OPS:Record<string,{role:'LD'|'AND'|'OR';t:ContactType}>={
  LD:{role:'LD',t:'NO'},LDI:{role:'LD',t:'NC'},LDP:{role:'LD',t:'P'},LDF:{role:'LD',t:'F'},
  AND:{role:'AND',t:'NO'},ANI:{role:'AND',t:'NC'},ANDP:{role:'AND',t:'P'},ANDF:{role:'AND',t:'F'},
  OR:{role:'OR',t:'NO'},ORI:{role:'OR',t:'NC'},ORP:{role:'OR',t:'P'},ORF:{role:'OR',t:'F'}
};

const OUTPUT_OPS:Record<string,OutputType>={
  OUT:'OUT',SET:'SET',RST:'RST',PLS:'PLS',PLF:'PLF',TON:'TON',CTU:'CTU'
};

const CONCAT_RE=/^(LDI|LDP|LDF|LD|ANI|ANDP|ANDF|AND|ORI|ORP|ORF|OR|OUT|SET|RST|PLS|PLF|TON|CTU)([XYMTC]\d+|SM400)$/;

function cloneBlock(block:Block):Block{
  return {
    cols:block.cols.map(col=>col.map(c=>({t:c.t,a:c.a}))),
    br:block.br.map(b=>({to:b.to,cs:b.cs.map(c=>({t:c.t,a:c.a}))}))
  };
}

function normalizeAddress(raw:string):string{
  const match=/^([XYMTC])(\d+)$/.exec(raw);
  if(!match)return raw;
  return match[1]+String(Number(match[2]));
}

function isSimpleSeries(block:Block):boolean{
  return block.br.length===0&&block.cols.length>0&&block.cols.every(col=>col.length===1);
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

    const withoutStep=rawLine.replace(/^\d+\s+(?=(?:;|\/\/|#|[A-Za-z]))/,'');
    if(withoutStep.startsWith(';')||withoutStep.startsWith('//')||withoutStep.startsWith('#')){
      const cleaned=withoutStep.replace(/^(;|\/\/|#)+\s*/,'').replace(/^R\d+\s*[·:]?\s*/i,'').trim();
      if(cleaned)pendingNote=cleaned.slice(0,60);
      continue;
    }

    const codeOnly=withoutStep.replace(/(;|\/\/).*$/,'').trim();
    if(!codeOnly)continue;

    const tokens=codeOnly.toUpperCase().replace(/[,]+/g,' ').split(/\s+/).filter(Boolean);
    if(!tokens.length)continue;

    let op=tokens[0],arg1=tokens[1],arg2=tokens[2];
    if(op==='END'||op==='FEND')break;

    if(op==='ORB'||op==='ANB'){
      if(arg1)return fail(lineNo,rawLine,`${op}는 주소 없이 단독으로 입력합니다.`);
      if(hasOutput)return fail(lineNo,rawLine,`출력 뒤에 ${op}를 쓸 수 없습니다.`);
      if(stack.length<2)return fail(lineNo,rawLine,`${op}로 합칠 블록이 부족합니다.`);
      const right=stack.pop()!;
      const left=stack[stack.length-1];
      if(op==='ANB'){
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

    const concat=CONCAT_RE.exec(op);
    if(concat&&!arg1){op=concat[1];arg1=concat[2];}

    const contactInfo=CONTACT_OPS[op];
    if(contactInfo){
      if(!arg1)return fail(lineNo,rawLine,`${op} 뒤에 주소가 필요합니다. 예: ${op} X0`);
      if(arg2)return fail(lineNo,rawLine,'접점 명령어에는 설정값을 쓸 수 없습니다.');
      if(op==='LD'&&arg1==='SM400'){
        if(hasOutput){stack=[];hasOutput=false;}
        stack.push({cols:[],br:[]});
        continue;
      }
      const addr=normalizeAddress(arg1);
      if(!/^[XYMTC]\d+$/.test(addr))return fail(lineNo,rawLine,`“${arg1}”은 올바른 주소가 아닙니다.`);
      if(!isValidAddress(addr))return fail(lineNo,rawLine,`${addr}는 범위를 벗어났습니다. ${addressRangeText(addr[0])}만 쓸 수 있습니다.`);
      const ct:Contact={t:contactInfo.t,a:addr};
      if(contactInfo.role==='LD'){
        if(hasOutput){stack=[];hasOutput=false;}
        stack.push({cols:[[ct]],br:[]});
      }else if(contactInfo.role==='AND'){
        if(hasOutput)return fail(lineNo,rawLine,`출력 뒤에 ${op}를 쓰려면 먼저 LD 계열 명령어로 새 행을 시작하세요.`);
        if(!stack.length)return fail(lineNo,rawLine,`${op} 앞에 LD/LDI/LDP/LDF가 필요합니다.`);
        const top=stack[stack.length-1];
        if(top.cols.length>=6)return fail(lineNo,rawLine,'한 행의 직렬 접점은 최대 6개까지 가능합니다.');
        top.cols.push([ct]);
      }else{
        if(hasOutput)return fail(lineNo,rawLine,`출력 뒤에 ${op}를 쓰려면 먼저 LD 계열 명령어로 새 행을 시작하세요.`);
        if(!stack.length)return fail(lineNo,rawLine,`${op} 앞에 LD/LDI/LDP/LDF가 필요합니다.`);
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

    const outBase=OUTPUT_OPS[op];
    if(outBase){
      if(!arg1)return fail(lineNo,rawLine,`${op} 뒤에 주소가 필요합니다. 예: ${op} Y20`);
      const addr=normalizeAddress(arg1);
      if(!/^[XYMTC]\d+$/.test(addr))return fail(lineNo,rawLine,`“${arg1}”은 올바른 주소가 아닙니다.`);
      if(!isValidAddress(addr))return fail(lineNo,rawLine,`${addr}는 범위를 벗어났습니다. ${addressRangeText(addr[0])}만 쓸 수 있습니다.`);
      let outType:OutputType=outBase;
      if(outType==='OUT'){
        if(addr[0]==='T')outType='TON';
        else if(addr[0]==='C')outType='CTU';
      }
      if(!OUTPUT_TYPES[outType].includes(addr[0])){
        return fail(lineNo,rawLine,`${op} ${addr}는 사용할 수 없습니다.`);
      }
      let preset=0;
      if(arg2){
        const mk=/^K?(\d+)$/.exec(arg2);
        if(!mk)return fail(lineNo,rawLine,'설정값은 K30처럼 입력합니다.');
        if(outType!=='TON'&&outType!=='CTU')return fail(lineNo,rawLine,'K 설정값은 타이머(T)와 카운터(C)에만 쓸 수 있습니다.');
        preset=Math.min(Number(mk[1]),36000);
      }else{
        if(outType==='TON')preset=30;
        if(outType==='CTU')preset=5;
      }
      if(!stack.length)return fail(lineNo,rawLine,'출력 명령어 앞에 LD/LDI/LDP/LDF 접점이 필요합니다.');
      if(stack.length>1)return fail(lineNo,rawLine,'출력 전에 열려 있는 블록이 있습니다. ORB 또는 ANB를 확인하세요.');
      if(rungs.length>=MAX_RUNG_COUNT)return fail(lineNo,rawLine,`행은 최대 ${MAX_RUNG_COUNT}개까지 만들 수 있습니다.`);
      const cloned=cloneBlock(stack[0]);
      const out:Output={t:outType,a:addr,p:preset};
      rungs.push({note:pendingNote,cols:cloned.cols,br:cloned.br,out});
      pendingNote='';
      hasOutput=true;
      continue;
    }

    return fail(lineNo,rawLine,`“${op}”는 알 수 없는 명령어입니다.`);
  }

  if(!hasOutput&&stack.length>0){
    if(stack.length>1)return {error:'열려 있는 블록이 닫히지 않았습니다. ORB 또는 ANB를 확인하세요.'};
    if(rungs.length>=MAX_RUNG_COUNT)return {error:`행은 최대 ${MAX_RUNG_COUNT}개까지 만들 수 있습니다.`};
    const cloned=cloneBlock(stack[0]);
    rungs.push({note:pendingNote,cols:cloned.cols,br:cloned.br,out:null});
  }

  if(!rungs.length)return {error:'변환할 명령어가 없습니다. 예: LD X0 / OUT Y20'};
  return {rungs};
}
