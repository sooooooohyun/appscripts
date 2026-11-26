const TZ = "Asia/Seoul";
const SHEET_NAMES = [
  "config","traffic_log","news_accident","events_caution","law_changes",
  "subscribers","mail_log","run_log","holidays","keywords","analysis","quotes"
];
const MAIN_DATA_CACHE_KEY = "daeguTrafficMainDataV3";
const MAX_SOURCE_FETCHES = 18;
const MAX_MIGRATION_ROWS_PER_SHEET = 500;
const DEFAULT_QUOTE_SOURCE = "자체 작성";
var FETCH_CALLS = 0;
var DETAIL_FETCHES = 0;
var LAST_FETCH_AT = 0;
var WEBAPP_URL_WARNED = false;
var CONFIG_CACHE = null;
var KEYWORD_CACHE = {};
var COLLECTION_ISSUES = {excludedNoRoad:0,excludedIrrelevant:0,missingTime:0,
  missingNewsLocation:0,detailFetchErrors:0,accidentFilters:{},sourceResults:[]};

const HEADERS = {
  config:["항목","값"],
  traffic_log:["수집일시","출처","구분","제목","도로구간","사유","시작일","종료일","통제시작시각","통제종료시각","상태","링크","중복키"],
  news_accident:["수집일시","출처","제목","발행일시","지역도로","주의문구","링크","중복키"],
  events_caution:["수집일시","출처","유형","행사명","일자","시간","통제구간","링크","중복키"],
  law_changes:["수집일시","법령명","소관부처","개정구분","공포번호","공포일","시행일","노출종료일","링크","중복키"],
  subscribers:["신청일시","이메일","근무요일","출근시","퇴근시","공휴일수신","동의","상태","토큰"],
  mail_log:["발송일시","구분","수신자","제목","결과","오류"],
  run_log:["실행일시","작업","소스","수집건수","신규건수","오류"],
  holidays:["날짜","이름"],
  keywords:["분류","키워드","비고"],
  analysis:["분석일시","유형","요약문장","도로","구간","시작일시","종료일시",
    "일일시작","일일종료","영향","상태","신뢰도","근거발췌","출처","링크","게시일","중복키"],
  quotes:["글귀","출처","사용여부"]
};

function setupSheets() {
  const ss = SpreadsheetApp.getActive();
  if (!ss) throw new Error("연결된 스프레드시트를 찾을 수 없습니다.");
  let stage="시트 생성";
  try {
    console.log("[setupSheets] 시작");
    SHEET_NAMES.forEach(function(name) {
      let sh = ss.getSheetByName(name);
      if (!sh) sh = ss.insertSheet(name);
      if (sh.getLastRow() === 0) {
        sh.getRange(1,1,1,HEADERS[name].length).setValues([HEADERS[name]]);
      }
    });
    const oldReport=ss.getSheetByName("mail_report");
    if(oldReport) ss.deleteSheet(oldReport);
    stage="구독자 이관";
    console.log("[setupSheets] "+stage);
    migrateSubscribers();
    stage="설정·초기 데이터 준비";
    console.log("[setupSheets] "+stage);
    setupConfig();
    setupKeywordSeeds();
    setupQuoteSeeds();
    stage="서식·유효성 검사";
    console.log("[setupSheets] "+stage);
    setupFormats();
    setupValidations();
    stage="기존 기록 분석 탭 이관";
    console.log("[setupSheets] "+stage);
    const migrated=migrateExistingDataToAnalysis();
    console.log("[setupSheets] 기존 기록 이관 완료: "+JSON.stringify(migrated));
    stage="캐시 정리·완료 기록";
    CacheService.getScriptCache().remove(MAIN_DATA_CACHE_KEY);
    SpreadsheetApp.flush();
    logRun("setup","초기설정",0,0,"");
    console.log("[setupSheets] 완료");
    return "초기 설정이 완료되었습니다.";
  } catch(e) {
    console.error("[setupSheets] "+stage+" 단계 실패: "+(e.stack||e.message));
    throw new Error("setupSheets 실패 ("+stage+"): "+e.message);
  }
}

function setupConfig() {
  CONFIG_CACHE=null;
  const sh = SpreadsheetApp.getActive().getSheetByName("config");
  const existing = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2,1,sh.getLastRow()-1,2).getValues().forEach(function(r) {
      if (r[0]) existing[String(r[0])] = r[1];
    });
  }
  const defaults = {
    "본인이메일":"nyamnaymmm22@gmail.com",
    "관리자이메일":"nyamnaymmm22@gmail.com",
    "보낸이이름":"대구 출퇴근 교통 알리미",
    "웹앱URL":"",
    "공휴일캘린더ID":"",
    "본인출근발송시":"7",
    "본인퇴근발송시":"17",
    "본인발송요일":"월,화,수,목,금",
    "본인공휴일발송":"N",
    "일일신청상한":"30",
    "주의사항일수":"21",
    "법령노출일수":"365",
    "법령시행후추가개월":"6",
    "수집주기분":"30",
    "PDF첨부_본인":"Y",
    "PDF첨부_구독자":"N",
    "사고노출시간":"24",
    "RSS최신허용시간":"24",
    "수집상세최대":"6",
    "최종갱신시각":"",
    "출근시간대":"07~09",
    "퇴근시간대":"17~19",
    "소스URL_공지":"https://car.daegu.go.kr/center/notice",
    "소스URL_돌발":"https://car.daegu.go.kr/metro/outbreak",
    "소스URL_매일RSS":"https://www.imaeil.com/rss?cate=society",
    "소스URL_영남":"https://www.yeongnam.com/web/list.php?sec=sec_01",
    "소스URL_대구일보":"https://www.idaegu.com/news/articleList.html?sc_section_code=S1N1&view_type=sm",
    "소스URL_대구일보RSS":"https://cdn.idaegu.com/rss/gns_S1N1.xml",
    "소스URL_대구MBC":"https://dgmbc.com/LatestNews",
    "소스URL_브레이크뉴스RSS":"https://dk.breaknews.com/rss/rss_news.php",
    "소스URL_경북매일사회":"https://www.kbmaeil.com/list/5",
    "소스URL_경북매일경찰":"https://www.kbmaeil.com/list/38",
    "소스URL_대구교통포털":"https://www.daegu.go.kr/tra/index.do?menu_id=00000336",
    "소스URL_대구시":"https://www.daegu.go.kr/",
    "소스URL_법령":"https://www.law.go.kr/LSW/nwRvsLsPop.do?chrIdx=3&sortIdx=0",
    "소스URL_러닝위키":"https://runningwikii.com/",
    "키워드_사고":"사고,추돌,충돌,전복,넘어짐,교통사고",
    "키워드_지역":"대구,수성구,달서구,북구,동구,서구,남구,중구,달성군"
  };
  const rows = [];
  Object.keys(defaults).forEach(function(k) {
    rows.push([k, existing[k] !== undefined ? existing[k] : defaults[k]]);
  });
  sh.getRange(1,1,1,2).setValues([["항목","값"]]);
  sh.getRange(2,1,rows.length,2).setValues(rows);
  sh.setFrozenRows(1);
  CONFIG_CACHE=null;
}

function setupKeywordSeeds() {
  KEYWORD_CACHE={};
  const sh=SpreadsheetApp.getActive().getSheetByName("keywords");
  if(sh.getLastRow()>1)return;
  const rows=[
    ["유형_사고","사고","사고 뉴스 분류"],["유형_사고","추돌","사고 뉴스 분류"],
    ["유형_사고","충돌","사고 뉴스 분류"],["유형_사고","전복","사고 뉴스 분류"],
    ["유형_사고","화재","사고 뉴스 분류"],["유형_사고","보행자 사고","사고 뉴스 분류"],
    ["유형_사고","교통사고","사고 뉴스 분류"],["유형_공사","공사",""],
    ["유형_공사","포장",""],["유형_공사","보수",""],["유형_집회","집회",""],
    ["유형_행사","마라톤",""],["유형_행사","대회",""],["유형_행사","행사",""],
    ["유형_통제","통제",""],["유형_통제","점검",""],["유형_기상","눈",""],
    ["유형_기상","비",""],["유형_기상","결빙",""],["유형_기상","안개",""],
    ["영향","전면통제",""],["영향","부분통제",""],["영향","차로감소",""],
    ["영향","우회",""],["영향","서행",""],["영향","정체",""],
    ["지역","중구","대구 구·군"],["지역","동구","대구 구·군"],
    ["지역","서구","대구 구·군"],["지역","남구","대구 구·군"],
    ["지역","북구","대구 구·군"],["지역","수성구","대구 구·군"],
    ["지역","달서구","대구 구·군"],["지역","달성군","대구 구·군"],
    ["지역","군위군","대구 구·군"],["도로","신천대로","초기 도로명"],
    ["도로","달구벌대로","초기 도로명"],["도로","국채보상로","초기 도로명"],
    ["도로","동대구로","초기 도로명"],["도로","중앙대로","초기 도로명"],
    ["도로","앞산순환로","초기 도로명"],["도로","신천동로","초기 도로명"],
    ["도로","수성로","초기 도로명"],["도로","대명로","초기 도로명"]
  ];
  sh.getRange(2,1,rows.length,3).setValues(rows);
}

function setupQuoteSeeds() {
  const sh=SpreadsheetApp.getActive().getSheetByName("quotes");
  if(sh.getLastRow()>1)return;
  const lines=[
    "오늘의 작은 준비가 내일의 여유가 됩니다.",
    "천천히 가도 방향이 맞으면 충분합니다.",
    "좋은 하루는 자신을 아끼는 마음에서 시작됩니다.",
    "잠깐의 쉼도 앞으로 나아가는 힘이 됩니다.",
    "오늘 할 수 있는 한 가지에 마음을 모아 보세요.",
    "따뜻한 말 한마디가 하루의 분위기를 바꿉니다.",
    "서두르지 않는 마음이 더 넓은 길을 보여 줍니다.",
    "작은 성실함이 큰 믿음으로 자랍니다.",
    "오늘의 친절은 생각보다 멀리 퍼집니다.",
    "잠시 멈춰 숨을 고르면 다시 길이 보입니다.",
    "완벽하지 않아도 꾸준한 하루는 빛납니다.",
    "좋은 일은 작은 기대에서 자라나기도 합니다.",
    "나에게 건네는 다정한 말도 꼭 필요합니다.",
    "한 걸음의 용기가 새로운 길을 엽니다.",
    "오늘의 평온을 지키는 것도 멋진 성취입니다.",
    "조금씩 쌓인 노력이 어느새 든든한 힘이 됩니다.",
    "맑은 마음은 복잡한 길에서도 기준이 됩니다.",
    "서로의 속도를 존중하면 함께 갈 수 있습니다.",
    "힘든 순간에도 당신은 잘 해내고 있습니다.",
    "오늘 만나는 작은 기쁨을 놓치지 마세요.",
    "좋은 선택은 자신을 돌보는 데서 시작됩니다.",
    "잠깐의 여유가 생각을 한결 가볍게 합니다.",
    "새로운 하루에는 새로운 가능성이 함께 옵니다.",
    "꾸준함은 조용하지만 믿음직한 힘입니다.",
    "친절한 마음은 돌아오는 길도 따뜻하게 합니다.",
    "오늘의 경험은 내일의 지혜가 됩니다.",
    "잘 쉬는 사람은 다시 힘차게 걸을 수 있습니다.",
    "당신의 노력은 보이지 않는 곳에서도 자라고 있습니다.",
    "한 번에 하나씩 해도 충분히 앞으로 갑니다.",
    "마음에 여백을 두면 좋은 생각이 찾아옵니다.",
    "오늘의 안전한 한 걸음이 가장 중요합니다.",
    "작은 변화도 삶을 더 편안하게 만들 수 있습니다.",
    "스스로를 믿는 마음이 길을 이어 줍니다.",
    "기분 좋은 인사는 하루를 여는 열쇠가 됩니다.",
    "조급함 대신 차분함을 선택해도 괜찮습니다.",
    "당신이 건넨 배려는 누군가의 힘이 됩니다.",
    "오늘의 목표는 어제보다 조금 나아지는 것입니다.",
    "밝은 마음은 어려운 일에도 틈을 만듭니다.",
    "충분히 애쓴 하루라면 그것으로 값집니다.",
    "작은 웃음 하나가 긴 하루를 가볍게 합니다.",
    "마음이 가는 좋은 일을 오늘 하나 실천해 보세요.",
    "꾸준히 걷는 길 끝에는 분명 변화가 있습니다.",
    "서로 돕는 마음이 더 안전한 하루를 만듭니다.",
    "당신의 하루에도 편안한 순간이 찾아오길 바랍니다.",
    "배움은 매일의 작은 질문에서 시작됩니다.",
    "지금의 성실함이 미래의 자신을 돕습니다.",
    "좋은 마음을 나누면 기쁨도 넓어집니다.",
    "힘을 아끼는 것도 현명한 선택입니다.",
    "차분히 살핀 길이 더 안전한 길입니다.",
    "오늘의 작은 용기가 내일의 자신감을 만듭니다.",
    "하루의 끝에 수고한 자신을 다정히 바라보세요.",
    "편안한 호흡이 바쁜 마음을 가라앉힙니다.",
    "좋은 하루는 거창한 일보다 작은 순간에 있습니다.",
    "한 번 더 확인하는 습관이 안전을 지켜 줍니다.",
    "모르는 길도 천천히 살피면 익숙해집니다.",
    "당신의 진심은 꾸준한 행동으로 전해집니다.",
    "오늘은 어제와 다른 좋은 가능성을 품고 있습니다.",
    "잠깐의 감사가 평범한 하루를 특별하게 합니다.",
    "마음을 나누면 무거운 길도 가벼워집니다.",
    "자신의 속도로 가는 하루를 응원합니다."
  ];
  sh.getRange(2,1,lines.length,3).setValues(lines.map(function(line){
    return [line,DEFAULT_QUOTE_SOURCE,"Y"];
  }));
}

function setColumnFormatByHeader(sheetName,header,format) {
  const sh=SpreadsheetApp.getActive().getSheetByName(sheetName);
  if(!sh||sh.getLastRow()<1)return;
  const map=getHeaderMap(sh);
  const index=map[header];
  if(index===undefined)return;
  sh.getRange(2,index+1,Math.max(sh.getMaxRows()-1,1),1).setNumberFormat(format);
}

function setupFormats() {
  const ss = SpreadsheetApp.getActive();
  const dateTimeSheets = {
    traffic_log:[1], news_accident:[1,4], mail_log:[1], run_log:[1]
  };
  Object.keys(dateTimeSheets).forEach(function(name) {
    const sh = ss.getSheetByName(name);
    dateTimeSheets[name].forEach(function(col) {
      sh.getRange(2,col,Math.max(sh.getMaxRows()-1,1),1).setNumberFormat("yyyy-mm-dd hh:mm");
    });
  });
  [["traffic_log",7,8],["news_accident",4,4],["events_caution",5,5],
   ["law_changes",6,8],["holidays",1,1]].forEach(function(x) {
    const sh=ss.getSheetByName(x[0]);
    if (!sh) return;
    sh.getRange(2,x[1],Math.max(sh.getMaxRows()-1,1),x[2]-x[1]+1).setNumberFormat(x[1]===5 ? "yyyy-mm-dd" : "yyyy-mm-dd");
  });
  Object.keys(HEADERS).forEach(function(name) {
    const sh=ss.getSheetByName(name);
    if (!sh) return;
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1,HEADERS[name].length);
  });
  setColumnFormatByHeader("analysis","분석일시","yyyy-mm-dd hh:mm");
  setColumnFormatByHeader("analysis","게시일","yyyy-mm-dd hh:mm");
  setColumnFormatByHeader("subscribers","신청일시","yyyy-mm-dd hh:mm");
}

function setupValidations() {
  const ss=SpreadsheetApp.getActive();
  let sh=ss.getSheetByName("subscribers");
  if (sh&&sh.getLastRow()>0) {
    const map=getHeaderMap(sh);
    setListValidation(sh,map["공휴일수신"],["Y","N"]);
    setListValidation(sh,map["상태"],["대기","활성","해지"]);
  }
  sh=ss.getSheetByName("traffic_log");
  if (sh&&sh.getLastRow()>0) {
    const map=getHeaderMap(sh);
    setListValidation(sh,map["상태"],["신규","유지","종료"]);
  }
}

function getHeaderMap(sh) {
  const map={};
  if(!sh||sh.getLastRow()<1||sh.getLastColumn()<1)return map;
  sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].forEach(function(value,index){
    const header=String(value||"").trim();
    if(header)map[header]=index;
  });
  return map;
}

function getHeaderValue(row,map,name,aliases) {
  let index=map[name];
  if(index===undefined&&aliases) {
    for(let i=0;i<aliases.length&&index===undefined;i++)index=map[aliases[i]];
  }
  return index===undefined?"":row[index];
}

function setListValidation(sh,columnIndex,values) {
  if(columnIndex===undefined)return;
  sh.getRange(2,columnIndex+1,Math.max(sh.getMaxRows()-1,1),1)
    .clearDataValidations()
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(values).build());
}

function getSubscriberEntries() {
  const sh=SpreadsheetApp.getActive().getSheetByName("subscribers");
  if(!sh||sh.getLastRow()<2)return [];
  const map=getHeaderMap(sh);
  const required=["이메일","출근시","퇴근시","공휴일수신","동의","상태","토큰"];
  required.forEach(function(name){
    if(map[name]===undefined)throw new Error("subscribers 헤더 누락: "+name);
  });
  if(map["근무요일"]===undefined&&map["출근요일"]===undefined)
    throw new Error("subscribers 헤더 누락: 근무요일");
  const rows=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
  return rows.map(function(row,index){
    const inHourValue=String(getHeaderValue(row,map,"출근시")||"").trim();
    const outHourValue=String(getHeaderValue(row,map,"퇴근시")||"").trim();
    return {
      rowNumber:index+2,
      submittedAt:getHeaderValue(row,map,"신청일시"),
      email:String(getHeaderValue(row,map,"이메일")||"").trim().toLowerCase(),
      workDays:String(getHeaderValue(row,map,"근무요일",["출근요일"])||""),
      inHour:inHourValue===""?NaN:Number(inHourValue),
      outHour:outHourValue===""?NaN:Number(outHourValue),
      weekendHoliday:String(getHeaderValue(row,map,"공휴일수신")||"N"),
      consent:String(getHeaderValue(row,map,"동의")||""),
      status:String(getHeaderValue(row,map,"상태")||""),
      token:String(getHeaderValue(row,map,"토큰")||"")
    };
  });
}

function writeSubscriberRecord(record,rowNumber) {
  const sh=SpreadsheetApp.getActive().getSheetByName("subscribers");
  if(!sh)throw new Error("subscribers 시트가 없습니다");
  const map=getHeaderMap(sh);
  const valuesByName={
    "신청일시":record.submittedAt,"이메일":record.email,"근무요일":record.workDays,
    "출근요일":record.workDays,"출근시":record.inHour,"퇴근시":record.outHour,
    "공휴일수신":record.weekendHoliday,"동의":record.consent,
    "상태":record.status,"토큰":record.token
  };
  const row=new Array(sh.getLastColumn()).fill("");
  Object.keys(valuesByName).forEach(function(header){
    if(map[header]!==undefined)row[map[header]]=valuesByName[header];
  });
  const target=rowNumber||sh.getLastRow()+1;
  sh.getRange(target,1,1,row.length).setValues([row]);
  return target;
}

function migrateSubscribers() {
  const sh=SpreadsheetApp.getActive().getSheetByName("subscribers");
  if(!sh)throw new Error("subscribers 시트가 없습니다");
  if(sh.getLastRow()<1) {
    sh.getRange(1,1,1,HEADERS.subscribers.length).setValues([HEADERS.subscribers]);
    setupValidations();
    return "새 subscribers 헤더를 만들었습니다.";
  }
  const oldHeaders=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0]
    .map(function(value){return String(value||"").trim();});
  const map={};
  oldHeaders.forEach(function(header,index){if(header)map[header]=index;});
  if(map["근무요일"]===undefined&&map["출근요일"]===undefined) {
    throw new Error("출근요일 또는 근무요일 헤더가 없어 자동 이관할 수 없습니다.");
  }
  const lastRow=sh.getLastRow();
  const oldRows=lastRow>1?sh.getRange(2,1,lastRow-1,sh.getLastColumn()).getValues():[];
  const known=HEADERS.subscribers.concat(["출근요일","퇴근요일"]);
  const extraHeaders=oldHeaders.filter(function(header){
    return header&&known.indexOf(header)<0;
  });
  const outputHeaders=HEADERS.subscribers.concat(extraHeaders);
  const outputRows=oldRows.map(function(row){
    const workDays=getHeaderValue(row,map,"근무요일",["출근요일"]);
    const mapped={
      "신청일시":getHeaderValue(row,map,"신청일시"),
      "이메일":getHeaderValue(row,map,"이메일"),
      "근무요일":workDays,
      "출근시":getHeaderValue(row,map,"출근시"),
      "퇴근시":getHeaderValue(row,map,"퇴근시"),
      "공휴일수신":getHeaderValue(row,map,"공휴일수신"),
      "동의":getHeaderValue(row,map,"동의"),
      "상태":getHeaderValue(row,map,"상태"),
      "토큰":getHeaderValue(row,map,"토큰")
    };
    const converted=HEADERS.subscribers.map(function(header){return mapped[header];});
    extraHeaders.forEach(function(header){converted.push(getHeaderValue(row,map,header));});
    return converted;
  });
  const retiredColumn=map["퇴근요일"];
  if(retiredColumn!==undefined)sh.deleteColumn(retiredColumn+1);
  sh.clearContents();
  const matrix=[outputHeaders].concat(outputRows);
  sh.getRange(1,1,matrix.length,outputHeaders.length).setValues(matrix);
  sh.setFrozenRows(1);
  setupFormats();
  setupValidations();
  logRun("migration","subscribers",outputRows.length,outputRows.length,
    "출근요일을 근무요일로 사용; 퇴근요일 열 제거");
  return outputRows.length+"건 이관 완료: 출근요일을 근무요일로 사용하고 퇴근요일 열을 제거했습니다.";
}

function checkSetup() {
  const ss=SpreadsheetApp.getActive();
  const problems=[];
  SHEET_NAMES.forEach(function(name) {
    const sh=ss.getSheetByName(name);
    if (!sh) problems.push("없음: "+name);
    else if(name==="subscribers") {
      const actual=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0];
      HEADERS.subscribers.forEach(function(header){
        if(actual.indexOf(header)<0&&!(header==="근무요일"&&actual.indexOf("출근요일")>=0)) {
          problems.push("subscribers 헤더 누락: "+header);
        }
      });
      if(actual.indexOf("퇴근요일")>=0)problems.push("subscribers 구형 헤더입니다. migrateSubscribers()를 실행하세요.");
    }
    else {
      const actual=sh.getRange(1,1,1,HEADERS[name].length).getValues()[0];
      if (JSON.stringify(actual)!==JSON.stringify(HEADERS[name])) problems.push("헤더 불일치: "+name);
    }
  });
  const cfg=getConfig();
  ["본인이메일","관리자이메일","보낸이이름","본인출근발송시","본인퇴근발송시"].forEach(function(k){
    if (!cfg[k]) problems.push("필수 config 누락: "+k);
  });
  if([15,30].indexOf(Number(cfg["수집주기분"]||30))<0) problems.push("수집주기분은 15 또는 30이어야 합니다");
  ["PDF첨부_본인","PDF첨부_구독자"].forEach(function(k){
    if(["Y","N"].indexOf(cfg[k])<0) problems.push(k+" 값은 Y 또는 N이어야 합니다");
  });
  if (cfg["공휴일캘린더ID"]) {
    try { CalendarApp.getCalendarById(cfg["공휴일캘린더ID"]).getName(); }
    catch(e) { problems.push("캘린더 조회 실패: "+e.message); }
  } else problems.push("캘린더 ID 미설정");
  logRun("check","설정점검",0,0,problems.join(" / "));
  return problems.length ? problems.join("\n") : "모든 필수 설정과 헤더를 확인했습니다.";
}

function getConfig() {
  if(CONFIG_CACHE)return Object.assign({},CONFIG_CACHE);
  const sh=SpreadsheetApp.getActive().getSheetByName("config");
  const out={};
  if (!sh || sh.getLastRow()<2) return out;
  sh.getRange(2,1,sh.getLastRow()-1,2).getValues().forEach(function(r){
    if (r[0]) out[String(r[0])]=String(r[1]||"").trim();
  });
  CONFIG_CACHE=out;
  return Object.assign({},out);
}

function nowKst() { return new Date(Utilities.formatDate(new Date(),TZ,"yyyy-MM-dd'T'HH:mm:ssXXX")); }
function todayStart() {
  const s=Utilities.formatDate(new Date(),TZ,"yyyy-MM-dd");
  return new Date(s+"T00:00:00+09:00");
}
function fmtDate(d) { return d ? Utilities.formatDate(d,TZ,"yyyy-MM-dd") : ""; }
function fmtDateTime(d) { return d ? Utilities.formatDate(d,TZ,"yyyy-MM-dd HH:mm") : ""; }
function parseDateLoose(s) {
  if (!s) return null;
  s=String(s).replace(/년/g,"-").replace(/월/g,"-").replace(/일/g,"").replace(/\./g,"-")
    .replace(/\s*-\s*/g,"-").replace(/\s+/g," ").trim();
  const m=s.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return null;
  return new Date(m[1]+"-"+("0"+m[2]).slice(-2)+"-"+("0"+m[3]).slice(-2)+"T00:00:00+09:00");
}

function defaultKeywordRows() {
  return [
    ["유형_사고","사고"],["유형_사고","추돌"],["유형_사고","충돌"],
    ["유형_사고","전복"],["유형_사고","화재"],["유형_사고","보행자 사고"],
    ["유형_사고","교통사고"],["유형_공사","공사"],["유형_공사","포장"],
    ["유형_공사","보수"],["유형_집회","집회"],["유형_행사","마라톤"],
    ["유형_행사","대회"],["유형_행사","행사"],["유형_통제","통제"],
    ["유형_통제","점검"],["유형_기상","눈"],["유형_기상","비"],
    ["유형_기상","결빙"],["유형_기상","안개"],["영향","전면통제"],
    ["영향","부분통제"],["영향","차로감소"],["영향","우회"],
    ["영향","서행"],["영향","정체"],["지역","중구"],["지역","동구"],
    ["지역","서구"],["지역","남구"],["지역","북구"],["지역","수성구"],
    ["지역","달서구"],["지역","달성군"],["지역","군위군"],
    ["도로","신천대로"],["도로","달구벌대로"],["도로","국채보상로"],
    ["도로","동대구로"],["도로","중앙대로"],["도로","앞산순환로"],
    ["도로","신천동로"],["도로","수성로"],["도로","대명로"]
  ];
}

function getKeywordValues(category) {
  if(Object.prototype.hasOwnProperty.call(KEYWORD_CACHE,category))
    return KEYWORD_CACHE[category].slice();
  const defaults=defaultKeywordRows().filter(function(row){return row[0]===category;})
    .map(function(row){return row[1];});
  try {
    const sh=SpreadsheetApp.getActive().getSheetByName("keywords");
    if(!sh||sh.getLastRow()<2) {
      KEYWORD_CACHE[category]=defaults;
      return defaults.slice();
    }
    const map=getHeaderMap(sh);
    if(map["분류"]===undefined||map["키워드"]===undefined) {
      KEYWORD_CACHE[category]=defaults;
      return defaults.slice();
    }
    const rows=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
    const values=rows.filter(function(row){
      return String(row[map["분류"]]||"").trim()===category&&String(row[map["키워드"]]||"").trim();
    }).map(function(row){return String(row[map["키워드"]]).trim();});
    KEYWORD_CACHE[category]=values.length?values:defaults;
    return KEYWORD_CACHE[category].slice();
  } catch(e) {
    console.warn("[keywords] 키워드 탭 읽기 실패: "+e.message);
    KEYWORD_CACHE[category]=defaults;
    return defaults.slice();
  }
}

function asKstDate(value) {
  if(value instanceof Date)return isNaN(value.getTime())?null:new Date(value.getTime());
  const text=String(value||"").trim();
  const full=text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if(full) {
    return new Date(full[1]+"-"+("0"+full[2]).slice(-2)+"-"+("0"+full[3]).slice(-2)+
      "T"+("0"+(full[4]||0)).slice(-2)+":"+("0"+(full[5]||0)).slice(-2)+":"+
      ("0"+(full[6]||0)).slice(-2)+"+09:00");
  }
  const parsed=new Date(text);
  return isNaN(parsed.getTime())?null:parsed;
}

function addCalendarDays(date,days) {
  const parts=fmtDate(date).split("-");
  return new Date(Date.UTC(+parts[0],+parts[1]-1,+parts[2]+days,-9,0,0));
}

function resolveIncidentDay(day,month,year,publishedAt) {
  const published=asKstDate(publishedAt);
  if(year===undefined&&!published)return null;
  const publishedParts=published?fmtDate(published).split("-"):null;
  let resolvedYear=year===undefined?Number(publishedParts[0]):year;
  let resolvedMonth=month===undefined?Number(publishedParts[1])-1:month-1;
  let resolvedDay=day;
  if(month===undefined&&published&&day<Number(publishedParts[2])&&
    Number(publishedParts[2])-day>15) {
    resolvedMonth++;
  }
  return new Date(Date.UTC(resolvedYear,resolvedMonth,resolvedDay,-9,0,0));
}

function nextWeekdayDate(publishedAt,weekday) {
  const published=asKstDate(publishedAt);
  if(!published)return null;
  const parts=fmtDate(published).split("-");
  const dayIndex=new Date(Date.UTC(+parts[0],+parts[1]-1,+parts[2])).getUTCDay();
  let delta=(weekday-dayIndex+7)%7;
  if(delta===0)delta=7;
  return addCalendarDays(published,delta);
}

function parseIncidentDates(text,publishedAt,referenceNow) {
  const source=String(text||"");
  const published=asKstDate(publishedAt);
  const repeat=source.match(/매주\s*(월요일|화요일|수요일|목요일|금요일|토요일|일요일)|주말마다|평일\s*(?:야간|주간|저녁)?/);
  if(repeat) {
    if(!published)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    const dayMap={"일요일":0,"월요일":1,"화요일":2,"수요일":3,"목요일":4,"금요일":5,"토요일":6};
    let start;
    let repeatLabel=repeat[0];
    if(repeat[0]==="주말마다"||repeat[0].indexOf("주말")>=0) {
      start=nextWeekdayDate(published,6);
      repeatLabel="주말마다";
    } else if(repeat[0].indexOf("평일")===0) {
      start=nextWeekdayDate(published,1);
      repeatLabel=repeat[0].trim();
    } else {
      const weekday=dayMap[repeat[1]];
      start=nextWeekdayDate(published,weekday);
    }
    return {startDate:start,endDate:new Date(start.getTime()),estimated:false,repeat:repeatLabel,
      basis:repeatLabel+" (게시일 기준 다음 일정)"};
  }
  if(/이번\s*주말/.test(source)) {
    if(!published)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    const saturday=nextWeekdayDate(published,6);
    const sunday=addCalendarDays(saturday,1);
    return {startDate:saturday,endDate:sunday,estimated:false,repeat:"이번 주말",
      basis:"이번 주말 (게시일 기준)"};
  }
  const relative=source.match(/모레|내일|오늘|이날/);
  if(relative) {
    if(!published)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    const offset=relative[0]==="모레"?2:relative[0]==="내일"?1:0;
    const date=addCalendarDays(published,offset);
    return {startDate:date,endDate:new Date(date.getTime()),estimated:false,repeat:"",
      basis:relative[0]+" (게시일 "+fmtDate(published)+")"};
  }

  let match=source.match(/(20\d{2})\s*[./년-]\s*(\d{1,2})\s*[./월-]\s*(\d{1,2})일?/);
  if(match) {
    const date=resolveIncidentDay(+match[3],+match[2],+match[1],published);
    return {startDate:date,endDate:new Date(date.getTime()),estimated:false,repeat:"",
      basis:match[0]};
  }
  match=source.match(/(\d{1,2})\s*[./]\s*(\d{1,2})\s*(?:일)?\s*(?:~|∼|～|－|–|-|부터)\s*(?:(\d{1,2})\s*[./]\s*)?(\d{1,2})\s*일?(?:까지)?/);
  if(match) {
    const start=resolveIncidentDay(+match[2],+match[1],undefined,published);
    const endMonth=match[3]?+match[3]:+match[1];
    const end=resolveIncidentDay(+match[4],endMonth,undefined,published);
    if(!start||!end)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    return {startDate:start,endDate:end,estimated:false,repeat:"",basis:match[0]};
  }
  match=source.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일?\s*(?:부터|~|∼|～|－|–|-)\s*(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일(?:까지)?/);
  if(match) {
    const start=resolveIncidentDay(+match[2],+match[1],undefined,published);
    const end=resolveIncidentDay(+match[4],match[3]?+match[3]:+match[1],undefined,published);
    if(!start||!end)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    return {startDate:start,endDate:end,estimated:false,repeat:"",basis:match[0]};
  }
  match=source.match(/(\d{1,2})\s*일\s*부터\s*(\d{1,2})\s*일까지/);
  if(!match)match=source.match(/(\d{1,2})\s*일?\s*(?:~|∼|～|－|–|-)\s*(\d{1,2})\s*일(?:까지)?/);
  if(match) {
    const start=resolveIncidentDay(+match[1],undefined,undefined,published);
    const end=resolveIncidentDay(+match[2],undefined,undefined,published);
    if(!start||!end)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    return {startDate:start,endDate:end,estimated:false,repeat:"",basis:match[0]};
  }
  match=source.match(/(\d{1,2})\s*(?:일부터|일\s*부터|일?\s*(?:~|∼|～|－|–|-))\s*(\d{1,2})\s*일까지?/);
  if(match) {
    const start=resolveIncidentDay(+match[1],undefined,undefined,published);
    const end=resolveIncidentDay(+match[2],undefined,undefined,published);
    if(!start||!end)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    return {startDate:start,endDate:end,estimated:false,repeat:"",basis:match[0]};
  }
  match=source.match(/오는\s*(\d{1,2})\s*일|(\d{1,2})\s*일(?=\s*(?:오전|오후|새벽|아침|낮|저녁|밤|부터|~|∼|～|－|–|-))/);
  if(match) {
    const day=+(match[1]||match[2]);
    const date=resolveIncidentDay(day,undefined,undefined,published);
    if(!date)return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
    return {startDate:date,endDate:new Date(date.getTime()),estimated:false,repeat:"",
      basis:match[0]};
  }
  return {startDate:null,endDate:null,estimated:false,repeat:"",basis:""};
}

function parseIncidentTime(text) {
  const source=String(text||"");
  if(/종일|하루\s*종일/.test(source)) {
    return {start:"00:00",end:"23:59",label:"종일",allDay:true,basis:"종일"};
  }
  const token="(?:오전|오후|새벽|아침|낮|저녁|밤)?\\s*\\d{1,2}(?:\\s*시(?:\\s*\\d{1,2}\\s*분?)?|[:：]\\d{2})";
  const range=new RegExp("("+token+")\\s*(?:부터|~|∼|～|－|–|-)\\s*("+token+")(?:\\s*까지)?");
  let match=source.match(range);
  if(match) {
    const start=normalizeTime(match[1]),end=normalizeTime(match[2]);
    if(start&&end)return {start:start,end:end,label:start+"~"+end,allDay:false,basis:match[0]};
  }
  if(/정오부터/.test(source))return {start:"12:00",end:"",label:"12:00부터",allDay:false,basis:"정오부터"};
  match=source.match(new RegExp(token+"\\s*(?:께|쯤|경|경에)?"));
  if(match) {
    const time=normalizeTime(match[0]);
    if(time)return {start:time,end:"",label:time+"께",allDay:false,basis:match[0]};
  }
  if(/야간|밤새/.test(source))return {start:"",end:"",label:"야간",allDay:false,basis:(source.match(/야간|밤새/)||[])[0]};
  if(/주간/.test(source))return {start:"",end:"",label:"주간",allDay:false,basis:"주간"};
  return {start:"",end:"",label:"",allDay:false,basis:""};
}

function keywordMatch(text,category) {
  const source=String(text||"");
  return getKeywordValues(category).filter(function(keyword){return source.indexOf(keyword)>=0;});
}

function classifyIncident(text,typeHint) {
  const source=String(text||"");
  if(typeHint==="사고"||keywordMatch(source,"유형_사고").length)return "사고";
  if(typeHint==="집회"||keywordMatch(source,"유형_집회").length)return "집회";
  if(typeHint==="행사"||keywordMatch(source,"유형_행사").length)return "행사";
  if(typeHint==="공사"||keywordMatch(source,"유형_공사").length)return "공사";
  if(typeHint==="기상"||keywordMatch(source,"유형_기상").length)return "기상";
  if(typeHint==="통제"||keywordMatch(source,"유형_통제").length)return "통제";
  if(typeHint)return typeHint;
  return "기타";
}

function extractIncidentLocation(text,learnRoads) {
  const source=String(text||"").replace(/\s+/g," ");
  const roadCandidates=source.match(/[가-힣0-9·]{2,12}(?:순환도로|고속도로|대로|로|길|IC|교차로|터널|대교)/g)||[];
  const known=getKeywordValues("도로");
  let road="";
  for(let i=0;i<known.length;i++) {
    if(source.indexOf(known[i])>=0){road=known[i];break;}
  }
  if(!road) {
    road=roadCandidates.find(function(candidate){
      return isLikelyRoadName(candidate);
    })||"";
  }
  const districts=getKeywordValues("지역");
  const district=districts.find(function(value){return source.indexOf(value)>=0;})||"";
  let section="";
  const area=source.match(/(?:교차로|IC|터널|대교|나들목)\s*(?:인근|부근|방면|일대)?|[가-힣0-9·]{2,12}\s*(?:에서|부터|까지)\s*[가-힣0-9·]{2,12}/);
  if(area)section=area[0].trim();
  if(road) {
    if(learnRoads!==false)learnRoadKeywords(source,"분석");
    const nearby=/부근|일대|구간|방면/.test(source)?
      ((source.match(/[가-힣0-9·]{2,20}(?:부근|일대|구간|방면)/)||[])[0]||""):"";
    return {road:road,section:section||nearby,district:district};
  }
  return {road:district?district+" 일원":"",section:section,district:district};
}

function learnRoadKeywords(text,source) {
  const candidates=String(text||"").match(/[가-힣0-9·]{2,12}(?:순환도로|고속도로|대로|로|길|IC|교차로|터널|대교)/g)||[];
  if(typeof SpreadsheetApp==="undefined")return 0;
  const sh=SpreadsheetApp.getActive().getSheetByName("keywords");
  if(!sh)return 0;
  const existing=getKeywordValues("도로");
  const rows=[];
  candidates.forEach(function(value){
    const road=value.trim();
    if(!isLikelyRoadName(road)||existing.indexOf(road)>=0)return;
    rows.push(["도로",road,"자동 학습: "+source]);
    existing.push(road);
  });
  if(rows.length) {
    sh.getRange(sh.getLastRow()+1,1,rows.length,3).setValues(rows);
    KEYWORD_CACHE["도로"]=existing;
  }
  return rows.length;
}

function isLikelyRoadName(value) {
  const road=String(value||"").trim();
  return road.length>=3&&
    /(?:순환도로|고속도로|대로|로|길|IC|교차로|터널|대교)$/.test(road)&&
    !/^\d+차로$/.test(road)&&
    !/^(?:도로|차로|통제|공사|정체|예정|발생|관련|원인|주변|사고|제공|운영|예상|당부|대응|이용|추진|개최|진행|신청|이번|내년|지난|교통|안내|구간)/.test(road);
}

function extractEvidence(text,type) {
  const clean=String(text||"").replace(/\s+/g," ").trim();
  const sentences=clean.split(/(?<=[.!?。])\s+|(?<=다)\s+/);
  const relevant=sentences.filter(function(sentence){
    return sentence&&(/도로|대로|로에서|교차로|IC|터널|구간|사고|추돌|충돌|공사|통제|마라톤|집회|행사|차로|우회|서행|정체/.test(sentence));
  });
  const chosen=(relevant.length?relevant:sentences).slice(0,2).map(function(sentence){
    return sentence.length>120?sentence.substring(0,117)+"…":sentence;
  });
  return chosen.join(" ");
}

function formatAnalysisDate(date) {
  return date?Utilities.formatDate(date,TZ,"yyyy-MM-dd"):"";
}

function formatAnalysisDateTime(date) {
  return date?Utilities.formatDate(date,TZ,"yyyy-MM-dd HH:mm"):"";
}

function combineAnalysisDateTime(date,time,isEnd) {
  if(!date)return "";
  const day=formatAnalysisDate(date);
  if(!time)return "";
  return day+" "+time;
}

function deriveIncidentStatus(dateInfo,timeInfo,referenceNow) {
  const now=asKstDate(referenceNow)||nowKst();
  if(!dateInfo||!dateInfo.startDate)return "기간불명";
  const startDay=formatAnalysisDate(dateInfo.startDate);
  const endDay=formatAnalysisDate(dateInfo.endDate||dateInfo.startDate);
  const today=formatAnalysisDate(now);
  if(dateInfo.endDate&&endDay<today)return "종료";
  if(startDay>today)return "예정";
  if(startDay<today&&endDay>=today) {
    if(timeInfo&&timeInfo.start&&timeInfo.end) {
      const end=asKstDate(endDay+" "+timeInfo.end);
      return end&&end.getTime()<now.getTime()?"종료":"진행중";
    }
    return "진행중";
  }
  if(timeInfo&&timeInfo.allDay) {
    const end=asKstDate(endDay+" 23:59");
    return end&&end.getTime()<now.getTime()?"종료":"진행중";
  }
  if(timeInfo&&timeInfo.start) {
    const start=asKstDate(startDay+" "+timeInfo.start);
    if(start&&start.getTime()>now.getTime())return "예정";
    if(timeInfo.end) {
      const end=asKstDate(endDay+" "+timeInfo.end);
      return end&&end.getTime()<now.getTime()?"종료":"진행중";
    }
    return "기간불명";
  }
  return "기간불명";
}

function extractIncidentImpact(text,type) {
  const source=String(text||"");
  const impactKeywords=getKeywordValues("영향");
  const matches=impactKeywords.filter(function(word){return source.indexOf(word)>=0;});
  if(matches.indexOf("전면통제")>=0)return "전면 통제";
  if(matches.indexOf("부분통제")>=0)return "부분 통제";
  if(matches.indexOf("차로감소")>=0||/차로.{0,6}(?:감소|줄)/.test(source))return "차로 감소";
  if(matches.indexOf("우회")>=0)return "우회 안내";
  if(matches.indexOf("서행")>=0)return "서행 안내";
  if(matches.indexOf("정체")>=0)return "정체 예상";
  if(type==="사고")return "사고 보도 · 주의";
  if(type==="공사"&&/통제|공사/.test(source))return "공사 관련 통제";
  if((type==="행사"||type==="집회")&&/통제/.test(source))return "행사 통제";
  return "영향 확인 필요";
}

function buildAnalysisSummary(type,location,dateInfo,timeInfo,impact) {
  const place=location.road===location.district+" 일원"?location.road:
    [location.district,location.road].filter(Boolean).join(" ");
  const section=location.section?(" "+location.section):"";
  const date=dateInfo&&dateInfo.startDate?formatAnalysisDate(dateInfo.startDate):"";
  const endDate=dateInfo&&dateInfo.endDate?formatAnalysisDate(dateInfo.endDate):date;
  const dateLabel=date?(date===endDate?date:date+"~"+endDate):"기간 확인 필요";
  const time=timeInfo&&timeInfo.label?timeInfo.label:"시간 확인 필요";
  if(type==="사고") {
    const event=/(추돌|충돌|전복|화재|보행자 사고|사고)/.exec(location.evidence||"");
    const eventName=event?(/사고/.test(event[0])?event[0]:event[0]+" 사고"):"사고";
    return (timeInfo&&timeInfo.start?timeInfo.start+"께 ":"")+
      (place||"대구 지역")+" "+eventName+" → 이 일대를 지나실 때 주의하세요";
  }
  return dateLabel+" "+time+" "+(place||"위치 확인 필요")+section+
    " "+type+" · "+impact;
}

function parseIncidentFacts(text,publishedAt,referenceNow,typeHint,learnRoads) {
  const source=String(text||"").replace(/\s+/g," ").trim();
  const type=classifyIncident(source,typeHint);
  const published=asKstDate(publishedAt);
  const dates=parseIncidentDates(source,publishedAt,referenceNow);
  if(type==="사고"&&!dates.startDate&&published) {
    dates.startDate=new Date(published.getFullYear(),published.getMonth(),published.getDate());
    dates.endDate=new Date(dates.startDate.getTime());
    dates.basis="게시일 기준";
    dates.estimated=false;
  }
  const time=parseIncidentTime(source);
  const location=extractIncidentLocation(source,learnRoads);
  location.evidence=source;
  const status=deriveIncidentStatus(dates,time,referenceNow);
  const required=[!!dates.startDate,!!time.start||!!time.allDay,!!location.road];
  const confidence=dates.estimated?"하":required.every(Boolean)?"상":
    required.filter(Boolean).length>=2?"중":"하";
  const impact=extractIncidentImpact(source,type);
  const startDateTime=dates.startDate?
    (time.start?combineAnalysisDateTime(dates.startDate,time.start,false):formatAnalysisDate(dates.startDate)):"";
  const endDateTime=dates.endDate?
    (time.end?combineAnalysisDateTime(dates.endDate,time.end,true):formatAnalysisDate(dates.endDate)):"";
  return {
    type:type,road:location.road,section:location.section,
    startDate:dates.startDate?formatAnalysisDate(dates.startDate):"",
    endDate:dates.endDate?formatAnalysisDate(dates.endDate):"",
    startDateTime:startDateTime,endDateTime:endDateTime,
    dailyStart:time.start,dailyEnd:time.end,timeLabel:time.label,
    allDay:time.allDay,repeat:dates.repeat||"",basis:dates.basis||time.basis||"",
    impact:impact,status:status,confidence:confidence,
    evidence:extractEvidence(source,type),
    publishedAt:published?formatAnalysisDateTime(published):"",
    summary:""
  };
}

function makeAnalysisRecord(text,options) {
  const opts=options||{};
  const facts=parseIncidentFacts(text,opts.publishedAt,opts.referenceNow,opts.type,
    opts.learnRoads!==false);
  const location={road:facts.road,section:facts.section,district:opts.district||"",
    evidence:text};
  facts.summary=buildAnalysisSummary(facts.type,location,{
    startDate:facts.startDate?asKstDate(facts.startDate):null,
    endDate:facts.endDate?asKstDate(facts.endDate):null
  },{start:facts.dailyStart,end:facts.dailyEnd,label:facts.timeLabel,allDay:facts.allDay},facts.impact);
  if(facts.confidence==="하")facts.summary="예상: "+facts.summary;
  const savedEvidence=facts.basis?
    (facts.evidence+" · 해석 기준: "+facts.basis).substring(0,240):facts.evidence;
  const publish=asKstDate(opts.publishedAt);
  const dateKey=facts.startDate||facts.endDate||"기간불명";
  const locationKey=facts.road||facts.section||String(opts.title||"").replace(/\s+/g,"").substring(0,24);
  const key=[locationKey,dateKey,facts.type].join("|").toLowerCase();
  return {
    analysisAt:formatAnalysisDateTime(asKstDate(opts.referenceNow)||nowKst()),
    type:facts.type,summary:facts.summary,road:facts.road,section:facts.section,
    startDateTime:facts.startDateTime,endDateTime:facts.endDateTime,
    dailyStart:facts.dailyStart,dailyEnd:facts.dailyEnd,impact:facts.impact,
    status:facts.status,confidence:facts.confidence,evidence:savedEvidence,
    source:String(opts.source||""),links:absoluteSourceUrl(opts.link,opts.source),
    publishedAt:publish?formatAnalysisDateTime(publish):"",
    dailyDate:facts.startDate,endDate:facts.endDate,repeat:facts.repeat,
    timeLabel:facts.timeLabel,allDay:facts.allDay,dedupeKey:key,
    title:String(opts.title||""),basis:facts.basis
  };
}

function mergeAnalysisRecords(records) {
  const merged=[],byKey={};
  records.forEach(function(record){
    const key=record.dedupeKey;
    if(!byKey[key]) {
      byKey[key]=record;
      merged.push(record);
      return;
    }
    const existing=byKey[key];
    existing.source=[existing.source,record.source].filter(Boolean).join(" · ");
    const links=(existing.links+"\n"+record.links).split(/\s*[\n|]\s*/).filter(Boolean);
    existing.links=links.filter(function(link,index){return links.indexOf(link)===index;}).join("\n");
    if(existing.confidence==="하"&&record.confidence!=="하") {
      ["summary","road","section","startDateTime","endDateTime","dailyStart","dailyEnd",
        "impact","status","confidence","evidence","basis"].forEach(function(field){
        existing[field]=record[field];
      });
    } else if(record.evidence&&existing.evidence.indexOf(record.evidence)<0) {
      existing.evidence=(existing.evidence+" "+record.evidence).trim().substring(0,240);
    }
  });
  return merged;
}

function incidentIsPublic(record,referenceNow) {
  const now=asKstDate(referenceNow)||nowKst();
  if(record.confidence==="하")return false;
  if(record.type==="사고")return true;
  if(record.status==="종료")return false;
  if(record.status==="기간불명")return false;
  if(record.endDateTime) {
    let end=asKstDate(record.endDateTime);
    if(end&&!/\d{2}:\d{2}/.test(record.endDateTime))
      end=asKstDate(fmtDate(end)+" 23:59");
    if(end&&end.getTime()<now.getTime())return false;
  }
  return true;
}
function esc(s) {
  return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function stripTags(s) { return String(s||"").replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim(); }
function articleText(html) {
  return stripTags(String(html||"")
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi," ")
    .replace(/<(?:nav|header|footer|aside)[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside)>/gi," "));
}
function resolveUrl(url,base) { try { return new URL(url,base).href; } catch(e) { return url; } }
function sourceListUrl(source) {
  const cfg=getConfig();
  const name=String(source||"");
  if(name.indexOf("돌발")>=0||name.indexOf("사고정보")>=0) return cfg["소스URL_돌발"]||"";
  if(name.indexOf("대구교통종합정보")>=0||name.indexOf("공지")>=0) return cfg["소스URL_공지"]||"";
  if(name.indexOf("매일신문")>=0) return cfg["소스URL_매일RSS"]||"";
  if(name.indexOf("대구일보")>=0) return cfg["소스URL_대구일보RSS"]||cfg["소스URL_대구일보"]||"";
  if(name.indexOf("영남일보")>=0) return cfg["소스URL_영남RSS"]||cfg["소스URL_영남"]||"";
  if(name.indexOf("대구MBC")>=0) return cfg["소스URL_대구MBC"]||"";
  if(name.indexOf("브레이크뉴스")>=0) return cfg["소스URL_브레이크뉴스RSS"]||"";
  if(name.indexOf("경북매일")>=0) return cfg["소스URL_경북매일사회"]||"";
  if(name.indexOf("대구교통포털")>=0) return cfg["소스URL_대구교통포털"]||"";
  if(name.indexOf("러닝위키")>=0) return cfg["소스URL_러닝위키"]||"";
  if(name.indexOf("법령")>=0) return cfg["소스URL_법령"]||"";
  return "";
}

function absoluteSourceUrl(link,source) {
  const base=sourceListUrl(source);
  const candidate=String(link||"").trim();
  if(/^https?:\/\//i.test(candidate)) return candidate;
  const resolved=candidate&&base?resolveUrl(candidate,base):"";
  if(/^https?:\/\//i.test(resolved)) return resolved;
  return /^https?:\/\//i.test(base)?base:"";
}

function shaKey(s) {
  const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s));
  return bytes.map(function(b){b=(b<0?b+256:b);return ("0"+b.toString(16)).slice(-2);}).join("").substring(0,32);
}

function safeFetch(url) {
  if (!url) throw new Error("URL이 비어 있습니다");
  if(LAST_FETCH_AT) {
    const elapsed=Date.now()-LAST_FETCH_AT;
    if(elapsed<250)Utilities.sleep(250-elapsed);
  }
  LAST_FETCH_AT=Date.now();
  FETCH_CALLS++;
  const res=UrlFetchApp.fetch(url,{
    muteHttpExceptions:true,
    followRedirects:true,
    headers:{"User-Agent":"Mozilla/5.0 (compatible; DaeguTrafficBot/1.0)"}
  });
  const code=res.getResponseCode();
  if (code<200||code>=300) throw new Error("HTTP "+code+" "+url);
  return res;
}

function canFetchDetail() {
  const maxDetails=Math.max(0,Number(getConfig()["수집상세최대"]||6));
  return FETCH_CALLS<MAX_SOURCE_FETCHES&&DETAIL_FETCHES<maxDetails;
}

function safeFetchDetail(url) {
  if(!canFetchDetail())return null;
  DETAIL_FETCHES++;
  return safeFetch(url);
}

function testSourceAccess() {
  const started=Date.now();
  FETCH_CALLS=0;
  DETAIL_FETCHES=0;
  LAST_FETCH_AT=0;
  const cfg=getConfig();
  const checks=[
    {name:"대구MBC",url:(cfg["소스URL_대구MBC"]||"").replace(/\/+$/,"")+"/1",kind:"mbc"},
    {name:"브레이크뉴스 RSS",url:cfg["소스URL_브레이크뉴스RSS"],kind:"rss"},
    {name:"매일신문 RSS",url:cfg["소스URL_매일RSS"],kind:"rss"},
    {name:"영남일보 목록",url:cfg["소스URL_영남"],kind:"html"},
    {name:"대구교통포털",url:cfg["소스URL_대구교통포털"],kind:"portal"},
    {name:"대구시 홈페이지",url:cfg["소스URL_대구시"],kind:"portal"}
  ];
  const results=checks.map(function(check){
    if(!check.url)return {source:check.name,ok:false,reason:"config URL 미설정"};
    try {
      const response=safeFetch(check.url);
      const body=response.getContentText("UTF-8");
      let parsed=0,reason="HTTP 2xx";
      if(check.kind==="mbc") {
        parsed=parseMbcList(body,check.url).length;
        reason+="; 기사 링크 "+parsed+"건";
        if(!parsed)reason+=" (목록 구조 미확인)";
      } else if(check.kind==="rss") {
        const items=parseRss(body,check.name);
        parsed=items.length;
        reason+="; RSS 항목 "+parsed+"건";
        if(check.name.indexOf("브레이크뉴스")>=0&&items.length) {
          const newest=items.filter(function(item){return item.date;})
            .sort(function(a,b){return b.date-a.date;})[0];
          const hours=newest?(nowKst().getTime()-newest.date.getTime())/3600000:Infinity;
          if(!newest||hours>Number(cfg["RSS최신허용시간"]||24))
            reason+="; 최신 게시일이 오래되어 수집 제외";
        }
      } else if(check.kind==="html") {
        parsed=parseHtmlNews(body,check.url,check.name).length;
        reason+="; 기사 링크 "+parsed+"건";
        if(!parsed)reason+=" (목록 구조 미확인)";
      } else {
        reason+="; HTTP 접근만 확인, 도로 공고 목록 구조는 확인되지 않아 자동 수집하지 않습니다";
      }
      const usable=check.kind!=="portal"&&parsed>0&&reason.indexOf("수집 제외")<0;
      return {source:check.name,url:check.url,ok:true,usable:usable,
        parsed:parsed,bytes:body.length,reason:reason};
    } catch(e) {
      return {source:check.name,url:check.url,ok:false,usable:false,reason:e.message};
    }
  });
  results.push({source:"경북매일 사회·경찰",ok:false,skipped:true,
    reason:"robots.txt 규칙이 모호해 요청하지 않았습니다."});
  results.forEach(function(result){
    logRun("source_test",result.source,result.ok?1:0,result.bytes||0,result.reason);
    console.log("[source_test] "+JSON.stringify(result));
  });
  recordQuotaMetric("testSourceAccess",started,FETCH_CALLS,"sources="+results.length);
  return {sources:results,fetchCalls:FETCH_CALLS,durationSec:Math.round((Date.now()-started)/1000)};
}

function appendUnique(sheetName, rows, keyCol) {
  if (!rows||!rows.length) return 0;
  const sh=SpreadsheetApp.getActive().getSheetByName(sheetName);
  const existing={};
  if (sh.getLastRow()>1) {
    sh.getRange(2,keyCol,sh.getLastRow()-1,1).getValues().forEach(function(r){
      if (r[0]) existing[String(r[0])]=true;
    });
  }
  const fresh=rows.filter(function(r){return r[keyCol-1]&&!existing[r[keyCol-1]];});
  if (fresh.length) sh.getRange(sh.getLastRow()+1,1,fresh.length,fresh[0].length).setValues(fresh);
  return fresh.length;
}

function appendSnapshot(sheetName, rows) {
  if (!rows||!rows.length) return;
  const sh=SpreadsheetApp.getActive().getSheetByName(sheetName);
  sh.getRange(sh.getLastRow()+1,1,rows.length,rows[0].length).setValues(rows);
}

function analysisRecordToRow(record,headerMap) {
  const values={
    "분석일시":record.analysisAt,"유형":record.type,"요약문장":record.summary,
    "도로":record.road,"구간":record.section,"시작일시":record.startDateTime,
    "종료일시":record.endDateTime,"일일시작":record.dailyStart,"일일종료":record.dailyEnd,
    "영향":record.impact,"상태":record.status,"신뢰도":record.confidence,
    "근거발췌":record.evidence,"출처":record.source,"링크":record.links,
    "게시일":record.publishedAt,"중복키":record.dedupeKey
  };
  const width=Object.keys(headerMap).reduce(function(max,header){
    return Math.max(max,headerMap[header]+1);
  },0);
  const row=new Array(width).fill("");
  Object.keys(values).forEach(function(header){
    if(headerMap[header]!==undefined)row[headerMap[header]]=values[header];
  });
  return row;
}

function analysisRowToRecord(row,map) {
  const startDateTime=String(getHeaderValue(row,map,"시작일시")||"");
  const endDateTime=String(getHeaderValue(row,map,"종료일시")||"");
  const dailyStart=String(getHeaderValue(row,map,"일일시작")||"");
  const dailyEnd=String(getHeaderValue(row,map,"일일종료")||"");
  const evidence=String(getHeaderValue(row,map,"근거발췌")||"");
  const basisMatch=evidence.match(/해석 기준:\s*([^·]+)/);
  const start=asKstDate(startDateTime),end=asKstDate(endDateTime);
  const basis=basisMatch?basisMatch[1].trim():"";
  return {
    analysisAt:String(getHeaderValue(row,map,"분석일시")||""),
    type:String(getHeaderValue(row,map,"유형")||""),
    summary:String(getHeaderValue(row,map,"요약문장")||""),
    road:String(getHeaderValue(row,map,"도로")||""),
    section:String(getHeaderValue(row,map,"구간")||""),
    startDateTime:startDateTime,
    endDateTime:endDateTime,
    dailyStart:dailyStart,
    dailyEnd:dailyEnd,
    impact:String(getHeaderValue(row,map,"영향")||""),
    status:String(getHeaderValue(row,map,"상태")||""),
    confidence:String(getHeaderValue(row,map,"신뢰도")||""),
    evidence:evidence,
    source:String(getHeaderValue(row,map,"출처")||""),
    links:String(getHeaderValue(row,map,"링크")||""),
    publishedAt:String(getHeaderValue(row,map,"게시일")||""),
    dedupeKey:String(getHeaderValue(row,map,"중복키")||""),
    dailyDate:start?fmtDate(start):"",endDate:end?fmtDate(end):"",
    allDay:dailyStart==="00:00"&&dailyEnd==="23:59",
    basis:basis,
    repeat:/매주|주말마다|평일/.test(basis)?basis:""
  };
}

function upsertAnalysisRecords(records) {
  if(!records||!records.length)return {added:0,merged:0};
  const sh=SpreadsheetApp.getActive().getSheetByName("analysis");
  if(!sh)throw new Error("analysis 시트가 없습니다. setupSheets()를 실행하세요.");
  const map=getHeaderMap(sh);
  HEADERS.analysis.forEach(function(header){
    if(map[header]===undefined)throw new Error("analysis 헤더 누락: "+header);
  });
  const incoming=mergeAnalysisRecords(records);
  const rowIndexes={};
  const existingRows=sh.getLastRow()>1?
    sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues():[];
  existingRows.forEach(function(row,index){
    const key=String(getHeaderValue(row,map,"중복키")||"");
    if(key)rowIndexes[key]={rowNumber:index+2,row:row};
  });
  const updates=[],appends=[];
  let merged=0;
  incoming.forEach(function(record){
    const found=rowIndexes[record.dedupeKey];
    if(!found) {
      appends.push(analysisRecordToRow(record,map));
      return;
    }
    const current=analysisRowToRecord(found.row,map);
    const combined=mergeAnalysisRecords([current,record])[0];
    if(record.status==="종료"||current.status!=="종료")combined.status=record.status;
    updates.push({rowNumber:found.rowNumber,values:analysisRecordToRow(combined,map)});
    merged++;
  });
  updates.sort(function(a,b){return a.rowNumber-b.rowNumber;});
  let updateStart=0,updateBatch=[],writeGroups=0;
  function flushUpdates() {
    if(!updateBatch.length)return;
    sh.getRange(updateStart,1,updateBatch.length,updateBatch[0].length)
      .setValues(updateBatch.map(function(update){return update.values;}));
    writeGroups++;
    updateBatch=[];
  }
  updates.forEach(function(update){
    if(updateBatch.length&&update.rowNumber!==updateStart+updateBatch.length)
      flushUpdates();
    if(!updateBatch.length)updateStart=update.rowNumber;
    updateBatch.push(update);
  });
  flushUpdates();
  if(appends.length) {
    sh.getRange(sh.getLastRow()+1,1,appends.length,appends[0].length).setValues(appends);
  }
  if(updates.length)console.log("[analysis] 기존행 "+updates.length+"건을 "+writeGroups+"회 일괄 저장");
  return {added:appends.length,merged:merged};
}

function readAnalysisRecords() {
  const sh=SpreadsheetApp.getActive().getSheetByName("analysis");
  if(!sh||sh.getLastRow()<2)return [];
  const map=getHeaderMap(sh);
  const missing=HEADERS.analysis.filter(function(header){return map[header]===undefined;});
  if(missing.length) {
    console.warn("[analysis] 헤더 누락: "+missing.join(", "));
    return [];
  }
  const rows=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
  return rows.filter(function(row){return row.some(function(value){return value!==""&&value!==null;});})
    .map(function(row){return analysisRowToRecord(row,map);});
}

function analysisStatusAt(record,referenceNow) {
  const now=asKstDate(referenceNow)||nowKst();
  const today=formatAnalysisDate(now);
  const start=asKstDate(record.startDateTime);
  let end=asKstDate(record.endDateTime);
  if(end&&!/\d{2}:\d{2}/.test(record.endDateTime))
    end=asKstDate(fmtDate(end)+" 23:59");
  if(!start)return "기간불명";
  const startDay=formatAnalysisDate(start);
  const endDay=end?formatAnalysisDate(end):startDay;
  if(end&&endDay<today)return "종료";
  if(startDay>today)return "예정";
  if(record.dailyStart==="00:00"&&record.dailyEnd==="23:59") {
    return end&&end.getTime()<now.getTime()?"종료":"진행중";
  }
  if(startDay<today&&endDay>=today) {
    return end&&end.getTime()<now.getTime()?"종료":"진행중";
  }
  if(!record.dailyStart&&!record.dailyEnd)return "기간불명";
  if(start.getTime()>now.getTime())return "예정";
  if(end) return end.getTime()<now.getTime()?"종료":"진행중";
  return "기간불명";
}

function readMigrationRows(ss,sheetName,columnCount) {
  const sh=ss.getSheetByName(sheetName);
  if(!sh||sh.getLastRow()<2)return [];
  const total=sh.getLastRow()-1;
  const count=Math.min(total,MAX_MIGRATION_ROWS_PER_SHEET);
  const firstRow=sh.getLastRow()-count+1;
  console.log("[migration] "+sheetName+": 최근 "+count+"/"+total+"행 읽기 시작");
  if(total>count) {
    logRun("migration",sheetName,total,count,
      "시간 제한을 위해 오래된 "+(total-count)+"행은 이관하지 않았습니다.");
  }
  const rows=sh.getRange(firstRow,1,count,columnCount).getValues();
  console.log("[migration] "+sheetName+": "+rows.length+"행 읽기 완료");
  return rows;
}

function logMigrationProgress(sheetName,index,total) {
  if(index===0||(index+1)%25===0||index+1===total)
    console.log("[migration] "+sheetName+": "+(index+1)+"/"+total+"행 분석");
}

function migrateExistingDataToAnalysis() {
  const ss=SpreadsheetApp.getActive();
  const records=[];
  const now=nowKst();
  const today=fmtDate(now);
  const accidentExposureHours=Math.max(1,Number(getConfig()["사고노출시간"]||24));
  const traffic=ss.getSheetByName("traffic_log");
  if(traffic&&traffic.getLastRow()>1) {
    const rows=readMigrationRows(ss,"traffic_log",HEADERS.traffic_log.length);
    rows.forEach(function(row,index){
      logMigrationProgress("traffic_log",index,rows.length);
      const title=String(row[3]||"");
      const start=serializeSheetDate(row[6],false);
      const end=serializeSheetDate(row[7],false)||start;
      if(end&&end<today)return;
      const startTime=normalizeStoredTime(row[8]);
      const endTime=normalizeStoredTime(row[9]);
      const source=String(row[1]||"");
      const text=[title,row[4],row[5],start,end,startTime,endTime].filter(Boolean).join(" ");
      const record=makeAnalysisRecord(text,{title:title,source:source,link:row[11],
        publishedAt:"",referenceNow:now,type:classifyIncident(text),learnRoads:false});
      if(start) {
        record.startDateTime=start+(startTime?" "+startTime:"");
        record.endDateTime=end+(endTime?" "+endTime:"");
        record.dailyStart=startTime;
        record.dailyEnd=endTime;
        record.status=analysisStatusAt(record,now);
        record.dedupeKey=[record.road||title,start,classifyIncident(text)].join("|").toLowerCase();
      }
      records.push(record);
    });
  }
  const news=ss.getSheetByName("news_accident");
  if(news&&news.getLastRow()>1) {
    const rows=readMigrationRows(ss,"news_accident",HEADERS.news_accident.length);
    rows.forEach(function(row,index){
      logMigrationProgress("news_accident",index,rows.length);
      if(!isRecentPublished(row[3],accidentExposureHours,now))return;
      const title=String(row[2]||"");
      const text=[title,row[4],row[5]].filter(Boolean).join(" ");
      records.push(makeAnalysisRecord(text,{title:title,source:String(row[1]||""),
        link:row[6],publishedAt:row[3],referenceNow:now,type:"사고",learnRoads:false}));
    });
  }
  const events=ss.getSheetByName("events_caution");
  if(events&&events.getLastRow()>1) {
    const rows=readMigrationRows(ss,"events_caution",HEADERS.events_caution.length);
    rows.forEach(function(row,index){
      logMigrationProgress("events_caution",index,rows.length);
      const title=String(row[3]||"");
      const date=serializeSheetDate(row[4],false);
      if(date&&date<today)return;
      const time=String(row[5]||"");
      const road=String(row[6]||"");
      const text=[title,date,time,road].filter(Boolean).join(" ");
      const record=makeAnalysisRecord(text,{title:title,source:String(row[1]||""),
        link:row[7],publishedAt:"",referenceNow:now,type:String(row[2]||"행사"),
        learnRoads:false});
      if(date) {
        record.startDateTime=date+(normalizeStoredTime(time)?" "+normalizeStoredTime(time):"");
        record.endDateTime=record.startDateTime;
        record.dailyStart=normalizeStoredTime(time);
        record.dailyEnd=record.dailyStart;
        record.status=analysisStatusAt(record,now);
      }
      records.push(record);
    });
  }
  const merged=mergeAnalysisRecords(records);
  const result=upsertAnalysisRecords(merged);
  if(records.length)logRun("migration","analysis",records.length,result.added,
    "기존 교통·사고·행사 기록을 분석 탭으로 변환");
  return result;
}

function logRun(job,source,count,newCount,error) {
  const sh=SpreadsheetApp.getActive().getSheetByName("run_log");
  if (sh) sh.appendRow([new Date(),job,source,count||0,newCount||0,error||""]);
}

function logUiStep(step, detail) {
  const message="[getMainData] "+step+(detail ? ": "+detail : "");
  console.log(message);
  try { logRun("web","getMainData",0,0,message); } catch(e) { console.error("[getMainData] 로그 기록 실패: "+e.message); }
}

function safeSheetRows(name,maxRows) {
  const ss=SpreadsheetApp.getActive();
  const sh=ss.getSheetByName(name);
  if (!sh) {
    logUiStep("시트 누락",name);
    return [];
  }
  const expected=HEADERS[name];
  if (expected) {
    const header=sh.getRange(1,1,1,expected.length).getDisplayValues()[0];
    if (JSON.stringify(header)!==JSON.stringify(expected)) {
      logUiStep("헤더 불일치",name+" / "+JSON.stringify(header));
      return [];
    }
  }
  if (sh.getLastRow()<2) {
    logUiStep("데이터 없음",name);
    return [];
  }
  const firstRow=maxRows?Math.max(2,sh.getLastRow()-maxRows+1):2;
  const rows=sh.getRange(firstRow,1,sh.getLastRow()-firstRow+1,
    expected ? expected.length : sh.getLastColumn()).getValues();
  return rows.filter(function(row){return row.some(function(value){return value!==""&&value!==null;});});
}

function serializeSheetDate(value, includeTime) {
  if (!value) return "";
  if (typeof value==="string") {
    const dateOnly=value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      return dateOnly[1]+"-"+dateOnly[2]+"-"+dateOnly[3]+(includeTime?" 00:00":"");
    }
  }
  const date=value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return "";
  return Utilities.formatDate(date,TZ,includeTime?"yyyy-MM-dd HH:mm":"yyyy-MM-dd");
}

function collectTraffic() {
  const cfg=getConfig();
  let count=0,errors=[];
  const records=[];
  [["공지",cfg["소스URL_공지"]],["돌발",cfg["소스URL_돌발"]]].forEach(function(source){
    const label=source[0],url=source[1];
    if(!url)return;
    try {
      const html=safeFetch(url).getContentText("UTF-8");
      const items=parseTrafficList(html,url,label);
      const collected=[];
      items.forEach(function(item){
        const detail=extractTrafficDetail(item.title,item.url,"대구교통종합정보 "+label,item.date);
        const record=makeAnalysisRecord(detail.text,{title:item.title,
          source:"대구교통종합정보 "+label,link:item.url,publishedAt:detail.publishedAt,
          referenceNow:nowKst()});
        records.push(record);
        if(!record.road) {
          COLLECTION_ISSUES.excludedNoRoad++;
        }
        const reason=extractTrafficReason(detail.text)||record.impact;
        if(!reason) {
          COLLECTION_ISSUES.excludedIrrelevant++;
          return;
        }
        if(!record.dailyStart&&!record.dailyEnd) COLLECTION_ISSUES.missingTime++;
        const start=record.startDateTime?asKstDate(record.startDateTime):"";
        const end=record.endDateTime?asKstDate(record.endDateTime):"";
        collected.push([new Date(),"대구교통종합정보 "+label,label==="공지"?"공지":"돌발",item.title,
          record.road,reason,start||"",end||"",record.dailyStart,record.dailyEnd,
          record.status==="종료"?"종료":"신규",
          absoluteSourceUrl(item.url,"대구교통종합정보 "+label),
          shaKey(record.dedupeKey)]);
      });
      appendSnapshot("traffic_log",collected);
      count+=collected.length;
      logRun("source","대구교통 "+label,items.length,collected.length,"");
      COLLECTION_ISSUES.sourceResults.push({source:"대구교통 "+label,ok:true,count:items.length});
    } catch(e) {
      errors.push(label+":"+e.message);
      logRun("collect",label,0,0,e.message);
      COLLECTION_ISSUES.sourceResults.push({source:"대구교통 "+label,ok:false,reason:e.message});
    }
  });
  const saved=upsertAnalysisRecords(records);
  logRun("collect","교통",count,count,errors.join(" / "));
  return {count:count,analysisAdded:saved.added,error:errors.join(" / ")};
}

function parseTrafficList(html,base,label) {
  const items=[],seen={};
  const exclude=/교통조사자료|교통량정보|통계|조사|용역|입찰|채용|보도자료|센터소개|사이트이용안내/i;
  const include=/통제|공사|사고|정체|우회|마라톤|대회|집회|행사|포장|점검/i;
  const linkRe=/<a[^>]+href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while((m=linkRe.exec(html))!==null&&items.length<50) {
    const title=stripTags(m[2]);
    if(!title||title.length<4)continue;
    if(exclude.test(title)) {
      COLLECTION_ISSUES.excludedIrrelevant++;
      continue;
    }
    if(!include.test(title))continue;
    const url=absoluteSourceUrl(m[1],label==="공지"?"대구교통종합정보 공지":"대구교통종합정보 돌발")||base;
    const context=html.substring(Math.max(0,m.index-220),Math.min(html.length,linkRe.lastIndex+500));
    const dateMatch=(context.match(/20\d{2}\s*(?:[-/.]|년)\s*\d{1,2}\s*(?:[-/.]|월)\s*\d{1,2}\s*일?/)||[])[0]||"";
    const key=title.replace(/\s+/g," ").trim().toLowerCase();
    if(seen[key])continue;
    seen[key]=true;
    items.push({title:title,url:url,date:dateMatch?parseDateLoose(dateMatch):null,endDate:""});
  }
  return items;
}

function extractTrafficDetail(title,url,source,publishedAt) {
  let text=String(title||"");
  let facts=parseTrafficFacts(text);
  let publication=asKstDate(publishedAt);
  const base=sourceListUrl(source);
  const detailUrl=absoluteSourceUrl(url,source);
  if((!facts.road||!facts.startTime)&&detailUrl&&detailUrl!==base&&canFetchDetail()) {
    try {
      const response=safeFetchDetail(detailUrl);
      if(response) {
        const detail=extractArticleDetails(response.getContentText("UTF-8"));
        text+=" "+detail.body;
        publication=detail.publishedAt||publication;
      }
      facts=parseTrafficFacts(text);
    } catch(e) {
      COLLECTION_ISSUES.detailFetchErrors++;
      logRun("collect","교통 상세",0,0,e.message);
    }
  }
  return {road:facts.road,reason:facts.reason,startTime:facts.startTime,
    endTime:facts.endTime,text:text,publishedAt:publication};
}

function parseTrafficFacts(text) {
  const clean=String(text||"").replace(/\s+/g," ").trim();
  const roadMatches=clean.match(/[가-힣A-Za-z0-9·]{2,}(?:고속도로|대로|로|길|교차로|터널)/g)||[];
  const roads=[];
  roadMatches.forEach(function(candidate){
    const value=candidate.trim();
    if(!/^(?:교통|정보|통제|안내|관련|발생|구간|출입|도로|주변|사고|공사)/.test(value)&&roads.indexOf(value)<0) roads.push(value);
  });
  const district=(clean.match(/대구(?:광역)?시|[가-힣]{2,4}(?:구|군)/)||[])[0]||"";
  const road=roads.length?(district?district+" ":"")+roads.slice(0,2).join(" ~ ")+(roads.length>1?" 구간":" 부근"):"";
  const range=parseTimeRange(clean);
  const reason=extractTrafficReason(clean);
  return {road:road,reason:reason,startTime:range.start,endTime:range.end};
}

function parseTimeRange(text) {
  const korean=/((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?)\s*(?:부터|~|∼|～|－|–|-)\s*((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?)(?:까지)?/;
  const colon=/((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}[:：]\d{2})\s*(?:부터|~|∼|～|－|–|-)\s*((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}[:：]\d{2})(?:까지)?/;
  let match=text.match(korean)||text.match(colon);
  if(match)return {start:normalizeTime(match[1]),end:normalizeTime(match[2])};
  const single=text.match(/((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?|(?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}[:：]\d{2})/);
  return single?{start:normalizeTime(single[1]),end:""}:{start:"",end:""};
}

function normalizeTime(text) {
  const value=String(text||"").replace(/\s/g,"");
  const match=value.match(/(오전|오후|새벽|아침|낮|저녁|밤)?(\d{1,2})(?:시|[:：])(?:(\d{1,2})분?|(\d{2}))?/);
  if(!match)return "";
  let hour=Number(match[2]),minute=Number(match[3]||match[4]||0);
  const period=match[1]||"";
  if((period==="오후"||period==="저녁"||period==="밤"||period==="낮")&&hour<12)hour+=12;
  if((period==="오전"||period==="새벽"||period==="아침")&&hour===12)hour=0;
  if(hour>23||minute>59)return "";
  return ("0"+hour).slice(-2)+":"+("0"+minute).slice(-2);
}

function extractTrafficReason(text) {
  if(/마라톤|하프마라톤|대회/.test(text))return "마라톤 통제";
  if(/집회/.test(text))return "집회 통제";
  if(/공사|포장/.test(text))return "공사";
  if(/점검/.test(text))return "시설 점검";
  if(/사고|추돌|충돌/.test(text))return "사고";
  if(/우회/.test(text))return "우회 안내";
  if(/통제/.test(text))return "교통 통제";
  if(/행사/.test(text))return "행사 통제";
  return "";
}

function collectAccidents() {
  const cfg=getConfig();
  const sources=[
    ["매일신문",cfg["소스URL_매일RSS"],"rss"],
    ["대구일보",cfg["소스URL_대구일보RSS"],"rss"],
    ["브레이크뉴스대구경북",cfg["소스URL_브레이크뉴스RSS"],"rss"],
    ["영남일보",cfg["소스URL_영남"],"html"]
  ];
  let count=0,errors=[];
  const now=nowKst();
  const exposureHours=Math.max(1,Number(cfg["사고노출시간"]||24));
  const newestAllowedHours=Math.max(1,Number(cfg["RSS최신허용시간"]||24));
  let allRecords=[];
  const seenArticles={};
  sources.forEach(function(src){
    const filter={fetched:0,keyword:0,region:0,date:0,deduped:0,exposed:0};
    try {
      if (!src[1]) return;
      const text=safeFetch(src[1]).getContentText("UTF-8");
      let items=src[2]==="html"?parseHtmlNews(text,src[1],src[0]):parseRss(text,src[0]);
      if(src[0]==="브레이크뉴스대구경북") {
        const dated=items.filter(function(item){return item.date;}).sort(function(a,b){return b.date-a.date;});
        const newest=dated[0]&&dated[0].date;
        const ageHours=newest?(now.getTime()-newest.getTime())/3600000:Infinity;
        if(!newest||ageHours>newestAllowedHours) {
          const reason=!newest?"RSS 게시일을 찾지 못했습니다":
            "최신 게시일이 "+Math.floor(ageHours)+"시간 전으로 설정 기준을 넘었습니다";
          logRun("source","브레이크뉴스 RSS",items.length,0,reason);
          COLLECTION_ISSUES.sourceResults.push({source:src[0],ok:false,reason:reason});
          return;
        }
      }
      filter.fetched=items.filter(function(item){return item.title;}).length;
      const selected=[];
      const sourceSeen={};
      items.forEach(function(item){
        if(!item.title)return;
        let body=String(item.description||"");
        let initialText=item.title+" "+body;
        if(!keywordMatch(initialText,"유형_사고").length)return;
        filter.keyword++;
        const url=absoluteSourceUrl(item.link,src[0]);
        const needsDetail=!isDaeguIncidentText(initialText)||!item.date||
          !extractIncidentLocation(initialText).road||!parseIncidentTime(initialText).start;
        if(needsDetail&&canFetchDetail()&&url) {
          try {
            const response=safeFetchDetail(url);
            if(response) {
              const detail=extractArticleDetails(response.getContentText("UTF-8"));
              if(detail.publishedAt)item.date=detail.publishedAt;
              if(detail.body)body=detail.body;
              item.description=body;
              item.detailFetched=true;
              initialText=item.title+" "+body;
            }
          } catch(e) {
            COLLECTION_ISSUES.detailFetchErrors++;
            logRun("collect","사고 상세 "+src[0],0,0,e.message);
          }
        }
        if(!isDaeguIncidentText(initialText))return;
        filter.region++;
        if(!item.date||!isRecentPublished(item.date,exposureHours,now))return;
        filter.date++;
        selected.push(item);
      });
      selected.sort(function(a,b){return b.date-a.date;});
      selected.forEach(function(item){
        const url=absoluteSourceUrl(item.link,src[0]);
        let body=String(item.description||"");
        let combined=item.title+" "+body;
        let parsed=parseIncidentFacts(combined,item.date,now,"사고");
        if((!parsed.road||!parsed.dailyStart)&&!item.detailFetched&&canFetchDetail()&&url) {
          try {
            const response=safeFetchDetail(url);
            if(response) {
              const detail=extractArticleDetails(response.getContentText("UTF-8"));
              if(detail.publishedAt)item.date=detail.publishedAt;
              if(detail.body)body=detail.body;
              combined=item.title+" "+body;
              parsed=parseIncidentFacts(combined,item.date,now,"사고");
            }
          } catch(e) {
            COLLECTION_ISSUES.detailFetchErrors++;
            logRun("collect","사고 상세 "+src[0],0,0,e.message);
          }
        }
        if(!isRecentPublished(item.date,exposureHours,now))return;
        if(!parsed.road) {
          COLLECTION_ISSUES.missingNewsLocation++;
          return;
        }
        const record=makeAnalysisRecord(combined,{title:item.title,source:src[0],
          link:url,publishedAt:item.date,referenceNow:now,type:"사고"});
        if(record.confidence==="하")return;
        if(!sourceSeen[record.dedupeKey]) {
          sourceSeen[record.dedupeKey]=true;
          filter.deduped++;
          filter.exposed++;
        }
        if(!seenArticles[record.dedupeKey]) {
          seenArticles[record.dedupeKey]=true;
          allRecords.push(record);
        } else {
          allRecords=mergeAnalysisRecords(allRecords.concat([record]));
        }
        const legacyRow=[new Date(),src[0],item.title,item.date,record.road,
          record.summary,url,shaKey(record.dedupeKey)];
        appendUnique("news_accident",[legacyRow],8);
      });
      Object.keys(filter).forEach(function(stage){
        logRun("accident_filter",src[0]+":"+stage,filter[stage],filter[stage],"");
      });
      COLLECTION_ISSUES.accidentFilters[src[0]]=filter;
      logRun("source","사고 RSS "+src[0],filter.fetched,filter.exposed,"");
      COLLECTION_ISSUES.sourceResults.push({source:src[0],ok:true,count:filter.fetched});
    } catch(e) {
      errors.push(src[0]+":"+e.message);
      logRun("collect",src[0],0,0,e.message);
      COLLECTION_ISSUES.sourceResults.push({source:src[0],ok:false,reason:e.message});
    }
  });
  const mbc=collectMbcAccidentItems(now,exposureHours);
  errors=errors.concat(mbc.errors);
  mbc.records.forEach(function(record){
    const found=allRecords.some(function(existing){return existing.dedupeKey===record.dedupeKey;});
    if(found)allRecords=mergeAnalysisRecords(allRecords.concat([record]));
    else allRecords.push(record);
  });
  const write=upsertAnalysisRecords(allRecords);
  count=allRecords.length;
  const visible=readAnalysisRecords().filter(function(record){
    return record.type==="사고"&&record.confidence!=="하"&&
      isRecentPublished(record.publishedAt,exposureHours,now);
  }).length;
  logRun("accident_filter","전체:중복 제거",count,write.added,"");
  logRun("accident_filter","전체:노출",visible,visible,"");
  logRun("collect","사고뉴스",count,write.added,errors.join(" / "));
  [
    ["경북매일 사회",cfg["소스URL_경북매일사회"],"robots.txt 규칙이 모호해 자동 수집에서 제외했습니다."],
    ["경북매일 경찰",cfg["소스URL_경북매일경찰"],"robots.txt 규칙이 모호해 자동 수집에서 제외했습니다."],
    ["대구교통포털",cfg["소스URL_대구교통포털"],"정적 공고 링크 구조를 확인할 수 없어 자동 수집에서 제외했습니다."],
    ["대구시 홈페이지",cfg["소스URL_대구시"],"도로 공사·통제 공고 목록 구조가 확인되지 않아 제외했습니다."],
    ["대구경찰청 집회 일정","", "공개 일정 URL을 확인하지 못해 자동 수집하지 않습니다."]
  ].forEach(function(source){
    const reason=source[2];
    logRun("source",source[0],0,0,reason);
    COLLECTION_ISSUES.sourceResults.push({source:source[0],ok:false,reason:reason,url:source[1]});
  });
  return {count:count,error:errors.join(" / ")};
}

function isDaeguIncidentText(text) {
  const source=String(text||"");
  return keywordMatch(source,"지역").length>0||
    keywordMatch(source,"도로").length>0||/대구(?:광역)?시|대구시/.test(source);
}

function isRecentPublished(value,hours,referenceNow) {
  const date=asKstDate(value);
  const now=asKstDate(referenceNow)||nowKst();
  if(!date)return false;
  const age=(now.getTime()-date.getTime())/3600000;
  return age<=hours&&age>=-0.08;
}

function parseMbcList(html,pageUrl) {
  const items=[],seen={};
  const linkRe=/<a\b[^>]*href=["']([^"']*\/NewsArticle\/\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while((match=linkRe.exec(html))!==null) {
    const link=resolveUrl(match[1],pageUrl);
    if(seen[link])continue;
    seen[link]=true;
    const inner=match[2];
    const text=articleText(inner);
    const heading=(inner.match(/<(?:h[1-6]|strong)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|strong)>/i)||[])[1];
    const classHeading=(inner.match(/<[^>]+class=["'][^"']*(?:title|subject|headline)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i)||[])[1];
    const title=stripTags(heading||classHeading||"");
    const dateText=(text.match(/20\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일/)||[])[0]||"";
    const published=parseDateLoose(dateText);
    const description=title?text.replace(title,"").replace(dateText,"").trim():text;
    const fallbackTitle=title||text.substring(0,Math.min(text.length,100));
    if(!fallbackTitle||fallbackTitle.length<5)continue;
    items.push({title:fallbackTitle,link:link,date:published,description:description,source:"대구MBC"});
  }
  return items;
}

function extractArticleDetails(html) {
  const source=String(html||"");
  let publishedAt=null,body="";
  const ld=source.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  if(ld) {
    try {
      const data=JSON.parse(ld[1]);
      if(data.datePublished)publishedAt=asKstDate(data.datePublished);
      body=String(data.articleBody||"");
    } catch(e) {
      console.warn("[article] JSON-LD parse failed: "+e.message);
    }
  }
  if(!publishedAt) {
    const meta=source.match(/<meta[^>]+(?:property|name)=["'](?:article:published_time|datePublished)["'][^>]+content=["']([^"']+)/i);
    if(meta)publishedAt=asKstDate(meta[1]);
  }
  if(!body)body=articleText(source);
  return {publishedAt:publishedAt,body:body};
}

function collectMbcAccidentItems(now,exposureHours) {
  const cfg=getConfig(),base=cfg["소스URL_대구MBC"];
  const items=[],errors=[],records=[],pageCounts=[];
  if(!base)return {records:records,errors:["대구MBC URL 미설정"]};
  for(let page=1;page<=3;page++) {
    const url=base.replace(/\/+$/,"")+"/"+page;
    try {
      const html=safeFetch(url).getContentText("UTF-8");
      const found=parseMbcList(html,url);
      pageCounts.push(found.length);
      found.forEach(function(item){items.push(item);});
      logRun("source","대구MBC 목록 "+page,found.length,found.length,"");
    } catch(e) {
      errors.push("대구MBC "+page+":"+e.message);
      logRun("collect","대구MBC 목록 "+page,0,0,e.message);
    }
  }
  let keywordCount=0,regionCount=0,dateCount=0,dedupCount=0,exposedCount=0;
  const unique={};
  items.forEach(function(item){
    let text=item.title+" "+item.description;
    if(!keywordMatch(text,"유형_사고").length)return;
    keywordCount++;
    if(!isDaeguIncidentText(text))return;
    regionCount++;
    if(!item.date||!isRecentPublished(item.date,exposureHours,now))return;
    dateCount++;
    if((!extractIncidentLocation(text).road||!parseIncidentTime(text).start)&&canFetchDetail()) {
      try {
        const detail=safeFetchDetail(item.link);
        if(detail) {
          const parsed=extractArticleDetails(detail.getContentText("UTF-8"));
          item.description=parsed.body||item.description;
          item.date=parsed.publishedAt||item.date;
          text=item.title+" "+item.description;
        }
      } catch(e) {
        COLLECTION_ISSUES.detailFetchErrors++;
        logRun("collect","대구MBC 기사 상세",0,0,e.message);
      }
    }
    const record=makeAnalysisRecord(text,{title:item.title,source:item.source,
      link:item.link,publishedAt:item.date,referenceNow:now,type:"사고"});
    if(record.confidence==="하")return;
    if(unique[record.dedupeKey]) {
      const index=records.findIndex(function(existing){return existing.dedupeKey===record.dedupeKey;});
      records[index]=mergeAnalysisRecords([records[index],record])[0];
    } else {
      unique[record.dedupeKey]=true;
      records.push(record);
    }
    dedupCount=records.length;
    exposedCount=records.length;
  });
  [["수집",items.length],["키워드 통과",keywordCount],["대구 지역 통과",regionCount],
    ["날짜 통과",dateCount],["중복 제거",dedupCount],["노출",exposedCount]]
    .forEach(function(pair){logRun("accident_filter","대구MBC:"+pair[0],pair[1],pair[1],"");});
  COLLECTION_ISSUES.accidentFilters["대구MBC"]={fetched:items.length,keyword:keywordCount,
    region:regionCount,date:dateCount,deduped:dedupCount,exposed:exposedCount};
  COLLECTION_ISSUES.sourceResults.push({source:"대구MBC",ok:pageCounts.length>0,
    count:items.length,reason:pageCounts.length?"":"목록 페이지 접속 실패"});
  return {records:records,errors:errors};
}

function parseRss(xml,source) {
  const items=[];
  const itemRe=/<item[\s\S]*?<\/item>/gi,matches=xml.match(itemRe)||[];
  matches.forEach(function(block){
    const title=stripTags(((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]||"")
      .replace(/<!\[CDATA\[|\]\]>/g,""));
    const link=((block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)||[])[1]||"").trim();
    const pub=(block.match(/<(?:pubDate|dc:date)[^>]*>([\s\S]*?)<\/(?:pubDate|dc:date)>/i)||[])[1];
    const description=((block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)||[])[1]||"")
      .replace(/<!\[CDATA\[|\]\]>/g,"");
    const date=pub?asKstDate(pub.replace(/&.*$/,"").trim()):null;
    items.push({title:title,link:absoluteSourceUrl(link,source),date:date,
      description:articleText(description)});
  });
  return items;
}

function extractLocationFacts(text) {
  const clean=String(text||"").replace(/\s+/g," ").trim();
  const roadMatches=clean.match(/[가-힣A-Za-z0-9·]{2,}(?:고속도로|대로|로|길|교차로|터널)/g)||[];
  const road=roadMatches.find(function(name){
    return !/^(?:매일신문|영남일보|대구일보|교통|교통정보|통제|안내|관련|발생|구간|사고|공사)/.test(name);
  })||"";
  const district=(clean.match(/대구(?:광역)?시|[가-힣]{2,4}(?:구|군)/)||[])[0]||"";
  if(road)return (district?district+" ":"")+road+" 부근";
  if(district)return district+" 지역";
  return "";
}

function extractNewsLocation(title,link,source) {
  let location=extractLocationFacts(title);
  if(location)return location;
  const url=absoluteSourceUrl(link,source);
  if(url&&FETCH_CALLS<14) {
    try {
      const html=safeFetch(url).getContentText("UTF-8");
      location=extractLocationFacts(articleText(html));
    } catch(e) {
      COLLECTION_ISSUES.detailFetchErrors=(COLLECTION_ISSUES.detailFetchErrors||0)+1;
    }
  }
  return location;
}

function parseHtmlNews(html,base,source) {
  const items=[],seen={};
  const re=/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while((m=re.exec(html))!==null&&items.length<40) {
    const title=stripTags(m[2]);
    if(title.length<8)continue;
    const link=resolveUrl(m[1],base);
    if(seen[link])continue;
    seen[link]=true;
    const context=html.substring(Math.max(0,m.index-260),Math.min(html.length,re.lastIndex+500));
    const dateText=(context.match(/20\d{2}\s*[-/.년]\s*\d{1,2}\s*[-/.월]\s*\d{1,2}\s*일?/)||[])[0]||"";
    const date=parseDateLoose(dateText);
    items.push({title:title,link:link,date:date,description:title,source:source});
  }
  return items;
}

function collectEvents() {
  const cfg=getConfig();
  let count=0,errors=[],records=[];
  try {
    const url=cfg["소스URL_러닝위키"];
    if (url) {
      const html=safeFetch(url).getContentText("UTF-8");
      const rows=[];
      const re=/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,matches=[];
      let m;
      while((m=re.exec(html))!==null&&matches.length<15) {
        const title=stripTags(m[2]);
        if(/마라톤|런|레이스|대회/.test(title)&&/\d{4}/.test(title))
          matches.push({title:title,link:resolveUrl(m[1],url)});
      }
      matches.forEach(function(item){
        try {
          const response=safeFetchDetail(item.link);
          if(!response)return;
          const detail=extractArticleDetails(response.getContentText("UTF-8"));
          const body=detail.body||"";
          const text=item.title+" "+body;
          const record=makeAnalysisRecord(text,{title:item.title,source:"러닝위키",
            link:item.link,publishedAt:detail.publishedAt,referenceNow:nowKst(),type:"행사"});
          records.push(record);
          if(!record.dailyDate||record.status==="종료")return;
          const date=asKstDate(record.dailyDate);
          rows.push([new Date(),"러닝위키","마라톤",item.title,date,
            record.timeLabel||"",[record.road,record.section].filter(Boolean).join(" "),
            item.link,shaKey(record.dedupeKey)]);
        } catch(e) {
          errors.push(item.title+": "+e.message);
          logRun("collect","러닝위키 상세",0,0,item.title+": "+e.message);
        }
      });
      count=appendUnique("events_caution",rows,9);
      logRun("source","러닝위키",matches.length,count,"");
      COLLECTION_ISSUES.sourceResults.push({source:"러닝위키",ok:true,count:matches.length});
    }
  } catch(e) {
    errors.push("러닝위키:"+e.message);
    logRun("collect","러닝위키",0,0,e.message);
    COLLECTION_ISSUES.sourceResults.push({source:"러닝위키",ok:false,reason:e.message});
  }
  const saved=upsertAnalysisRecords(records);
  logRun("collect","행사",count,count,errors.join(" / "));
  return {count:count,analysisAdded:saved.added,error:errors.join(" / ")};
}

function collectLaws() {
  const cfg=getConfig();
  const url=cfg["소스URL_법령"];
  if (!url) { logRun("collect","법령",0,0,"소스URL_법령 미설정"); return {count:0,error:"URL 미설정"}; }
  let count=0,error="";
  try {
    const html=safeFetch(url).getContentText("UTF-8");
    const targetNames=["도로교통법","도로법","자동차관리법","교통안전법","도시교통정비촉진법","자율주행"];
    const rows=[];
    const linkRe=/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while((m=linkRe.exec(html))!==null&&rows.length<50) {
      const name=stripTags(m[2]);
      if (!targetNames.some(function(k){return name.indexOf(k)>=0;})) continue;
      const context=html.substring(Math.max(0,m.index-1000),Math.min(html.length,m.index+3000));
      const pubMatch=context.match(/20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/g)||[];
      const noMatch=context.match(/제\s*\d+(?:-\d+)?호/);
      const pub=parseDateLoose(pubMatch[0]);
      const impl=parseDateLoose(pubMatch.length>1?pubMatch[1]:null);
      if (!pub) continue;
      const months=+cfg["법령시행후추가개월"]||6;
      const end=impl&&impl>pub ? new Date(impl.getFullYear(),impl.getMonth()+months,impl.getDate()) :
        new Date(pub.getFullYear()+1,pub.getMonth(),pub.getDate());
      rows.push([new Date(),name,"",name.indexOf("개정")>=0?"일부개정":"제정",
        noMatch?noMatch[0].replace(/\s/g,""): "",pub,impl||"",end,
        resolveUrl(m[1],url),shaKey((noMatch?noMatch[0]:name)+"|"+fmtDate(impl||pub))]);
    }
    count=appendUnique("law_changes",rows,10);
  } catch(e) {
    error=e.message;
    logRun("collect","법령",0,0,error);
  }
  logRun("collect","법령",count,count,error);
  return {count:count,error:error};
}

function collectAll() {
  const live=runCollect();
  const daily=runDaily();
  return {live:live,daily:daily};
}

function runDaily() {
  const started=Date.now();
  FETCH_CALLS=0;
  DETAIL_FETCHES=0;
  LAST_FETCH_AT=0;
  const before=FETCH_CALLS;
  let events={count:0,error:""},laws={count:0,error:""};
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))throw new Error("다른 수집 작업이 실행 중입니다. 잠시 뒤 다시 시도해 주세요.");
  try {
    events=collectEvents();
    laws=collectLaws();
    saveConfigValue("최종갱신시각",fmtDateTime(new Date()));
    refreshMainDataCache();
    return {events:events,laws:laws};
  } catch(e) {
    logRun("collect","runDaily",0,0,e.message);
    throw e;
  } finally {
    lock.releaseLock();
    recordQuotaMetric("runDaily",started,FETCH_CALLS-before,
      "events="+events.count+"; laws="+laws.count);
  }
}

function resetCollectionIssues() {
  COLLECTION_ISSUES={excludedNoRoad:0,excludedIrrelevant:0,missingTime:0,
    missingNewsLocation:0,detailFetchErrors:0,accidentFilters:{},sourceResults:[]};
}

function saveConfigValue(key,value) {
  const sh=SpreadsheetApp.getActive().getSheetByName("config");
  if(!sh)throw new Error("config 시트가 없습니다");
  if(sh.getLastRow()>1) {
    const rows=sh.getRange(2,1,sh.getLastRow()-1,2).getValues();
    for(let i=0;i<rows.length;i++) {
      if(String(rows[i][0])===key) {
        sh.getRange(i+2,2).setValue(value);
        CONFIG_CACHE=null;
        return;
      }
    }
  }
  sh.appendRow([key,value]);
  CONFIG_CACHE=null;
}

function recordQuotaMetric(job,startedAt,fetchCalls,details) {
  const seconds=Math.round((Date.now()-startedAt)/1000);
  logRun("quota_metrics",job,seconds,fetchCalls,details||"");
}

function runCollectWork() {
  const started=Date.now();
  FETCH_CALLS=0;
  DETAIL_FETCHES=0;
  LAST_FETCH_AT=0;
  resetCollectionIssues();
  let traffic={count:0,error:""},news={count:0,error:""};
  try {
    traffic=collectTraffic();
    news=collectAccidents();
    const updated=fmtDateTime(new Date());
    saveConfigValue("최종갱신시각",updated);
    const data=buildMainDataFromSheets();
    data.collected=updated;
    try { CacheService.getScriptCache().put(MAIN_DATA_CACHE_KEY,JSON.stringify(data),1800); }
    catch(e) { console.warn("[runCollect] 캐시 저장 실패: "+e.message); }
    const preview=data.trafficMessages.slice(0,10);
    preview.forEach(function(item,index){
      console.log("[메일 미리보기 "+(index+1)+"] "+item.text);
      logRun("preview","traffic",1,1,item.text);
    });
    if(!preview.length)console.log("[메일 미리보기] 확인 가능한 도로 통제 문장이 없습니다");
    const result={trafficCount:traffic.count,newsCount:news.count,
      preview:preview.map(function(item){return item.text;}),
      excludedNoRoad:COLLECTION_ISSUES.excludedNoRoad,
      excludedIrrelevant:COLLECTION_ISSUES.excludedIrrelevant,
      missingTime:COLLECTION_ISSUES.missingTime,
      missingNewsLocation:COLLECTION_ISSUES.missingNewsLocation,
      accidentFilters:COLLECTION_ISSUES.accidentFilters,
      sources:COLLECTION_ISSUES.sourceResults,
      fetchCalls:FETCH_CALLS,durationSec:Math.round((Date.now()-started)/1000)};
    console.log("[runCollect] "+JSON.stringify(result));
    return result;
  } catch(e) {
    logRun("collect","runCollect",traffic.count+news.count,0,e.message);
    throw e;
  } finally {
    const detail="excludedNoRoad="+COLLECTION_ISSUES.excludedNoRoad+
      "; excludedIrrelevant="+COLLECTION_ISSUES.excludedIrrelevant+
      "; missingTime="+COLLECTION_ISSUES.missingTime+
      "; missingNewsLocation="+COLLECTION_ISSUES.missingNewsLocation+
      "; detailFetchErrors="+COLLECTION_ISSUES.detailFetchErrors;
    recordQuotaMetric("runCollect",started,FETCH_CALLS,detail);
  }
}

function runCollect() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))throw new Error("다른 수집 작업이 실행 중입니다. 잠시 뒤 다시 시도해 주세요.");
  try { return runCollectWork(); }
  finally { lock.releaseLock(); }
}

function installCollectTrigger() {
  const interval=Number(getConfig()["수집주기분"]||30);
  if([15,30].indexOf(interval)<0)throw new Error("수집주기분은 15 또는 30만 설정할 수 있습니다.");
  ScriptApp.getProjectTriggers().forEach(function(trigger){
    if(trigger.getHandlerFunction()==="runCollect")ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger("runCollect").timeBased().everyMinutes(interval).create();
  logRun("trigger","runCollect",interval,1,"");
  return "runCollect 트리거를 "+interval+"분마다 실행하도록 등록했습니다.";
}

function parseKstDateTime(value) {
  const match=String(value||"").match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
  return match?new Date(match[1]+"-"+match[2]+"-"+match[3]+"T"+match[4]+":"+match[5]+":00+09:00"):null;
}

function isCollectionStale(now) {
  const cfg=getConfig();
  const last=parseKstDateTime(cfg["최종갱신시각"]);
  const interval=Number(cfg["수집주기분"]||30);
  return !last||now.getTime()-last.getTime()>=interval*60000;
}

function getQuotaReport() {
  const sh=SpreadsheetApp.getActive().getSheetByName("run_log");
  if(!sh||sh.getLastRow()<2)return "run_log에 수집 측정값이 없습니다. runCollect()를 실행해 주세요.";
  const firstRow=Math.max(2,sh.getLastRow()-999);
  const rows=sh.getRange(firstRow,1,sh.getLastRow()-firstRow+1,6).getValues();
  const metrics={runCollect:[],runHourly:[],runDaily:[]};
  rows.forEach(function(row){
    if(row[1]==="quota_metrics"&&metrics[row[2]]) {
      metrics[row[2]].push({seconds:Number(row[3])||0,fetch:Number(row[4])||0});
    }
  });
  if(!metrics.runCollect.length)return "runCollect 측정값이 없습니다. runCollect()를 실행해 주세요.";
  function average(items,key) {
    return items.reduce(function(sum,item){return sum+item[key];},0)/items.length;
  }
  const interval=Number(getConfig()["수집주기분"]||30);
  const collectRuns=Math.ceil(1440/interval);
  const estimatedFetch=Math.ceil(average(metrics.runCollect,"fetch")*collectRuns+
    (metrics.runHourly.length?average(metrics.runHourly,"fetch")*24:0)+
    (metrics.runDaily.length?average(metrics.runDaily,"fetch"):0));
  const estimatedSeconds=Math.ceil(average(metrics.runCollect,"seconds")*collectRuns+
    (metrics.runHourly.length?average(metrics.runHourly,"seconds")*24:0)+
    (metrics.runDaily.length?average(metrics.runDaily,"seconds"):0));
  const consumerRuntime=90*60,workspaceRuntime=6*60*60;
  const consumerFetch=20000,workspaceFetch=100000;
  const warning=estimatedSeconds>consumerRuntime||estimatedFetch>consumerFetch;
  const report="수집주기="+interval+"분; runCollect 예상="+collectRuns+"회/일"+
    "; 실측 표본(runCollect/runHourly/runDaily)="+metrics.runCollect.length+"/"+
    metrics.runHourly.length+"/"+metrics.runDaily.length+
    "; 예상 UrlFetch="+estimatedFetch+"/일 (개인 계정 한도 "+consumerFetch+
    ", Workspace "+workspaceFetch+")"+
    "; 예상 트리거 실행시간="+estimatedSeconds+"초/일 (개인 계정 한도 "+
    consumerRuntime+"초, Workspace "+workspaceRuntime+"초)"+
    (warning?"; 개인 계정 기준 한도 초과 예상—주기를 늘리세요.":"; 개인 계정 기준 예상 한도 이내.")+
    (metrics.runHourly.length&&metrics.runDaily.length?"":" 미실측 작업은 계산에서 빠져 있어 하한 추정입니다.");
  logRun("quota_report","getQuotaReport",estimatedSeconds,estimatedFetch,report);
  return report;
}

function isHoliday(date) {
  const cfg=getConfig();
  const dayText=fmtDate(date);
  if(!dayText)return false;
  const start=asKstDate(dayText);
  const end=new Date(start.getTime()+86400000);
  try {
    if (cfg["공휴일캘린더ID"]) {
      const cal=CalendarApp.getCalendarById(cfg["공휴일캘린더ID"]);
      if (cal&&cal.getEvents(start,end).length) return true;
    }
  } catch(e) {
    logRun("holiday","캘린더조회",0,0,e.message);
  }
  const sh=SpreadsheetApp.getActive().getSheetByName("holidays");
  if (sh&&sh.getLastRow()>1) {
    const rows=sh.getRange(2,1,sh.getLastRow()-1,1).getValues();
    for(let i=0;i<rows.length;i++) if(rows[i][0]&&fmtDate(rows[i][0])===fmtDate(start)) return true;
  }
  return false;
}

function koreanDay(date) {
  const parts=fmtDate(date).split("-");
  return ["일","월","화","수","목","금","토"][
    new Date(Date.UTC(+parts[0],+parts[1]-1,+parts[2])).getUTCDay()];
}
function splitDays(s) { return String(s||"").split(",").map(function(x){return x.trim();}).filter(Boolean); }

function getRecipientPlan(now) {
  const cfg=getConfig();
  const recipients=[];
  const holiday=isHoliday(now);
  const day=koreanDay(now);
  const hour=Number(fmtDateTime(now).substring(11,13));
  const isWeekend=day==="토"||day==="일";
  const ownerDays=splitDays(cfg["본인발송요일"]);
  const ownerCanSend=(!holiday&&!isWeekend)||cfg["본인공휴일발송"]==="Y";
  if(ownerDays.indexOf(day)>=0&&ownerCanSend) {
    if(+cfg["본인출근발송시"]===hour) recipients.push({email:cfg["본인이메일"],kind:"출근",self:true});
    if(+cfg["본인퇴근발송시"]===hour) recipients.push({email:cfg["본인이메일"],kind:"퇴근",self:true});
  }
  getSubscriberEntries().forEach(function(entry){
    if(entry.status!=="활성"||!entry.email)return;
    if((holiday||isWeekend)&&entry.weekendHoliday!=="Y")return;
    if(splitDays(entry.workDays).indexOf(day)<0)return;
    if(entry.inHour===hour)recipients.push({email:entry.email,kind:"출근",self:false});
    if(entry.outHour===hour)recipients.push({email:entry.email,kind:"퇴근",self:false});
  });
  return recipients;
}

function alreadySent(email,kind,date,hour) {
  const sh=SpreadsheetApp.getActive().getSheetByName("mail_log");
  if(!sh||sh.getLastRow()<2) return false;
  const prefix=fmtDate(date);
  const rows=sh.getRange(2,1,sh.getLastRow()-1,6).getValues();
  for(let i=0;i<rows.length;i++) {
    if(fmtDate(rows[i][0])===prefix&&rows[i][1]===kind&&rows[i][2]==email&&
      Number(fmtDateTime(rows[i][0]).substring(11,13))===hour)return true;
  }
  return false;
}

function runHourly() {
  const started=Date.now();
  FETCH_CALLS=0;
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000)) {
    recordQuotaMetric("runHourly",started,FETCH_CALLS,"lock=busy");
    return;
  }
  try {
    let now=nowKst();
    let plans=getRecipientPlan(now);
    if(!plans.length) {
      const prev=new Date(now.getTime()-60*60*1000);
      plans=getRecipientPlan(prev).filter(function(p){
        return !alreadySent(p.email,p.kind,prev,prev.getHours());
      });
      now=plans.length?prev:now;
    }
    if(!plans.length) return;
    if(isCollectionStale(now)) {
      try { runCollectWork(); }
      catch(e) { logRun("collect","runHourly-fallback",0,0,e.message); }
    }
    plans.forEach(function(p){
      if(alreadySent(p.email,p.kind,now,now.getHours())) return;
      try { sendMail(p.email,p.kind,false,p.self); }
      catch(e) { logMail(p.kind,p.email,"실패",e.message); }
    });
  } catch(e) {
    logRun("mail","runHourly",0,0,e.message);
    throw e;
  } finally {
    lock.releaseLock();
    recordQuotaMetric("runHourly",started,FETCH_CALLS,"");
  }
}

function getMainData() {
  try {
    const raw=CacheService.getScriptCache().get(MAIN_DATA_CACHE_KEY);
    if(raw) {
      const cached=JSON.parse(raw);
      if(cached&&cached.version===3)return cached;
    }
  } catch(e) {
    console.warn("[getMainData] 캐시 읽기 실패: "+e.message);
  }
  return refreshMainDataCache();
}

function refreshMainDataCache() {
  const data=buildMainDataFromSheets();
  try {
    CacheService.getScriptCache().put(MAIN_DATA_CACHE_KEY,JSON.stringify(data),1800);
  } catch(e) {
    console.warn("[getMainData] 캐시 저장 실패: "+e.message);
  }
  return data;
}

function buildMainDataFromSheets() {
  console.log("[getMainData] 시작");
  try {
    const now=nowKst(),today=fmtDate(now),cfg=getConfig();
    const horizon=Math.max(1,Number(cfg["주의사항일수"]||21));
    const unknownAgeHours=72;
    const analysis=readAnalysisRecords();
    const traffic=[],news=[],events=[],upcoming=[],needsConfirmation=[];
    logUiStep("분석 행 읽음",analysis.length);
    analysis.slice().reverse().forEach(function(original){
      const record=Object.assign({},original);
      record.status=analysisStatusAt(record,now);
      const start=asKstDate(record.startDateTime);
      const startDate=start?fmtDate(start):"";
      const end=asKstDate(record.endDateTime);
      const links=splitAnalysisLinks(record.links);
      const link=links[0]||"";
      const dateDiff=startDate?Math.floor((asKstDate(startDate)-todayStart())/86400000):null;
      if(record.type==="사고") {
        if(record.confidence==="하")return;
        if(!isRecentPublished(record.publishedAt,Math.max(1,Number(cfg["사고노출시간"]||24)),now))return;
        const newsItem={source:record.source,title:record.title||record.summary,
          date:record.publishedAt,region:record.road,warning:record.impact,
          message:record.summary,summary:record.summary,road:record.road,
          time:record.dailyStart||"",confidence:record.confidence,
          evidence:record.evidence,links:links,link:link};
        if(!news.some(function(item){return item.summary===newsItem.summary;}))news.push(newsItem);
        return;
      }
      if(record.confidence==="하") {
        if(!startDate&&isRecentPublished(record.publishedAt,unknownAgeHours,now)) {
          needsConfirmation.push({type:record.type,summary:record.summary,source:record.source,
            evidence:record.evidence,link:link,links:links,publishedAt:record.publishedAt});
        }
        return;
      }
      if(record.status==="종료")return;
      if(!startDate) {
        if(isRecentPublished(record.publishedAt,unknownAgeHours,now))
          needsConfirmation.push({type:record.type,summary:record.summary,source:record.source,
            evidence:record.evidence,link:link,links:links,publishedAt:record.publishedAt});
        return;
      }
      const common={source:record.source,type:record.type,name:record.title||record.summary,
        summary:record.summary,date:startDate,endDate:end?fmtDate(end):startDate,
        time:record.timeLabel||"",dailyStart:record.dailyStart,dailyEnd:record.dailyEnd,
        road:record.road,section:record.section,
        impact:record.impact,status:record.status,confidence:record.confidence,
        evidence:record.evidence,links:links,link:link,
        diff:dateDiff,repeat:record.repeat||"",basis:record.basis||"",
        allDay:record.allDay||false};
      if(dateDiff>=0&&dateDiff<=horizon)events.push(common);
      else if(dateDiff>horizon&&record.type==="행사")upcoming.push(common);
      const hasKnownTime=!!(record.dailyStart||record.allDay);
      const isToday=startDate===today;
      const isActive=record.status==="진행중"||(record.status==="예정"&&isToday);
      if(isToday&&isActive&&hasKnownTime&&incidentIsPublic(record,now)) {
        traffic.push(Object.assign({},common,{text:record.summary,group:record.status==="예정"?1:0}));
      }
    });
    news.sort(function(a,b){return String(b.date).localeCompare(String(a.date));});
    events.sort(function(a,b){return a.date.localeCompare(b.date)||a.time.localeCompare(b.time);});
    upcoming.sort(function(a,b){return a.date.localeCompare(b.date);});
    traffic.sort(function(a,b){return a.date.localeCompare(b.date)||a.time.localeCompare(b.time);});
    const lawRows=safeSheetRows("law_changes",500);
    logUiStep("법령 행 읽음",lawRows.length);
    const laws=[];
    lawRows.slice().reverse().forEach(function(r){
      if(laws.length>=8)return;
      const end=serializeSheetDate(r[7],false);
      if(end&&end<today)return;
      laws.push({name:String(r[1]||""),office:String(r[2]||""),type:String(r[3]||""),
        no:String(r[4]||""),pub:serializeSheetDate(r[5],false),
        impl:serializeSheetDate(r[6],false),end:end,
        link:absoluteSourceUrl(r[8],"법령")});
    });
    const result={version:3,traffic:traffic,trafficMessages:traffic,news:news,
      events:events,upcoming:upcoming.slice(0,3),needsConfirmation:needsConfirmation,
      laws:laws,quote:getDailyQuote(),collected:cfg["최종갱신시각"]||"미수집",
      webUrl:getWebAppUrl(),commute:{in:cfg["출근시간대"]||"07~09",
        out:cfg["퇴근시간대"]||"17~19"}};
    logUiStep("완료","traffic="+traffic.length+", news="+news.length+
      ", events="+events.length+", laws="+laws.length);
    return result;
  } catch(e) {
    console.error("[getMainData] 실패: "+e.stack);
    logUiStep("예외",e.message);
    return {version:3,traffic:[],trafficMessages:[],news:[],events:[],laws:[],upcoming:[],
      needsConfirmation:[],quote:{text:"",source:""},collected:"미수집",webUrl:getWebAppUrl(),
      commute:{in:"07~09",out:"17~19"},error:String(e.message||e)};
  }
}

function splitAnalysisLinks(value) {
  return String(value||"").split(/\s*[\n|]\s*/).filter(function(link,index,list){
    return /^https?:\/\//i.test(link)&&list.indexOf(link)===index;
  });
}

function getDailyQuote() {
  const sheet=SpreadsheetApp.getActive().getSheetByName("quotes");
  if(!sheet||sheet.getLastRow()<2) {
    console.warn("[quote] 사용 가능한 글귀가 없습니다. setupSheets()를 실행하세요.");
    return {text:"",source:""};
  }
  const map=getHeaderMap(sheet);
  ["글귀","출처","사용여부"].forEach(function(header){
    if(map[header]===undefined)throw new Error("quotes 헤더 누락: "+header);
  });
  const rows=sheet.getRange(2,1,sheet.getLastRow()-1,sheet.getLastColumn()).getValues();
  const quotes=rows.map(function(row,index){
    return {text:String(getHeaderValue(row,map,"글귀")||"").trim(),
      source:String(getHeaderValue(row,map,"출처")||"").trim(),index:index};
  }).filter(function(item){return item.text&&rows[item.index][map["사용여부"]]!=="N";});
  if(!quotes.length)return {text:"",source:""};
  const props=PropertiesService.getScriptProperties();
  const key="dailyQuoteHistory";
  const history=JSON.parse(props.getProperty(key)||"[]");
  const today=fmtDate(todayStart());
  const cached=history.find(function(item){return item.date===today;});
  if(cached)return {text:cached.text,source:cached.source};
  const cutoff=fmtDate(new Date(todayStart().getTime()-29*86400000));
  const recent=history.filter(function(item){return item.date>=cutoff&&item.date<today;});
  const used={};
  recent.forEach(function(item){used[item.index]=true;});
  const hash=parseInt(shaKey(today).substring(0,8),16);
  let selected=null;
  for(let offset=0;offset<quotes.length;offset++) {
    const candidate=quotes[(hash+offset)%quotes.length];
    if(!used[candidate.index]){selected=candidate;break;}
  }
  if(!selected)selected=quotes[hash%quotes.length];
  const next=recent.concat([{date:today,index:selected.index,text:selected.text,source:selected.source}])
    .slice(-30);
  props.setProperty(key,JSON.stringify(next));
  return {text:selected.text,source:selected.source||DEFAULT_QUOTE_SOURCE};
}

function normalizeStoredTime(value) {
  const text=String(value||"").trim();
  if(/^\d{2}:\d{2}$/.test(text))return text;
  return parseTimeRange(text).start;
}

function trafficReasonSentence(reason) {
  if(/사고|추돌|충돌/.test(reason))return "사고 관련 통제 정보가 있어 이 방면은 주의하세요";
  if(/공사|포장|점검/.test(reason))return reason+"로 서행이 예상됩니다";
  if(/우회/.test(reason))return "우회를 권장합니다";
  if(/마라톤|대회/.test(reason))return "마라톤 행사 통제로 정체가 예상됩니다";
  if(/집회/.test(reason))return "집회 통제로 정체가 예상됩니다";
  if(/행사/.test(reason))return "행사 통제로 정체가 예상됩니다";
  return reason+"로 통제되어 정체가 예상됩니다";
}

function formatTrafficMessage(item) {
  if(item.summary)return item.summary;
  const time=item.startTime?(item.endTime?item.startTime+"~"+item.endTime:item.startTime):"시간 확인 필요";
  return time+"  "+item.road+": "+trafficReasonSentence(item.reason);
}

function buildTrafficMessages(items) {
  const now=nowKst();
  const currentMinutes=now.getHours()*60+now.getMinutes();
  const today=fmtDate(now);
  const messages=[],seenTitle={},seenRoute={};
  items.forEach(function(item){
    if(!item.startTime&&!item.endTime)return;
    if(item.start&&item.start!==today)return;
    if(item.end&&item.end<today)return;
    if(!/(?:고속도로|대로|로|길|교차로|터널)$/.test(item.road))return;
    if(/교통조사자료|교통량정보|통계|조사|용역|입찰|채용|보도자료/.test(item.title))return;
    const titleKey=item.title.replace(/\s+/g," ").trim().toLowerCase();
    const routeKey=(item.road+"|"+item.reason).toLowerCase();
    if(seenTitle[titleKey]||seenRoute[routeKey])return;
    seenTitle[titleKey]=true;
    seenRoute[routeKey]=true;
    const start=item.startTime?Number(item.startTime.slice(0,2))*60+Number(item.startTime.slice(3,5)):null;
    const end=item.endTime?Number(item.endTime.slice(0,2))*60+Number(item.endTime.slice(3,5)):null;
    let group=2,sortTime=1440;
    if(start!==null) {
      sortTime=start;
      if(start>currentMinutes) {
        if(start-currentMinutes>120)return;
        group=1;
      } else if(end===null||end>currentMinutes)group=0;
      else return;
    }
    messages.push({group:group,sortTime:sortTime,time:item.startTime&&item.endTime?
      item.startTime+"~"+item.endTime:item.startTime||"",road:item.road,
      reason:item.reason,text:"",link:item.link,source:item.source,title:item.title});
  });
  messages.sort(function(a,b){return a.group-b.group||a.sortTime-b.sortTime||a.road.localeCompare(b.road);});
  messages.forEach(function(item){item.text=formatTrafficMessage(item);});
  return messages;
}

function formatAccidentMessage(item) {
  if(item.summary)return item.summary;
  const time=item.date&&item.date.length>=16?item.date.substring(11,16)+" 보도":"최근 보도";
  return time+"  "+item.region+" 사고 → 이 방면은 주의하세요";
}

function parseCommuteBand(value) {
  const match=String(value||"").match(/(\d{1,2})(?::(\d{2}))?\s*(?:~|-|–|－)\s*(\d{1,2})(?::(\d{2}))?/);
  if(!match)return null;
  const start=Number(match[1])*60+Number(match[2]||0);
  const end=Number(match[3])*60+Number(match[4]||0);
  return start<=end?{start:start,end:end}:null;
}

function timeOverlapsBand(startValue,endValue,band) {
  if(!band||!startValue)return false;
  const start=String(startValue).match(/^(\d{2}):(\d{2})$/);
  if(!start)return false;
  const startMinutes=Number(start[1])*60+Number(start[2]);
  if(!endValue)return startMinutes>=band.start&&startMinutes<=band.end;
  const end=String(endValue).match(/^(\d{2}):(\d{2})$/);
  if(!end)return false;
  const endMinutes=Number(end[1])*60+Number(end[2]);
  return startMinutes<=band.end&&endMinutes>=band.start;
}

function shiftCommuteBand(band,sendHour) {
  if(!band||!Number.isInteger(Number(sendHour))||Number(sendHour)<0||Number(sendHour)>23)return band;
  const shift=Number(sendHour)-Math.floor(band.start/60);
  return {start:band.start+shift*60,end:band.end+shift*60};
}

function getPersonalizedEvents(events,workDays,config,inHour,outHour) {
  const cfg=config||getConfig();
  const days=Array.isArray(workDays)?workDays:splitDays(workDays);
  const inBand=shiftCommuteBand(parseCommuteBand(cfg["출근시간대"]||"07~09"),inHour);
  const outBand=shiftCommuteBand(parseCommuteBand(cfg["퇴근시간대"]||"17~19"),outHour);
  return (events||[]).filter(function(event){
    const date=asKstDate(event.date);
    if(!date||days.indexOf(koreanDay(date))<0)return false;
    return timeOverlapsBand(event.dailyStart,event.dailyEnd,inBand)||
      timeOverlapsBand(event.dailyStart,event.dailyEnd,outBand);
  }).map(function(event){
    const date=asKstDate(event.date);
    const parts=fmtDate(date).split("-");
    return Object.assign({},event,{commuteImpact:true,
      workdayLabel:(Number(parts[1])+"/"+Number(parts[2])+" "+koreanDay(date)+" 근무일")});
  });
}

function testAnalysis() {
  const reference=asKstDate("2026-11-26 12:00");
  const results=[];
  function record(name,passed,details) {
    const result={name:name,passed:!!passed,details:details||""};
    results.push(result);
    console.log("[testAnalysis] "+JSON.stringify(result));
  }
  const first=parseIncidentFacts("11일부터 13일까지 ○○로 포장공사로 차로 통제",
    "2026-11-10 09:00",reference);
  record("11/10 포장공사 일정 종료 및 미노출",
    first.startDate==="2026-11-11"&&first.endDate==="2026-11-13"&&
      first.status==="종료"&&!incidentIsPublic(first,reference),
    JSON.stringify({start:first.startDate,end:first.endDate,status:first.status,confidence:first.confidence}));

  const second=makeAnalysisRecord("이날 오전 7시께 신천대로에서 추돌사고가 발생해 차량 통제가 이어졌다",
    {title:"대구 교통사고",source:"매일신문",link:"https://www.imaeil.com/page/view/test",
      publishedAt:"2026-11-26 08:00",referenceNow:reference});
  record("당일 사고 시각·도로 추출",
    second.type==="사고"&&second.dailyDate==="2026-11-26"&&second.dailyStart==="07:00"&&
      second.road.indexOf("신천대로")>=0&&second.summary.indexOf("07:00께")>=0,
    JSON.stringify({summary:second.summary,road:second.road,time:second.dailyStart}));

  const third=makeAnalysisRecord("28일 오전 6시~오후 2시 달서구 일원 마라톤 대회로 교통통제",
    {title:"대구 마라톤",source:"대구MBC",link:"https://dgmbc.com/NewsArticle/1",
      publishedAt:"2026-11-24 10:00",referenceNow:reference});
  const personalized=getPersonalizedEvents([{
    date:third.dailyDate,type:third.type,summary:third.summary,dailyStart:third.dailyStart,
    dailyEnd:third.dailyEnd
  }],["토"],{"출근시간대":"07~09","퇴근시간대":"17~19"},7,17);
  record("11/28 토요일 출퇴근 영향",
    third.dailyDate==="2026-11-28"&&third.dailyStart==="06:00"&&
      third.dailyEnd==="14:00"&&third.status==="예정"&&personalized.length===1,
    JSON.stringify({date:third.dailyDate,start:third.dailyStart,end:third.dailyEnd,
      status:third.status,personalized:personalized.length}));

  const fourth=makeAnalysisRecord("도로 보수공사로 통제 예정",
    {title:"도로 보수공사",source:"대구교통종합정보 공지",
      link:"https://car.daegu.go.kr/center/notice",publishedAt:"2026-11-20 09:00",
      referenceNow:reference});
  record("날짜 없는 통제는 기간불명·현재 미노출",
    fourth.status==="기간불명"&&!incidentIsPublic(fourth,reference),
    JSON.stringify({status:fourth.status,confidence:fourth.confidence}));

  const duplicateA=makeAnalysisRecord("이날 오전 7시께 신천대로에서 추돌사고",
    {title:"사고 기사 A",source:"매일신문",link:"https://www.imaeil.com/a",
      publishedAt:"2026-11-26 08:00",referenceNow:reference});
  const duplicateB=makeAnalysisRecord("이날 오전 7시께 신천대로에서 추돌사고",
    {title:"사고 기사 B",source:"영남일보",link:"https://www.yeongnam.com/b",
      publishedAt:"2026-11-26 08:30",referenceNow:reference});
  const merged=mergeAnalysisRecords([duplicateA,duplicateB]);
  record("동일 사고 병합 및 출처 링크 보존",
    merged.length===1&&splitAnalysisLinks(merged[0].links).length===2,
    JSON.stringify({records:merged.length,links:splitAnalysisLinks(merged[0].links).length}));

  const sixth=parseIncidentFacts("2~3일 야간 ○○대교 점검",
    "2026-11-28 09:00",asKstDate("2026-11-28 12:00"));
  record("게시일 기준 다음 달 일자 해석",
    sixth.startDate==="2026-12-02"&&sixth.endDate==="2026-12-03"&&
      sixth.timeLabel==="야간",
    JSON.stringify({start:sixth.startDate,end:sixth.endDate,time:sixth.timeLabel}));

  const seventh=parseIncidentFacts("매주 토요일 오전 ○○로 일부 통제",
    "2026-11-25 09:00",reference);
  record("매주 토요일 다음 일정 반복 인식",
    seventh.startDate==="2026-11-28"&&seventh.repeat==="매주 토요일",
    JSON.stringify({start:seventh.startDate,repeat:seventh.repeat,status:seventh.status}));

  const passed=results.filter(function(result){return result.passed;}).length;
  const summary=passed+"/"+results.length+" 인수 테스트 통과";
  logRun("test","testAnalysis",results.length,passed,summary);
  return {passed:passed,total:results.length,summary:summary,results:results};
}

function mailLinkList(links) {
  return (links||[]).map(function(url,index){
    return "<a href=\""+esc(url)+"\" target=\"_top\" rel=\"noopener\">출처 "+(index+1)+"</a>";
  }).join(" · ");
}

function mailBadge(type) {
  const colors={
    "사고":["#fee2e2","#991b1b"],"통제":["#ffedd5","#9a3412"],
    "공사":["#fef3c7","#92400e"],"행사":["#dbeafe","#1e40af"],
    "집회":["#dbeafe","#1e40af"],"정보":["#f1f5f9","#475569"]
  };
  const color=colors[type]||colors["정보"];
  return "<span style=\"display:inline-block;padding:3px 8px;border-radius:12px;background:"+
    color[0]+";color:"+color[1]+";font-size:12px;font-weight:bold\">"+esc(type||"정보")+"</span>";
}

function mailRecordCard(record,type) {
  const evidence=record.evidence?("<div style=\"margin-top:7px;color:#475569;font-size:13px\">근거: "+
    esc(record.evidence)+"</div>"):"";
  const links=mailLinkList(record.links&&record.links.length?record.links:(record.link?[record.link]:[]));
  const certainty=record.confidence==="하"?" · 예상":"";
  const when=record.date||record.publishedAt||"기간 확인 필요";
  const details=[record.workdayLabel||"",when,record.time||"",record.road||"",record.section||"",record.impact||""]
    .filter(Boolean).join(" · ");
  return "<tr style=\"page-break-inside:avoid;break-inside:avoid\"><td style=\"padding:11px;border:1px solid #e2e8f0;background:#ffffff;page-break-inside:avoid\">"+
    mailBadge(type||record.type)+certainty+
    "<div style=\"margin-top:7px;font-size:15px;font-weight:bold;color:#172033\">"+
    esc(record.summary||record.message||record.name||"")+"</div>"+
    "<div style=\"margin-top:6px;color:#334155;font-size:13px\">"+esc(details)+"</div>"+
    evidence+(links?"<div style=\"margin-top:7px;font-size:12px\">"+links+"</div>":"")+
    "</td></tr>";
}

function buildMailText(kind,data,unsub) {
  const lines=["대구 출퇴근 교통 알리미","",kind==="출근"?"출근 시간대 교통":"퇴근 시간대 교통",
    fmtDateTime(new Date())+" ("+koreanDay(nowKst())+")","수집 기준 "+(data.collected||"미수집")];
  lines.push("","오늘 요약: 사고 "+data.news.length+"건, 진행 중 교통상황 "+
    data.trafficMessages.filter(function(item){return item.status==="진행중";}).length+
    "건, 내 출퇴근 영향 "+(data.personalizedEvents||[]).length+"건");
  if(data.trafficMessages.length) {
    lines.push("","지금의 교통상황");
    data.trafficMessages.forEach(function(item){
      lines.push(item.summary+" ["+item.type+"] "+(item.links||[]).join(" "));
    });
  }
  lines.push("","오늘의 사고");
  if(data.news.length)data.news.forEach(function(item){
    lines.push(formatAccidentMessage(item)+" ["+item.source+"] "+(item.links||[]).join(" "));
  });
  else lines.push("오늘 접수된 사고 기사가 없습니다.");
  if(data.personalizedEvents&&data.personalizedEvents.length) {
    lines.push("","내 출퇴근에 영향 있는 다가오는 일정");
    data.personalizedEvents.forEach(function(item){
      lines.push(item.workdayLabel+" · "+item.summary+" ["+item.date+" "+item.time+"] "+
        (item.links||[]).join(" "));
    });
  }
  if(data.events.length) {
    lines.push("","다가오는 일정");
    data.events.forEach(function(item){lines.push(item.date+" "+item.time+" "+item.summary+" "+item.link);});
  }
  if(data.laws.length) {
    lines.push("","최근 바뀐 교통법");
    data.laws.forEach(function(item){lines.push(item.name+" · 공포 "+item.pub+" · 시행 "+item.impl+" "+item.link);});
  }
  if(data.quote&&data.quote.text)lines.push("","오늘의 행운 글귀",data.quote.text+
    (data.quote.source?" — "+data.quote.source:""));
  lines.push("","수집 시점 기준 정보이며 실시간이 아닙니다.");
  if(unsub)lines.push("수신 거부: "+unsub);
  return lines.join("\n");
}

function buildMailHtml(kind,email,data) {
  data=data||getMainData();
  const entries=getSubscriberEntries();
  const subscriber=entries.find(function(entry){return entry.email===String(email||"").toLowerCase();});
  const unsubscribe=subscriber?buildUrl("unsubscribe",{token:subscriber.token}):"";
  const trafficCards=data.trafficMessages.map(function(item){return mailRecordCard(item,item.type);}).join("");
  const accidentCards=data.news.map(function(item){return mailRecordCard(item,"사고");}).join("");
  const scheduleCards=(data.personalizedEvents||[]).map(function(item){
    return mailRecordCard(item,item.type);
  }).join("");
  const laws=data.laws.map(function(item){
    const links=item.link?mailLinkList([item.link]):"";
    return "<tr style=\"page-break-inside:avoid;break-inside:avoid\"><td style=\"padding:10px;border:1px solid #e2e8f0;page-break-inside:avoid\">"+
      mailBadge(item.type||"교통법")+"<div style=\"margin-top:6px;font-weight:bold\">"+
      esc(item.name)+"</div><div style=\"margin-top:5px;color:#475569\">공포 "+
      esc(item.pub)+" · 시행 "+esc(item.impl)+"</div><div style=\"margin-top:6px\">"+links+"</div></td></tr>";
  }).join("");
  const sent=nowKst();
  const title=kind==="출근"?"출근 시간대 교통은 어떨까요?":"퇴근 시간대 교통은 어떨까요?";
  const summary="사고 "+data.news.length+"건 · 진행 중 교통상황 "+
    data.trafficMessages.filter(function(item){return item.status==="진행중";}).length+
    "건 · 내 출퇴근 영향 "+(data.personalizedEvents||[]).length+"건";
  function section(titleText,rows) {
    if(!rows)return "";
    return "<tr><td style=\"padding:10px 0 4px;font-size:16px;font-weight:bold;color:#172033\">"+
      esc(titleText)+"</td></tr><tr><td><table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\">"+
      rows+"</table></td></tr>";
  }
  return "<!doctype html><html><head><meta charset=\"utf-8\"></head><body style=\"margin:0;padding:12px;background:#ffffff;color:#172033;font-family:Pretendard,Apple SD Gothic Neo,Malgun Gothic,sans-serif\">"+
    "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\"><tr><td align=\"center\">"+
    "<table role=\"presentation\" width=\"600\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" style=\"width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e8f0\">"+
    "<tr><td style=\"padding:18px;background:#ffffff;border-bottom:1px solid #e2e8f0\"><div style=\"font-size:20px;font-weight:bold\">대구 출퇴근 교통 알리미</div>"+
    "<div style=\"margin-top:6px;font-size:15px;font-weight:bold\">"+esc(title)+"</div>"+
    "<div style=\"margin-top:5px;color:#475569;font-size:12px\">"+esc(fmtDate(sent)+" "+koreanDay(sent)+"요일 · 발송 "+fmtDateTime(sent)+
      " · 수집 "+(data.collected||"미수집"))+"</div></td></tr>"+
    "<tr><td style=\"padding:12px;background:#ffffff;border-bottom:1px solid #e2e8f0\"><b>오늘의 한 줄 요약</b><div style=\"margin-top:5px\">"+esc(summary)+"</div></td></tr>"+
    "<tr><td style=\"padding:12px\"><table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\">"+
    section("지금의 교통상황",trafficCards)+
    section("오늘의 사고",accidentCards||"<tr><td style=\"padding:10px;border:1px solid #e2e8f0\">오늘 접수된 사고 기사가 없습니다.</td></tr>")+
    section("내 출퇴근에 영향 있는 다가오는 일정",scheduleCards)+
    section("다가오는 일정",(data.events||[]).filter(function(item){
      return !(data.personalizedEvents||[]).some(function(personal){return personal.date===item.date&&personal.summary===item.summary;});
    }).map(function(item){return mailRecordCard(item,item.type);}).join(""))+
    section("최근 바뀐 교통법",laws)+
    section("오늘의 행운 글귀",data.quote&&data.quote.text?
      "<tr><td style=\"padding:12px;border:1px solid #e2e8f0;background:#ffffff;font-size:15px\">"+
      esc(data.quote.text)+"<div style=\"margin-top:6px;color:#64748b;font-size:12px\">"+
      esc(data.quote.source||"")+"</div></td></tr>":"")+
    "</table></td></tr><tr><td style=\"padding:12px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px\">"+
    "수집 시점 기준 정보이며 실시간이 아닙니다. "+
    (unsubscribe?"<a href=\""+esc(unsubscribe)+"\" target=\"_top\" rel=\"noopener\">수신 거부</a>":"")+
    "<div style=\"margin-top:5px\">날짜·시간·장소는 각 출처가 공개한 내용에서 추출했습니다.</div></td></tr>"+
    "</table></td></tr></table></body></html>";
}

function sendMail(email,kind,isTest,isOwner) {
  const cfg=getConfig();
  const data=Object.assign({},getMainData());
  const normalizedEmail=String(email||"").toLowerCase();
  const subscriber=getSubscriberEntries().find(function(entry){return entry.email===normalizedEmail;});
  const workDays=subscriber?splitDays(subscriber.workDays):splitDays(cfg["본인발송요일"]);
  data.personalizedEvents=getPersonalizedEvents(data.events,workDays,cfg,
    subscriber?subscriber.inHour:cfg["본인출근발송시"],
    subscriber?subscriber.outHour:cfg["본인퇴근발송시"]);
  const subject=(kind==="출근"?"[자동] 출근 시간대 교통은 어떨까요?":"[자동] 퇴근 시간대 교통은 어떨까요?");
  const html=buildMailHtml(kind,email,data);
  const unsubscribe=subscriber?buildUrl("unsubscribe",{token:subscriber.token}):"";
  const text=buildMailText(kind,data,unsubscribe);
  let attachments=[];
  const pdfSetting=isOwner?cfg["PDF첨부_본인"]:cfg["PDF첨부_구독자"];
  if(pdfSetting==="Y") {
    const pdf=Utilities.newBlob(html,"text/html","traffic-report.html")
      .getAs("application/pdf").setName("대구출퇴근교통알리미_"+fmtDate(todayStart())+".pdf");
    attachments=[pdf];
  }
  GmailApp.sendEmail(email,subject,text,{
    htmlBody:html,name:cfg["보낸이이름"]||"대구 출퇴근 교통 알리미",attachments:attachments
  });
  logMail(isTest?"테스트":kind,email,"성공","",subject);
}

function sendTestMail() {
  const cfg=getConfig();
  const recipient=String(cfg["본인이메일"]||"").trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error("config의 본인이메일 주소를 확인해 주세요.");
  }
  try {
    sendMail(recipient,"출근",true,true);
    return "실제 출근 알림과 같은 형식의 메일을 발송했습니다: "+recipient;
  } catch(e) {
    logMail("테스트",recipient,"실패",e.message,"[자동] 출근 시간대 교통은 어떨까요?");
    throw e;
  }
}

function logMail(kind,email,result,error,title) {
  const sh=SpreadsheetApp.getActive().getSheetByName("mail_log");
  if(sh) sh.appendRow([new Date(),kind,email,title||"",result,error||""]);
  logRun("mail",kind,1,1,error||"");
}

function createToken() {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    Utilities.getUuid()+new Date().getTime())).replace(/=+$/,"");
}

function submitSubscribe(data) {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(10000)) throw new Error("현재 신청이 많아 잠시 후 다시 시도해 주세요");
  try {
    const email=String(data.email||"").trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("이메일 형식을 확인해 주세요");
    if(!data.consent) throw new Error("개인정보 수집·이용에 동의해 주세요");
    const workDays=Array.isArray(data.workDays)?data.workDays:[];
    if(!workDays.length) throw new Error("근무 요일을 하나 이상 선택해 주세요");
    const allowedDays=["월","화","수","목","금","토","일"];
    if(workDays.some(function(day){return allowedDays.indexOf(day)<0;})||
      workDays.some(function(day,index){return workDays.indexOf(day)!==index;})) {
      throw new Error("요일 선택이 올바르지 않습니다");
    }
    const inHour=Number(data.inHour),outHour=Number(data.outHour);
    if(!Number.isInteger(inHour)||!Number.isInteger(outHour)||inHour<0||inHour>23||outHour<0||outHour>23) {
      throw new Error("시 선택이 올바르지 않습니다");
    }
    const cfg=getConfig();
    const sh=SpreadsheetApp.getActive().getSheetByName("subscribers");
    if(!sh)throw new Error("subscribers 시트가 없습니다. setupSheets()를 실행하세요.");
    const entries=getSubscriberEntries();
    const existing=entries.find(function(entry){return entry.email===email;});
    if(!existing) {
      const today=fmtDate(todayStart());
      const countToday=entries.filter(function(entry){
        return entry.submittedAt&&fmtDate(asKstDate(entry.submittedAt))===today;
      }).length;
      if(countToday>=Number(cfg["일일신청상한"]||30)) {
        return {status:"limit",message:"오늘은 신청이 마감되었습니다. 내일 다시 시도해 주세요."};
      }
    }
    const token=existing&&existing.token?existing.token:createToken();
    writeSubscriberRecord({
      submittedAt:existing&&existing.submittedAt?existing.submittedAt:new Date(),
      email:email,workDays:workDays.join(","),inHour:inHour,outHour:outHour,
      weekendHoliday:data.holiday?"Y":"N",consent:"Y",status:"대기",token:token
    },existing?existing.rowNumber:null);
    const confirm=buildUrl("confirm",{token:token});
    if(!confirm)throw new Error("웹 앱 URL을 가져오지 못했습니다. 배포된 /exec URL을 config에 입력하세요.");
    logRun("link","subscribe-confirm",0,0,redactTokenUrl(confirm));
    GmailApp.sendEmail(email,"[대구 출퇴근 교통 알리미] 구독 확인",
      "아래 링크를 눌러야 알림이 시작됩니다.\n"+confirm,
      {htmlBody:"<p>아래 버튼을 눌러야 알림이 시작됩니다.</p><p><a href=\""+esc(confirm)+"\" target=\"_top\">구독 확인</a></p>",
        name:cfg["보낸이이름"]||"대구 출퇴근 교통 알리미"});
    logRun("subscribe","신청",1,1,"");
    return existing ?
      {status:"already",message:"이미 신청된 이메일입니다. 설정을 갱신했고 확인 메일을 다시 보냈습니다."} :
      {status:"pending",message:"신청이 접수되었습니다. 확인 메일의 링크를 눌러야 알림이 시작됩니다."};
  } catch(e) {
    logRun("subscribe","신청 실패",0,0,e.message);
    throw e;
  } finally { lock.releaseLock(); }
}

function getWebAppUrl() {
  const cfg=getConfig();
  let url=String(cfg["웹앱URL"]||"").trim();
  if(!url) {
    try { url=String(ScriptApp.getService().getUrl()||"").trim(); }
    catch(e) {
      console.error("[getWebAppUrl] "+e.message);
      logRun("link","웹 앱 URL 조회",0,0,e.message);
      return "";
    }
  }
  url=url.replace(/\/+$/,"");
  if(url&&!/\/exec$/.test(url)&&!WEBAPP_URL_WARNED) {
    WEBAPP_URL_WARNED=true;
    const warning="웹앱 URL이 /exec로 끝나지 않습니다: "+url;
    console.warn("[getWebAppUrl] "+warning);
    logRun("link","웹 앱 URL 경고",0,0,warning);
  }
  return url;
}

function buildUrl(page,params) {
  const base=getWebAppUrl();
  if(!base)return "";
  const query=[];
  if(page)query.push("page="+encodeURIComponent(page));
  Object.keys(params||{}).forEach(function(key){
    const value=params[key];
    if(value!==undefined&&value!==null&&String(value)!=="")
      query.push(encodeURIComponent(key)+"="+encodeURIComponent(String(value)));
  });
  if(!query.length)return base;
  return base+(base.indexOf("?")>=0?"&":"?")+query.join("&");
}

function redactTokenUrl(url) {
  return String(url||"").replace(/([?&]token=)[^&]*/i,"$1[redacted]");
}

function setSubscriberStatus(token,status) {
  if(!token) return false;
  const sh=SpreadsheetApp.getActive().getSheetByName("subscribers");
  if(!sh||sh.getLastRow()<2) return false;
  const map=getHeaderMap(sh);
  if(map["토큰"]===undefined||map["상태"]===undefined)
    throw new Error("subscribers 헤더에 상태 또는 토큰이 없습니다.");
  const values=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
  for(let i=0;i<values.length;i++) {
    if(String(getHeaderValue(values[i],map,"토큰"))===token) {
      sh.getRange(i+2,map["상태"]+1).setValue(status);
      return true;
    }
  }
  return false;
}

function doGet(e) {
  try {
    const params=e&&e.parameter||{};
    const page=params.page||"main";
    const token=params.token||"";
    console.log("[doGet] 페이지",page);
    const webAppUrl=getWebAppUrl();
    if(page==="subscribe")logRun("link","route:subscribe",0,0,buildUrl("subscribe"));
    if(page==="confirm"||page==="unsubscribe")
      logRun("link","route:"+page,0,0,redactTokenUrl(buildUrl(page,{token:token})));
    if(page==="subscribe") {
      const t=HtmlService.createTemplateFromFile("subscribe");
      t.homeUrl=buildUrl("",{});
      return t.evaluate().setTitle("출퇴근 알림 신청").setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    if(page==="confirm"||page==="unsubscribe") {
      const status=page==="confirm"?"활성":"해지";
      const ok=setSubscriberStatus(token,status);
      const t=HtmlService.createTemplateFromFile("result");
      t.homeUrl=buildUrl("",{});
      t.title=ok?(page==="confirm"?"구독 확인 완료":"수신 거부 완료"):"잘못된 링크입니다";
      t.message=ok?(page==="confirm"?"이제 선택한 출퇴근 시간에 알림을 받습니다.":"앞으로 알림을 보내지 않습니다."):"확인 링크가 올바른지 확인해 주세요.";
      return t.evaluate().setTitle(t.title).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    const t=HtmlService.createTemplateFromFile("index");
    t.webAppUrl=webAppUrl;
    t.subscribeUrl=buildUrl("subscribe");
    return t.evaluate().setTitle("대구 출퇴근 교통 알리미").setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  } catch(e2) {
    console.error("[doGet] 실패: "+e2.stack);
    const t=HtmlService.createTemplateFromFile("result");
    t.homeUrl=buildUrl("",{});
    t.title="페이지를 열지 못했습니다";
    t.message=String(e2.message||e2);
    return t.evaluate().setTitle(t.title).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
}

