const TZ = "Asia/Seoul";
const SHEET_NAMES = [
  "config",
  "traffic_log",
  "news_accident",
  "events_caution",
  "law_changes",
  "subscribers",
  "mail_log",
  "run_log",
  "holidays",
  "keywords",
  "analysis",
  "analysis_rejects",
  "quotes",
];
const MAIN_DATA_CACHE_KEY = "daeguTrafficMainDataV3";
const MAX_SOURCE_FETCHES = 28;
const MAX_MIGRATION_ROWS_PER_SHEET = 500;
const DEFAULT_QUOTE_SOURCE = "자체 작성";
var FETCH_CALLS = 0;
var DETAIL_FETCHES = 0;
var LAST_FETCH_AT = 0;
var LAST_FETCH_BY_HOST = {};
var WEBAPP_URL_WARNED = false;
var CONFIG_CACHE = null;
var KEYWORD_CACHE = {};
var COLLECTION_ISSUES = {
  excludedNoRoad: 0,
  excludedIrrelevant: 0,
  missingTime: 0,
  missingNewsLocation: 0,
  detailFetchErrors: 0,
  accidentFilters: {},
  sourceResults: [],
  analysisRejects: [],
};

const HEADERS = {
  config: ["항목", "값"],
  traffic_log: [
    "수집일시",
    "출처",
    "구분",
    "제목",
    "도로구간",
    "사유",
    "시작일",
    "종료일",
    "통제시작시각",
    "통제종료시각",
    "상태",
    "링크",
    "중복키",
  ],
  news_accident: [
    "수집일시",
    "출처",
    "제목",
    "발행일시",
    "지역도로",
    "주의문구",
    "링크",
    "중복키",
  ],
  events_caution: [
    "수집일시",
    "출처",
    "유형",
    "행사명",
    "일자",
    "시간",
    "통제구간",
    "링크",
    "중복키",
  ],
  law_changes: [
    "수집일시",
    "법령명",
    "소관부처",
    "개정구분",
    "공포번호",
    "공포일",
    "시행일",
    "노출종료일",
    "링크",
    "중복키",
  ],
  subscribers: [
    "신청일시",
    "이메일",
    "근무요일",
    "출근시",
    "퇴근시",
    "공휴일수신",
    "동의",
    "상태",
    "토큰",
  ],
  mail_log: ["발송일시", "구분", "수신자", "제목", "결과", "오류"],
  run_log: ["실행일시", "작업", "소스", "수집건수", "신규건수", "오류"],
  holidays: ["날짜", "이름"],
  keywords: ["분류", "키워드", "비고"],
  analysis: [
    "분석일시",
    "유형",
    "요약문장",
    "도로",
    "구간",
    "시작일시",
    "종료일시",
    "일일시작",
    "일일종료",
    "영향",
    "상태",
    "신뢰도",
    "근거발췌",
    "출처",
    "링크",
    "게시일",
    "중복키",
  ],
  analysis_rejects: ["검토일시", "출처", "제목", "링크", "제외사유"],
  quotes: ["글귀", "출처", "사용여부"],
};

function safeRange(sheet, row, col, numRows, numCols, context) {
  const values = [row, col, numRows, numCols];
  if (
    !sheet ||
    values.some(function (value) {
      return typeof value !== "number" || !Number.isInteger(value) || value < 1;
    })
  ) {
    const detail =
      (context || "unknown") +
      ": row=" +
      row +
      ", col=" +
      col +
      ", numRows=" +
      numRows +
      ", numCols=" +
      numCols +
      (sheet ? "" : "; sheet is missing");
    console.error("[safeRange] 잘못된 범위: " + detail);
    try {
      logRun("range", "safeRange", 0, 0, detail);
    } catch (e) {
      console.error("[safeRange] run_log 기록 실패: " + e.message);
    }
    return null;
  }
  try {
    return sheet.getRange(row, col, numRows, numCols);
  } catch (e) {
    const detail =
      (context || "unknown") +
      ": " +
      e.message +
      " (row=" +
      row +
      ", col=" +
      col +
      ", numRows=" +
      numRows +
      ", numCols=" +
      numCols +
      ")";
    console.error("[safeRange] " + detail);
    try {
      logRun("range", "safeRange", 0, 0, detail);
    } catch (logError) {
      console.error("[safeRange] run_log 기록 실패: " + logError.message);
    }
    return null;
  }
}

function writeValuesSafe(sheet, row, col, values, context) {
  if (!Array.isArray(values) || !values.length) return false;
  const width = Array.isArray(values[0]) ? values[0].length : 0;
  if (
    width < 1 ||
    values.some(function (value) {
      return !Array.isArray(value) || value.length !== width;
    })
  ) {
    const detail = (context || "unknown") + ": non-rectangular values";
    console.error("[writeValuesSafe] " + detail);
    try {
      logRun("range", "writeValuesSafe", values.length, 0, detail);
    } catch (e) {
      console.error("[writeValuesSafe] run_log 기록 실패: " + e.message);
    }
    return false;
  }
  const range = safeRange(sheet, row, col, values.length, width, context);
  if (!range) return false;
  try {
    range.setValues(values);
    return true;
  } catch (e) {
    const detail = (context || "unknown") + ": " + e.message;
    console.error("[writeValuesSafe] " + detail);
    try {
      logRun("range", "writeValuesSafe", values.length, 0, detail);
    } catch (logError) {
      console.error("[writeValuesSafe] run_log 기록 실패: " + logError.message);
    }
    return false;
  }
}

function writeValueSafe(sheet, row, col, value, context) {
  const range = safeRange(sheet, row, col, 1, 1, context);
  if (!range) return false;
  try {
    range.setValue(value);
    return true;
  } catch (e) {
    const detail = (context || "unknown") + ": " + e.message;
    console.error("[writeValueSafe] " + detail);
    try {
      logRun("range", "writeValueSafe", 0, 0, detail);
    } catch (logError) {
      console.error("[writeValueSafe] run_log 기록 실패: " + logError.message);
    }
    return false;
  }
}

function ensureAnalysisHeaders(sheet) {
  if (!sheet) throw new Error("analysis 시트가 없습니다.");
  const lastColumn = sheet.getLastColumn();
  let current = [];
  if (lastColumn) {
    const headerRange = safeRange(
      sheet,
      1,
      1,
      1,
      lastColumn,
      "ensureAnalysisHeaders:read",
    );
    if (headerRange) current = headerRange.getDisplayValues()[0];
  }
  const same =
    current.length === HEADERS.analysis.length &&
    HEADERS.analysis.every(function (header, index) {
      return current[index] === header;
    });
  if (same) return false;
  const map = {};
  current.forEach(function (header, index) {
    const name = String(header || "").trim();
    if (name) map[name] = index;
  });
  const oldLastRow = sheet.getLastRow();
  let oldRows = [];
  if (oldLastRow > 1 && lastColumn) {
    const dataRange = safeRange(
      sheet,
      2,
      1,
      oldLastRow - 1,
      lastColumn,
      "ensureAnalysisHeaders:data",
    );
    if (dataRange) oldRows = dataRange.getValues();
  }
  const knownHeaders = current.filter(function (header) {
    return HEADERS.analysis.indexOf(String(header || "").trim()) >= 0;
  });
  if (oldRows.length && !knownHeaders.length)
    throw new Error(
      "analysis 헤더를 찾을 수 없어 기존 행을 자동 매핑할 수 없습니다. 데이터를 백업한 뒤 헤더를 복구해 주세요.",
    );
  const rows = oldRows.map(function (oldRow) {
    return HEADERS.analysis.map(function (header) {
      const index = map[header];
      return index === undefined ? "" : oldRow[index];
    });
  });
  const matrix = [HEADERS.analysis].concat(rows);
  if (!writeValuesSafe(sheet, 1, 1, matrix, "ensureAnalysisHeaders:write"))
    throw new Error("analysis 헤더 보정 저장에 실패했습니다.");
  if (oldLastRow > matrix.length) {
    const tail = safeRange(
      sheet,
      matrix.length + 1,
      1,
      oldLastRow - matrix.length,
      HEADERS.analysis.length,
      "ensureAnalysisHeaders:clearTail",
    );
    if (tail) tail.clearContent();
  }
  if (lastColumn > HEADERS.analysis.length) {
    const extra = safeRange(
      sheet,
      1,
      HEADERS.analysis.length + 1,
      Math.max(oldLastRow, matrix.length),
      lastColumn - HEADERS.analysis.length,
      "ensureAnalysisHeaders:clearExtra",
    );
    if (extra) extra.clearContent();
  }
  console.log("[setupSheets] analysis 헤더를 표준 순서로 보정했습니다.");
  return true;
}

function setupSheets() {
  const ss = SpreadsheetApp.getActive();
  if (!ss) throw new Error("연결된 스프레드시트를 찾을 수 없습니다.");
  let stage = "시트 생성";
  try {
    console.log("[setupSheets] 시작");
    SHEET_NAMES.forEach(function (name) {
      let sh = ss.getSheetByName(name);
      if (!sh) sh = ss.insertSheet(name);
      if (sh.getLastRow() === 0) {
        writeValuesSafe(sh, 1, 1, [HEADERS[name]], "setupSheets:" + name);
      }
    });
    ensureAnalysisHeaders(ss.getSheetByName("analysis"));
    const oldReport = ss.getSheetByName("mail_report");
    if (oldReport) ss.deleteSheet(oldReport);
    stage = "구독자 이관";
    console.log("[setupSheets] " + stage);
    migrateSubscribers();
    stage = "설정·초기 데이터 준비";
    console.log("[setupSheets] " + stage);
    setupConfig();
    setupKeywordSeeds();
    setupQuoteSeeds();
    stage = "서식·유효성 검사";
    console.log("[setupSheets] " + stage);
    setupFormats();
    setupValidations();
    stage = "기존 기록 분석 탭 이관";
    console.log("[setupSheets] " + stage);
    const migrated = migrateExistingDataToAnalysis();
    console.log(
      "[setupSheets] 기존 기록 이관 완료: " + JSON.stringify(migrated),
    );
    stage = "캐시 정리·완료 기록";
    const cache = CacheService.getScriptCache();
    cache.remove(MAIN_DATA_CACHE_KEY);
    cache.remove(mainDataCacheKey(nowKst()));
    SpreadsheetApp.flush();
    logRun("setup", "초기설정", 0, 0, "");
    console.log("[setupSheets] 완료");
    return "초기 설정이 완료되었습니다.";
  } catch (e) {
    console.error(
      "[setupSheets] " + stage + " 단계 실패: " + (e.stack || e.message),
    );
    throw new Error("setupSheets 실패 (" + stage + "): " + e.message);
  }
}

function setupConfig() {
  CONFIG_CACHE = null;
  const sh = SpreadsheetApp.getActive().getSheetByName("config");
  const existing = {};
  if (sh.getLastRow() > 1) {
    const range = safeRange(
      sh,
      2,
      1,
      sh.getLastRow() - 1,
      2,
      "setupConfig:read",
    );
    if (range)
      range.getValues().forEach(function (r) {
        if (r[0]) existing[String(r[0])] = r[1];
      });
  }
  const defaults = {
    본인이메일: "nyamnaymmm22@gmail.com",
    관리자이메일: "nyamnaymmm22@gmail.com",
    보낸이이름: "대구 출퇴근 교통 알리미",
    웹앱URL: "",
    공휴일캘린더ID: "",
    본인출근발송시: "7",
    본인퇴근발송시: "17",
    본인발송요일: "월,화,수,목,금",
    본인공휴일발송: "N",
    일일신청상한: "30",
    주의사항일수: "21",
    법령노출일수: "365",
    법령시행후추가개월: "6",
    수집주기분: "30",
    PDF첨부_본인: "Y",
    PDF첨부_구독자: "N",
    사고노출시간: "24",
    RSS최신허용시간: "24",
    수집상세최대: "6",
    최종갱신시각: "",
    출근시간대: "07~09",
    퇴근시간대: "17~19",
    소스URL_공지: "https://car.daegu.go.kr/center/notice",
    소스URL_돌발: "https://car.daegu.go.kr/metro/outbreak",
    소스URL_매일RSS: "https://www.imaeil.com/rss?cate=society",
    소스URL_영남: "https://www.yeongnam.com/web/section.php?ncid=N04",
    소스URL_대구일보:
      "https://www.idaegu.co.kr/news/articleList.html?sc_section_code=S1N3&sc_sub_section_code=S2N24&view_type=sm",
    소스URL_대구일보RSS: "https://www.idaegu.co.kr/rss/S1N3.xml",
    소스URL_대구일보RSS경북: "https://www.idaegu.co.kr/rss/S1N4.xml",
    소스URL_대구일보RSS전체: "https://www.idaegu.co.kr/rss/allArticle.xml",
    소스URL_대구일보경찰:
      "https://www.idaegu.co.kr/news/articleList.html?sc_section_code=S1N3&sc_sub_section_code=S2N23&view_type=sm",
    소스URL_대구일보지자체:
      "https://www.idaegu.co.kr/news/articleList.html?sc_section_code=S1N3&sc_sub_section_code=S2N18&view_type=sm",
    소스URL_대구MBC: "https://dgmbc.com/LatestNews",
    소스URL_브레이크뉴스RSS: "https://dk.breaknews.com/rss/rss_news.php",
    소스URL_경북매일사회: "https://www.kbmaeil.com/list/5",
    소스URL_경북매일경찰: "https://www.kbmaeil.com/list/38",
    소스URL_대구교통포털:
      "https://www.daegu.go.kr/tra/index.do?menu_id=00000336",
    소스URL_대구시: "https://www.daegu.go.kr/",
    소스URL_법령: "https://www.law.go.kr/LSW/nwRvsLsPop.do?chrIdx=3&sortIdx=0",
    소스URL_러닝위키: "https://runningwikii.com/",
    키워드_사고: "사고,추돌,충돌,전복,넘어짐,교통사고",
    키워드_지역: "대구,수성구,달서구,북구,동구,서구,남구,중구,달성군",
  };
  const rows = [];
  Object.keys(defaults).forEach(function (k) {
    let value = existing[k] !== undefined ? existing[k] : defaults[k];
    if (
      k === "소스URL_대구일보" &&
      value ===
        "https://www.idaegu.com/news/articleList.html?sc_section_code=S1N1&view_type=sm"
    )
      value = defaults[k];
    if (
      k === "소스URL_대구일보RSS" &&
      value === "https://cdn.idaegu.com/rss/gns_S1N1.xml"
    )
      value = defaults[k];
    if (
      k === "소스URL_영남" &&
      value === "https://www.yeongnam.com/web/list.php?sec=sec_01"
    )
      value = defaults[k];
    rows.push([k, value]);
  });
  if (
    !writeValuesSafe(sh, 1, 1, [["항목", "값"]], "setupConfig:header") ||
    !writeValuesSafe(sh, 2, 1, rows, "setupConfig:values")
  )
    throw new Error("config 기본값을 저장하지 못했습니다.");
  sh.setFrozenRows(1);
  CONFIG_CACHE = null;
}

function setupKeywordSeeds() {
  KEYWORD_CACHE = {};
  const sh = SpreadsheetApp.getActive().getSheetByName("keywords");
  const rows = [
    ["유형_사고", "사고", "사고 뉴스 분류"],
    ["유형_사고", "교통사고", "사고 뉴스 분류"],
    ["유형_사고", "추돌", "사고 뉴스 분류"],
    ["유형_사고", "충돌", "사고 뉴스 분류"],
    ["유형_사고", "접촉사고", "사고 뉴스 분류"],
    ["유형_사고", "전복", "사고 뉴스 분류"],
    ["유형_사고", "화재(차량)", "사고 뉴스 분류"],
    ["유형_사고", "낙하물", "사고 뉴스 분류"],
    ["유형_사고", "역주행", "사고 뉴스 분류"],
    ["유형_사고", "다중추돌", "사고 뉴스 분류"],
    ["유형_사고", "보행자 사고", "사고 뉴스 분류"],
    ["유형_공사", "공사", ""],
    ["유형_공사", "포장", ""],
    ["유형_공사", "보수", ""],
    ["유형_공사", "점검", ""],
    ["유형_공사", "차로 축소", ""],
    ["유형_공사", "도로 굴착", ""],
    ["유형_집회", "집회", ""],
    ["유형_집회", "시위", ""],
    ["유형_집회", "행진", ""],
    ["유형_집회", "결의대회", ""],
    ["유형_행사", "퍼레이드", ""],
    ["유형_행사", "카퍼레이드", ""],
    ["유형_행사", "행진", ""],
    ["유형_행사", "우승", ""],
    ["유형_행사", "축제", ""],
    ["유형_행사", "페스티벌", ""],
    ["유형_행사", "마라톤", ""],
    ["유형_행사", "대회", ""],
    ["유형_행사", "달리기", ""],
    ["유형_행사", "걷기", ""],
    ["유형_행사", "자전거", ""],
    ["유형_행사", "사이클", ""],
    ["유형_행사", "행사", ""],
    ["유형_행사", "기념식", ""],
    ["유형_통제", "통제", ""],
    ["유형_통제", "전면통제", ""],
    ["유형_통제", "부분통제", ""],
    ["유형_통제", "차로통제", ""],
    ["유형_통제", "차량통제", ""],
    ["유형_통제", "도로통제", ""],
    ["유형_통제", "교통통제", ""],
    ["유형_통제", "우회", ""],
    ["유형_통제", "교통대책", ""],
    ["유형_통제", "특별교통대책", ""],
    ["유형_통제", "버스 우회", ""],
    ["유형_통제", "임시 폐쇄", ""],
    ["유형_통제", "점검", ""],
    ["유형_기상", "눈", ""],
    ["유형_기상", "비", ""],
    ["유형_기상", "결빙", ""],
    ["유형_기상", "안개", ""],
    ["영향", "전면통제", ""],
    ["영향", "부분통제", ""],
    ["영향", "차로감소", ""],
    ["영향", "우회", ""],
    ["영향", "서행", ""],
    ["영향", "정체", ""],
    ["지역", "중구", "대구 구·군"],
    ["지역", "동구", "대구 구·군"],
    ["지역", "서구", "대구 구·군"],
    ["지역", "남구", "대구 구·군"],
    ["지역", "북구", "대구 구·군"],
    ["지역", "수성구", "대구 구·군"],
    ["지역", "달서구", "대구 구·군"],
    ["지역", "달성군", "대구 구·군"],
    ["지역", "군위군", "대구 구·군"],
    ["도로", "신천대로", "초기 도로명"],
    ["도로", "달구벌대로", "초기 도로명"],
    ["도로", "국채보상로", "초기 도로명"],
    ["도로", "동대구로", "초기 도로명"],
    ["도로", "중앙대로", "초기 도로명"],
    ["도로", "앞산순환로", "초기 도로명"],
    ["도로", "신천동로", "초기 도로명"],
    ["도로", "수성로", "초기 도로명"],
    ["도로", "대명로", "초기 도로명"],
  ];
  const existing = {};
  if (sh.getLastRow() > 1) {
    const range = safeRange(
      sh,
      2,
      1,
      sh.getLastRow() - 1,
      Math.max(3, sh.getLastColumn()),
      "setupKeywordSeeds:read",
    );
    if (range)
      range.getValues().forEach(function (row) {
        existing[String(row[0] || "") + "|" + String(row[1] || "")] = true;
      });
  }
  const missing = rows.filter(function (row) {
    const key = row[0] + "|" + row[1];
    if (existing[key]) return false;
    existing[key] = true;
    return true;
  });
  if (missing.length)
    writeValuesSafe(
      sh,
      sh.getLastRow() + 1,
      1,
      missing,
      "setupKeywordSeeds",
    );
}

function setupQuoteSeeds() {
  const sh = SpreadsheetApp.getActive().getSheetByName("quotes");
  if (sh.getLastRow() > 1) return;
  const lines = [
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
    "자신의 속도로 가는 하루를 응원합니다.",
  ];
  const rows = lines.map(function (line) {
    return [line, DEFAULT_QUOTE_SOURCE, "Y"];
  });
  writeValuesSafe(sh, 2, 1, rows, "setupQuoteSeeds");
}

function setColumnFormatByHeader(sheetName, header, format) {
  const sh = SpreadsheetApp.getActive().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() < 1) return;
  const map = getHeaderMap(sh);
  const index = map[header];
  if (index === undefined) return;
  const range = safeRange(
    sh,
    2,
    index + 1,
    Math.max(sh.getMaxRows() - 1, 1),
    1,
    "setColumnFormatByHeader:" + sheetName + "." + header,
  );
  if (range) range.setNumberFormat(format);
}

function setupFormats() {
  const ss = SpreadsheetApp.getActive();
  const dateTimeSheets = {
    traffic_log: [1],
    news_accident: [1, 4],
    mail_log: [1],
    run_log: [1],
  };
  Object.keys(dateTimeSheets).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    dateTimeSheets[name].forEach(function (col) {
      const range = safeRange(
        sh,
        2,
        col,
        Math.max(sh.getMaxRows() - 1, 1),
        1,
        "setupFormats:" + name,
      );
      if (range) range.setNumberFormat("yyyy-mm-dd hh:mm");
    });
  });
  [
    ["traffic_log", 7, 8],
    ["news_accident", 4, 4],
    ["events_caution", 5, 5],
    ["law_changes", 6, 8],
    ["holidays", 1, 1],
  ].forEach(function (x) {
    const sh = ss.getSheetByName(x[0]);
    if (!sh) return;
    const range = safeRange(
      sh,
      2,
      x[1],
      Math.max(sh.getMaxRows() - 1, 1),
      x[2] - x[1] + 1,
      "setupFormats:" + x[0],
    );
    if (range) range.setNumberFormat(x[1] === 5 ? "yyyy-mm-dd" : "yyyy-mm-dd");
  });
  Object.keys(HEADERS).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh) return;
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, HEADERS[name].length);
  });
  setColumnFormatByHeader("analysis", "분석일시", "yyyy-mm-dd hh:mm");
  setColumnFormatByHeader("analysis", "게시일", "yyyy-mm-dd hh:mm");
  setColumnFormatByHeader("subscribers", "신청일시", "yyyy-mm-dd hh:mm");
}

function setupValidations() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName("subscribers");
  if (sh && sh.getLastRow() > 0) {
    const map = getHeaderMap(sh);
    setListValidation(sh, map["공휴일수신"], ["Y", "N"]);
    setListValidation(sh, map["상태"], ["대기", "활성", "해지"]);
  }
  sh = ss.getSheetByName("traffic_log");
  if (sh && sh.getLastRow() > 0) {
    const map = getHeaderMap(sh);
    setListValidation(sh, map["상태"], ["신규", "유지", "종료"]);
  }
}

function getHeaderMap(sh) {
  const map = {};
  if (!sh || sh.getLastRow() < 1 || sh.getLastColumn() < 1) return map;
  const range = safeRange(sh, 1, 1, 1, sh.getLastColumn(), "getHeaderMap");
  if (!range) return map;
  range.getDisplayValues()[0].forEach(function (value, index) {
    const header = String(value || "").trim();
    if (header) map[header] = index;
  });
  return map;
}

function getHeaderValue(row, map, name, aliases) {
  let index = map[name];
  if (index === undefined && aliases) {
    for (let i = 0; i < aliases.length && index === undefined; i++)
      index = map[aliases[i]];
  }
  return index === undefined ? "" : row[index];
}

function setListValidation(sh, columnIndex, values) {
  if (columnIndex === undefined) return;
  const range = safeRange(
    sh,
    2,
    columnIndex + 1,
    Math.max(sh.getMaxRows() - 1, 1),
    1,
    "setListValidation",
  );
  if (range)
    range
      .clearDataValidations()
      .setDataValidation(
        SpreadsheetApp.newDataValidation().requireValueInList(values).build(),
      );
}

function getSubscriberEntries() {
  const sh = SpreadsheetApp.getActive().getSheetByName("subscribers");
  if (!sh || sh.getLastRow() < 2) return [];
  const map = getHeaderMap(sh);
  const required = [
    "이메일",
    "출근시",
    "퇴근시",
    "공휴일수신",
    "동의",
    "상태",
    "토큰",
  ];
  required.forEach(function (name) {
    if (map[name] === undefined)
      throw new Error("subscribers 헤더 누락: " + name);
  });
  if (map["근무요일"] === undefined && map["출근요일"] === undefined)
    throw new Error("subscribers 헤더 누락: 근무요일");
  const range = safeRange(
    sh,
    2,
    1,
    sh.getLastRow() - 1,
    sh.getLastColumn(),
    "getSubscriberEntries",
  );
  if (!range) return [];
  const rows = range.getValues();
  return rows.map(function (row, index) {
    const inHourValue = String(getHeaderValue(row, map, "출근시") || "").trim();
    const outHourValue = String(
      getHeaderValue(row, map, "퇴근시") || "",
    ).trim();
    return {
      rowNumber: index + 2,
      submittedAt: getHeaderValue(row, map, "신청일시"),
      email: String(getHeaderValue(row, map, "이메일") || "")
        .trim()
        .toLowerCase(),
      workDays: String(
        getHeaderValue(row, map, "근무요일", ["출근요일"]) || "",
      ),
      inHour: inHourValue === "" ? NaN : Number(inHourValue),
      outHour: outHourValue === "" ? NaN : Number(outHourValue),
      weekendHoliday: String(getHeaderValue(row, map, "공휴일수신") || "N"),
      consent: String(getHeaderValue(row, map, "동의") || ""),
      status: String(getHeaderValue(row, map, "상태") || ""),
      token: String(getHeaderValue(row, map, "토큰") || ""),
    };
  });
}

function writeSubscriberRecord(record, rowNumber) {
  const sh = SpreadsheetApp.getActive().getSheetByName("subscribers");
  if (!sh) throw new Error("subscribers 시트가 없습니다");
  const map = getHeaderMap(sh);
  const valuesByName = {
    신청일시: record.submittedAt,
    이메일: record.email,
    근무요일: record.workDays,
    출근요일: record.workDays,
    출근시: record.inHour,
    퇴근시: record.outHour,
    공휴일수신: record.weekendHoliday,
    동의: record.consent,
    상태: record.status,
    토큰: record.token,
  };
  const row = new Array(sh.getLastColumn()).fill("");
  Object.keys(valuesByName).forEach(function (header) {
    if (map[header] !== undefined) row[map[header]] = valuesByName[header];
  });
  const target = rowNumber || sh.getLastRow() + 1;
  if (!writeValuesSafe(sh, target, 1, [row], "writeSubscriberRecord"))
    throw new Error("구독 신청 정보를 subscribers 시트에 저장하지 못했습니다.");
  return target;
}

function migrateSubscribers() {
  const sh = SpreadsheetApp.getActive().getSheetByName("subscribers");
  if (!sh) throw new Error("subscribers 시트가 없습니다");
  if (sh.getLastRow() < 1) {
    writeValuesSafe(
      sh,
      1,
      1,
      [HEADERS.subscribers],
      "migrateSubscribers:header",
    );
    setupValidations();
    return "새 subscribers 헤더를 만들었습니다.";
  }
  const headerRange = safeRange(
    sh,
    1,
    1,
    1,
    sh.getLastColumn(),
    "migrateSubscribers:header",
  );
  if (!headerRange) throw new Error("subscribers 헤더를 읽을 수 없습니다.");
  const oldHeaders = headerRange.getDisplayValues()[0].map(function (value) {
    return String(value || "").trim();
  });
  const map = {};
  oldHeaders.forEach(function (header, index) {
    if (header) map[header] = index;
  });
  if (map["근무요일"] === undefined && map["출근요일"] === undefined) {
    throw new Error(
      "출근요일 또는 근무요일 헤더가 없어 자동 이관할 수 없습니다.",
    );
  }
  const lastRow = sh.getLastRow();
  let oldRows = [];
  if (lastRow > 1) {
    const dataRange = safeRange(
      sh,
      2,
      1,
      lastRow - 1,
      sh.getLastColumn(),
      "migrateSubscribers:data",
    );
    if (!dataRange)
      throw new Error("subscribers 기존 데이터를 읽을 수 없습니다.");
    oldRows = dataRange.getValues();
  }
  const known = HEADERS.subscribers.concat(["출근요일", "퇴근요일"]);
  const extraHeaders = oldHeaders.filter(function (header) {
    return header && known.indexOf(header) < 0;
  });
  const outputHeaders = HEADERS.subscribers.concat(extraHeaders);
  const outputRows = oldRows.map(function (row) {
    const workDays = getHeaderValue(row, map, "근무요일", ["출근요일"]);
    const mapped = {
      신청일시: getHeaderValue(row, map, "신청일시"),
      이메일: getHeaderValue(row, map, "이메일"),
      근무요일: workDays,
      출근시: getHeaderValue(row, map, "출근시"),
      퇴근시: getHeaderValue(row, map, "퇴근시"),
      공휴일수신: getHeaderValue(row, map, "공휴일수신"),
      동의: getHeaderValue(row, map, "동의"),
      상태: getHeaderValue(row, map, "상태"),
      토큰: getHeaderValue(row, map, "토큰"),
    };
    const converted = HEADERS.subscribers.map(function (header) {
      return mapped[header];
    });
    extraHeaders.forEach(function (header) {
      converted.push(getHeaderValue(row, map, header));
    });
    return converted;
  });
  const matrix = [outputHeaders].concat(outputRows);
  if (!writeValuesSafe(sh, 1, 1, matrix, "migrateSubscribers:write"))
    throw new Error("subscribers 이관 내용을 저장하지 못했습니다.");
  if (lastRow > matrix.length) {
    const tail = safeRange(
      sh,
      matrix.length + 1,
      1,
      lastRow - matrix.length,
      Math.max(sh.getLastColumn(), outputHeaders.length),
      "migrateSubscribers:clearTail",
    );
    if (tail) tail.clearContent();
  }
  if (sh.getLastColumn() > outputHeaders.length) {
    const extra = safeRange(
      sh,
      1,
      outputHeaders.length + 1,
      Math.max(matrix.length, 1),
      sh.getLastColumn() - outputHeaders.length,
      "migrateSubscribers:clearExtra",
    );
    if (extra) extra.clearContent();
  }
  sh.setFrozenRows(1);
  setupFormats();
  setupValidations();
  logRun(
    "migration",
    "subscribers",
    outputRows.length,
    outputRows.length,
    "출근요일을 근무요일로 사용; 퇴근요일 열 제거",
  );
  return (
    outputRows.length +
    "건 이관 완료: 출근요일을 근무요일로 사용하고 퇴근요일 열을 제거했습니다."
  );
}

function checkSetup() {
  const ss = SpreadsheetApp.getActive();
  const problems = [];
  SHEET_NAMES.forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh) {
      problems.push("없음: " + name);
      return;
    }
    if (name === "subscribers") {
      let actual = [];
      if (sh.getLastColumn() > 0) {
        const range = safeRange(
          sh,
          1,
          1,
          1,
          sh.getLastColumn(),
          "checkSetup:subscribers",
        );
        if (range) actual = range.getDisplayValues()[0];
        else problems.push("subscribers 헤더 범위를 읽지 못했습니다.");
      }
      HEADERS.subscribers.forEach(function (header) {
        if (
          actual.indexOf(header) < 0 &&
          !(header === "근무요일" && actual.indexOf("출근요일") >= 0)
        ) {
          problems.push("subscribers 헤더 누락: " + header);
        }
      });
      if (actual.indexOf("퇴근요일") >= 0)
        problems.push(
          "subscribers 구형 헤더입니다. migrateSubscribers()를 실행하세요.",
        );
    } else if (name === "analysis") {
      let actual = [];
      if (sh.getLastColumn() > 0) {
        const range = safeRange(
          sh,
          1,
          1,
          1,
          sh.getLastColumn(),
          "checkSetup:analysis",
        );
        if (range) actual = range.getDisplayValues()[0];
        else problems.push("analysis 헤더 범위를 읽지 못했습니다.");
      } else {
        problems.push("analysis 헤더가 없습니다.");
      }
      const missing = HEADERS.analysis.filter(function (header) {
        return actual.indexOf(header) < 0;
      });
      const extras = actual.filter(function (header) {
        return header && HEADERS.analysis.indexOf(header) < 0;
      });
      if (missing.length)
        problems.push("analysis 헤더 누락: " + missing.join(", "));
      if (extras.length)
        problems.push("analysis 예상하지 못한 헤더: " + extras.join(", "));
      if (
        !missing.length &&
        !extras.length &&
        HEADERS.analysis.some(function (header, index) {
          return actual[index] !== header;
        })
      )
        problems.push(
          "analysis 헤더 순서 불일치: setupSheets()를 실행해 표준 순서로 보정하세요.",
        );
    } else {
      const range = safeRange(
        sh,
        1,
        1,
        1,
        HEADERS[name].length,
        "checkSetup:" + name,
      );
      const actual = range ? range.getValues()[0] : [];
      if (JSON.stringify(actual) !== JSON.stringify(HEADERS[name]))
        problems.push("헤더 불일치: " + name);
    }
  });
  const cfg = getConfig();
  [
    "본인이메일",
    "관리자이메일",
    "보낸이이름",
    "본인출근발송시",
    "본인퇴근발송시",
  ].forEach(function (k) {
    if (!cfg[k]) problems.push("필수 config 누락: " + k);
  });
  if ([15, 30].indexOf(Number(cfg["수집주기분"] || 30)) < 0)
    problems.push("수집주기분은 15 또는 30이어야 합니다");
  ["PDF첨부_본인", "PDF첨부_구독자"].forEach(function (k) {
    if (["Y", "N"].indexOf(cfg[k]) < 0)
      problems.push(k + " 값은 Y 또는 N이어야 합니다");
  });
  if (cfg["공휴일캘린더ID"]) {
    try {
      CalendarApp.getCalendarById(cfg["공휴일캘린더ID"]).getName();
    } catch (e) {
      problems.push("캘린더 조회 실패: " + e.message);
    }
  } else problems.push("캘린더 ID 미설정");
  logRun("check", "설정점검", 0, 0, problems.join(" / "));
  return problems.length
    ? problems.join("\n")
    : "모든 필수 설정과 헤더를 확인했습니다.";
}

function getConfig() {
  if (CONFIG_CACHE) return Object.assign({}, CONFIG_CACHE);
  const sh = SpreadsheetApp.getActive().getSheetByName("config");
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  const range = safeRange(sh, 2, 1, sh.getLastRow() - 1, 2, "getConfig");
  if (!range) return out;
  range.getValues().forEach(function (r) {
    if (r[0]) out[String(r[0])] = String(r[1] || "").trim();
  });
  CONFIG_CACHE = out;
  return Object.assign({}, out);
}

function nowKst() {
  return new Date(
    Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX"),
  );
}
function todayStart() {
  const s = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  return new Date(s + "T00:00:00+09:00");
}
function fmtDate(d) {
  return d ? Utilities.formatDate(d, TZ, "yyyy-MM-dd") : "";
}
function fmtDateTime(d) {
  return d ? Utilities.formatDate(d, TZ, "yyyy-MM-dd HH:mm") : "";
}
function parseDateLoose(s) {
  if (!s) return null;
  s = String(s)
    .replace(/년/g, "-")
    .replace(/월/g, "-")
    .replace(/일/g, "")
    .replace(/\./g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  let m = s.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) {
    const short = s.match(/(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!short) return null;
    const year = Number(fmtDate(nowKst()).substring(0, 4));
    return asKstDate(
      year +
        "-" +
        ("0" + short[1]).slice(-2) +
        "-" +
        ("0" + short[2]).slice(-2) +
        (short[3]
          ? " " + ("0" + short[3]).slice(-2) + ":" + short[4]
          : ""),
    );
  }
  return new Date(
    m[1] +
      "-" +
      ("0" + m[2]).slice(-2) +
      "-" +
      ("0" + m[3]).slice(-2) +
      "T00:00:00+09:00",
  );
}

function defaultKeywordRows() {
  return [
    ["유형_사고", "사고"],
    ["유형_사고", "교통사고"],
    ["유형_사고", "추돌"],
    ["유형_사고", "충돌"],
    ["유형_사고", "접촉사고"],
    ["유형_사고", "전복"],
    ["유형_사고", "화재(차량)"],
    ["유형_사고", "낙하물"],
    ["유형_사고", "역주행"],
    ["유형_사고", "다중추돌"],
    ["유형_사고", "보행자 사고"],
    ["유형_공사", "공사"],
    ["유형_공사", "포장"],
    ["유형_공사", "보수"],
    ["유형_공사", "점검"],
    ["유형_공사", "차로 축소"],
    ["유형_공사", "도로 굴착"],
    ["유형_집회", "집회"],
    ["유형_집회", "시위"],
    ["유형_집회", "행진"],
    ["유형_집회", "결의대회"],
    ["유형_행사", "퍼레이드"],
    ["유형_행사", "카퍼레이드"],
    ["유형_행사", "행진"],
    ["유형_행사", "우승"],
    ["유형_행사", "축제"],
    ["유형_행사", "페스티벌"],
    ["유형_행사", "대회"],
    ["유형_행사", "마라톤"],
    ["유형_행사", "달리기"],
    ["유형_행사", "걷기"],
    ["유형_행사", "자전거"],
    ["유형_행사", "사이클"],
    ["유형_행사", "행사"],
    ["유형_행사", "기념식"],
    ["유형_통제", "통제"],
    ["유형_통제", "전면통제"],
    ["유형_통제", "부분통제"],
    ["유형_통제", "차로통제"],
    ["유형_통제", "차량통제"],
    ["유형_통제", "도로통제"],
    ["유형_통제", "교통통제"],
    ["유형_통제", "우회"],
    ["유형_통제", "교통대책"],
    ["유형_통제", "특별교통대책"],
    ["유형_통제", "버스 우회"],
    ["유형_통제", "임시 폐쇄"],
    ["유형_통제", "점검"],
    ["유형_기상", "눈"],
    ["유형_기상", "비"],
    ["유형_기상", "결빙"],
    ["유형_기상", "안개"],
    ["영향", "전면통제"],
    ["영향", "부분통제"],
    ["영향", "차로감소"],
    ["영향", "우회"],
    ["영향", "서행"],
    ["영향", "정체"],
    ["지역", "중구"],
    ["지역", "동구"],
    ["지역", "서구"],
    ["지역", "남구"],
    ["지역", "북구"],
    ["지역", "수성구"],
    ["지역", "달서구"],
    ["지역", "달성군"],
    ["지역", "군위군"],
    ["도로", "신천대로"],
    ["도로", "달구벌대로"],
    ["도로", "국채보상로"],
    ["도로", "동대구로"],
    ["도로", "중앙대로"],
    ["도로", "앞산순환로"],
    ["도로", "신천동로"],
    ["도로", "수성로"],
    ["도로", "대명로"],
  ];
}

function getKeywordValues(category) {
  if (Object.prototype.hasOwnProperty.call(KEYWORD_CACHE, category))
    return KEYWORD_CACHE[category].slice();
  const defaults = defaultKeywordRows()
    .filter(function (row) {
      return row[0] === category;
    })
    .map(function (row) {
      return row[1];
    });
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName("keywords");
    if (!sh || sh.getLastRow() < 2) {
      KEYWORD_CACHE[category] = defaults;
      return defaults.slice();
    }
    const map = getHeaderMap(sh);
    if (map["분류"] === undefined || map["키워드"] === undefined) {
      KEYWORD_CACHE[category] = defaults;
      return defaults.slice();
    }
    const range = safeRange(
      sh,
      2,
      1,
      sh.getLastRow() - 1,
      sh.getLastColumn(),
      "getKeywordValues:" + category,
    );
    if (!range) return defaults;
    const rows = range.getValues();
    const values = rows
      .filter(function (row) {
        return (
          String(row[map["분류"]] || "").trim() === category &&
          String(row[map["키워드"]] || "").trim()
        );
      })
      .map(function (row) {
        return String(row[map["키워드"]]).trim();
      });
    KEYWORD_CACHE[category] = values.length ? values : defaults;
    return KEYWORD_CACHE[category].slice();
  } catch (e) {
    console.warn("[keywords] 키워드 탭 읽기 실패: " + e.message);
    KEYWORD_CACHE[category] = defaults;
    return defaults.slice();
  }
}

function asKstDate(value) {
  if (value instanceof Date)
    return isNaN(value.getTime()) ? null : new Date(value.getTime());
  const text = String(value || "").trim();
  const full = text.match(
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (full) {
    return new Date(
      full[1] +
        "-" +
        ("0" + full[2]).slice(-2) +
        "-" +
        ("0" + full[3]).slice(-2) +
        "T" +
        ("0" + (full[4] || 0)).slice(-2) +
        ":" +
        ("0" + (full[5] || 0)).slice(-2) +
        ":" +
        ("0" + (full[6] || 0)).slice(-2) +
        "+09:00",
    );
  }
  const parsed = new Date(text);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function addCalendarDays(date, days) {
  const parts = fmtDate(date).split("-");
  return new Date(
    Date.UTC(+parts[0], +parts[1] - 1, +parts[2] + days, -9, 0, 0),
  );
}

function resolveIncidentDay(day, month, year, publishedAt) {
  const published = asKstDate(publishedAt);
  if (year === undefined && !published) return null;
  const publishedParts = published ? fmtDate(published).split("-") : null;
  let resolvedYear = year === undefined ? Number(publishedParts[0]) : year;
  let resolvedMonth =
    month === undefined ? Number(publishedParts[1]) - 1 : month - 1;
  let resolvedDay = day;
  if (
    month === undefined &&
    published &&
    day < Number(publishedParts[2]) &&
    Number(publishedParts[2]) - day > 15
  ) {
    resolvedMonth++;
  }
  return new Date(Date.UTC(resolvedYear, resolvedMonth, resolvedDay, -9, 0, 0));
}

function nextWeekdayDate(publishedAt, weekday) {
  const published = asKstDate(publishedAt);
  if (!published) return null;
  const parts = fmtDate(published).split("-");
  const dayIndex = new Date(
    Date.UTC(+parts[0], +parts[1] - 1, +parts[2]),
  ).getUTCDay();
  let delta = (weekday - dayIndex + 7) % 7;
  if (delta === 0) delta = 7;
  return addCalendarDays(published, delta);
}

function parseIncidentDates(text, publishedAt, referenceNow) {
  const source = String(text || "");
  const published = asKstDate(publishedAt);
  const repeat = source.match(
    /매주\s*(월요일|화요일|수요일|목요일|금요일|토요일|일요일)|주말마다|평일\s*(?:야간|주간|저녁)?/,
  );
  if (repeat) {
    if (!published)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    const dayMap = {
      일요일: 0,
      월요일: 1,
      화요일: 2,
      수요일: 3,
      목요일: 4,
      금요일: 5,
      토요일: 6,
    };
    let start;
    let repeatLabel = repeat[0];
    if (repeat[0] === "주말마다" || repeat[0].indexOf("주말") >= 0) {
      start = nextWeekdayDate(published, 6);
      repeatLabel = "주말마다";
    } else if (repeat[0].indexOf("평일") === 0) {
      start = nextWeekdayDate(published, 1);
      repeatLabel = repeat[0].trim();
    } else {
      const weekday = dayMap[repeat[1]];
      start = nextWeekdayDate(published, weekday);
    }
    return {
      startDate: start,
      endDate: new Date(start.getTime()),
      estimated: false,
      repeat: repeatLabel,
      basis: repeatLabel + " (게시일 기준 다음 일정)",
    };
  }
  if (/이번\s*주말/.test(source)) {
    if (!published)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    const saturday = nextWeekdayDate(published, 6);
    const sunday = addCalendarDays(saturday, 1);
    return {
      startDate: saturday,
      endDate: sunday,
      estimated: false,
      repeat: "이번 주말",
      basis: "이번 주말 (게시일 기준)",
    };
  }
  const relative = source.match(/모레|내일|오늘|이날/);
  if (relative) {
    if (!published)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    const offset = relative[0] === "모레" ? 2 : relative[0] === "내일" ? 1 : 0;
    const date = addCalendarDays(published, offset);
    return {
      startDate: date,
      endDate: new Date(date.getTime()),
      estimated: false,
      repeat: "",
      basis: relative[0] + " (게시일 " + fmtDate(published) + ")",
    };
  }

  let match = source.match(
    /(20\d{2})\s*[./년-]\s*(\d{1,2})\s*[./월-]\s*(\d{1,2})일?/,
  );
  if (match) {
    const date = resolveIncidentDay(+match[3], +match[2], +match[1], published);
    return {
      startDate: date,
      endDate: new Date(date.getTime()),
      estimated: false,
      repeat: "",
      basis: match[0],
    };
  }
  match = source.match(
    /(\d{1,2})\s*[./]\s*(\d{1,2})\s*(?:일)?\s*(?:~|∼|～|－|–|-|부터)\s*(?:(\d{1,2})\s*[./]\s*)?(\d{1,2})\s*일?(?:까지)?/,
  );
  if (match) {
    const start = resolveIncidentDay(
      +match[2],
      +match[1],
      undefined,
      published,
    );
    const endMonth = match[3] ? +match[3] : +match[1];
    const end = resolveIncidentDay(+match[4], endMonth, undefined, published);
    if (!start || !end)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    return {
      startDate: start,
      endDate: end,
      estimated: false,
      repeat: "",
      basis: match[0],
    };
  }
  match = source.match(
    /(\d{1,2})\s*월\s*(\d{1,2})\s*일?\s*(?:부터|~|∼|～|－|–|-)\s*(?:(\d{1,2})\s*월\s*)?(\d{1,2})\s*일(?:까지)?/,
  );
  if (match) {
    const start = resolveIncidentDay(
      +match[2],
      +match[1],
      undefined,
      published,
    );
    const end = resolveIncidentDay(
      +match[4],
      match[3] ? +match[3] : +match[1],
      undefined,
      published,
    );
    if (!start || !end)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    return {
      startDate: start,
      endDate: end,
      estimated: false,
      repeat: "",
      basis: match[0],
    };
  }
  match = source.match(/(\d{1,2})\s*일\s*부터\s*(\d{1,2})\s*일까지/);
  if (!match)
    match = source.match(
      /(\d{1,2})\s*일?\s*(?:~|∼|～|－|–|-)\s*(\d{1,2})\s*일(?:까지)?/,
    );
  if (match) {
    const start = resolveIncidentDay(
      +match[1],
      undefined,
      undefined,
      published,
    );
    const end = resolveIncidentDay(+match[2], undefined, undefined, published);
    if (!start || !end)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    return {
      startDate: start,
      endDate: end,
      estimated: false,
      repeat: "",
      basis: match[0],
    };
  }
  match = source.match(
    /(\d{1,2})\s*(?:일부터|일\s*부터|일?\s*(?:~|∼|～|－|–|-))\s*(\d{1,2})\s*일까지?/,
  );
  if (match) {
    const start = resolveIncidentDay(
      +match[1],
      undefined,
      undefined,
      published,
    );
    const end = resolveIncidentDay(+match[2], undefined, undefined, published);
    if (!start || !end)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    return {
      startDate: start,
      endDate: end,
      estimated: false,
      repeat: "",
      basis: match[0],
    };
  }
  match = source.match(
    /오는\s*(\d{1,2})\s*일|(\d{1,2})\s*일(?=\s*(?:오전|오후|새벽|아침|낮|저녁|밤|부터|~|∼|～|－|–|-))/,
  );
  if (match) {
    const day = +(match[1] || match[2]);
    const date = resolveIncidentDay(day, undefined, undefined, published);
    if (!date)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    return {
      startDate: date,
      endDate: new Date(date.getTime()),
      estimated: false,
      repeat: "",
      basis: match[0],
    };
  }
  match = source.match(
    /(\d{1,2})\s*[./]\s*(\d{1,2})\s*(?:일)?(?=\s*(?:\(|오전|오후|새벽|아침|낮|저녁|밤|부터|~|∼|～|－|–|-))/,
  );
  if (match) {
    const date = resolveIncidentDay(
      +match[2],
      +match[1],
      undefined,
      published,
    );
    if (!date)
      return {
        startDate: null,
        endDate: null,
        estimated: false,
        repeat: "",
        basis: "",
      };
    return {
      startDate: date,
      endDate: new Date(date.getTime()),
      estimated: false,
      repeat: "",
      basis: match[0],
    };
  }
  return {
    startDate: null,
    endDate: null,
    estimated: false,
    repeat: "",
    basis: "",
  };
}

function parseIncidentTime(text) {
  const source = String(text || "");
  if (/종일|하루\s*종일/.test(source)) {
    return {
      start: "00:00",
      end: "23:59",
      label: "종일",
      allDay: true,
      basis: "종일",
    };
  }
  const token =
    "(?:오전|오후|새벽|아침|낮|저녁|밤)?\\s*\\d{1,2}(?:\\s*시(?:\\s*\\d{1,2}\\s*분?)?|[:：]\\d{2})";
  const range = new RegExp(
    "(" + token + ")\\s*(?:부터|~|∼|～|－|–|-)\\s*(" + token + ")(?:\\s*까지)?",
  );
  let match = source.match(range);
  if (match) {
    const start = normalizeTime(match[1]),
      end = normalizeTime(match[2]);
    if (start && end)
      return {
        start: start,
        end: end,
        label: start + "~" + end,
        allDay: false,
        basis: match[0],
      };
  }
  if (/정오부터/.test(source))
    return {
      start: "12:00",
      end: "",
      label: "12:00부터",
      allDay: false,
      basis: "정오부터",
    };
  match = source.match(new RegExp(token + "\\s*(?:께|쯤|경|경에)?"));
  if (match) {
    const time = normalizeTime(match[0]);
    if (time)
      return {
        start: time,
        end: "",
        label: time + "께",
        allDay: false,
        basis: match[0],
      };
  }
  if (/야간|밤새/.test(source))
    return {
      start: "",
      end: "",
      label: "야간",
      allDay: false,
      basis: (source.match(/야간|밤새/) || [])[0],
    };
  if (/주간/.test(source))
    return { start: "", end: "", label: "주간", allDay: false, basis: "주간" };
  return { start: "", end: "", label: "", allDay: false, basis: "" };
}

function keywordMatch(text, category) {
  const source = normalizeKeywordText(text);
  return getKeywordValues(category).filter(function (keyword) {
    return source.indexOf(normalizeKeywordText(keyword)) >= 0;
  });
}

function normalizeKeywordText(text) {
  return String(text || "").replace(/\s+/g, "");
}

function classifyIncident(text, typeHint) {
  const source = String(text || "");
  if (
    ["사고", "집회", "행사", "공사", "기상", "통제"].indexOf(typeHint) >= 0
  )
    return typeHint;
  if (typeHint === "사고" || keywordMatch(source, "유형_사고").length)
    return "사고";
  const hasControl = keywordMatch(source, "유형_통제").length > 0;
  const strongEvent =
    /카퍼레이드|퍼레이드|우승|축제|페스티벌|마라톤|대회|달리기|걷기|자전거|사이클|기념식/.test(
      normalizeKeywordText(source),
    );
  if (hasControl && strongEvent) return "행사";
  if (
    hasControl &&
    keywordMatch(source, "유형_집회").length > 0 &&
    !/카퍼레이드|퍼레이드|우승|축제|페스티벌|마라톤|대회|달리기|걷기|자전거|사이클|기념식/.test(
      normalizeKeywordText(source),
    )
  )
    return "집회";
  if (
    hasControl &&
    keywordMatch(source, "유형_행사").length > 0
  )
    return "행사";
  if (typeHint === "집회" || keywordMatch(source, "유형_집회").length)
    return "집회";
  if (typeHint === "행사" || keywordMatch(source, "유형_행사").length)
    return "행사";
  if (typeHint === "공사" || keywordMatch(source, "유형_공사").length)
    return "공사";
  if (typeHint === "기상" || keywordMatch(source, "유형_기상").length)
    return "기상";
  if (typeHint === "통제" || keywordMatch(source, "유형_통제").length)
    return "통제";
  if (typeHint) return typeHint;
  return "기타";
}

function extractIncidentLocation(text, learnRoads) {
  const source = String(text || "").replace(/\s+/g, " ");
  const routeMatch = source.match(
    /(?:반월당|[가-힣0-9·]{2,12}(?:네거리|사거리|교차로|역|광장|동|IC|교|대로|로))(?:\s*(?:~|∼|～|－|–|→|부터|에서)\s*(?:반월당|[가-힣0-9·]{2,12}(?:네거리|사거리|교차로|역|광장|동|IC|교|대로|로)))+/,
  );
  const roadCandidates =
    source.match(
      /[가-힣0-9·]{2,12}(?:순환도로|고속도로|대로|로|길|IC|교차로|터널|대교)/g,
    ) || [];
  const known = getKeywordValues("도로");
  let road = routeMatch ? routeMatch[0].replace(/\s+/g, "") : "";
  for (let i = 0; i < known.length; i++) {
    if (source.indexOf(known[i]) >= 0) {
      road = known[i];
      break;
    }
  }
  if (!road) {
    road =
      roadCandidates.find(function (candidate) {
        return isLikelyRoadName(candidate);
      }) || "";
  }
  const districts = getKeywordValues("지역");
  const district =
    districts.find(function (value) {
      return source.indexOf(value) >= 0;
    }) || "";
  let section = "";
  const area = source.match(
    /[가-힣0-9·○]{2,16}(?:네거리|사거리|교차로|터널|IC|JC|대교|교|역|광장|나들목)(?:\s*(?:인근|부근|방면|일대|상행선|하행선))?|[가-힣0-9·○]{2,12}\s*(?:에서|부터|까지)\s*[가-힣0-9·○]{2,12}|○○(?:에서|부근|방면)/,
  );
  const direction = source.match(
    /(?:[가-힣]{1,8}\s*방면|상행선|하행선|양방향|진행\s*방향|진행방향)/,
  );
  if (area) section = area[0].trim();
  if (direction && section.indexOf(direction[0]) < 0)
    section = [section, direction[0]].filter(Boolean).join(" ");
  if (road) {
    if (learnRoads !== false) learnRoadKeywords(source, "분석");
    const nearby = /부근|일대|구간|방면/.test(source)
      ? (source.match(/[가-힣0-9·]{2,20}(?:부근|일대|구간|방면)/) || [])[0] ||
        ""
      : "";
    const controlSentence = source
      .split(/(?<=[.!?。])\s*/)
      .find(function (sentence) {
        return (
          /통제/.test(sentence) &&
          /(?:~|∼|～|－|–|→|양방향|진행\s*방향|진행방향)/.test(sentence)
        );
      });
    const controlSection = routeMatch
      ? controlSentence ||
        (source.match(
          /(?:양방향|진행\s*방향|진행방향|전면|부분|차로\s*(?:통제|축소)|통제)[^.!?。]*/,
        ) || [])[0] ||
        ""
      : "";
    return {
      road: road,
      section: [section, nearby, controlSection].filter(Boolean).join(" "),
      district: district,
    };
  }
  return {
    road: district ? district + " 일원" : "",
    section: section,
    district: district,
  };
}

function learnRoadKeywords(text, source) {
  const candidates =
    String(text || "").match(
      /[가-힣0-9·]{2,12}(?:순환도로|고속도로|대로|로|길|IC|교차로|터널|대교)/g,
    ) || [];
  if (typeof SpreadsheetApp === "undefined") return 0;
  const sh = SpreadsheetApp.getActive().getSheetByName("keywords");
  if (!sh) return 0;
  const existing = getKeywordValues("도로");
  const rows = [];
  candidates.forEach(function (value) {
    const road = value.trim();
    if (!isLikelyRoadName(road) || existing.indexOf(road) >= 0) return;
    rows.push(["도로", road, "자동 학습: " + source]);
    existing.push(road);
  });
  if (rows.length) {
    writeValuesSafe(sh, sh.getLastRow() + 1, 1, rows, "learnRoadKeywords");
    KEYWORD_CACHE["도로"] = existing;
  }
  return rows.length;
}

function isLikelyRoadName(value) {
  const road = String(value || "").trim();
  return (
    road.length >= 3 &&
    /(?:순환도로|고속도로|대로|로|길|IC|교차로|터널|대교)$/.test(road) &&
    !/^\d+차로$/.test(road) &&
    !/^(?:도로|차로|통제|공사|정체|예정|발생|관련|원인|주변|사고|제공|운영|예상|당부|대응|이용|추진|개최|진행|신청|이번|내년|지난|교통|안내|구간)/.test(
      road,
    )
  );
}

function extractEvidence(text, type) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  const sentences = clean.split(/(?<=[.!?。])\s+|(?<=다)\s+/);
  const relevant = sentences.filter(function (sentence) {
    return (
      sentence &&
      /도로|대로|로에서|교차로|IC|터널|구간|사고|추돌|충돌|공사|통제|마라톤|집회|행사|차로|우회|서행|정체/.test(
        sentence,
      )
    );
  });
  const chosen = (relevant.length ? relevant : sentences)
    .slice(0, 2)
    .map(function (sentence) {
      return sentence.length > 120
        ? sentence.substring(0, 117) + "…"
        : sentence;
    });
  return chosen.join(" ");
}

function formatAnalysisDate(date) {
  return date ? Utilities.formatDate(date, TZ, "yyyy-MM-dd") : "";
}

function formatAnalysisDateTime(date) {
  return date ? Utilities.formatDate(date, TZ, "yyyy-MM-dd HH:mm") : "";
}

function combineAnalysisDateTime(date, time, isEnd) {
  if (!date) return "";
  const day = formatAnalysisDate(date);
  if (!time) return "";
  return day + " " + time;
}

function deriveIncidentStatus(dateInfo, timeInfo, referenceNow) {
  const now = asKstDate(referenceNow) || nowKst();
  if (!dateInfo || !dateInfo.startDate) return "기간불명";
  const startDay = formatAnalysisDate(dateInfo.startDate);
  const endDay = formatAnalysisDate(dateInfo.endDate || dateInfo.startDate);
  const today = formatAnalysisDate(now);
  if (dateInfo.endDate && endDay < today) return "종료";
  if (startDay > today) return "예정";
  if (startDay < today && endDay >= today) {
    if (timeInfo && timeInfo.start && timeInfo.end) {
      const end = asKstDate(endDay + " " + timeInfo.end);
      return end && end.getTime() < now.getTime() ? "종료" : "진행중";
    }
    return "진행중";
  }
  if (timeInfo && timeInfo.allDay) {
    const end = asKstDate(endDay + " 23:59");
    return end && end.getTime() < now.getTime() ? "종료" : "진행중";
  }
  if (timeInfo && timeInfo.start) {
    const start = asKstDate(startDay + " " + timeInfo.start);
    if (start && start.getTime() > now.getTime()) return "예정";
    if (timeInfo.end) {
      const end = asKstDate(endDay + " " + timeInfo.end);
      return end && end.getTime() < now.getTime() ? "종료" : "진행중";
    }
    return "기간불명";
  }
  return "기간불명";
}

function extractIncidentImpact(text, type) {
  const source = String(text || "");
  const impactKeywords = getKeywordValues("영향");
  const matches = impactKeywords.filter(function (word) {
    return source.indexOf(word) >= 0;
  });
  if (matches.indexOf("전면통제") >= 0) return "전면 통제";
  if (matches.indexOf("부분통제") >= 0) return "부분 통제";
  if (matches.indexOf("차로감소") >= 0 || /차로.{0,6}(?:감소|줄)/.test(source))
    return "차로 감소";
  if (matches.indexOf("우회") >= 0) return "우회 안내";
  if (matches.indexOf("서행") >= 0) return "서행 안내";
  if (matches.indexOf("정체") >= 0) return "정체 예상";
  if (type === "사고") return "사고 보도 · 주의";
  if (type === "공사" && /통제|공사/.test(source)) return "공사 관련 통제";
  if ((type === "행사" || type === "집회") && /통제/.test(source))
    return "행사 통제";
  return "영향 확인 필요";
}

function buildAnalysisSummary(type, location, dateInfo, timeInfo, impact) {
  const place =
    location.road === location.district + " 일원"
      ? location.road
      : [location.district, location.road].filter(Boolean).join(" ");
  const cleanSection =
    location.section && location.road
      ? String(location.section).replace(location.road, "").trim()
      : location.section;
  const section = cleanSection ? " " + cleanSection : "";
  const date =
    dateInfo && dateInfo.startDate
      ? formatAnalysisDate(dateInfo.startDate)
      : "";
  const endDate =
    dateInfo && dateInfo.endDate ? formatAnalysisDate(dateInfo.endDate) : date;
  const dateLabel = date
    ? date === endDate
      ? date
      : date + "~" + endDate
    : "기간 확인 필요";
  const time = timeInfo && timeInfo.label ? timeInfo.label : "시간 확인 필요";
  if (type === "사고") {
    const event = /(추돌|충돌|전복|화재|보행자 사고|사고)/.exec(
      location.evidence || "",
    );
    const eventName = event
      ? /사고/.test(event[0])
        ? event[0]
        : event[0] + " 사고"
      : "사고";
    return (
      (timeInfo && timeInfo.start ? timeInfo.start + "께 " : "") +
      (place || "대구 지역") +
      (location.section ? " " + location.section : "") +
      " " +
      eventName +
      " → 이 일대를 지나실 때 주의하세요"
    );
  }
  if (
    type === "행사" &&
    location.road &&
    keywordMatch(location.evidence, "유형_통제").length
  ) {
    const dateObject = date ? asKstDate(date) : null;
    const dateText = dateObject
      ? Number(formatAnalysisDate(dateObject).substring(5, 7)) +
        "/" +
        Number(formatAnalysisDate(dateObject).substring(8, 10)) +
        "(" +
        koreanDay(dateObject) +
        ")"
      : dateLabel;
    const timeText =
      timeInfo && timeInfo.start
        ? timeInfo.start +
          (timeInfo.end ? "~" + timeInfo.end : "~ (종료 시까지)")
        : time;
    const control =
      String(location.evidence || "")
        .split(/(?<=[.!?。])\s*/)
        .find(function (sentence) {
          return (
            /통제/.test(sentence) &&
            /(?:~|∼|～|－|–|→|양방향|진행\s*방향|진행방향)/.test(sentence)
          );
        }) ||
      (String(location.evidence || "").match(
        /[^.!?。]*(?:전면\s*통제|차로\s*통제|차로\s*축소|교통\s*통제|진행\s*방향\s*통제)[^.!?。]*/,
      ) || [])[0] ||
      "";
    const event =
      (String(location.evidence || "").match(
        /삼성\s*라이온즈[^.!?。]{0,40}(?:카퍼레이드|우승\s*행진)|(?:삼성\s*우승\s*)?카퍼레이드/,
      ) || [])[0] || "교통 통제 행사";
    const detour =
      /시내버스\s*우회|버스\s*우회/.test(location.evidence || "")
        ? /시내버스\s*우회|버스\s*우회/.test(control)
          ? " — 우회를 권장합니다"
          : " — 시내버스 우회, 우회를 권장합니다"
        : "";
    const cleanControl = String(control || "").replace(/[.。]+$/, "").trim();
    return (
      dateText +
      " " +
      timeText +
      " " +
      (cleanControl || location.road + " 통제") +
      detour +
      " (" +
      event.trim() +
      ")"
    );
  }
  return (
    dateLabel +
    " " +
    time +
    " " +
    (place || "위치 확인 필요") +
    section +
    " " +
    type +
    " · " +
    impact
  );
}

function parseIncidentFacts(
  text,
  publishedAt,
  referenceNow,
  typeHint,
  learnRoads,
) {
  const source = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  const type = classifyIncident(source, typeHint);
  const published = asKstDate(publishedAt);
  const dates = parseIncidentDates(source, publishedAt, referenceNow);
  if (
    (type === "사고" ||
      (type === "통제" && /낙석|산사태|침수/.test(source))) &&
    !dates.startDate &&
    published
  ) {
    dates.startDate = new Date(
      published.getFullYear(),
      published.getMonth(),
      published.getDate(),
    );
    dates.endDate = new Date(dates.startDate.getTime());
    dates.basis = "게시일 기준";
    dates.estimated = false;
  }
  const time = parseIncidentTime(source);
  const location = extractIncidentLocation(source, learnRoads);
  location.evidence = source;
  const status = deriveIncidentStatus(dates, time, referenceNow);
  const required = [
    !!dates.startDate,
    !!time.start || !!time.allDay,
    !!location.road,
  ];
  const confidence = dates.estimated
    ? "하"
    : required.every(Boolean)
      ? "상"
      : required.filter(Boolean).length >= 2
        ? "중"
        : "하";
  const impact = extractIncidentImpact(source, type);
  const startDateTime = dates.startDate
    ? time.start
      ? combineAnalysisDateTime(dates.startDate, time.start, false)
      : formatAnalysisDate(dates.startDate)
    : "";
  const endDateTime = dates.endDate
    ? time.end
      ? combineAnalysisDateTime(dates.endDate, time.end, true)
      : formatAnalysisDate(dates.endDate)
    : "";
  return {
    type: type,
    road: location.road,
    section: location.section,
    startDate: dates.startDate ? formatAnalysisDate(dates.startDate) : "",
    endDate: dates.endDate ? formatAnalysisDate(dates.endDate) : "",
    startDateTime: startDateTime,
    endDateTime: endDateTime,
    dailyStart: time.start,
    dailyEnd: time.end,
    timeLabel: time.label,
    allDay: time.allDay,
    repeat: dates.repeat || "",
    basis: dates.basis || time.basis || "",
    impact: impact,
    status: status,
    confidence: confidence,
    evidence: extractEvidence(source, type),
    publishedAt: published ? formatAnalysisDateTime(published) : "",
    summary: "",
  };
}

function makeAnalysisRecord(text, options) {
  const opts = options || {};
  const facts = parseIncidentFacts(
    text,
    opts.publishedAt,
    opts.referenceNow,
    opts.type,
    opts.learnRoads !== false,
  );
  const location = {
    road: facts.road,
    section: facts.section,
    district: opts.district || "",
    evidence: text,
  };
  facts.summary = buildAnalysisSummary(
    facts.type,
    location,
    {
      startDate: facts.startDate ? asKstDate(facts.startDate) : null,
      endDate: facts.endDate ? asKstDate(facts.endDate) : null,
    },
    {
      start: facts.dailyStart,
      end: facts.dailyEnd,
      label: facts.timeLabel,
      allDay: facts.allDay,
    },
    facts.impact,
  );
  if (facts.confidence === "하") facts.summary = "예상: " + facts.summary;
  const savedEvidence = facts.basis
    ? (facts.evidence + " · 해석 기준: " + facts.basis).substring(0, 240)
    : facts.evidence;
  const publish = asKstDate(opts.publishedAt);
  const dateKey = facts.startDate || facts.endDate || "기간불명";
  const locationKey =
    facts.road ||
    facts.section ||
    String(opts.title || "")
      .replace(/\s+/g, "")
      .substring(0, 24);
  const eventText = normalizeKeywordText(
    String(opts.title || "") + " " + String(opts.source || ""),
  );
  const dedupeLocationKey =
    facts.type === "행사" &&
    /삼성라이온즈/.test(eventText) &&
    /카퍼레이드|우승행진|우승행렬/.test(eventText)
      ? "삼성라이온즈우승카퍼레이드"
      : locationKey;
  const key = [
    dedupeLocationKey,
    dateKey,
    facts.dailyStart || facts.timeLabel || "",
    facts.type,
  ]
    .join("|")
    .toLowerCase();
  return {
    analysisAt: formatAnalysisDateTime(
      asKstDate(opts.referenceNow) || nowKst(),
    ),
    type: facts.type,
    summary: facts.summary,
    road: facts.road,
    section: facts.section,
    startDateTime: facts.startDateTime,
    endDateTime: facts.endDateTime,
    dailyStart: facts.dailyStart,
    dailyEnd: facts.dailyEnd,
    impact: facts.impact,
    status: facts.status,
    confidence: facts.confidence,
    evidence: savedEvidence,
    source: String(opts.source || ""),
    links: absoluteSourceUrl(opts.link, opts.source),
    publishedAt: publish ? formatAnalysisDateTime(publish) : "",
    dailyDate: facts.startDate,
    endDate: facts.endDate,
    repeat: facts.repeat,
    timeLabel: facts.timeLabel,
    allDay: facts.allDay,
    dedupeKey: key,
    title: String(opts.title || ""),
    basis: facts.basis,
  };
}

function mergeAnalysisRecords(records) {
  const merged = [],
    byKey = {};
  records.forEach(function (record) {
    const key = record.dedupeKey;
    if (!byKey[key]) {
      byKey[key] = record;
      merged.push(record);
      return;
    }
    const existing = byKey[key];
    existing.source = [existing.source, record.source]
      .filter(Boolean)
      .join(" · ");
    const links = (existing.links + "\n" + record.links)
      .split(/\s*[\n|]\s*/)
      .filter(Boolean);
    existing.links = links
      .filter(function (link, index) {
        return links.indexOf(link) === index;
      })
      .join("\n");
    if (existing.confidence === "하" && record.confidence !== "하") {
      [
        "summary",
        "road",
        "section",
        "startDateTime",
        "endDateTime",
        "dailyStart",
        "dailyEnd",
        "impact",
        "status",
        "confidence",
        "evidence",
        "basis",
      ].forEach(function (field) {
        existing[field] = record[field];
      });
    } else if (
      record.evidence &&
      existing.evidence.indexOf(record.evidence) < 0
    ) {
      existing.evidence = (existing.evidence + " " + record.evidence)
        .trim()
        .substring(0, 240);
    }
  });
  return merged;
}

function incidentIsPublic(record, referenceNow) {
  const now = asKstDate(referenceNow) || nowKst();
  if (record.confidence === "하") return false;
  if (record.type === "사고") return true;
  if (record.status === "종료") return false;
  if (record.status === "기간불명") return false;
  if (record.endDateTime) {
    let end = asKstDate(record.endDateTime);
    if (end && !/\d{2}:\d{2}/.test(record.endDateTime))
      end = asKstDate(fmtDate(end) + " 23:59");
    if (end && end.getTime() < now.getTime()) return false;
  }
  return true;
}
function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function stripTags(s) {
  return String(s || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
function articleText(html) {
  return stripTags(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
      .replace(
        /<(?:nav|header|footer|aside)[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside)>/gi,
        " ",
      ),
  );
}
function resolveUrl(url, base) {
  try {
    return new URL(url, base).href;
  } catch (e) {
    return url;
  }
}
function sourceListUrl(source) {
  const cfg = getConfig();
  const name = String(source || "");
  if (name.indexOf("돌발") >= 0 || name.indexOf("사고정보") >= 0)
    return cfg["소스URL_돌발"] || "";
  if (name.indexOf("대구교통종합정보") >= 0 || name.indexOf("공지") >= 0)
    return cfg["소스URL_공지"] || "";
  if (name.indexOf("매일신문") >= 0) return cfg["소스URL_매일RSS"] || "";
  if (name.indexOf("대구일보") >= 0)
    return cfg["소스URL_대구일보RSS"] || cfg["소스URL_대구일보"] || "";
  if (name.indexOf("대구신문") >= 0) {
    if (name.indexOf("경북") >= 0) return cfg["소스URL_대구일보RSS경북"] || "";
    if (name.indexOf("전체") >= 0) return cfg["소스URL_대구일보RSS전체"] || "";
    if (name.indexOf("사회") >= 0) return cfg["소스URL_대구일보RSS"] || "";
    if (name.indexOf("경찰") >= 0) return cfg["소스URL_대구일보경찰"] || "";
    if (name.indexOf("지자체") >= 0) return cfg["소스URL_대구일보지자체"] || "";
    return cfg["소스URL_대구일보"] || "";
  }
  if (name.indexOf("영남일보") >= 0)
    return cfg["소스URL_영남RSS"] || cfg["소스URL_영남"] || "";
  if (name.indexOf("대구MBC") >= 0) return cfg["소스URL_대구MBC"] || "";
  if (name.indexOf("브레이크뉴스") >= 0)
    return cfg["소스URL_브레이크뉴스RSS"] || "";
  if (name.indexOf("경북매일") >= 0)
    return name.indexOf("경찰") >= 0
      ? cfg["소스URL_경북매일경찰"] || ""
      : cfg["소스URL_경북매일사회"] || "";
  if (name.indexOf("대구교통포털") >= 0)
    return cfg["소스URL_대구교통포털"] || "";
  if (name.indexOf("러닝위키") >= 0) return cfg["소스URL_러닝위키"] || "";
  if (name.indexOf("법령") >= 0) return cfg["소스URL_법령"] || "";
  return "";
}

function absoluteSourceUrl(link, source) {
  const base = sourceListUrl(source);
  const candidate = String(link || "").trim();
  if (/^https?:\/\//i.test(candidate)) return candidate;
  const resolved = candidate && base ? resolveUrl(candidate, base) : "";
  if (/^https?:\/\//i.test(resolved)) return resolved;
  return /^https?:\/\//i.test(base) ? base : "";
}

function shaKey(s) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(s),
  );
  return bytes
    .map(function (b) {
      b = b < 0 ? b + 256 : b;
      return ("0" + b.toString(16)).slice(-2);
    })
    .join("")
    .substring(0, 32);
}

function safeFetch(url, requestOptions) {
  if (!url) throw new Error("URL이 비어 있습니다");
  if (FETCH_CALLS >= MAX_SOURCE_FETCHES)
    throw new Error("수집 호출 상한(" + MAX_SOURCE_FETCHES + ")에 도달했습니다");
  const host = new URL(url).hostname.toLowerCase();
  const lastFetch = LAST_FETCH_BY_HOST[host] || 0;
  const elapsed = Date.now() - lastFetch;
  if (lastFetch && elapsed < 1000) Utilities.sleep(1000 - elapsed);
  LAST_FETCH_AT = Date.now();
  LAST_FETCH_BY_HOST[host] = LAST_FETCH_AT;
  FETCH_CALLS++;
  const options = Object.assign(
    {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; DaeguTrafficBot/1.0)" },
    },
    requestOptions || {},
  );
  const res = UrlFetchApp.fetch(url, options);
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) throw new Error("HTTP " + code + " " + url);
  return res;
}

function canFetchDetail() {
  const maxDetails = Math.max(0, Number(getConfig()["수집상세최대"] || 6));
  return FETCH_CALLS < MAX_SOURCE_FETCHES && DETAIL_FETCHES < maxDetails;
}

function safeFetchDetail(url) {
  if (!canFetchDetail()) return null;
  DETAIL_FETCHES++;
  return safeFetch(url);
}

function testSourceAccess() {
  const started = Date.now();
  FETCH_CALLS = 0;
  DETAIL_FETCHES = 0;
  LAST_FETCH_AT = 0;
  LAST_FETCH_BY_HOST = {};
  const cfg = getConfig();
  const checks = [
    {
      name: "대구MBC",
      url: (cfg["소스URL_대구MBC"] || "").replace(/\/+$/, "") + "/1",
      kind: "mbc",
    },
    {
      name: "대구신문 사회 RSS",
      url: cfg["소스URL_대구일보RSS"],
      kind: "rss",
    },
    {
      name: "대구신문 사건사고",
      url: cfg["소스URL_대구일보"],
      kind: "html",
    },
    {
      name: "대구교통 돌발 페이지",
      url: cfg["소스URL_돌발"],
      kind: "outbreak",
    },
    {
      name: "브레이크뉴스 RSS",
      url: cfg["소스URL_브레이크뉴스RSS"],
      kind: "rss",
    },
    { name: "매일신문 RSS", url: cfg["소스URL_매일RSS"], kind: "rss" },
    { name: "영남일보 목록", url: cfg["소스URL_영남"], kind: "html" },
    { name: "대구교통포털", url: cfg["소스URL_대구교통포털"], kind: "portal" },
    { name: "대구시 홈페이지", url: cfg["소스URL_대구시"], kind: "portal" },
  ];
  const results = checks.map(function (check) {
    if (!check.url)
      return { source: check.name, ok: false, reason: "config URL 미설정" };
    try {
      const response = safeFetch(check.url);
      const body = response.getContentText("UTF-8");
      let parsed = 0,
        reason = "HTTP 2xx";
      if (check.kind === "mbc") {
        parsed = parseMbcList(body, check.url).length;
        reason += "; 기사 링크 " + parsed + "건";
        if (!parsed) reason += " (목록 구조 미확인)";
      } else if (check.kind === "rss") {
        const items = parseRss(body, check.name);
        parsed = items.length;
        reason += "; RSS 항목 " + parsed + "건";
        if (check.name.indexOf("브레이크뉴스") >= 0 && items.length) {
          const newest = items
            .filter(function (item) {
              return item.date;
            })
            .sort(function (a, b) {
              return b.date - a.date;
            })[0];
          const hours = newest
            ? (nowKst().getTime() - newest.date.getTime()) / 3600000
            : Infinity;
          if (!newest || hours > Number(cfg["RSS최신허용시간"] || 24))
            reason += "; 최신 게시일이 오래되어 수집 제외";
        }
      } else if (check.kind === "html") {
        parsed = parseHtmlNews(body, check.url, check.name).length;
        reason += "; 기사 링크 " + parsed + "건";
        if (!parsed) reason += " (목록 구조 미확인)";
      } else if (check.kind === "outbreak") {
        const form = parseOutbreakForm(body);
        const table = outbreakTableDetails(body);
        parsed = table.rows.length;
        reason +=
          "; 폼=" +
          (form ? form.method.toUpperCase() + " " + form.action : "없음") +
          "; 표 헤더=" +
          table.headers.join("|") +
          (table.noData ? "; 검색 전 빈 결과 정상" : "");
      } else {
        reason +=
          "; HTTP 접근만 확인, 도로 공고 목록 구조는 확인되지 않아 자동 수집하지 않습니다";
      }
      const usable =
        check.kind === "outbreak"
          ? reason.indexOf("폼=GET") >= 0 || reason.indexOf("폼=POST") >= 0
          : check.kind !== "portal" &&
            parsed > 0 &&
            reason.indexOf("수집 제외") < 0;
      return {
        source: check.name,
        url: check.url,
        ok: true,
        usable: usable,
        parsed: parsed,
        bytes: body.length,
        reason: reason,
      };
    } catch (e) {
      return {
        source: check.name,
        url: check.url,
        ok: false,
        usable: false,
        reason: e.message,
      };
    }
  });
  results.push({
    source: "경북매일 사회·경찰",
    ok: false,
    skipped: true,
    reason: "robots.txt 규칙이 모호해 요청하지 않았습니다.",
  });
  results.forEach(function (result) {
    logRun(
      "source_test",
      result.source,
      result.ok ? 1 : 0,
      result.bytes || 0,
      result.reason,
    );
    console.log("[source_test] " + JSON.stringify(result));
  });
  recordQuotaMetric(
    "testSourceAccess",
    started,
    FETCH_CALLS,
    "sources=" + results.length,
  );
  return {
    sources: results,
    fetchCalls: FETCH_CALLS,
    durationSec: Math.round((Date.now() - started) / 1000),
  };
}

function appendUnique(sheetName, rows, keyCol) {
  if (!rows || !rows.length) return 0;
  const sh = SpreadsheetApp.getActive().getSheetByName(sheetName);
  const existing = {};
  if (sh.getLastRow() > 1) {
    const range = safeRange(
      sh,
      2,
      keyCol,
      sh.getLastRow() - 1,
      1,
      "appendUnique:read:" + sheetName,
    );
    if (!range) return 0;
    range.getValues().forEach(function (r) {
      if (r[0]) existing[String(r[0])] = true;
    });
  }
  const fresh = rows.filter(function (r) {
    return r[keyCol - 1] && !existing[r[keyCol - 1]];
  });
  if (
    fresh.length &&
    !writeValuesSafe(
      sh,
      sh.getLastRow() + 1,
      1,
      fresh,
      "appendUnique:" + sheetName,
    )
  )
    return 0;
  return fresh.length;
}

function appendSnapshot(sheetName, rows) {
  if (!rows || !rows.length) return;
  const sh = SpreadsheetApp.getActive().getSheetByName(sheetName);
  writeValuesSafe(
    sh,
    sh.getLastRow() + 1,
    1,
    rows,
    "appendSnapshot:" + sheetName,
  );
}

function analysisRecordToRow(record, headerMap) {
  const values = {
    분석일시: record.analysisAt,
    유형: record.type,
    요약문장: record.summary,
    도로: record.road,
    구간: record.section,
    시작일시: record.startDateTime,
    종료일시: record.endDateTime,
    일일시작: record.dailyStart,
    일일종료: record.dailyEnd,
    영향: record.impact,
    상태: record.status,
    신뢰도: record.confidence,
    근거발췌: record.evidence,
    출처: record.source,
    링크: record.links,
    게시일: record.publishedAt,
    중복키: record.dedupeKey,
  };
  const row = new Array(HEADERS.analysis.length).fill("");
  Object.keys(values).forEach(function (header) {
    if (headerMap[header] !== undefined)
      row[headerMap[header]] = values[header];
  });
  return row;
}

function analysisRowToRecord(row, map) {
  const startDateTime = String(getHeaderValue(row, map, "시작일시") || "");
  const endDateTime = String(getHeaderValue(row, map, "종료일시") || "");
  const dailyStart = String(getHeaderValue(row, map, "일일시작") || "");
  const dailyEnd = String(getHeaderValue(row, map, "일일종료") || "");
  const evidence = String(getHeaderValue(row, map, "근거발췌") || "");
  const basisMatch = evidence.match(/해석 기준:\s*([^·]+)/);
  const start = asKstDate(startDateTime),
    end = asKstDate(endDateTime);
  const basis = basisMatch ? basisMatch[1].trim() : "";
  return {
    analysisAt: String(getHeaderValue(row, map, "분석일시") || ""),
    type: String(getHeaderValue(row, map, "유형") || ""),
    summary: String(getHeaderValue(row, map, "요약문장") || ""),
    road: String(getHeaderValue(row, map, "도로") || ""),
    section: String(getHeaderValue(row, map, "구간") || ""),
    startDateTime: startDateTime,
    endDateTime: endDateTime,
    dailyStart: dailyStart,
    dailyEnd: dailyEnd,
    impact: String(getHeaderValue(row, map, "영향") || ""),
    status: String(getHeaderValue(row, map, "상태") || ""),
    confidence: String(getHeaderValue(row, map, "신뢰도") || ""),
    evidence: evidence,
    source: String(getHeaderValue(row, map, "출처") || ""),
    links: String(getHeaderValue(row, map, "링크") || ""),
    publishedAt: String(getHeaderValue(row, map, "게시일") || ""),
    dedupeKey: String(getHeaderValue(row, map, "중복키") || ""),
    dailyDate: start ? fmtDate(start) : "",
    endDate: end ? fmtDate(end) : "",
    allDay: dailyStart === "00:00" && dailyEnd === "23:59",
    basis: basis,
    repeat: /매주|주말마다|평일/.test(basis) ? basis : "",
  };
}

function upsertAnalysisRecords(records) {
  if (!records || !records.length) return { added: 0, merged: 0 };
  const sh = SpreadsheetApp.getActive().getSheetByName("analysis");
  if (!sh)
    throw new Error("analysis 시트가 없습니다. setupSheets()를 실행하세요.");
  ensureAnalysisHeaders(sh);
  const map = getHeaderMap(sh);
  const incoming = mergeAnalysisRecords(records);
  const rowIndexes = {};
  let existingRows = [];
  if (sh.getLastRow() > 1) {
    const range = safeRange(
      sh,
      2,
      1,
      sh.getLastRow() - 1,
      HEADERS.analysis.length,
      "upsertAnalysisRecords:read",
    );
    if (range) existingRows = range.getValues();
  }
  existingRows.forEach(function (row, index) {
    const key = String(getHeaderValue(row, map, "중복키") || "");
    if (key) rowIndexes[key] = { rowNumber: index + 2, row: row };
  });
  const updates = [],
    appends = [];
  let merged = 0;
  incoming.forEach(function (record) {
    const found = rowIndexes[record.dedupeKey];
    if (!found) {
      appends.push(analysisRecordToRow(record, map));
      return;
    }
    const current = analysisRowToRecord(found.row, map);
    const combined = mergeAnalysisRecords([current, record])[0];
    if (record.status === "종료" || current.status !== "종료")
      combined.status = record.status;
    updates.push({
      rowNumber: found.rowNumber,
      values: analysisRecordToRow(combined, map),
    });
    merged++;
  });
  updates.sort(function (a, b) {
    return a.rowNumber - b.rowNumber;
  });
  let updateStart = 0,
    updateBatch = [],
    writeGroups = 0,
    updateErrors = 0,
    appendErrors = 0;
  function flushUpdates() {
    if (!updateBatch.length) return;
    const values = updateBatch.map(function (update) {
      return update.values;
    });
    if (
      writeValuesSafe(
        sh,
        updateStart,
        1,
        values,
        "upsertAnalysisRecords:flushUpdates",
      )
    )
      writeGroups++;
    else updateErrors += updateBatch.length;
    updateBatch = [];
  }
  updates.forEach(function (update) {
    if (
      updateBatch.length &&
      update.rowNumber !== updateStart + updateBatch.length
    )
      flushUpdates();
    if (!updateBatch.length) updateStart = update.rowNumber;
    updateBatch.push(update);
  });
  flushUpdates();
  if (appends.length) {
    if (
      !writeValuesSafe(
        sh,
        sh.getLastRow() + 1,
        1,
        appends,
        "upsertAnalysisRecords:appends",
      )
    )
      appendErrors = appends.length;
  }
  if (updates.length)
    console.log(
      "[analysis] 기존행 " +
        updates.length +
        "건을 " +
        writeGroups +
        "회 일괄 저장, 실패 " +
        updateErrors +
        "건",
    );
  return {
    added: appends.length - appendErrors,
    merged: merged - updateErrors,
  };
}

function readAnalysisRecords() {
  const sh = SpreadsheetApp.getActive().getSheetByName("analysis");
  if (!sh || sh.getLastRow() < 2) return [];
  const map = getHeaderMap(sh);
  const missing = HEADERS.analysis.filter(function (header) {
    return map[header] === undefined;
  });
  if (missing.length) {
    console.warn("[analysis] 헤더 누락: " + missing.join(", "));
    return [];
  }
  const range = safeRange(
    sh,
    2,
    1,
    sh.getLastRow() - 1,
    HEADERS.analysis.length,
    "readAnalysisRecords",
  );
  if (!range) return [];
  const rows = range.getValues();
  return rows
    .filter(function (row) {
      return row.some(function (value) {
        return value !== "" && value !== null;
      });
    })
    .map(function (row) {
      return analysisRowToRecord(row, map);
    });
}

function analysisStatusAt(record, referenceNow) {
  const now = asKstDate(referenceNow) || nowKst();
  const bounds = getScheduleBounds(record);
  if (!bounds) return "기간불명";
  if (bounds.end.getTime() < now.getTime()) return "종료";
  if (bounds.start.getTime() > now.getTime()) return "예정";
  return "진행중";
}

function getScheduleBounds(record) {
  const value = record || {};
  const startText = String(value.startDateTime || value.date || "");
  const endText = String(
    value.endDateTime ||
      value.endDate ||
      value.startDateTime ||
      value.date ||
      "",
  );
  let start = asKstDate(startText);
  let end = asKstDate(endText);
  if (!start || !end) return null;
  const startHasTime = /\d{2}:\d{2}/.test(startText);
  const endHasTime = /\d{2}:\d{2}/.test(endText);
  if (!startHasTime && value.dailyStart)
    start = asKstDate(fmtDate(start) + " " + value.dailyStart);
  if (value.dailyEnd && !endHasTime)
    end = asKstDate(fmtDate(end) + " " + value.dailyEnd);
  else if (!endHasTime || (!value.dailyEnd && endText === startText)) {
    end = asKstDate(fmtDate(end) + " 23:59:59");
    if (end) end = new Date(end.getTime() + 999);
  }
  return start && end
    ? {
        start: start,
        end: end,
        startDate: fmtDate(start),
        endDate: fmtDate(end),
      }
    : null;
}

function isScheduleInWindow(record, now, horizonDays) {
  const bounds = getScheduleBounds(record);
  if (!bounds) return false;
  const reference = asKstDate(now) || nowKst();
  const lastStart = addCalendarDays(
    asKstDate(fmtDate(reference)),
    Number(horizonDays),
  );
  return (
    bounds.end.getTime() >= reference.getTime() &&
    bounds.startDate <= fmtDate(lastStart)
  );
}

function scheduleDisplayStatus(record, now) {
  const bounds = getScheduleBounds(record);
  if (!bounds) return { status: "기간불명", periodLabel: "" };
  const reference = asKstDate(now) || nowKst();
  if (bounds.start.getTime() > reference.getTime())
    return { status: "예정", periodLabel: "" };
  if (bounds.end.getTime() < reference.getTime())
    return { status: "종료", periodLabel: "" };
  const periodLabel =
    bounds.endDate === fmtDate(reference)
      ? "오늘까지"
      : bounds.endDate !== bounds.startDate
        ? Number(bounds.endDate.substring(5, 7)) +
          "/" +
          Number(bounds.endDate.substring(8, 10)) +
          "까지"
        : "";
  return { status: "진행중", periodLabel: periodLabel };
}

function filterCachedSchedules(data, now, horizonDays) {
  const horizon = Number(horizonDays) || 21;
  const all = (data.events || []).concat(data.upcoming || []);
  const visible = [],
    upcoming = [];
  all.forEach(function (item) {
    if (!isScheduleInWindow(item, now, horizon)) {
      const bounds = getScheduleBounds(item);
      if (
        bounds &&
        bounds.end.getTime() >= now.getTime() &&
        bounds.start.getTime() >
          addCalendarDays(asKstDate(fmtDate(now)), horizon).getTime() &&
        item.type === "행사"
      )
        upcoming.push(item);
      return;
    }
    const display = scheduleDisplayStatus(item, now);
    visible.push(Object.assign({}, item, display));
  });
  visible.sort(function (a, b) {
    if (a.status !== b.status) return a.status === "진행중" ? -1 : 1;
    return (
      String(a.date).localeCompare(String(b.date)) ||
      String(a.time || "").localeCompare(String(b.time || ""))
    );
  });
  upcoming.sort(function (a, b) {
    return String(a.date).localeCompare(String(b.date));
  });
  data.events = visible;
  data.upcoming = upcoming.slice(0, 3);
  data.trafficMessages = (data.trafficMessages || data.traffic || [])
    .filter(function (item) {
      const current =
        isScheduleInWindow(item, now, 0) &&
        scheduleDisplayStatus(item, now).status === "진행중";
      const scheduledControl =
        item.controlEvent &&
        isScheduleInWindow(item, now, horizon) &&
        scheduleDisplayStatus(item, now).status === "예정";
      return current || scheduledControl;
    })
    .map(function (item) {
      return Object.assign({}, item, scheduleDisplayStatus(item, now));
    });
  data.traffic = data.trafficMessages;
  return data;
}

function readMigrationRows(ss, sheetName, columnCount) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh || sh.getLastRow() < 2) return [];
  const total = sh.getLastRow() - 1;
  const count = Math.min(total, MAX_MIGRATION_ROWS_PER_SHEET);
  const firstRow = sh.getLastRow() - count + 1;
  console.log(
    "[migration] " +
      sheetName +
      ": 최근 " +
      count +
      "/" +
      total +
      "행 읽기 시작",
  );
  if (total > count) {
    logRun(
      "migration",
      sheetName,
      total,
      count,
      "시간 제한을 위해 오래된 " +
        (total - count) +
        "행은 이관하지 않았습니다.",
    );
  }
  const range = safeRange(
    sh,
    firstRow,
    1,
    count,
    columnCount,
    "readMigrationRows:" + sheetName,
  );
  if (!range) return [];
  const rows = range.getValues();
  console.log("[migration] " + sheetName + ": " + rows.length + "행 읽기 완료");
  return rows;
}

function logMigrationProgress(sheetName, index, total) {
  if (index === 0 || (index + 1) % 25 === 0 || index + 1 === total)
    console.log(
      "[migration] " + sheetName + ": " + (index + 1) + "/" + total + "행 분석",
    );
}

function migrateExistingDataToAnalysis() {
  const ss = SpreadsheetApp.getActive();
  const records = [];
  const now = nowKst();
  const today = fmtDate(now);
  const accidentExposureHours = Math.max(
    1,
    Number(getConfig()["사고노출시간"] || 24),
  );
  const traffic = ss.getSheetByName("traffic_log");
  if (traffic && traffic.getLastRow() > 1) {
    const rows = readMigrationRows(
      ss,
      "traffic_log",
      HEADERS.traffic_log.length,
    );
    rows.forEach(function (row, index) {
      logMigrationProgress("traffic_log", index, rows.length);
      const title = String(row[3] || "");
      const start = serializeSheetDate(row[6], false);
      const end = serializeSheetDate(row[7], false) || start;
      if (end && end < today) return;
      const startTime = normalizeStoredTime(row[8]);
      const endTime = normalizeStoredTime(row[9]);
      const source = String(row[1] || "");
      const text = [title, row[4], row[5], start, end, startTime, endTime]
        .filter(Boolean)
        .join(" ");
      const record = makeAnalysisRecord(text, {
        title: title,
        source: source,
        link: row[11],
        publishedAt: "",
        referenceNow: now,
        type: classifyIncident(text),
        learnRoads: false,
      });
      if (start) {
        record.startDateTime = start + (startTime ? " " + startTime : "");
        record.endDateTime = end + (endTime ? " " + endTime : "");
        record.dailyStart = startTime;
        record.dailyEnd = endTime;
        record.status = analysisStatusAt(record, now);
        record.dedupeKey = [record.road || title, start, classifyIncident(text)]
          .join("|")
          .toLowerCase();
      }
      records.push(record);
    });
  }
  const news = ss.getSheetByName("news_accident");
  if (news && news.getLastRow() > 1) {
    const rows = readMigrationRows(
      ss,
      "news_accident",
      HEADERS.news_accident.length,
    );
    rows.forEach(function (row, index) {
      logMigrationProgress("news_accident", index, rows.length);
      if (!isRecentPublished(row[3], accidentExposureHours, now)) return;
      const title = String(row[2] || "");
      const text = [title, row[4], row[5]].filter(Boolean).join(" ");
      records.push(
        makeAnalysisRecord(text, {
          title: title,
          source: String(row[1] || ""),
          link: row[6],
          publishedAt: row[3],
          referenceNow: now,
          type: "사고",
          learnRoads: false,
        }),
      );
    });
  }
  const events = ss.getSheetByName("events_caution");
  if (events && events.getLastRow() > 1) {
    const rows = readMigrationRows(
      ss,
      "events_caution",
      HEADERS.events_caution.length,
    );
    rows.forEach(function (row, index) {
      logMigrationProgress("events_caution", index, rows.length);
      const title = String(row[3] || "");
      const date = serializeSheetDate(row[4], false);
      if (date && date < today) return;
      const time = String(row[5] || "");
      const road = String(row[6] || "");
      const text = [title, date, time, road].filter(Boolean).join(" ");
      const record = makeAnalysisRecord(text, {
        title: title,
        source: String(row[1] || ""),
        link: row[7],
        publishedAt: "",
        referenceNow: now,
        type: String(row[2] || "행사"),
        learnRoads: false,
      });
      if (date) {
        record.startDateTime =
          date +
          (normalizeStoredTime(time) ? " " + normalizeStoredTime(time) : "");
        record.endDateTime = record.startDateTime;
        record.dailyStart = normalizeStoredTime(time);
        record.dailyEnd = record.dailyStart;
        record.status = analysisStatusAt(record, now);
      }
      records.push(record);
    });
  }
  const merged = mergeAnalysisRecords(records);
  const result = upsertAnalysisRecords(merged);
  if (records.length)
    logRun(
      "migration",
      "analysis",
      records.length,
      result.added,
      "기존 교통·사고·행사 기록을 분석 탭으로 변환",
    );
  return result;
}

function logRun(job, source, count, newCount, error) {
  const sh = SpreadsheetApp.getActive().getSheetByName("run_log");
  if (sh)
    sh.appendRow([
      new Date(),
      job,
      source,
      count || 0,
      newCount || 0,
      error || "",
    ]);
}

function logUiStep(step, detail) {
  const message = "[getMainData] " + step + (detail ? ": " + detail : "");
  console.log(message);
  try {
    logRun("web", "getMainData", 0, 0, message);
  } catch (e) {
    console.error("[getMainData] 로그 기록 실패: " + e.message);
  }
}

function safeSheetRows(name, maxRows) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(name);
  if (!sh) {
    logUiStep("시트 누락", name);
    return [];
  }
  const expected = HEADERS[name];
  if (expected) {
    const headerRange = safeRange(
      sh,
      1,
      1,
      1,
      expected.length,
      "safeSheetRows:header:" + name,
    );
    if (!headerRange) return [];
    const header = headerRange.getDisplayValues()[0];
    if (JSON.stringify(header) !== JSON.stringify(expected)) {
      logUiStep("헤더 불일치", name + " / " + JSON.stringify(header));
      return [];
    }
  }
  if (sh.getLastRow() < 2) {
    logUiStep("데이터 없음", name);
    return [];
  }
  const firstRow = maxRows ? Math.max(2, sh.getLastRow() - maxRows + 1) : 2;
  const numCols = expected ? expected.length : sh.getLastColumn();
  const range = safeRange(
    sh,
    firstRow,
    1,
    sh.getLastRow() - firstRow + 1,
    numCols,
    "safeSheetRows:data:" + name,
  );
  if (!range) return [];
  const rows = range.getValues();
  return rows.filter(function (row) {
    return row.some(function (value) {
      return value !== "" && value !== null;
    });
  });
}

function serializeSheetDate(value, includeTime) {
  if (!value) return "";
  if (typeof value === "string") {
    const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) {
      return (
        dateOnly[1] +
        "-" +
        dateOnly[2] +
        "-" +
        dateOnly[3] +
        (includeTime ? " 00:00" : "")
      );
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return "";
  return Utilities.formatDate(
    date,
    TZ,
    includeTime ? "yyyy-MM-dd HH:mm" : "yyyy-MM-dd",
  );
}

function collectTraffic() {
  const cfg = getConfig();
  let count = 0,
    errors = [];
  const records = [];
  [["공지", cfg["소스URL_공지"]]].forEach(function (source) {
    const label = source[0],
      url = source[1];
    if (!url) return;
    try {
      const html = safeFetch(url).getContentText("UTF-8");
      const items = parseTrafficList(html, url, label);
      const collected = [];
      items.forEach(function (item) {
        const detail = extractTrafficDetail(
          item.title,
          item.url,
          "대구교통종합정보 " + label,
          item.date,
        );
        const record = makeAnalysisRecord(detail.text, {
          title: item.title,
          source: "대구교통종합정보 " + label,
          link: item.url,
          publishedAt: detail.publishedAt,
          referenceNow: nowKst(),
        });
        records.push(record);
        if (!record.road) {
          COLLECTION_ISSUES.excludedNoRoad++;
        }
        const reason = extractTrafficReason(detail.text) || record.impact;
        if (!reason) {
          COLLECTION_ISSUES.excludedIrrelevant++;
          return;
        }
        if (!record.dailyStart && !record.dailyEnd)
          COLLECTION_ISSUES.missingTime++;
        const start = record.startDateTime
          ? asKstDate(record.startDateTime)
          : "";
        const end = record.endDateTime ? asKstDate(record.endDateTime) : "";
        collected.push([
          new Date(),
          "대구교통종합정보 " + label,
          label === "공지" ? "공지" : "돌발",
          item.title,
          record.road,
          reason,
          start || "",
          end || "",
          record.dailyStart,
          record.dailyEnd,
          record.status === "종료" ? "종료" : "신규",
          absoluteSourceUrl(item.url, "대구교통종합정보 " + label),
          shaKey(record.dedupeKey),
        ]);
      });
      appendSnapshot("traffic_log", collected);
      count += collected.length;
      logRun("source", "대구교통 " + label, items.length, collected.length, "");
      COLLECTION_ISSUES.sourceResults.push({
        source: "대구교통 " + label,
        ok: true,
        count: items.length,
      });
    } catch (e) {
      errors.push(label + ":" + e.message);
      logRun("collect", label, 0, 0, e.message);
      COLLECTION_ISSUES.sourceResults.push({
        source: "대구교통 " + label,
        ok: false,
        reason: e.message,
      });
    }
  });
  const saved = upsertAnalysisRecords(records);
  logRun("collect", "교통", count, count, errors.join(" / "));
  return {
    count: count,
    analysisAdded: saved.added,
    error: errors.join(" / "),
  };
}

function htmlAttributes(tag) {
  const attributes = {};
  String(tag || "").replace(
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g,
    function (match, name, doubleQuoted, singleQuoted, unquoted) {
      attributes[name.toLowerCase()] =
        doubleQuoted || singleQuoted || unquoted || "";
      return match;
    },
  );
  return attributes;
}

function parseOutbreakForm(html) {
  const formMatch = String(html || "").match(
    /<form\b([^>]*)>([\s\S]*?)<\/form>/i,
  );
  if (!formMatch) return null;
  const formAttributes = htmlAttributes("<form " + formMatch[1] + ">");
  const form = {
    action: formAttributes.action || "",
    method: String(formAttributes.method || "get").toLowerCase(),
    controls: [],
  };
  const formBody = formMatch[2];
  const inputRe = /<input\b[^>]*>/gi;
  let match;
  while ((match = inputRe.exec(formBody)) !== null) {
    const attributes = htmlAttributes(match[0]);
    form.controls.push({
      tag: "input",
      name: attributes.name || "",
      id: attributes.id || "",
      type: attributes.type || "text",
      title: attributes.title || "",
      value: attributes.value || "",
    });
  }
  const selectRe = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;
  while ((match = selectRe.exec(formBody)) !== null) {
    const attributes = htmlAttributes("<select " + match[1] + ">");
    const options = [];
    const optionRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let option;
    while ((option = optionRe.exec(match[2])) !== null) {
      const optionAttributes = htmlAttributes("<option " + option[1] + ">");
      options.push({
        value: optionAttributes.value || "",
        text: stripTags(option[2]),
      });
    }
    form.controls.push({
      tag: "select",
      name: attributes.name || "",
      id: attributes.id || "",
      title: attributes.title || "",
      options: options,
    });
  }
  return form;
}

function outbreakTableDetails(html) {
  const tableMatch =
    String(html || "").match(
      /<table\b[^>]*class=["'][^"']*\bbrdList\b[^"']*["'][\s\S]*?<\/table>/i,
    ) || String(html || "").match(/<table\b[\s\S]*?<\/table>/i);
  if (!tableMatch)
    return { headers: [], rows: [], rawRows: [], noData: false };
  const table = tableMatch[0];
  const headerRow =
    (table.match(/<thead\b[\s\S]*?<tr\b[^>]*>([\s\S]*?)<\/tr>/i) || [])[1] ||
    "";
  const headers = [];
  const headerRe = /<th\b[^>]*>([\s\S]*?)<\/th>/gi;
  let header;
  while ((header = headerRe.exec(headerRow)) !== null)
    headers.push(stripTags(header[1]));
  const body =
    (table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i) || [])[1] || "";
  const rawRows = body.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
  const rows = rawRows.map(function (rowHtml) {
    const cells = [];
    const cellRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let cell;
    while ((cell = cellRe.exec(rowHtml)) !== null)
      cells.push(stripTags(cell[1]));
    return cells;
  });
  return {
    headers: headers,
    rows: rows.filter(function (row) { return row.length > 1; }),
    rawRows: rawRows,
    noData: /해당기간에 발생한[^<]*(?:없습니다|없음)/.test(body),
  };
}

function probeOutbreakPage() {
  const started = Date.now();
  const cfg = getConfig();
  const url = cfg["소스URL_돌발"];
  if (!url) throw new Error("돌발 소스 URL이 설정되지 않았습니다.");
  FETCH_CALLS = 0;
  LAST_FETCH_AT = 0;
  LAST_FETCH_BY_HOST = {};
  const html = safeFetch(url).getContentText("UTF-8");
  const form = parseOutbreakForm(html);
  const table = outbreakTableDetails(html);
  const report = {
    source: url,
    form: form
      ? {
          action: form.action,
          method: form.method,
          controls: form.controls,
        }
      : null,
    tableHeaders: table.headers,
    firstFiveRowsHtml: table.rawRows.slice(0, 5),
    noDataMessage: table.noData,
    responseLength: html.length,
    serverRenderedTable: !!(table.headers.length && table.rawRows.length),
  };
  console.log("[probeOutbreakPage] " + JSON.stringify(report));
  logRun(
    "source_test",
    "대구교통 돌발 페이지",
    table.rows.length,
    html.length,
    form
      ? "form " + form.method.toUpperCase() + " " + form.action
      : "검색 폼 없음",
  );
  recordQuotaMetric(
    "probeOutbreakPage",
    started,
    FETCH_CALLS,
    "responseLength=" + html.length,
  );
  return report;
}

function getOutbreakSearchRequest(form, baseUrl, fromDate, toDate) {
  if (!form || ["get", "post"].indexOf(form.method) < 0) return null;
  const fields = {};
  let fromName = "",
    toName = "",
    typeName = "",
    allValue = "",
    pageName = "";
  form.controls.forEach(function (control) {
    const label = control.title + " " + control.id;
    if (control.tag === "input") {
      if (/검색시작|시작일자|발생일.*시작/i.test(label)) fromName = control.name;
      if (/검색종료|종료일자|발생일.*종료/i.test(label)) toName = control.name;
      if (/page/i.test(label) && control.name) pageName = control.name;
    } else if (control.tag === "select") {
      const allOption = (control.options || []).find(function (option) {
        return option.text === "전체";
      });
      if (/구분/.test(label) && allOption) {
        typeName = control.name;
        allValue = allOption.value;
      }
    }
  });
  if (!fromName || !toName || !typeName) return null;
  fields[fromName] = fromDate;
  fields[toName] = toDate;
  fields[typeName] = allValue;
  if (pageName) fields[pageName] = "1";
  const action = resolveUrl(form.action || baseUrl, baseUrl);
  const query = Object.keys(fields)
    .map(function (key) {
      return encodeURIComponent(key) + "=" + encodeURIComponent(fields[key]);
    })
    .join("&");
  return {
    method: form.method,
    url: form.method === "get"
      ? action + (action.indexOf("?") >= 0 ? "&" : "?") + query
      : action,
    payload: form.method === "post" ? fields : null,
  };
}

function collectOutbreak() {
  const cfg = getConfig();
  const records = [];
  const baseUrl = cfg["소스URL_돌발"];
  if (!baseUrl)
    return { records: records, count: 0, error: "돌발 URL 미설정" };
  try {
    const initialHtml = safeFetch(baseUrl).getContentText("UTF-8");
    const form = parseOutbreakForm(initialHtml);
    if (!form) {
      const reason = /해당기간에 발생한/.test(initialHtml)
        ? "검색 폼 없이 서버 렌더링된 빈 결과만 확인됨"
        : "검색 폼이 없어 수집 대상에서 제외";
      logRun("source", "대구교통 돌발", 0, 0, reason);
      COLLECTION_ISSUES.sourceResults.push({
        source: "대구교통 돌발",
        ok: false,
        reason: reason,
      });
      return { records: records, count: 0, error: reason };
    }
    if (!/(?:사고|공사|행사|날씨)/.test(initialHtml)) {
      const reason = "페이지에서 검색 구분 옵션을 확인할 수 없음";
      logRun("source", "대구교통 돌발", 0, 0, reason);
      COLLECTION_ISSUES.sourceResults.push({
        source: "대구교통 돌발", ok: false, reason: reason,
      });
      return { records: records, count: 0, error: reason };
    }
    const now = nowKst();
    const today = fmtDate(now);
    const from = fmtDate(addCalendarDays(asKstDate(today), -6));
    const request = getOutbreakSearchRequest(
      form,
      baseUrl,
      from,
      today,
    );
    if (!request) {
      const reason = "검색 시작·종료일 또는 전체 구분 필드를 실제 HTML에서 식별하지 못함";
      logRun("source", "대구교통 돌발", 0, 0, reason);
      COLLECTION_ISSUES.sourceResults.push({
        source: "대구교통 돌발", ok: false, reason: reason,
      });
      return { records: records, count: 0, error: reason };
    }
    const response = safeFetch(
      request.url,
      request.method === "post"
        ? { method: "post", payload: request.payload }
        : undefined,
    );
    const html = response.getContentText("UTF-8");
    const table = outbreakTableDetails(html);
    const statusIndex = table.headers.lastIndexOf("종료");
    const categoryIndex = table.headers.indexOf("구분");
    const startIndex = table.headers.indexOf("시작");
    const endIndex = table.headers.indexOf("종료");
    const contentIndex = table.headers.indexOf("내용");
    if (
      !table.headers.length ||
      statusIndex < 0 ||
      categoryIndex < 0 ||
      startIndex < 0 ||
      endIndex < 0 ||
      contentIndex < 0
    ) {
      const reason = "검색 결과 표에서 실제 열 이름을 확인하지 못함";
      logRun("source", "대구교통 돌발", table.rows.length, 0, reason);
      COLLECTION_ISSUES.sourceResults.push({
        source: "대구교통 돌발", ok: false, reason: reason,
      });
      return { records: records, count: table.rows.length, error: reason };
    }
    table.rows.forEach(function (row, index) {
      const status = String(row[statusIndex] || "").trim();
      if (/종료|해제/.test(status) || !/^진행중$/.test(status)) return;
      const start = asKstDate(row[startIndex]);
      const end = asKstDate(row[endIndex]);
      const content = String(row[contentIndex] || "").trim();
      if (!start || !content) {
        recordAnalysisReject("대구교통 돌발", {
          title: content || "공식 돌발정보",
          link: request.url,
        }, "시작 시각 또는 내용 불명");
        return;
      }
      const category = String(row[categoryIndex] || "").trim();
      let type = category === "사고" ? "사고" : category;
      if (type === "날씨") type = "통제";
      const text = content + " " + row[startIndex] + " " + (row[endIndex] || "");
      const location = extractIncidentLocation(text, false);
      if (!isSpecificIncidentRoad(location)) {
        recordAnalysisReject("대구교통 돌발", {
          title: content,
          link: request.url,
        }, "도로 불명");
        return;
      }
      const record = makeAnalysisRecord(text, {
        title: content,
        source: "대구교통 돌발",
        link: request.url,
        publishedAt: start,
        referenceNow: now,
        type: type,
        learnRoads: false,
      });
      record.type = type;
      record.road = location.road;
      record.section = location.section;
      record.startDateTime = formatAnalysisDateTime(start);
      record.endDateTime = end ? formatAnalysisDateTime(end) : "";
      record.dailyStart = Utilities.formatDate(start, TZ, "HH:mm");
      record.dailyEnd = end ? Utilities.formatDate(end, TZ, "HH:mm") : "";
      record.status = "진행중";
      record.confidence = "상";
      record.summary =
        record.dailyStart +
        (record.dailyEnd ? "~" + record.dailyEnd : "~ (종료 시까지)") +
        " " +
        record.road +
        (record.section ? " " + record.section : "") +
        " " +
        type +
        " — " +
        content;
      record.dedupeKey = [
        record.road,
        record.startDateTime,
        record.type,
      ].join("|").toLowerCase();
      records.push(record);
    });
    COLLECTION_ISSUES.sourceResults.push({
      source: "대구교통 돌발",
      ok: true,
      count: table.rows.length,
      active: records.length,
      reason: table.noData ? "검색 결과 없음(정상)" : "",
    });
    logRun(
      "source",
      "대구교통 돌발",
      table.rows.length,
      records.length,
      table.noData ? "검색 결과 없음(정상)" : "진행 중 항목만 수집",
    );
    console.log(
      "[outbreak] headers=" +
        JSON.stringify(table.headers) +
        " rows=" +
        table.rows.length +
        " active=" +
        records.length,
    );
    return { records: records, count: table.rows.length, error: "" };
  } catch (e) {
    logRun("source", "대구교통 돌발", 0, 0, e.message);
    COLLECTION_ISSUES.sourceResults.push({
      source: "대구교통 돌발", ok: false, reason: e.message,
    });
    return { records: records, count: 0, error: e.message };
  }
}

function parseTrafficList(html, base, label) {
  const items = [],
    seen = {};
  const exclude =
    /교통조사자료|교통량정보|통계|조사|용역|입찰|채용|보도자료|센터소개|사이트이용안내/i;
  const include = /통제|공사|사고|정체|우회|마라톤|대회|집회|행사|포장|점검/i;
  const linkRe = /<a[^>]+href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = linkRe.exec(html)) !== null && items.length < 50) {
    const title = stripTags(m[2]);
    if (!title || title.length < 4) continue;
    if (exclude.test(title)) {
      COLLECTION_ISSUES.excludedIrrelevant++;
      continue;
    }
    if (!include.test(title)) continue;
    const url =
      absoluteSourceUrl(
        m[1],
        label === "공지" ? "대구교통종합정보 공지" : "대구교통종합정보 돌발",
      ) || base;
    const context = html.substring(
      Math.max(0, m.index - 220),
      Math.min(html.length, linkRe.lastIndex + 500),
    );
    const dateMatch =
      (context.match(
        /20\d{2}\s*(?:[-/.]|년)\s*\d{1,2}\s*(?:[-/.]|월)\s*\d{1,2}\s*일?/,
      ) || [])[0] || "";
    const key = title.replace(/\s+/g, " ").trim().toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    items.push({
      title: title,
      url: url,
      date: dateMatch ? parseDateLoose(dateMatch) : null,
      endDate: "",
    });
  }
  return items;
}

function extractTrafficDetail(title, url, source, publishedAt) {
  let text = String(title || "");
  let facts = parseTrafficFacts(text);
  let publication = asKstDate(publishedAt);
  const base = sourceListUrl(source);
  const detailUrl = absoluteSourceUrl(url, source);
  if (
    (!facts.road || !facts.startTime) &&
    detailUrl &&
    detailUrl !== base &&
    canFetchDetail()
  ) {
    try {
      const response = safeFetchDetail(detailUrl);
      if (response) {
        const detail = extractArticleDetails(response.getContentText("UTF-8"));
        text += " " + detail.body;
        publication = detail.publishedAt || publication;
      }
      facts = parseTrafficFacts(text);
    } catch (e) {
      COLLECTION_ISSUES.detailFetchErrors++;
      logRun("collect", "교통 상세", 0, 0, e.message);
    }
  }
  return {
    road: facts.road,
    reason: facts.reason,
    startTime: facts.startTime,
    endTime: facts.endTime,
    text: text,
    publishedAt: publication,
  };
}

function parseTrafficFacts(text) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  const roadMatches =
    clean.match(/[가-힣A-Za-z0-9·]{2,}(?:고속도로|대로|로|길|교차로|터널)/g) ||
    [];
  const roads = [];
  roadMatches.forEach(function (candidate) {
    const value = candidate.trim();
    if (
      !/^(?:교통|정보|통제|안내|관련|발생|구간|출입|도로|주변|사고|공사)/.test(
        value,
      ) &&
      roads.indexOf(value) < 0
    )
      roads.push(value);
  });
  const district =
    (clean.match(/대구(?:광역)?시|[가-힣]{2,4}(?:구|군)/) || [])[0] || "";
  const road = roads.length
    ? (district ? district + " " : "") +
      roads.slice(0, 2).join(" ~ ") +
      (roads.length > 1 ? " 구간" : " 부근")
    : "";
  const range = parseTimeRange(clean);
  const reason = extractTrafficReason(clean);
  return {
    road: road,
    reason: reason,
    startTime: range.start,
    endTime: range.end,
  };
}

function parseTimeRange(text) {
  const korean =
    /((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?)\s*(?:부터|~|∼|～|－|–|-)\s*((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?)(?:까지)?/;
  const colon =
    /((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}[:：]\d{2})\s*(?:부터|~|∼|～|－|–|-)\s*((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}[:：]\d{2})(?:까지)?/;
  let match = text.match(korean) || text.match(colon);
  if (match)
    return { start: normalizeTime(match[1]), end: normalizeTime(match[2]) };
  const single = text.match(
    /((?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?|(?:오전|오후|아침|낮|저녁|밤)?\s*\d{1,2}[:：]\d{2})/,
  );
  return single
    ? { start: normalizeTime(single[1]), end: "" }
    : { start: "", end: "" };
}

function normalizeTime(text) {
  const value = String(text || "").replace(/\s/g, "");
  const match = value.match(
    /(오전|오후|새벽|아침|낮|저녁|밤)?(\d{1,2})(?:시|[:：])(?:(\d{1,2})분?|(\d{2}))?/,
  );
  if (!match) return "";
  let hour = Number(match[2]),
    minute = Number(match[3] || match[4] || 0);
  const period = match[1] || "";
  if (
    (period === "오후" ||
      period === "저녁" ||
      period === "밤" ||
      period === "낮") &&
    hour < 12
  )
    hour += 12;
  if (
    (period === "오전" || period === "새벽" || period === "아침") &&
    hour === 12
  )
    hour = 0;
  if (hour > 23 || minute > 59) return "";
  return ("0" + hour).slice(-2) + ":" + ("0" + minute).slice(-2);
}

function extractTrafficReason(text) {
  if (/마라톤|하프마라톤|대회/.test(text)) return "마라톤 통제";
  if (/집회/.test(text)) return "집회 통제";
  if (/공사|포장/.test(text)) return "공사";
  if (/점검/.test(text)) return "시설 점검";
  if (/사고|추돌|충돌/.test(text)) return "사고";
  if (/우회/.test(text)) return "우회 안내";
  if (/통제/.test(text)) return "교통 통제";
  if (/행사/.test(text)) return "행사 통제";
  return "";
}

function collectAccidentsLegacy() {
  const cfg = getConfig();
  const sources = [
    ["매일신문", cfg["소스URL_매일RSS"], "rss"],
    ["대구일보", cfg["소스URL_대구일보RSS"], "rss"],
    ["브레이크뉴스대구경북", cfg["소스URL_브레이크뉴스RSS"], "rss"],
    ["영남일보", cfg["소스URL_영남"], "html"],
  ];
  let count = 0,
    errors = [];
  const now = nowKst();
  const exposureHours = Math.max(1, Number(cfg["사고노출시간"] || 24));
  const newestAllowedHours = Math.max(1, Number(cfg["RSS최신허용시간"] || 24));
  let allRecords = [];
  const seenArticles = {};
  sources.forEach(function (src) {
    const filter = {
      fetched: 0,
      keyword: 0,
      region: 0,
      date: 0,
      deduped: 0,
      exposed: 0,
    };
    try {
      if (!src[1]) return;
      const text = safeFetch(src[1]).getContentText("UTF-8");
      let items =
        src[2] === "html"
          ? parseHtmlNews(text, src[1], src[0])
          : parseRss(text, src[0]);
      if (src[0] === "브레이크뉴스대구경북") {
        const dated = items
          .filter(function (item) {
            return item.date;
          })
          .sort(function (a, b) {
            return b.date - a.date;
          });
        const newest = dated[0] && dated[0].date;
        const ageHours = newest
          ? (now.getTime() - newest.getTime()) / 3600000
          : Infinity;
        if (!newest || ageHours > newestAllowedHours) {
          const reason = !newest
            ? "RSS 게시일을 찾지 못했습니다"
            : "최신 게시일이 " +
              Math.floor(ageHours) +
              "시간 전으로 설정 기준을 넘었습니다";
          logRun("source", "브레이크뉴스 RSS", items.length, 0, reason);
          COLLECTION_ISSUES.sourceResults.push({
            source: src[0],
            ok: false,
            reason: reason,
          });
          return;
        }
      }
      filter.fetched = items.filter(function (item) {
        return item.title;
      }).length;
      const selected = [];
      const sourceSeen = {};
      items.forEach(function (item) {
        if (!item.title) return;
        let body = String(item.description || "");
        let initialText = item.title + " " + body;
        if (!keywordMatch(initialText, "유형_사고").length) return;
        filter.keyword++;
        const url = absoluteSourceUrl(item.link, src[0]);
        const needsDetail =
          !isDaeguIncidentText(initialText) ||
          !item.date ||
          !extractIncidentLocation(initialText).road ||
          !parseIncidentTime(initialText).start;
        if (needsDetail && canFetchDetail() && url) {
          try {
            const response = safeFetchDetail(url);
            if (response) {
              const detail = extractArticleDetails(
                response.getContentText("UTF-8"),
              );
              if (detail.publishedAt) item.date = detail.publishedAt;
              if (detail.body) body = detail.body;
              item.description = body;
              item.detailFetched = true;
              initialText = item.title + " " + body;
            }
          } catch (e) {
            COLLECTION_ISSUES.detailFetchErrors++;
            logRun("collect", "사고 상세 " + src[0], 0, 0, e.message);
          }
        }
        if (!isDaeguIncidentText(initialText)) return;
        filter.region++;
        if (!item.date || !isRecentPublished(item.date, exposureHours, now))
          return;
        filter.date++;
        selected.push(item);
      });
      selected.sort(function (a, b) {
        return b.date - a.date;
      });
      selected.forEach(function (item) {
        const url = absoluteSourceUrl(item.link, src[0]);
        let body = String(item.description || "");
        let combined = item.title + " " + body;
        let parsed = parseIncidentFacts(combined, item.date, now, "사고");
        if (
          (!parsed.road || !parsed.dailyStart) &&
          !item.detailFetched &&
          canFetchDetail() &&
          url
        ) {
          try {
            const response = safeFetchDetail(url);
            if (response) {
              const detail = extractArticleDetails(
                response.getContentText("UTF-8"),
              );
              if (detail.publishedAt) item.date = detail.publishedAt;
              if (detail.body) body = detail.body;
              combined = item.title + " " + body;
              parsed = parseIncidentFacts(combined, item.date, now, "사고");
            }
          } catch (e) {
            COLLECTION_ISSUES.detailFetchErrors++;
            logRun("collect", "사고 상세 " + src[0], 0, 0, e.message);
          }
        }
        if (!isRecentPublished(item.date, exposureHours, now)) return;
        if (!parsed.road) {
          COLLECTION_ISSUES.missingNewsLocation++;
          return;
        }
        const record = makeAnalysisRecord(combined, {
          title: item.title,
          source: src[0],
          link: url,
          publishedAt: item.date,
          referenceNow: now,
          type: "사고",
        });
        if (record.confidence === "하") return;
        if (!sourceSeen[record.dedupeKey]) {
          sourceSeen[record.dedupeKey] = true;
          filter.deduped++;
          filter.exposed++;
        }
        if (!seenArticles[record.dedupeKey]) {
          seenArticles[record.dedupeKey] = true;
          allRecords.push(record);
        } else {
          allRecords = mergeAnalysisRecords(allRecords.concat([record]));
        }
        const legacyRow = [
          new Date(),
          src[0],
          item.title,
          item.date,
          record.road,
          record.summary,
          url,
          shaKey(record.dedupeKey),
        ];
        appendUnique("news_accident", [legacyRow], 8);
      });
      Object.keys(filter).forEach(function (stage) {
        logRun(
          "accident_filter",
          src[0] + ":" + stage,
          filter[stage],
          filter[stage],
          "",
        );
      });
      COLLECTION_ISSUES.accidentFilters[src[0]] = filter;
      logRun(
        "source",
        "사고 RSS " + src[0],
        filter.fetched,
        filter.exposed,
        "",
      );
      COLLECTION_ISSUES.sourceResults.push({
        source: src[0],
        ok: true,
        count: filter.fetched,
      });
    } catch (e) {
      errors.push(src[0] + ":" + e.message);
      logRun("collect", src[0], 0, 0, e.message);
      COLLECTION_ISSUES.sourceResults.push({
        source: src[0],
        ok: false,
        reason: e.message,
      });
    }
  });
  const mbc = collectMbcAccidentItems(now, exposureHours);
  errors = errors.concat(mbc.errors);
  mbc.records.forEach(function (record) {
    const found = allRecords.some(function (existing) {
      return existing.dedupeKey === record.dedupeKey;
    });
    if (found) allRecords = mergeAnalysisRecords(allRecords.concat([record]));
    else allRecords.push(record);
  });
  const write = upsertAnalysisRecords(allRecords);
  count = allRecords.length;
  const visible = readAnalysisRecords().filter(function (record) {
    return (
      record.type === "사고" &&
      record.confidence !== "하" &&
      isRecentPublished(record.publishedAt, exposureHours, now)
    );
  }).length;
  logRun("accident_filter", "전체:중복 제거", count, write.added, "");
  logRun("accident_filter", "전체:노출", visible, visible, "");
  logRun("collect", "사고뉴스", count, write.added, errors.join(" / "));
  [
    [
      "경북매일 사회",
      cfg["소스URL_경북매일사회"],
      "robots.txt 규칙이 모호해 자동 수집에서 제외했습니다.",
    ],
    [
      "경북매일 경찰",
      cfg["소스URL_경북매일경찰"],
      "robots.txt 규칙이 모호해 자동 수집에서 제외했습니다.",
    ],
    [
      "대구교통포털",
      cfg["소스URL_대구교통포털"],
      "정적 공고 링크 구조를 확인할 수 없어 자동 수집에서 제외했습니다.",
    ],
    [
      "대구시 홈페이지",
      cfg["소스URL_대구시"],
      "도로 공사·통제 공고 목록 구조가 확인되지 않아 제외했습니다.",
    ],
    [
      "대구경찰청 집회 일정",
      "",
      "공개 일정 URL을 확인하지 못해 자동 수집하지 않습니다.",
    ],
  ].forEach(function (source) {
    const reason = source[2];
    logRun("source", source[0], 0, 0, reason);
    COLLECTION_ISSUES.sourceResults.push({
      source: source[0],
      ok: false,
      reason: reason,
      url: source[1],
    });
  });
  return { count: count, error: errors.join(" / ") };
}

function firstTwoSentences(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?。])\s+|(?<=다)\s+/)
    .slice(0, 2)
    .join(" ");
}

function isDaeguIncidentText(text) {
  const source = String(text || "");
  return (
    /대구/.test(source) ||
    keywordMatch(source, "지역").length > 0 ||
    keywordMatch(source, "도로").length > 0
  );
}

function isSpecificIncidentRoad(location) {
  const road = String((location && location.road) || "").trim();
  return (
    !!road &&
    road !== String((location && location.district) || "") + " 일원" &&
    (isLikelyRoadName(road) ||
      /(?:~|→|에서|부터|까지)/.test(road) ||
      /(?:교차로|터널|IC|나들목)/.test(road))
  );
}

function candidateArticleType(text) {
  const source = String(text || "");
  const isNaturalHazard = /낙석|산사태|침수/.test(normalizeKeywordText(source));
  if (isNaturalHazard) {
    if (/통제\s*중|통행\s*제한/.test(source)) return "통제";
    return keywordMatch(source, "유형_사고").length ? "사고" : "";
  }
  const hasControl = keywordMatch(source, "유형_통제").length > 0;
  const hasEventKeyword = keywordMatch(source, "유형_행사").length > 0;
  const hasGatheringKeyword = keywordMatch(source, "유형_집회").length > 0;
  if (hasControl && (hasEventKeyword || hasGatheringKeyword)) {
    if (
      /카퍼레이드|퍼레이드|우승|축제|페스티벌|마라톤|대회|달리기|걷기|자전거|사이클|기념식/.test(
        normalizeKeywordText(source),
      )
    )
      return "행사";
    return hasGatheringKeyword ? "집회" : "행사";
  }
  if (keywordMatch(source, "유형_사고").length) return "사고";
  if (hasEventKeyword || hasGatheringKeyword)
    return classifyIncident(source);
  if (keywordMatch(source, "유형_공사").length) return "공사";
  if (keywordMatch(source, "유형_통제").length) return "통제";
  return "";
}

function articleRejectionReason(item, type, now, exposureHours, horizonDays) {
  const title = String(item.title || "");
  const body = String(item.description || "");
  const opening = firstTwoSentences(body);
  const openingText = title + " " + opening;
  const wholeText = title + " " + body;
  const published = asKstDate(item.date);
  if (type === "사고") {
    if (
      /백신|보관|캠퍼스|학교|대학|산업재해|작업\s*중|폭발|가스|실험|안전사고|낙상|(?:건물|공장|아파트|주택)[^.!?。]{0,20}화재|화재[^.!?。]{0,20}(?:건물|공장|아파트|주택)|(?:건물|공사장|아파트|옥상)[^.!?。]{0,20}추락|추락[^.!?。]{0,20}(?:건물|공사장|아파트|옥상)/i.test(
        openingText,
      )
    )
      return "교통사고 아님";
    if (
      !/차량|승용차|트럭|화물차|버스|오토바이|택시|도로|차로|교차로|고속도로|IC|추돌|충돌|전복/.test(
        wholeText,
      )
    )
      return "교통 맥락 없음";
    if (!isDaeguIncidentText(openingText)) {
      if (/포항|구미|경산|영천|안동|칠곡|김천/.test(title))
        return "대구 아님";
      return "대구 지역 근거 없음";
    }
    if (
      /복구(?:\s*완료)?|재개통|통행\s*재개|정상화|해제|지난|사고\s*이후|재발\s*방지|대책\s*마련|피해\s*복구|발생했던/.test(
        openingText,
      )
    )
      return "복구/과거";
    if (
      /낙석|산사태|침수/.test(wholeText) &&
      !/통제\s*중|통행\s*제한/.test(wholeText)
    )
      return "자연재해 통제 근거 없음";
    if (!published || fmtDate(published) !== fmtDate(now))
      return "게시일이 오늘이 아님";
    if (!isRecentPublished(published, exposureHours, now))
      return "사고노출시간 초과";
    const day = Number(fmtDate(now).substring(8, 10));
    if (
      !new RegExp(
        "(?:오늘|당일|" + day + "\\s*일|현재|현장에|통제\\s*중|발생해|발생하여)",
      ).test(openingText)
    )
      return "현재/오늘 사고 시점 불명";
    const location = extractIncidentLocation(wholeText, false);
    if (!isSpecificIncidentRoad(location) || !location.section)
      return "도로 불명";
    return "";
  }

  if (
    keywordMatch(wholeText, "유형_행사").length ||
    keywordMatch(wholeText, "유형_집회").length ||
    keywordMatch(wholeText, "유형_공사").length ||
    keywordMatch(wholeText, "유형_통제").length
  ) {
    if (!keywordMatch(wholeText, "유형_통제").length)
      return "통제 키워드 없음";
    if (!isDaeguIncidentText(openingText)) return "대구 지역 근거 없음";
    if (
      /복구(?:\s*완료)?|재개통|통행\s*재개|정상화|해제|지난|사고\s*이후|재발\s*방지|대책\s*마련|피해\s*복구|발생했던/.test(
        openingText,
      )
    )
      return "복구/과거";
    const facts = parseIncidentFacts(
      wholeText,
      item.date,
      now,
      type,
      false,
    );
    if (!facts.startDate) return "일정 불명";
    if (facts.endDate && fmtDate(facts.endDate) < fmtDate(now))
      return "지난 일정";
    if (
      (asKstDate(facts.startDate).getTime() - asKstDate(fmtDate(now)).getTime()) /
        86400000 >
      horizonDays
    )
      return "3주 범위 초과";
    const location = extractIncidentLocation(wholeText, false);
    if (!isSpecificIncidentRoad(location) || !location.section)
      return "도로 불명";
    return "";
  }
  return "관련 키워드 없음";
}

function recordAnalysisReject(source, item, reason) {
  if (!reason) return;
  COLLECTION_ISSUES.analysisRejects.push([
    new Date(),
    source || item.source || "",
    String(item.title || ""),
    absoluteSourceUrl(item.link, source || item.source),
    reason,
  ]);
}

function flushAnalysisRejects() {
  const incoming = COLLECTION_ISSUES.analysisRejects || [];
  if (!incoming.length) return 0;
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName("analysis_rejects");
  if (!sheet) {
    sheet = ss.insertSheet("analysis_rejects");
    writeValuesSafe(sheet, 1, 1, [HEADERS.analysis_rejects], "rejects:header");
  }
  if (sheet.getLastRow() === 0)
    writeValuesSafe(sheet, 1, 1, [HEADERS.analysis_rejects], "rejects:header");
  const previous = [];
  if (sheet.getLastRow() > 1) {
    const count = Math.min(300, sheet.getLastRow() - 1);
    const range = safeRange(
      sheet,
      sheet.getLastRow() - count + 1,
      1,
      count,
      HEADERS.analysis_rejects.length,
      "rejects:read",
    );
    if (range) range.getValues().forEach(function (row) { previous.push(row); });
  }
  const retained = previous.concat(incoming).slice(-300);
  const clearRows = Math.max(0, sheet.getLastRow() - 1);
  if (clearRows) {
    const range = safeRange(
      sheet,
      2,
      1,
      clearRows,
      HEADERS.analysis_rejects.length,
      "rejects:clear",
    );
    if (range) range.clearContent();
  }
  if (
    !writeValuesSafe(
      sheet,
      1,
      1,
      [HEADERS.analysis_rejects].concat(retained),
      "rejects:write",
    )
  )
    throw new Error("analysis_rejects 탭에 제외 사유를 저장하지 못했습니다.");
  console.log(
    "[analysis_rejects] 이번 실행 " +
      incoming.length +
      "건, 보관 " +
      retained.length +
      "건",
  );
  incoming.slice(-10).forEach(function (row) {
    console.log("[analysis_rejects:최근] " + JSON.stringify(row));
  });
  return incoming.length;
}

function collectAccidents() {
  const cfg = getConfig();
  const now = nowKst();
  const exposureHours = Math.max(1, Number(cfg["사고노출시간"] || 24));
  const horizonDays = Math.max(1, Number(cfg["주의사항일수"] || 21));
  const sources = [
    ["대구신문 사회 RSS", cfg["소스URL_대구일보RSS"], "rss"],
    ["대구신문 경북 RSS", cfg["소스URL_대구일보RSS경북"], "rss"],
    ["대구신문 전체 RSS", cfg["소스URL_대구일보RSS전체"], "rss"],
    [
      "대구신문 사건사고",
      cfg["소스URL_대구일보"],
      "html",
      3,
    ],
    [
      "대구신문 법조경찰",
      cfg["소스URL_대구일보경찰"],
      "html",
      3,
    ],
    [
      "대구신문 지방자치",
      cfg["소스URL_대구일보지자체"],
      "html",
      3,
    ],
    ["매일신문 RSS", cfg["소스URL_매일RSS"], "rss"],
    ["브레이크뉴스 대구경북 RSS", cfg["소스URL_브레이크뉴스RSS"], "rss"],
    ["영남일보 사회", cfg["소스URL_영남"], "html"],
  ];
  const candidates = [];
  const errors = [];
  let fetched = 0;
  sources.forEach(function (source) {
    const label = source[0];
    const url = source[1];
    if (!url) {
      COLLECTION_ISSUES.sourceResults.push({
        source: label,
        ok: false,
        reason: "config URL 미설정",
      });
      return;
    }
    try {
      const items = [];
      const pageErrors = [];
      const pageCount = Number(source[3]) || 1;
      for (let page = 1; page <= pageCount; page++) {
        const requestUrl =
          source[2] === "html" && pageCount > 1
            ? url +
              (url.indexOf("?") >= 0 ? "&" : "?") +
              "page=" +
              page
            : url;
        try {
          const html = safeFetch(requestUrl).getContentText("UTF-8");
          const pageItems =
            source[2] === "rss"
              ? parseRss(html, label)
              : parseHtmlNews(html, requestUrl, label);
          pageItems.forEach(function (item) { items.push(item); });
        } catch (pageError) {
          pageErrors.push("page " + page + ": " + pageError.message);
        }
      }
      if (pageErrors.length === pageCount)
        throw new Error(pageErrors.join("; "));
      if (pageErrors.length) {
        errors.push(label + ": " + pageErrors.join("; "));
      }
      fetched += items.length;
      if (label === "브레이크뉴스 대구경북 RSS") {
        const dated = items.filter(function (item) { return item.date; });
        const newest = dated.sort(function (a, b) { return b.date - a.date; })[0];
        const age = newest ? (now.getTime() - newest.date.getTime()) / 3600000 : Infinity;
        if (!newest || age > Number(cfg["RSS최신허용시간"] || 24)) {
          const reason = !newest
            ? "RSS 게시일을 찾지 못해 오래된 피드로 제외"
            : "최신 RSS가 " + Math.floor(age) + "시간 전으로 설정 기준을 초과";
          logRun("source", label, items.length, 0, reason);
          COLLECTION_ISSUES.sourceResults.push({
            source: label, ok: false, count: items.length, reason: reason,
          });
          return;
        }
      }
      items.forEach(function (item) {
        item.source = label;
        item.link = absoluteSourceUrl(item.link, label);
        const type = candidateArticleType(item.title + " " + item.description);
        if (!type) return;
        candidates.push({ item: item, source: label, type: type });
      });
      logRun(
        "source",
        label,
        items.length,
        items.length,
        pageErrors.join("; "),
      );
      COLLECTION_ISSUES.sourceResults.push({
        source: label,
        ok: !pageErrors.length,
        count: items.length,
        reason: pageErrors.join("; "),
      });
    } catch (e) {
      errors.push(label + ": " + e.message);
      logRun("source", label, 0, 0, e.message);
      COLLECTION_ISSUES.sourceResults.push({
        source: label, ok: false, reason: e.message,
      });
    }
  });

  const mbcBase = cfg["소스URL_대구MBC"];
  if (mbcBase) {
    let mbcCount = 0;
    let mbcFailed = false;
    for (let page = 1; page <= 3; page++) {
      const url = mbcBase.replace(/\/+$/, "") + "/" + page;
      try {
        const items = parseMbcList(safeFetch(url).getContentText("UTF-8"), url);
        mbcCount += items.length;
        fetched += items.length;
        items.forEach(function (item) {
          item.source = "대구MBC";
          const type = candidateArticleType(item.title + " " + item.description);
          if (type) candidates.push({ item: item, source: "대구MBC", type: type });
        });
      } catch (e) {
        mbcFailed = true;
        errors.push("대구MBC " + page + ": " + e.message);
        logRun("source", "대구MBC 목록 " + page, 0, 0, e.message);
      }
      [
        ["경북매일 사회", cfg["소스URL_경북매일사회"]],
        ["경북매일 경찰", cfg["소스URL_경북매일경찰"]],
      ].forEach(function (source) {
        const reason =
          "robots.txt에 User-agent: * Disallow: / 규칙이 있어 요청하지 않았습니다.";
        logRun("source", source[0], 0, 0, reason);
        COLLECTION_ISSUES.sourceResults.push({
          source: source[0],
          ok: false,
          skipped: true,
          url: source[1],
          reason: reason,
        });
      });
    }
    COLLECTION_ISSUES.sourceResults.push({
      source: "대구MBC",
      ok: !mbcFailed,
      count: mbcCount,
      reason: mbcFailed ? "일부 목록 페이지 접속 실패" : "",
    });
  }

  const seenLinks = {};
  const uniqueCandidates = candidates.filter(function (candidate) {
    const link = candidate.item.link;
    if (!link || seenLinks[link]) return false;
    seenLinks[link] = true;
    return true;
  });
  uniqueCandidates.sort(function (a, b) {
    const priority = function (candidate) {
      const text = candidate.item.title + " " + candidate.item.description;
      if (/카퍼레이드|퍼레이드/.test(text) && keywordMatch(text, "유형_통제").length)
        return 0;
      if (candidate.type === "행사" || candidate.type === "집회") return 1;
      return candidate.type === "사고" ? 2 : 3;
    };
    return priority(a) - priority(b);
  });

  const accepted = [];
  const legacyRows = [];
  const filter = {
    fetched: fetched,
    daegu: 0,
    trafficAccident: 0,
    roadKnown: 0,
    current: 0,
    deduped: 0,
    exposed: 0,
  };
  uniqueCandidates.forEach(function (candidate) {
    const item = candidate.item;
    const source = candidate.source;
    let text = item.title + " " + String(item.description || "");
    let location = extractIncidentLocation(text, false);
    let facts = parseIncidentFacts(text, item.date, now, candidate.type, false);
    const needDetail =
      !item.date ||
      !isDaeguIncidentText(firstTwoSentences(text)) ||
      !isSpecificIncidentRoad(location) ||
      (candidate.type === "사고" && !parseIncidentTime(text).start) ||
      (candidate.type !== "사고" &&
        !keywordMatch(text, "유형_통제").length);
    if (needDetail && canFetchDetail() && item.link) {
      try {
        const response = safeFetchDetail(item.link);
        if (response) {
          const detail = extractArticleDetails(response.getContentText("UTF-8"));
          if (detail.publishedAt) item.date = detail.publishedAt;
          if (detail.body) item.description = detail.body;
          text = item.title + " " + String(item.description || "");
          location = extractIncidentLocation(text, false);
          facts = parseIncidentFacts(text, item.date, now, candidate.type, false);
        }
      } catch (e) {
        COLLECTION_ISSUES.detailFetchErrors++;
        logRun("collect", "기사 상세 " + source, 0, 0, e.message);
      }
    }
    const reason = articleRejectionReason(
      item,
      candidate.type,
      now,
      exposureHours,
      horizonDays,
    );
    const openingText =
      String(item.title || "") + " " + firstTwoSentences(item.description);
    if (isDaeguIncidentText(openingText)) filter.daegu++;
    if (candidate.type === "사고") {
      if (
        /차량|승용차|트럭|화물차|버스|오토바이|택시|도로|차로|교차로|고속도로|IC|추돌|충돌|전복/.test(
          text,
        )
      )
        filter.trafficAccident++;
      if (isSpecificIncidentRoad(location)) filter.roadKnown++;
      if (
        item.date &&
        fmtDate(item.date) === fmtDate(now) &&
        !/복구(?:\s*완료)?|재개통|통행\s*재개|정상화|해제|지난|사고\s*이후|재발\s*방지|대책\s*마련|피해\s*복구|발생했던/.test(
          openingText,
        )
      )
        filter.current++;
    }
    if (reason) {
      recordAnalysisReject(source, item, reason);
      return;
    }
    if (!isSpecificIncidentRoad(location))
      location = extractIncidentLocation(text, false);
    if (!isSpecificIncidentRoad(location)) {
      recordAnalysisReject(source, item, "도로 불명");
      return;
    }
    const record = makeAnalysisRecord(text, {
      title: item.title,
      source: source,
      link: item.link,
      publishedAt: item.date,
      referenceNow: now,
      type: candidate.type,
      learnRoads: false,
    });
    record.type = candidate.type;
    record.road = location.road;
    record.section = location.section;
    record.status = analysisStatusAt(record, now);
    if (candidate.type === "사고" && record.confidence === "하") {
      recordAnalysisReject(source, item, "필수 사고 정보 부족");
      return;
    }
    if (candidate.type !== "사고") record.confidence = "상";
    record.summary = buildAnalysisSummary(
      record.type,
      { road: record.road, section: record.section, evidence: text },
      {
        startDate: record.startDateTime
          ? asKstDate(record.startDateTime)
          : record.dailyDate
            ? asKstDate(record.dailyDate)
            : null,
        endDate: record.endDateTime
          ? asKstDate(record.endDateTime)
          : record.endDate
            ? asKstDate(record.endDate)
            : null,
      },
      {
        start: record.dailyStart,
        end: record.dailyEnd,
        label: record.timeLabel,
        allDay: record.allDay,
      },
      record.impact,
    );
    record.evidence = extractEvidence(text, candidate.type).substring(0, 240);
    learnRoadKeywords(text, "분석");
    accepted.push(record);
    filter.deduped++;
    if (record.type === "사고") {
      legacyRows.push([
        new Date(),
        source,
        item.title,
        item.date || "",
        record.road,
        record.summary,
        item.link,
        shaKey(record.dedupeKey),
      ]);
    }
  });
  COLLECTION_ISSUES.accidentFilters["전체"] = filter;

  const official = collectOutbreak();
  accepted.push.apply(accepted, official.records);
  const merged = mergeAnalysisRecords(accepted);
  filter.deduped = merged.length;
  filter.exposed = merged.length;
  const saved = upsertAnalysisRecords(merged);
  if (legacyRows.length) appendUnique("news_accident", legacyRows, 8);
  [
    ["수집", filter.fetched],
    ["대구", filter.daegu],
    ["교통사고", filter.trafficAccident],
    ["도로명 있음", filter.roadKnown],
    ["현재", filter.current],
    ["중복 제거", filter.deduped],
    ["노출", filter.exposed],
  ].forEach(function (stage) {
    logRun("accident_filter", "전체:" + stage[0], stage[1], stage[1], "");
  });
  flushAnalysisRejects();
  logRun(
    "collect",
    "뉴스·돌발 분석",
    fetched + uniqueCandidates.length + official.count,
    saved.added,
    errors.join(" / "),
  );
  return {
    count: merged.length,
    error: errors.join(" / "),
    filter: filter,
    sources: COLLECTION_ISSUES.sourceResults,
    rejects: COLLECTION_ISSUES.analysisRejects.length,
  };
}

function isRecentPublished(value, hours, referenceNow) {
  const date = asKstDate(value);
  const now = asKstDate(referenceNow) || nowKst();
  if (!date) return false;
  const age = (now.getTime() - date.getTime()) / 3600000;
  return age <= hours && age >= -0.08;
}

function isCurrentAccidentRecord(record, referenceNow, hours) {
  const now = asKstDate(referenceNow) || nowKst();
  const published = asKstDate(record && record.publishedAt);
  const evidence = String(
    (record && record.title ? record.title + " " : "") +
      ((record && record.evidence) || ""),
  );
  return (
    !!published &&
    fmtDate(published) === fmtDate(now) &&
    isRecentPublished(published, hours, now) &&
    isSpecificIncidentRoad({ road: record && record.road }) &&
    !/복구(?:\s*완료)?|재개통|통행\s*재개|정상화|해제|지난|사고\s*이후|재발\s*방지|대책\s*마련|피해\s*복구|발생했던/.test(
      evidence,
    )
  );
}

function parseMbcList(html, pageUrl) {
  const items = [],
    seen = {};
  const linkRe =
    /<a\b[^>]*href=["']([^"']*\/NewsArticle\/\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkRe.exec(html)) !== null) {
    const link = resolveUrl(match[1], pageUrl);
    if (seen[link]) continue;
    seen[link] = true;
    const inner = match[2];
    const text = articleText(inner);
    const heading = (inner.match(
      /<(?:h[1-6]|strong)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|strong)>/i,
    ) || [])[1];
    const classHeading = (inner.match(
      /<[^>]+class=["'][^"']*(?:title|subject|headline)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    ) || [])[1];
    const title = stripTags(heading || classHeading || "");
    const dateText =
      (text.match(/20\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일/) || [])[0] || "";
    const published = parseDateLoose(dateText);
    const description = title
      ? text.replace(title, "").replace(dateText, "").trim()
      : text;
    const fallbackTitle =
      title || text.substring(0, Math.min(text.length, 100));
    if (!fallbackTitle || fallbackTitle.length < 5) continue;
    items.push({
      title: fallbackTitle,
      link: link,
      date: published,
      description: description,
      source: "대구MBC",
    });
  }
  return items;
}

function extractArticleDetails(html) {
  const source = String(html || "");
  let publishedAt = null,
    body = "";
  const ld = source.match(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (ld) {
    try {
      const data = JSON.parse(ld[1]);
      if (data.datePublished) publishedAt = asKstDate(data.datePublished);
      body = String(data.articleBody || "");
    } catch (e) {
      console.warn("[article] JSON-LD parse failed: " + e.message);
    }
  }
  if (!publishedAt) {
    const meta = source.match(
      /<meta[^>]+(?:property|name)=["'](?:article:published_time|datePublished)["'][^>]+content=["']([^"']+)/i,
    );
    if (meta) publishedAt = asKstDate(meta[1]);
  }
  if (!body) {
    const paragraphs =
      source.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || [];
    body = paragraphs.length
      ? paragraphs.map(articleText).filter(Boolean).join("\n")
      : articleText(source);
  }
  return { publishedAt: publishedAt, body: body };
}

function collectMbcAccidentItems(now, exposureHours) {
  const cfg = getConfig(),
    base = cfg["소스URL_대구MBC"];
  const items = [],
    errors = [],
    records = [],
    pageCounts = [];
  if (!base) return { records: records, errors: ["대구MBC URL 미설정"] };
  for (let page = 1; page <= 3; page++) {
    const url = base.replace(/\/+$/, "") + "/" + page;
    try {
      const html = safeFetch(url).getContentText("UTF-8");
      const found = parseMbcList(html, url);
      pageCounts.push(found.length);
      found.forEach(function (item) {
        items.push(item);
      });
      logRun("source", "대구MBC 목록 " + page, found.length, found.length, "");
    } catch (e) {
      errors.push("대구MBC " + page + ":" + e.message);
      logRun("collect", "대구MBC 목록 " + page, 0, 0, e.message);
    }
  }
  let keywordCount = 0,
    regionCount = 0,
    dateCount = 0,
    dedupCount = 0,
    exposedCount = 0;
  const unique = {};
  items.forEach(function (item) {
    let text = item.title + " " + item.description;
    if (!keywordMatch(text, "유형_사고").length) return;
    keywordCount++;
    if (!isDaeguIncidentText(text)) return;
    regionCount++;
    if (!item.date || !isRecentPublished(item.date, exposureHours, now)) return;
    dateCount++;
    if (
      (!extractIncidentLocation(text).road || !parseIncidentTime(text).start) &&
      canFetchDetail()
    ) {
      try {
        const detail = safeFetchDetail(item.link);
        if (detail) {
          const parsed = extractArticleDetails(detail.getContentText("UTF-8"));
          item.description = parsed.body || item.description;
          item.date = parsed.publishedAt || item.date;
          text = item.title + " " + item.description;
        }
      } catch (e) {
        COLLECTION_ISSUES.detailFetchErrors++;
        logRun("collect", "대구MBC 기사 상세", 0, 0, e.message);
      }
    }
    const record = makeAnalysisRecord(text, {
      title: item.title,
      source: item.source,
      link: item.link,
      publishedAt: item.date,
      referenceNow: now,
      type: "사고",
    });
    if (record.confidence === "하") return;
    if (unique[record.dedupeKey]) {
      const index = records.findIndex(function (existing) {
        return existing.dedupeKey === record.dedupeKey;
      });
      records[index] = mergeAnalysisRecords([records[index], record])[0];
    } else {
      unique[record.dedupeKey] = true;
      records.push(record);
    }
    dedupCount = records.length;
    exposedCount = records.length;
  });
  [
    ["수집", items.length],
    ["키워드 통과", keywordCount],
    ["대구 지역 통과", regionCount],
    ["날짜 통과", dateCount],
    ["중복 제거", dedupCount],
    ["노출", exposedCount],
  ].forEach(function (pair) {
    logRun("accident_filter", "대구MBC:" + pair[0], pair[1], pair[1], "");
  });
  COLLECTION_ISSUES.accidentFilters["대구MBC"] = {
    fetched: items.length,
    keyword: keywordCount,
    region: regionCount,
    date: dateCount,
    deduped: dedupCount,
    exposed: exposedCount,
  };
  COLLECTION_ISSUES.sourceResults.push({
    source: "대구MBC",
    ok: pageCounts.length > 0,
    count: items.length,
    reason: pageCounts.length ? "" : "목록 페이지 접속 실패",
  });
  return { records: records, errors: errors };
}

function parseRss(xml, source) {
  const items = [];
  const itemRe = /<item[\s\S]*?<\/item>/gi,
    matches = xml.match(itemRe) || [];
  matches.forEach(function (block) {
    const title = stripTags(
      (
        (block.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""
      ).replace(/<!\[CDATA\[|\]\]>/g, ""),
    );
    const link = (
      (block.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || ""
    ).trim();
    const pub = (block.match(
      /<(?:pubDate|dc:date)[^>]*>([\s\S]*?)<\/(?:pubDate|dc:date)>/i,
    ) || [])[1];
    const description = (
      (block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || [])[1] ||
      ""
    ).replace(/<!\[CDATA\[|\]\]>/g, "");
    const date = pub ? asKstDate(pub.replace(/&.*$/, "").trim()) : null;
    items.push({
      title: title,
      link: absoluteSourceUrl(link, source),
      date: date,
      description: articleText(description),
    });
  });
  return items;
}

function extractLocationFacts(text) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  const roadMatches =
    clean.match(/[가-힣A-Za-z0-9·]{2,}(?:고속도로|대로|로|길|교차로|터널)/g) ||
    [];
  const road =
    roadMatches.find(function (name) {
      return !/^(?:매일신문|영남일보|대구일보|교통|교통정보|통제|안내|관련|발생|구간|사고|공사)/.test(
        name,
      );
    }) || "";
  const district =
    (clean.match(/대구(?:광역)?시|[가-힣]{2,4}(?:구|군)/) || [])[0] || "";
  if (road) return (district ? district + " " : "") + road + " 부근";
  if (district) return district + " 지역";
  return "";
}

function extractNewsLocation(title, link, source) {
  let location = extractLocationFacts(title);
  if (location) return location;
  const url = absoluteSourceUrl(link, source);
  if (url && FETCH_CALLS < 14) {
    try {
      const html = safeFetch(url).getContentText("UTF-8");
      location = extractLocationFacts(articleText(html));
    } catch (e) {
      COLLECTION_ISSUES.detailFetchErrors =
        (COLLECTION_ISSUES.detailFetchErrors || 0) + 1;
    }
  }
  return location;
}

function parseHtmlNews(html, base, source) {
  const items = [],
    seen = {};
  const re = /<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null && items.length < 40) {
    const title = stripTags(m[2]);
    if (title.length < 8) continue;
    const link = resolveUrl(m[1], base);
    if (seen[link]) continue;
    seen[link] = true;
    const context = html.substring(
      Math.max(0, m.index - 260),
      Math.min(html.length, re.lastIndex + 500),
    );
    const dateText =
      (context.match(
        /(?:20\d{2}\s*[-/.년]\s*\d{1,2}\s*[-/.월]\s*\d{1,2}\s*일?|\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})/,
      ) || [])[0] || "";
    const date = parseDateLoose(dateText);
    items.push({
      title: title,
      link: link,
      date: date,
      description: articleText(context).substring(0, 800),
      source: source,
    });
  }
  return items;
}

function collectEvents() {
  const cfg = getConfig();
  let count = 0,
    errors = [],
    records = [];
  try {
    const url = cfg["소스URL_러닝위키"];
    if (url) {
      const html = safeFetch(url).getContentText("UTF-8");
      const rows = [];
      const re = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
        matches = [];
      let m;
      while ((m = re.exec(html)) !== null && matches.length < 15) {
        const title = stripTags(m[2]);
        if (/마라톤|런|레이스|대회/.test(title) && /\d{4}/.test(title))
          matches.push({ title: title, link: resolveUrl(m[1], url) });
      }
      matches.forEach(function (item) {
        try {
          const response = safeFetchDetail(item.link);
          if (!response) return;
          const detail = extractArticleDetails(
            response.getContentText("UTF-8"),
          );
          const body = detail.body || "";
          const text = item.title + " " + body;
          const record = makeAnalysisRecord(text, {
            title: item.title,
            source: "러닝위키",
            link: item.link,
            publishedAt: detail.publishedAt,
            referenceNow: nowKst(),
            type: "행사",
          });
          records.push(record);
          if (!record.dailyDate || record.status === "종료") return;
          const date = asKstDate(record.dailyDate);
          rows.push([
            new Date(),
            "러닝위키",
            "마라톤",
            item.title,
            date,
            record.timeLabel || "",
            [record.road, record.section].filter(Boolean).join(" "),
            item.link,
            shaKey(record.dedupeKey),
          ]);
        } catch (e) {
          errors.push(item.title + ": " + e.message);
          logRun(
            "collect",
            "러닝위키 상세",
            0,
            0,
            item.title + ": " + e.message,
          );
        }
      });
      count = appendUnique("events_caution", rows, 9);
      logRun("source", "러닝위키", matches.length, count, "");
      COLLECTION_ISSUES.sourceResults.push({
        source: "러닝위키",
        ok: true,
        count: matches.length,
      });
    }
  } catch (e) {
    errors.push("러닝위키:" + e.message);
    logRun("collect", "러닝위키", 0, 0, e.message);
    COLLECTION_ISSUES.sourceResults.push({
      source: "러닝위키",
      ok: false,
      reason: e.message,
    });
  }
  const saved = upsertAnalysisRecords(records);
  logRun("collect", "행사", count, count, errors.join(" / "));
  return {
    count: count,
    analysisAdded: saved.added,
    error: errors.join(" / "),
  };
}

function collectLaws() {
  const cfg = getConfig();
  const url = cfg["소스URL_법령"];
  if (!url) {
    logRun("collect", "법령", 0, 0, "소스URL_법령 미설정");
    return { count: 0, error: "URL 미설정" };
  }
  let count = 0,
    error = "";
  try {
    const html = safeFetch(url).getContentText("UTF-8");
    const targetNames = [
      "도로교통법",
      "도로법",
      "자동차관리법",
      "교통안전법",
      "도시교통정비촉진법",
      "자율주행",
    ];
    const rows = [];
    const linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = linkRe.exec(html)) !== null && rows.length < 50) {
      const name = stripTags(m[2]);
      if (
        !targetNames.some(function (k) {
          return name.indexOf(k) >= 0;
        })
      )
        continue;
      const context = html.substring(
        Math.max(0, m.index - 1000),
        Math.min(html.length, m.index + 3000),
      );
      const pubMatch = context.match(/20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}/g) || [];
      const noMatch = context.match(/제\s*\d+(?:-\d+)?호/);
      const pub = parseDateLoose(pubMatch[0]);
      const impl = parseDateLoose(pubMatch.length > 1 ? pubMatch[1] : null);
      if (!pub) continue;
      const months = +cfg["법령시행후추가개월"] || 6;
      const end =
        impl && impl > pub
          ? new Date(
              impl.getFullYear(),
              impl.getMonth() + months,
              impl.getDate(),
            )
          : new Date(pub.getFullYear() + 1, pub.getMonth(), pub.getDate());
      rows.push([
        new Date(),
        name,
        "",
        name.indexOf("개정") >= 0 ? "일부개정" : "제정",
        noMatch ? noMatch[0].replace(/\s/g, "") : "",
        pub,
        impl || "",
        end,
        resolveUrl(m[1], url),
        shaKey((noMatch ? noMatch[0] : name) + "|" + fmtDate(impl || pub)),
      ]);
    }
    count = appendUnique("law_changes", rows, 10);
  } catch (e) {
    error = e.message;
    logRun("collect", "법령", 0, 0, error);
  }
  logRun("collect", "법령", count, count, error);
  return { count: count, error: error };
}

function collectAll() {
  const live = runCollect();
  const daily = runDaily();
  return { live: live, daily: daily };
}

function runDaily() {
  const started = Date.now();
  FETCH_CALLS = 0;
  DETAIL_FETCHES = 0;
  LAST_FETCH_AT = 0;
  LAST_FETCH_BY_HOST = {};
  const before = FETCH_CALLS;
  let events = { count: 0, error: "" },
    laws = { count: 0, error: "" };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000))
    throw new Error(
      "다른 수집 작업이 실행 중입니다. 잠시 뒤 다시 시도해 주세요.",
    );
  try {
    try {
      events = collectEvents();
    } catch (e) {
      events = { count: 0, error: e.message };
      logRun("collect", "행사 소스 오류", 0, 0, e.message);
    }
    try {
      laws = collectLaws();
    } catch (e) {
      laws = { count: 0, error: e.message };
      logRun("collect", "법령 소스 오류", 0, 0, e.message);
    }
    saveConfigValue("최종갱신시각", fmtDateTime(new Date()));
    try {
      refreshMainDataCache();
    } catch (e) {
      logRun("cache", "runDaily", 0, 0, e.message);
    }
    return { events: events, laws: laws };
  } catch (e) {
    logRun("collect", "runDaily", 0, 0, e.message);
    throw e;
  } finally {
    lock.releaseLock();
    recordQuotaMetric(
      "runDaily",
      started,
      FETCH_CALLS - before,
      "events=" + events.count + "; laws=" + laws.count,
    );
  }
}

function resetCollectionIssues() {
  COLLECTION_ISSUES = {
    excludedNoRoad: 0,
    excludedIrrelevant: 0,
    missingTime: 0,
    missingNewsLocation: 0,
    detailFetchErrors: 0,
    accidentFilters: {},
    sourceResults: [],
    analysisRejects: [],
  };
}

function saveConfigValue(key, value) {
  const sh = SpreadsheetApp.getActive().getSheetByName("config");
  if (!sh) throw new Error("config 시트가 없습니다");
  if (sh.getLastRow() > 1) {
    const range = safeRange(
      sh,
      2,
      1,
      sh.getLastRow() - 1,
      2,
      "saveConfigValue:read",
    );
    const rows = range ? range.getValues() : [];
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === key) {
        writeValueSafe(sh, i + 2, 2, value, "saveConfigValue:" + key);
        CONFIG_CACHE = null;
        return;
      }
    }
  }
  sh.appendRow([key, value]);
  CONFIG_CACHE = null;
}

function recordQuotaMetric(job, startedAt, fetchCalls, details) {
  const seconds = Math.round((Date.now() - startedAt) / 1000);
  logRun("quota_metrics", job, seconds, fetchCalls, details || "");
}

function runCollectWork() {
  const started = Date.now();
  FETCH_CALLS = 0;
  DETAIL_FETCHES = 0;
  LAST_FETCH_AT = 0;
  LAST_FETCH_BY_HOST = {};
  resetCollectionIssues();
  let traffic = { count: 0, error: "" },
    news = { count: 0, error: "" };
  try {
    try {
      traffic = collectTraffic();
    } catch (e) {
      traffic = { count: 0, error: e.message };
      logRun("collect", "교통 소스 오류", 0, 0, e.message);
    }
    try {
      news = collectAccidents();
    } catch (e) {
      news = { count: 0, error: e.message };
      logRun("collect", "사고 소스 오류", 0, 0, e.message);
    }
    const updated = fmtDateTime(new Date());
    saveConfigValue("최종갱신시각", updated);
    const data = buildMainDataFromSheets();
    data.collected = updated;
    try {
      CacheService.getScriptCache().put(
        mainDataCacheKey(nowKst()),
        JSON.stringify(data),
        1800,
      );
    } catch (e) {
      console.warn("[runCollect] 캐시 저장 실패: " + e.message);
    }
    const preview = data.trafficMessages.slice(0, 10);
    preview.forEach(function (item, index) {
      console.log("[메일 미리보기 " + (index + 1) + "] " + item.text);
      logRun("preview", "traffic", 1, 1, item.text);
    });
    if (!preview.length)
      console.log("[메일 미리보기] 확인 가능한 도로 통제 문장이 없습니다");
    const result = {
      trafficCount: traffic.count,
      newsCount: news.count,
      preview: preview.map(function (item) {
        return item.text;
      }),
      excludedNoRoad: COLLECTION_ISSUES.excludedNoRoad,
      excludedIrrelevant: COLLECTION_ISSUES.excludedIrrelevant,
      missingTime: COLLECTION_ISSUES.missingTime,
      missingNewsLocation: COLLECTION_ISSUES.missingNewsLocation,
      accidentFilters: COLLECTION_ISSUES.accidentFilters,
      analysisRejects: COLLECTION_ISSUES.analysisRejects.length,
      sources: COLLECTION_ISSUES.sourceResults,
      fetchCalls: FETCH_CALLS,
      fetchCeiling: MAX_SOURCE_FETCHES,
      durationSec: Math.round((Date.now() - started) / 1000),
    };
    console.log("[runCollect] " + JSON.stringify(result));
    return result;
  } catch (e) {
    logRun("collect", "runCollect", traffic.count + news.count, 0, e.message);
    throw e;
  } finally {
    const detail =
      "excludedNoRoad=" +
      COLLECTION_ISSUES.excludedNoRoad +
      "; excludedIrrelevant=" +
      COLLECTION_ISSUES.excludedIrrelevant +
      "; missingTime=" +
      COLLECTION_ISSUES.missingTime +
      "; missingNewsLocation=" +
      COLLECTION_ISSUES.missingNewsLocation +
      "; detailFetchErrors=" +
      COLLECTION_ISSUES.detailFetchErrors;
    recordQuotaMetric("runCollect", started, FETCH_CALLS, detail);
  }
}

function runCollect() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000))
    throw new Error(
      "다른 수집 작업이 실행 중입니다. 잠시 뒤 다시 시도해 주세요.",
    );
  try {
    return runCollectWork();
  } finally {
    lock.releaseLock();
  }
}

function installCollectTrigger() {
  const interval = Number(getConfig()["수집주기분"] || 30);
  if ([15, 30].indexOf(interval) < 0)
    throw new Error("수집주기분은 15 또는 30만 설정할 수 있습니다.");
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === "runCollect")
      ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger("runCollect")
    .timeBased()
    .everyMinutes(interval)
    .create();
  logRun("trigger", "runCollect", interval, 1, "");
  return "runCollect 트리거를 " + interval + "분마다 실행하도록 등록했습니다.";
}

function parseKstDateTime(value) {
  const match = String(value || "").match(
    /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/,
  );
  return match
    ? new Date(
        match[1] +
          "-" +
          match[2] +
          "-" +
          match[3] +
          "T" +
          match[4] +
          ":" +
          match[5] +
          ":00+09:00",
      )
    : null;
}

function isCollectionStale(now) {
  const cfg = getConfig();
  const last = parseKstDateTime(cfg["최종갱신시각"]);
  const interval = Number(cfg["수집주기분"] || 30);
  return !last || now.getTime() - last.getTime() >= interval * 60000;
}

function getQuotaReport() {
  const sh = SpreadsheetApp.getActive().getSheetByName("run_log");
  if (!sh || sh.getLastRow() < 2)
    return "run_log에 수집 측정값이 없습니다. runCollect()를 실행해 주세요.";
  const firstRow = Math.max(2, sh.getLastRow() - 999);
  const range = safeRange(
    sh,
    firstRow,
    1,
    sh.getLastRow() - firstRow + 1,
    6,
    "getQuotaReport",
  );
  if (!range) return "run_log 범위를 읽지 못했습니다.";
  const rows = range.getValues();
  const metrics = { runCollect: [], runHourly: [], runDaily: [] };
  rows.forEach(function (row) {
    if (row[1] === "quota_metrics" && metrics[row[2]]) {
      metrics[row[2]].push({
        seconds: Number(row[3]) || 0,
        fetch: Number(row[4]) || 0,
      });
    }
  });
  if (!metrics.runCollect.length)
    return "runCollect 측정값이 없습니다. runCollect()를 실행해 주세요.";
  function average(items, key) {
    return (
      items.reduce(function (sum, item) {
        return sum + item[key];
      }, 0) / items.length
    );
  }
  const interval = Number(getConfig()["수집주기분"] || 30);
  const collectRuns = Math.ceil(1440 / interval);
  const estimatedFetch = Math.ceil(
    average(metrics.runCollect, "fetch") * collectRuns +
      (metrics.runHourly.length
        ? average(metrics.runHourly, "fetch") * 24
        : 0) +
      (metrics.runDaily.length ? average(metrics.runDaily, "fetch") : 0),
  );
  const estimatedSeconds = Math.ceil(
    average(metrics.runCollect, "seconds") * collectRuns +
      (metrics.runHourly.length
        ? average(metrics.runHourly, "seconds") * 24
        : 0) +
      (metrics.runDaily.length ? average(metrics.runDaily, "seconds") : 0),
  );
  const consumerRuntime = 90 * 60,
    workspaceRuntime = 6 * 60 * 60;
  const consumerFetch = 20000,
    workspaceFetch = 100000;
  const warning =
    estimatedSeconds > consumerRuntime || estimatedFetch > consumerFetch;
  const report =
    "수집주기=" +
    interval +
    "분; runCollect 예상=" +
    collectRuns +
    "회/일" +
    "; 실측 표본(runCollect/runHourly/runDaily)=" +
    metrics.runCollect.length +
    "/" +
    metrics.runHourly.length +
    "/" +
    metrics.runDaily.length +
    "; 예상 UrlFetch=" +
    estimatedFetch +
    "/일 (개인 계정 한도 " +
    consumerFetch +
    ", Workspace " +
    workspaceFetch +
    ")" +
    "; 예상 트리거 실행시간=" +
    estimatedSeconds +
    "초/일 (개인 계정 한도 " +
    consumerRuntime +
    "초, Workspace " +
    workspaceRuntime +
    "초)" +
    (warning
      ? "; 개인 계정 기준 한도 초과 예상—주기를 늘리세요."
      : "; 개인 계정 기준 예상 한도 이내.") +
    (metrics.runHourly.length && metrics.runDaily.length
      ? ""
      : " 미실측 작업은 계산에서 빠져 있어 하한 추정입니다.");
  logRun(
    "quota_report",
    "getQuotaReport",
    estimatedSeconds,
    estimatedFetch,
    report,
  );
  return report;
}

function isHoliday(date) {
  const cfg = getConfig();
  const dayText = fmtDate(date);
  if (!dayText) return false;
  const start = asKstDate(dayText);
  const end = new Date(start.getTime() + 86400000);
  try {
    if (cfg["공휴일캘린더ID"]) {
      const cal = CalendarApp.getCalendarById(cfg["공휴일캘린더ID"]);
      if (cal && cal.getEvents(start, end).length) return true;
    }
  } catch (e) {
    logRun("holiday", "캘린더조회", 0, 0, e.message);
  }
  const sh = SpreadsheetApp.getActive().getSheetByName("holidays");
  if (sh && sh.getLastRow() > 1) {
    const range = safeRange(sh, 2, 1, sh.getLastRow() - 1, 1, "isHoliday");
    const rows = range ? range.getValues() : [];
    for (let i = 0; i < rows.length; i++)
      if (rows[i][0] && fmtDate(rows[i][0]) === fmtDate(start)) return true;
  }
  return false;
}

function koreanDay(date) {
  const parts = fmtDate(date).split("-");
  return ["일", "월", "화", "수", "목", "금", "토"][
    new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2])).getUTCDay()
  ];
}
function splitDays(s) {
  return String(s || "")
    .split(",")
    .map(function (x) {
      return x.trim();
    })
    .filter(Boolean);
}

function getRecipientPlan(now) {
  const cfg = getConfig();
  const recipients = [];
  const holiday = isHoliday(now);
  const day = koreanDay(now);
  const hour = Number(fmtDateTime(now).substring(11, 13));
  const isWeekend = day === "토" || day === "일";
  const ownerDays = splitDays(cfg["본인발송요일"]);
  const ownerCanSend =
    (!holiday && !isWeekend) || cfg["본인공휴일발송"] === "Y";
  if (ownerDays.indexOf(day) >= 0 && ownerCanSend) {
    if (+cfg["본인출근발송시"] === hour)
      recipients.push({ email: cfg["본인이메일"], kind: "출근", self: true });
    if (+cfg["본인퇴근발송시"] === hour)
      recipients.push({ email: cfg["본인이메일"], kind: "퇴근", self: true });
  }
  getSubscriberEntries().forEach(function (entry) {
    if (entry.status !== "활성" || !entry.email) return;
    if ((holiday || isWeekend) && entry.weekendHoliday !== "Y") return;
    if (splitDays(entry.workDays).indexOf(day) < 0) return;
    if (entry.inHour === hour)
      recipients.push({ email: entry.email, kind: "출근", self: false });
    if (entry.outHour === hour)
      recipients.push({ email: entry.email, kind: "퇴근", self: false });
  });
  return recipients;
}

function alreadySent(email, kind, date, hour) {
  const sh = SpreadsheetApp.getActive().getSheetByName("mail_log");
  if (!sh || sh.getLastRow() < 2) return false;
  const prefix = fmtDate(date);
  const range = safeRange(sh, 2, 1, sh.getLastRow() - 1, 6, "alreadySent");
  if (!range) return false;
  const rows = range.getValues();
  for (let i = 0; i < rows.length; i++) {
    if (
      fmtDate(rows[i][0]) === prefix &&
      rows[i][1] === kind &&
      rows[i][2] == email &&
      Number(fmtDateTime(rows[i][0]).substring(11, 13)) === hour
    )
      return true;
  }
  return false;
}

function runHourly() {
  const started = Date.now();
  FETCH_CALLS = 0;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    recordQuotaMetric("runHourly", started, FETCH_CALLS, "lock=busy");
    return;
  }
  try {
    let now = nowKst();
    let plans = getRecipientPlan(now);
    if (!plans.length) {
      const prev = new Date(now.getTime() - 60 * 60 * 1000);
      plans = getRecipientPlan(prev).filter(function (p) {
        return !alreadySent(p.email, p.kind, prev, prev.getHours());
      });
      now = plans.length ? prev : now;
    }
    if (!plans.length) return;
    if (isCollectionStale(now)) {
      try {
        runCollectWork();
      } catch (e) {
        logRun("collect", "runHourly-fallback", 0, 0, e.message);
      }
    }
    plans.forEach(function (p) {
      if (alreadySent(p.email, p.kind, now, now.getHours())) return;
      try {
        sendMail(p.email, p.kind, false, p.self);
      } catch (e) {
        logMail(p.kind, p.email, "실패", e.message);
      }
    });
  } catch (e) {
    logRun("mail", "runHourly", 0, 0, e.message);
    throw e;
  } finally {
    lock.releaseLock();
    recordQuotaMetric("runHourly", started, FETCH_CALLS, "");
  }
}

function getMainData() {
  const now = nowKst();
  const cacheKey = mainDataCacheKey(now);
  try {
    const raw = CacheService.getScriptCache().get(cacheKey);
    if (raw) {
      const cached = JSON.parse(raw);
      if (cached && cached.version === 3) {
        const horizon = Math.max(1, Number(getConfig()["주의사항일수"] || 21));
        return filterCachedSchedules(cached, now, horizon);
      }
    }
  } catch (e) {
    console.warn("[getMainData] 캐시 읽기 실패: " + e.message);
  }
  return refreshMainDataCache();
}

function refreshMainDataCache() {
  const data = buildMainDataFromSheets();
  try {
    CacheService.getScriptCache().put(
      mainDataCacheKey(nowKst()),
      JSON.stringify(data),
      1800,
    );
  } catch (e) {
    console.warn("[getMainData] 캐시 저장 실패: " + e.message);
  }
  return data;
}

function mainDataCacheKey(now) {
  return MAIN_DATA_CACHE_KEY + ":" + fmtDate(now || nowKst());
}

function buildMainDataFromSheets() {
  console.log("[getMainData] 시작");
  try {
    const now = nowKst(),
      today = fmtDate(now),
      cfg = getConfig();
    const horizon = Math.max(1, Number(cfg["주의사항일수"] || 21));
    const unknownAgeHours = 72;
    const analysis = readAnalysisRecords();
    const traffic = [],
      news = [],
      events = [],
      upcoming = [],
      needsConfirmation = [];
    logUiStep("분석 행 읽음", analysis.length);
    analysis
      .slice()
      .reverse()
      .forEach(function (original) {
        const record = Object.assign({}, original);
        const displayStatus = scheduleDisplayStatus(record, now);
        record.status = displayStatus.status;
        const start = asKstDate(record.startDateTime);
        const startDate = start ? fmtDate(start) : "";
        const end = asKstDate(record.endDateTime);
        const links = splitAnalysisLinks(record.links);
        const link = links[0] || "";
        const dateDiff = startDate
          ? Math.floor((asKstDate(startDate) - todayStart()) / 86400000)
          : null;
        if (record.type === "사고") {
          if (
            record.confidence === "하" ||
            !isCurrentAccidentRecord(
              record,
              now,
              Math.max(1, Number(cfg["사고노출시간"] || 24)),
            )
          )
            return;
          const newsItem = {
            source: record.source,
            title: record.title || record.summary,
            date: record.publishedAt,
            region: record.road,
            warning: record.impact,
            message: record.summary,
            summary: record.summary,
            road: record.road,
            time: record.dailyStart || "",
            confidence: record.confidence,
            evidence: record.evidence,
            links: links,
            link: link,
          };
          if (
            !news.some(function (item) {
              return item.summary === newsItem.summary;
            })
          )
            news.push(newsItem);
          return;
        }
        if (record.confidence === "하") {
          if (
            !startDate &&
            isRecentPublished(record.publishedAt, unknownAgeHours, now)
          ) {
            needsConfirmation.push({
              type: record.type,
              summary: record.summary,
              source: record.source,
              evidence: record.evidence,
              link: link,
              links: links,
              publishedAt: record.publishedAt,
            });
          }
          return;
        }
        if (record.status === "종료") return;
        if (!startDate) {
          if (isRecentPublished(record.publishedAt, unknownAgeHours, now))
            needsConfirmation.push({
              type: record.type,
              summary: record.summary,
              source: record.source,
              evidence: record.evidence,
              link: link,
              links: links,
              publishedAt: record.publishedAt,
            });
          return;
        }
        const common = {
          source: record.source,
          type: record.type,
          name: record.title || record.summary,
          summary: record.summary,
          date: startDate,
          endDate: end ? fmtDate(end) : startDate,
          time: record.timeLabel || "",
          dailyStart: record.dailyStart,
          dailyEnd: record.dailyEnd,
          road: record.road,
          section: record.section,
          impact: record.impact,
          status: record.status,
          periodLabel: displayStatus.periodLabel,
          confidence: record.confidence,
          evidence: record.evidence,
          links: links,
          link: link,
          diff: dateDiff,
          repeat: record.repeat || "",
          basis: record.basis || "",
          allDay: record.allDay || false,
          controlEvent:
            ["행사", "집회", "공사", "통제"].indexOf(record.type) >= 0 &&
            keywordMatch(record.evidence, "유형_통제").length > 0,
        };
        if (isScheduleInWindow(record, now, horizon)) events.push(common);
        else if (
          dateDiff > horizon &&
          record.type === "행사" &&
          isScheduleInWindow(record, now, Math.max(horizon, dateDiff))
        )
          upcoming.push(common);
        const hasKnownTime = !!(record.dailyStart || record.allDay);
        const isToday = startDate === today;
        const isActive =
          record.status === "진행중" || (record.status === "예정" && isToday);
        const scheduledControl =
          common.controlEvent &&
          record.status === "예정" &&
          isScheduleInWindow(record, now, horizon);
        if (
          ((isToday && isActive && hasKnownTime) || scheduledControl) &&
          incidentIsPublic(record, now)
        ) {
          traffic.push(
            Object.assign({}, common, {
              text: record.summary,
              group: record.status === "예정" ? 1 : 0,
            }),
          );
        }
      });
    news.sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
    events.sort(function (a, b) {
      if (a.status !== b.status) return a.status === "진행중" ? -1 : 1;
      return a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
    });
    upcoming.sort(function (a, b) {
      return a.date.localeCompare(b.date);
    });
    traffic.sort(function (a, b) {
      return a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
    });
    const lawRows = safeSheetRows("law_changes", 500);
    logUiStep("법령 행 읽음", lawRows.length);
    const laws = [];
    lawRows
      .slice()
      .reverse()
      .forEach(function (r) {
        if (laws.length >= 8) return;
        const end = serializeSheetDate(r[7], false);
        if (end && end < today) return;
        laws.push({
          name: String(r[1] || ""),
          office: String(r[2] || ""),
          type: String(r[3] || ""),
          no: String(r[4] || ""),
          pub: serializeSheetDate(r[5], false),
          impl: serializeSheetDate(r[6], false),
          end: end,
          link: absoluteSourceUrl(r[8], "법령"),
        });
      });
    const result = {
      version: 3,
      traffic: traffic,
      trafficMessages: traffic,
      news: news,
      events: events,
      upcoming: upcoming.slice(0, 3),
      needsConfirmation: needsConfirmation,
      laws: laws,
      quote: getDailyQuote(),
      collected: cfg["최종갱신시각"] || "미수집",
      webUrl: getWebAppUrl(),
      commute: {
        in: cfg["출근시간대"] || "07~09",
        out: cfg["퇴근시간대"] || "17~19",
      },
    };
    logUiStep(
      "완료",
      "traffic=" +
        traffic.length +
        ", news=" +
        news.length +
        ", events=" +
        events.length +
        ", laws=" +
        laws.length,
    );
    return result;
  } catch (e) {
    console.error("[getMainData] 실패: " + e.stack);
    logUiStep("예외", e.message);
    return {
      version: 3,
      traffic: [],
      trafficMessages: [],
      news: [],
      events: [],
      laws: [],
      upcoming: [],
      needsConfirmation: [],
      quote: { text: "", source: "" },
      collected: "미수집",
      webUrl: getWebAppUrl(),
      commute: { in: "07~09", out: "17~19" },
      error: String(e.message || e),
    };
  }
}

function splitAnalysisLinks(value) {
  return String(value || "")
    .split(/\s*[\n|]\s*/)
    .filter(function (link, index, list) {
      return /^https?:\/\//i.test(link) && list.indexOf(link) === index;
    });
}

function getDailyQuote() {
  const sheet = SpreadsheetApp.getActive().getSheetByName("quotes");
  if (!sheet || sheet.getLastRow() < 2) {
    console.warn(
      "[quote] 사용 가능한 글귀가 없습니다. setupSheets()를 실행하세요.",
    );
    return { text: "", source: "" };
  }
  const map = getHeaderMap(sheet);
  ["글귀", "출처", "사용여부"].forEach(function (header) {
    if (map[header] === undefined)
      throw new Error("quotes 헤더 누락: " + header);
  });
  const range = safeRange(
    sheet,
    2,
    1,
    sheet.getLastRow() - 1,
    sheet.getLastColumn(),
    "getDailyQuote",
  );
  if (!range) return { text: "", source: "" };
  const rows = range.getValues();
  const quotes = rows
    .map(function (row, index) {
      return {
        text: String(getHeaderValue(row, map, "글귀") || "").trim(),
        source: String(getHeaderValue(row, map, "출처") || "").trim(),
        index: index,
      };
    })
    .filter(function (item) {
      return item.text && rows[item.index][map["사용여부"]] !== "N";
    });
  if (!quotes.length) return { text: "", source: "" };
  const props = PropertiesService.getScriptProperties();
  const key = "dailyQuoteHistory";
  const history = JSON.parse(props.getProperty(key) || "[]");
  const today = fmtDate(todayStart());
  const cached = history.find(function (item) {
    return item.date === today;
  });
  if (cached) return { text: cached.text, source: cached.source };
  const cutoff = fmtDate(new Date(todayStart().getTime() - 29 * 86400000));
  const recent = history.filter(function (item) {
    return item.date >= cutoff && item.date < today;
  });
  const used = {};
  recent.forEach(function (item) {
    used[item.index] = true;
  });
  const hash = parseInt(shaKey(today).substring(0, 8), 16);
  let selected = null;
  for (let offset = 0; offset < quotes.length; offset++) {
    const candidate = quotes[(hash + offset) % quotes.length];
    if (!used[candidate.index]) {
      selected = candidate;
      break;
    }
  }
  if (!selected) selected = quotes[hash % quotes.length];
  const next = recent
    .concat([
      {
        date: today,
        index: selected.index,
        text: selected.text,
        source: selected.source,
      },
    ])
    .slice(-30);
  props.setProperty(key, JSON.stringify(next));
  return {
    text: selected.text,
    source: selected.source || DEFAULT_QUOTE_SOURCE,
  };
}

function normalizeStoredTime(value) {
  const text = String(value || "").trim();
  if (/^\d{2}:\d{2}$/.test(text)) return text;
  return parseTimeRange(text).start;
}

function trafficReasonSentence(reason) {
  if (/사고|추돌|충돌/.test(reason))
    return "사고 관련 통제 정보가 있어 이 방면은 주의하세요";
  if (/공사|포장|점검/.test(reason)) return reason + "로 서행이 예상됩니다";
  if (/우회/.test(reason)) return "우회를 권장합니다";
  if (/마라톤|대회/.test(reason)) return "마라톤 행사 통제로 정체가 예상됩니다";
  if (/집회/.test(reason)) return "집회 통제로 정체가 예상됩니다";
  if (/행사/.test(reason)) return "행사 통제로 정체가 예상됩니다";
  return reason + "로 통제되어 정체가 예상됩니다";
}

function formatTrafficMessage(item) {
  if (item.summary) return item.summary;
  const time = item.startTime
    ? item.endTime
      ? item.startTime + "~" + item.endTime
      : item.startTime
    : "시간 확인 필요";
  return time + "  " + item.road + ": " + trafficReasonSentence(item.reason);
}

function buildTrafficMessages(items) {
  const now = nowKst();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const today = fmtDate(now);
  const messages = [],
    seenTitle = {},
    seenRoute = {};
  items.forEach(function (item) {
    if (!item.startTime && !item.endTime) return;
    if (item.start && item.start !== today) return;
    if (item.end && item.end < today) return;
    if (!/(?:고속도로|대로|로|길|교차로|터널)$/.test(item.road)) return;
    if (
      /교통조사자료|교통량정보|통계|조사|용역|입찰|채용|보도자료/.test(
        item.title,
      )
    )
      return;
    const titleKey = item.title.replace(/\s+/g, " ").trim().toLowerCase();
    const routeKey = (item.road + "|" + item.reason).toLowerCase();
    if (seenTitle[titleKey] || seenRoute[routeKey]) return;
    seenTitle[titleKey] = true;
    seenRoute[routeKey] = true;
    const start = item.startTime
      ? Number(item.startTime.slice(0, 2)) * 60 +
        Number(item.startTime.slice(3, 5))
      : null;
    const end = item.endTime
      ? Number(item.endTime.slice(0, 2)) * 60 + Number(item.endTime.slice(3, 5))
      : null;
    let group = 2,
      sortTime = 1440;
    if (start !== null) {
      sortTime = start;
      if (start > currentMinutes) {
        if (start - currentMinutes > 120) return;
        group = 1;
      } else if (end === null || end > currentMinutes) group = 0;
      else return;
    }
    messages.push({
      group: group,
      sortTime: sortTime,
      time:
        item.startTime && item.endTime
          ? item.startTime + "~" + item.endTime
          : item.startTime || "",
      road: item.road,
      reason: item.reason,
      text: "",
      link: item.link,
      source: item.source,
      title: item.title,
    });
  });
  messages.sort(function (a, b) {
    return (
      a.group - b.group ||
      a.sortTime - b.sortTime ||
      a.road.localeCompare(b.road)
    );
  });
  messages.forEach(function (item) {
    item.text = formatTrafficMessage(item);
  });
  return messages;
}

function formatAccidentMessage(item) {
  if (item.summary) return item.summary;
  const time =
    item.date && item.date.length >= 16
      ? item.date.substring(11, 16) + " 보도"
      : "최근 보도";
  return time + "  " + item.region + " 사고 → 이 방면은 주의하세요";
}

function parseCommuteBand(value) {
  const match = String(value || "").match(
    /(\d{1,2})(?::(\d{2}))?\s*(?:~|-|–|－)\s*(\d{1,2})(?::(\d{2}))?/,
  );
  if (!match) return null;
  const start = Number(match[1]) * 60 + Number(match[2] || 0);
  const end = Number(match[3]) * 60 + Number(match[4] || 0);
  return start <= end ? { start: start, end: end } : null;
}

function timeOverlapsBand(startValue, endValue, band) {
  if (!band || !startValue) return false;
  const start = String(startValue).match(/^(\d{2}):(\d{2})$/);
  if (!start) return false;
  const startMinutes = Number(start[1]) * 60 + Number(start[2]);
  if (!endValue) return startMinutes >= band.start && startMinutes <= band.end;
  const end = String(endValue).match(/^(\d{2}):(\d{2})$/);
  if (!end) return false;
  const endMinutes = Number(end[1]) * 60 + Number(end[2]);
  return startMinutes <= band.end && endMinutes >= band.start;
}

function shiftCommuteBand(band, sendHour) {
  if (
    !band ||
    !Number.isInteger(Number(sendHour)) ||
    Number(sendHour) < 0 ||
    Number(sendHour) > 23
  )
    return band;
  const shift = Number(sendHour) - Math.floor(band.start / 60);
  return { start: band.start + shift * 60, end: band.end + shift * 60 };
}

function getPersonalizedEvents(events, workDays, config, inHour, outHour) {
  const cfg = config || getConfig();
  const days = Array.isArray(workDays) ? workDays : splitDays(workDays);
  const inBand = shiftCommuteBand(
    parseCommuteBand(cfg["출근시간대"] || "07~09"),
    inHour,
  );
  const outBand = shiftCommuteBand(
    parseCommuteBand(cfg["퇴근시간대"] || "17~19"),
    outHour,
  );
  return (events || [])
    .filter(function (event) {
      const date = asKstDate(event.date);
      if (!date || days.indexOf(koreanDay(date)) < 0) return false;
      if (event.controlEvent) return true;
      return (
        timeOverlapsBand(event.dailyStart, event.dailyEnd, inBand) ||
        timeOverlapsBand(event.dailyStart, event.dailyEnd, outBand)
      );
    })
    .map(function (event) {
      const date = asKstDate(event.date);
      const parts = fmtDate(date).split("-");
      return Object.assign({}, event, {
        commuteImpact: true,
        workdayLabel:
          Number(parts[1]) +
          "/" +
          Number(parts[2]) +
          " " +
          koreanDay(date) +
          " 근무일",
      });
    });
}

function testAnalysis() {
  const reference = asKstDate("2026-11-26 12:00");
  const results = [];
  function record(name, passed, details) {
    const result = { name: name, passed: !!passed, details: details || "" };
    results.push(result);
    console.log("[testAnalysis] " + JSON.stringify(result));
  }
  const first = parseIncidentFacts(
    "11일부터 13일까지 ○○로 포장공사로 차로 통제",
    "2026-11-10 09:00",
    reference,
  );
  record(
    "11/10 포장공사 일정 종료 및 미노출",
    first.startDate === "2026-11-11" &&
      first.endDate === "2026-11-13" &&
      first.status === "종료" &&
      !incidentIsPublic(first, reference),
    JSON.stringify({
      start: first.startDate,
      end: first.endDate,
      status: first.status,
      confidence: first.confidence,
    }),
  );

  const second = makeAnalysisRecord(
    "이날 오전 7시께 신천대로에서 추돌사고가 발생해 차량 통제가 이어졌다",
    {
      title: "대구 교통사고",
      source: "매일신문",
      link: "https://www.imaeil.com/page/view/test",
      publishedAt: "2026-11-26 08:00",
      referenceNow: reference,
    },
  );
  record(
    "당일 사고 시각·도로 추출",
    second.type === "사고" &&
      second.dailyDate === "2026-11-26" &&
      second.dailyStart === "07:00" &&
      second.road.indexOf("신천대로") >= 0 &&
      second.summary.indexOf("07:00께") >= 0,
    JSON.stringify({
      summary: second.summary,
      road: second.road,
      time: second.dailyStart,
    }),
  );

  const third = makeAnalysisRecord(
    "28일 오전 6시~오후 2시 달서구 일원 마라톤 대회로 교통통제",
    {
      title: "대구 마라톤",
      source: "대구MBC",
      link: "https://dgmbc.com/NewsArticle/1",
      publishedAt: "2026-11-24 10:00",
      referenceNow: reference,
    },
  );
  const personalized = getPersonalizedEvents(
    [
      {
        date: third.dailyDate,
        type: third.type,
        summary: third.summary,
        dailyStart: third.dailyStart,
        dailyEnd: third.dailyEnd,
      },
    ],
    ["토"],
    { 출근시간대: "07~09", 퇴근시간대: "17~19" },
    7,
    17,
  );
  record(
    "11/28 토요일 출퇴근 영향",
    third.dailyDate === "2026-11-28" &&
      third.dailyStart === "06:00" &&
      third.dailyEnd === "14:00" &&
      third.status === "예정" &&
      personalized.length === 1,
    JSON.stringify({
      date: third.dailyDate,
      start: third.dailyStart,
      end: third.dailyEnd,
      status: third.status,
      personalized: personalized.length,
    }),
  );

  const fourth = makeAnalysisRecord("도로 보수공사로 통제 예정", {
    title: "도로 보수공사",
    source: "대구교통종합정보 공지",
    link: "https://car.daegu.go.kr/center/notice",
    publishedAt: "2026-11-20 09:00",
    referenceNow: reference,
  });
  record(
    "날짜 없는 통제는 기간불명·현재 미노출",
    fourth.status === "기간불명" && !incidentIsPublic(fourth, reference),
    JSON.stringify({ status: fourth.status, confidence: fourth.confidence }),
  );

  const duplicateA = makeAnalysisRecord(
    "이날 오전 7시께 신천대로에서 추돌사고",
    {
      title: "사고 기사 A",
      source: "매일신문",
      link: "https://www.imaeil.com/a",
      publishedAt: "2026-11-26 08:00",
      referenceNow: reference,
    },
  );
  const duplicateB = makeAnalysisRecord(
    "이날 오전 7시께 신천대로에서 추돌사고",
    {
      title: "사고 기사 B",
      source: "영남일보",
      link: "https://www.yeongnam.com/b",
      publishedAt: "2026-11-26 08:30",
      referenceNow: reference,
    },
  );
  const merged = mergeAnalysisRecords([duplicateA, duplicateB]);
  record(
    "동일 사고 병합 및 출처 링크 보존",
    merged.length === 1 && splitAnalysisLinks(merged[0].links).length === 2,
    JSON.stringify({
      records: merged.length,
      links: splitAnalysisLinks(merged[0].links).length,
    }),
  );

  const sixth = parseIncidentFacts(
    "2~3일 야간 ○○대교 점검",
    "2026-11-28 09:00",
    asKstDate("2026-11-28 12:00"),
  );
  record(
    "게시일 기준 다음 달 일자 해석",
    sixth.startDate === "2026-12-02" &&
      sixth.endDate === "2026-12-03" &&
      sixth.timeLabel === "야간",
    JSON.stringify({
      start: sixth.startDate,
      end: sixth.endDate,
      time: sixth.timeLabel,
    }),
  );

  const seventh = parseIncidentFacts(
    "매주 토요일 오전 ○○로 일부 통제",
    "2026-11-25 09:00",
    reference,
  );
  record(
    "매주 토요일 다음 일정 반복 인식",
    seventh.startDate === "2026-11-28" && seventh.repeat === "매주 토요일",
    JSON.stringify({
      start: seventh.startDate,
      repeat: seventh.repeat,
      status: seventh.status,
    }),
  );

  const scheduleNow = asKstDate("2026-11-27 14:00");
  const pastSchedule = {
    type: "공사",
    date: "2026-11-20",
    endDate: "2026-11-26",
  };
  const activeSchedule = {
    type: "공사",
    date: "2026-11-26",
    endDate: "2026-11-28",
  };
  const todaySchedule = {
    type: "행사",
    date: "2026-11-27",
    summary: "단일 행사",
  };
  const nearSchedule = {
    type: "행사",
    date: "2026-12-05",
    summary: "예정 행사",
  };
  const farSchedule = { type: "행사", date: "2026-12-30", summary: "먼 일정" };
  record(
    "지난 공사 일정은 노출하지 않음",
    !isScheduleInWindow(pastSchedule, scheduleNow, 21),
    JSON.stringify(scheduleDisplayStatus(pastSchedule, scheduleNow)),
  );
  const activeDisplay = scheduleDisplayStatus(activeSchedule, scheduleNow);
  record(
    "진행 중 공사는 종료 예정일까지 표시",
    isScheduleInWindow(activeSchedule, scheduleNow, 21) &&
      activeDisplay.status === "진행중" &&
      activeDisplay.periodLabel === "11/28까지",
    JSON.stringify(activeDisplay),
  );
  record(
    "종료 시각 없는 오늘 단일 행사는 자정 전까지 표시",
    isScheduleInWindow(todaySchedule, scheduleNow, 21) &&
      scheduleDisplayStatus(todaySchedule, scheduleNow).periodLabel ===
        "오늘까지",
    JSON.stringify(scheduleDisplayStatus(todaySchedule, scheduleNow)),
  );
  record(
    "3주 안의 미래 일정은 예정으로 표시",
    isScheduleInWindow(nearSchedule, scheduleNow, 21) &&
      scheduleDisplayStatus(nearSchedule, scheduleNow).status === "예정",
    JSON.stringify(scheduleDisplayStatus(nearSchedule, scheduleNow)),
  );
  const cached = filterCachedSchedules(
    {
      events: [pastSchedule, farSchedule],
      upcoming: [],
      traffic: [],
      trafficMessages: [],
    },
    scheduleNow,
    21,
  );
  record(
    "캐시 재필터링으로 지난 일정 제외·먼 일정만 이동",
    cached.events.length === 0 &&
      cached.upcoming.length === 1 &&
      cached.upcoming[0].summary === "먼 일정" &&
      mainDataCacheKey(asKstDate("2026-11-26 23:59")) !==
        mainDataCacheKey(asKstDate("2026-11-27 00:01")),
    JSON.stringify({
      events: cached.events.length,
      upcoming: cached.upcoming.length,
      oldKey: mainDataCacheKey(asKstDate("2026-11-26 23:59")),
      newKey: mainDataCacheKey(asKstDate("2026-11-27 00:01")),
    }),
  );

  const currentNow = asKstDate("2026-11-27 16:00");
  function rejectionFor(title, description, date, type) {
    return articleRejectionReason(
      { title: title, description: description, date: date },
      type || "사고",
      currentNow,
      24,
      21,
    );
  }
  record(
    "대구신문 RSS는 사회 섹션 사용",
    sourceListUrl("대구신문 사회 RSS") ===
      "https://www.idaegu.co.kr/rss/S1N3.xml",
    sourceListUrl("대구신문 사회 RSS"),
  );
  record(
    "공백 차이 있는 교통 통제 키워드 인식",
    keywordMatch("오늘 교통 통제 안내", "유형_통제").indexOf("교통통제") >= 0,
    JSON.stringify(keywordMatch("오늘 교통 통제 안내", "유형_통제")),
  );
  record(
    "백신 보관 사고는 교통사고 아님으로 제외",
    rejectionFor("백신 보관 중 사고 발생", "백신 보관 중 사고 발생", currentNow) ===
      "교통사고 아님",
    rejectionFor("백신 보관 중 사고 발생", "백신 보관 중 사고 발생", currentNow),
  );
  record(
    "캠퍼스 사고는 교통사고 아님으로 제외",
    rejectionFor("대구 캠퍼스 사고", "캠퍼스에서 안전사고 발생", currentNow) ===
      "교통사고 아님",
    rejectionFor("대구 캠퍼스 사고", "캠퍼스에서 안전사고 발생", currentNow),
  );
  record(
    "포항 교통사고는 대구 아님으로 제외",
    rejectionFor(
      "포항 교통사고",
      "오늘 오전 트럭이 도로에서 추돌했다",
      currentNow,
    ) === "대구 아님",
    rejectionFor(
      "포항 교통사고",
      "오늘 오전 트럭이 도로에서 추돌했다",
      currentNow,
    ),
  );
  record(
    "낙석 복구·통행 재개 기사는 과거로 제외",
    rejectionFor(
      "대구 달성군 도로 낙석사고 복구 완료",
      "통행 재개 후 정상화됐다",
      currentNow,
    ) === "복구/과거",
    rejectionFor(
      "대구 달성군 도로 낙석사고 복구 완료",
      "통행 재개 후 정상화됐다",
      currentNow,
    ),
  );
  const currentAccident = {
    title: "대구시 신천대로 ○○교 추돌사고",
    description:
      "오늘 오전 7시께 신천대로 ○○교에서 추돌사고가 발생해 차량 2대가 파손됐다.",
    date: currentNow,
  };
  const accidentReason = articleRejectionReason(
    currentAccident,
    "사고",
    currentNow,
    24,
    21,
  );
  const accidentRecord = makeAnalysisRecord(
    currentAccident.title + " " + currentAccident.description,
    {
      title: currentAccident.title,
      source: "대구신문",
      link: "https://www.idaegu.co.kr/news/articleView.html?idxno=test",
      publishedAt: currentNow,
      referenceNow: currentNow,
      type: "사고",
      learnRoads: false,
    },
  );
  record(
    "오늘 신천대로 추돌은 도로명 사고 카드",
    !accidentReason &&
      accidentRecord.road.indexOf("신천대로") >= 0 &&
      accidentRecord.summary.indexOf("신천대로") >= 0,
    JSON.stringify({
      rejection: accidentReason,
      road: accidentRecord.road,
      summary: accidentRecord.summary,
    }),
  );
  record(
    "장소 없는 사고는 도로 불명으로 제외",
    rejectionFor(
      "대구시 사고 차량 2대 파손",
      "오늘 오전 차량 2대가 파손됐다",
      currentNow,
    ) === "도로 불명",
    rejectionFor(
      "대구시 사고 차량 2대 파손",
      "오늘 오전 차량 2대가 파손됐다",
      currentNow,
    ),
  );
  const parade = {
    title: "삼성 라이온즈 한국시리즈 우승 카퍼레이드 교통통제",
    description:
      "대구에서 오는 29일 오후 2시부터 오후 2시 30분까지 삼성 라이온즈 우승 카퍼레이드가 열린다. 반월당~중앙네거리 양방향 전면 통제, 중앙네거리~종각네거리 진행방향 차로 통제, 시내버스 우회 운행.",
    date: asKstDate("2026-11-26 10:00"),
  };
  const paradeType = candidateArticleType(
    parade.title + " " + parade.description,
  );
  const paradeReason = articleRejectionReason(
    parade,
    paradeType,
    currentNow,
    24,
    21,
  );
  const paradeRecord = makeAnalysisRecord(
    parade.title + " " + parade.description,
    {
      title: parade.title,
      source: "영남일보",
      link: "https://www.yeongnam.com/web/view.php?key=test",
      publishedAt: parade.date,
      referenceNow: currentNow,
      type: paradeType,
      learnRoads: false,
    },
  );
  const paradeInWindow = isScheduleInWindow(paradeRecord, currentNow, 21);
  const sundayPreview = getPersonalizedEvents(
    [
      {
        date: paradeRecord.startDateTime.substring(0, 10),
        dailyStart: paradeRecord.dailyStart,
        dailyEnd: paradeRecord.dailyEnd,
        controlEvent: true,
        summary: paradeRecord.summary,
      },
    ],
    ["일"],
    { 출근시간대: "07~09", 퇴근시간대: "17~19" },
    7,
    17,
  );
  const paradeAlternate = makeAnalysisRecord(
    "삼성 라이온즈 우승 행진은 오는 29일 오후 2시부터 오후 2시 30분까지 진행된다. 반월당~종각네거리 교통 통제와 시내버스 우회 운행.",
    {
      title: "삼성 라이온즈 우승 행진 교통 통제",
      source: "대구신문",
      link: "https://www.idaegu.co.kr/news/articleView.html?idxno=another",
      publishedAt: parade.date,
      referenceNow: currentNow,
      type: "행사",
      learnRoads: false,
    },
  );
  const mergedParade = mergeAnalysisRecords([paradeRecord, paradeAlternate]);
  record(
    "삼성 우승 카퍼레이드 11/29 도로 통제 일정",
    !paradeReason &&
      paradeType === "행사" &&
      paradeRecord.startDateTime === "2026-11-29 14:00" &&
      paradeRecord.endDateTime === "2026-11-29 14:30" &&
      paradeRecord.road.indexOf("반월당") >= 0 &&
      paradeInWindow &&
      paradeRecord.summary.indexOf("반월당~중앙네거리") >= 0 &&
      paradeRecord.summary.indexOf("중앙네거리~종각네거리") >= 0 &&
      paradeRecord.summary.indexOf("시내버스 우회") >= 0 &&
      mergedParade.length === 1 &&
      splitAnalysisLinks(mergedParade[0].links).length === 2,
    JSON.stringify({
      rejection: paradeReason,
      type: paradeType,
      start: paradeRecord.startDateTime,
      end: paradeRecord.endDateTime,
      road: paradeRecord.road,
      summary: paradeRecord.summary,
      inWindow: paradeInWindow,
      mergedLinks: splitAnalysisLinks(mergedParade[0].links).length,
    }),
  );
  record(
    "일요일 근무자는 통근 시간 밖 행사도 영향 목록에 표시",
    sundayPreview.length === 1,
    JSON.stringify({ count: sundayPreview.length }),
  );
  const outbreakFixture =
    '<form action="/metro/outbreak" method="get"><select name="incidentcode" title="구분 선택"><option value="">전체</option><option value="1">사고</option></select><input name="searchFromDate" title="검색시작일자"><input name="searchToDate" title="검색종료일자"><input id="pageIndex" name="pageIndex" type="hidden"></form><table class="brdList"><thead><tr><th>구분</th><th>시작</th><th>종료</th><th>내용</th><th>종료</th></tr></thead><tbody><tr><td>공사</td><td>2026-11-27 15:48:00</td><td>2026-11-27 16:18:00</td><td>북비산로 서대구IC 교차로 1차로 도로공사</td><td>진행중</td></tr></tbody></table>';
  const parsedOutbreakForm = parseOutbreakForm(outbreakFixture);
  const outbreakRequest = getOutbreakSearchRequest(
    parsedOutbreakForm,
    "https://car.daegu.go.kr/metro/outbreak",
    "2026-11-20",
    "2026-11-27",
  );
  const parsedOutbreakTable = outbreakTableDetails(outbreakFixture);
  record(
    "돌발 페이지 실제 폼 필드와 표 열 파싱",
    !!outbreakRequest &&
      outbreakRequest.url.indexOf("searchFromDate=2026-11-20") >= 0 &&
      parsedOutbreakTable.headers.join("|") === "구분|시작|종료|내용|종료" &&
      parsedOutbreakTable.rows[0][4] === "진행중",
    JSON.stringify({
      method: parsedOutbreakForm.method,
      controls: parsedOutbreakForm.controls,
      headers: parsedOutbreakTable.headers,
      row: parsedOutbreakTable.rows[0],
      request: outbreakRequest.url,
    }),
  );

  const passed = results.filter(function (result) {
    return result.passed;
  }).length;
  const summary = passed + "/" + results.length + " 인수 테스트 통과";
  logRun("test", "testAnalysis", results.length, passed, summary);
  return {
    passed: passed,
    total: results.length,
    summary: summary,
    results: results,
  };
}

function mailLinkList(links) {
  return (links || [])
    .map(function (url, index) {
      return (
        '<a href="' +
        esc(url) +
        '" target="_top" rel="noopener">출처 ' +
        (index + 1) +
        "</a>"
      );
    })
    .join(" · ");
}

function mailBadge(type) {
  const colors = {
    사고: ["#fee2e2", "#991b1b"],
    통제: ["#ffedd5", "#9a3412"],
    공사: ["#fef3c7", "#92400e"],
    행사: ["#dbeafe", "#1e40af"],
    집회: ["#dbeafe", "#1e40af"],
    정보: ["#f1f5f9", "#475569"],
  };
  const color = colors[type] || colors["정보"];
  return (
    '<span style="display:inline-block;padding:3px 8px;border-radius:12px;background:' +
    color[0] +
    ";color:" +
    color[1] +
    ';font-size:12px;font-weight:bold">' +
    esc(type || "정보") +
    "</span>"
  );
}

function mailRecordCard(record, type) {
  const evidence = record.evidence
    ? '<div style="margin-top:7px;color:#475569;font-size:13px">근거: ' +
      esc(record.evidence) +
      "</div>"
    : "";
  const links = mailLinkList(
    record.links && record.links.length
      ? record.links
      : record.link
        ? [record.link]
        : [],
  );
  const certainty = record.confidence === "하" ? " · 예상" : "";
  const when = record.date || record.publishedAt || "기간 확인 필요";
  const scheduleState =
    record.status === "진행중"
      ? ["진행중", record.periodLabel].filter(Boolean).join(" · ")
      : record.status === "예정"
        ? "예정"
        : "";
  const details = [
    record.workdayLabel || "",
    scheduleState,
    when,
    record.time || "",
    record.road || "",
    record.section || "",
    record.impact || "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    '<tr style="page-break-inside:avoid;break-inside:avoid"><td style="padding:11px;border:1px solid #e2e8f0;background:#ffffff;page-break-inside:avoid">' +
    mailBadge(type || record.type) +
    certainty +
    '<div style="margin-top:7px;font-size:15px;font-weight:bold;color:#172033">' +
    esc(record.summary || record.message || record.name || "") +
    "</div>" +
    '<div style="margin-top:6px;color:#334155;font-size:13px">' +
    esc(details) +
    "</div>" +
    evidence +
    (links
      ? '<div style="margin-top:7px;font-size:12px">' + links + "</div>"
      : "") +
    "</td></tr>"
  );
}

function buildMailText(kind, data, unsub) {
  const lines = [
    "대구 출퇴근 교통 알리미",
    "",
    kind === "출근" ? "출근 시간대 교통" : "퇴근 시간대 교통",
    fmtDateTime(new Date()) + " (" + koreanDay(nowKst()) + ")",
    "수집 기준 " + (data.collected || "미수집"),
  ];
  lines.push(
    "",
    "오늘 요약: 사고 " +
      data.news.length +
      "건, 진행 중 교통상황 " +
      data.trafficMessages.filter(function (item) {
        return item.status === "진행중";
      }).length +
      "건, 내 출퇴근 영향 " +
      (data.personalizedEvents || []).length +
      "건",
  );
  if (data.trafficMessages.length) {
    lines.push("", "지금의 교통상황 및 예정 통제");
    data.trafficMessages.forEach(function (item) {
      lines.push(
        item.summary + " [" + item.type + "] " + (item.links || []).join(" "),
      );
    });
  }
  lines.push("", "오늘의 사고");
  if (data.news.length)
    data.news.forEach(function (item) {
      lines.push(
        formatAccidentMessage(item) +
          " [" +
          item.source +
          "] " +
          (item.links || []).join(" "),
      );
    });
  else lines.push("오늘 접수된 사고 기사가 없습니다.");
  if (data.personalizedEvents && data.personalizedEvents.length) {
    lines.push("", "내 출퇴근에 영향 있는 다가오는 일정");
    data.personalizedEvents.forEach(function (item) {
      lines.push(
        [
          item.status === "진행중"
            ? "진행중 " + (item.periodLabel || "")
            : item.status,
          item.workdayLabel,
          item.summary,
          item.date,
          item.time,
          (item.links || []).join(" "),
        ]
          .filter(Boolean)
          .join(" · "),
      );
    });
  }
  if (data.events.length) {
    lines.push("", "다가오는 일정");
    data.events.forEach(function (item) {
      lines.push(
        [
          item.status === "진행중"
            ? "진행중 " + (item.periodLabel || "")
            : item.status,
          item.date,
          item.time,
          item.summary,
          item.link,
        ]
          .filter(Boolean)
          .join(" "),
      );
    });
  }
  if (data.laws.length) {
    lines.push("", "최근 바뀐 교통법");
    data.laws.forEach(function (item) {
      lines.push(
        item.name +
          " · 공포 " +
          item.pub +
          " · 시행 " +
          item.impl +
          " " +
          item.link,
      );
    });
  }
  if (data.quote && data.quote.text)
    lines.push(
      "",
      "오늘의 행운 글귀",
      data.quote.text + (data.quote.source ? " — " + data.quote.source : ""),
    );
  lines.push("", "수집 시점 기준 정보이며 실시간이 아닙니다.");
  if (unsub) lines.push("수신 거부: " + unsub);
  return lines.join("\n");
}

function buildMailHtml(kind, email, data) {
  data = data || getMainData();
  const entries = getSubscriberEntries();
  const subscriber = entries.find(function (entry) {
    return entry.email === String(email || "").toLowerCase();
  });
  const unsubscribe = subscriber
    ? buildUrl("unsubscribe", { token: subscriber.token })
    : "";
  const trafficCards = data.trafficMessages
    .map(function (item) {
      return mailRecordCard(item, item.type);
    })
    .join("");
  const accidentCards = data.news
    .map(function (item) {
      return mailRecordCard(item, "사고");
    })
    .join("");
  const scheduleCards = (data.personalizedEvents || [])
    .map(function (item) {
      return mailRecordCard(item, item.type);
    })
    .join("");
  const laws = data.laws
    .map(function (item) {
      const links = item.link ? mailLinkList([item.link]) : "";
      return (
        '<tr style="page-break-inside:avoid;break-inside:avoid"><td style="padding:10px;border:1px solid #e2e8f0;page-break-inside:avoid">' +
        mailBadge(item.type || "교통법") +
        '<div style="margin-top:6px;font-weight:bold">' +
        esc(item.name) +
        '</div><div style="margin-top:5px;color:#475569">공포 ' +
        esc(item.pub) +
        " · 시행 " +
        esc(item.impl) +
        '</div><div style="margin-top:6px">' +
        links +
        "</div></td></tr>"
      );
    })
    .join("");
  const sent = nowKst();
  const title =
    kind === "출근"
      ? "출근 시간대 교통은 어떨까요?"
      : "퇴근 시간대 교통은 어떨까요?";
  const summary =
    "사고 " +
    data.news.length +
    "건 · 진행 중 교통상황 " +
    data.trafficMessages.filter(function (item) {
      return item.status === "진행중";
    }).length +
    "건 · 내 출퇴근 영향 " +
    (data.personalizedEvents || []).length +
    "건";
  function section(titleText, rows) {
    if (!rows) return "";
    return (
      '<tr><td style="padding:10px 0 4px;font-size:16px;font-weight:bold;color:#172033">' +
      esc(titleText) +
      '</td></tr><tr><td><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">' +
      rows +
      "</table></td></tr>"
    );
  }
  return (
    '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:12px;background:#ffffff;color:#172033;font-family:Pretendard,Apple SD Gothic Neo,Malgun Gothic,sans-serif">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e8f0">' +
    '<tr><td style="padding:18px;background:#ffffff;border-bottom:1px solid #e2e8f0"><div style="font-size:20px;font-weight:bold">대구 출퇴근 교통 알리미</div>' +
    '<div style="margin-top:6px;font-size:15px;font-weight:bold">' +
    esc(title) +
    "</div>" +
    '<div style="margin-top:5px;color:#475569;font-size:12px">' +
    esc(
      fmtDate(sent) +
        " " +
        koreanDay(sent) +
        "요일 · 발송 " +
        fmtDateTime(sent) +
        " · 수집 " +
        (data.collected || "미수집"),
    ) +
    "</div></td></tr>" +
    '<tr><td style="padding:12px;background:#ffffff;border-bottom:1px solid #e2e8f0"><b>오늘의 한 줄 요약</b><div style="margin-top:5px">' +
    esc(summary) +
    "</div></td></tr>" +
    '<tr><td style="padding:12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">' +
    section("지금의 교통상황 및 예정 통제", trafficCards) +
    section(
      "오늘의 사고",
      accidentCards ||
        '<tr><td style="padding:10px;border:1px solid #e2e8f0">오늘 접수된 사고 기사가 없습니다.</td></tr>',
    ) +
    section("내 출퇴근에 영향 있는 다가오는 일정", scheduleCards) +
    section(
      "다가오는 일정",
      (data.events || [])
        .filter(function (item) {
          return !(data.personalizedEvents || []).some(function (personal) {
            return (
              personal.date === item.date && personal.summary === item.summary
            );
          });
        })
        .map(function (item) {
          return mailRecordCard(item, item.type);
        })
        .join(""),
    ) +
    section("최근 바뀐 교통법", laws) +
    section(
      "오늘의 행운 글귀",
      data.quote && data.quote.text
        ? '<tr><td style="padding:12px;border:1px solid #e2e8f0;background:#ffffff;font-size:15px">' +
            esc(data.quote.text) +
            '<div style="margin-top:6px;color:#64748b;font-size:12px">' +
            esc(data.quote.source || "") +
            "</div></td></tr>"
        : "",
    ) +
    '</table></td></tr><tr><td style="padding:12px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px">' +
    "수집 시점 기준 정보이며 실시간이 아닙니다. " +
    (unsubscribe
      ? '<a href="' +
        esc(unsubscribe) +
        '" target="_top" rel="noopener">수신 거부</a>'
      : "") +
    '<div style="margin-top:5px">날짜·시간·장소는 각 출처가 공개한 내용에서 추출했습니다.</div></td></tr>' +
    "</table></td></tr></table></body></html>"
  );
}

function sendMail(email, kind, isTest, isOwner) {
  const cfg = getConfig();
  const data = Object.assign({}, getMainData());
  const normalizedEmail = String(email || "").toLowerCase();
  const subscriber = getSubscriberEntries().find(function (entry) {
    return entry.email === normalizedEmail;
  });
  const workDays = subscriber
    ? splitDays(subscriber.workDays)
    : splitDays(cfg["본인발송요일"]);
  data.personalizedEvents = getPersonalizedEvents(
    data.events,
    workDays,
    cfg,
    subscriber ? subscriber.inHour : cfg["본인출근발송시"],
    subscriber ? subscriber.outHour : cfg["본인퇴근발송시"],
  );
  const subject =
    kind === "출근"
      ? "[자동] 출근 시간대 교통은 어떨까요?"
      : "[자동] 퇴근 시간대 교통은 어떨까요?";
  const html = buildMailHtml(kind, email, data);
  const unsubscribe = subscriber
    ? buildUrl("unsubscribe", { token: subscriber.token })
    : "";
  const text = buildMailText(kind, data, unsubscribe);
  let attachments = [];
  const pdfSetting = isOwner ? cfg["PDF첨부_본인"] : cfg["PDF첨부_구독자"];
  if (pdfSetting === "Y") {
    const pdf = Utilities.newBlob(html, "text/html", "traffic-report.html")
      .getAs("application/pdf")
      .setName("대구출퇴근교통알리미_" + fmtDate(todayStart()) + ".pdf");
    attachments = [pdf];
  }
  GmailApp.sendEmail(email, subject, text, {
    htmlBody: html,
    name: cfg["보낸이이름"] || "대구 출퇴근 교통 알리미",
    attachments: attachments,
  });
  logMail(isTest ? "테스트" : kind, email, "성공", "", subject);
}

function sendTestMail() {
  const cfg = getConfig();
  const recipient = String(cfg["본인이메일"] || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error("config의 본인이메일 주소를 확인해 주세요.");
  }
  try {
    sendMail(recipient, "출근", true, true);
    return "실제 출근 알림과 같은 형식의 메일을 발송했습니다: " + recipient;
  } catch (e) {
    logMail(
      "테스트",
      recipient,
      "실패",
      e.message,
      "[자동] 출근 시간대 교통은 어떨까요?",
    );
    throw e;
  }
}

function logMail(kind, email, result, error, title) {
  const sh = SpreadsheetApp.getActive().getSheetByName("mail_log");
  if (sh)
    sh.appendRow([new Date(), kind, email, title || "", result, error || ""]);
  logRun("mail", kind, 1, 1, error || "");
}

function createToken() {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      Utilities.getUuid() + new Date().getTime(),
    ),
  ).replace(/=+$/, "");
}

function buildSubscriptionConfirmationHtml(
  email,
  workDays,
  inHour,
  outHour,
  holiday,
  confirmUrl,
  unsubscribeUrl,
) {
  const rows = [
    ["이메일", email],
    ["근무 요일", splitDays(workDays).join(", ")],
    ["출근 알림", String(inHour) + "시"],
    ["퇴근 알림", String(outHour) + "시"],
    ["주말·공휴일", holiday ? "수신" : "미수신"],
  ]
    .map(function (item) {
      return (
        '<tr><td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:13px;width:120px">' +
        esc(item[0]) +
        '</td><td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;color:#172033;font-size:14px">' +
        esc(item[1]) +
        "</td></tr>"
      );
    })
    .join("");
  return (
    '<!doctype html><html><body style="margin:0;padding:16px;background:#f8fafc;color:#172033;font-family:Apple SD Gothic Neo,Malgun Gothic,sans-serif">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e8f0">' +
    '<tr><td style="padding:24px;background:#ffffff;border-bottom:1px solid #e2e8f0"><div style="font-size:21px;font-weight:bold">대구 출퇴근 교통 알리미</div>' +
    '<div style="margin-top:8px;color:#475569;font-size:14px">안녕하세요. 출퇴근 알림 신청이 접수되었습니다.</div></td></tr>' +
    '<tr><td style="padding:22px 24px 12px;font-size:15px;line-height:1.6">아래 버튼을 눌러 구독을 완료해 주세요. 확인 전에는 알림이 시작되지 않습니다.</td></tr>' +
    '<tr><td align="center" style="padding:10px 24px 24px"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>' +
    '<td bgcolor="#2563eb" style="border-radius:8px"><a href="' +
    esc(confirmUrl) +
    '" target="_top" style="display:inline-block;padding:14px 28px;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold">구독 확인하기</a></td>' +
    "</tr></table></td></tr>" +
    '<tr><td style="padding:0 24px 24px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e2e8f0;background:#f8fafc">' +
    '<tr><td colspan="2" style="padding:12px 10px;font-size:15px;font-weight:bold;border-bottom:1px solid #e2e8f0">신청 내용</td></tr>' +
    rows +
    "</table></td></tr>" +
    '<tr><td style="padding:0 24px 22px;color:#475569;font-size:13px;line-height:1.7">버튼이 눌리지 않으면 아래 주소를 복사해 브라우저에서 여세요.<br>' +
    '<a href="' +
    esc(confirmUrl) +
    '" target="_top" style="color:#2563eb;word-break:break-all">' +
    esc(confirmUrl) +
    "</a><br>" +
    "본인이 신청하지 않았다면 이 메일을 무시하셔도 됩니다.</td></tr>" +
    '<tr><td style="padding:16px 24px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.7">' +
    '구독 후에는 아래 링크에서 언제든 해지할 수 있습니다.<br><a href="' +
    esc(unsubscribeUrl) +
    '" target="_top" style="color:#2563eb;word-break:break-all">구독 해지</a><br>' +
    "수집 정보는 이메일, 근무 요일, 발송 시간이며 출퇴근 알림 제공 목적으로만 사용합니다.</td></tr>" +
    "</table></td></tr></table></body></html>"
  );
}

function buildSubscriptionConfirmationText(
  email,
  workDays,
  inHour,
  outHour,
  holiday,
  confirmUrl,
  unsubscribeUrl,
) {
  return [
    "대구 출퇴근 교통 알리미",
    "",
    "안녕하세요. 출퇴근 알림 신청이 접수되었습니다.",
    "아래 주소를 열어 구독을 완료해 주세요. 확인 전에는 알림이 시작되지 않습니다.",
    confirmUrl,
    "",
    "신청 내용",
    "이메일: " + email,
    "근무 요일: " + splitDays(workDays).join(", "),
    "출근 알림: " + inHour + "시",
    "퇴근 알림: " + outHour + "시",
    "주말·공휴일: " + (holiday ? "수신" : "미수신"),
    "",
    "버튼이나 주소가 열리지 않으면 위 주소를 복사해 브라우저에서 여세요.",
    "본인이 신청하지 않았다면 이 메일을 무시하셔도 됩니다.",
    "구독 해지: " + unsubscribeUrl,
    "수집 정보는 이메일, 근무 요일, 발송 시간이며 알림 제공 목적으로만 사용합니다.",
  ].join("\n");
}

function submitSubscribe(data) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000))
    throw new Error("현재 신청이 많아 잠시 후 다시 시도해 주세요");
  try {
    const email = String(data.email || "")
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error("이메일 형식을 확인해 주세요");
    if (!data.consent) throw new Error("개인정보 수집·이용에 동의해 주세요");
    const workDays = Array.isArray(data.workDays) ? data.workDays : [];
    if (!workDays.length)
      throw new Error("근무 요일을 하나 이상 선택해 주세요");
    const allowedDays = ["월", "화", "수", "목", "금", "토", "일"];
    if (
      workDays.some(function (day) {
        return allowedDays.indexOf(day) < 0;
      }) ||
      workDays.some(function (day, index) {
        return workDays.indexOf(day) !== index;
      })
    ) {
      throw new Error("요일 선택이 올바르지 않습니다");
    }
    const inHour = Number(data.inHour),
      outHour = Number(data.outHour);
    if (
      !Number.isInteger(inHour) ||
      !Number.isInteger(outHour) ||
      inHour < 0 ||
      inHour > 23 ||
      outHour < 0 ||
      outHour > 23
    ) {
      throw new Error("시 선택이 올바르지 않습니다");
    }
    const cfg = getConfig();
    const sh = SpreadsheetApp.getActive().getSheetByName("subscribers");
    if (!sh)
      throw new Error(
        "subscribers 시트가 없습니다. setupSheets()를 실행하세요.",
      );
    const entries = getSubscriberEntries();
    const existing = entries.find(function (entry) {
      return entry.email === email;
    });
    if (!existing) {
      const today = fmtDate(todayStart());
      const countToday = entries.filter(function (entry) {
        return (
          entry.submittedAt && fmtDate(asKstDate(entry.submittedAt)) === today
        );
      }).length;
      if (countToday >= Number(cfg["일일신청상한"] || 30)) {
        return {
          status: "limit",
          message: "오늘은 신청이 마감되었습니다. 내일 다시 시도해 주세요.",
        };
      }
    }
    const token = existing && existing.token ? existing.token : createToken();
    writeSubscriberRecord(
      {
        submittedAt:
          existing && existing.submittedAt ? existing.submittedAt : new Date(),
        email: email,
        workDays: workDays.join(","),
        inHour: inHour,
        outHour: outHour,
        weekendHoliday: data.holiday ? "Y" : "N",
        consent: "Y",
        status: "대기",
        token: token,
      },
      existing ? existing.rowNumber : null,
    );
    const confirm = buildUrl("confirm", { token: token });
    if (!confirm)
      throw new Error(
        "웹 앱 URL을 가져오지 못했습니다. 배포된 /exec URL을 config에 입력하세요.",
      );
    if (!isWebAppExecUrl(confirm.split("?")[0]))
      throw new Error("확인 메일 링크가 배포된 /exec 주소가 아닙니다.");
    const unsubscribe = buildUrl("unsubscribe", { token: token });
    logRun("link", "subscribe-confirm", 0, 0, redactTokenUrl(confirm));
    const html = buildSubscriptionConfirmationHtml(
      email,
      workDays.join(","),
      inHour,
      outHour,
      !!data.holiday,
      confirm,
      unsubscribe,
    );
    const text = buildSubscriptionConfirmationText(
      email,
      workDays.join(","),
      inHour,
      outHour,
      !!data.holiday,
      confirm,
      unsubscribe,
    );
    GmailApp.sendEmail(email, "[대구 출퇴근 교통 알리미] 구독 확인", text, {
      htmlBody: html,
      name: cfg["보낸이이름"] || "대구 출퇴근 교통 알리미",
    });
    logRun("subscribe", "신청", 1, 1, "");
    return existing
      ? {
          status: "already",
          message:
            "이미 신청된 이메일입니다. 설정을 갱신했고 확인 메일을 다시 보냈습니다.",
        }
      : {
          status: "pending",
          message:
            "신청이 접수되었습니다. 확인 메일의 링크를 눌러야 알림이 시작됩니다.",
        };
  } catch (e) {
    logRun("subscribe", "신청 실패", 0, 0, e.message);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function getWebAppUrl() {
  const cfg = getConfig();
  const configured = String(cfg["웹앱URL"] || "")
    .trim()
    .replace(/\/+$/, "");
  if (isWebAppExecUrl(configured)) return configured;
  if (configured && !WEBAPP_URL_WARNED) {
    WEBAPP_URL_WARNED = true;
    const warning =
      "config 웹앱URL이 배포 주소(/exec)가 아니므로 서비스 URL을 확인합니다: " +
      configured;
    console.warn("[getWebAppUrl] " + warning);
    logRun("link", "웹 앱 URL 경고", 0, 0, warning);
  }
  try {
    const serviceUrl = String(ScriptApp.getService().getUrl() || "")
      .trim()
      .replace(/\/+$/, "");
    if (isWebAppExecUrl(serviceUrl)) return serviceUrl;
    const warning =
      "Apps Script 서비스 URL이 /exec 배포 주소가 아닙니다: " + serviceUrl;
    console.error("[getWebAppUrl] " + warning);
    logRun("link", "웹 앱 URL 오류", 0, 0, warning);
  } catch (e) {
    console.error("[getWebAppUrl] " + e.message);
    logRun("link", "웹 앱 URL 조회", 0, 0, e.message);
  }
  return "";
}

function isWebAppExecUrl(url) {
  return /^https?:\/\/\S+\/exec$/.test(String(url || ""));
}

function buildUrl(page, params) {
  const base = getWebAppUrl();
  if (!base) return "";
  const query = [];
  if (page) query.push("page=" + encodeURIComponent(page));
  Object.keys(params || {}).forEach(function (key) {
    const value = params[key];
    if (value !== undefined && value !== null && String(value) !== "")
      query.push(
        encodeURIComponent(key) + "=" + encodeURIComponent(String(value)),
      );
  });
  if (!query.length) return base;
  return base + (base.indexOf("?") >= 0 ? "&" : "?") + query.join("&");
}

function redactTokenUrl(url) {
  return String(url || "").replace(/([?&]token=)[^&]*/i, "$1[redacted]");
}

function setSubscriberStatus(token, status) {
  if (!token) return false;
  const sh = SpreadsheetApp.getActive().getSheetByName("subscribers");
  if (!sh || sh.getLastRow() < 2) return false;
  const map = getHeaderMap(sh);
  if (map["토큰"] === undefined || map["상태"] === undefined)
    throw new Error("subscribers 헤더에 상태 또는 토큰이 없습니다.");
  const range = safeRange(
    sh,
    2,
    1,
    sh.getLastRow() - 1,
    sh.getLastColumn(),
    "setSubscriberStatus:read",
  );
  if (!range) return false;
  const values = range.getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(getHeaderValue(values[i], map, "토큰")) === token) {
      return writeValueSafe(
        sh,
        i + 2,
        map["상태"] + 1,
        status,
        "setSubscriberStatus",
      );
    }
  }
  return false;
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const page = params.page || "main";
    const token = params.token || "";
    console.log("[doGet] 페이지", page);
    const webAppUrl = getWebAppUrl();
    if (page === "subscribe")
      logRun("link", "route:subscribe", 0, 0, buildUrl("subscribe"));
    if (page === "confirm" || page === "unsubscribe")
      logRun(
        "link",
        "route:" + page,
        0,
        0,
        redactTokenUrl(buildUrl(page, { token: token })),
      );
    if (page === "subscribe") {
      const t = HtmlService.createTemplateFromFile("subscribe");
      t.homeUrl = buildUrl("", {});
      t.webAppUrl = webAppUrl;
      t.subscribeUrl = buildUrl("subscribe");
      console.log(
        "[doGet] subscribe template=subscribe.html url=" + t.subscribeUrl,
      );
      return t
        .evaluate()
        .setTitle("출퇴근 알림 신청")
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    if (page === "confirm" || page === "unsubscribe") {
      const status = page === "confirm" ? "활성" : "해지";
      const ok = setSubscriberStatus(token, status);
      const t = HtmlService.createTemplateFromFile("result");
      t.homeUrl = buildUrl("", {});
      t.title = ok
        ? page === "confirm"
          ? "구독 확인 완료"
          : "수신 거부 완료"
        : "잘못된 링크입니다";
      t.message = ok
        ? page === "confirm"
          ? "이제 선택한 출퇴근 시간에 알림을 받습니다."
          : "앞으로 알림을 보내지 않습니다."
        : "확인 링크가 올바른지 확인해 주세요.";
      return t
        .evaluate()
        .setTitle(t.title)
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
    const t = HtmlService.createTemplateFromFile("index");
    t.webAppUrl = webAppUrl;
    t.subscribeUrl = buildUrl("subscribe");
    return t
      .evaluate()
      .setTitle("대구 출퇴근 교통 알리미")
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  } catch (e2) {
    console.error("[doGet] 실패: " + e2.stack);
    const t = HtmlService.createTemplateFromFile("result");
    t.homeUrl = buildUrl("", {});
    t.title = "페이지를 열지 못했습니다";
    t.message = String(e2.message || e2);
    return t
      .evaluate()
      .setTitle(t.title)
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
}

function testDoGetSubscribe() {
  const result = {
    ok: false,
    template: "subscribe.html",
    url: "",
    hasForm: false,
    hasScriptlet: false,
    urlMatches: false,
    hasSubscribeLink: false,
    urlVisible: false,
    error: "",
  };
  try {
    const output = doGet({ parameter: { page: "subscribe" } });
    const content = output.getContent();
    result.url = buildUrl("subscribe");
    result.hasForm = content.indexOf('id="subscribeForm"') >= 0;
    result.hasScriptlet = /<\?(?:=|!=)/.test(content);
    result.urlMatches = /\/exec\?page=subscribe$/.test(result.url);
    result.hasSubscribeLink = content.indexOf('href="' + result.url + '"') >= 0;
    result.urlVisible = content.indexOf(result.url) >= 0;
    result.ok =
      result.hasForm &&
      !result.hasScriptlet &&
      result.urlMatches &&
      result.hasSubscribeLink &&
      result.urlVisible &&
      isWebAppExecUrl(getWebAppUrl());
    if (!result.ok)
      result.error =
        "신청 폼, 템플릿 치환, 링크 표시 또는 /exec URL 검증에 실패했습니다.";
    console.log("[testDoGetSubscribe] " + JSON.stringify(result));
  } catch (e) {
    result.error = e.message || String(e);
    console.error("[testDoGetSubscribe] " + (e.stack || result.error));
  }
  logRun(
    "test",
    "testDoGetSubscribe",
    result.ok ? 1 : 0,
    result.ok ? 1 : 0,
    result.error || result.url,
  );
  return result;
}
